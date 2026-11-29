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
    prepare.add_argument("--regular-only", action="store_true", help="Discard bars outside generated session windows")
    action_input = prepare.add_mutually_exclusive_group()
    action_input.add_argument("--actions")
    action_input.add_argument("--alpaca-actions")
    prepare.add_argument("--actions-source")
    for name in ("pack", "unpack"):
        command = commands.add_parser(name)
        command.add_argument("input")
        command.add_argument("output")
    train = commands.add_parser("train", help="Evaluate and calibrate next-candle models from a Parquet archive")
    train.add_argument("input")
    train.add_argument("--as-of")
    for kind in ("quotes", "trades", "options", "futures"):
        train.add_argument(f"--{kind}")
    train.add_argument("--spread-aware", action="store_true")
    args = parser.parse_args()
    try:
        if args.command == "train":
            from market_models import train_research_models

            result = train_research_models(
                args.input, {key: getattr(args, key) for key in ("quotes", "trades", "options", "futures")},
                as_of=args.as_of, spread_aware=args.spread_aware,
            )
            print(json.dumps(result, indent=2, allow_nan=False))
            return
        if args.command == "prepare":
            if bool(args.actions) != bool(args.actions_source):
                parser.error("--actions and --actions-source must be supplied together")
            digest = prepare_snapshot(
                args.input, args.output, args.exchange, args.start, args.end, args.actions, args.actions_source,
                regular_only=args.regular_only, alpaca_actions=args.alpaca_actions,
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
