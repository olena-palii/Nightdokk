import argparse
from types import FrameType

import uvicorn
from fastapi import FastAPI

from nightdokk.app.sessions import SessionService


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
