import asyncio
from base64 import b64encode
from hashlib import sha256
from http import HTTPStatus
from typing import Any

import uvicorn
from starlette.datastructures import MutableHeaders
from starlette.requests import Request
from starlette.responses import HTMLResponse, PlainTextResponse, RedirectResponse, Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send
from uvicorn.protocols.http.h11_impl import H11Protocol
from uvicorn.server import ServerState

from nightdokk.features.connected_devices.models import device_name
from nightdokk.features.connected_devices.service import (
    CONNECT_PATH,
    DEVICE_LIFETIME,
    Device,
    DeviceRegistry,
)

DEVICE_IN_SCOPE = "nightdokk.device"
_CLOSE_SECONDS = 1
_READING = frozenset({"GET", "HEAD"})
_REFUSED = (
    "Nothing to see here. If you opened a link, it was used or has expired. Ask for a new one.\n"
)
_CONNECTING = """
const button = document.querySelector("button");
document.querySelector("form").addEventListener("submit", () => {
  button.disabled = true;
  button.textContent = "Connecting…";
  document.querySelector("[role=status]").textContent = "Connecting…";
});
addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});
"""
_CONNECTING_HASH = b64encode(sha256(_CONNECTING.encode()).digest()).decode()
_OWN_HEADERS = {
    "Cache-Control": "no-store",
    "Content-Security-Policy": (
        f"default-src 'none'; script-src 'sha256-{_CONNECTING_HASH}'; style-src 'unsafe-inline'; "
        "form-action 'self'; frame-ancestors 'none'"
    ),
}
_SHARED_HEADERS = {
    "Cache-Control": "no-cache",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Referrer-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
}


_STYLE = """
:root {
  color-scheme: light dark;
  --page: #f7f8fa;
  --card: #ffffff;
  --line: #e3e6ec;
  --text: #23262f;
  --quiet: #4b515e;
  --focus: #5f80e4;
  --button: #2c50bd;
}
@media (prefers-color-scheme: dark) {
  :root {
    --page: #15171c;
    --card: #1b1e24;
    --line: #353943;
    --text: #eceef3;
    --quiet: #b4b9c5;
    --focus: #7f9bef;
  }
}
* { box-sizing: border-box }
body {
  display: grid;
  min-height: 100vh;
  min-height: 100dvh;
  margin: 0;
  padding: 1.5rem;
  place-items: center;
  background: var(--page);
  color: var(--text);
  font: 1rem/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
}
main {
  width: 100%;
  max-width: 25rem;
  padding: 2rem;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--card);
}
h1 { margin: 0; font-size: 1.375rem; font-weight: 600; line-height: 1.3 }
p { margin: 0.5rem 0 0; color: var(--quiet) }
.brand { margin: 0 0 1.5rem; color: var(--text); font-size: 1.25rem; font-weight: 600 }
button {
  width: 100%;
  min-height: 3rem;
  margin-top: 1.5rem;
  border: 0;
  border-radius: 8px;
  background: var(--button);
  color: #ffffff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
button:hover { background: #2444a3 }
button:disabled { background: var(--button); cursor: progress }
button:disabled::before {
  content: "";
  display: inline-block;
  width: 1em;
  height: 1em;
  margin-right: 0.5em;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  vertical-align: -0.125em;
  animation: turn 1s linear infinite;
}
[role=status] {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: 0;
  overflow: hidden;
  clip-path: inset(50%);
}
@keyframes turn { to { transform: rotate(1turn) } }
@media (prefers-reduced-motion: reduce) { button:disabled::before { animation: none } }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px }
"""


def _page(title: str, content: str) -> str:
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>{title}</title>
<style>{_STYLE}</style>
</head>
<body>
<main>
{content}
</main>
</body>
</html>
"""


def _connect_page(ends: str) -> str:
    return _page(
        "Connect this device",
        f"""<p class="brand">Nightdokk</p>
<h1>Connect this device</h1>
<p>This link works once. This browser then stays connected
until {ends}, for 30 days at most.</p>
<form method="post"><button>Connect</button></form>
<p role="status"></p>
<script>{_CONNECTING}</script>""",
    )


_REFUSED_PAGE = _page(
    "Nothing to see here",
    """<h1>Nothing to see here</h1>
<p>If you opened a link, it was used or has expired. Ask for a new one.</p>""",
)


def _refusal(request: Request) -> Response:
    if "text/html" in request.headers.get("accept", ""):
        return HTMLResponse(_REFUSED_PAGE, HTTPStatus.FORBIDDEN, _OWN_HEADERS)
    return PlainTextResponse(_REFUSED, HTTPStatus.FORBIDDEN, _OWN_HEADERS)


def _home() -> Response:
    return RedirectResponse("/", HTTPStatus.SEE_OTHER, _OWN_HEADERS)


def _is_addressed_here(request: Request) -> bool:
    server: tuple[str, int] | None = request.scope.get("server")
    if server is None:
        return False
    host = f"{server[0]}:{server[1]}"
    origins = request.headers.getlist("origin")
    if request.headers.getlist("host") != [host]:
        return False
    if not origins:
        return request.method in _READING
    return origins == [f"http://{host}"]


def _with_shared_headers(send: Send) -> Send:
    async def send_with_headers(message: Message) -> None:
        if message["type"] == "http.response.start":
            headers = MutableHeaders(scope=message)
            for name, value in _SHARED_HEADERS.items():
                headers.setdefault(name, value)
        await send(message)

    return send_with_headers


class DeviceGate:
    def __init__(self, site: ASGIApp, registry: DeviceRegistry, cookie: str, ends: str) -> None:
        self._site = site
        self._registry = registry
        self._cookie = cookie
        self._connect_page = _connect_page(ends)

    def new_link(self) -> str:
        return f"{CONNECT_PATH}{self._registry.new_link()}"

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            raise RuntimeError(f"The device gate serves only http, not {scope['type']}")
        send = _with_shared_headers(send)
        answer = self._answer(Request(scope, receive))
        if isinstance(answer, Response):
            await answer(scope, receive, send)
        else:
            await self._serve(answer, {**scope, DEVICE_IN_SCOPE: answer.id}, receive, send)

    async def _serve(self, device: Device, scope: Scope, receive: Receive, send: Send) -> None:
        async def serve() -> None:
            await self._site(scope, receive, send)

        served = asyncio.create_task(serve())
        gone = asyncio.create_task(self._registry.until_gone(device))
        try:
            await asyncio.wait({served, gone}, return_when=asyncio.FIRST_COMPLETED)
            if served.done():
                await served
        finally:
            served.cancel()
            gone.cancel()
            await asyncio.gather(served, gone, return_exceptions=True)

    def _answer(self, request: Request) -> Response | Device:
        if not _is_addressed_here(request):
            return _refusal(request)
        device = self._registry.recognise(request.cookies.get(self._cookie, ""))
        path: str = request.scope["path"]
        if path.startswith(CONNECT_PATH):
            return _home() if device else self._connect(request, path.removeprefix(CONNECT_PATH))
        return device or _refusal(request)

    def _connect(self, request: Request, code: str) -> Response:
        if request.method in _READING and self._registry.link_works(code):
            return HTMLResponse(self._connect_page, headers=_OWN_HEADERS)
        name = device_name(request.headers.get("user-agent", ""))
        token = self._registry.redeem(code, name) if request.method == "POST" else None
        if token is None:
            return _refusal(request)
        response = _home()
        response.set_cookie(
            self._cookie,
            token,
            max_age=int(DEVICE_LIFETIME.total_seconds()),
            httponly=True,
            samesite="lax",
        )
        return response


class _UnloggedProtocol(H11Protocol):
    def __init__(
        self,
        config: uvicorn.Config,
        server_state: ServerState,
        app_state: dict[str, Any],
        _loop: asyncio.AbstractEventLoop | None = None,
    ) -> None:
        super().__init__(config, server_state, app_state, _loop)
        self.access_log = False


def network_server(gate: DeviceGate) -> uvicorn.Server:
    return uvicorn.Server(network_config(gate))


def network_config(gate: DeviceGate) -> uvicorn.Config:
    return uvicorn.Config(
        gate,
        http=_UnloggedProtocol,
        lifespan="off",
        log_config=None,
        proxy_headers=False,
        server_header=False,
        timeout_graceful_shutdown=_CLOSE_SECONDS,
        ws="none",
    )
