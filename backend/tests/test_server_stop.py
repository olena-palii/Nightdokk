import json
import os
import re
import signal
import sqlite3
import subprocess
import sys
from collections.abc import Iterator, Mapping
from contextlib import suppress
from dataclasses import dataclass
from http.client import HTTPConnection, HTTPResponse
from pathlib import Path
from queue import Queue
from threading import Thread
from typing import Protocol
from urllib.parse import urlsplit

import pytest

from support import GIT

_SAFETY = 20

_PODMAN = """#!/bin/sh
case "$1 $3 $4" in
  "create nightdokk-egress-"*)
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
  create*)
    echo container-1
    ;;
  "start container-1 "*)
    echo started > "{fifos}/preparing"
    read -r released < "{fifos}/release"
    ;;
  logs*)
    cat "{fifos}/logs"
    ;;
esac
"""

_NPM = """#!/bin/sh
while [ "$1" != "--outDir" ]; do shift; done
echo "the product" > "$2/index.html"
if [ -p "{fifos}/building" ]; then
  (exec 9> "{fifos}/building"; echo "$2" >&9; cat "{fifos}/release") &
  wait
fi
"""

_START = """
import os
import runpy
import time
from pathlib import Path

from nightdokk import bootstrap
from nightdokk.adapters import web_build
from nightdokk.core.ports import VcsError
from nightdokk.features.updates.service import UpdateService

bootstrap.home_address = lambda: "127.0.0.1"
web_build._FRONTEND = Path(os.environ["TEST_FRONTEND"])


def fetch(_, is_stopped):
    Path(os.environ["TEST_FETCHING"]).write_text("fetching", encoding="utf-8")
    while not is_stopped():
        time.sleep(0.05)
    raise VcsError("stopped")


if "TEST_FETCHING" in os.environ:
    UpdateService.keep_checking = lambda _: None
    bootstrap.GitCodeRepository.has_remote = lambda _: True
    bootstrap.GitCodeRepository.fetch_main = fetch
runpy.run_module("nightdokk", run_name="__main__")
"""


def _event_ids(stream: HTTPResponse) -> Iterator[int]:
    for line in stream:
        if line.startswith(b"id: "):
            yield int(line.removeprefix(b"id: "))


@dataclass(frozen=True)
class Listener:
    port: int
    cookie: str = ""

    @property
    def headers(self) -> dict[str, str]:
        return {"Origin": f"http://127.0.0.1:{self.port}", "Cookie": self.cookie}


class Server:
    def __init__(self, process: subprocess.Popen[str], fifos: Path) -> None:
        self.process = process
        self.fifos = fifos
        self.lines: Queue[str] = Queue()
        self.main = Listener(0)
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

    def post(
        self, path: str, body: Mapping[str, object], through: Listener | None = None
    ) -> tuple[int, bytes]:
        return self.send("POST", path, body, through or self.main)

    def send(
        self, method: str, path: str, body: Mapping[str, object], through: Listener
    ) -> tuple[int, bytes]:
        connection = HTTPConnection("127.0.0.1", through.port, timeout=_SAFETY)
        headers = {**through.headers, "Content-Type": "application/json"}
        try:
            connection.request(method, path, json.dumps(body), headers)
            response = connection.getresponse()
            return response.status, response.read()
        finally:
            connection.close()

    def open_stream(self, session_id: str, through: Listener, after: int = 0) -> HTTPResponse:
        connection = HTTPConnection("127.0.0.1", through.port, timeout=_SAFETY)
        connection.request(
            "GET",
            f"/api/sessions/{session_id}/events/stream",
            headers={**through.headers, "Last-Event-ID": str(after)},
        )
        response = connection.getresponse()
        assert response.status == 200
        return response

    def connect_device(self) -> Listener:
        self.send("PUT", "/api/remote-access", {"enabled": True}, self.main)
        _, link = self.post("/api/remote-access/links", {})
        address: str = json.loads(link)["url"]
        url = urlsplit(address)
        assert url.port is not None
        connection = HTTPConnection("127.0.0.1", url.port, timeout=_SAFETY)
        try:
            connection.request("POST", url.path, headers={"Origin": f"http://{url.netloc}"})
            cookie = connection.getresponse().headers["Set-Cookie"]
        finally:
            connection.close()
        return Listener(url.port, cookie.split(";")[0])

    def create_session(self, repo: Path, through: Listener | None = None) -> Thread:
        _, project = self.post("/api/projects", {"name": "Test", "repo_path": str(repo)})
        body = {
            "project_id": json.loads(project)["id"],
            "title": "Session",
            "provider": "codex",
            "agent": "coder",
            "prompt": "Run tests",
        }

        def create() -> None:
            self.created.append(self.post("/api/sessions", body, through))

        request = Thread(target=create)
        request.start()
        assert (self.fifos / "preparing").read_text(encoding="utf-8") == "started\n"
        return request

    def wait_until_open(self, listeners: int) -> None:
        opened = 0
        while opened < listeners or self.main.port == 0:
            line = self.wait_for("")
            opened += "Started server process" in line
            if running := re.search(r"Uvicorn running on \S+:(\d+)", line):
                self.main = Listener(int(running.group(1)))

    def stop(self, sent: signal.Signals = signal.SIGTERM) -> None:
        self.process.send_signal(sent)
        self.wait_for("Waiting for connections to close")


class Start(Protocol):
    def __call__(self, stop_seconds: int, listeners: int = 1) -> Server: ...


@pytest.fixture
def start(tmp_path: Path) -> Iterator[Start]:
    fifos = tmp_path / "fifos"
    fifos.mkdir()
    for name in ("preparing", "release", "logs"):
        os.mkfifo(fifos / name)
    binary = tmp_path / "bin" / "podman"
    binary.parent.mkdir()
    for program, script in ((binary, _PODMAN), (binary.with_name("npm"), _NPM)):
        program.write_text(script.format(fifos=fifos), encoding="utf-8")
        program.chmod(0o755)
    (tmp_path / "frontend" / "node_modules").mkdir(parents=True)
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
    processes: list[subprocess.Popen[str]] = []

    def start(stop_seconds: int, listeners: int = 1) -> Server:
        process = subprocess.Popen(
            [
                sys.executable,
                "-c",
                _START,
                "--host",
                "127.0.0.1",
                "--port",
                "0",
                "--stop-seconds",
                str(stop_seconds),
            ],
            env={
                **os.environ,
                "PATH": f"{binary.parent}{os.pathsep}{os.environ['PATH']}",
                "NIGHTDOKK_DB_PATH": str(tmp_path / "dock.db"),
                "NIGHTDOKK_SESSION_IMAGE": "image",
                "TEST_FRONTEND": str(tmp_path / "frontend"),
            },
            stderr=subprocess.PIPE,
            text=True,
        )
        processes.append(process)
        running = Server(process, fifos)
        running.wait_until_open(listeners)
        return running

    try:
        yield start
    finally:
        for process in processes:
            process.kill()
            process.wait(_SAFETY)
        for name in ("release", "logs"):
            with suppress(OSError):
                os.close(os.open(fifos / name, os.O_WRONLY | os.O_NONBLOCK))


@pytest.fixture
def server(start: Start, request: pytest.FixtureRequest) -> Server:
    return start(request.param)


def _rows(tmp_path: Path) -> list[tuple[str, str, str | None]]:
    with sqlite3.connect(tmp_path / "dock.db") as conn:
        return conn.execute("SELECT id, state, container_id FROM sessions").fetchall()


def test_the_backend_names_the_start_that_it_belongs_to(
    start: Start, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("NIGHTDOKK_START", "this start")
    connection = HTTPConnection("127.0.0.1", start(1).main.port, timeout=_SAFETY)
    connection.request("GET", "/api/health")

    assert connection.getresponse().headers["X-Nightdokk-Start"] == "this start"
    connection.close()


@pytest.mark.parametrize("on_a_device", [False, True])
@pytest.mark.parametrize("server", [60], indirect=True)
def test_sigterm_waits_for_a_session_being_prepared(
    server: Server, tmp_path: Path, on_a_device: bool
) -> None:
    through = server.connect_device() if on_a_device else server.main
    request = server.create_session(tmp_path / "repo", through)
    server.stop()
    request.join(1.5)
    assert request.is_alive()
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


@pytest.mark.parametrize(
    ("sent", "code"), [(signal.SIGTERM, -signal.SIGTERM), (signal.SIGUSR1, 75)]
)
def test_live_streams_end_at_the_stop_and_continue_after_a_restart(
    start: Start, tmp_path: Path, sent: signal.Signals, code: int
) -> None:
    server = start(60)
    device = server.connect_device()
    request = server.create_session(tmp_path / "repo")
    ((session_id, _, _),) = _rows(tmp_path)
    streams = [
        server.open_stream(session_id, server.main),
        server.open_stream(session_id, device),
    ]
    received = [_event_ids(stream) for stream in streams]
    first = [next(ids) for ids in received]
    server.stop(sent)
    before = [[event, *ids] for event, ids in zip(first, received, strict=True)]
    again = server.open_stream(session_id, device, before[1][-1])
    assert list(_event_ids(again)) == []
    assert request.is_alive()
    assert server.process.poll() is None

    (server.fifos / "release").write_text("go\n", encoding="utf-8")
    request.join(_SAFETY)
    assert [status for status, _ in server.created] == [201]
    assert server.process.wait(_SAFETY) == code

    restarted = start(60, listeners=2)
    with sqlite3.connect(tmp_path / "dock.db") as conn:
        stored = [row[0] for row in conn.execute("SELECT id FROM events ORDER BY id")]
    for ids, listener in zip(before, (restarted.main, device), strict=True):
        missed = len(stored) - len(ids)
        assert missed > 0
        rest = _event_ids(restarted.open_stream(session_id, listener, ids[-1]))
        assert ids + [next(rest) for _ in range(missed)] == stored


@pytest.mark.parametrize("asked_by", ["start", "user"])
def test_a_stop_ends_the_site_build_and_its_children(
    start: Start, tmp_path: Path, asked_by: str
) -> None:
    building = tmp_path / "fifos" / "building"
    server = start(60)
    device = server.connect_device() if asked_by == "start" else None
    os.mkfifo(building)
    if asked_by == "start":
        server.process.send_signal(signal.SIGTERM)
        assert server.process.wait(_SAFETY) == -signal.SIGTERM
        server = start(60)
    answers: list[tuple[int, bytes]] = []

    def turn_on() -> None:
        body = {"enabled": True}
        answers.append(server.send("PUT", "/api/remote-access", body, server.main))

    request = Thread(target=turn_on)
    if asked_by == "user":
        request.start()
    said_by_the_build: Queue[str] = Queue()

    def listen() -> None:
        with building.open(encoding="utf-8") as held_by_the_build:
            said_by_the_build.put(held_by_the_build.readline())
            said_by_the_build.put(held_by_the_build.read())

    Thread(target=listen, daemon=True).start()
    folder = Path(said_by_the_build.get(timeout=_SAFETY).strip())
    assert (folder / "index.html").is_file()

    server.process.send_signal(signal.SIGTERM)

    assert server.process.wait(_SAFETY) == -signal.SIGTERM
    assert said_by_the_build.get(timeout=_SAFETY) == ""
    assert not folder.exists()
    if device is None:
        request.join(_SAFETY)
        assert [status for status, _ in answers] == [503]
        return
    building.unlink()
    restarted = start(60, listeners=2)
    assert restarted.send("GET", "/", {}, device) == (200, b"the product\n")


@pytest.mark.parametrize("sent", [signal.SIGTERM, signal.SIGUSR1])
def test_a_stop_ends_the_fetch_that_a_request_waits_for(
    start: Start,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    sent: signal.Signals,
) -> None:
    fetching = tmp_path / "fifos" / "fetching"
    os.mkfifo(fetching)
    monkeypatch.setenv("TEST_FETCHING", str(fetching))
    server = start(60)
    connection = HTTPConnection("127.0.0.1", server.main.port, timeout=_SAFETY)
    connection.request("POST", "/api/updates/check", headers=server.main.headers)
    assert fetching.read_text(encoding="utf-8") == "fetching"

    server.process.send_signal(sent)

    answer = connection.getresponse()
    assert (answer.status, json.loads(answer.read())) == (503, {"detail": "Nightdokk is stopping"})
    connection.close()
    assert server.process.wait(_SAFETY) == (75 if sent == signal.SIGUSR1 else -signal.SIGTERM)
