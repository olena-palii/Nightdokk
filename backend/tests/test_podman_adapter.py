import inspect
import itertools
import json
import re
import shlex
import tracemalloc
from collections.abc import Callable, Generator, Iterator
from dataclasses import replace
from functools import partial
from pathlib import Path
from subprocess import STDOUT, CalledProcessError
from threading import Timer
from time import monotonic
from uuid import uuid4

import pytest

from nightdokk.adapters import egress_proxy
from nightdokk.adapters.agent_files import ReadOnlyFile
from nightdokk.adapters.agent_files.antigravity import AntigravityFiles
from nightdokk.adapters.env import load_podman_limits_from_env
from nightdokk.adapters.podman import (
    CONTAINER_ENVIRONMENT,
    LimitConversation,
    LocalPodmanNode,
    PodmanLimits,
    container_environment,
)
from nightdokk.adapters.podman_commands import (
    Errors,
    OnStop,
    PodmanCommands,
    answers_within,
    follow_within,
    image_exists,
    never_stopped,
    run_within,
)
from nightdokk.core.connection import StartRefusedError
from nightdokk.core.egress import EgressPolicy
from nightdokk.core.models import BlockedHost, NetworkBlockedPayload
from nightdokk.core.ports import (
    ContainerInfo,
    ContainerSpec,
    NodeTimeoutError,
)
from nightdokk.core.provider_limits import LimitQuestion, LimitReading, LimitRequest
from podman_program import INSTANCE, NO_DISK_GUARD, NODE, NodeOf

EGRESS = EgressPolicy(frozenset({"registry.npmjs.org", "api.openai.com"}))
READY = '{"listening": 3128}\n'
SECRET_NAME = re.compile(r"_(TOKEN|SECRET|KEY|PASSWORD|CREDENTIALS)$", re.IGNORECASE)
HOST_SECRETS = {
    "GH_TOKEN": "gh-secret",
    "ANTHROPIC_API_KEY": "anthropic-secret",
    "OPENAI_API_KEY": "openai-secret",
    "CLAUDE_CODE_OAUTH_TOKEN": "claude-secret",
    "AWS_SECRET_ACCESS_KEY": "aws-secret",
    "NIGHTDOKK_CLIENT_SECRET": "config-secret",
}
HOST_PROXIES = {
    name: f"http://user:{name}-proxy-secret@proxy.example:8080"
    for name in ("HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy")
}
CONTAINERFILE = Path(__file__).resolve().parents[2] / "containers" / "Containerfile"


class FakePodman:
    def __init__(self) -> None:
        self.calls: list[tuple[str, ...]] = []
        self.responses: dict[str, str] = {
            "network": "",
            "container": "10.89.0.2\n",
            "start": "",
        }
        self.proxy_output = READY
        self.answers: list[str] = []
        self.typed: list[tuple[str, ...]] = []

    def __call__(self, arguments: tuple[str, ...]) -> str:
        self.calls.append(arguments)
        return self.responses[arguments[1]]

    def follow(
        self, arguments: tuple[str, ...], seconds: float | None, _errors: Errors = STDOUT
    ) -> Iterator[str]:
        self.calls.append(arguments)
        yield from self.proxy_output.splitlines(keepends=True)

    def converse(
        self, arguments: tuple[str, ...], typed: tuple[str, ...], seconds: float, _on_stop: OnStop
    ) -> Generator[str]:
        self.calls.append(arguments)
        self.typed.append(typed)
        yield from self.answers

    def commands(self) -> PodmanCommands:
        return PodmanCommands(self, self.follow, converse=self.converse)


def _node(
    fake: FakePodman, limits: PodmanLimits = NO_DISK_GUARD, *, selinux: bool = False
) -> LocalPodmanNode:
    commands = replace(fake.commands(), selinux=selinux)
    return LocalPodmanNode(Path("/configured/podman"), INSTANCE, limits=limits, commands=commands)


def _spec(path: Path) -> ContainerSpec:
    return ContainerSpec(uuid4(), NODE, "image", path, path, ("codex", "exec"), "codex", EGRESS)


def _removal(network: str) -> list[tuple[str, ...]]:
    remove = ("/configured/podman", "rm", "--force", "--time", "0")
    label = f"label=nightdokk.egress={network}"
    return [(*remove, "--ignore", "--", network), (*remove, "--filter", label)]


def _limit_request(*typed: str) -> LimitRequest:
    def read(line: str) -> tuple[LimitReading, ...] | None:
        return (LimitReading("5h", float(line), None),) if line.strip().isdigit() else None

    question = LimitQuestion(("claude", "--ask"), typed, read)
    return LimitRequest("claude", "image", frozenset({"api.anthropic.com"}), question)


def test_limits_are_asked_behind_a_proxy_with_only_the_sign_in(node_of: NodeOf) -> None:
    fake = FakePodman()
    fake.responses |= {"create": "proxy\n", "rm": ""}
    fake.answers = ["hello\n", "42\n", "7\n"]

    assert node_of(fake.commands()).ask_limits(_limit_request("limits?")) == (
        LimitReading("5h", 42, None),
    )

    network = fake.calls[0][-1]
    (proxy,) = [call for call in fake.calls if call[1] == "create"]
    assert proxy[-1] == "api.anthropic.com"
    (asked,) = [call for call in fake.calls if call[1] == "run"]
    assert asked[-4:] == ("--", "image", "claude", "--ask")
    assert fake.typed == [("limits?",)]
    options = {name: value for name, value in itertools.pairwise(asked) if name.startswith("--")}
    assert options["--network"] == network
    assert options["--log-driver"] == "k8s-file"
    assert {"--interactive", "--rm", "--cap-drop=ALL", "--read-only", "no-new-privileges"} <= set(
        asked
    )
    mounts = [part for part in asked if part.startswith("type=")]
    assert [mount for mount in mounts if not mount.startswith("type=tmpfs")] == [
        "type=volume,src=nightdokk-claude-state,dst=/home/agent/.claude"
    ]
    assert "--volume" not in asked
    labels = [value for name, value in itertools.pairwise(asked) if name == "--label"]
    assert labels == [f"nightdokk.instance_id={INSTANCE}", f"nightdokk.egress={network}"]
    assert fake.calls[-3:-1] == _removal(network)


@pytest.mark.parametrize("moment", ["network", "create", "start", "logs", "container"])
def test_a_question_that_is_stopped_goes_no_step_further_and_cleans_up(moment: str) -> None:
    fake = FakePodman()
    fake.responses |= {"create": "proxy\n", "rm": ""}
    stops: list[Callable[[], None]] = []

    def stop_at_its_moment(arguments: tuple[str, ...]) -> None:
        if arguments[1] == moment:
            for stop in stops:
                stop()

    def run(arguments: tuple[str, ...]) -> str:
        stop_at_its_moment(arguments)
        return fake(arguments)

    def follow(
        arguments: tuple[str, ...], seconds: float | None, _errors: Errors = STDOUT
    ) -> Iterator[str]:
        stop_at_its_moment(arguments)
        return fake.follow(arguments, seconds)

    node = LocalPodmanNode(
        Path("/configured/podman"),
        INSTANCE,
        limits=NO_DISK_GUARD,
        commands=PodmanCommands(run, follow, converse=fake.converse),
    )
    question = LimitConversation("claude", "image", frozenset(), ("claude",), ("limits?",))
    with pytest.raises(StartRefusedError), node.ask_about_limits(question, stops.append):
        pass

    steps = ["network", "create", "start", "logs", "container"]
    assert [call[1] for call in fake.calls[:-3]] == steps[: steps.index(moment) + 1]
    assert fake.calls[-3:-1] == _removal(fake.calls[0][-1])


def test_a_question_without_an_answer_leaves_no_network_behind(node_of: NodeOf) -> None:
    fake = FakePodman()
    fake.responses |= {"create": "proxy\n", "rm": ""}
    fake.answers = ["hello\n"]
    node = node_of(fake.commands())

    with pytest.raises(RuntimeError, match="claude ended without naming its usage limits"):
        node.ask_limits(_limit_request())

    assert fake.calls[-3:-1] == _removal(fake.calls[0][-1])


def test_a_question_without_input_leaves_the_input_of_nightdokk_alone(node_of: NodeOf) -> None:
    fake = FakePodman()
    fake.responses |= {"create": "proxy\n", "rm": ""}
    fake.answers = ["42\n"]
    node_of(fake.commands()).ask_limits(_limit_request())
    (asked,) = [call for call in fake.calls if call[1] == "run"]
    assert "--interactive" not in asked


def test_a_conversation_keeps_the_input_open_until_it_is_closed() -> None:
    script = 'read -r asked; echo "asked $asked"; read -r more || echo ended'
    lines = PodmanCommands().converse(("/bin/sh", "-c", script), ("limits?",), 20, never_stopped)
    started = monotonic()

    assert next(lines) == "asked limits?\n"
    lines.close()

    assert monotonic() - started < 10


def test_a_conversation_that_is_stopped_before_its_input_ends_without_an_error() -> None:
    def stop_at_once(stop: Callable[[], None]) -> None:
        stop()

    command = ("/bin/sh", "-c", "exec sleep 20")
    assert list(PodmanCommands().converse(command, ("limits?",), 15, stop_at_once)) == []


def test_a_conversation_that_is_stopped_while_it_types_ends_without_an_error() -> None:
    def stop_soon(stop: Callable[[], None]) -> None:
        Timer(0.3, stop).start()

    command = ("/bin/sh", "-c", "exec sleep 20")
    typed = ("limits?" * 100_000,)
    assert list(PodmanCommands().converse(command, typed, 15, stop_soon)) == []


def test_a_conversation_ends_at_its_time_limit() -> None:
    lines = PodmanCommands().converse(
        ("/bin/sh", "-c", "exec sleep 20"), ("limits?",), 0.2, never_stopped
    )
    with pytest.raises(NodeTimeoutError):
        next(lines)


def test_start_mounts_only_session_directories(node_of: NodeOf, tmp_path: Path) -> None:
    fake = FakePodman()
    fake.responses["create"] = "container\n"
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    artifacts = tmp_path / "artifacts"
    artifacts.mkdir()
    spec = ContainerSpec(
        uuid4(), NODE, "image", workspace, artifacts, ("codex", "exec"), "codex", EGRESS, True
    )
    assert node_of(fake.commands()).start_container(spec) == "container"
    network = fake.calls[0][-1]
    assert network.startswith("nightdokk-egress-")
    labels = (
        "--label",
        f"nightdokk.instance_id={INSTANCE}",
        "--label",
        f"nightdokk.egress={network}",
    )
    proxy = "http://10.89.0.2:3128"
    assert fake.calls == [
        (
            "/configured/podman",
            "network",
            "create",
            "--internal",
            "--disable-dns",
            *labels,
            "--",
            network,
        ),
        (
            "/configured/podman",
            "create",
            "--name",
            network,
            *labels,
            "--network",
            "podman",
            "--network",
            network,
            "--cap-drop=ALL",
            "--security-opt",
            "no-new-privileges",
            "--read-only",
            "--read-only-tmpfs=false",
            "--http-proxy=false",
            "--log-driver",
            "k8s-file",
            "--pids-limit",
            "64",
            "--cpus",
            "1",
            "--memory",
            "128m",
            "--memory-swap",
            "128m",
            "--",
            "image",
            "python3",
            "-I",
            "-c",
            inspect.getsource(egress_proxy),
            "3128",
            "api.openai.com",
            "registry.npmjs.org",
        ),
        ("/configured/podman", "start", "--", "container"),
        ("/configured/podman", "logs", "--follow", "--", network),
        (
            "/configured/podman",
            "container",
            "inspect",
            "--format",
            f'{{{{(index .NetworkSettings.Networks "{network}").IPAddress}}}}',
            "--",
            network,
        ),
        (
            "/configured/podman",
            "create",
            "--userns=keep-id:uid=1000,gid=1000",
            "--cap-drop=ALL",
            "--security-opt",
            "no-new-privileges",
            "--read-only",
            "--read-only-tmpfs=false",
            "--http-proxy=false",
            "--log-driver",
            "k8s-file",
            "--mount",
            "type=tmpfs,dst=/home/agent,tmpfs-size=2048m,U=true,nosuid,nodev",
            "--mount",
            "type=tmpfs,dst=/tmp,tmpfs-size=1024m,tmpfs-mode=1777,nosuid,nodev",
            "--mount",
            "type=tmpfs,dst=/dev/shm,tmpfs-size=256m,tmpfs-mode=1777,noexec,nosuid,nodev",
            "--mount",
            "type=tmpfs,dst=/var/tmp,tmpfs-size=64m,tmpfs-mode=1777,noexec,nosuid,nodev",
            "--pids-limit",
            "4096",
            "--cpus",
            "2",
            "--memory",
            "4096m",
            "--memory-swap",
            "4096m",
            "--network",
            network,
            "--env",
            f"HTTPS_PROXY={proxy}",
            "--env",
            f"HTTP_PROXY={proxy}",
            "--env",
            "NO_PROXY=localhost,127.0.0.1,::1",
            "--env",
            f"https_proxy={proxy}",
            "--env",
            f"http_proxy={proxy}",
            "--env",
            "no_proxy=localhost,127.0.0.1,::1",
            "--env",
            "DISPLAY=:99",
            "--workdir",
            "/workspace",
            "--label",
            f"nightdokk.session_id={spec.session_id}",
            "--label",
            f"nightdokk.node_id={spec.node_id}",
            "--label",
            f"nightdokk.instance_id={INSTANCE}",
            "--label",
            f"nightdokk.egress={network}",
            "--label",
            "nightdokk.outputs=apart",
            "--volume",
            f"{workspace.resolve()}:/workspace",
            "--volume",
            f"{artifacts.resolve()}:/artifacts",
            "--mount",
            "type=volume,src=nightdokk-codex-state,dst=/home/agent/.codex",
            "--",
            "image",
            "/bin/sh",
            "-ec",
            "Xvfb :99 -screen 0 1280x720x24 & i=0; "
            "while [ ! -S /tmp/.X11-unix/X99 ]; do i=$((i + 1)); "
            'if [ "$i" -gt 100 ]; then '
            'echo "Xvfb did not start within 10 seconds" >&2; exit 1; fi; '
            'sleep 0.1; done; exec "$@"',
            "--",
            "codex",
            "exec",
        ),
        ("/configured/podman", "start", "--", "container"),
    ]


@pytest.mark.parametrize(
    ("script", "available"), [("exit 0", True), ("exit 125", False), ("exec sleep 60", False)]
)
def test_podman_is_available_only_while_it_answers_in_time(
    tmp_path: Path, script: str, available: bool
) -> None:
    podman = tmp_path / "podman"
    podman.write_text(f"#!/bin/sh\n{script}\n")
    podman.chmod(0o755)
    seconds = 10 if script.startswith("exit") else 0.2
    commands = PodmanCommands(answers=partial(answers_within, seconds))
    node = LocalPodmanNode(podman, INSTANCE, limits=NO_DISK_GUARD, commands=commands)
    assert node.is_available() is available


@pytest.mark.parametrize(
    ("image", "found"),
    [
        ("localhost/built:dev", True),
        ("localhost/gone:dev", False),
        ("localhost/unreadable:dev", None),
    ],
)
def test_an_image_is_missing_only_when_podman_says_so_and_cannot_download_it(
    tmp_path: Path, image: str, found: bool | None
) -> None:
    podman = tmp_path / "podman"
    podman.write_text(
        '#!/bin/sh\n[ "$1 $2" = "image exists" ] || exit 125\n'
        "case $3 in */built:dev) exit 0;; */gone:dev) exit 1;; *) exit 125;; esac\n"
    )
    podman.chmod(0o755)
    node = LocalPodmanNode(podman, INSTANCE, limits=NO_DISK_GUARD)
    assert node.has_image(image) is found
    assert node.has_image("quay.io/not/here:yet")


def test_an_image_check_that_hangs_says_nothing_about_the_image(tmp_path: Path) -> None:
    podman = tmp_path / "podman"
    podman.write_text("#!/bin/sh\nexec sleep 60\n")
    podman.chmod(0o755)
    assert image_exists(str(podman), "localhost/built:dev", 0.2) is None


def test_a_stop_that_hangs_times_out(tmp_path: Path) -> None:
    podman = tmp_path / "podman"
    podman.write_text("#!/bin/sh\nexec sleep 60\n")
    podman.chmod(0o755)
    commands = PodmanCommands(partial(run_within, 0.2))
    node = LocalPodmanNode(podman, INSTANCE, limits=NO_DISK_GUARD, commands=commands)
    with pytest.raises(NodeTimeoutError):
        node.stop_container("container")


@pytest.mark.parametrize(
    ("script", "limit", "error"),
    [
        ("echo id; echo 'Cannot connect to Podman' >&2; exit 125", 60, CalledProcessError),
        ("echo id; exec sleep 40", 0.2, NodeTimeoutError),
    ],
    ids=["refuses", "hangs"],
)
def test_the_log_of_an_ended_container_is_read_whole_or_not_at_all(
    tmp_path: Path, script: str, limit: float, error: type[Exception]
) -> None:
    podman = tmp_path / "podman"
    podman.write_text(f"#!/bin/sh\n{script}\n")
    podman.chmod(0o755)
    limits: list[float | None] = []

    def follow(
        arguments: tuple[str, ...], seconds: float | None, errors: Errors = STDOUT
    ) -> Iterator[str]:
        limits.append(seconds)
        return follow_within(arguments, limit, errors)

    commands = PodmanCommands(read=follow)
    node = LocalPodmanNode(podman, INSTANCE, limits=NO_DISK_GUARD, commands=commands)
    with pytest.raises(error):
        next(iter(node.read_ended_log("one", 1000)))

    limit = 60
    podman.write_text('#!/bin/sh\necho "$@"; echo warning >&2\n')
    assert list(node.read_ended_log("one", 1000)) == ["logs -- one\n", "warning\n"]
    assert limits == [30, 30, 30]


def test_a_long_log_of_an_ended_container_is_not_kept_in_memory() -> None:
    def follow(arguments: tuple[str, ...], _: float | None, __: Errors = STDOUT) -> Iterator[str]:
        if arguments[1] == "container":
            return iter(())
        return (f"{number:0>999}\n" for number in range(20_000))

    commands = PodmanCommands(read=follow)
    node = LocalPodmanNode(Path("/podman"), INSTANCE, limits=NO_DISK_GUARD, commands=commands)
    tracemalloc.start()
    try:
        read = sum(len(line) for line in node.read_ended_log("one", 50_000_000))
        _, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()

    assert read == 20_000_000
    assert peak < 2_000_000


@pytest.mark.parametrize(
    ("long_line", "kept"),
    [("over the limit" * 1000, "o"), ("\N{OWL}" * 1000, "\N{REPLACEMENT CHARACTER}")],
    ids=["one byte", "four bytes"],
)
def test_the_copy_of_a_log_ends_one_byte_past_the_limit(long_line: str, kept: str) -> None:
    given: list[str] = []

    def follow(arguments: tuple[str, ...], _: float | None, __: Errors = STDOUT) -> Iterator[str]:
        if arguments[1] == "container":
            return
        for line in ("four\n", "éé\n", long_line, "more\n"):
            given.append(line)
            yield line

    commands = PodmanCommands(read=follow)
    node = LocalPodmanNode(Path("/podman"), INSTANCE, limits=NO_DISK_GUARD, commands=commands)

    assert list(node.read_ended_log("one", 10)) == ["four\n", "éé\n", kept]
    assert len(given) == 4


def test_an_endless_line_of_an_ended_container_is_not_kept_in_memory(tmp_path: Path) -> None:
    podman = tmp_path / "podman"
    podman.write_text(
        "#!/bin/sh\n[ $1 = logs ] || exit 0\necho id\nhead -c 30000000 /dev/zero | tr '\\0' x\n"
    )
    podman.chmod(0o755)
    node = LocalPodmanNode(podman, INSTANCE, limits=NO_DISK_GUARD)
    tracemalloc.start()
    try:
        lines = list(node.read_ended_log("one", 1000))
        _, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()

    assert lines == ["id\n", "x" * 998]
    assert peak < 2_000_000


def test_a_proxy_whose_log_hangs_is_given_up(tmp_path: Path) -> None:
    podman = tmp_path / "podman"
    podman.write_text("#!/bin/sh\nexec sleep 40\n")
    podman.chmod(0o755)
    begun = monotonic()
    with pytest.raises(NodeTimeoutError):
        list(follow_within((str(podman), "logs"), 0.2))
    assert monotonic() - begun < 30


def test_a_long_log_is_read_as_long_as_it_goes_on(tmp_path: Path) -> None:
    podman = tmp_path / "podman"
    podman.write_text("#!/bin/sh\nfor i in 1 2 3 4 5 6; do echo $i; sleep 0.5; done\n")
    podman.chmod(0o755)
    lines = list(follow_within((str(podman), "logs"), 2))
    assert lines == [f"{number}\n" for number in range(1, 7)]


def test_a_program_that_answers_a_question_has_a_limit_for_all_its_lines(tmp_path: Path) -> None:
    podman = tmp_path / "podman"
    podman.write_text("#!/bin/sh\nwhile echo more; do sleep 0.1; done\n")
    podman.chmod(0o755)
    with pytest.raises(NodeTimeoutError):
        list(PodmanCommands().converse((str(podman), "run"), ("?",), 1, never_stopped))


def test_a_log_program_ends_when_its_time_limit_cannot_start(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse(_: Timer) -> None:
        raise RuntimeError("can't start new thread")

    monkeypatch.setattr(Timer, "start", refuse)
    podman = tmp_path / "podman"
    podman.write_text("#!/bin/sh\nexec sleep 40\n")
    podman.chmod(0o755)
    begun = monotonic()
    with pytest.raises(RuntimeError, match="can't start new thread"):
        list(follow_within((str(podman), "logs"), 60))
    assert monotonic() - begun < 30


@pytest.mark.filterwarnings("ignore::pytest.PytestUnhandledThreadExceptionWarning")
def test_a_log_program_ends_when_its_time_limit_cannot_start_again(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    start, starts = Timer.start, iter((True,))

    def start_once(timer: Timer) -> None:
        if not next(starts, False):
            raise RuntimeError("can't start new thread")
        start(timer)

    monkeypatch.setattr(Timer, "start", start_once)
    begun = monotonic()
    with pytest.raises(NodeTimeoutError):
        list(follow_within(("/bin/sh", "-c", "sleep 0.1; echo one; exec sleep 20"), 0.5))
    assert monotonic() - begun < 10


def test_a_log_program_that_ignores_the_request_to_end_is_killed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("nightdokk.adapters.podman_commands.TERMINATE_SECONDS", 0.2)
    podman = tmp_path / "podman"
    wait = "i=0; while [ $i -lt 40 ]; do sleep 1; i=$((i + 1)); done"
    podman.write_text(f"#!/bin/sh\ntrap '' TERM\necho ready\n{wait}\n")
    podman.chmod(0o755)
    begun = monotonic()
    lines = follow_within((str(podman), "logs"), 60)
    assert next(lines) == "ready\n"
    assert isinstance(lines, Generator)
    lines.close()
    assert monotonic() - begun < 30


@pytest.mark.parametrize("hangs", ["create", "start"])
def test_a_launch_that_hangs_is_given_up_and_removed(tmp_path: Path, hangs: str) -> None:
    calls: list[tuple[str, ...]] = []

    def podman(arguments: tuple[str, ...]) -> str:
        calls.append(arguments)
        if arguments[1] == hangs:
            raise NodeTimeoutError
        return ""

    node = LocalPodmanNode(
        Path("/configured/podman"), INSTANCE, limits=NO_DISK_GUARD, commands=PodmanCommands(podman)
    )
    with pytest.raises(NodeTimeoutError):
        node.start_container(_spec(tmp_path))
    network = calls[0][-1]
    assert calls[-3:-1] == _removal(network)
    assert "info" not in [call[1] for call in calls]


def test_every_podman_command_has_a_time_limit(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    limits: dict[str, float] = {}

    def note(seconds: float, arguments: tuple[str, ...]) -> str:
        limits[arguments[1]] = seconds
        return "[]" if arguments[1] == "ps" else "answer"

    def ready(_: tuple[str, ...], seconds: float | None, _errors: Errors = STDOUT) -> Iterator[str]:
        limits["follow"] = seconds or 0
        yield READY

    monkeypatch.setattr("nightdokk.adapters.podman_commands.run_within", note)
    node = LocalPodmanNode(
        Path("/configured/podman"),
        INSTANCE,
        limits=NO_DISK_GUARD,
        commands=PodmanCommands(follow=ready),
    )
    node.start_container(_spec(tmp_path))
    node.stop_container("container")
    node.remove_container("container")
    assert limits == {
        "network": 30,
        "create": 300,
        "start": 60,
        "follow": 30,
        "container": 30,
        "stop": 30,
        "ps": 30,
        "rm": 30,
    }


@pytest.mark.parametrize(
    ("status", "started"), [("created", False), ("initialized", False), ("exited", True)]
)
def test_a_container_that_never_started_is_recognised(
    node_of: NodeOf, status: str, started: bool
) -> None:
    fake = FakePodman()
    labels = {"nightdokk.session_id": str(uuid4()), "nightdokk.node_id": str(NODE)}
    fake.responses["ps"] = json.dumps(
        [{"Id": "one", "State": status, "ExitCode": 0, "Labels": labels}]
    )
    state = {"Status": status, "Running": False, "ExitCode": 0}
    fake.responses["container"] = json.dumps(
        {"Id": "one", "State": state, "Config": {"Labels": labels}}
    )
    node = node_of(fake.commands())
    found = [*node.list_managed_containers(), node.inspect_container("one")]
    assert [(one.started, one.running) for one in found] == [(started, False)] * 2


def test_list_parses_labels_and_exit_code(node_of: NodeOf) -> None:
    fake = FakePodman()
    session_id, node_id = uuid4(), NODE
    owner = {"nightdokk.session_id": str(session_id), "nightdokk.node_id": str(node_id)}

    def listed(name: str, state: str, code: int, labels: dict[str, str]) -> dict[str, object]:
        return {"Id": name, "State": state, "ExitCode": code, "Labels": labels}

    fake.responses["ps"] = json.dumps(
        [
            listed("exited", "exited", 1, {**owner, "nightdokk.egress": "open"}),
            listed("proxy", "running", 0, {"nightdokk.egress": "open"}),
            listed("working", "running", 0, {**owner, "nightdokk.egress": "closed"}),
            listed("old-proxy", "exited", 0, {"nightdokk.egress": "closed"}),
            listed("ending", "stopping", 0, owner),
        ]
    )
    assert node_of(fake.commands()).list_managed_containers() == [
        ContainerInfo("exited", session_id, node_id, False, 1, network_open=True),
        ContainerInfo("working", session_id, node_id, True, None),
        ContainerInfo("ending", session_id, node_id, True, None),
    ]
    label = f"label=nightdokk.instance_id={INSTANCE}"
    assert fake.calls == [
        ("/configured/podman", "ps", "--all", "--filter", label, "--format", "json")
    ]


def test_disk_guard_rejects_before_launch(node_of: NodeOf, tmp_path: Path) -> None:
    fake = FakePodman()
    node = node_of(fake.commands(), PodmanLimits(min_free_bytes=10**30))
    with pytest.raises(OSError, match="Insufficient disk space"):
        node.start_container(_spec(tmp_path))
    assert fake.calls == []


def test_session_limits_come_from_the_environment() -> None:
    environment = {"NIGHTDOKK_SESSION_CPUS": "4", "NIGHTDOKK_SESSION_MEMORY_MB": "8192"}
    assert load_podman_limits_from_env(environment) == PodmanLimits(cpus=4, memory_mb=8192)
    assert load_podman_limits_from_env({}) == PodmanLimits()


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("NIGHTDOKK_SESSION_CPUS", "0"),
        ("NIGHTDOKK_SESSION_CPUS", "1.5"),
        ("NIGHTDOKK_SESSION_CPUS", ""),
        ("NIGHTDOKK_SESSION_MEMORY_MB", "511"),
        ("NIGHTDOKK_SESSION_MEMORY_MB", "4g"),
        ("NIGHTDOKK_SESSION_MEMORY_MB", "-1"),
    ],
)
def test_unusable_session_limit_is_rejected(name: str, value: str) -> None:
    with pytest.raises(ValueError):
        load_podman_limits_from_env({name: value})


def test_custom_limits_reach_podman_and_shrink_the_memory_mounts(
    node_of: NodeOf, tmp_path: Path
) -> None:
    fake = FakePodman()
    fake.responses["create"] = "container\n"
    node = node_of(fake.commands(), PodmanLimits(min_free_bytes=0, cpus=6, memory_mb=512))
    node.start_container(_spec(tmp_path))
    arguments = fake.calls[-2]
    for option, value in (("--cpus", "6"), ("--memory", "512m"), ("--memory-swap", "512m")):
        assert arguments[arguments.index(option) + 1] == value
    sizes = [part for part in arguments if part.startswith("type=tmpfs")]
    assert [size.split("tmpfs-size=")[1].split(",")[0] for size in sizes] == [
        "256m",
        "128m",
        "32m",
        "32m",
    ]


@pytest.mark.parametrize(
    ("controllers", "message"),
    [
        ('["memory","pids"]', "cpu are not delegated.*Delegate="),
        ('["cpu","memory","pids"]', "boom"),
    ],
)
def test_failed_start_names_an_undelegated_cgroup_controller(
    node_of: NodeOf, tmp_path: Path, controllers: str, message: str
) -> None:
    calls: list[tuple[str, ...]] = []

    def podman(arguments: tuple[str, ...]) -> str:
        calls.append(arguments)
        if arguments[1] == "create":
            raise RuntimeError("boom")
        return controllers if arguments[1] == "info" else ""

    node = node_of(PodmanCommands(podman))
    with pytest.raises(RuntimeError, match=message):
        node.start_container(_spec(tmp_path))
    network = calls[0][-1]
    assert calls[-3:] == [
        *_removal(network),
        ("/configured/podman", "network", "ls", "--quiet", "--filter", f"name=^{network}$"),
    ]


def test_released_network_reports_the_proxy_summary(node_of: NodeOf) -> None:
    fake = FakePodman()
    fake.responses["ps"] = json.dumps([{"Labels": {"nightdokk.egress": "nightdokk-egress-1"}}])
    fake.responses["stop"] = ""
    fake.responses["logs"] = (
        '{"refused": [{"host": "evil.example", "count": 2}, {"host": "pypi.org", "count": 1}], '
        '"more_hosts": 3}\n'
    )
    assert node_of(fake.commands()).release_network("session-container") == NetworkBlockedPayload(
        hosts=(BlockedHost(host="evil.example", count=2), BlockedHost(host="pypi.org", count=1)),
        more_hosts=3,
    )
    assert fake.calls[1:] == [
        ("/configured/podman", "stop", "--ignore", "--time", "5", "--", "nightdokk-egress-1"),
        ("/configured/podman", "logs", "--tail", "1", "--", "nightdokk-egress-1"),
    ]


@pytest.mark.parametrize(
    ("last_line", "outcome"),
    [('{"refused": [], "more_hosts": 0}', None), ('{"listening": 3128}', "left no summary")],
)
def test_a_proxy_that_refused_nothing_or_left_no_summary(
    node_of: NodeOf, last_line: str, outcome: str | None
) -> None:
    fake = FakePodman()
    fake.responses["ps"] = json.dumps([{"Labels": {"nightdokk.egress": "nightdokk-egress-1"}}])
    fake.responses["stop"] = ""
    fake.responses["logs"] = last_line
    node = node_of(fake.commands())
    if outcome is None:
        assert node.release_network("session-container") is None
    else:
        with pytest.raises(RuntimeError, match=outcome):
            node.release_network("session-container")


def test_container_without_a_proxy_has_nothing_to_release(node_of: NodeOf) -> None:
    fake = FakePodman()
    fake.responses["ps"] = "[]"
    assert node_of(fake.commands()).release_network("gone") is None


def test_removing_a_session_container_removes_its_proxy_and_network(node_of: NodeOf) -> None:
    fake = FakePodman()
    fake.responses["ps"] = json.dumps([{"Labels": {"nightdokk.egress": "nightdokk-egress-1"}}])
    fake.responses["rm"] = ""
    fake.responses["network"] = "abc\n"
    node_of(fake.commands()).remove_container("session-container")
    assert fake.calls[1:] == [
        ("/configured/podman", "rm", "--ignore", "--", "session-container"),
        *_removal("nightdokk-egress-1"),
        ("/configured/podman", "network", "ls", "--quiet", "--filter", "name=^nightdokk-egress-1$"),
        ("/configured/podman", "network", "rm", "--", "nightdokk-egress-1"),
    ]


def test_discarding_a_container_removes_it_even_if_it_has_just_started(node_of: NodeOf) -> None:
    fake = FakePodman()
    fake.responses["ps"] = "[]"
    fake.responses["rm"] = ""
    node_of(fake.commands()).discard_container("one")
    assert fake.calls[1:] == [
        ("/configured/podman", "rm", "--force", "--time", "0", "--ignore", "--", "one")
    ]


@pytest.mark.parametrize("failing", [1, 2])
def test_a_discard_that_failed_halfway_can_be_repeated_until_the_proxy_is_gone(
    node_of: NodeOf, failing: int
) -> None:
    network = "nightdokk-egress-1"
    left = ["one", network]
    removals = 0

    def podman(arguments: tuple[str, ...]) -> str:
        nonlocal removals
        if arguments[1] == "ps":
            return json.dumps([{"Labels": {"nightdokk.egress": network}}] if "one" in left else [])
        if arguments[1] == "rm":
            removals += 1
            if removals == failing:
                raise NodeTimeoutError
            gone = {network, "one"} if "--filter" in arguments else {arguments[-1]}
            left[:] = [name for name in left if name not in gone]
        return ""

    node = node_of(PodmanCommands(podman))
    with pytest.raises(NodeTimeoutError):
        node.discard_container("one")
    assert "one" in left
    node.discard_container("one")
    assert left == []


def test_a_container_that_may_not_start_is_removed_without_a_start(tmp_path: Path) -> None:
    fake = FakePodman()
    fake.responses |= {"create": "container\n", "rm": ""}
    asked_after: list[str] = []

    def refuse() -> bool:
        asked_after.extend(call[1] for call in fake.calls)
        return False

    with pytest.raises(StartRefusedError):
        _node(fake).start_container(replace(_spec(tmp_path), may_start=refuse))
    assert asked_after[-1] == "create"
    network = fake.calls[0][-1]
    assert fake.calls[len(asked_after) :][:2] == _removal(network)
    assert [call[1] for call in fake.calls].count("start") == 1


def test_a_proxy_that_does_not_start_fails_the_launch_and_is_removed(
    node_of: NodeOf, tmp_path: Path
) -> None:
    fake = FakePodman()
    fake.responses["create"] = "proxy\n"
    fake.responses["rm"] = ""
    fake.responses["network"] = "abc\n"
    fake.proxy_output = "Traceback (most recent call last):\n"
    with pytest.raises(RuntimeError, match="did not start: Traceback"):
        node_of(fake.commands()).start_container(_spec(tmp_path))
    assert [call[1] for call in fake.calls] == [
        "network",
        "create",
        "start",
        "logs",
        "rm",
        "rm",
        "network",
        "network",
    ]


@pytest.mark.parametrize(
    ("proxy_answers", "message"),
    [
        (("", "10.89.0.2\n"), "did not start: no answer within 30 seconds"),
        (('{"invalid_hosts": ["my_gitlab"]}\n', "10.89.0.2\n"), "did not start: .*my_gitlab"),
        ((READY, "\n"), "has no address on its network"),
    ],
)
def test_a_proxy_that_is_not_ready_fails_the_launch_and_is_removed(
    node_of: NodeOf, tmp_path: Path, proxy_answers: tuple[str, str], message: str
) -> None:
    proxy_output, address = proxy_answers
    fake = FakePodman()
    fake.responses |= {"create": "proxy\n", "rm": "", "network": "abc\n", "container": address}
    fake.proxy_output = proxy_output
    with pytest.raises(RuntimeError, match=message):
        node_of(fake.commands()).start_container(_spec(tmp_path))
    assert [call[1] for call in fake.calls][-3:] == ["rm", "network", "network"]


class RefusingRemoval(FakePodman):
    def __call__(self, arguments: tuple[str, ...]) -> str:
        if arguments[1] == "rm":
            raise RuntimeError("podman rm failed")
        return super().__call__(arguments)


def test_a_failed_cleanup_is_noted_on_the_original_error(tmp_path: Path) -> None:
    fake = RefusingRemoval()
    fake.responses["create"] = "proxy\n"
    fake.proxy_output = "Traceback\n"
    with pytest.raises(RuntimeError, match="did not start: Traceback") as failure:
        _node(fake).start_container(_spec(tmp_path))
    assert [note.split(" failed too: ")[1] for note in failure.value.__notes__] == [
        "podman rm failed"
    ]


def test_locked_paths_are_written_beside_the_workspace_and_mounted_read_only(
    node_of: NodeOf, tmp_path: Path
) -> None:
    fake = FakePodman()
    fake.responses["create"] = "container\n"
    workspace = tmp_path / "session" / "workspace"
    workspace.mkdir(parents=True)

    node_of(fake.commands()).start_container(replace(_spec(workspace), provider="antigravity"))

    mounts = [part for part in fake.calls[-2] if part.startswith("type=bind,")]
    sources = [Path(mount.split("src=")[1].split(",")[0]) for mount in mounts]
    locked = AntigravityFiles().locked_paths()
    assert mounts == [
        f"type=bind,src={source},dst={place.path},ro"
        for source, place in zip(sources, locked, strict=True)
    ]
    assert all(
        source.parent.parent == workspace.resolve().parent / "launch-files" for source in sources
    )
    for source, place in zip(sources, locked, strict=True):
        if isinstance(place, ReadOnlyFile):
            assert source.read_text(encoding="utf-8") == place.content
        else:
            assert source.is_dir() and not any(source.iterdir())


def test_on_a_computer_with_selinux_each_folder_is_relabeled_for_its_container(
    tmp_path: Path,
) -> None:
    fake = FakePodman()
    fake.responses["create"] = "container\n"
    workspace, artifacts = tmp_path / "run" / "workspace", tmp_path / "artifacts"
    workspace.mkdir(parents=True)
    artifacts.mkdir()
    spec = replace(_spec(workspace), artifacts=artifacts, provider="antigravity")

    _node(fake, selinux=True).start_container(spec)

    create = fake.calls[-2]
    volumes = [create[index + 1] for index, part in enumerate(create) if part == "--volume"]
    assert volumes == [
        f"{workspace.resolve()}:/workspace:Z",
        f"{artifacts.resolve()}:/artifacts:Z",
    ]
    locked = [part for part in create if part.startswith("type=bind,")]
    assert locked and all(mount.endswith(",ro,relabel=private") for mount in locked)


@pytest.mark.parametrize(
    ("provider", "login"),
    [
        ("claude", ("nightdokk-claude-state", "/home/agent/.claude")),
        ("codex", ("nightdokk-codex-state", "/home/agent/.codex")),
        ("antigravity", ("nightdokk-antigravity-state", "/home/agent/.gemini")),
    ],
)
def test_a_container_gets_only_the_login_of_its_provider(
    node_of: NodeOf, tmp_path: Path, provider: str, login: tuple[str, str]
) -> None:
    volume, folder = login
    fake = FakePodman()
    fake.responses["create"] = "container\n"

    node_of(fake.commands()).start_container(replace(_spec(tmp_path), provider=provider))

    logins = [part for part in fake.calls[-2] if part.startswith("type=volume,")]
    assert logins == [f"type=volume,src={volume},dst={folder}"]


def test_the_node_asks_the_files_of_the_provider_whether_a_workspace_is_safe(
    node_of: NodeOf, tmp_path: Path
) -> None:
    (tmp_path / ".agents").mkdir()
    (tmp_path / ".agents" / "hooks.json").touch()
    node = node_of(FakePodman().commands())

    problem = node.workspace_problem("antigravity", tmp_path)

    assert problem is not None and ".agents/hooks.json" in problem
    assert node.workspace_problem("codex", tmp_path) is None


def test_a_container_without_a_provider_gets_no_provider_login(
    node_of: NodeOf, tmp_path: Path
) -> None:
    fake = FakePodman()
    fake.responses["create"] = "container\n"
    spec = replace(_spec(tmp_path), command=("/bin/sh", "-c", "true"), provider=None)

    node_of(fake.commands()).start_container(spec)

    assert not any(part.startswith("type=volume,") for part in fake.calls[-2])


def _environment_options(run: tuple[str, ...]) -> tuple[list[str], list[str]]:
    options = run[: run.index("--")]
    values = [value for flag, value in itertools.pairwise(options) if flag == "--env"]
    others = [
        part for part in options if part != "--env" and part.startswith(("-e", "--env", "--secret"))
    ]
    return values, others


@pytest.mark.parametrize("provider", ["claude", "codex", "antigravity"])
def test_containers_get_only_allowlisted_env_arguments_and_no_host_proxy(
    node_of: NodeOf, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, provider: str
) -> None:
    for name, value in {**HOST_SECRETS, **HOST_PROXIES}.items():
        monkeypatch.setenv(name, value)
    fake = FakePodman()
    fake.responses["create"] = "container\n"
    spec = ContainerSpec(
        uuid4(), NODE, "image", tmp_path, tmp_path, ("cli",), provider, EGRESS, True
    )
    node_of(fake.commands()).start_container(spec)
    host_values = [*HOST_SECRETS.values(), *HOST_PROXIES.values()]
    assert not [part for call in fake.calls for part in call if any(v in part for v in host_values)]
    runs = [call for call in fake.calls if call[1] == "create"]
    assert len(runs) == 2
    for run in runs:
        assert "--http-proxy=false" in run
        values, others = _environment_options(run)
        assert others == []
        assert {value.partition("=")[0] for value in values} <= CONTAINER_ENVIRONMENT
        assert all("=" in value for value in values)
    session_values, _ = _environment_options(runs[-1])
    assert {f"{name}=http://10.89.0.2:3128" for name in HOST_PROXIES} <= set(session_values)


@pytest.mark.parametrize("name", ["GH_TOKEN", "OPENAI_API_KEY", "CLIENT_SECRET", "HOME"])
def test_a_variable_outside_the_allowlist_is_refused(name: str) -> None:
    with pytest.raises(ValueError, match=name):
        container_environment({"DISPLAY": ":99", name: "value"})


def _image_environment() -> dict[str, str]:
    text = CONTAINERFILE.read_text(encoding="utf-8").replace("\\\n", " ")
    lines = re.findall(r"^ENV\s+(.*)$", text, re.MULTILINE)
    return dict(word.split("=", 1) for line in lines for word in shlex.split(line))


def test_neither_the_allowlist_nor_the_image_names_a_secret() -> None:
    image_names = _image_environment().keys()
    assert {"CLAUDE_CONFIG_DIR", "DISABLE_AUTOUPDATER"} <= image_names
    assert not [n for n in CONTAINER_ENVIRONMENT | image_names if SECRET_NAME.search(n)]


def test_the_image_makes_claude_say_why_it_could_not_start() -> None:
    assert _image_environment()["CLAUDE_CODE_STARTUP_FAILURE_RESULTS"] == "1"


def test_the_image_locks_claude_settings_where_claude_reads_them_first() -> None:
    text = CONTAINERFILE.read_text(encoding="utf-8")
    target = "/etc/claude-code/managed-settings.json"
    copies = [line.split() for line in text.splitlines() if line.endswith(f" {target}")]
    assert [copy[:-2] for copy in copies] == [["COPY", "--chmod=0644"]]
    settings = json.loads((CONTAINERFILE.parent / copies[0][-2]).read_text(encoding="utf-8"))
    assert settings == {
        "cleanupPeriodDays": 36500,
        "env": {
            "CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1",
            "CLAUDE_CODE_DISABLE_BACKGROUND_TASKS": "1",
        },
    }
