"""Command-line entry point: pipeline <step>."""

import argparse
import sys

STEPS = {
    "ingest": "Pull every dataset into raw.records and load seed files into core.",
    "geo": "Write the community district boundaries to web/public for the web app.",
    "link": "Match source records into projects, grade them and write the linking report.",
    "review": "Write queued links to a spreadsheet, or apply the decisions made in one.",
    "stages": "Derive milestones and stage spans.",
    "reconcile": "Compare started totals with the Mayor's Management Report (runs on core).",
    "marts": "Refresh the materialized views the web app reads.",
    "forecast": "Forecast homes started to Fiscal Year 2036, flag bottlenecks, score reforms.",
}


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
        if name == "review":
            p.add_argument("--apply", metavar="FILE", help="A filled-in review spreadsheet.")
            p.add_argument("--reviewer", default="David", help="Who made the decisions.")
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


REPORTS_DIR = "pipeline/reports"


def run_link() -> int:
    from datetime import date

    from pipeline.db import connect
    from pipeline.linking import link, report
    from pipeline.settings import load_settings

    settings = load_settings()
    with connect(settings.database_url) as conn:
        result = link.run(conn)
    summary = report.summary(result)
    text = report.markdown(summary, date.today())
    path = settings.repo_root / REPORTS_DIR / "linking.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    print(text)
    print(f"wrote {path.relative_to(settings.repo_root)}")
    return 0


METHOD_NOTES = "docs/method-notes.md"


def run_stages() -> int:
    from datetime import date

    from pipeline.db import connect
    from pipeline.model import benchmarks, report, run
    from pipeline.settings import load_settings

    settings = load_settings()
    notes = benchmarks.read_notes(settings.repo_root / METHOD_NOTES)
    with connect(settings.database_url) as conn:
        result = run.run(conn, notes)
    text = report.markdown(result, date.today())
    path = settings.repo_root / REPORTS_DIR / "stages.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    print(text)
    print(f"wrote {path.relative_to(settings.repo_root)}")
    missing = [c.comparison.measure for c in result.comparisons if c.needs_explanation]
    if missing:
        # A warning, not a failure: benchmarks inform the method page; reconcile is the gate.
        print(f"warning: large gaps without a method note: {', '.join(missing)}", file=sys.stderr)
    return 0


def run_reconcile() -> int:
    from datetime import date

    from pipeline.db import connect
    from pipeline.model import reconcile
    from pipeline.settings import load_settings

    settings = load_settings()
    with connect(settings.database_url) as conn:
        result = reconcile.run(conn)
    text = reconcile.markdown(result, date.today())
    path = settings.repo_root / REPORTS_DIR / "reconcile.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    print(text)
    print(f"wrote {path.relative_to(settings.repo_root)}")
    if result.stopped:
        print("reconcile stopped: the mart views will not be refreshed", file=sys.stderr)
        return 1
    return 0


def run_marts() -> int:
    from datetime import date

    from pipeline import marts
    from pipeline.db import connect
    from pipeline.settings import load_settings

    settings = load_settings()
    with connect(settings.database_url) as conn:
        try:
            summary = marts.run(conn)
        except marts.NotReconciled as exc:
            print(f"marts not refreshed: {exc}", file=sys.stderr)
            return 1
    text = marts.markdown(summary, date.today())
    path = settings.repo_root / REPORTS_DIR / "scoreboard.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    print(text)
    print(f"wrote {path.relative_to(settings.repo_root)}")
    return 0


def run_forecast() -> int:
    from datetime import date

    from pipeline.db import connect
    from pipeline.marts import NotReconciled
    from pipeline.model import forecast_run
    from pipeline.settings import load_settings

    settings = load_settings()
    config = forecast_run.load_config()
    today = date.today()
    with connect(settings.database_url) as conn:
        try:
            result, data = forecast_run.run(conn, config, today)
        except NotReconciled as exc:
            print(f"forecast not run: {exc}", file=sys.stderr)
            return 1
    text = forecast_run.markdown(result, data, config, today)
    path = settings.repo_root / REPORTS_DIR / "forecast.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    print(text)
    print(f"wrote {path.relative_to(settings.repo_root)}")
    if not result.backtest_passed:
        print("warning: the back-test missed; see the report", file=sys.stderr)
    return 0


def run_review(args: argparse.Namespace) -> int:
    from pathlib import Path

    from pipeline.db import connect
    from pipeline.linking import review
    from pipeline.settings import load_settings

    settings = load_settings()
    with connect(settings.database_url) as conn:
        if args.apply:
            try:
                decisions = review.read_decisions(Path(args.apply))
                saved = review.apply_decisions(conn, decisions, args.reviewer)
            except review.ReviewFileError as exc:
                print(f"review not applied: {exc}", file=sys.stderr)
                return 2
            print(f"saved {saved} decisions; run `pipeline link` to apply them")
            return 0
        path = settings.repo_root / REPORTS_DIR / "review_queue.csv"
        count = review.export_queue(conn, path)
    print(f"wrote {count} queued links to {path.relative_to(settings.repo_root)}")
    return 0


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    if args.step == "ingest":
        return run_ingest(args)
    if args.step == "geo":
        return run_geo()
    if args.step == "link":
        return run_link()
    if args.step == "review":
        return run_review(args)
    if args.step == "stages":
        return run_stages()
    if args.step == "reconcile":
        return run_reconcile()
    if args.step == "marts":
        return run_marts()
    if args.step == "forecast":
        return run_forecast()
    raise AssertionError(args.step)  # argparse accepts only the steps above
    return 0


if __name__ == "__main__":
    sys.exit(main())
