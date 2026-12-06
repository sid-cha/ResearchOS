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
    metadata = json.dumps(manifest, ensure_ascii=False, sort_keys=True).encode()
    return pa.Table.from_pylist(rows, schema=SCHEMA.with_metadata({
        b"researchos.archiveVersion": b"1",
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
    table = source.read()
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


def main():
    request = json.load(sys.stdin)
    dataset = request["dataset"]
    manifest = dataset["manifest"]
    target = Path(request["root"]) / (
        manifest["datasetId"] + "-" + manifest["datasetSha256"] + ".parquet"
    )
    expected = expected_table(dataset)
    created = archive(target, expected) if request["command"] == "archive" else None
    table, digest = read_archive(target, expected)
    result = {"archiveVersion": 1, "manifest": manifest, "parquetSha256": digest}
    if created is not None:
        result["created"] = created
    else:
        with duckdb.connect(config={"enable_external_access": "false", "threads": 1}) as db:
            db.register("events", table)
            rows = db.execute(
                """
                SELECT action, count(*) AS events, min(sequence), max(sequence)
                FROM events WHERE sequence <= ? GROUP BY action ORDER BY action
                """,
                [request["cutoff"]],
            ).fetchall()
        result["throughSequence"] = request["cutoff"]
        result["actions"] = [
            dict(action=action, eventCount=count, firstSequence=first, lastSequence=last)
            for action, count, first, last in rows
        ]
    print(json.dumps(result))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, duckdb.Error, pa.ArrowException):
        print("Private Parquet archive unavailable or failed verification", file=sys.stderr)
        sys.exit(1)
