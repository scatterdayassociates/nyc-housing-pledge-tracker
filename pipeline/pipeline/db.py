"""Database connections for the pipeline (read and write)."""

import psycopg


def connect(database_url: str) -> psycopg.Connection:
    if not database_url:
        raise RuntimeError(
            "DATABASE_URL is not set. Copy .env.example to .env in the repository root."
        )
    return psycopg.connect(database_url)
