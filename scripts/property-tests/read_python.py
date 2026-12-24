import ast
import json
import sys
from pathlib import Path


def is_stub(statement: ast.stmt) -> bool:
    if isinstance(statement, ast.Pass):
        return True
    if isinstance(statement, ast.Expr):
        return isinstance(statement.value, ast.Constant)
    return isinstance(statement, ast.Raise) and "NotImplementedError" in ast.dump(statement)


def has_logic(node: ast.AST) -> bool:
    return (
        isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef)
        and node.name != "__init__"
        and not all(map(is_stub, node.body))
    )


def name_of(node: ast.expr) -> str:
    if isinstance(node, ast.Call):
        return name_of(node.func)
    if isinstance(node, ast.Attribute):
        return node.attr
    return node.id if isinstance(node, ast.Name) else ""


def is_property(node: ast.AST) -> bool:
    if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
        return "given" in map(name_of, node.decorator_list)
    return isinstance(node, ast.ClassDef) and "RuleBasedStateMachine" in map(name_of, node.bases)


def imported(node: ast.AST) -> list[str]:
    if isinstance(node, ast.Import):
        return [alias.name for alias in node.names]
    if isinstance(node, ast.ImportFrom) and node.module:
        return [node.module, *(f"{node.module}.{alias.name}" for alias in node.names)]
    return []


def read(path: str) -> dict[str, object]:
    nodes = list(ast.walk(ast.parse(Path(path).read_text(encoding="utf-8"), path)))
    return {
        "logic": any(map(has_logic, nodes)),
        "property": any(map(is_property, nodes)),
        "imports": [name for node in nodes for name in imported(node)],
    }


print(json.dumps({path: read(path) for path in sys.argv[1:]}))
