from datetime import UTC, datetime

import httpx
import pytest

from pipeline.catalog import Dataset, load_catalog
from pipeline.sources.socrata import (
    PAGE_SIZE,
    SocrataClient,
    SocrataError,
    build_params,
    missing_columns,
    payload_hash,
    split_row,
)

FILTERED = Dataset("d", "abcd-1234", "D", "incremental", False, "job_type = 'NB'", ("a", "b"))
ALL_COLUMNS = Dataset("e", "efgh-5678", "E", "full", False)


def test_params_with_select_filter_and_incremental():
    params = build_params(
        FILTERED, datetime(2026, 12, 2, 15, 0, tzinfo=UTC), offset=50_000, limit=50_000
    )
    assert params["$select"] == ":id, :updated_at, a, b"
    assert params["$where"] == "(job_type = 'NB') and :updated_at > '2026-12-02T15:00:00'"
    assert params["$order"] == ":id"
    assert (params["$limit"], params["$offset"]) == ("50000", "50000")


def test_params_full_load_selects_everything_without_where():
    params = build_params(ALL_COLUMNS, None, offset=0, limit=10)
    assert params["$select"] == ":*, *"
    assert "$where" not in params


def test_params_for_listing_row_ids_keep_the_filter_only():
    params = build_params(FILTERED, None, offset=0, limit=10, ids_only=True)
    assert params["$select"] == ":id"
    assert params["$where"] == f"({FILTERED.filter})"
    assert params["$order"] == ":id"


def test_incremental_timestamp_is_converted_to_utc():
    from datetime import timedelta, timezone

    eastern = timezone(timedelta(hours=-5))
    params = build_params(FILTERED, datetime(2026, 12, 2, 10, 0, tzinfo=eastern), offset=0, limit=1)
    assert ":updated_at > '2026-12-02T15:00:00'" in params["$where"]


def test_split_row_drops_system_fields():
    key, payload = split_row({":id": "row-1", ":updated_at": 5, ":created_at": 1, "a": "x"})
    assert key == "row-1" and payload == {"a": "x"}
    with pytest.raises(SocrataError):
        split_row({"a": "x"})


def test_payload_hash_ignores_key_order():
    assert payload_hash({"a": 1, "b": 2}) == payload_hash({"b": 2, "a": 1})
    assert payload_hash({"a": 1}) != payload_hash({"a": 2})


def test_missing_columns():
    meta = {"columns": [{"fieldName": "a"}]}
    assert missing_columns(FILTERED, meta) == ["b"]
    assert missing_columns(ALL_COLUMNS, meta) == []


def _client(handler, **kwargs):
    return SocrataClient(
        "token", transport=httpx.MockTransport(handler), sleep=lambda s: None, **kwargs
    )


def test_token_sent_and_retries_until_success():
    calls = []

    def handler(request):
        calls.append(request.headers.get("X-App-Token"))
        return httpx.Response(503) if len(calls) < 3 else httpx.Response(200, json=[{"ok": 1}])

    assert _client(handler).get_json("/resource/x.json") == [{"ok": 1}]
    assert calls == ["token"] * 3


def test_gives_up_after_max_tries():
    client = _client(lambda r: httpx.Response(500), max_tries=3)
    with pytest.raises(SocrataError, match="after 3 tries"):
        client.get_json("/resource/x.json")


def test_client_error_is_not_retried():
    calls = []

    def handler(request):
        calls.append(1)
        return httpx.Response(400, text="bad query")

    with pytest.raises(SocrataError, match="400"):
        _client(handler).get_json("/resource/x.json")
    assert len(calls) == 1


def test_requires_token():
    with pytest.raises(SocrataError):
        SocrataClient("")


def test_pages_until_short_page():
    offsets = []

    def handler(request):
        offset = int(request.url.params["$offset"])
        offsets.append(offset)
        size = PAGE_SIZE if offset == 0 else 3
        return httpx.Response(200, json=[{":id": f"{offset}-{i}"} for i in range(size)])

    pages = list(_client(handler).rows(ALL_COLUMNS))
    assert offsets == [0, PAGE_SIZE] and [len(p) for p in pages] == [PAGE_SIZE, 3]


def test_cache_serves_repeat_requests(tmp_path):
    calls = []

    def handler(request):
        calls.append(1)
        return httpx.Response(200, json={"n": 1})

    client = _client(handler, cache_dir=tmp_path)
    assert client.get_json("/x", {"q": "1"}) == client.get_json("/x", {"q": "1"})
    assert len(calls) == 1


def test_catalog_is_complete():
    datasets = load_catalog()
    assert all(d.identifier for d in datasets)
    assert len({d.key for d in datasets}) == len(datasets)
    keys = {d.key for d in datasets}
    assert {"dob_now_permits", "dob_legacy_permits"}.isdisjoint(keys)
    assert {"hpd_production_buildings", "community_districts", "condo_billing"} <= keys
