import asyncio
from typing import cast
from uuid import uuid4

import pytest
from fastapi import Request

from nightdokk.api import sessions
from nightdokk.app.sessions import SessionService
from nightdokk.core.models import DomainEvent, Session
from nightdokk.core.state_machine import SessionState


class _Starts:
    stopping = False


class _Quiet:
    starts = _Starts()
    archived_at = None
    orchestrator = None
    state = SessionState.RUNNING

    def get_session(self, _: object) -> Session:
        return cast(Session, self)

    def events_after(self, _: object, __: int) -> list[DomainEvent]:
        return []


class _Connected:
    async def is_disconnected(self) -> bool:
        return False


def test_a_quiet_stream_gives_a_sign_of_life_every_15_seconds(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    clock = [0.0]

    async def pass_time(seconds: float) -> None:
        clock[0] += seconds

    monkeypatch.setattr(sessions, "monotonic", lambda: clock[0])
    monkeypatch.setattr(sessions.asyncio, "sleep", pass_time)

    async def read_two() -> list[tuple[str, float]]:
        frames = sessions._event_frames(  # pyright: ignore[reportPrivateUsage]
            cast(SessionService, _Quiet()), uuid4(), cast(Request, _Connected()), 0
        )
        return [(await anext(frames), clock[0]), (await anext(frames), clock[0])]

    sign = "event: alive\ndata: {}\n\n"
    assert asyncio.run(read_two()) == [(sign, 15.0), (sign, 30.0)]
