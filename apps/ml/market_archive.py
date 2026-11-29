"""Typed, local storage for checksummed TradeScope intraday snapshots."""

from bisect import bisect_right
import csv
import json
import subprocess
from datetime import date, datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from zoneinfo import ZoneInfo

import exchange_calendars as calendars
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq

SNAPSHOT_CLI = Path(__file__).resolve().parents[1] / "tradescope/scripts/intraday-replay.mjs"
MAX_BARS = 100_000
BAR_SCHEMA = pa.schema([
    ("time", pa.timestamp("ms", tz="UTC")),
    *[(name, pa.float64()) for name in ("open", "high", "low", "close")],
    ("volume", pa.int64()),
])
METADATA_KEY = b"researchos.intraday-snapshot.v1"


def utc_text(timestamp):
    return timestamp.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def exchange_sessions(exchange, first, last):
    start, end = date.fromisoformat(first), date.fromisoformat(last)
    if end < start or (end - start).days > 1827:
        raise ValueError("Use a calendar range of at most five years")
    requested_first, requested_last = start.isoformat(), end.isoformat()
    # The calendar library requires a nonzero construction range even for one requested day.
    schedule = calendars.get_calendar(
        exchange, start=(start - timedelta(days=7)).isoformat(), end=(end + timedelta(days=7)).isoformat()
    ).schedule.loc[requested_first:requested_last]
    sessions = []
    for row in schedule.itertuples(index=False):
        if pd.isna(row.break_start):
            windows = [(row.open, row.close)]
        else:
            windows = [(row.open, row.break_start), (row.break_end, row.close)]
        sessions.extend({"open": utc_text(opens), "close": utc_text(closes)} for opens, closes in windows)
    return {"source": f"{exchange} exchange-calendars {calendars.__version__}", "sessions": sessions}


def _node(*args):
    result = subprocess.run(
        ["node", str(SNAPSHOT_CLI), *map(str, args)], capture_output=True, text=True, check=False
    )
    if result.returncode:
        raise ValueError(result.stderr.strip() or "TradeScope snapshot validation failed")
    return result.stdout.strip()


def read_json(path, *, limit=32 * 1024 * 1024):
    with Path(path).open("rb") as source:
        contents = source.read(limit + 1)
    if len(contents) > limit:
        raise ValueError("JSON input exceeds the size limit")
    return json.loads(contents)


def import_alpaca_actions(path, symbol, sessions, first, last):
    export = read_json(path)
    if not isinstance(export, dict) or (export.get("schemaVersion"), export.get("source"), export.get("symbol")) != (
        1, "ALPACA_CORPORATE_ACTIONS", symbol
    ):
        raise ValueError("Expected a version 1 Alpaca corporate-action export for the bar symbol")
    rows = export.get("events")
    if not isinstance(rows, list) or len(rows) > 5000:
        raise ValueError("Expected at most 5000 Alpaca corporate actions")
    if not isinstance(export.get("observedAt"), str):
        raise ValueError("Missing Alpaca corporate-action observation time")
    eastern = ZoneInfo("America/New_York")
    opens = {}
    for row in sessions:
        session_day = datetime.fromisoformat(row["open"]).astimezone(eastern).date().isoformat()
        opens.setdefault(session_day, row["open"])
    events = []
    for row in rows:
        ex_date = date.fromisoformat(row["exDate"]).isoformat()
        if not first <= ex_date <= last:
            continue
        if ex_date not in opens:
            raise ValueError(f"Alpaca ex-date {ex_date} has no matching session in the chosen US exchange calendar")
        events.append({
            "kind": row["kind"], "effectiveAt": opens[ex_date], "knownAt": None,
            "observedAt": export["observedAt"], "sourceEventId": row["sourceEventId"],
            "exDate": ex_date, "processDate": row["processDate"],
        })
    return {"source": export["source"], "events": events}


def prepare_snapshot(
    raw_path, output, exchange, first, last, actions_path=None, actions_source=None, *, regular_only=False, alpaca_actions=None
):
    raw = read_json(raw_path)
    raw["calendar"] = exchange_sessions(exchange, first, last)
    if regular_only:
        intervals = [(datetime.fromisoformat(row["open"]), datetime.fromisoformat(row["close"]))
                     for row in raw["calendar"]["sessions"]]
        opens = [session[0] for session in intervals]
        step = timedelta(minutes={"1Min": 1, "5Min": 5}[raw["interval"]])
        regular = []
        for row in raw["bars"]:
            start = datetime.fromisoformat(row["time"])
            position = bisect_right(opens, start) - 1
            if position >= 0 and start + step <= intervals[position][1]:
                regular.append(row)
        raw["bars"] = regular
    if alpaca_actions:
        raw["corporateActions"] = import_alpaca_actions(
            alpaca_actions, raw["symbol"], raw["calendar"]["sessions"], first, last
        )
    if actions_path:
        with Path(actions_path).open(newline="", encoding="utf-8") as source:
            reader = csv.DictReader(source)
            if not {"kind", "effectiveAt", "knownAt"}.issubset(reader.fieldnames or []):
                raise ValueError("Action CSV requires kind,effectiveAt,knownAt columns")
            events = []
            for row in reader:
                if len(events) >= 5000:
                    raise ValueError("Action CSV exceeds 5000 rows")
                events.append({key: row[key] for key in ("kind", "effectiveAt", "knownAt")})
        raw["corporateActions"] = {"source": actions_source, "events": events}
    with TemporaryDirectory() as directory:
        normalized_input = Path(directory) / "input.json"
        normalized_input.write_text(json.dumps(raw), encoding="utf-8")
        return _node("snapshot", normalized_input, output)


def pack_snapshot(source, output):
    _node("replay", source)
    snapshot = read_json(source)
    rows = snapshot.pop("bars")
    times = pd.to_datetime([row["time"] for row in rows], utc=True)
    arrays = [pa.array(times, type=BAR_SCHEMA.field("time").type)]
    arrays.extend(pa.array([row[field.name] for row in rows], type=field.type) for field in list(BAR_SCHEMA)[1:])
    table = pa.Table.from_arrays(arrays, schema=BAR_SCHEMA).replace_schema_metadata({
        METADATA_KEY: json.dumps(snapshot, separators=(",", ":")).encode()
    })
    with Path(output).open("xb") as target:
        pq.write_table(table, target, compression="zstd")
    return snapshot["sha256"]


def read_snapshot(source):
    with pq.ParquetFile(source) as archive:
        schema = archive.schema_arrow
        if not schema.equals(BAR_SCHEMA, check_metadata=False) or not 0 < archive.metadata.num_rows <= MAX_BARS:
            raise ValueError("Invalid intraday Parquet schema or row count")
        snapshot = json.loads((schema.metadata or {}).get(METADATA_KEY, b"null"))
        if not isinstance(snapshot, dict) or snapshot.get("schemaVersion") != 1:
            raise ValueError("Missing version 1 TradeScope snapshot metadata")
        rows = archive.read().to_pylist()
    for row in rows:
        row["time"] = utc_text(row["time"])
    snapshot["bars"] = rows
    return snapshot


def validated_snapshot(source):
    snapshot = read_snapshot(source)
    with TemporaryDirectory() as directory:
        restored = Path(directory) / "snapshot.json"
        restored.write_text(json.dumps(snapshot, separators=(",", ":")), encoding="utf-8")
        _node("replay", restored)
    return snapshot


def unpack_snapshot(source, output):
    snapshot = validated_snapshot(source)
    with Path(output).open("x", encoding="utf-8") as target:
        json.dump(snapshot, target, separators=(",", ":"))
    return snapshot["sha256"]
