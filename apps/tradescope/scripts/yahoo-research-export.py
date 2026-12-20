"""Optional operator-run export; no automated access unless separately authorized."""
import json
import os
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

def main():
    if os.getenv("VERCEL") or os.getenv("RESEARCHOS_HOSTED_PRIVATE_ONLY") == "1" or os.getenv("FREE_DATA_PRIVATE_RESEARCH_ENABLED") != "1":
        raise ValueError("Local research not enabled")
    r = json.loads(os.getenv("FREE_DATA_RIGHTS_JSON", "{}")).get("yahoo", {})
    if not (r.get("research") is True and r.get("capture") is True and r.get("automatedAccess") is True and isinstance(r.get("reference"), str) and r["reference"].strip()):
        raise ValueError("Separate automated access and storage permission required")
    symbol, start, end = sys.argv[1:]
    first, last = date.fromisoformat(start), date.fromisoformat(end)
    from zoneinfo import ZoneInfo
    if not re.fullmatch(r"[A-Z][A-Z0-9.-]{0,11}", symbol) or not date(2016,1,1) <= first <= last < datetime.now(ZoneInfo("America/New_York")).date() or (last-first).days > 730:
        raise ValueError("Invalid range")
    root = Path(os.environ["FREE_DATA_YAHOO_ROOT"]).resolve(strict=True)
    repo = Path(__file__).resolve().parents[3]
    if not root.is_dir() or root == repo or repo in root.parents or (os.name != "nt" and root.stat().st_mode & 0o077):
        raise ValueError("Private directory required")
    import yfinance as yf
    frame = yf.Ticker(symbol).history(start=start, end=(last+timedelta(days=1)).isoformat(), interval="1d", auto_adjust=False, actions=False, raise_errors=True)
    rows = [{"date": index.date().isoformat(), **{k.lower(): float(row[k]) for k in ("Open","High","Low","Close","Volume")}} for index,row in frame.iterrows()]
    if not rows or len(rows)>1000:
        raise ValueError("Empty or oversized response")
    record = {"symbol":symbol,"start":start,"end":end,"adjustment":"auto_adjust_false","exportedAt":datetime.now(timezone.utc).isoformat(),"bars":rows}
    # Exclusive creation: never overwrite another export or symlink.
    fd = os.open(root/(symbol+".json"), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    try:
        with os.fdopen(fd,"w") as stream:
            json.dump(record,stream,allow_nan=False)
    except Exception:
        (root/(symbol+".json")).unlink(missing_ok=True)
        raise
    print("Private export written; gateway will validate range and OHLCV.")
if __name__ == "__main__":
    try:
        main()
    except Exception:
        print("Export failed: verify permission, dates, private directory and optional yfinance dependency.", file=sys.stderr)
        sys.exit(1)
