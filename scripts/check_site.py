"""Validate the donation address and optionally alert on stale feeds."""

import argparse
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fetch_feeds import enabled_sources, read_json

ROOT = Path(__file__).resolve().parents[1]
ADDRESS = "0x53f8491377c8fd49248585ac845c95ac35c221ec"
ADDRESS_PATTERN = re.compile(r"0x[0-9a-f]{40,}", re.IGNORECASE)
ADDRESS_FILES = ("index.html", "links.html", "scripts/make_qr.py")
MAX_AGE = timedelta(hours=6)


def check_address():
    valid = True
    for name in ADDRESS_FILES:
        addresses = set(ADDRESS_PATTERN.findall((ROOT / name).read_text(encoding="utf-8")))
        if addresses != {ADDRESS}:
            print(f"{name}: donation address missing or different from the approved address")
            valid = False
    return valid


def check_freshness():
    now = datetime.now(timezone.utc)
    last_good = read_json("status.json").get("last_good", {})
    valid = True
    for source in enabled_sources():
        try:
            timestamp = datetime.fromisoformat(last_good[source])
            if timestamp.utcoffset() is None or timestamp > now:
                raise ValueError("Expected a past timestamp with a time zone")
        except (KeyError, TypeError, ValueError):
            print(f"{source}: no valid last successful fetch")
            valid = False
            continue
        if now - timestamp > MAX_AGE:
            print(f"{source}: last successful fetch is more than 6 hours old")
            valid = False
    return valid


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stale", action="store_true", help="also check feed freshness")
    args = parser.parse_args()
    address_ok = check_address()
    feeds_ok = not args.stale or check_freshness()
    return 0 if address_ok and feeds_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
