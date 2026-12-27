import asyncio
import socket
import sqlite3
from collections.abc import AsyncIterator, Callable
from contextlib import AsyncExitStack, closing
from datetime import timedelta
from hashlib import sha256
from pathlib import Path
from typing import Any

import pytest
from httpx2 import AsyncClient, ConnectError

from nightdokk.features.remote_access.service import REOPENING
from test_remote_access import API, Computer

IN_THE_WAY = "Another program uses port"


class Restarts:
    def __init__(self, stack: AsyncExitStack, folder: Path) -> None:
        self._stack = stack
        self._folder = folder
        self._running: AsyncExitStack | None = None
        self._copies = 0
        self.database = folder / "dock.db"

    async def start(self, prepare: Callable[[Computer], None] = lambda _: None) -> Computer:
        computer = Computer(self._stack, self.database)
        prepare(computer)
        running = AsyncExitStack()
        await running.enter_async_context(computer.app.router.lifespan_context(computer.app))
        self._running = running
        return computer

    async def stop(self) -> None:
        running, self._running = self._running, None
        if running is not None:
            await running.aclose()

    async def crash(self) -> None:
        self._copies += 1
        left = self._folder / f"left-by-crash-{self._copies}.db"
        with closing(sqlite3.connect(self.database)) as now, closing(sqlite3.connect(left)) as copy:
            now.backup(copy)
        await self.stop()
        self.database = left

    async def end(self, ending: str) -> None:
        await (self.crash() if ending == "crash" else self.stop())


@pytest.fixture
async def nightdokk(tmp_path: Path) -> AsyncIterator[Restarts]:
    async with AsyncExitStack() as stack:
        restarts = Restarts(stack, tmp_path)
        yield restarts
        await restarts.stop()


async def _state(computer: Computer) -> dict[str, Any]:
    return (await (await computer.client()).get(API)).json()


async def _reopening_ends() -> None:
    running = {task for task in asyncio.all_tasks() if task.get_name() == REOPENING}
    if running:
        await asyncio.wait(running, timeout=10)


async def _until_open(computer: Computer) -> dict[str, Any]:
    computer.next_try.set()
    await _reopening_ends()
    state = await _state(computer)
    assert state["available"]
    return state


async def _until_it_fails(computer: Computer, retry: int = 10) -> dict[str, Any]:
    assert await asyncio.wait_for(computer.pauses.get(), 10) == retry
    return await _state(computer)


async def _is_let_in(device: AsyncClient) -> bool:
    return (await device.get("/")).status_code == 200


def _rows(database: Path, table: str) -> int:
    with closing(sqlite3.connect(database)) as conn:
        return conn.execute(f"SELECT count(*) FROM {table}").fetchone()[0]  # noqa: S608


@pytest.mark.parametrize("ending", ["stop", "crash"])
async def test_a_device_stays_connected_after_a_restart(nightdokk: Restarts, ending: str) -> None:
    first = await nightdokk.start()
    device = await first.device(await first.turn_on())
    before = await _state(first)

    await nightdokk.end(ending)
    with pytest.raises(ConnectError):
        await device.get("/")
    second = await nightdokk.start()
    after = await _until_open(second)

    assert (await device.get("/")).text == "the product"
    assert (after["enabled"], after["problem"]) == (True, None)
    assert after["devices"] == before["devices"]
    assert len(after["devices"]) == 1


async def test_the_thirty_days_do_not_start_over(nightdokk: Restarts) -> None:
    first = await nightdokk.start()
    device = await first.device(await first.turn_on())
    await nightdokk.stop()

    second = await nightdokk.start(lambda new: setattr(new.clock, "offset", timedelta(days=29)))
    await _until_open(second)
    assert await _is_let_in(device)
    second.clock.offset = timedelta(days=30)

    assert not await _is_let_in(device)
    assert (await _state(second))["devices"] == []
    assert _rows(nightdokk.database, "connected_devices") == 0


async def test_a_device_that_expired_while_stopped_is_deleted(nightdokk: Restarts) -> None:
    first = await nightdokk.start()
    await first.device(await first.turn_on())
    await nightdokk.stop()
    assert _rows(nightdokk.database, "connected_devices") == 1

    await nightdokk.start(lambda new: setattr(new.clock, "offset", timedelta(days=30)))

    assert _rows(nightdokk.database, "connected_devices") == 0


@pytest.mark.parametrize("ending", ["stop", "crash"])
@pytest.mark.parametrize("change", ["remove all", "disconnect", "turn off"])
async def test_what_was_removed_stays_removed(
    nightdokk: Restarts, change: str, ending: str
) -> None:
    first = await nightdokk.start()
    local = await first.turn_on()
    kept = await first.device(local)
    gone = await first.device(local)
    if change == "remove all":
        assert (await local.delete(f"{API}/devices")).status_code == 200
    elif change == "turn off":
        assert (await local.put(API, json={"enabled": False})).status_code == 200
    else:
        await asyncio.gather(gone.delete(f"{API}/devices/current"), return_exceptions=True)

    await nightdokk.end(ending)
    second = await nightdokk.start()

    if change == "turn off":
        assert (await _state(second))["enabled"] is False
        assert _rows(nightdokk.database, "connected_devices") == 0
        assert second.builds == []
        return
    await _until_open(second)
    assert not await _is_let_in(gone)
    assert await _is_let_in(kept) == (change == "disconnect")


@pytest.mark.parametrize("change", ["remove all", "turn off"])
async def test_a_removal_that_cannot_be_saved_is_not_reported_as_done(
    nightdokk: Restarts, change: str
) -> None:
    first = await nightdokk.start()
    device = await first.device(await first.turn_on())
    with first.database.write() as conn:
        for table in ("remote_access", "connected_devices"):
            conn.execute(
                f"CREATE TRIGGER keep_{table} BEFORE DELETE ON {table} "
                "BEGIN SELECT RAISE(ABORT, 'disk full'); END"
            )
    local = await first.client()

    with pytest.raises(sqlite3.Error, match="disk full"):
        if change == "remove all":
            await local.delete(f"{API}/devices")
        else:
            await local.put(API, json={"enabled": False})

    state = await _state(first)
    assert (state["enabled"], len(state["devices"])) == (True, 1)
    assert await _is_let_in(device)


async def test_a_device_that_cannot_be_saved_gets_no_cookie_and_can_try_again(
    nightdokk: Restarts,
) -> None:
    first = await nightdokk.start()
    local = await first.turn_on()
    url: str = (await local.post(f"{API}/links")).json()["url"]
    with first.database.write() as conn:
        conn.execute(
            "CREATE TRIGGER full BEFORE INSERT ON connected_devices "
            "BEGIN SELECT RAISE(ABORT, 'disk full'); END"
        )
    async with AsyncClient(headers={"Origin": url.split("/connect/")[0]}) as device:
        failed = await device.post(url)
        assert (failed.status_code, "set-cookie" in failed.headers) == (500, False)
        assert (await _state(first))["devices"] == []
        with first.database.write() as conn:
            conn.execute("DROP TRIGGER full")

        assert (await device.post(url)).status_code == 303


async def test_the_database_holds_no_token_and_no_link(nightdokk: Restarts) -> None:
    first = await nightdokk.start()
    local = await first.turn_on()
    device = await first.device(local)
    code = (await local.post(f"{API}/links")).json()["url"].split("/connect/")[1]
    (token,) = device.cookies.values()
    await nightdokk.crash()

    stored = nightdokk.database.read_bytes()

    assert sha256(token.encode()).digest() in stored
    for secret in (token, code):
        assert secret.encode() not in stored
    assert sha256(code.encode()).digest() not in stored


async def test_access_waits_for_the_home_network_and_keeps_the_devices(
    nightdokk: Restarts,
) -> None:
    first = await nightdokk.start()
    device = await first.device(await first.turn_on())
    await nightdokk.stop()

    second = await nightdokk.start(lambda new: setattr(new, "network", None))
    waiting = await _until_it_fails(second)
    assert waiting["problem"] == "no network"
    assert (waiting["enabled"], waiting["available"]) == (True, False)
    assert len(waiting["devices"]) == 1
    second.network = "127.0.0.1"

    assert (await _until_open(second))["problem"] is None
    assert await _is_let_in(device)


async def test_a_new_address_at_startup_forgets_the_devices_for_good(nightdokk: Restarts) -> None:
    first = await nightdokk.start()
    device = await first.device(await first.turn_on())
    await nightdokk.stop()

    second = await nightdokk.start(lambda new: setattr(new, "network", "localhost"))
    assert (await _until_open(second))["devices"] == []
    await nightdokk.crash()
    third = await nightdokk.start()

    assert (await _until_open(third))["devices"] == []
    with pytest.raises(ConnectError):
        await device.get("/")


async def test_access_waits_for_its_old_port(nightdokk: Restarts) -> None:
    first = await nightdokk.start()
    device = await first.device(await first.turn_on())
    await nightdokk.stop()
    port = device.base_url.port
    assert port is not None

    with socket.create_server(("127.0.0.1", port)):
        second = await nightdokk.start()
        waiting = await _until_it_fails(second)
        assert waiting["problem"].startswith(f"{IN_THE_WAY} {port},")
        assert (waiting["available"], len(waiting["devices"])) == (False, 1)

    await _until_open(second)
    assert await _is_let_in(device)


async def test_turning_off_and_on_leaves_a_taken_port(nightdokk: Restarts) -> None:
    first = await nightdokk.start()
    device = await first.device(await first.turn_on())
    await nightdokk.stop()
    port = device.base_url.port
    assert port is not None

    with socket.create_server(("127.0.0.1", port)):
        second = await nightdokk.start()
        await _until_it_fails(second)
        local = await second.client()
        await local.put(API, json={"enabled": False})
        state = (await local.put(API, json={"enabled": True})).json()
        assert (state["available"], state["devices"]) == (True, [])
        assert await _is_let_in(await second.device(local))


async def test_a_site_that_cannot_be_built_is_built_later(nightdokk: Restarts) -> None:
    first = await nightdokk.start()
    device = await first.device(await first.turn_on())
    await nightdokk.stop()

    second = await nightdokk.start(lambda new: setattr(new, "build_problem", "no site"))
    waiting = await _until_it_fails(second, 300)
    assert (waiting["problem"], waiting["available"]) == ("no site", False)
    second.build_problem = None

    await _until_open(second)
    assert await _is_let_in(device)


async def test_nightdokk_starts_and_stops_while_the_site_is_not_open(nightdokk: Restarts) -> None:
    first = await nightdokk.start()
    await first.turn_on()
    await nightdokk.stop()

    second = await nightdokk.start(lambda new: setattr(new, "network", None))
    state = await _state(second)
    assert (state["enabled"], state["available"], state["problem"]) == (True, False, None)
    await _until_it_fails(second)
    await nightdokk.stop()

    assert _rows(nightdokk.database, "remote_access") == 1


async def test_access_turned_off_while_it_waits_is_not_opened_later(nightdokk: Restarts) -> None:
    first = await nightdokk.start()
    await first.turn_on()
    await nightdokk.stop()
    second = await nightdokk.start(lambda new: setattr(new, "network", None))
    await _until_it_fails(second)
    local = await second.client()

    off = (await local.put(API, json={"enabled": False})).json()
    second.network = "127.0.0.1"
    second.next_try.set()
    await _reopening_ends()

    assert (off["enabled"], off["problem"]) == (False, None)
    assert (await _state(second))["available"] is False
    assert second.builds == []


async def test_the_last_use_is_saved_at_most_every_five_minutes(nightdokk: Restarts) -> None:
    def saved() -> str:
        with closing(sqlite3.connect(nightdokk.database)) as conn:
            return conn.execute("SELECT last_seen_at FROM connected_devices").fetchone()[0]

    first = await nightdokk.start()
    device = await first.device(await first.turn_on())
    start = saved()

    first.clock.offset = timedelta(minutes=4, seconds=59)
    assert await _is_let_in(device)
    assert saved() == start
    assert (await _state(first))["devices"][0]["last_seen_at"] > start

    first.clock.offset = timedelta(minutes=5)
    assert await _is_let_in(device)
    assert saved() > start


async def test_a_last_use_that_cannot_be_saved_does_not_refuse_the_device(
    nightdokk: Restarts,
) -> None:
    first = await nightdokk.start()
    device = await first.device(await first.turn_on())
    with first.database.write() as conn:
        conn.execute(
            "CREATE TRIGGER full BEFORE UPDATE ON connected_devices "
            "BEGIN SELECT RAISE(ABORT, 'disk full'); END"
        )
    first.clock.offset = timedelta(minutes=5)

    assert await _is_let_in(device)


async def test_a_network_lost_while_running_is_shown_and_tried_again(nightdokk: Restarts) -> None:
    running = await nightdokk.start()
    local = await running.turn_on()
    device = await running.device(local)
    running.network = None

    assert (await local.post(f"{API}/links")).status_code == 503
    lost = await _until_it_fails(running)
    assert (lost["available"], lost["problem"]) == (False, "no network")
    assert len(lost["devices"]) == 1
    running.network = "127.0.0.1"

    assert (await _until_open(running))["problem"] is None
    assert await _is_let_in(device)


async def test_an_expired_device_is_deleted_once_the_database_can_be_written(
    nightdokk: Restarts,
) -> None:
    running = await nightdokk.start()
    device = await running.device(await running.turn_on())
    with running.database.write() as conn:
        conn.execute(
            "CREATE TRIGGER busy BEFORE DELETE ON connected_devices "
            "BEGIN SELECT RAISE(ABORT, 'busy'); END"
        )
    running.clock.offset = timedelta(days=30)
    assert (await _state(running))["devices"] == []
    assert _rows(nightdokk.database, "connected_devices") == 1
    with running.database.write() as conn:
        conn.execute("DROP TRIGGER busy")

    assert (await _state(running))["devices"] == []
    assert _rows(nightdokk.database, "connected_devices") == 0
    assert not await _is_let_in(device)


async def test_a_stop_ends_an_open_stream_and_keeps_its_device(nightdokk: Restarts) -> None:
    first = await nightdokk.start()
    device = await first.device(await first.turn_on())
    async with device.stream("GET", "/api/stream") as stream:
        assert await anext(stream.aiter_lines()) == "data: first"
        await asyncio.wait_for(nightdokk.stop(), 5)

    await _until_open(await nightdokk.start())
    assert await _is_let_in(device)


async def test_an_expired_device_is_deleted_when_nobody_looks(nightdokk: Restarts) -> None:
    running = await nightdokk.start()
    await running.device(await running.turn_on())
    await running.cleanups.acquire()
    running.clock.offset = timedelta(days=30)

    running.next_cleanup.set()
    await asyncio.wait_for(running.cleanups.acquire(), 10)

    assert _rows(nightdokk.database, "connected_devices") == 0


@pytest.mark.parametrize("worked_meanwhile", [True, False])
async def test_a_lost_network_does_not_wait_for_an_earlier_build_problem(
    nightdokk: Restarts, worked_meanwhile: bool
) -> None:
    first = await nightdokk.start()
    await first.turn_on()
    await nightdokk.stop()
    second = await nightdokk.start(lambda new: setattr(new, "build_problem", "no site"))
    await _until_it_fails(second, 300)
    second.build_problem = None
    local = await second.client()
    if worked_meanwhile:
        assert (await local.post(f"{API}/links")).status_code == 201
    second.network = None

    assert (await local.post(f"{API}/links")).status_code == 503

    assert (await _until_it_fails(second, 10))["problem"] == "no network"
    second.network = "127.0.0.1"
    await _until_open(second)


async def test_the_state_names_the_link_that_still_works(nightdokk: Restarts) -> None:
    running = await nightdokk.start()
    local = await running.turn_on()
    await running.device(local)
    assert (await _state(running))["unused_link"] is None
    await local.post(f"{API}/links")
    link = (await local.post(f"{API}/links")).json()["device_id"]
    assert (await _state(running))["unused_link"] == link
    running.network = None
    assert (await local.post(f"{API}/links")).status_code == 503
    assert (await _until_it_fails(running))["unused_link"] == link
    running.network = "localhost"

    assert (await _until_open(running))["unused_link"] is None


async def test_an_address_that_changes_during_the_build_is_noticed(nightdokk: Restarts) -> None:
    first = await nightdokk.start()
    device = await first.device(await first.turn_on())
    await nightdokk.stop()

    second = await nightdokk.start(lambda new: setattr(new, "network_after_build", "localhost"))

    assert (await _until_open(second))["devices"] == []
    with pytest.raises(ConnectError):
        await device.get("/")
