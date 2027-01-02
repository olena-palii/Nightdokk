import subprocess
from concurrent.futures import FIRST_COMPLETED, Future, wait
from threading import Lock, Thread
from time import monotonic, sleep

from nightdokk.adapters.podman_commands import COMMAND_SECONDS

ASK_AGAIN_SECONDS = 1.0
_JOIN_SECONDS = 0.05
_PATIENCE_SECONDS = 120.0


class RunningContainers:
    def __init__(self, binary: str, patience: float = _PATIENCE_SECONDS) -> None:
        self._command = (
            *(binary, "ps", "--no-trunc", "--filter", "status=running"),
            *("--format", "{{.ID}}"),
        )
        self._patience = patience
        self._lock = Lock()
        self._next: Future[frozenset[str]] | None = None
        self.next_question_at = 0.0

    def includes(self, container_id: str, stopped: Future[frozenset[str]]) -> bool:
        gives_up_at = monotonic() + self._patience
        while True:
            question = self._joined()
            wait((question, stopped), return_when=FIRST_COMPLETED)
            answered = stopped if stopped.done() else question
            if answered.exception() is None or monotonic() >= gives_up_at:
                return container_id in answered.result()

    def _joined(self) -> Future[frozenset[str]]:
        with self._lock:
            if self._next is None:
                question = Future[frozenset[str]]()
                Thread(target=self._ask, args=(question,), daemon=True).start()
                self._next = question
            return self._next

    def _ask(self, question: Future[frozenset[str]]) -> None:
        sleep(max(self.next_question_at - monotonic(), 0) + _JOIN_SECONDS)
        with self._lock:
            self._next = None
            self.next_question_at = monotonic() + ASK_AGAIN_SECONDS
        try:
            answer = subprocess.run(
                self._command,
                check=True,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                text=True,
                timeout=COMMAND_SECONDS,
            )
            question.set_result(frozenset(answer.stdout.split()))
        except (OSError, subprocess.SubprocessError) as exc:
            question.set_exception(exc)
