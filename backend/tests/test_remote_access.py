import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import AsyncExitStack, suppress
from datetime import timedelta
from pathlib import Path
from shutil import rmtree
from time import monotonic

import pytest
from fastapi import FastAPI
from fastapi.responses import StreamingResponse
from httpx2 import ASGITransport, AsyncClient, ConnectError, RemoteProtocolError, Response

from demo.fakes import FakeClock
from nightdokk.adapters.sqlite.database import Database
from nightdokk.features.remote_access import feature as remote_access

API = "/api/remote-access"
LOCAL = "http://localhost:5173"
IPAD = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1"


class Computer:
    def __init__(
        self, clients: AsyncExitStack, database: Path, built_site: Path | None = None
    ) -> None:
        self.clients = clients
        self.database = Database(database)
        self.database.migrate()
        self.clock = FakeClock()
        self.network: str | None = "127.0.0.1"
        self.build_problem: str | None = None
        self.newer_pages: Path | None = None
        self.network_after_build: str | None = None
        self.builds: list[Path] = []
        self.pauses: asyncio.Queue[float] = asyncio.Queue()
        self.next_try = asyncio.Event()
        self.next_cleanup = asyncio.Event()
        self.cleanups = asyncio.Semaphore(0)
        self.app = FastAPI()
        self.app.add_api_route("/api/health", lambda: "healthy")
        self.app.add_api_route("/api/stream", self._stream)
        self.app.add_api_route("/api/slow", self._slow)
        self.asked = asyncio.Event()
        self.answer = asyncio.Event()
        self.seconds_left = 0.0
        self.answers = True
        wiring = remote_access.RemoteAccessWiring(
            self.clock,
            self._address,
            self._build,
            self._stop_deadline,
            0,
            self._pause,
            lambda: self.newer_pages,
            built_site,
        )
        remote_access.install(self.app, self.database, wiring)

    async def _pause(self, seconds: float) -> None:
        if seconds == 3600:
            self.cleanups.release()
            await self.next_cleanup.wait()
            self.next_cleanup.clear()
            return
        self.pauses.put_nowait(seconds)
        await self.next_try.wait()
        self.next_try.clear()

    def _address(self) -> str:
        if self.network is None:
            raise RuntimeError("no network")
        return self.network

    def _build(self, folder: Path) -> str | None:
        self.builds.append(folder)
        self.network = self.network_after_build or self.network
        (folder / "index.html").write_text("the product", encoding="utf-8")
        (folder / "prototype.html").write_text("the prototype", encoding="utf-8")
        (folder / "own.js").write_text("own", encoding="utf-8")
        return self.build_problem

    def _stop_deadline(self) -> float:
        if self.answers:
            asyncio.get_running_loop().call_later(0.2, self.answer.set)
        return monotonic() + self.seconds_left

    async def _slow(self) -> str:
        self.asked.set()
        await self.answer.wait()
        return "answered"

    async def _stream(self) -> StreamingResponse:
        async def frames() -> AsyncIterator[str]:
            yield "data: first\n\n"
            await asyncio.Event().wait()

        return StreamingResponse(frames(), media_type="text/event-stream")

    async def client(self, *, address: str = "127.0.0.1", url: str = LOCAL) -> AsyncClient:
        transport = ASGITransport(self.app, client=(address, 50000))
        return await self.clients.enter_async_context(
            AsyncClient(transport=transport, base_url=url)
        )

    async def turn_on(self) -> AsyncClient:
        local = await self.client()
        assert (await local.put(API, json={"enabled": True})).status_code == 200
        return local

    async def device(self, local: AsyncClient) -> AsyncClient:
        url: str = (await local.post(f"{API}/links")).json()["url"]
        base = url.split("/connect/", maxsplit=1)[0]
        headers = {"Origin": base, "User-Agent": IPAD}
        device = await self.clients.enter_async_context(AsyncClient(base_url=base, headers=headers))
        assert (await device.post(url)).status_code == 303
        return device


@pytest.fixture
async def computer(tmp_path: Path) -> AsyncIterator[Computer]:
    async with AsyncExitStack() as clients:
        made = Computer(clients, tmp_path / "dock.db")
        await clients.enter_async_context(made.app.router.lifespan_context(made.app))
        yield made


async def test_network_access_is_off_until_it_is_turned_on(computer: Computer) -> None:
    local = await computer.client()

    assert (await local.get(API)).json() == {
        "enabled": False,
        "available": False,
        "problem": None,
        "unused_link": None,
        "on_this_computer": True,
        "devices": [],
    }
    assert (await local.post(f"{API}/links")).status_code == 409
    assert computer.builds == []


async def test_a_link_connects_one_device_to_the_product(computer: Computer) -> None:
    local = await computer.turn_on()
    url = (await local.post(f"{API}/links")).json()["url"]
    base, code = url.split("/connect/")
    async with AsyncClient(base_url=base, headers={"Origin": base, "User-Agent": IPAD}) as device:
        for path in ("/", "/api/health", API, "/docs"):
            assert (await device.get(path)).status_code == 403
        assert (await device.get(url)).status_code == 200

        assert (await device.post(url)).status_code == 303

        assert (await device.get("/")).text == "the product"
        assert (await device.get("/api/health")).json() == "healthy"
        assert (await device.get("/prototype.html")).text == "the prototype"
        for path in ("/docs", "/openapi.json", "/other.html"):
            assert (await device.get(path)).status_code == 404
        device.cookies.clear()
        assert (await device.get("/prototype.html")).status_code == 403
        assert (await device.post(url)).status_code == 403
    (listed,) = (await local.get(API)).json()["devices"]
    assert (listed["name"], listed["this_device"]) == ("iPad, Safari", False)
    assert code not in (await local.get(API)).text


async def test_a_connected_device_gets_a_newer_page_without_a_restart(
    computer: Computer, tmp_path: Path
) -> None:
    device = await computer.device(await computer.turn_on())
    assert (await device.get("/")).text == "the product"
    newer = tmp_path / "newer"
    newer.mkdir()
    (newer / "index.html").write_text("a newer page", encoding="utf-8")

    computer.newer_pages = newer

    assert (await device.get("/")).text == "a newer page"
    assert (await device.get("/own.js")).text == "own"
    assert (await device.get("/api/health")).json() == "healthy"
    assert (await device.get("/other.js")).status_code == 404
    device.cookies.clear()
    assert (await device.get("/")).status_code == 403


async def test_a_site_that_is_already_built_is_served_from_its_own_folder_and_stays_there(
    tmp_path: Path,
) -> None:
    site = tmp_path / "site"
    site.mkdir()
    (site / "index.html").write_text("installed", encoding="utf-8")
    (tmp_path / "private.txt").write_text("private", encoding="utf-8")
    async with AsyncExitStack() as clients:
        computer = Computer(clients, tmp_path / "dock.db", site)
        async with computer.app.router.lifespan_context(computer.app):
            device = await computer.device(await computer.turn_on())
            assert (await device.get("/")).text == "installed"
            for path in ("/../private.txt", "/%2e%2e/private.txt"):
                assert (await device.get(path)).status_code == 404
            device.cookies.clear()
            assert (await device.get("/")).status_code == 403
    assert computer.builds == []
    assert (site / "index.html").is_file()


async def test_an_unused_link_expires_after_ten_minutes(computer: Computer) -> None:
    local = await computer.turn_on()
    link = (await local.post(f"{API}/links")).json()
    base = link["url"].split("/connect/")[0]
    async with AsyncClient(headers={"Origin": base}) as device:
        computer.clock.offset = timedelta(minutes=9, seconds=59)
        assert (await device.get(link["url"])).status_code == 200

        computer.clock.offset = timedelta(minutes=10)

        assert (await device.get(link["url"])).status_code == 403
        assert (await device.post(link["url"])).status_code == 403


async def test_a_new_link_turns_off_the_unused_one_and_keeps_the_devices(
    computer: Computer,
) -> None:
    local = await computer.turn_on()
    connected = await computer.device(local)
    earlier = (await local.post(f"{API}/links")).json()["url"]
    latest = (await local.post(f"{API}/links")).json()["url"]
    async with AsyncClient(headers={"Origin": latest.split("/connect/")[0]}) as device:
        assert (await device.get(earlier)).status_code == 403
        assert (await device.post(earlier)).status_code == 403
        assert (await device.post(latest)).status_code == 303
    assert (await connected.get("/")).text == "the product"


async def test_a_device_may_remove_every_device_but_not_let_others_in(
    computer: Computer,
) -> None:
    local = await computer.turn_on()
    device = await computer.device(local)
    other = await computer.device(local)

    assert (await device.post(f"{API}/links")).status_code == 403
    assert (await device.put(API, json={"enabled": False})).status_code == 403
    seen = (await device.get(API)).json()
    assert seen["on_this_computer"] is False
    assert [item["this_device"] for item in seen["devices"]] == [True, False]

    with suppress(RemoteProtocolError):
        await device.delete(f"{API}/devices")

    assert (await other.get("/")).status_code == 403
    assert (await device.get("/")).status_code == 403
    after = (await local.get(API)).json()
    assert (after["enabled"], after["devices"]) == (True, [])
    assert (await (await computer.device(local)).get("/")).status_code == 200


async def test_a_device_disconnects_only_itself(computer: Computer) -> None:
    local = await computer.turn_on()
    device = await computer.device(local)
    other = await computer.device(local)
    kept = (await local.get(API)).json()["devices"][1]["id"]

    with suppress(RemoteProtocolError):
        await device.delete(f"{API}/devices/current")

    assert (await device.get("/")).status_code == 403
    assert (await other.get("/")).text == "the product"
    assert [item["id"] for item in (await local.get(API)).json()["devices"]] == [kept]


async def test_the_computer_itself_has_no_device_to_disconnect(computer: Computer) -> None:
    local = await computer.turn_on()
    await computer.device(local)

    assert (await local.delete(f"{API}/devices/current")).status_code == 403
    assert len((await local.get(API)).json()["devices"]) == 1


def _is_refused(response: Response) -> bool:
    return response.status_code == 403


@pytest.mark.parametrize(
    ("address", "url", "origin"),
    [
        ("192.168.1.9", LOCAL, None),
        ("127.0.0.1", "http://192.168.1.20:5173", None),
        ("127.0.0.1", "http://evil.test", None),
        ("127.0.0.1", "http://localhost.evil.test:5173", None),
        ("127.0.0.1", LOCAL, "http://evil.test"),
        ("127.0.0.1", LOCAL, "http://localhost:4000"),
        ("127.0.0.1", LOCAL, "null"),
    ],
)
async def test_a_forwarded_or_foreign_request_is_not_taken_for_this_computer(
    computer: Computer, address: str, url: str, origin: str | None
) -> None:
    local = await computer.turn_on()
    await computer.device(local)
    visitor = await computer.client(address=address, url=url)
    headers = {} if origin is None else {"Origin": origin}

    assert _is_refused(await visitor.post(f"{API}/links", headers=headers))
    assert _is_refused(await visitor.put(API, json={"enabled": False}, headers=headers))
    assert _is_refused(await visitor.delete(f"{API}/devices", headers=headers))
    state = (await visitor.get(API, headers=headers)).json()
    assert state["on_this_computer"] is False
    assert len(state["devices"]) == 1


@pytest.mark.parametrize("address", ["127.0.0.1", "::1", "::ffff:127.0.0.1"])
async def test_the_page_on_this_computer_makes_links(computer: Computer, address: str) -> None:
    await computer.turn_on()
    local = await computer.client(address=address)

    made = await local.post(f"{API}/links", headers={"Origin": LOCAL})

    assert made.status_code == 201


@pytest.mark.parametrize("ending", ["removed", "turned off"])
async def test_losing_access_cuts_an_open_event_stream(computer: Computer, ending: str) -> None:
    local = await computer.turn_on()
    device = await computer.device(local)

    async with device.stream("GET", "/api/stream") as stream:
        lines = stream.aiter_lines()
        assert await anext(lines) == "data: first"
        if ending == "removed":
            assert (await local.delete(f"{API}/devices")).json()["devices"] == []
        else:
            await local.put(API, json={"enabled": False})
        with pytest.raises(RemoteProtocolError):
            async with asyncio.timeout(10):
                async for _ in lines:
                    pass

    if ending != "turned off":
        assert (await device.get("/api/stream")).status_code == 403


async def test_turning_off_closes_the_port_and_forgets_the_devices(computer: Computer) -> None:
    local = await computer.turn_on()
    device = await computer.device(local)

    off = await local.put(API, json={"enabled": False})

    assert (off.json()["enabled"], off.json()["devices"]) == (False, [])
    with pytest.raises(ConnectError):
        await device.get("/")
    assert not computer.builds[0].exists()


async def test_a_stopped_nightdokk_lets_no_device_in(tmp_path: Path) -> None:
    async with AsyncExitStack() as clients:
        computer = Computer(clients, tmp_path / "dock.db")
        async with computer.app.router.lifespan_context(computer.app):
            device = await computer.device(await computer.turn_on())
            assert (await device.get("/")).status_code == 200
        with pytest.raises(ConnectError):
            await device.get("/")


@pytest.mark.parametrize("missing", ["network", "site"])
async def test_access_stays_off_when_it_cannot_be_opened(computer: Computer, missing: str) -> None:
    if missing == "network":
        computer.network = None
    else:
        computer.build_problem = "no site"
    local = await computer.client()

    failed = await local.put(API, json={"enabled": True})

    assert (failed.status_code, failed.json()["detail"]) == (503, f"no {missing}")
    assert (await local.get(API)).json()["enabled"] is False


async def test_a_new_home_address_forgets_the_devices_of_the_old_one(computer: Computer) -> None:
    local = await computer.turn_on()
    device = await computer.device(local)
    computer.network = "localhost"

    link = (await local.post(f"{API}/links")).json()

    assert link["url"].startswith("http://localhost:")
    assert (await local.get(API)).json()["devices"] == []
    with pytest.raises(ConnectError):
        await device.get("/")


@pytest.mark.parametrize("address", [None, "192.0.2.1"])
async def test_devices_keep_their_access_when_a_new_address_cannot_be_opened(
    computer: Computer, address: str | None
) -> None:
    local = await computer.turn_on()
    device = await computer.device(local)
    computer.network = address

    assert (await local.post(f"{API}/links")).status_code == 503

    assert (await device.get("/")).text == "the product"
    assert len((await local.get(API)).json()["devices"]) == 1


async def test_a_lost_build_is_made_again(computer: Computer) -> None:
    local = await computer.turn_on()
    device = await computer.device(local)
    rmtree(computer.builds[0])

    await computer.turn_on()

    assert (await device.get("/")).text == "the product"


async def test_turning_on_twice_at_once_builds_once(computer: Computer) -> None:
    await asyncio.gather(computer.turn_on(), computer.turn_on())

    assert len(computer.builds) == 1


async def test_a_link_names_the_device_it_lets_in(computer: Computer) -> None:
    local = await computer.turn_on()
    unused = (await local.post(f"{API}/links")).json()
    used = (await local.post(f"{API}/links")).json()
    base = used["url"].split("/connect/")[0]
    async with AsyncClient(headers={"Origin": base}) as device:
        assert (await device.post(used["url"])).status_code == 303

    (listed,) = (await local.get(API)).json()["devices"]
    assert listed["id"] == used["device_id"] != unused["device_id"]


class _Kept(logging.Handler):
    def __init__(self) -> None:
        super().__init__()
        self.lines: list[str] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.lines.append(record.getMessage())


async def test_the_access_log_keeps_no_code_and_still_works_for_the_main_server(
    computer: Computer,
) -> None:
    kept = _Kept()
    log = logging.getLogger("uvicorn.access")
    log.addHandler(kept)
    level = log.level
    log.setLevel(logging.INFO)
    try:
        await computer.device(await computer.turn_on())
        log.info("a request to the main server")
    finally:
        log.setLevel(level)
        log.removeHandler(kept)
    assert kept.lines == ["a request to the main server"]


async def test_a_stop_gives_a_device_the_whole_time_that_is_left(tmp_path: Path) -> None:
    async with AsyncExitStack() as clients:
        computer = Computer(clients, tmp_path / "dock.db")
        computer.seconds_left = 0.9
        async with computer.app.router.lifespan_context(computer.app):
            device = await computer.device(await computer.turn_on())
            request = asyncio.create_task(device.get("/api/slow"))
            await computer.asked.wait()
        assert (await request).json() == "answered"


async def test_a_stop_cuts_a_device_that_still_waits_at_the_deadline(tmp_path: Path) -> None:
    async with asyncio.timeout(10), AsyncExitStack() as clients:
        computer = Computer(clients, tmp_path / "dock.db")
        computer.answers = False
        computer.seconds_left = 0.3
        async with computer.app.router.lifespan_context(computer.app):
            device = await computer.device(await computer.turn_on())
            request = asyncio.create_task(device.get("/api/slow"))
            await computer.asked.wait()
        assert not computer.answer.is_set()
        assert (await request).status_code == 500
