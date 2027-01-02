import asyncio
from collections.abc import AsyncIterator, Iterator
from dataclasses import dataclass
from time import monotonic
from typing import Annotated, BinaryIO
from uuid import UUID

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import Field

from nightdokk.api.errors import UNAVAILABLE, http_errors
from nightdokk.app.runs import RunService, SessionUsage
from nightdokk.app.session_requests import (
    REQUEST_ERRORS,
    ArchivePreview,
    CreateSessionRequest,
    SessionFiles,
    SessionRequests,
)
from nightdokk.app.sessions import SessionService
from nightdokk.app.stream_files import ReplyFile
from nightdokk.core.models import Artifact, DomainEvent, DomainModel, Session
from nightdokk.core.ports import ProjectNotFoundError
from nightdokk.core.state_machine import TERMINAL_STATES, SessionState

MAX_REPLY_UPLOAD_BYTES = 25 * 1024 * 1024
SIGN_OF_LIFE_SECONDS = 15


class AcknowledgeStop(DomainModel):
    number: int = Field(ge=1)


class EventStreamResponse(StreamingResponse):
    media_type = "text/event-stream"


def _file_chunks(source: BinaryIO) -> Iterator[bytes]:
    with source:
        while chunk := source.read(64 * 1024):
            yield chunk


@dataclass(frozen=True)
class SessionApi:
    service: SessionService
    requests: SessionRequests
    runs: RunService


def _read_uploads(files: list[UploadFile]) -> tuple[ReplyFile, ...]:
    remaining = MAX_REPLY_UPLOAD_BYTES
    uploads: list[ReplyFile] = []
    for file in files:
        if file.size is not None and file.size > remaining:
            raise HTTPException(413, "Reply attachments exceed 25 MiB")
        content = file.file.read(remaining + 1)
        if len(content) > remaining:
            raise HTTPException(413, "Reply attachments exceed 25 MiB")
        remaining -= len(content)
        uploads.append(
            ReplyFile(file.filename or "", file.content_type or "application/octet-stream", content)
        )
    return tuple(uploads)


def _is_over(session: Session) -> bool:
    may_work_again = session.orchestrator is not None and session.state == SessionState.COMPLETED
    ended = session.state in TERMINAL_STATES and not may_work_again
    return ended or session.archived_at is not None


async def _event_frames(
    service: SessionService, session_id: UUID, request: Request, after_id: int
) -> AsyncIterator[str]:
    cursor = after_id
    sent = monotonic()
    while not service.starts.stopping and not await request.is_disconnected():
        session_before_events = await asyncio.to_thread(service.get_session, session_id)
        events = await asyncio.to_thread(service.events_after, session_id, cursor)
        for event in events:
            if service.starts.stopping:
                return
            cursor = event.id
            yield f"id: {event.id}\ndata: {event.model_dump_json()}\n\n"
            sent = monotonic()
        if _is_over(session_before_events):
            yield "event: over\ndata: {}\n\n"
            break
        if monotonic() - sent >= SIGN_OF_LIFE_SECONDS:
            yield "event: alive\ndata: {}\n\n"
            sent = monotonic()
        await asyncio.sleep(0.25)


def _last_event_id(request: Request) -> int:
    try:
        return int(request.headers.get("last-event-id", "0"))
    except ValueError as exc:
        raise HTTPException(400, "Invalid Last-Event-ID") from exc


def _build_end_router(requests: SessionRequests) -> APIRouter:
    router = APIRouter()

    @router.post("/{session_id}/stop/acknowledge")
    def acknowledge_stop(session_id: UUID, body: AcknowledgeStop) -> Session:
        with http_errors((LookupError, 404), (ValueError, 409), (UNAVAILABLE, 503)):
            return requests.acknowledge_stop(session_id, body.number)

    @router.post("/{session_id}/cancel")
    def cancel(session_id: UUID) -> Session:
        with http_errors((LookupError, 404), (ValueError, 409)):
            return requests.cancel(session_id)

    @router.get("/{session_id}/files")
    def files(session_id: UUID) -> SessionFiles:
        with http_errors((LookupError, 404)):
            return requests.files(session_id)

    @router.get("/{session_id}/archive")
    def preview_archive(session_id: UUID) -> ArchivePreview:
        with http_errors((LookupError, 404)):
            return requests.preview_archive(session_id)

    @router.post("/{session_id}/archive")
    def archive(session_id: UUID) -> Session:
        with http_errors((LookupError, 404), (ValueError, 409)):
            return requests.archive(session_id)

    return router


def build_sessions_router(api: SessionApi) -> APIRouter:
    router = APIRouter(prefix="/api/sessions", tags=["sessions"])
    service = api.service
    router.include_router(_build_end_router(api.requests))

    @router.post("", status_code=201)
    def create_session(body: CreateSessionRequest) -> Session:
        with http_errors((REQUEST_ERRORS, 422), (ProjectNotFoundError, 404), (UNAVAILABLE, 503)):
            return api.requests.create(body)

    @router.get("")
    def list_sessions(
        project_id: UUID | None = None, state: SessionState | None = None, tag: str | None = None
    ) -> list[Session]:
        return service.list_sessions(project_id=project_id, state=state, tag=tag)

    @router.get("/{session_id}")
    def get_session(session_id: UUID) -> Session:
        with http_errors((LookupError, 404)):
            return service.get_session(session_id)

    @router.get("/{session_id}/usage")
    def get_usage(session_id: UUID) -> SessionUsage:
        with http_errors((LookupError, 404)):
            return api.runs.session_usage(session_id)

    @router.post("/{session_id}/reply")
    def reply(
        session_id: UUID,
        question: Annotated[int, Form(ge=1)],
        text: Annotated[str, Form()],
        files: Annotated[list[UploadFile] | None, File()] = None,
    ) -> Session:
        get_session(session_id)
        uploads = _read_uploads(files or [])
        with http_errors((ValueError, 409), (UNAVAILABLE, 503)):
            return api.requests.reply(session_id, question, text, uploads)

    @router.get(
        "/{session_id}/events/stream",
        response_class=EventStreamResponse,
        responses={200: {"model": DomainEvent}},
    )
    async def stream(session_id: UUID, request: Request) -> EventStreamResponse:
        get_session(session_id)
        after_id = _last_event_id(request)
        return EventStreamResponse(
            _event_frames(service, session_id, request, after_id),
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @router.get("/{session_id}/artifacts")
    def list_artifacts(session_id: UUID) -> list[Artifact]:
        with http_errors((LookupError, 404)):
            return service.list_artifacts(session_id)

    @router.get("/{session_id}/artifacts/{artifact_id}/content")
    def artifact_content(session_id: UUID, artifact_id: UUID) -> StreamingResponse:
        with http_errors((LookupError, 404)):
            found = api.requests.open_artifact(session_id, artifact_id)
        return StreamingResponse(
            _file_chunks(found.content),
            media_type=found.artifact.mime_type,
            headers={"Content-Disposition": "attachment", "X-Content-Type-Options": "nosniff"},
        )

    return router
