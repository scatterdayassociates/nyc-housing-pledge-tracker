"""The one loader for New York City Open Data (Socrata) datasets.

Pages through a dataset ordered by :id, sends the app token on every request, retries with
backoff, filters at the source, pulls incrementally on :updated_at where the catalog says so,
and upserts rows into raw.records (with history for datasets marked track_changes).

Every load, full or incremental, flags the rows the source no longer has. An incremental load
learns which rows those are by listing the row ids the source has now, which is a few small
pages. This matters when a publisher reissues a dataset: every row comes back under a new id,
and without the list the old copies would stay current beside the new ones.
"""

from __future__ import annotations

import hashlib
import json
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import psycopg

from pipeline.catalog import Dataset

PORTAL = "https://data.cityofnewyork.us"
PAGE_SIZE = 50_000
MAX_TRIES = 5
RETRY_STATUSES = {429, 500, 502, 503, 504}
PAUSE_BETWEEN_PAGES = 0.5  # seconds; be polite to the portal
# Incremental pulls start a little before the last successful run, to cover clock skew.
INCREMENTAL_OVERLAP = timedelta(minutes=15)


class SocrataError(RuntimeError):
    pass


class SocrataClient:
    def __init__(
        self,
        app_token: str,
        *,
        cache_dir: Path | None = None,
        transport: httpx.BaseTransport | None = None,
        sleep: Callable[[float], None] = time.sleep,
        max_tries: int = MAX_TRIES,
    ) -> None:
        if not app_token:
            raise SocrataError(
                "SOCRATA_APP_TOKEN is not set; every Open Data request must send it."
            )
        self._http = httpx.Client(
            base_url=PORTAL,
            headers={"X-App-Token": app_token, "Accept": "application/json"},
            timeout=httpx.Timeout(120.0, connect=20.0),
            transport=transport,
        )
        self._cache_dir = cache_dir
        self._sleep = sleep
        self._max_tries = max_tries

    def get_json(self, path: str, params: dict[str, str] | None = None):
        cache_file = self._cache_file(path, params)
        if cache_file and cache_file.exists():
            return json.loads(cache_file.read_text())
        last_error: str = ""
        for attempt in range(self._max_tries):
            try:
                response = self._http.get(path, params=params)
            except httpx.TransportError as exc:
                last_error = f"{type(exc).__name__}: {exc}"
            else:
                if response.status_code == 200:
                    if cache_file:
                        cache_file.parent.mkdir(parents=True, exist_ok=True)
                        cache_file.write_text(response.text)
                    return response.json()
                if response.status_code not in RETRY_STATUSES:
                    raise SocrataError(
                        f"{path} returned {response.status_code}: {response.text[:300]}"
                    )
                last_error = f"status {response.status_code}"
                retry_after = response.headers.get("Retry-After", "")
                if retry_after.isdigit() and attempt < self._max_tries - 1:
                    self._sleep(float(retry_after))
                    continue
            if attempt < self._max_tries - 1:
                self._sleep(2.0**attempt)
        raise SocrataError(f"{path} failed after {self._max_tries} tries ({last_error})")

    def metadata(self, identifier: str) -> dict:
        return self.get_json(f"/api/views/{identifier}.json")

    def rows(self, dataset: Dataset, updated_since: datetime | None = None) -> Iterator[list[dict]]:
        """Yield pages of rows for a dataset."""
        return self._pages(dataset, updated_since, ids_only=False)

    def row_ids(self, dataset: Dataset) -> Iterator[list[str]]:
        """Yield pages of the row ids the source has now, under the dataset's filter."""
        for page in self._pages(dataset, None, ids_only=True):
            yield [row[":id"] for row in page if row.get(":id")]

    def _pages(
        self, dataset: Dataset, updated_since: datetime | None, *, ids_only: bool
    ) -> Iterator[list[dict]]:
        offset = 0
        while True:
            params = build_params(
                dataset, updated_since, offset=offset, limit=PAGE_SIZE, ids_only=ids_only
            )
            page = self.get_json(f"/resource/{dataset.identifier}.json", params)
            if page:
                yield page
            if len(page) < PAGE_SIZE:
                return
            offset += PAGE_SIZE
            self._sleep(PAUSE_BETWEEN_PAGES)

    def _cache_file(self, path: str, params: dict[str, str] | None) -> Path | None:
        if not self._cache_dir:
            return None
        key = hashlib.sha256((path + json.dumps(params or {}, sort_keys=True)).encode()).hexdigest()
        return self._cache_dir / f"{key}.json"


def soql_timestamp(moment: datetime) -> str:
    """Socrata compares :updated_at as a floating timestamp in Coordinated Universal Time."""
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S")


def build_params(
    dataset: Dataset,
    updated_since: datetime | None,
    *,
    offset: int,
    limit: int,
    ids_only: bool = False,
) -> dict[str, str]:
    if ids_only:
        select = ":id"
    elif dataset.select:
        select = ":id, :updated_at, " + ", ".join(dataset.select)
    else:
        select = ":*, *"
    clauses = []
    if dataset.filter:
        clauses.append(f"({dataset.filter})")
    if updated_since is not None:
        clauses.append(f":updated_at > '{soql_timestamp(updated_since)}'")
    params = {"$select": select, "$order": ":id", "$limit": str(limit), "$offset": str(offset)}
    if clauses:
        params["$where"] = " and ".join(clauses)
    return params


def split_row(row: dict) -> tuple[str, dict]:
    """Separate the portal's row id from the row's own columns (system fields start with ':')."""
    record_key = row.get(":id")
    if not record_key:
        raise SocrataError("row has no :id")
    return record_key, {k: v for k, v in row.items() if not k.startswith(":")}


def payload_hash(payload: dict) -> str:
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(encoded.encode()).hexdigest()


def missing_columns(dataset: Dataset, metadata: dict) -> list[str]:
    available = {column["fieldName"] for column in metadata.get("columns", [])}
    return [column for column in dataset.select if column not in available]


@dataclass
class PageResult:
    fetched: int = 0
    inserted: int = 0
    changed: int = 0


def upsert_page(conn: psycopg.Connection, dataset: Dataset, rows: list[dict]) -> PageResult:
    """Upsert one page of rows into raw.records inside the caller's transaction."""
    staged: dict[str, tuple[str, str]] = {}
    for row in rows:
        record_key, payload = split_row(row)
        staged[record_key] = (json.dumps(payload, ensure_ascii=False), payload_hash(payload))
    with conn.cursor() as cur:
        cur.execute(
            "create temp table if not exists stage_records "
            "(record_key text primary key, payload jsonb not null, payload_hash text not null) "
            "on commit drop"
        )
        cur.execute("truncate stage_records")
        cur.execute(
            "create temp table if not exists run_keys (record_key text primary key) on commit drop"
        )
        with cur.copy("copy stage_records (record_key, payload, payload_hash) from stdin") as copy:
            for record_key, (payload, digest) in staged.items():
                copy.write_row((record_key, payload, digest))
        cur.execute(
            """
            select
              count(*) filter (where r.record_key is null),
              count(*) filter (where r.record_key is not null and r.payload_hash <> s.payload_hash)
            from stage_records s
            left join raw.records r on r.dataset_key = %s and r.record_key = s.record_key
            """,
            (dataset.key,),
        )
        inserted, changed = cur.fetchone()
        if dataset.track_changes:
            cur.execute(
                """
                insert into raw.record_history (dataset_key, record_key, payload)
                select %s, s.record_key, s.payload
                from stage_records s
                left join raw.records r on r.dataset_key = %s and r.record_key = s.record_key
                where r.record_key is null or r.payload_hash <> s.payload_hash
                """,
                (dataset.key, dataset.key),
            )
        cur.execute(
            """
            insert into raw.records as r (dataset_key, record_key, payload, payload_hash)
            select %s, record_key, payload, payload_hash from stage_records
            on conflict (dataset_key, record_key) do update
              set payload = excluded.payload,
                  payload_hash = excluded.payload_hash,
                  last_seen_at = now(),
                  missing_since = null
              where r.payload_hash <> excluded.payload_hash or r.missing_since is not null
            """,
            (dataset.key,),
        )
        cur.execute(
            "insert into run_keys (record_key) select record_key from stage_records "
            "on conflict do nothing"
        )
    return PageResult(fetched=len(rows), inserted=inserted, changed=changed)


def start_run_keys(conn: psycopg.Connection) -> None:
    """A temporary list of every record key fetched in this dataset run."""
    with conn.cursor() as cur:
        cur.execute(
            "create temp table if not exists run_keys (record_key text primary key) on commit drop"
        )
        cur.execute("truncate run_keys")


def list_current_keys(conn: psycopg.Connection, client: SocrataClient, dataset: Dataset) -> int:
    """For an incremental load: add every row id the source has now to run_keys, so
    mark_missing can flag the rest. Returns how many ids the source listed."""
    listed = 0
    with conn.cursor() as cur:
        cur.execute(
            # No key: a row can repeat across pages if the source changes while it is paged.
            "create temp table if not exists listed_keys (record_key text not null) on commit drop"
        )
        cur.execute("truncate listed_keys")
        for ids in client.row_ids(dataset):
            with cur.copy("copy listed_keys (record_key) from stdin") as copy:
                for record_key in ids:
                    copy.write_row((record_key,))
            listed += len(ids)
        # Every row this run just fetched must be on the list; if not, the list is unreliable
        # and nothing is flagged.
        cur.execute(
            "select count(*) from run_keys k "
            "where not exists (select 1 from listed_keys l where l.record_key = k.record_key)"
        )
        unlisted = cur.fetchone()[0]
        if listed == 0 or unlisted:
            raise SocrataError(
                f"the source's list of row ids is incomplete ({listed:,} listed, "
                f"{unlisted:,} fetched rows not on it); no rows were flagged missing"
            )
        cur.execute(
            "insert into run_keys (record_key) select distinct record_key from listed_keys "
            "on conflict do nothing"
        )
    return listed


def mark_missing(conn: psycopg.Connection, dataset_key: str) -> int:
    """After a load, flag rows the source no longer has. Nothing is deleted."""
    with conn.cursor() as cur:
        cur.execute(
            """
            update raw.records r set missing_since = now()
            where r.dataset_key = %s and r.missing_since is null
              and not exists (select 1 from run_keys k where k.record_key = r.record_key)
            """,
            (dataset_key,),
        )
        return cur.rowcount


def last_success(conn: psycopg.Connection, dataset_key: str) -> datetime | None:
    with conn.cursor() as cur:
        cur.execute(
            "select max(started_at) from raw.dataset_runs where dataset_key = %s and status = 'success'",
            (dataset_key,),
        )
        return cur.fetchone()[0]


@dataclass
class RunSummary:
    dataset_key: str
    status: str
    mode: str
    fetched: int = 0
    inserted: int = 0
    changed: int = 0
    total: int = 0
    missing: int = 0
    error: str | None = None


def ingest_dataset(
    conn: psycopg.Connection, client: SocrataClient, dataset: Dataset, *, force_full: bool = False
) -> RunSummary:
    since = None
    if dataset.load == "incremental" and not force_full:
        previous = last_success(conn, dataset.key)
        since = previous - INCREMENTAL_OVERLAP if previous else None
    mode = "incremental" if since else "full"
    with conn.cursor() as cur:
        cur.execute(
            "insert into raw.dataset_runs (dataset_key, mode, updated_since) "
            "values (%s, %s, %s) returning run_id",
            (dataset.key, mode, since),
        )
        run_id = cur.fetchone()[0]
    conn.commit()
    summary = RunSummary(dataset.key, "running", mode)
    try:
        start_run_keys(conn)
        metadata = client.metadata(dataset.identifier)
        missing = missing_columns(dataset, metadata)
        if missing:
            raise SocrataError(f"columns not in the dataset's metadata: {', '.join(missing)}")
        updated_epoch = metadata.get("rowsUpdatedAt")
        source_updated_at = datetime.fromtimestamp(updated_epoch, UTC) if updated_epoch else None
        for page in client.rows(dataset, since):
            result = upsert_page(conn, dataset, page)
            summary.fetched += result.fetched
            summary.inserted += result.inserted
            summary.changed += result.changed
        if mode == "incremental":
            list_current_keys(conn, client, dataset)
        summary.missing = mark_missing(conn, dataset.key)
        with conn.cursor() as cur:
            cur.execute(
                "select count(*) from raw.records where dataset_key = %s and missing_since is null",
                (dataset.key,),
            )
            summary.total = cur.fetchone()[0]
            cur.execute(
                """
                update raw.dataset_runs
                set status = 'success', finished_at = now(), rows_fetched = %s, rows_inserted = %s,
                    rows_changed = %s, rows_total = %s, rows_missing = %s, source_updated_at = %s
                where run_id = %s
                """,
                (
                    summary.fetched,
                    summary.inserted,
                    summary.changed,
                    summary.total,
                    summary.missing,
                    source_updated_at,
                    run_id,
                ),
            )
        conn.commit()
        summary.status = "success"
    except Exception as exc:  # recorded, then the caller moves on to the next dataset
        conn.rollback()
        summary.status = "failed"
        summary.error = f"{type(exc).__name__}: {exc}"
        with conn.cursor() as cur:
            cur.execute(
                "update raw.dataset_runs set status = 'failed', finished_at = now(), error = %s "
                "where run_id = %s",
                (summary.error[:2000], run_id),
            )
        conn.commit()
    return summary
