import ast
import asyncio
import inspect
from collections.abc import AsyncIterator
from dataclasses import dataclass, field

import pytest

from nightdokk.adapters import egress_proxy
from nightdokk.adapters.egress_proxy import (
    INVALID_HOST,
    MAX_COUNTED_HOSTS,
    Policy,
    Refusals,
    Streams,
    clean_host,
    main,
    serve,
)


@dataclass
class RunningProxy:
    port: int
    reported: list[str] = field(default_factory=list[str])

    async def ask(self, request: bytes) -> tuple[bytes, Streams]:
        reader, writer = await asyncio.open_connection("127.0.0.1", self.port)
        writer.write(request)
        await writer.drain()
        return await reader.readuntil(b"\r\n\r\n"), (reader, writer)

    async def status(self, request: bytes) -> bytes:
        head, (_, writer) = await self.ask(request)
        writer.close()
        return head.split(b"\r\n", 1)[0]


async def _echo(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    while data := await reader.read(1024):
        writer.write(data)
        await writer.drain()
    writer.close()


@pytest.fixture
async def proxy() -> AsyncIterator[RunningProxy]:
    upstream = await asyncio.start_server(_echo, "127.0.0.1", 0)
    upstream_port = upstream.sockets[0].getsockname()[1]
    reported: list[str] = []
    ready: asyncio.Future[int] = asyncio.get_running_loop().create_future()

    async def connect(host: str) -> Streams:
        assert host == "allowed.test"
        return await asyncio.open_connection("127.0.0.1", upstream_port)

    policy = Policy(frozenset({"allowed.test"}), reported.append, connect)
    stop: asyncio.Future[None] = asyncio.get_running_loop().create_future()
    task = asyncio.create_task(serve(policy, ("127.0.0.1", 0), ready.set_result, stop))
    try:
        yield RunningProxy(await ready, reported)
    finally:
        stop.set_result(None)
        await task
        upstream.close()


async def test_an_allowed_host_is_tunnelled(proxy: RunningProxy) -> None:
    head, (reader, writer) = await proxy.ask(
        b"CONNECT allowed.test:443 HTTP/1.1\r\nHost: allowed.test:443\r\n\r\n"
    )
    assert head == b"HTTP/1.1 200 Connection established\r\n\r\n"
    writer.write(b"ping")
    await writer.drain()
    assert await reader.readexactly(4) == b"ping"
    writer.close()
    assert proxy.reported == []


@pytest.mark.parametrize(
    ("request_line", "host"),
    [
        (b"CONNECT other.test:443 HTTP/1.1", "other.test"),
        (b"CONNECT Allowed.Test.:22 HTTP/1.1", "allowed.test"),
        (b"CONNECT 1.1.1.1:443 HTTP/1.1", "1.1.1.1"),
        (b"GET http://allowed.test/ HTTP/1.1", "allowed.test"),
        (b"CONNECT bad_host:443 HTTP/1.1", INVALID_HOST),
    ],
)
async def test_anything_else_is_refused_and_reported(
    proxy: RunningProxy, request_line: bytes, host: str
) -> None:
    assert await proxy.status(request_line + b"\r\n\r\n") == b"HTTP/1.1 403 Forbidden"
    assert proxy.reported == [host]


async def test_a_malformed_request_is_rejected_without_a_report(proxy: RunningProxy) -> None:
    assert await proxy.status(b"hello\r\n\r\n") == b"HTTP/1.1 400 Bad Request"
    assert proxy.reported == []


def test_hosts_are_normalised_or_marked_invalid() -> None:
    assert clean_host(" Registry.NPMJS.org. ") == "registry.npmjs.org"
    assert clean_host("[::1]") == INVALID_HOST
    assert clean_host("x" * 254) == INVALID_HOST


def test_the_proxy_runs_on_the_python_of_the_session_image() -> None:
    source = inspect.getsource(egress_proxy)
    tree = ast.parse(source, feature_version=(3, 11))
    imported = {
        alias.name.split(".")[0]
        for node in ast.walk(tree)
        if isinstance(node, ast.Import | ast.ImportFrom)
        for alias in (
            node.names if isinstance(node, ast.Import) else [ast.alias(node.module or "")]
        )
    }
    assert imported <= {
        "asyncio",
        "collections",
        "contextlib",
        "dataclasses",
        "json",
        "re",
        "signal",
        "sys",
        "typing",
        "urllib",
    }


async def test_a_half_closed_tunnel_still_returns_the_answer(proxy: RunningProxy) -> None:
    _, (reader, writer) = await proxy.ask(b"CONNECT allowed.test:443 HTTP/1.1\r\n\r\n")
    writer.write(b"last words")
    writer.write_eof()
    assert await reader.read() == b"last words"
    writer.close()


def test_refusals_are_summarised_with_a_bounded_number_of_hosts() -> None:
    refusals = Refusals()
    for host in [
        "b.test",
        "a.test",
        "b.test",
        *(f"{i}.test" for i in range(MAX_COUNTED_HOSTS + 5)),
    ]:
        refusals.add(host)
    summary = refusals.summary()
    assert len(refusals.counts) == MAX_COUNTED_HOSTS
    assert summary["refused"][:2] == [
        {"host": "b.test", "count": 2},
        {"host": "0.test", "count": 1},
    ]
    assert len(summary["refused"]) == 20
    assert summary["more_hosts"] == MAX_COUNTED_HOSTS - 20


def test_a_proxy_given_a_host_that_is_not_a_name_refuses_to_start(
    capsys: pytest.CaptureFixture[str],
) -> None:
    with pytest.raises(SystemExit) as stopped:
        main(["3128", "api.test", "my_gitlab"])
    assert stopped.value.code == 2
    assert capsys.readouterr().out == '{"invalid_hosts": ["my_gitlab"]}\n'
