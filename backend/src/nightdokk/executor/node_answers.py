from pathlib import Path
from typing import Any

from nightdokk.adapters.agent_files.by_provider import AGENT_FILES
from nightdokk.adapters.podman import LimitConversation, LocalPodmanNode, image_is_old
from nightdokk.core.connection import StartRefusedError
from nightdokk.executor.channel import Call, Handler
from nightdokk.executor.folders import DataFolder
from nightdokk.executor.handlers import answering, sending
from nightdokk.executor.messages import (
    Availability,
    FreeSpace,
    ImageAge,
    ImageAnswer,
    ImageName,
    ImageWithLabel,
    LimitsQuestion,
    LineCount,
    Nothing,
    ProviderName,
    SignInMark,
)
from nightdokk.executor.podman_failures import asked


class NodeAnswers:
    def __init__(self, podman: Path, node: LocalPodmanNode, data: DataFolder) -> None:
        self._podman = podman
        self._node = node
        self._data = data

    @property
    def handlers(self) -> tuple[Handler[Any, Any], ...]:
        return (
            answering("node.check", Nothing, Availability, self._check),
            answering("node.has_image", ImageName, ImageAnswer, self._has_image),
            answering("node.image_is_old", ImageWithLabel, ImageAge, self._image_is_old),
            answering("node.check_free_space", Nothing, FreeSpace, self._check_free_space),
            answering("node.read_sign_in_mark", ProviderName, SignInMark, self._read_sign_in_mark),
            sending("limits.ask", LimitsQuestion, LineCount, self._ask_limits),
        )

    def _check(self, _: Nothing) -> Availability:
        return Availability(available=self._node.is_available())

    def _has_image(self, question: ImageName) -> ImageAnswer:
        return ImageAnswer(found=self._node.has_image(question.image))

    def _image_is_old(self, question: ImageWithLabel) -> ImageAge:
        return ImageAge(old=image_is_old(self._podman, question.image, question.label))

    def _check_free_space(self, _: Nothing) -> FreeSpace:
        folders = (self._data.sessions, self._data.artifacts)
        return FreeSpace(free_bytes=min(map(self._node.check_disk_space_bytes, folders)))

    def _read_sign_in_mark(self, question: ProviderName) -> SignInMark:
        if question.provider not in AGENT_FILES:
            raise LookupError(f"Nightdokk has no provider {question.provider}")
        try:
            mark = self._data.sign_in_mark(question.provider).read_text(encoding="utf-8")
        except FileNotFoundError:
            return SignInMark(mark=None)
        return SignInMark(mark=mark.strip())

    def _converse(self, conversation: LimitConversation, call: Call) -> None:
        with self._node.ask_about_limits(conversation, call.on_stop) as lines:
            for line in lines:
                call.send_line(line)

    def _ask_limits(self, question: LimitsQuestion, call: Call) -> LineCount:
        conversation = LimitConversation(
            question.provider,
            question.image,
            frozenset(question.hosts),
            question.command,
            question.input_lines,
        )
        try:
            asked(self._node, lambda: self._converse(conversation, call))
        except StartRefusedError as exc:
            if problems := getattr(exc, "__notes__", ()):
                raise RuntimeError("; ".join(problems)) from exc
        return LineCount(lines=call.lines)
