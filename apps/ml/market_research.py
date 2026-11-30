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
    risk = commands.add_parser("risk", help="Calculate portfolio VaR and ES from aligned daily returns")
    risk.add_argument("input")
    risk.add_argument("--as-of", required=True)
    risk.add_argument("--horizon", type=int, default=1)
    risk.add_argument("--confidence", type=float, choices=(0.95, 0.975, 0.99), default=0.95)
    risk.add_argument("--paths", type=int, default=10000)
    risk.add_argument("--seed", type=int, default=0)
    args = parser.parse_args()
    try:
        if args.command == "risk":
            from portfolio_risk import load_portfolio_risk

            report = load_portfolio_risk(
                args.input, as_of=args.as_of, horizon=args.horizon, confidence=args.confidence,
                paths=args.paths, seed=args.seed,
            )
            print(json.dumps(report, indent=2, allow_nan=False))
            return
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
