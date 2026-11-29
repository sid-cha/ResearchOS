"""Commands for TradeScope local market research."""

import argparse
import json

from market_archive import pack_snapshot, prepare_snapshot, unpack_snapshot


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    prepare = commands.add_parser("prepare", help="Attach exchange sessions and create a checksummed snapshot")
    prepare.add_argument("input")
    prepare.add_argument("output")
    prepare.add_argument("--exchange", required=True)
    prepare.add_argument("--start", required=True)
    prepare.add_argument("--end", required=True)
    prepare.add_argument("--actions")
    prepare.add_argument("--actions-source")
    for name in ("pack", "unpack"):
        command = commands.add_parser(name)
        command.add_argument("input")
        command.add_argument("output")
    args = parser.parse_args()
    try:
        if args.command == "prepare":
            if bool(args.actions) != bool(args.actions_source):
                parser.error("--actions and --actions-source must be supplied together")
            digest = prepare_snapshot(
                args.input, args.output, args.exchange, args.start, args.end, args.actions, args.actions_source
            )
        elif args.command == "pack":
            digest = pack_snapshot(args.input, args.output)
        else:
            digest = unpack_snapshot(args.input, args.output)
        print(json.dumps({"snapshotSha256": digest}))
    except (ValueError, OSError, TypeError, KeyError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
