import json
import re
import subprocess
from datetime import UTC, datetime
from pathlib import Path, PurePosixPath

import pytest

from nightdokk.adapters.providers.antigravity import AntigravityProvider
from nightdokk.adapters.providers.claude import ClaudeProvider
from nightdokk.adapters.providers.codex import CodexProvider
from nightdokk.core.connection import ConnectionLostEvent, ReconnectingEvent
from nightdokk.core.models import LimitWindowKind, StopKind
from nightdokk.core.ports import (
    CompletedEvent,
    ConversationLostEvent,
    EmptyFolder,
    ErrorEvent,
    ProviderEvent,
    RateLimitEvent,
    ReadOnlyFile,
    RetryEvent,
    SessionIdEvent,
    StopEvent,
    TokenCounts,
    TokenUsageEvent,
    ToolCallEvent,
    ToolResultEvent,
    WaitingInputEvent,
    WarningEvent,
)

CODEX = CodexProvider("/opt/bin/codex")
CLAUDE = ClaudeProvider("/opt/bin/claude")
ANTIGRAVITY = AntigravityProvider("/opt/bin/agy")
FIXTURES = Path(__file__).parent / "fixtures" / "providers"
RECORDED_WARNINGS = {
    "codex/unsupported-model.jsonl": {WarningEvent("item.completed/error")},
    "antigravity/connection-lost.jsonl": {WarningEvent("step_update/error_message")},
    "codex/reconnected.jsonl": {
        WarningEvent("error reconnecting"),
        WarningEvent("item.completed/error"),
    },
}
CODEX_COMPLETED = (
    '{"type":"turn.completed","usage":'
    '{"input_tokens":100,"cached_input_tokens":50,"output_tokens":20}}'
)


def test_codex_stream() -> None:
    assert CODEX.parse_stream_line('{"type":"thread.started","thread_id":"thread-1"}') == (
        SessionIdEvent("thread-1"),
    )
    assert CODEX.parse_stream_line(
        '{"type":"item.started","item":{"type":"command_execution","command":"git status"}}'
    ) == (ToolCallEvent("command_execution", running=True),)
    assert CODEX.parse_stream_line(
        '{"type":"item.completed","item":{"type":"command_execution","command":"git status"}}'
    ) == (ToolResultEvent(1),)
    assert CODEX.parse_stream_line(CODEX_COMPLETED) == (
        TokenUsageEvent(None, TokenCounts(100, 20, 50)),
        CompletedEvent(),
    )
    assert CodexProvider("/opt/bin/codex", model="configured").parse_stream_line(
        CODEX_COMPLETED
    ) == (TokenUsageEvent("configured", TokenCounts(100, 20, 50)), CompletedEvent())
    assert CODEX.parse_stream_line(
        '{"type":"turn.failed","error":{"message":"connection closed"}}'
    ) == (ErrorEvent("connection closed"),)


def test_claude_stream() -> None:
    assert CLAUDE.parse_stream_line(
        '{"type":"system","subtype":"init","session_id":"session-1"}'
    ) == (SessionIdEvent("session-1"),)
    assert CLAUDE.parse_stream_line(
        '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Read"},'
        '{"type":"tool_use","name":"AskUserQuestion","input":{"questions":[{"question":"Continue?"}]}}]}}'
    ) == (ToolCallEvent("Read", running=True), WaitingInputEvent("Continue?"))
    assert CLAUDE.parse_stream_line(
        '{"type":"result","subtype":"success","is_error":false,"modelUsage":'
        '{"claude-sonnet":{"inputTokens":12,"outputTokens":8,'
        '"cacheReadInputTokens":4,"cacheCreationInputTokens":2}}}'
    ) == (
        TokenUsageEvent("claude-sonnet", TokenCounts(12, 8, 4, 2), "claude-sonnet"),
        CompletedEvent(),
    )


def test_claude_records_the_version_that_an_alias_ran() -> None:
    assert CLAUDE.parse_stream_line(
        '{"type":"result","subtype":"success","is_error":false,"modelUsage":'
        '{"opus":{"canonicalModel":"claude-opus-5-6","inputTokens":12,"outputTokens":8,'
        '"cacheReadInputTokens":4,"cacheCreationInputTokens":2}}}'
    ) == (TokenUsageEvent("claude-opus-5-6", TokenCounts(12, 8, 4, 2), "opus"), CompletedEvent())


def test_claude_budget_error_is_a_cost_stop() -> None:
    assert CLAUDE.parse_stream_line(
        '{"type":"result","subtype":"error_max_budget_usd","is_error":true}'
    ) == (StopEvent(StopKind.COST_LIMIT, "error_max_budget_usd"),)


@pytest.mark.parametrize(
    ("name", "window"), [("five_hour", "5h"), ("seven_day", "7d"), ("seven_day_opus", None)]
)
def test_claude_names_the_window_that_is_used_up(name: str, window: LimitWindowKind | None) -> None:
    info = {"status": "rejected", "resetsAt": 1760000000, "rateLimitType": name}
    line = json.dumps({"type": "rate_limit_event", "rate_limit_info": info})
    reset = datetime.fromtimestamp(1760000000, UTC)
    assert CLAUDE.parse_stream_line(line) == (RateLimitEvent(reset, window),)


def test_claude_rejected_limit_with_reset() -> None:
    assert CLAUDE.parse_stream_line(
        '{"type":"rate_limit_event","rate_limit_info":{"status":"rejected","resetsAt":1760000000}}'
    ) == (RateLimitEvent(datetime.fromtimestamp(1760000000, UTC)),)
    assert (
        CLAUDE.parse_stream_line(
            '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","resetsAt":1760000000}}'
        )
        == ()
    )


def test_resume_commands() -> None:
    assert CLAUDE.build_command("-prompt", "abc", "autonomous") == (
        "/opt/bin/claude",
        "--print",
        "--dangerously-skip-permissions",
        "--disallowedTools",
        "WebFetch,WebSearch,Monitor,ScheduleWakeup,CronCreate,Workflow",
        "--output-format",
        "stream-json",
        "--verbose",
        "--resume",
        "abc",
        "--",
        "-prompt",
    )
    assert CODEX.build_command("-prompt", "abc", "autonomous") == (
        "/opt/bin/codex",
        "exec",
        "resume",
        "--json",
        "--dangerously-bypass-approvals-and-sandbox",
        "--config",
        'web_search="disabled"',
        "--",
        "abc",
        "-prompt",
    )
    assert ANTIGRAVITY.build_command("-prompt", "abc", "autonomous") == (
        "/opt/bin/agy",
        "--dangerously-skip-permissions",
        "--add-dir",
        "/opt/nightdokk",
        "--output-format",
        "stream-json",
        "--resume",
        "abc",
        "--print=-prompt",
    )
    assert "--dangerously-skip-permissions" in CLAUDE.build_command("prompt", None, "autonomous")
    assert "--dangerously-bypass-approvals-and-sandbox" in CODEX.build_command(
        "prompt", None, "autonomous"
    )
    assert "--dangerously-skip-permissions" in ANTIGRAVITY.build_command(
        "prompt", None, "autonomous"
    )
    for provider in (CLAUDE, CODEX, ANTIGRAVITY):
        with pytest.raises(ValueError, match="Unsupported"):
            provider.build_command("prompt", None, "invalid")


REPOSITORY = Path(__file__).resolve().parents[2]
WEB_TOOLS = ("search_web", "read_url_content", "open_browser_url", "browser_get_dom")


def _contains(command: tuple[str, ...], *parts: str) -> bool:
    return any(command[i : i + len(parts)] == parts for i in range(len(command)))


def _disallowed(claude: tuple[str, ...]) -> set[str]:
    return set(claude[claude.index("--disallowedTools") + 1].split(","))


@pytest.mark.parametrize("resume", [None, "abc"])
def test_claude_gets_no_tool_that_works_on_after_its_answer(resume: str | None) -> None:
    claude = CLAUDE.build_command("prompt", resume, "autonomous")
    assert {"Monitor", "ScheduleWakeup", "CronCreate", "Workflow"} <= _disallowed(claude)


@pytest.mark.parametrize("resume", [None, "abc"])
def test_every_provider_gets_its_web_tools_turned_off(resume: str | None) -> None:
    claude = CLAUDE.build_command("prompt", resume, "autonomous")
    codex = CODEX.build_command("prompt", resume, "autonomous")
    agy = ANTIGRAVITY.build_command("prompt", resume, "autonomous")
    assert {"WebFetch", "WebSearch"} <= _disallowed(claude)
    assert _contains(codex, "--config", 'web_search="disabled"')
    assert _contains(agy, "--add-dir", "/opt/nightdokk")


def test_the_image_hook_denies_every_web_tool_through_a_root_owned_script() -> None:
    containerfile = (REPOSITORY / "containers" / "Containerfile").read_text(encoding="utf-8")
    assert "COPY --chmod=0644 agy/hooks.json /opt/nightdokk/.agents/hooks.json" in containerfile
    assert (
        "COPY --chmod=0755 agy/deny-web-tools /usr/local/bin/nightdokk-deny-web-tools"
        in containerfile
    )
    hooks = json.loads((REPOSITORY / "containers" / "agy" / "hooks.json").read_text("utf-8"))
    (group,) = hooks["nightdokk-no-web-tools"]["PreToolUse"]
    (handler,) = group["hooks"]
    assert handler["command"] == "/usr/local/bin/nightdokk-deny-web-tools"
    script = REPOSITORY / "containers" / "agy" / "deny-web-tools"
    for stdin in ("", "not json", '{"toolCall": {"name": "search_web"}}'):
        answer = subprocess.run(
            ["/bin/sh", str(script)], input=stdin, check=True, capture_output=True, text=True
        ).stdout
        assert json.loads(answer)["decision"] == "deny"
    assert all(re.fullmatch(group["matcher"], tool) for tool in WEB_TOOLS)
    assert not any(re.fullmatch(group["matcher"], tool) for tool in ("run_command", "view_file"))


def test_agy_config_in_the_state_volume_is_locked_for_every_launch() -> None:
    files = {
        "hooks.json": "{}",
        "settings.json": "{}",
        "config/hooks.json": "{}",
        "config/config.json": "{}",
        "config/plugins.json": "{}",
        "config/plugins.txt": "",
        "config/agents.json": "{}",
        "config/agents.txt": "",
        "antigravity-cli/hooks.json": "{}",
        "antigravity-cli/settings.json": "{}",
        "antigravity-cli/secplugins/config.json": "{}",
    }
    folders = ("plugins", "config/plugins", "config/agents", "antigravity-cli/plugins")
    state = PurePosixPath("/home/agent/.gemini")
    assert set(ANTIGRAVITY.locked_paths()) == {
        *(ReadOnlyFile(state / name, content) for name, content in files.items()),
        *(EmptyFolder(state / name) for name in folders),
    }
    assert CLAUDE.locked_paths() == CODEX.locked_paths() == ()


@pytest.mark.parametrize(
    "path",
    [
        ".agents/hooks.json",
        ".agent/hooks.json",
        "_agents/hooks.json",
        "_agent/hooks.json",
        ".agents/plugins/x/plugin.json",
        "_agent/plugins.json",
        ".agent/settings.json",
        ".gemini/config.json",
    ],
)
def test_a_workspace_with_agy_config_is_refused(tmp_path: Path, path: str) -> None:
    (tmp_path / path).parent.mkdir(parents=True, exist_ok=True)
    (tmp_path / path).write_text("{}", encoding="utf-8")
    problem = ANTIGRAVITY.workspace_problem(tmp_path)
    assert problem is not None
    assert path.split("/x/")[0] in problem
    assert CLAUDE.workspace_problem(tmp_path) is None


def test_rules_and_skills_in_the_workspace_are_allowed(tmp_path: Path) -> None:
    (tmp_path / ".agents" / "rules").mkdir(parents=True)
    (tmp_path / ".agents" / "skills").mkdir()
    assert ANTIGRAVITY.workspace_problem(tmp_path) is None


def parse_fixture(
    provider: CodexProvider | ClaudeProvider | AntigravityProvider, name: str
) -> list[ProviderEvent]:
    lines = (FIXTURES / name).read_text(encoding="utf-8").splitlines(keepends=True)
    return [event for line in lines for event in provider.parse_stream_line(line)]


def test_recorded_output_warns_only_about_the_recorded_codex_errors() -> None:
    providers = {"claude": CLAUDE, "codex": CODEX, "antigravity": ANTIGRAVITY}
    for folder, provider in providers.items():
        for path in (FIXTURES / folder).glob("*.jsonl"):
            events = parse_fixture(provider, f"{folder}/{path.name}")
            assert events, path
            expected = RECORDED_WARNINGS.get(f"{folder}/{path.name}", set())
            assert {e for e in events if isinstance(e, WarningEvent)} == expected, path


def test_claude_runs() -> None:
    assert parse_fixture(CLAUDE, "claude/documented-run.jsonl")[1:] == [
        ToolCallEvent("Read", running=True),
        ToolResultEvent(1),
        ToolCallEvent("Bash", running=True),
        ToolResultEvent(1),
        TokenUsageEvent("claude-haiku-5-5", TokenCounts(12, 8, 4, 2), "claude-haiku-5-5"),
        CompletedEvent(),
    ]


@pytest.mark.parametrize(
    ("recording", "message"),
    [("signed-out", "Failed to authenticate"), ("not-logged-in", "Not logged in")],
)
def test_claude_says_in_two_ways_that_it_is_signed_out(recording: str, message: str) -> None:
    signed_out = parse_fixture(CLAUDE, f"claude/{recording}.jsonl")[-1]
    assert isinstance(signed_out, StopEvent)
    assert signed_out.stop is StopKind.SIGN_IN
    assert signed_out.message.startswith(message)


LOST_THREAD = "no rollout found for thread id 0199"


@pytest.mark.parametrize(
    ("provider", "line", "message"),
    [
        (
            ANTIGRAVITY,
            json.dumps(
                {
                    "event": "result",
                    "result": {"status": "ERROR", "error": 'conversation "1" not found'},
                }
            ),
            'conversation "1" not found',
        ),
        (CODEX, f"Error: {LOST_THREAD}", f"Error: {LOST_THREAD}"),
        (CODEX, json.dumps({"type": "error", "message": LOST_THREAD}), LOST_THREAD),
        (
            CODEX,
            json.dumps({"type": "turn.failed", "error": {"message": LOST_THREAD}}),
            LOST_THREAD,
        ),
    ],
)
def test_each_provider_says_that_a_conversation_is_lost(
    provider: AntigravityProvider | CodexProvider, line: str, message: str
) -> None:
    assert provider.parse_stream_line(line) == (ConversationLostEvent(message),)


def test_an_agent_that_reads_about_a_lost_conversation_has_not_lost_its_own() -> None:
    item = {"type": "command_execution", "aggregated_output": LOST_THREAD}
    line = json.dumps({"type": "item.completed", "item": item})
    assert CODEX.parse_stream_line(line) == (ToolResultEvent(1),)


def test_claude_explains_that_the_conversation_is_gone() -> None:
    [gone] = parse_fixture(CLAUDE, "claude/conversation-gone.jsonl")
    assert isinstance(gone, ConversationLostEvent)
    assert "could not find the conversation" in gone.message
    assert "files and commits are still in the session's folder" in gone.message
    assert "branch" not in gone.message
    assert "Start a new session" in gone.message
    assert "session ID" not in gone.message


def test_claude_says_why_it_could_not_start() -> None:
    reason = "EEXIST: file already exists, mkdir '/tmp/claude-1000'"
    assert parse_fixture(CLAUDE, "claude/failed-start.jsonl") == [ErrorEvent(reason)]


def _claude_result(**fields: object) -> tuple[ProviderEvent, ...]:
    line = {"type": "result", "subtype": "success", "is_error": False, "result": "Hello"}
    return CLAUDE.parse_stream_line(json.dumps(line | fields))


def test_claude_that_a_hook_stopped_at_work_has_not_finished() -> None:
    assert parse_fixture(CLAUDE, "claude/hook-stopped.jsonl")[1:] == [
        ToolCallEvent("Bash", running=True),
        ToolResultEvent(1),
        TokenUsageEvent("claude-opus-5-5", TokenCounts(10, 5), "claude-opus-5-5"),
        ErrorEvent("Claude stopped before it finished its answer: hook_stopped"),
    ]


@pytest.mark.parametrize("reason", [None, "completed", "stop_hook_prevented"])
def test_claude_finishes_with_a_normal_end(reason: str | None) -> None:
    assert _claude_result(terminal_reason=reason, num_turns=1) == (CompletedEvent(),)


def test_an_empty_claude_result_without_a_turn_is_no_end() -> None:
    cache = {"cacheReadInputTokens": 0, "cacheCreationInputTokens": 0}
    usage = {"inputTokens": 1, "outputTokens": 1, **cache}
    empty = {"num_turns": 0, "result": "", "modelUsage": {"claude-opus-5-5": usage}}
    assert _claude_result(**empty) == ()
    assert _claude_result(num_turns=0, result="## Context Usage") == (CompletedEvent(),)
    assert _claude_result(num_turns=1, result="") == (CompletedEvent(),)


def test_codex_runs() -> None:
    assert parse_fixture(CODEX, "codex/search-and-edit.jsonl")[1:] == [
        ToolCallEvent("web_search", running=True),
        ToolResultEvent(1),
        ToolCallEvent("file_change", running=True),
        ToolResultEvent(1),
        TokenUsageEvent(None, TokenCounts(76323, 222, 72754)),
        CompletedEvent(),
    ]
    assert ErrorEvent(
        "The 'no-such-model' model is not supported when using Codex with a ChatGPT account."
    ) in parse_fixture(CODEX, "codex/unsupported-model.jsonl")


def test_codex_that_reconnects_finishes_its_turn() -> None:
    events = parse_fixture(CODEX, "codex/reconnected.jsonl")
    waits = [event for event in events if isinstance(event, ReconnectingEvent)]
    assert len(waits) == 8
    assert waits[-1].message.startswith("Reconnecting... waiting for network")
    assert [
        event for event in events if not isinstance(event, WarningEvent | ReconnectingEvent)
    ] == [
        SessionIdEvent("01a2cdf0-e5ea-7ed2-93d4-e060aca83e7d"),
        TokenUsageEvent(None, TokenCounts(10, 5, 0)),
        CompletedEvent(),
    ]


@pytest.mark.parametrize(
    ("provider", "name", "message"),
    [
        (CLAUDE, "claude/connection-lost.jsonl", "API Error: Couldn't connect"),
        (ANTIGRAVITY, "antigravity/connection-lost.jsonl", "agent executor error"),
    ],
)
def test_a_lost_connection_is_no_failure_of_the_agent(
    provider: ClaudeProvider | AntigravityProvider, name: str, message: str
) -> None:
    events = parse_fixture(provider, name)
    assert isinstance(events[0], SessionIdEvent)
    lost = events[-1]
    assert isinstance(lost, ConnectionLostEvent)
    assert lost.message.startswith(message)
    assert not any(isinstance(event, ErrorEvent | CompletedEvent) for event in events)


POST = (
    "agent executor error: generating and executing: doRequest: error sending request: "
    'Post "https://cloudcode-pa.googleapis.com/v1internal:streamGenerateContent?alt=sse": '
)
BLOCKED = "This service has been disabled in this account for violation of Terms of Service"


def _agy_error(message: str) -> ProviderEvent:
    line = {"event": "result", "result": {"status": "ERROR", "error": message}}
    (event,) = ANTIGRAVITY.parse_stream_line(json.dumps(line))
    return event


@pytest.mark.parametrize(
    "message",
    [
        BLOCKED,
        f"agent executor error: generating and executing: 403 Forbidden: {BLOCKED}",
        f"{POST}403 Forbidden: {BLOCKED}",
        f"{POST}Forbidden",
        f"{POST}Bad Gateway: {BLOCKED}",
        f"{POST}{BLOCKED}: EOF",
        f"{BLOCKED}\n{POST}EOF",
        "401 Unauthorized: sign in again",
    ],
)
def test_a_refused_antigravity_account_is_an_error_and_no_lost_connection(message: str) -> None:
    assert _agy_error(message) == ErrorEvent(message)


@pytest.mark.parametrize(
    "cause",
    [
        "EOF",
        "Bad Gateway",
        "read tcp 10.0.0.2:41000->10.0.0.1:3128: read: connection reset by peer",
        "net/http: TLS handshake timeout",
    ],
)
def test_an_antigravity_request_without_an_answer_is_a_lost_connection(cause: str) -> None:
    assert _agy_error(POST + cause) == ConnectionLostEvent(POST + cause)


@pytest.mark.parametrize(
    "message", [BLOCKED, "Failed to authenticate", "Your organization has been disabled"]
)
def test_a_refusal_of_claude_or_codex_is_no_lost_connection(message: str) -> None:
    refused = {"type": "result", "subtype": "success", "is_error": True, "result": message}
    lines = [(CLAUDE, {**refused, "api_error_status": status}) for status in (401, 403)]
    failed = {"type": "turn.failed", "error": {"message": message}}
    for provider, line in (*lines, (CODEX, failed)):
        (event,) = provider.parse_stream_line(json.dumps(line))
        assert isinstance(event, ErrorEvent | StopEvent)
        assert event.message == message


def test_a_claude_answer_without_a_clear_cause_stays_an_error() -> None:
    assert isinstance(parse_fixture(CLAUDE, "claude/silent-connection.jsonl")[-1], ErrorEvent)


@pytest.mark.parametrize("status", [400, 500, 503])
def test_an_answer_of_the_service_is_never_a_lost_connection(status: int) -> None:
    line = json.dumps(
        {
            "type": "result",
            "subtype": "success",
            "is_error": True,
            "result": "API Error",
            "api_error": "connection_failed",
            "api_error_status": status,
        }
    )
    assert not any(isinstance(e, ConnectionLostEvent) for e in CLAUDE.parse_stream_line(line))


def test_antigravity_runs() -> None:
    lines = (FIXTURES / "antigravity/run.jsonl").read_text(encoding="utf-8").splitlines()
    assert parse_fixture(ANTIGRAVITY, "antigravity/run.jsonl") == [
        SessionIdEvent(json.loads(lines[0])["conversation_id"]),
        ToolCallEvent("read_file", running=True),
        ToolResultEvent(1),
        ToolCallEvent("run_command", running=True),
        ToolResultEvent(1),
        TokenUsageEvent(None, TokenCounts(12345, 190, 7696)),
        CompletedEvent(),
    ]
    assert ToolCallEvent("invoke_subagent", running=True) in parse_fixture(
        ANTIGRAVITY, "antigravity/search-and-subagent.jsonl"
    )
    failure = parse_fixture(ANTIGRAVITY, "antigravity/unknown-model.jsonl")[-1]
    assert isinstance(failure, ErrorEvent)
    assert failure.message.startswith("invalid model selection")


def test_a_changed_line_is_reported_with_its_shape() -> None:
    assert CLAUDE.parse_stream_line('{"type":"system","subtype":"brand_new"}\n') == (
        WarningEvent("system/brand_new"),
    )
    assert CODEX.parse_stream_line('{"type":"item.completed","item":{"type":"hologram"}}') == (
        WarningEvent("item.completed/hologram"),
    )
    assert ANTIGRAVITY.parse_stream_line("Error: token abc123") == (WarningEvent("non_json"),)


def test_a_new_claude_content_block_does_not_hide_the_others() -> None:
    content = [{"type": "new"}, {"type": "tool_use", "name": "Read"}]
    line = json.dumps({"type": "assistant", "message": {"content": content}})
    assert CLAUDE.parse_stream_line(line) == (
        WarningEvent("assistant content/new"),
        ToolCallEvent("Read", running=True),
    )


@pytest.mark.parametrize(
    ("message", "event"),
    [
        (
            "You\u2019ve hit your usage limit. Upgrade to Pro, or try again at 3:05 PM.",
            RateLimitEvent(None),
        ),
        ("You've hit your usage limit.", RateLimitEvent(None)),
        (
            "Selected model is at capacity. Please try a different model.",
            RateLimitEvent(None, overloaded=True),
        ),
        (
            "exceeded retry limit, last status: 429 Too Many Requests, request id: 1",
            RateLimitEvent(None, overloaded=True),
        ),
        (
            "exceeded retry limit, last status: 500",
            ErrorEvent("exceeded retry limit, last status: 500"),
        ),
        ("Your workspace is out of credits.", ErrorEvent("Your workspace is out of credits.")),
    ],
)
def test_codex_tells_a_used_up_limit_and_an_overload_from_other_errors(
    message: str, event: ProviderEvent
) -> None:
    for line in (
        {"type": "error", "message": message},
        {"type": "turn.failed", "error": {"message": message}},
    ):
        assert CODEX.parse_stream_line(json.dumps(line)) == (event,)


@pytest.mark.parametrize("subtype", ["permission_denied", "model_refusal_no_fallback"])
def test_a_claude_line_that_signals_trouble_is_a_warning(subtype: str) -> None:
    line = json.dumps({"type": "system", "subtype": subtype, "message": "secret"})
    assert CLAUDE.parse_stream_line(line) == (WarningEvent(f"system/{subtype}"),)


@pytest.mark.parametrize(
    ("fields", "event"),
    [
        ('"subtype":"error_max_turns"', RetryEvent("turn_limit", "error_max_turns")),
        ('"subtype":"success","api_error_status":503,"result":"x"', RetryEvent("transient", "x")),
        ('"subtype":"success","api_error_status":429', RateLimitEvent(None, overloaded=True)),
        ('"subtype":"success","api_error_status":529', RateLimitEvent(None, overloaded=True)),
        (
            '"subtype":"success","result":"API Error: Repeated 529 Overloaded errors"',
            RateLimitEvent(None, overloaded=True),
        ),
    ],
)
def test_claude_failed_turns_are_told_apart(fields: str, event: ProviderEvent) -> None:
    line = f'{{"type":"result","is_error":true,{fields}}}'
    assert CLAUDE.parse_stream_line(line) == (event,)


def test_claude_refusal_asks_the_user_and_a_bad_request_fails() -> None:
    refusal = '{"type":"result","subtype":"success","is_error":false,"stop_reason":"refusal"}'
    assert CLAUDE.parse_stream_line(refusal) == (
        WaitingInputEvent("Claude declined this request: no reason given"),
    )
    bad = (
        '{"type":"result","subtype":"success","is_error":true,"api_error_status":400,"result":"x"}'
    )
    assert CLAUDE.parse_stream_line(bad) == (ErrorEvent("x"),)


def test_claude_refusal_applies_only_to_a_result_that_is_not_an_error() -> None:
    failed = (
        '{"type":"result","subtype":"success","is_error":true,"stop_reason":"refusal","result":"x"}'
    )
    assert CLAUDE.parse_stream_line(failed) == (ErrorEvent("x"),)


def test_claude_status_above_599_is_not_a_server_error() -> None:
    line = (
        '{"type":"result","subtype":"success","is_error":true,"api_error_status":600,"result":"x"}'
    )
    assert CLAUDE.parse_stream_line(line) == (ErrorEvent("x"),)
