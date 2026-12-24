import asyncio
import os
import socket
import sys
from collections.abc import Callable
from ipaddress import IPv4Address, IPv4Network
from pathlib import Path
from threading import Thread

_HOME_NETWORKS = tuple(
    IPv4Network(network) for network in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")
)
_CHUNK_BYTES = 1024
_ELSEWHERE = ("192.0.2.1", 9)


class NoHomeNetworkError(RuntimeError):
    pass


def home_address() -> str:
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        try:
            probe.connect(_ELSEWHERE)
        except OSError as exc:
            raise NoHomeNetworkError("This computer is not connected to a network") from exc
        address: str = probe.getsockname()[0]
    if not any(IPv4Address(address) in network for network in _HOME_NETWORKS):
        raise NoHomeNetworkError(f"{address} is not an address of a home network")
    return address


def when_stdin_closes(react: Callable[[], None]) -> None:
    def wait() -> None:
        while os.read(sys.stdin.fileno(), _CHUNK_BYTES):
            pass
        react()

    Thread(target=wait, daemon=True).start()


class LinkSocket:
    def __init__(self, path: Path) -> None:
        self._path = path

    def ask(self) -> str | None:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
            try:
                client.connect(str(self._path))
            except OSError:
                return None
            with client.makefile(encoding="utf-8") as answer:
                return answer.read()

    async def open(self, new_link: Callable[[], str]) -> asyncio.Server:
        async def reply(_: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
            writer.write(new_link().encode())
            writer.close()
            await writer.wait_closed()

        self._path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        self._path.unlink(missing_ok=True)
        return await asyncio.start_unix_server(reply, self._path)

    def remove(self) -> None:
        self._path.unlink(missing_ok=True)
