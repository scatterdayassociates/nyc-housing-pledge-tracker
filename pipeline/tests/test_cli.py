import pytest

from pipeline.cli import STEPS, build_parser, main


def test_every_step_is_a_command():
    parser = build_parser()
    for step in STEPS:
        assert (
            parser.parse_args([step] if step not in ("ingest",) else [step, "--all"]).step == step
        )


def test_ingest_requires_scope():
    with pytest.raises(SystemExit):
        main(["ingest"])


def test_ingest_rejects_unknown_dataset(monkeypatch):
    assert main(["ingest", "--dataset", "no_such_dataset"]) == 2
