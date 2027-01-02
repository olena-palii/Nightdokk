from collections.abc import Callable
from pathlib import Path
from typing import Any

from nightdokk.adapters.session_files import LocalSessionFiles
from nightdokk.core.session_files import check_attachment_name
from nightdokk.executor.channel import Handler
from nightdokk.executor.errors import NoSuchArtifactError
from nightdokk.executor.fields import Message
from nightdokk.executor.file_pieces import check_inner_path, read_piece, write_piece
from nightdokk.executor.folders import DataFolder
from nightdokk.executor.handlers import answering
from nightdokk.executor.messages import (
    ArtifactCopy,
    AttachmentName,
    AttachmentPiece,
    CheckId,
    FilePiece,
    FileRequest,
    Nothing,
    SessionId,
)


def _done[P: Message](name: str, params: type[P], work: Callable[[P], object]) -> Handler[Any, Any]:
    def answer(given: P) -> Nothing:
        work(given)
        return Nothing()

    return answering(name, params, Nothing, answer)


def file_handlers(data: DataFolder) -> tuple[Handler[Any, Any], ...]:
    files = LocalSessionFiles(data.sessions, data.artifacts)

    def read(request: FileRequest) -> FilePiece:
        check_inner_path(request.path)
        try:
            artifact = files.open_artifact(request.session, request.path)
        except FileNotFoundError as exc:
            raise NoSuchArtifactError(str(exc)) from exc
        with artifact:
            return read_piece(artifact, request.offset, request.size)

    def write(piece: AttachmentPiece) -> None:
        check_attachment_name(piece.name)
        inner = Path(str(piece.session), piece.name)
        write_piece(data.uploads / inner, data.artifacts / inner, piece)

    def remove(attachment: AttachmentName) -> None:
        check_attachment_name(attachment.name)
        files.remove_attachment(attachment.session, attachment.name)

    return (
        _done("files.create_folders", SessionId, lambda order: files.create_folders(order.session)),
        _done(
            "files.copy_artifacts",
            ArtifactCopy,
            lambda order: files.copy_artifacts(order.source, order.target),
        ),
        answering("files.read_artifact", FileRequest, FilePiece, read),
        _done("files.write_attachment", AttachmentPiece, write),
        _done("files.remove_attachment", AttachmentName, remove),
        _done(
            "files.delete_artifacts",
            SessionId,
            lambda order: files.delete_artifacts(order.session),
        ),
        _done("files.start_check", CheckId, lambda order: files.start_check(order.check)),
        _done(
            "files.create_check_artifacts",
            CheckId,
            lambda order: files.create_check_artifacts(order.check),
        ),
        _done("files.delete_check", CheckId, lambda order: files.delete_check(order.check)),
    )
