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


def _portal(rows, updated_at=1_790_000_000, ids=None):
    """A fake portal serving rows. A request for row ids alone gets the ids the source lists
    now: by default those of rows."""
    seen = []
    listed = [row[":id"] for row in rows] if ids is None else ids

    def handler(request):
        params = dict(request.url.params)
        seen.append(params)
        if request.url.path.startswith("/api/views/"):
            return httpx.Response(200, json={"rowsUpdatedAt": updated_at, "columns": []})
        if params.get("$select") == ":id":
            return httpx.Response(200, json=[{":id": i} for i in listed])
        return httpx.Response(200, json=rows)

    return SocrataClient("t", transport=httpx.MockTransport(handler), sleep=lambda s: None), seen


def test_ingest_records_run_and_second_incremental_run_uses_updated_at(conn):
    dataset = Dataset("inc_test", "cccc-3333", "I", "incremental", False)
    client, seen = _portal([{":id": "1", "a": "x"}])
    first = ingest_dataset(conn, client, dataset)
    assert (first.status, first.mode, first.inserted, first.total) == ("success", "full", 1, 1)
    seen.clear()
    second = ingest_dataset(conn, client, dataset)
    assert second.mode == "incremental"
    pulls = [r for r in seen if r.get("$select") not in (None, ":id")]
    listings = [r for r in seen if r.get("$select") == ":id"]
    assert pulls and all(":updated_at >" in r["$where"] for r in pulls)
    assert listings and all(":updated_at" not in r.get("$where", "") for r in listings)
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


def _flagged(conn, key):
    return [
        k
        for (k,) in conn.execute(
            "select record_key from raw.records "
            "where dataset_key = %s and missing_since is not null order by record_key",
            (key,),
        ).fetchall()
    ]


def test_incremental_load_flags_rows_the_source_no_longer_lists(conn):
    dataset = Dataset("inc_missing_test", "ffff-6666", "I", "incremental", False)
    client, _ = _portal([{":id": "1", "a": "x"}, {":id": "2", "a": "y"}])
    ingest_dataset(conn, client, dataset)
    client, _ = _portal([], ids=["1", "2"])  # nothing changed, nothing left
    summary = ingest_dataset(conn, client, dataset)
    assert (summary.mode, summary.missing, summary.total) == ("incremental", 0, 2)
    client, _ = _portal([], ids=["1"])  # row 2 has left the source
    summary = ingest_dataset(conn, client, dataset)
    assert (summary.mode, summary.missing, summary.total) == ("incremental", 1, 1)
    assert _flagged(conn, dataset.key) == ["2"]


def test_reissued_dataset_retires_the_old_copies(conn):
    # December 2026: the Department of Buildings republished its filings, and every row came
    # back under a new id. The new copies are current; the old ones are flagged, not kept.
    dataset = Dataset("reissue_test", "gggg-7777", "R", "incremental", False)
    client, _ = _portal([{":id": "1", "a": "x"}, {":id": "2", "a": "y"}])
    ingest_dataset(conn, client, dataset)
    client, _ = _portal([{":id": "101", "a": "x"}, {":id": "102", "a": "y"}])
    summary = ingest_dataset(conn, client, dataset)
    assert (summary.mode, summary.inserted, summary.missing, summary.total) == (
        "incremental",
        2,
        2,
        2,
    )
    assert _flagged(conn, dataset.key) == ["1", "2"]


def test_incomplete_id_list_flags_nothing_and_fails_the_dataset(conn):
    dataset = Dataset("bad_list_test", "hhhh-8888", "L", "incremental", False)
    client, _ = _portal([{":id": "1", "a": "x"}, {":id": "2", "a": "y"}])
    ingest_dataset(conn, client, dataset)
    for rows, ids in (([{":id": "3", "a": "z"}], ["1", "2"]), ([], [])):
        # A fetched row missing from the list, or an empty list: the list can't be trusted.
        client, _ = _portal(rows, ids=ids)
        summary = ingest_dataset(conn, client, dataset)
        assert summary.status == "failed" and "incomplete" in summary.error
        assert _flagged(conn, dataset.key) == []
    keys = conn.execute(
        "select record_key from raw.records where dataset_key = %s order by 1", (dataset.key,)
    ).fetchall()
    assert keys == [("1",), ("2",)]
