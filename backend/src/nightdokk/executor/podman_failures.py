import logging
from collections.abc import Callable

from nightdokk.adapters.podman import LocalPodmanNode
from nightdokk.core.connection import StartRefusedError
from nightdokk.core.models import DiskFullError
from nightdokk.core.ports import NodeTimeoutError, NodeUnavailableError
from nightdokk.executor.channel import ServerGoneError
from nightdokk.executor.errors import NoSuchContainerError

_logger = logging.getLogger(__name__)


def asked[R](node: LocalPodmanNode, work: Callable[[], R], container: str | None = None) -> R:
    try:
        return work()
    except Exception as exc:
        if getattr(exc, "__notes__", ()):
            _logger.warning("Podman failed, and so did the cleanup", exc_info=exc)
        if isinstance(exc, (NodeTimeoutError, DiskFullError, ServerGoneError, StartRefusedError)):
            raise
        found = node.is_available() if container is None else node.has_container(container)
        if container is not None and found is False:
            raise NoSuchContainerError(f"No such container: {container}") from exc
        if not found:
            raise NodeUnavailableError from exc
        raise
