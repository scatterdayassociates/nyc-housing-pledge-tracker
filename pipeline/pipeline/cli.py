"""Command-line entry point: pipeline <step>."""

import argparse
import sys

STEPS = {
    "ingest": "Pull every dataset into raw.records and load seed files into core.",
    "link": "Match source records into projects.",
    "stages": "Derive milestones and stage spans.",
    "reconcile": "Compare started totals with the Mayor's Management Report (runs on core).",
    "marts": "Refresh the materialized views the web app reads.",
    "forecast": "Run the forecast simulations.",
}


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="pipeline", description="Housing Pledge Tracker pipeline")
    sub = parser.add_subparsers(dest="step", required=True)
    for name, help_text in STEPS.items():
        p = sub.add_parser(name, help=help_text)
        if name == "ingest":
            group = p.add_mutually_exclusive_group(required=True)
            group.add_argument("--all", action="store_true", help="Ingest every dataset.")
            group.add_argument("--dataset", action="append", help="Ingest one dataset key.")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    print(f"pipeline {args.step}: not built yet (stub from milestone 0)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
