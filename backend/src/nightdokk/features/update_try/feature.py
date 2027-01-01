import asyncio
import json
import os
import sys
import traceback
from collections.abc import Callable, Generator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime
from http import HTTPStatus
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from starlette.types import Message, Scope

from nightdokk.core.models import TERMINAL_STATES
from nightdokk.features.update_try.sqlite import count_rows

_NEWEST = 3
_QUESTIONS = (
    "/api/health",
    "/api/projects",
    "/api/settings/backup",
    "/api/settings/theme",
    "/api/remote-access",
    "/api/limits",
    "/api/nodes",
    "/api/analytics/tags",
    "/api/updates",
)
_SESSION_DETAILS = ("/api/sessions/{}", "/api/sessions/{}/usage", "/api/sessions/{}/artifacts")
_EVENTS = "/api/sessions/{}/events/stream"
_RUN_DETAILS = ("/api/runs/{}", "/api/runs/{}/issues", "/api/runs/{}/resources")


@dataclass(frozen=True)
class Trial:
    database: Path
    migrate: Callable[[], None]
    build: Callable[[], FastAPI]


class TryFailedError(Exception):
    pass


async def _answer(app: FastAPI, address: str) -> tuple[int, bytes]:
    path, _, query = address.partition("?")
    scope: Scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "GET",
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "root_path": "",
        "query_string": query.encode(),
        "headers": [(b"host", b"localhost")],
        "client": ("127.0.0.1", 0),
        "server": ("127.0.0.1", 80),
    }
    statuses: list[int] = []
    body = bytearray()
    requests: list[Message] = [{"type": "http.request", "body": b"", "more_body": False}]

    async def receive() -> Message:
        if not requests:
            await asyncio.Event().wait()
        return requests.pop()

    async def send(message: Message) -> None:
        if message["type"] == "http.response.start":
            statuses.append(message["status"])
        else:
            body.extend(message.get("body", b""))

    await app(scope, receive, send)
    return statuses[0], bytes(body)


@contextmanager
def _without_the_data(step: str) -> Generator[None]:
    try:
        yield
    except TryFailedError:
        raise
    except Exception as error:
        lines = "".join(traceback.format_tb(error.__traceback__))
        raise TryFailedError(
            f"{lines}The new version failed on {step} with {type(error).__name__}"
        ) from None


def _ask(app: FastAPI, page: str, of: str = "") -> bytes:
    with _without_the_data(page):
        status, body = asyncio.run(_answer(app, page.format(of)))
    if status != HTTPStatus.OK:
        raise TryFailedError(f"The new version answered {page} with {status}")
    return body


def _newest(app: FastAPI, page: str) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = json.loads(_ask(app, page))
    return sorted(items, key=lambda item: datetime.fromisoformat(item["created_at"]), reverse=True)


def _ask_everything(app: FastAPI) -> None:
    for page in _QUESTIONS:
        _ask(app, page)
    sessions = _newest(app, "/api/sessions")
    ended = [session for session in sessions if session["state"] in TERMINAL_STATES]
    details = [(page, session) for session in sessions[:_NEWEST] for page in _SESSION_DETAILS]
    details += [(_EVENTS, session) for session in ended[:_NEWEST]]
    _ask(app, "/api/runs")
    runs = _newest(app, "/api/runs?kind=workflow")[:_NEWEST]
    details += [(page, run) for run in runs for page in _RUN_DETAILS]
    for page, item in details:
        _ask(app, page, item["id"])


def _migrate(trial: Trial) -> None:
    before = count_rows(trial.database)
    trial.migrate()
    after = count_rows(trial.database)
    changed = [
        f"{table} had {rows} rows before the migration and has {after.get(table, 'no table')} after"
        for table, rows in before.items()
        if after.get(table) != rows
    ]
    if changed:
        raise TryFailedError(f"The new version changes what is saved: {', '.join(changed)}")


def run(trial: Trial, when_left: Callable[[Callable[[], None]], None]) -> int:
    when_left(lambda: os._exit(1))
    try:
        with _without_the_data("the migration"):
            _migrate(trial)
        with _without_the_data("the start"):
            app = trial.build()
        _ask_everything(app)
    except TryFailedError as error:
        print(error, file=sys.stderr)
        return 1
    return 0
