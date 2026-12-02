import pytest

from pipeline.cli import NOT_BUILT, main


@pytest.mark.parametrize("step", sorted(NOT_BUILT))
def test_unbuilt_steps_run(step):
    assert main([step]) == 0


def test_ingest_requires_scope():
    with pytest.raises(SystemExit):
        main(["ingest"])


def test_ingest_rejects_unknown_dataset(monkeypatch):
    assert main(["ingest", "--dataset", "no_such_dataset"]) == 2
