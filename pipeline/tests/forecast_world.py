"""A small made-up history for the forecast tests: projects and project-level stage spans, as
`core.projects` and `core.stage_spans` would hold them.

Back-test day: June 30, 2024. On that day the visible pipeline is cand-1, later-1 (a housing
agency project that starts in March 2025), zone-1 (in land use review until December 2024) and
zone-2 (certified in March 2024). soon-1 is first seen in August 2024.
"""

from datetime import date, timedelta

import pandas as pd

from pipeline.model import forecast as fc

CITY = "city_financed_new"
REQUIRED = "tax_incentive_421a_485x"
BACK = date(2024, 6, 30)
LIVE = date(2026, 6, 30)

SETTINGS = fc.Settings(
    runs=400,
    seed=7,
    last_fiscal_year=2029,
    arrival_window_months=24,
    cohort_since=date(2014, 1, 1),
    sizes_started_since=date(2014, 1, 1),
    swing_since_fiscal_year=2016,
    city_rules=(CITY,),
    required_rules=(REQUIRED,),
)


def project(project_id, *, start=None, homes=100, path="as_of_right", candidate=False,
            visible=None, rule=CITY):  # fmt: skip
    return {
        "project_id": project_id,
        "channel": "city_financed" if rule == CITY else "required_share",
        "rule_id": rule,
        "path": path,
        "is_candidate": candidate,
        "is_new_construction": True,
        "start_date": start,
        "counted_homes": homes,
        "visible_on": visible,
    }


def span(project_id, stage, entered, exited=None):
    return {"project_id": project_id, "stage": stage, "entered_on": entered, "exited_on": exited}


def world() -> tuple[pd.DataFrame, pd.DataFrame]:
    projects, spans = [], []
    # Six rezoning projects that went through every stage and started from 2017 to 2019.
    for i in range(6):
        entered = date(2015, 1, 1) + timedelta(days=60 * i)
        certified = entered + timedelta(days=100 + 10 * i)
        approved = certified + timedelta(days=200)
        start = approved + timedelta(days=700 + 30 * i)
        projects.append(project(f"rez-{i}", start=start, homes=150 + 10 * i, path="rezoning",
                                visible=entered))  # fmt: skip
        spans += [
            span(f"rez-{i}", "precertification", entered, certified),
            span(f"rez-{i}", "land_use_review", certified, approved),
            span(f"rez-{i}", "predevelopment", approved, start),
        ]
    # Six as-of-right projects first seen at an environmental review, then started.
    for i in range(6):
        seen = date(2017, 1, 1) + timedelta(days=90 * i)
        projects.append(project(f"vis-{i}", start=seen + timedelta(days=400 + 50 * i),
                                homes=80 + 5 * i, visible=seen))  # fmt: skip
    # Six projects with no earlier record, started in the 24 months before the back-test day.
    for i in range(6):
        projects.append(project(f"new-{i}", start=date(2022, 9, 1) + timedelta(days=100 * i),
                                homes=60))  # fmt: skip
    # Thirteen required-share projects, six of them in the 24 months before the back-test day;
    # the last starts in June 2026.
    for i in range(13):
        projects.append(project(f"req-{i}", start=date(2022, 7, 15) + timedelta(days=120 * i),
                                homes=10, rule=REQUIRED))  # fmt: skip
    # The pipeline.
    projects += [
        project("cand-1", homes=80, candidate=True, visible=date(2023, 1, 1)),
        project("later-1", start=date(2025, 3, 1), homes=120, visible=date(2023, 6, 1)),
        project("zone-1", homes=None, path="rezoning", candidate=True, visible=date(2023, 1, 1)),
        project("zone-2", homes=None, path="rezoning", candidate=True, visible=date(2023, 3, 1)),
        project("soon-1", homes=90, candidate=True, visible=date(2024, 8, 1)),
    ]
    spans += [
        span("zone-1", "precertification", date(2023, 1, 1), date(2023, 6, 1)),
        span("zone-1", "land_use_review", date(2023, 6, 1), date(2024, 12, 1)),
        span("zone-2", "precertification", date(2023, 3, 1), date(2024, 3, 1)),
    ]
    return pd.DataFrame(projects), pd.DataFrame(spans)
