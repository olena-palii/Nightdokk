import argparse
import asyncio
import logging
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import timedelta
from threading import Event, Thread
from types import FrameType

import uvicorn
from fastapi import FastAPI
from starlette.types import Lifespan

from nightdokk.adapters.sqlite.database import Database
from nightdokk.app.background import BackgroundLoop, Beside
from nightdokk.app.sessions import SessionService

_logger = logging.getLogger(__name__)
STOP_WAIT = timedelta(seconds=60)
_FIRST_RECOVERY_SECONDS = 10


def lifespan_of(
    database: Database,
    service: SessionService,
    jobs: BackgroundLoop,
    beside: tuple[Beside, ...],
) -> Lifespan[FastAPI]:
    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncGenerator[None]:
        stopped, tried_to_recover = Event(), Event()
        thread = Thread(target=jobs.run, args=(stopped, tried_to_recover), daemon=True)
        thread.start()
        guards = [Thread(target=loop.run, args=(stopped,), daemon=True) for loop in beside]
        for guard in guards:
            guard.start()
        await asyncio.to_thread(tried_to_recover.wait, _FIRST_RECOVERY_SECONDS)
        try:
            yield
        finally:
            service.starts.stop(STOP_WAIT.total_seconds())
            stopped.set()
            if not await asyncio.to_thread(service.starts.wait):
                _logger.warning("Sessions were still being prepared when the stop deadline passed")
            for guard in guards:
                await asyncio.to_thread(guard.join)
            database.close()

    return lifespan


class DockServer(uvicorn.Server):
    def __init__(
        self,
        app: FastAPI,
        sessions: SessionService,
        address: argparse.Namespace,
        headers: list[tuple[str, str]],
    ) -> None:
        super().__init__(
            uvicorn.Config(
                app,
                host=address.host,
                port=address.port,
                timeout_graceful_shutdown=address.stop_seconds,
                headers=headers,
                access_log=address.logs_requests,
            )
        )
        self._sessions = sessions
        self._stop_seconds: int = address.stop_seconds
        self.restart_requested = False

    def handle_exit(self, sig: int, frame: FrameType | None) -> None:
        self._sessions.starts.stop(self._stop_seconds)
        if self.restart_requested:
            self.restart_requested = False
            self.should_exit = False
        super().handle_exit(sig, frame)

    def restart(self, _signal: int, _frame: FrameType | None) -> None:
        self._sessions.starts.stop(self._stop_seconds)
        self.restart_requested = True
        self.should_exit = True
