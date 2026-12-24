from collections.abc import Generator
from contextlib import contextmanager

from fastapi import HTTPException

type ErrorKinds = type[Exception] | tuple[type[Exception], ...]


@contextmanager
def http_errors(*statuses: tuple[ErrorKinds, int]) -> Generator[None]:
    try:
        yield
    except Exception as exc:
        status = next((code for kinds, code in statuses if isinstance(exc, kinds)), None)
        if status is None:
            raise
        raise HTTPException(status, str(exc)) from exc
