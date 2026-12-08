"""Local Arrow/Parquet archive for a manifest verified by the Node importer."""
import hashlib
import json
import os
from pathlib import Path
import stat
import sys
import tempfile

import duckdb
import pyarrow as pa
import pyarrow.parquet as pq

SCHEMA = pa.schema([
    ("sequence", pa.int64()), ("eventTimeNs", pa.int64()),
    ("action", pa.string()), ("orderId", pa.string()), ("side", pa.string()),
    ("priceTicks", pa.int64()), ("quantity", pa.int64()),
])
MAX_ARCHIVE = 8 * 1024 * 1024


def expected_table(dataset):
    manifest = dataset["manifest"]
    rows = [{**event, "eventTimeNs": int(event["eventTimeNs"])}
            for event in dataset["normalized"]["events"]]
    schema, version = SCHEMA, b"1"
    if clock := dataset["normalized"].get("receiveClock"):
        schema, version = SCHEMA.append(pa.field("receivedTimeNs", pa.int64())), b"2"
        for row, timestamp in zip(rows, clock["timestampsNs"], strict=True):
            row["receivedTimeNs"] = None if timestamp is None else int(timestamp)
    if source := dataset["normalized"].get("sourceFrames"):
        schema, version = SCHEMA.append(pa.field("sourceFrameOrdinal", pa.int64())), b"3"
        for row, ordinal in zip(rows, source["ordinals"], strict=True):
            row["sourceFrameOrdinal"] = ordinal
        if transport := source.get("transport"):
            schema, version = schema.append(pa.field("sourceMessageSequence", pa.uint64())), b"4"
            first = int(transport["firstSequence"])
            for row in rows:
                row["sourceMessageSequence"] = first + row["sourceFrameOrdinal"] - 1
    metadata = json.dumps(manifest, ensure_ascii=False, sort_keys=True).encode()
    return pa.Table.from_pylist(rows, schema=schema.with_metadata({
        b"researchos.archiveVersion": version,
        b"researchos.manifest": metadata,
    }))


def read_archive(target, expected):
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    with os.fdopen(os.open(target, flags), "rb") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size > MAX_ARCHIVE:
            raise ValueError("Invalid archive file")
        data = stream.read(MAX_ARCHIVE + 1)
    if len(data) > MAX_ARCHIVE:
        raise ValueError("Archive exceeds size limit")
    source = pq.ParquetFile(pa.BufferReader(data))
    if source.metadata.num_rows != expected.num_rows or not source.schema_arrow.equals(
        expected.schema, check_metadata=True
    ):
        raise ValueError("Archive schema or manifest mismatch")
    table = source.read(use_threads=False)
    if not table.equals(expected, check_metadata=True):
        raise ValueError("Archive event mismatch")
    return table, hashlib.sha256(data).hexdigest()


def archive(target, expected):
    fd, temp = tempfile.mkstemp(prefix=".parquet-", dir=target.parent)
    created = False
    try:
        with os.fdopen(fd, "wb") as stream:
            pq.write_table(expected, stream, compression="zstd")
            stream.flush()
            os.fsync(stream.fileno())
        read_archive(temp, expected)
        try:
            os.link(temp, target)
            created = True
        except FileExistsError:
            pass
    finally:
        os.unlink(temp)
    return created


def archive_path(root, manifest):
    return Path(root) / (manifest["datasetId"] + "-" + manifest["datasetSha256"] + ".parquet")


def query_actions(db, table, cutoff, *, column="sequence"):
    if column not in ("sequence", "receivedTimeNs", "sourceFrameOrdinal", "sourceMessageSequence"):
        raise ValueError("Unsupported archive filter")
    db.register("events", table)
    try:
        rows = db.execute(
            f"""
            SELECT action, count(*) AS events, min(sequence), max(sequence)
            FROM events WHERE {column} <= ? GROUP BY action ORDER BY action
            """,
            [cutoff],
        ).fetchall()
    finally:
        db.unregister("events")
    return [dict(action=action, eventCount=count, firstSequence=first, lastSequence=last)
            for action, count, first, last in rows]


def query_sessions(request):
    partitions = []
    totals = {}
    with duckdb.connect(config={"enable_external_access": "false", "threads": 1}) as db:
        for dataset in request["datasets"]:
            manifest = dataset["manifest"]
            result = {"datasetId": manifest["datasetId"], "datasetSha256": manifest["datasetSha256"],
                      "session": manifest["session"]}
            try:
                table, digest = read_archive(archive_path(request["root"], manifest), expected_table(dataset))
                actions = query_actions(db, table, manifest["lastSequence"])
            except FileNotFoundError:
                partitions.append({**result, "status": "archive-missing"})
                continue
            except (OSError, ValueError, duckdb.Error, pa.ArrowException):
                partitions.append({**result, "status": "archive-unverified"})
                continue
            partitions.append({**result, "status": "verified", "parquetSha256": digest, "actions": actions,
                               "partitionArchiveVersion": int(table.schema.metadata[b"researchos.archiveVersion"])})
            for action in actions:
                key = action["action"]
                totals[key] = totals.get(key, 0) + action["eventCount"]
    count = sum(row["status"] == "verified" for row in partitions)
    coverage = "no-matching-sessions" if not partitions else "complete" if count == len(partitions) else "partial"
    return {"archiveVersion": 1, "filter": request["filter"], "coverage": coverage, "coverageScope": "matching-catalog-sessions",
            "verifiedSessions": count, "partitions": partitions,
            "totalActions": totals if coverage == "complete" else None}


def process_partition_stream():
    header = json.loads(sys.stdin.readline())
    root = Path(header["root"])
    command = header["command"]
    cutoff = header.get("sourceCutoff")
    transport = header.get("transport")
    column = "sourceMessageSequence" if transport else "sourceFrameOrdinal"
    archived = 0
    totals = {}
    verified = 0
    through = None
    digest_chain = hashlib.sha256()
    with duckdb.connect(config={"enable_external_access": "false", "threads": 1}) as db:
        for line in sys.stdin:
            row = json.loads(line)
            verified += 1
            part_manifest = {"datasetId": header["datasetId"], "manifestSha256": header["manifestSha256"],
                             "partition": verified, "partitionSha256": row["sha256"]}
            source = {"ordinals": row["ordinals"]}
            if transport:
                source["transport"] = transport
            expected = expected_table({"manifest": part_manifest, "normalized": {
                "events": row["events"], "sourceFrames": source}})
            target = root / f"archive-{verified}-{row['sha256']}.parquet"
            if command == "archive":
                archived += archive(target, expected)
            table, digest = read_archive(target, expected)
            digest_chain.update(bytes.fromhex(digest))
            if command == "query":
                for action in query_actions(db, table, int(cutoff), column=column):
                    key = action["action"]
                    totals[key] = totals.get(key, 0) + action["eventCount"]
                    through = max(through or 0, action["lastSequence"])
    if verified != header["partitions"]:
        raise ValueError("Incomplete ITCH partition archive stream")
    return {"schemaVersion": 1, "kind": "private-itch-partition-archive",
            "datasetId": header["datasetId"], "manifestSha256": header["manifestSha256"],
            "verifiedPartitions": verified, "archiveChainSha256": digest_chain.hexdigest(),
            **({"createdPartitions": archived} if command == "archive" else
               {"sourceCutoff": cutoff, "actions": totals, "projectedThroughSequence": through})}


def main():
    pa.set_cpu_count(1)
    pa.set_io_thread_count(1)
    if sys.argv[1:] == ["--capabilities"]:
        table = pa.table({"value": [1]})
        buffer = pa.BufferOutputStream()
        pq.write_table(table, buffer)
        recovered = pq.ParquetFile(pa.BufferReader(buffer.getvalue())).read(use_threads=False)
        with duckdb.connect(config={"enable_external_access": "false", "threads": 1}) as db:
            db.register("fixture", recovered)
            if db.execute("SELECT sum(value) FROM fixture").fetchone() != (1,):
                raise ValueError("Archive capability check failed")
        print(json.dumps({"schemaVersion": 1, "engine": "private-mbo-archive", "engineVersion": "1.2.0",
                          "archiveVersions": [1, 2, 3, 4]}))
        return
    if sys.argv[1:] == ["--partition-stream"]:
        print(json.dumps(process_partition_stream()))
        return
    request = json.load(sys.stdin)
    if request["command"] == "query-sessions":
        print(json.dumps(query_sessions(request)))
        return
    dataset = request["dataset"]
    manifest = dataset["manifest"]
    target = archive_path(request["root"], manifest)
    expected = expected_table(dataset)
    created = archive(target, expected) if request["command"] == "archive" else None
    table, digest = read_archive(target, expected)
    result = {"archiveVersion": int(table.schema.metadata[b"researchos.archiveVersion"]),
              "manifest": manifest, "parquetSha256": digest}
    if created is not None:
        result["created"] = created
    elif request["command"] == "received":
        cutoff = request["throughReceiveNs"]
        with duckdb.connect(config={"enable_external_access": "false", "threads": 1}) as db:
            result["receivedActions"] = query_actions(db, table, int(cutoff), column="receivedTimeNs")
        result["throughReceiveNs"] = cutoff
        result["coverageScope"] = "recorded-receive-clock-only"
    elif request["command"] == "source-cutoff":
        cutoff = request["throughSource"]
        transport = "sourceMessageSequence" in table.column_names
        column = "sourceMessageSequence" if transport else "sourceFrameOrdinal"
        with duckdb.connect(config={"enable_external_access": "false", "threads": 1}) as db:
            actions = query_actions(db, table, int(cutoff), column=column)
        result.update({
            "throughSource": cutoff, "sourceAxis": "moldudp64-message-sequence" if transport else "file-frame-ordinal",
            "coverageScope": "projected-book-events-from-supplied-capture",
            "actions": actions, "projectedThroughSequence": max((row["lastSequence"] for row in actions), default=None),
        })
    else:
        with duckdb.connect(config={"enable_external_access": "false", "threads": 1}) as db:
            result["actions"] = query_actions(db, table, request["cutoff"])
        result["throughSequence"] = request["cutoff"]
    print(json.dumps(result))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, duckdb.Error, pa.ArrowException):
        print("Private Parquet archive unavailable or failed verification", file=sys.stderr)
        sys.exit(1)
