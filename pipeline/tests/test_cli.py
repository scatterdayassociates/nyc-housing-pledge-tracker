import pytest

from pipeline.cli import STEPS, main


@pytest.mark.parametrize("step", [s for s in STEPS if s != "ingest"])
def test_stub_steps_run(step):
    assert main([step]) == 0


def test_ingest_requires_scope():
    with pytest.raises(SystemExit):
        main(["ingest"])
    assert main(["ingest", "--all"]) == 0
