import ast
import json
import sys
from collections.abc import Iterator
from pathlib import Path

from read_config import read_config

RETRY_MODULES = ("pytest_rerunfailures", "flaky")
RETRY_MARKS = ("pytest.mark.flaky", "pytest.mark.rerun", "flaky.flaky")
REASONS: dict[str, tuple[tuple[str, ...], int | None]] = {
    "pytest.mark.skip": (("reason",), 0),
    "pytest.mark.skipif": (("reason",), None),
    "pytest.mark.xfail": (("reason",), None),
    "pytest.importorskip": (("reason",), 2),
    "pytest.skip": (("reason", "msg"), 0),
}
SWALLOWED = ("AssertionError", "Exception", "BaseException")
LOOPS = (ast.For, ast.AsyncFor, ast.While)
SCOPES = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)

Violation = tuple[str, int, str]


def own_nodes(scope: ast.AST) -> Iterator[ast.AST]:
    for child in ast.iter_child_nodes(scope):
        if not isinstance(child, SCOPES):
            yield child
            yield from own_nodes(child)


def imported_as(scope: ast.AST) -> dict[str, str]:
    names: dict[str, str] = {}
    for node in own_nodes(scope):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root = alias.name.split(".")[0]
                names[alias.asname or root] = alias.name if alias.asname else root
        elif isinstance(node, ast.ImportFrom) and node.module:
            for alias in node.names:
                names[alias.asname or alias.name] = f"{node.module}.{alias.name}"
    return names


def dotted(node: ast.AST, names: dict[str, str]) -> str:
    if isinstance(node, ast.Name):
        return names.get(node.id, node.id)
    if isinstance(node, ast.Attribute):
        return f"{dotted(node.value, names)}.{node.attr}"
    return ""


def is_given(node: ast.expr | None) -> bool:
    if isinstance(node, ast.Constant):
        return isinstance(node.value, str) and bool(node.value.strip())
    return node is not None


def argument(
    call: ast.Call | None, keywords: tuple[str, ...], position: int | None
) -> ast.expr | None:
    if call is None:
        return None
    for keyword in call.keywords:
        if keyword.arg in keywords:
            return keyword.value
    if position is not None and len(call.args) > position:
        return call.args[position]
    return None


def is_zero(node: ast.expr | None) -> bool:
    return isinstance(node, ast.Constant) and type(node.value) in (int, float) and node.value == 0


def sleeps(name: str, call: ast.Call | None) -> bool:
    if name == "time.sleep":
        return True
    return name == "asyncio.sleep" and not is_zero(argument(call, ("delay",), 0))


def is_strict(call: ast.Call | None) -> bool:
    strict = argument(call, ("strict",), None)
    return isinstance(strict, ast.Constant) and strict.value is True


def skips_silently(name: str, call: ast.Call | None) -> bool:
    if name == "pytest.xfail":
        return True
    if name not in REASONS:
        return False
    if name == "pytest.mark.xfail" and not is_strict(call):
        return True
    return not is_given(argument(call, *REASONS[name]))


def raises_silently(node: ast.AST, names: dict[str, str]) -> bool:
    if not isinstance(node, ast.Raise) or node.exc is None:
        return False
    call = node.exc if isinstance(node.exc, ast.Call) else None
    if dotted(call.func if call else node.exc, names) != "unittest.SkipTest":
        return False
    return not is_given(argument(call, (), 0))


def check_name(node: ast.AST, names: dict[str, str], call: ast.Call | None) -> str | None:
    if not isinstance(node, ast.Name | ast.Attribute) or not isinstance(node.ctx, ast.Load):
        return None
    name = dotted(node, names)
    if sleeps(name, call):
        return "sleep"
    if name in RETRY_MARKS:
        return "retry"
    return "skip" if skips_silently(name, call) else None


def imports_retries(node: ast.AST) -> bool:
    if isinstance(node, ast.Import):
        return any(alias.name.split(".")[0] in RETRY_MODULES for alias in node.names)
    return isinstance(node, ast.ImportFrom) and str(node.module).split(".")[0] in RETRY_MODULES


def catches_failures(handler: ast.ExceptHandler) -> bool:
    if handler.type is None:
        return True
    types = handler.type.elts if isinstance(handler.type, ast.Tuple) else [handler.type]
    return any(isinstance(kind, ast.Name) and kind.id in SWALLOWED for kind in types)


def suppresses_failures(node: ast.expr, names: dict[str, str]) -> bool:
    if not isinstance(node, ast.Call) or dotted(node.func, names) != "contextlib.suppress":
        return False
    return any(isinstance(kind, ast.Name) and kind.id in SWALLOWED for kind in node.args)


def guarded_body(node: ast.AST, names: dict[str, str]) -> list[ast.stmt]:
    if isinstance(node, ast.Try) and any(map(catches_failures, node.handlers)):
        return node.body
    if isinstance(node, ast.With | ast.AsyncWith):
        if any(suppresses_failures(item.context_expr, names) for item in node.items):
            return node.body
    return []


def asserts(statements: list[ast.stmt]) -> bool:
    return any(
        isinstance(node, ast.Assert) for statement in statements for node in ast.walk(statement)
    )


def retries_assertions(node: ast.AST, names: dict[str, str]) -> bool:
    return isinstance(node, LOOPS) and any(
        asserts(guarded_body(inner, names)) for inner in ast.walk(node)
    )


def walk(
    node: ast.AST, place: tuple[str, ...], names: dict[str, str]
) -> Iterator[tuple[ast.AST, str, dict[str, str]]]:
    if isinstance(node, SCOPES):
        place = (*place, node.name)
        names = {**names, **imported_as(node)}
    yield node, ".".join(place) or "<module>", names
    for child in ast.iter_child_nodes(node):
        yield from walk(child, place, names)


def read_source(text: str, path: str) -> list[Violation]:
    tree = ast.parse(text, path)
    calls = {id(node.func): node for node in ast.walk(tree) if isinstance(node, ast.Call)}
    found: list[Violation] = []
    for node, place, names in walk(tree, (), imported_as(tree)):
        rule = check_name(node, names, calls.get(id(node)))
        if raises_silently(node, names):
            rule = "skip"
        if imports_retries(node) or retries_assertions(node, names):
            rule = "retry"
        if rule:
            found.append((rule, getattr(node, "lineno", 1), place))
    return found


def read(path: str) -> list[Violation]:
    if not path.endswith(".py"):
        return read_config(path)
    return read_source(Path(path).read_text(encoding="utf-8"), path)


print(json.dumps({path: read(path) for path in sys.argv[1:]}))
