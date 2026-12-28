import re
from base64 import b64encode
from collections.abc import AsyncIterator
from datetime import timedelta
from hashlib import sha256

import pytest
from httpx2 import ASGITransport, AsyncClient, Response
from starlette.responses import PlainTextResponse

from demo.fakes import FakeClock
from nightdokk.features.connected_devices.service import DeviceRegistry
from nightdokk.features.device_gate.api import DeviceGate

HOST = "192.168.1.20:4321"
ORIGIN = {"Origin": f"http://{HOST}"}
PAGE = "the site"


class Site:
    def __init__(self) -> None:
        self.clock = FakeClock()
        self.gate = DeviceGate(
            PlainTextResponse(PAGE), DeviceRegistry(self.clock), "device", "the site stops"
        )
        self.client = AsyncClient(transport=ASGITransport(self.gate), base_url=f"http://{HOST}")

    async def connect(self) -> Response:
        return await self.client.post(self.gate.new_link(), headers=ORIGIN)


@pytest.fixture
async def site() -> AsyncIterator[Site]:
    opened = Site()
    async with opened.client:
        yield opened


def _is_refused(response: Response) -> bool:
    return (
        response.status_code == 403
        and PAGE not in response.text
        and "Nightdokk" not in response.text
        and "set-cookie" not in response.headers
    )


@pytest.mark.parametrize("path", ["/", "/index.html", "/assets/app.js", "/api/health", "/docs"])
@pytest.mark.parametrize("method", ["GET", "HEAD", "POST", "PUT", "DELETE", "OPTIONS"])
async def test_nothing_is_served_without_access(site: Site, method: str, path: str) -> None:
    site.gate.new_link()

    assert _is_refused(await site.client.request(method, path, headers=ORIGIN))


async def test_a_link_connects_one_device_and_only_when_it_is_confirmed(site: Site) -> None:
    link = site.gate.new_link()
    for method in ("GET", "HEAD", "GET"):
        preview = await site.client.request(method, link)
        assert preview.status_code == 200
        assert "set-cookie" not in preview.headers
    assert _is_refused(await site.client.get("/"))

    connected = await site.client.post(link, headers=ORIGIN)

    assert (connected.status_code, connected.headers["location"]) == (303, "/")
    cookie = connected.headers["set-cookie"]
    assert "HttpOnly" in cookie
    assert "SameSite=lax" in cookie
    assert (await site.client.get("/")).text == PAGE
    site.client.cookies.clear()
    assert _is_refused(await site.client.post(link, headers=ORIGIN))
    assert _is_refused(await site.client.get(link))


async def test_the_browser_may_run_only_the_script_of_the_connect_page(site: Site) -> None:
    page = await site.client.get(site.gate.new_link())

    (script,) = re.findall(r"<script>(.*?)</script>", page.text, re.DOTALL)
    allowed = b64encode(sha256(script.encode()).digest()).decode()
    policy = page.headers["content-security-policy"].split("; ")
    assert "default-src 'none'" in policy
    assert [part for part in policy if part.startswith("script-src")] == [
        f"script-src 'sha256-{allowed}'"
    ]


async def test_a_browser_gets_a_page_that_says_a_used_link_needs_a_new_one(site: Site) -> None:
    refused = await site.client.get("/connect/used", headers={"Accept": "text/html,*/*"})

    assert _is_refused(refused)
    assert refused.headers["content-type"].startswith("text/html")
    assert "Ask for a new one" in refused.text


async def test_a_connected_device_does_not_use_up_another_link(site: Site) -> None:
    await site.connect()
    link = site.gate.new_link()

    assert (await site.client.post(link, headers=ORIGIN)).status_code == 303
    assert (await site.client.get(link)).headers["location"] == "/"

    site.client.cookies.clear()
    assert (await site.client.get(link)).status_code == 200


async def test_a_device_is_forgotten_after_its_lifetime_and_after_a_restart(site: Site) -> None:
    await site.connect()
    site.clock.offset = timedelta(days=29)
    assert (await site.client.get("/")).text == PAGE
    async with Site().client as restarted:
        restarted.cookies = site.client.cookies
        assert _is_refused(await restarted.get("/"))

    site.clock.offset = timedelta(days=30)

    assert _is_refused(await site.client.get("/"))


@pytest.mark.parametrize(
    "origin",
    [None, "null", "http://evil.test", "https://192.168.1.20:4321", "http://192.168.1.20:5173"],
)
async def test_another_origin_cannot_act_with_the_cookie(site: Site, origin: str | None) -> None:
    link = site.gate.new_link()
    headers = {} if origin is None else {"Origin": origin}
    assert _is_refused(await site.client.post(link, headers=headers))
    await site.connect()

    assert _is_refused(await site.client.post("/api/runs", headers=headers))
    assert _is_refused(await site.client.get("/", headers=headers)) == (origin is not None)


@pytest.mark.parametrize("host", ["evil.test", "evil.test:4321", "192.168.1.20", "localhost:4321"])
async def test_another_host_name_is_refused(site: Site, host: str) -> None:
    await site.connect()

    assert _is_refused(await site.client.get("/", headers={"Host": host}))
    assert _is_refused(await site.client.get(site.gate.new_link(), headers={"Host": host}))
