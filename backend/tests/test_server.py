import argparse
import logging
from typing import cast

import pytest
from fastapi import FastAPI

from nightdokk.adapters.env import logs_requests_from_env
from nightdokk.app.sessions import SessionService
from nightdokk.server import DockServer


@pytest.mark.parametrize(
    ("environment", "shown"),
    [
        ({}, True),
        ({"NIGHTDOKK_REQUEST_LOG": "on"}, True),
        ({"NIGHTDOKK_REQUEST_LOG": "off"}, False),
    ],
)
def test_requests_are_logged_unless_the_log_is_off_and_errors_always(
    environment: dict[str, str], shown: bool
) -> None:
    address = argparse.Namespace(
        host="127.0.0.1", port=0, stop_seconds=1, logs_requests=logs_requests_from_env(environment)
    )
    DockServer(FastAPI(), cast(SessionService, None), address, [])
    assert logging.getLogger("uvicorn.access").hasHandlers() is shown
    assert logging.getLogger("uvicorn.error").hasHandlers()
