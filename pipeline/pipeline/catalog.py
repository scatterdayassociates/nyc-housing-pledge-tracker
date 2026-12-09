"""The dataset catalog in seeds/datasets.yaml, loaded into typed entries."""

from dataclasses import dataclass, field
from pathlib import Path

import yaml

from pipeline.settings import REPO_ROOT

DATASETS_FILE = REPO_ROOT / "seeds" / "datasets.yaml"
LOAD_MODES = ("full", "incremental")


@dataclass(frozen=True)
class Dataset:
    key: str
    identifier: str
    name: str
    load: str
    track_changes: bool
    filter: str | None = None
    select: tuple[str, ...] = field(default_factory=tuple)
    publisher: str | None = None


def load_catalog(path: Path = DATASETS_FILE) -> list[Dataset]:
    entries = yaml.safe_load(path.read_text())["datasets"]
    datasets: list[Dataset] = []
    seen: set[str] = set()
    for entry in entries:
        key = entry["key"]
        if key in seen:
            raise ValueError(f"duplicate dataset key {key}")
        seen.add(key)
        if not entry.get("identifier"):
            raise ValueError(f"dataset {key} has no identifier")
        if entry["load"] not in LOAD_MODES:
            raise ValueError(f"dataset {key} has unknown load mode {entry['load']!r}")
        datasets.append(
            Dataset(
                key=key,
                identifier=entry["identifier"],
                name=entry["name"],
                load=entry["load"],
                track_changes=bool(entry.get("track_changes", False)),
                filter=entry.get("filter"),
                select=tuple(entry.get("select") or ()),
                publisher=entry.get("publisher"),
            )
        )
    return datasets


PORTAL_PAGE = "https://data.cityofnewyork.us/d/{identifier}"


def load_manual_sources(path: Path = DATASETS_FILE) -> list[dict]:
    """Documents entered by hand: key, name, url and where their figures go."""
    entries = yaml.safe_load(path.read_text()).get("manual_sources") or []
    keys = [e["key"] for e in entries]
    if len(keys) != len(set(keys)):
        raise ValueError("duplicate manual source key")
    return entries
