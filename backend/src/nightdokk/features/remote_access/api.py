import re
from ipaddress import ip_address
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request

from nightdokk.api.errors import http_errors
from nightdokk.features.device_gate.api import DEVICE_IN_SCOPE
from nightdokk.features.network_site.ports import SiteUnavailableError
from nightdokk.features.remote_access.models import DeviceLink, RemoteAccess, RemoteAccessChange
from nightdokk.features.remote_access.service import (
    RemoteAccessOffError,
    RemoteAccessService,
)

_THIS_COMPUTER = re.compile(r"(localhost|127\.0\.0\.1|\[::1\])(:\d+)?")


def _is_loopback(host: str) -> bool:
    try:
        address = ip_address(host)
    except ValueError:
        return False
    return (getattr(address, "ipv4_mapped", None) or address).is_loopback


def _is_on_this_computer(request: Request) -> bool:
    if DEVICE_IN_SCOPE in request.scope or request.client is None:
        return False
    hosts = request.headers.getlist("host")
    origins = request.headers.getlist("origin")
    return (
        _is_loopback(request.client.host)
        and len(hosts) == 1
        and _THIS_COMPUTER.fullmatch(hosts[0]) is not None
        and origins in ([], [f"http://{hosts[0]}"])
    )


def _only_on_this_computer(request: Request) -> None:
    if not _is_on_this_computer(request):
        raise HTTPException(403, "Do this on the computer that runs Nightdokk")


def _current_device(request: Request) -> UUID | None:
    return request.scope.get(DEVICE_IN_SCOPE)


def _known_visitor(request: Request) -> None:
    if _current_device(request) is None:
        _only_on_this_computer(request)


def _connected_device(request: Request) -> UUID:
    device_id = _current_device(request)
    if device_id is None:
        raise HTTPException(403, "Do this on a connected device")
    return device_id


def build_remote_access_router(service: RemoteAccessService) -> APIRouter:
    router = APIRouter(prefix="/api/remote-access", tags=["remote access"])

    def state(request: Request) -> RemoteAccess:
        return RemoteAccess(
            enabled=service.enabled,
            available=service.available,
            problem=service.problem,
            unused_link=service.unused_link(),
            on_this_computer=_is_on_this_computer(request),
            devices=service.devices(_current_device(request)),
        )

    @router.get("")
    async def remote_access(request: Request) -> RemoteAccess:
        return state(request)

    @router.put("", dependencies=[Depends(_only_on_this_computer)])
    async def change_remote_access(request: Request, change: RemoteAccessChange) -> RemoteAccess:
        with http_errors((SiteUnavailableError, 503)):
            await (service.turn_on() if change.enabled else service.turn_off())
        return state(request)

    @router.post("/links", status_code=201, dependencies=[Depends(_only_on_this_computer)])
    async def connect_device() -> DeviceLink:
        with http_errors((RemoteAccessOffError, 409), (SiteUnavailableError, 503)):
            return await service.new_link()

    @router.delete("/devices", dependencies=[Depends(_known_visitor)])
    async def remove_all_devices(request: Request) -> RemoteAccess:
        service.remove_all()
        return state(request)

    @router.delete("/devices/current")
    async def disconnect_this_device(
        request: Request, device_id: Annotated[UUID, Depends(_connected_device)]
    ) -> RemoteAccess:
        service.remove(device_id)
        return state(request)

    return router
