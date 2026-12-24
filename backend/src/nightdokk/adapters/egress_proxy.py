import asyncio
import contextlib
import json
import re
import signal
import sys
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import TypedDict
from urllib.parse import urlsplit

TLS_PORT = 443
INVALID_HOST = "invalid-host"
MAX_COUNTED_HOSTS = 1000
MAX_LISTED_HOSTS = 20
_HEADER_LIMIT = 16_384
_HEADER_TIMEOUT_SECONDS = 30
_CONNECT_TIMEOUT_SECONDS = 15
_CHUNK_BYTES = 65_536
_HOST_PATTERN = re.compile(r"[a-z0-9.-]{1,253}")
_FORBIDDEN = b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
_BAD_REQUEST = b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
_BAD_GATEWAY = b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
_ESTABLISHED = b"HTTP/1.1 200 Connection established\r\n\r\n"

Streams = tuple[asyncio.StreamReader, asyncio.StreamWriter]


def clean_host(raw: str) -> str:
    host = raw.strip().removeprefix("[").removesuffix("]").lower().rstrip(".")
    return host if _HOST_PATTERN.fullmatch(host) else INVALID_HOST


def requested_host(request_line: str) -> tuple[str, int | None] | None:
    parts = request_line.split(" ")
    if len(parts) != 3 or not parts[2].startswith("HTTP/"):
        return None
    method, target, _ = parts
    if method != "CONNECT":
        return clean_host(urlsplit(target).hostname or ""), None
    host, separator, port = target.rpartition(":")
    if not separator or not port.isdigit():
        return clean_host(target), None
    return clean_host(host), int(port)


class RefusedHost(TypedDict):
    host: str
    count: int


class Summary(TypedDict):
    refused: list[RefusedHost]
    more_hosts: int


@dataclass
class Refusals:
    counts: dict[str, int] = field(default_factory=dict[str, int])

    def add(self, host: str) -> None:
        if host in self.counts or len(self.counts) < MAX_COUNTED_HOSTS:
            self.counts[host] = self.counts.get(host, 0) + 1

    def summary(self) -> Summary:
        ranked = sorted(self.counts.items(), key=lambda item: (-item[1], item[0]))
        listed = [RefusedHost(host=host, count=count) for host, count in ranked[:MAX_LISTED_HOSTS]]
        return {"refused": listed, "more_hosts": max(0, len(ranked) - MAX_LISTED_HOSTS)}


async def open_tls(host: str) -> Streams:
    return await asyncio.open_connection(host, TLS_PORT)


async def _reply(writer: asyncio.StreamWriter, answer: bytes) -> None:
    writer.write(answer)
    with contextlib.suppress(OSError):
        await writer.drain()


async def _pipe(source: asyncio.StreamReader, target: asyncio.StreamWriter) -> None:
    try:
        while chunk := await source.read(_CHUNK_BYTES):
            target.write(chunk)
            await target.drain()
        if target.can_write_eof():
            target.write_eof()
    except OSError:
        target.close()


async def _read_request_line(reader: asyncio.StreamReader) -> str | None:
    try:
        head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), _HEADER_TIMEOUT_SECONDS)
    except (TimeoutError, asyncio.IncompleteReadError, asyncio.LimitOverrunError, OSError):
        return None
    return head.split(b"\r\n", 1)[0].decode("latin-1")


@dataclass(frozen=True)
class Policy:
    allowed: frozenset[str]
    report: Callable[[str], None]
    connect: Callable[[str], Awaitable[Streams]] = open_tls

    async def handle(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            request_line = await _read_request_line(reader)
            target = None if request_line is None else requested_host(request_line)
            if target is None:
                await _reply(writer, _BAD_REQUEST)
            elif target[1] != TLS_PORT or target[0] not in self.allowed:
                self.report(target[0])
                await _reply(writer, _FORBIDDEN)
            else:
                await self._tunnel(target[0], reader, writer)
        finally:
            writer.close()

    async def _tunnel(
        self, host: str, reader: asyncio.StreamReader, writer: asyncio.StreamWriter
    ) -> None:
        try:
            upstream_reader, upstream_writer = await asyncio.wait_for(
                self.connect(host), _CONNECT_TIMEOUT_SECONDS
            )
        except (TimeoutError, OSError):
            await _reply(writer, _BAD_GATEWAY)
            return
        try:
            await _reply(writer, _ESTABLISHED)
            await asyncio.gather(_pipe(reader, upstream_writer), _pipe(upstream_reader, writer))
        finally:
            upstream_writer.close()


async def serve(
    policy: Policy,
    address: tuple[str | None, int],
    ready: Callable[[int], None],
    stop: Awaitable[None],
) -> None:
    server = await asyncio.start_server(policy.handle, *address, limit=_HEADER_LIMIT)
    try:
        ready(server.sockets[0].getsockname()[1])
        await stop
    finally:
        server.close()


def _announce(port: int) -> None:
    print(json.dumps({"listening": port}), flush=True)


async def _run(policy: Policy, port: int) -> None:
    loop = asyncio.get_running_loop()
    stop: asyncio.Future[None] = loop.create_future()
    loop.add_signal_handler(signal.SIGTERM, stop.set_result, None)
    await serve(policy, (None, port), _announce, stop)


def main(arguments: list[str]) -> None:
    port, *hosts = arguments
    invalid = [host for host in hosts if clean_host(host) != host]
    if invalid:
        print(json.dumps({"invalid_hosts": invalid}), flush=True)
        raise SystemExit(2)
    refusals = Refusals()
    asyncio.run(_run(Policy(frozenset(hosts), refusals.add), int(port)))
    print(json.dumps(refusals.summary()), flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
