import asyncio
import os
import sys
from collections.abc import Callable
from http import HTTPStatus

from fastapi import FastAPI
from starlette.types import Message, Scope

_QUESTIONS = (
    "/api/health",
    "/api/projects",
    "/api/sessions",
    "/api/runs",
    "/api/settings/backup",
    "/api/settings/theme",
    "/api/remote-access",
    "/api/limits",
    "/api/nodes",
    "/api/analytics/tags",
    "/api/updates",
)


async def _ask(app: FastAPI, path: str) -> int:
    scope: Scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "GET",
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "root_path": "",
        "query_string": b"",
        "headers": [(b"host", b"localhost")],
        "client": ("127.0.0.1", 0),
        "server": ("127.0.0.1", 80),
    }
    statuses: list[int] = []

    async def receive() -> Message:
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message: Message) -> None:
        if message["type"] == "http.response.start":
            statuses.append(message["status"])

    await app(scope, receive, send)
    return statuses[0]


def run(build: Callable[[], FastAPI], when_left: Callable[[Callable[[], None]], None]) -> int:
    when_left(lambda: os._exit(1))
    app = build()
    for path in _QUESTIONS:
        status = asyncio.run(_ask(app, path))
        if status != HTTPStatus.OK:
            print(f"The new version answered {path} with {status}", file=sys.stderr)
            return 1
    return 0
