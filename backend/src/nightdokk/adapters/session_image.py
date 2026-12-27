import logging
import subprocess
from pathlib import Path

from pydantic import ValidationError

from nightdokk.core.session_image import is_built_from, labels_command

_logger = logging.getLogger(__name__)
_SECONDS = 5


class PodmanSessionImage:
    def __init__(self, podman: Path, image: str, containers: Path) -> None:
        self._command = labels_command(str(podman), image)
        self._containers = containers

    def is_outdated(self) -> bool | None:
        try:
            labels = subprocess.run(
                self._command,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                errors="replace",
                timeout=_SECONDS,
                check=True,
            ).stdout
            return not is_built_from(self._containers, labels)
        except (OSError, subprocess.SubprocessError, ValidationError) as exc:
            _logger.warning("The session image cannot be compared with this version: %s", exc)
            return None
