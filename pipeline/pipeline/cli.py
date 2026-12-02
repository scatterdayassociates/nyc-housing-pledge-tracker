"""Command-line entry point: pipeline <step>."""

import argparse
import sys

STEPS = {
    "ingest": "Pull every dataset into raw.records and load seed files into core.",
    "geo": "Write the community district boundaries to web/public for the web app.",
    "link": "Match source records into projects.",
    "stages": "Derive milestones and stage spans.",
    "reconcile": "Compare started totals with the Mayor's Management Report (runs on core).",
    "marts": "Refresh the materialized views the web app reads.",
    "forecast": "Run the forecast simulations.",
}
NOT_BUILT = {"link", "stages", "reconcile", "marts", "forecast"}


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="pipeline", description="Housing Pledge Tracker pipeline")
    sub = parser.add_subparsers(dest="step", required=True)
    for name, help_text in STEPS.items():
        p = sub.add_parser(name, help=help_text)
        if name == "ingest":
            group = p.add_mutually_exclusive_group(required=True)
            group.add_argument("--all", action="store_true", help="Every dataset, then the seeds.")
            group.add_argument("--dataset", action="append", metavar="KEY", help="One dataset key.")
            group.add_argument("--seeds", action="store_true", help="Only the seed files.")
            p.add_argument("--full", action="store_true", help="Ignore incremental settings.")
    return parser


def run_ingest(args: argparse.Namespace) -> int:
    from pipeline.catalog import load_catalog
    from pipeline.db import connect
    from pipeline.settings import load_settings
    from pipeline.sources import seeds, socrata

    settings = load_settings()
    datasets = load_catalog()
    if args.dataset:
        unknown = set(args.dataset) - {d.key for d in datasets}
        if unknown:
            print(f"unknown dataset keys: {', '.join(sorted(unknown))}", file=sys.stderr)
            return 2
        datasets = [d for d in datasets if d.key in args.dataset]
    elif args.seeds:
        datasets = []

    failed = []
    with connect(settings.database_url) as conn:
        if datasets:
            cache_dir = settings.repo_root / ".cache" / "http" if settings.http_cache else None
            client = socrata.SocrataClient(settings.socrata_app_token, cache_dir=cache_dir)
            for dataset in datasets:
                s = socrata.ingest_dataset(conn, client, dataset, force_full=args.full)
                print(
                    f"{s.dataset_key:26} {s.status:8} {s.mode:12} fetched {s.fetched:>8,}  "
                    f"new {s.inserted:>8,}  changed {s.changed:>7,}  missing {s.missing:>6,}  "
                    f"total {s.total:>8,}" + (f"  {s.error}" if s.error else ""),
                    flush=True,
                )
                if s.status != "success":
                    failed.append(s.dataset_key)
        if args.all or args.seeds:
            try:
                counts = seeds.load_seeds(conn)
                print("seeds: " + ", ".join(f"{k} {v}" for k, v in counts.items()))
            except Exception as exc:
                conn.rollback()
                print(f"seeds failed: {type(exc).__name__}: {exc}", file=sys.stderr)
                failed.append("seeds")
    if failed:
        print(f"failed: {', '.join(failed)}", file=sys.stderr)
        return 1
    return 0


def run_geo() -> int:
    from pipeline.db import connect
    from pipeline.settings import load_settings
    from pipeline.sources.seeds import write_district_geojson

    settings = load_settings()
    path = settings.repo_root / "web" / "public" / "community-districts.geojson"
    with connect(settings.database_url) as conn:
        count = write_district_geojson(conn, path)
    print(f"wrote {count} districts to {path.relative_to(settings.repo_root)}")
    return 0


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    if args.step == "ingest":
        return run_ingest(args)
    if args.step == "geo":
        return run_geo()
    print(f"pipeline {args.step}: not built yet")
    return 0


if __name__ == "__main__":
    sys.exit(main())
