from http import HTTPStatus

import uvicorn
from starlette.datastructures import MutableHeaders
from starlette.requests import Request
from starlette.responses import HTMLResponse, PlainTextResponse, RedirectResponse, Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from nightdokk.features.device_gate.service import DEVICE_LIFETIME, DeviceRegistry

_CONNECT_PATH = "/connect/"
_CLOSE_SECONDS = 1
_READING = frozenset({"GET", "HEAD"})
_REFUSED = (
    "Nothing to see here. If you opened a link, it was used or has expired. Ask for a new one.\n"
)
_OWN_HEADERS = {
    "Cache-Control": "no-store",
    "Content-Security-Policy": (
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"
    ),
}
_SHARED_HEADERS = {
    "Cache-Control": "no-cache",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Referrer-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
}
_CONNECT_PAGE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>Connect this device</title>
<style>
body { font: 1.125rem/1.5 system-ui, sans-serif; max-width: 26rem; margin: 20vh auto 0 }
body { padding: 0 1.5rem }
button { font: inherit; font-weight: 600; width: 100%; min-height: 3.5rem; margin-top: 1rem }
</style>
</head>
<body>
<h1>Connect this device</h1>
<p>The link works once. This browser then stays connected
until the site stops, for 30 days at most.</p>
<form method="post"><button>Connect</button></form>
</body>
</html>
"""


def _refusal() -> Response:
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
    def __init__(self, site: ASGIApp, registry: DeviceRegistry, cookie: str) -> None:
        self._site = site
        self._registry = registry
        self._cookie = cookie

    def new_link(self) -> str:
        return f"{_CONNECT_PATH}{self._registry.new_link()}"

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            raise RuntimeError(f"The device gate serves only http, not {scope['type']}")
        request = Request(scope, receive)
        answer = self._answer(request) or self._site
        await answer(scope, receive, _with_shared_headers(send))

    def _answer(self, request: Request) -> Response | None:
        if not _is_addressed_here(request):
            return _refusal()
        allowed = self._registry.is_allowed(request.cookies.get(self._cookie, ""))
        path: str = request.scope["path"]
        if path.startswith(_CONNECT_PATH):
            return _home() if allowed else self._connect(request, path.removeprefix(_CONNECT_PATH))
        return None if allowed else _refusal()

    def _connect(self, request: Request, code: str) -> Response:
        if request.method in _READING and self._registry.link_works(code):
            return HTMLResponse(_CONNECT_PAGE, headers=_OWN_HEADERS)
        token = self._registry.redeem(code) if request.method == "POST" else None
        if token is None:
            return _refusal()
        response = _home()
        response.set_cookie(
            self._cookie,
            token,
            max_age=int(DEVICE_LIFETIME.total_seconds()),
            httponly=True,
            samesite="lax",
        )
        return response


def network_server(gate: DeviceGate) -> uvicorn.Server:
    return uvicorn.Server(
        uvicorn.Config(
            gate,
            access_log=False,
            lifespan="off",
            log_level="warning",
            proxy_headers=False,
            server_header=False,
            timeout_graceful_shutdown=_CLOSE_SECONDS,
            ws="none",
        )
    )
