from fastapi import APIRouter

from nightdokk.app.sign_ins import SignIns
from nightdokk.core.models import DomainModel


class ProviderSignIn(DomainModel):
    provider: str
    works: bool | None
    may_try: bool


def build_sign_ins_router(sign_ins: SignIns) -> APIRouter:
    router = APIRouter(prefix="/api/sign-ins", tags=["sign-ins"])

    @router.get("")
    def list_sign_ins() -> list[ProviderSignIn]:
        return [
            ProviderSignIn(provider=item.provider, works=item.works, may_try=item.may_try)
            for item in sign_ins.list_sign_ins()
        ]

    return router
