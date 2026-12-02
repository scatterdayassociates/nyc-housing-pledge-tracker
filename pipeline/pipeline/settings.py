"""Settings from the environment, falling back to the repository-root .env file."""

import os
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]


def _read_env_file(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.exists():
        return values
    for raw_line in path.read_text().splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip().strip('"').strip("'")
    return values


@dataclass(frozen=True)
class Settings:
    database_url: str
    socrata_app_token: str
    http_cache: bool
    repo_root: Path = REPO_ROOT


def load_settings(env_file: Path | None = None) -> Settings:
    file_values = _read_env_file(env_file or REPO_ROOT / ".env")

    def get(name: str, default: str = "") -> str:
        return os.environ.get(name) or file_values.get(name) or default

    return Settings(
        database_url=get("DATABASE_URL"),
        socrata_app_token=get("SOCRATA_APP_TOKEN"),
        http_cache=get("PIPELINE_HTTP_CACHE") in ("1", "true", "yes"),
    )
