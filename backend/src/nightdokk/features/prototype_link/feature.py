import asyncio
import socket
import sys
from contextlib import suppress
from dataclasses import dataclass
from pathlib import Path

from starlette.applications import Starlette
from starlette.routing import Mount
from starlette.staticfiles import StaticFiles

from nightdokk.core.ports import ClockPort
from nightdokk.features.connected_devices.service import DeviceRegistry
from nightdokk.features.device_gate.api import DeviceGate, network_server
from nightdokk.features.prototype_link.service import LinkRequests, WhenParentStops

_SHARING = """
Open this link on the tablet or phone, on the same home network. It works once:

  {link}

A link for another device: npm run prototype:link
To end the access, stop this command.
"""


@dataclass(frozen=True)
class PrototypeShare:
    site: Path
    address: str
    clock: ClockPort


def ask(links: LinkRequests) -> int:
    link = links.ask()
    if link is None:
        print("The prototype is not shared. Run npm run prototype:share first.", file=sys.stderr)
        return 1
    print(link)
    return 0


def run(share: PrototypeShare, links: LinkRequests, when_parent_stops: WhenParentStops) -> int:
    if links.ask() is not None:
        print(
            "This worktree already shares its prototype. Stop that command first, or run "
            "npm run prototype:link for another link.",
            file=sys.stderr,
        )
        return 1
    with suppress(KeyboardInterrupt):
        asyncio.run(_serve(share, links, when_parent_stops))
    return 0


async def _serve(
    share: PrototypeShare, links: LinkRequests, when_parent_stops: WhenParentStops
) -> None:
    listener = socket.create_server((share.address, 0))
    port: int = listener.getsockname()[1]

    site = Starlette(routes=[Mount("/", StaticFiles(directory=share.site, html=True))])
    cookie = f"nightdokk-prototype-{port}"
    gate = DeviceGate(site, DeviceRegistry(share.clock), cookie, "the site stops")
    server = network_server(gate)

    def new_link() -> str:
        return f"http://{share.address}:{port}{gate.new_link()}"

    def stop() -> None:
        server.should_exit = True

    requests = await links.open(new_link)
    try:
        when_parent_stops(stop)
        print(_SHARING.format(link=new_link()), flush=True)
        await server.serve([listener])
    finally:
        requests.close()
        links.remove()
