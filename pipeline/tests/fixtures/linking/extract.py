"""Copy the raw rows behind the fixture projects out of a loaded database.

Run from the repository root after `pipeline ingest` and `pipeline link`:

    uv run --project pipeline python pipeline/tests/fixtures/linking/extract.py

It writes raw_records.json: each project's production rows, every record linked to it (any
status), the near misses that share its Building Identification Numbers, all tax lots and
milestones of its land use applications and reviews, and the condominium rows for its lots.
expected.yaml is written by hand and checked against these rows; this script never touches it.
"""

from __future__ import annotations

import json
from pathlib import Path

import yaml

from pipeline.db import connect
from pipeline.settings import load_settings

HERE = Path(__file__).parent
PROJECTS = [
    p["project_id"] for p in yaml.safe_load((HERE / "expected.yaml").read_text())["projects"]
]

SQL = """
with p as (select unnest(%(projects)s::text[]) as project_id),
hpd as (select substr(project_id, 5) as hpd_id from p),
b as (select * from core.buildings where project_id in (select project_id from p)),
bins as (select bin from b where bin is not null),
lots as (select bbl from b where bbl is not null union select base_bbl from b where base_bbl is not null),
linked as (select dataset_key, record_key from core.project_links where project_id in (select project_id from p)),
lu as (select r.payload->>'project_id' as landuse_id from raw.records r join linked l using (dataset_key, record_key) where r.dataset_key = 'landuse_projects'),
ceqr as (select upper(trim(r.payload->>'ceqr')) as ceqr from raw.records r join linked l using (dataset_key, record_key) where r.dataset_key = 'review_projects'),
lottery as (select r.payload->>'lottery_id' as lottery_id from raw.records r join linked l using (dataset_key, record_key) where r.dataset_key = 'lottery_buildings'),
now_jobs as (select split_part(r.payload->>'job_filing_number', '-', 1) as job from raw.records r join linked l using (dataset_key, record_key) where r.dataset_key = 'dob_now_filings')
select dataset_key, record_key, payload from raw.records r where
  (dataset_key in ('hpd_production_projects', 'hpd_production_buildings') and payload->>'project_id' in (select hpd_id from hpd))
  or (dataset_key, record_key) in (select dataset_key, record_key from linked)
  or (dataset_key = 'dob_now_filings' and (payload->>'bin' in (select bin from bins) or split_part(payload->>'job_filing_number', '-', 1) in (select job from now_jobs)))
  or (dataset_key = 'dob_legacy_filings' and payload->>'bin__' in (select bin from bins))
  or (dataset_key = 'housing_database' and payload->>'bin' in (select bin from bins))
  or (dataset_key in ('dob_now_certificates', 'dob_legacy_certificates') and payload->>'bin' in (select bin from bins))
  or (dataset_key = 'landuse_lots' and payload->>'project_id' in (select landuse_id from lu))
  or (dataset_key in ('review_milestones', 'review_locations') and upper(trim(payload->>'ceqr')) in (select ceqr from ceqr))
  or (dataset_key = 'lotteries' and payload->>'lottery_id' in (select lottery_id from lottery))
  or (dataset_key = 'condo_billing' and (payload->>'condo_billing_bbl' in (select bbl from lots) or payload->>'condo_base_bbl' in (select bbl from lots)))
order by dataset_key, record_key
"""


def main() -> None:
    with connect(load_settings().database_url) as conn:
        rows = conn.execute(SQL, {"projects": PROJECTS}).fetchall()
    records = [{"dataset_key": d, "record_key": k, "payload": p} for d, k, p in rows]
    (HERE / "raw_records.json").write_text(json.dumps(records, indent=0, sort_keys=True) + "\n")
    counts: dict[str, int] = {}
    for r in records:
        counts[r["dataset_key"]] = counts.get(r["dataset_key"], 0) + 1
    print(f"wrote {len(records)} rows: {counts}")


if __name__ == "__main__":
    main()
