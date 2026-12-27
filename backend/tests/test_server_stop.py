import json
import os
import re
import signal
import sqlite3
import subprocess
import sys
from collections.abc import Iterator, Mapping
from contextlib import suppress
from http.client import HTTPConnection
from pathlib import Path
from queue import Queue
from threading import Thread

import pytest

from support import GIT

_SAFETY = 20

_PODMAN = """#!/bin/sh
case "$1 $3 $4" in
  "run --name "*)
    echo proxy
    ;;
  "logs -- nightdokk-egress-"*)
    echo '{{"listening": 3128}}'
    ;;
  "ps "*)
    echo '[]'
    ;;
  "container "*)
    echo 10.89.0.2
    ;;
  run*)
    echo started > "{fifos}/preparing"
    read -r released < "{fifos}/release"
    echo container-1
    ;;
  logs*)
    cat "{fifos}/logs"
    ;;
esac
"""


class Server:
    def __init__(self, process: subprocess.Popen[str], fifos: Path) -> None:
        self.process = process
        self.fifos = fifos
        self.lines: Queue[str] = Queue()
        self.port = 0
        self.created: list[tuple[int, bytes]] = []
        self.log: list[str] = []
        Thread(target=self._read, daemon=True).start()

    def _read(self) -> None:
        assert self.process.stderr is not None
        for line in self.process.stderr:
            self.lines.put(line)

    def wait_for(self, text: str) -> str:
        while True:
            line = self.lines.get(timeout=_SAFETY)
            self.log.append(line)
            if text in line:
                return line

    def post(self, path: str, body: Mapping[str, object]) -> tuple[int, bytes]:
        connection = HTTPConnection("127.0.0.1", self.port, timeout=_SAFETY)
        try:
            connection.request("POST", path, json.dumps(body), {"Content-Type": "application/json"})
            response = connection.getresponse()
            return response.status, response.read()
        finally:
            connection.close()

    def create_session(self, repo: Path) -> Thread:
        _, project = self.post("/api/projects", {"name": "Test", "repo_path": str(repo)})
        body = {
            "project_id": json.loads(project)["id"],
            "title": "Session",
            "provider": "codex",
            "agent": "coder",
            "prompt": "Run tests",
        }

        def create() -> None:
            self.created.append(self.post("/api/sessions", body))

        request = Thread(target=create)
        request.start()
        assert (self.fifos / "preparing").read_text(encoding="utf-8") == "started\n"
        return request

    def stop(self, sent: signal.Signals = signal.SIGTERM) -> None:
        self.process.send_signal(sent)
        self.wait_for("Waiting for connections to close")


@pytest.fixture
def server(tmp_path: Path, request: pytest.FixtureRequest) -> Iterator[Server]:
    fifos = tmp_path / "fifos"
    fifos.mkdir()
    for name in ("preparing", "release", "logs"):
        os.mkfifo(fifos / name)
    binary = tmp_path / "bin" / "podman"
    binary.parent.mkdir()
    binary.write_text(_PODMAN.format(fifos=fifos), encoding="utf-8")
    binary.chmod(0o755)
    repo = tmp_path / "repo"
    subprocess.run([GIT, "init", "-b", "main", repo], check=True, capture_output=True)
    subprocess.run(
        [
            GIT,
            "-c",
            "user.name=T",
            "-c",
            "user.email=t@example.com",
            "commit",
            "--allow-empty",
            "-m",
            "x",
        ],
        cwd=repo,
        check=True,
        capture_output=True,
    )
    process = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "nightdokk",
            "--host",
            "127.0.0.1",
            "--port",
            "0",
            "--stop-seconds",
            str(request.param),
        ],
        env={
            **os.environ,
            "PATH": f"{binary.parent}{os.pathsep}{os.environ['PATH']}",
            "NIGHTDOKK_DB_PATH": str(tmp_path / "dock.db"),
            "NIGHTDOKK_SESSION_IMAGE": "image",
        },
        stderr=subprocess.PIPE,
        text=True,
    )
    running = Server(process, fifos)
    try:
        started = running.wait_for("Uvicorn running on")
        match = re.search(r":(\d+)", started)
        assert match is not None
        running.port = int(match.group(1))
        yield running
    finally:
        process.kill()
        process.wait(_SAFETY)
        for name in ("release", "logs"):
            with suppress(OSError):
                os.close(os.open(fifos / name, os.O_WRONLY | os.O_NONBLOCK))


def _rows(tmp_path: Path) -> list[tuple[str, str, str | None]]:
    with sqlite3.connect(tmp_path / "dock.db") as conn:
        return conn.execute("SELECT id, state, container_id FROM sessions").fetchall()


@pytest.mark.parametrize("server", [60], indirect=True)
def test_sigterm_waits_for_a_session_being_prepared(server: Server, tmp_path: Path) -> None:
    request = server.create_session(tmp_path / "repo")
    server.stop()
    assert server.process.poll() is None
    (server.fifos / "release").write_text("go\n", encoding="utf-8")

    request.join(_SAFETY)
    assert server.process.wait(_SAFETY) == -signal.SIGTERM
    ((status, raw),) = server.created
    session = json.loads(raw)
    assert (status, session["state"]) == (201, "running")
    assert _rows(tmp_path) == [(session["id"], "running", "container-1")]


@pytest.mark.parametrize("server", [1], indirect=True)
def test_sigterm_gives_up_on_a_session_still_preparing_at_the_deadline(
    server: Server, tmp_path: Path
) -> None:
    request = server.create_session(tmp_path / "repo")
    server.stop()
    server.wait_for("timeout graceful shutdown exceeded")
    server.wait_for("still being prepared when the stop deadline passed")

    assert server.process.wait(_SAFETY) == -signal.SIGTERM
    request.join(_SAFETY)
    assert [status for status, _ in server.created] == [500]
    assert [state for _, state, _ in _rows(tmp_path)] == ["provisioning"]


@pytest.mark.parametrize("server", [60], indirect=True)
def test_a_restart_waits_for_a_session_being_prepared_and_asks_to_be_started_again(
    server: Server, tmp_path: Path
) -> None:
    request = server.create_session(tmp_path / "repo")
    server.stop(signal.SIGUSR1)
    assert server.process.poll() is None
    (server.fifos / "release").write_text("go\n", encoding="utf-8")

    request.join(_SAFETY)
    assert server.process.wait(_SAFETY) == 75
    assert [state for _, state, _ in _rows(tmp_path)] == ["running"]


@pytest.mark.parametrize("server", [60], indirect=True)
@pytest.mark.parametrize("sent", [signal.SIGINT, signal.SIGTERM])
def test_a_stop_during_a_restart_waits_too_and_does_not_ask_to_be_started_again(
    server: Server, tmp_path: Path, sent: signal.Signals
) -> None:
    request = server.create_session(tmp_path / "repo")
    server.stop(signal.SIGUSR1)
    server.process.send_signal(sent)
    with pytest.raises(subprocess.TimeoutExpired):
        server.process.wait(1)
    (server.fifos / "release").write_text("go\n", encoding="utf-8")

    request.join(_SAFETY)
    assert server.process.wait(_SAFETY) in (0, -sent)
    assert [status for status, _ in server.created] == [201]
    assert [state for _, state, _ in _rows(tmp_path)] == ["running"]
