import hashlib
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from nightdokk.features.doctor.ports import CommandResult, HostProbe
from nightdokk.features.doctor_database.models import Check, Passed, Problem

IMAGE_LABEL = "nightdokk.image_source"
_BACKEND_COMMAND = re.compile(r" -m (nightdokk|demo\.server)( |$)")
_FRONTEND_COMMAND = re.compile(r"node_modules/\.bin/vite( |$)")
_SITE_COMMAND = re.compile(r"scripts/run\.mjs start$")
_MIN_FREE_BYTES = 5_000_000_000
_STORE_FORMAT = "{{.Store.GraphRootAllocated}} {{.Store.GraphRootUsed}}"


class Report(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    checks: tuple[Check, ...]


@dataclass(frozen=True)
class DoctorSetup:
    database: Path
    backups: Path
    image: str
    repository: Path
    backend_port: int
    frontend_port: int
    platform: str
    session_memory_mb: int


class _SignIn(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    provider: str
    signed_in: bool


class _Resources(BaseModel):
    Memory: int


class _Machine(BaseModel):
    Resources: _Resources


_LABELS = TypeAdapter(dict[str, str] | None)
_SIGN_INS = TypeAdapter(Annotated[list[_SignIn], Field(min_length=1)])
_MACHINES = TypeAdapter(Annotated[list[_Machine], Field(min_length=1)])


def image_source_hash(directory: Path) -> str:
    digest = hashlib.sha256()
    files = {path.relative_to(directory): path for path in directory.rglob("*") if path.is_file()}
    for name, path in sorted(files.items(), key=lambda item: item[0].as_posix()):
        if not any(part.startswith(".") for part in name.parts):
            digest.update(name.as_posix().encode() + b"\0" + path.read_bytes() + b"\0")
    return digest.hexdigest()


def image_label(repository: Path) -> str:
    return f"{IMAGE_LABEL}={image_source_hash(repository / 'containers')}"


def _last_line(result: CommandResult) -> str:
    lines = (result.stderr.strip() or result.stdout.strip()).splitlines()
    return lines[-1] if lines else f"exit status {result.exit_code}"


def _skipped(name: str, first: str) -> Problem:
    return Problem(name=name, status="warn", message="not checked", fix=f"fix {first} first")


class DoctorService:
    def __init__(self, host: HostProbe, setup: DoctorSetup) -> None:
        self._host = host
        self._setup = setup

    def report(self, stored: tuple[Check, ...]) -> Report:
        git = self._git()
        podman = self._podman()
        verified, image = self._image(podman)
        return Report(
            checks=(
                git,
                podman,
                self._memory(podman),
                self._container_disk(podman),
                image,
                *stored,
                *self._sign_ins(verified),
                self._port("backend port", self._setup.backend_port),
                self._port("frontend port", self._setup.frontend_port),
            )
        )

    def _git(self) -> Check:
        result = self._host.run(("git", "--version"))
        if result.exit_code != 0:
            message = f"Git does not run: {_last_line(result)}"
            fix = "install it from https://git-scm.com/"
            return Problem(name="git", status="fail", message=message, fix=fix)
        return Passed(name="git", message="installed")

    def _podman(self) -> Check:
        result = self._host.run(("podman", "info", "--format", "{{.Host.Security.Rootless}}"))
        answer = result.stdout.strip()
        if result.exit_code == 0 and answer == "true":
            return Passed(name="podman", message="installed and rootless")
        if result.exit_code == 127:
            message, fix = "Podman is not installed", "install it from https://podman.io/"
        elif result.exit_code != 0:
            message = f"Podman does not answer: {_last_line(result)}"
            fix = "run `podman machine start` on macOS, else see `podman info`"
        elif answer == "false":
            message = "Podman is not rootless"
            fix = "use a rootless Podman connection or machine"
        else:
            message = f"unexpected answer from `podman info`: {_last_line(result)}"
            fix = "see `podman info`"
        return Problem(name="podman", status="fail", message=message, fix=fix)

    def _memory(self, podman: Check) -> Check:
        name = "session memory"
        if self._setup.platform == "linux":
            return Passed(name=name, message="skipped: on Linux, Podman has no machine")
        if podman.status != "ok":
            return _skipped(name, "Podman")
        result = self._host.run(("podman", "machine", "inspect"))
        try:
            if result.exit_code != 0:
                raise ValueError(_last_line(result))
            available = _MACHINES.validate_json(result.stdout)[0].Resources.Memory
        except ValueError:
            message = "the Podman machine's memory cannot be read"
            fix = "see `podman machine inspect`"
            return Problem(name=name, status="warn", message=message, fix=fix)
        limit = self._setup.session_memory_mb
        if limit <= available:
            return Passed(name=name, message=f"{limit} MB fits the machine's {available} MB")
        message = f"a session may use {limit} MB, the Podman machine has {available} MB"
        fix = (
            f"stop the machine and run `podman machine set --memory {limit}`, "
            "or lower NIGHTDOKK_SESSION_MEMORY_MB"
        )
        return Problem(name=name, status="warn", message=message, fix=fix)

    def _container_disk(self, podman: Check) -> Check:
        name = "container disk space"
        if podman.status != "ok":
            return _skipped(name, "Podman")
        result = self._host.run(("podman", "info", "--format", _STORE_FORMAT))
        try:
            if result.exit_code != 0:
                raise ValueError(_last_line(result))
            allocated, used = (int(value) for value in result.stdout.split())
        except ValueError:
            message = "the free space for containers cannot be read"
            return Problem(name=name, status="warn", message=message, fix="see `podman info`")
        free = allocated - used
        message = f"{free / 1_000_000_000:.1f} GB free where Podman keeps containers"
        if free >= _MIN_FREE_BYTES:
            return Passed(name=name, message=message)
        fix = "run `npm run image:build`, which removes old images, and see `podman system df`"
        if self._setup.platform == "darwin":
            resize = "stop the machine and run `podman machine set --disk-size <GiB>`"
            fix += f"; for a larger disk, {resize}"
        return Problem(name=name, status="warn", message=message, fix=fix)

    def _image(self, podman: Check) -> tuple[bool, Check]:
        name = "session image"
        if podman.status != "ok":
            return False, _skipped(name, "Podman")
        image = self._setup.image
        build = "run `npm run image:build`"
        result = self._host.run(
            ("podman", "image", "inspect", "--format", "{{json .Labels}}", image)
        )
        try:
            if result.exit_code != 0:
                raise ValueError(_last_line(result))
            labels = _LABELS.validate_json(result.stdout) or {}
        except ValidationError:
            message = f"unexpected labels for {image}"
            return False, Problem(name=name, status="fail", message=message, fix=build)
        except ValueError as error:
            message = f"{image} cannot be read: {error}"
            return False, Problem(name=name, status="fail", message=message, fix=build)
        if labels.get(IMAGE_LABEL) != image_source_hash(self._setup.repository / "containers"):
            message = f"{image} was not built from the current containers/"
            return False, Problem(name=name, status="fail", message=message, fix=build)
        return True, Passed(name=name, message=f"{image} matches containers/")

    def _sign_ins(self, image_verified: bool) -> list[Check]:
        if not image_verified:
            return [_skipped("sign-ins", "the session image")]
        script = self._setup.repository / "scripts" / "auth-status.mjs"
        result = self._host.run(("node", str(script), self._setup.image))
        try:
            if result.exit_code != 0:
                raise ValueError(_last_line(result))
            entries = _SIGN_INS.validate_json(result.stdout)
        except ValueError as error:
            reason = "unexpected output" if isinstance(error, ValidationError) else str(error)
            message = f"cannot be checked: {reason}"
            fix = "run `npm run auth:status`"
            return [Problem(name="sign-ins", status="fail", message=message, fix=fix)]
        usable = any(entry.signed_in for entry in entries)
        return [self._sign_in(entry, usable) for entry in entries]

    def _sign_in(self, entry: _SignIn, usable: bool) -> Check:
        name = f"{entry.provider} sign-in"
        if entry.signed_in:
            return Passed(name=name, message="signed in")
        status = "warn" if usable else "fail"
        fix = f"run `npm run auth:{entry.provider}`"
        return Problem(name=name, status=status, message="signed out", fix=fix)

    def _port(self, name: str, port: int) -> Check:
        if not self._host.is_listening(port):
            return Passed(name=name, message=f"{port} is free")
        result = self._host.run(("lsof", "-nP", f"-iTCP:{port}", "-sTCP:LISTEN", "-Fpc"))
        holders = dict(re.findall(r"^p(\d+)\nc(.*)$", result.stdout, re.MULTILINE))
        if not holders:
            message = f"{port} is taken by a process that cannot be named"
            fix = f"find it with `sudo lsof -iTCP:{port} -sTCP:LISTEN`; lsof must be installed"
            return Problem(name=name, status="warn", message=message, fix=fix)
        checkouts = {pid: self._checkout_of(name, pid) for pid in holders}
        others = [pid for pid, checkout in checkouts.items() if checkout is None]
        if others:
            listed = ", ".join(f"{holders[pid]} (pid {pid})" for pid in others)
            message = f"{port} is held by {listed}"
            fix = f"stop it with `kill {' '.join(others)}`, or Nightdokk starts on another port"
            return Problem(name=name, status="warn", message=message, fix=fix)
        own = self._setup.repository.resolve()
        foreign = {pid: path for pid, path in checkouts.items() if path is not None and path != own}
        if foreign:
            listed = ", ".join(f"{path} (pid {pid})" for pid, path in foreign.items())
            message = f"{port} is held by Nightdokk from another checkout: {listed}"
            fix = "stop that copy, or Nightdokk starts on another port if their databases differ"
            return Problem(name=name, status="warn", message=message, fix=fix)
        return Passed(name=name, message=f"{port} is held by Nightdokk")

    def _checkout_of(self, name: str, pid: str) -> Path | None:
        command = self._host.run(("ps", "-p", pid, "-o", "command=")).stdout.strip()
        listing = self._host.run(("lsof", "-a", "-p", pid, "-d", "cwd", "-Fn")).stdout
        found = re.search(r"^n(.*)$", listing, re.MULTILINE)
        if found is None:
            return None
        folder = Path(found.group(1))
        serves_site = name == "frontend port" and _SITE_COMMAND.search(command) is not None
        checkout = folder if serves_site else folder.parent
        pattern = _BACKEND_COMMAND if name == "backend port" else _FRONTEND_COMMAND
        known = serves_site or pattern.search(command) is not None
        if not known or not (checkout / "backend/src/nightdokk").is_dir():
            return None
        return checkout.resolve()


def render(report: Report) -> str:
    labels = {"ok": "OK  ", "warn": "WARN", "fail": "FAIL"}
    lines: list[str] = []
    for check in report.checks:
        fix = f" — fix: {check.fix}" if isinstance(check, Problem) else ""
        lines.append(f"{labels[check.status]}  {check.name}: {check.message}{fix}")
    return "\n".join(lines)
