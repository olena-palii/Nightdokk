import re
import signal
import subprocess
import sys
from collections.abc import Callable, Iterator
from http.client import HTTPConnection
from pathlib import Path
from queue import Queue
from tempfile import TemporaryDirectory
from threading import Thread

import pytest

from demo.fakes import FakeClock
from nightdokk.adapters.lan import LinkSocket
from nightdokk.features.prototype_link import feature as prototype_link

_SAFETY = 20
_LINK = re.compile(r"http://127\.0\.0\.1:(\d+)(/connect/[\w-]{43})")


class Shared:
    def __init__(self, folder: Path) -> None:
        self.links = LinkSocket(folder / "links.sock")
        self.share = prototype_link.PrototypeShare(folder, "127.0.0.1", FakeClock())
        self.exit_codes: list[int] = []
        self._stops: Queue[Callable[[], None]] = Queue()
        self._thread = Thread(target=self._run, daemon=True)
        self._thread.start()
        self._stop = self._stops.get(timeout=_SAFETY)

    def _run(self) -> None:
        self.exit_codes.append(prototype_link.run(self.share, self.links, self._stops.put))

    def stop(self) -> None:
        self._stop()
        self._thread.join(_SAFETY)

    def new_link(self) -> tuple[int, str]:
        found = _LINK.fullmatch(self.links.ask() or "")
        assert found is not None
        return int(found[1]), found[2]


@pytest.fixture
def folder() -> Iterator[Path]:
    with TemporaryDirectory(dir="/tmp") as path:
        Path(path, "index.html").write_text("the prototype", encoding="utf-8")
        yield Path(path)


@pytest.fixture
def shared(folder: Path) -> Iterator[Shared]:
    running = Shared(folder)
    yield running
    running.stop()


def _request(port: int, method: str, path: str, cookie: str = "") -> tuple[int, str, str]:
    connection = HTTPConnection("127.0.0.1", port, timeout=_SAFETY)
    try:
        origin = f"http://127.0.0.1:{port}"
        connection.request(method, path, headers={"Origin": origin, "Cookie": cookie})
        response = connection.getresponse()
        cookie = (response.getheader("set-cookie") or "").split(";")[0]
        return response.status, response.read().decode(), cookie
    finally:
        connection.close()


def test_each_link_opens_the_prototype_on_one_device(shared: Shared) -> None:
    port, first = shared.new_link()
    _, second = shared.new_link()
    assert _request(port, "GET", "/")[0] == 403

    for link in (first, second):
        status, _, cookie = _request(port, "POST", link)
        assert status == 303
        assert _request(port, "GET", "/", cookie)[:2] == (200, "the prototype")
        assert _request(port, "POST", link)[0] == 403


def test_a_connected_device_reaches_only_the_files_of_the_prototype(
    shared: Shared, folder: Path
) -> None:
    (folder.parent / f"{folder.name}-outside").write_text("outside", encoding="utf-8")
    port, link = shared.new_link()
    _, _, cookie = _request(port, "POST", link)
    try:
        for path in (
            "/api/health",
            "/docs",
            "/openapi.json",
            "/gallery.html",
            f"/../{folder.name}-outside",
            f"/..%2f{folder.name}-outside",
        ):
            assert _request(port, "GET", path, cookie)[0] == 404, path
    finally:
        (folder.parent / f"{folder.name}-outside").unlink()


def test_stopping_ends_the_access(shared: Shared) -> None:
    port, _ = shared.new_link()

    shared.stop()

    assert shared.exit_codes == [0]
    with pytest.raises(ConnectionRefusedError):
        _request(port, "GET", "/")
    assert prototype_link.ask(shared.links) == 1


def test_a_second_share_of_the_same_worktree_leaves_the_first_running(shared: Shared) -> None:
    assert prototype_link.run(shared.share, shared.links, lambda _: None) == 1

    port, link = shared.new_link()
    assert _request(port, "GET", link)[0] == 200


def test_a_link_socket_left_behind_does_not_stop_the_next_share(folder: Path) -> None:
    (folder / "links.sock").write_text("", encoding="utf-8")

    running = Shared(folder)

    port, link = running.new_link()
    assert _request(port, "GET", link)[0] == 200
    running.stop()


_SHARE = """
import sys
from pathlib import Path
from demo.fakes import FakeClock
from nightdokk.adapters.lan import LinkSocket, when_stdin_closes
from nightdokk.features.prototype_link import feature
folder = Path(sys.argv[1])
share = feature.PrototypeShare(folder, "127.0.0.1", FakeClock())
sys.exit(feature.run(share, LinkSocket(folder / "links.sock"), when_stdin_closes))
"""


@pytest.mark.parametrize("ending", ["ctrl-c", "parent"])
def test_the_command_ends_without_an_error(folder: Path, ending: str) -> None:
    process = subprocess.Popen(
        [sys.executable, "-c", _SHARE, str(folder)],
        cwd=Path(__file__).parents[1],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    assert process.stdin is not None
    assert process.stdout is not None
    assert process.stderr is not None
    try:
        while "stop this command" not in process.stdout.readline():
            assert process.poll() is None
        assert LinkSocket(folder / "links.sock").ask() is not None
        if ending == "ctrl-c":
            process.send_signal(signal.SIGINT)
        else:
            process.stdin.close()
        assert process.wait(_SAFETY) == 0
        assert process.stderr.read() == ""
        assert not (folder / "links.sock").exists()
    finally:
        process.kill()
        process.wait(_SAFETY)
