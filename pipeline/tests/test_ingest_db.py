import httpx

from pipeline.catalog import Dataset
from pipeline.sources.socrata import SocrataClient, ingest_dataset, upsert_page

TRACKED = Dataset("lotteries_test", "aaaa-1111", "T", "full", True)
PLAIN = Dataset("plain_test", "bbbb-2222", "P", "full", False)


def _history(conn, key):
    return conn.execute(
        "select count(*) from raw.record_history where dataset_key = %s", (key,)
    ).fetchone()[0]


def test_upsert_inserts_then_is_unchanged_on_repeat(conn):
    rows = [{":id": "1", "status": "Active"}, {":id": "2", "status": "Active"}]
    first = upsert_page(conn, PLAIN, rows)
    second = upsert_page(conn, PLAIN, rows)
    assert (first.inserted, first.changed) == (2, 0)
    assert (second.inserted, second.changed) == (0, 0)
    assert _history(conn, PLAIN.key) == 0


def test_changed_payload_updates_row_and_tracks_history(conn):
    upsert_page(conn, TRACKED, [{":id": "1", "status": "Active"}])
    result = upsert_page(conn, TRACKED, [{":id": "1", "status": "All Units Filled"}])
    assert result.changed == 1
    payload = conn.execute(
        "select payload->>'status' from raw.records where dataset_key = %s", (TRACKED.key,)
    ).fetchone()[0]
    assert payload == "All Units Filled"
    statuses = [
        r[0]
        for r in conn.execute(
            "select payload->>'status' from raw.record_history where dataset_key = %s "
            "order by changed_at, payload->>'status'",
            (TRACKED.key,),
        )
    ]
    assert sorted(statuses) == ["Active", "All Units Filled"]


def test_untracked_dataset_keeps_no_history(conn):
    upsert_page(conn, PLAIN, [{":id": "1", "status": "Active"}])
    upsert_page(conn, PLAIN, [{":id": "1", "status": "Closed"}])
    assert _history(conn, PLAIN.key) == 0


def _portal(rows, updated_at=1_790_000_000):
    seen = []

    def handler(request):
        seen.append(dict(request.url.params))
        if request.url.path.startswith("/api/views/"):
            return httpx.Response(200, json={"rowsUpdatedAt": updated_at, "columns": []})
        return httpx.Response(200, json=rows)

    return SocrataClient("t", transport=httpx.MockTransport(handler), sleep=lambda s: None), seen


def test_ingest_records_run_and_second_incremental_run_uses_updated_at(conn):
    dataset = Dataset("inc_test", "cccc-3333", "I", "incremental", False)
    client, seen = _portal([{":id": "1", "a": "x"}])
    first = ingest_dataset(conn, client, dataset)
    assert (first.status, first.mode, first.inserted, first.total) == ("success", "full", 1, 1)
    second = ingest_dataset(conn, client, dataset)
    assert second.mode == "incremental"
    assert ":updated_at >" in seen[-1]["$where"]
    status, source_updated = conn.execute(
        "select status, source_updated_at from raw.dataset_runs where dataset_key = %s "
        "order by run_id desc limit 1",
        (dataset.key,),
    ).fetchone()
    assert status == "success" and source_updated is not None


def test_failed_dataset_is_recorded(conn):
    dataset = Dataset("bad_test", "dddd-4444", "B", "full", False, select=("missing_column",))
    client, _ = _portal([])
    summary = ingest_dataset(conn, client, dataset)
    assert summary.status == "failed" and "missing_column" in summary.error
    status = conn.execute(
        "select status from raw.dataset_runs where dataset_key = %s", (dataset.key,)
    ).fetchone()[0]
    assert status == "failed"


def _row_versions(conn, key):
    # xmin changes whenever Postgres rewrites a row; unchanged rows must keep theirs.
    return dict(
        conn.execute(
            "select record_key, xmin::text from raw.records where dataset_key = %s", (key,)
        ).fetchall()
    )


def test_full_load_leaves_unchanged_rows_untouched_and_flags_missing(conn):
    dataset = Dataset("full_test", "eeee-5555", "F", "full", False)
    client, _ = _portal([{":id": "1", "a": "x"}, {":id": "2", "a": "y"}])
    ingest_dataset(conn, client, dataset)
    before = _row_versions(conn, dataset.key)

    client, _ = _portal([{":id": "1", "a": "x"}])  # row 2 has left the source
    summary = ingest_dataset(conn, client, dataset)
    assert (summary.changed, summary.missing, summary.total) == (0, 1, 1)
    assert _row_versions(conn, dataset.key)["1"] == before["1"]
    missing = conn.execute(
        "select record_key from raw.records where dataset_key = %s and missing_since is not null",
        (dataset.key,),
    ).fetchall()
    assert missing == [("2",)]

    client, _ = _portal([{":id": "1", "a": "x"}, {":id": "2", "a": "y"}])  # row 2 is back
    summary = ingest_dataset(conn, client, dataset)
    assert (summary.missing, summary.total) == (0, 2)


def test_incremental_load_never_flags_missing(conn):
    dataset = Dataset("inc_missing_test", "ffff-6666", "I", "incremental", False)
    client, _ = _portal([{":id": "1", "a": "x"}, {":id": "2", "a": "y"}])
    ingest_dataset(conn, client, dataset)
    client, _ = _portal([])
    summary = ingest_dataset(conn, client, dataset)
    assert (summary.mode, summary.missing, summary.total) == ("incremental", 0, 2)
