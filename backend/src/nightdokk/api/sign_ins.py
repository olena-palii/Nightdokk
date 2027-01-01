from fastapi import APIRouter

from nightdokk.api.errors import http_errors
from nightdokk.app.sign_ins import SignIns
from nightdokk.core.models import DomainModel
from nightdokk.core.sign_ins import SignIn


class ProviderSignIn(DomainModel):
    provider: str
    works: bool | None
    may_try: bool


def _shown(known: SignIn) -> ProviderSignIn:
    return ProviderSignIn(provider=known.provider, works=known.works, may_try=known.may_try)


def build_sign_ins_router(sign_ins: SignIns) -> APIRouter:
    router = APIRouter(prefix="/api/sign-ins", tags=["sign-ins"])

    @router.get("")
    def list_sign_ins() -> list[ProviderSignIn]:
        return [_shown(known) for known in sign_ins.list_sign_ins()]

    @router.post("/{provider}/try-again")
    def try_again(provider: str) -> ProviderSignIn:
        with http_errors((LookupError, 404)):
            return _shown(sign_ins.try_again(provider))

    return router
