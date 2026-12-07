"""Verify the dataset and normalized-input fingerprints in a TradeScope MBO report."""
import hashlib
import json
import re
import sys

MAX_BYTES = 4 * 1024 * 1024


def digest(value):
    raw = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def verify(report):
    envelope = report["experiment"]
    fields = {"schemaVersion", "kind", "dataset", "throughSequence", "methodVersion", "inputs", "engine"}
    if (set(envelope) != fields | {"runStatus", "inputSha256"} or envelope["schemaVersion"] != 1
            or envelope["runStatus"] != "completed"
            or envelope["kind"] != report["kind"] or envelope["throughSequence"] != report["throughSequence"]):
        raise ValueError("MBO report and experiment identity disagree")
    manifest = report["manifest"]
    if envelope["dataset"] != {"id": manifest["datasetId"], "manifestSha256": digest(manifest)}:
        raise ValueError("MBO manifest fingerprint mismatch")
    engine = envelope["engine"]
    if engine is not None and (set(engine) != {"id", "version"} or engine["id"] != "market-core-cpp"
                               or (engine["version"] is not None and not re.fullmatch(r"\d+\.\d+\.\d+", engine["version"]))):
        raise ValueError("Unsupported MBO engine identity")
    if report["kind"] == "hypothetical-mbo-scenario":
        expected = {"initialCashTicks": report["initialCashTicks"], "orders": report["orders"]}
        if "schedule" in report:
            expected["schedule"] = report["schedule"]
        if "passive" in report:
            expected["passiveOrder"] = report["passive"]["settings"]
        if envelope["inputs"] != expected or envelope["methodVersion"] != "snapshot-ledger-v1":
            raise ValueError("MBO scenario inputs disagree")
    elif report["kind"] == "hypothetical-mbo-passive":
        inputs = envelope["inputs"]
        expected = dict(sequence=report["submissionSequence"], cancelSequence=report["cancelSequence"],
                        order=report["order"], latencyNs=report["latencyNs"])
        if "portfolio" in report:
            expected["opening"] = report["portfolio"]["opening"]
        if inputs != expected or envelope["methodVersion"] != "displayed-queue-v1":
            raise ValueError("MBO passive inputs disagree")
    else:
        raise ValueError("Unsupported MBO experiment kind")
    expected_hash = digest({key: envelope[key] for key in fields})
    if expected_hash != envelope["inputSha256"]:
        raise ValueError("MBO input fingerprint mismatch")
    return {"kind": report["kind"], "inputSha256": expected_hash, "inputsVerified": True}


if __name__ == "__main__":
    try:
        raw = sys.stdin.buffer.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise ValueError("MBO report exceeds 4 MiB")
        print(json.dumps(verify(json.loads(raw))))
    except (KeyError, ValueError, TypeError, AttributeError):
        print("MBO report failed input fingerprint verification", file=sys.stderr)
        sys.exit(1)
