"""Versioned Python bridge and local end-to-end benchmark for QuantCore series."""
import argparse
import json
from itertools import zip_longest
import math
import os
from pathlib import Path
import subprocess
from time import perf_counter


def _invoke(*args, input_text=""):
    default = (Path(__file__).resolve().parents[2] / "engines" / "quant-core" / "build"
               / ("quant_series_cli.exe" if os.name == "nt" else "quant_series_cli"))
    binary = os.environ.get("QUANT_SERIES_CLI_PATH", str(default))
    try:
        result = subprocess.run([binary, *args], input=input_text, text=True,
                                capture_output=True, timeout=15, check=True)
    except FileNotFoundError as error:
        raise RuntimeError("QuantCore series CLI unavailable. Build it or set QUANT_SERIES_CLI_PATH.") from error
    except (subprocess.TimeoutExpired, subprocess.CalledProcessError, OSError) as error:
        raise RuntimeError("QuantCore series execution failed") from error
    report = json.loads(result.stdout)
    if report.get("schemaVersion") != 1 or report.get("engine") != "quant-core-cpp":
        raise RuntimeError("Unsupported QuantCore series response")
    return report


def capabilities():
    return _invoke("--capabilities")


def _encode_sample(value):
    if value is None:
        return "null"
    try:
        if type(value) in (int, float) and math.isfinite(value):
            return repr(float(value))
    except OverflowError:
        pass
    raise ValueError("Series samples must be finite numbers or None")


def analyze_series(values, *, window, alpha, probability, paired=None):
    if type(window) is not int or not 1 <= window <= 4096:
        raise ValueError("Window must be an integer from 1 to 4096")
    if (not isinstance(alpha, (int, float)) or not 0 < alpha <= 1
            or not isinstance(probability, (int, float)) or not 0 <= probability <= 1):
        raise ValueError("Invalid EWMA alpha or quantile probability")
    encoded = []
    missing = object()
    rows = ((value,) for value in values) if paired is None else zip_longest(values, paired, fillvalue=missing)
    for row in rows:
        if len(encoded) >= min(100000, 10000000 // window):
            raise ValueError("Series work exceeds supported limits")
        if any(value is missing for value in row):
            raise ValueError("Paired series must be aligned")
        encoded.append(" ".join(_encode_sample(value) for value in row))
    mode = [] if paired is None else ["--paired"]
    return _invoke(*mode, str(window), str(float(alpha)), str(float(probability)),
                   input_text="\n".join(encoded) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--benchmark", type=int, metavar="SAMPLES")
    args = parser.parse_args()
    if args.benchmark is None:
        print(json.dumps(capabilities()))
        return
    if not 1 <= args.benchmark <= 100000:
        parser.error("benchmark sample count must be 1 to 100000")
    start = perf_counter()
    report = analyze_series((100 + (i % 29) / 100 for i in range(args.benchmark)),
                            window=32, alpha=0.1, probability=0.5)
    print(json.dumps({"engine": report["engine"], "samples": args.benchmark,
                      "window": 32, "elapsedSeconds": perf_counter() - start,
                      "scope": "Python encoding, native execution, and JSON decoding"}))


if __name__ == "__main__":
    main()
