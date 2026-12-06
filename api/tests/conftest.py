"""Shared fixtures for the API tests.

The tests run against whatever is reachable:
  * no Redis / no Postgres  -> the API must still answer (best-effort writes); the
                               Redis- and Postgres-specific tests are skipped;
  * with both (CI provides them as service containers) -> everything runs.

The engine is whichever `app.main` picked: the compiled C++ module when it is on the
path, otherwise the Python stub.
"""
import os
import pathlib
import sys

import pytest

# Tests never call public services (OSRM, Open-Meteo): straight-line routing and the
# committed weather snapshot. Set before the app is imported (it reads these at import).
os.environ.setdefault("ROUTING_MODE", "haversine")
os.environ.setdefault("WEATHER_MODE", "snapshot")

API_DIR = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(API_DIR))            # so `import app.main` works from any cwd

from fastapi.testclient import TestClient  # noqa: E402

from app import db, main  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(main.app) as c:         # `with` runs the startup hook (creates tables)
        yield c


def _redis_up() -> bool:
    try:
        return bool(main.r.ping())
    except Exception:
        return False


def _postgres_up() -> bool:
    try:
        with db.engine.connect():
            return True
    except Exception:
        return False


requires_redis = pytest.mark.skipif(not _redis_up(), reason="Redis not reachable")
requires_postgres = pytest.mark.skipif(not _postgres_up(), reason="Postgres not reachable")
