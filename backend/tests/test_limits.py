from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from demo.fakes import NOW, FakeProvider
from nightdokk.adapters.sqlite.catalog import SqliteNodeRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.usage import SqliteLimitRepository
from nightdokk.api.limits import build_limits_router
from nightdokk.app.catalog import CatalogService
from nightdokk.app.limits import QuotaRefresher
from nightdokk.core.models import LimitWindow


class CountingProvider(FakeProvider):
    def __init__(self) -> None:
        self.asked = 0

    def fetch_quota(self) -> list[LimitWindow]:
        self.asked += 1
        return [
            LimitWindow(
                provider="codex",
                account_id="default",
                window_kind="5h",
                remaining_pct=42,
                source="provider_telemetry",
                updated_at=NOW,
            )
        ]


def _limits(tmp_path: Path) -> SqliteLimitRepository:
    db = Database(tmp_path / "test.db")
    db.migrate()
    return SqliteLimitRepository(db)


def test_refresh_stores_the_quota_each_provider_reports(tmp_path: Path) -> None:
    limits, provider = _limits(tmp_path), CountingProvider()

    QuotaRefresher(limits, {"codex": provider}).refresh()

    (window,) = limits.list_limits()
    assert (window.provider, window.remaining_pct, provider.asked) == ("codex", 42, 1)


def test_reading_the_limits_asks_no_provider(tmp_path: Path) -> None:
    limits, provider = _limits(tmp_path), CountingProvider()
    QuotaRefresher(limits, {"codex": provider}).refresh()
    app = FastAPI()
    nodes = SqliteNodeRepository(Database(tmp_path / "test.db"))
    app.include_router(build_limits_router(CatalogService(nodes, limits)))

    response = TestClient(app).get("/api/limits")

    assert response.json()[0]["remaining_pct"] == 42
    assert provider.asked == 1
