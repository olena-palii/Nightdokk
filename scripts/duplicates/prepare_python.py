import ast
import hashlib
import json
import sys
from itertools import count

FUNCTION = (ast.FunctionDef, ast.AsyncFunctionDef)


def is_stub(node: ast.FunctionDef | ast.AsyncFunctionDef) -> bool:
    body = node.body
    return (
        len(body) == 1
        and isinstance(body[0], ast.Expr)
        and isinstance(body[0].value, ast.Constant)
        and body[0].value.value is Ellipsis
    )


def stores_arguments(statement: ast.stmt) -> bool:
    return (
        isinstance(statement, ast.Assign)
        and len(statement.targets) == 1
        and isinstance(statement.targets[0], ast.Attribute)
        and isinstance(statement.targets[0].value, ast.Name)
        and statement.targets[0].value.id == "self"
        and isinstance(statement.value, ast.Name)
    )


def is_trivial_init(node: ast.FunctionDef | ast.AsyncFunctionDef) -> bool:
    return node.name == "__init__" and all(stores_arguments(statement) for statement in node.body)


def is_string(node: ast.AST) -> bool:
    return isinstance(node, ast.JoinedStr) or (
        isinstance(node, ast.Constant) and isinstance(node.value, str)
    )


def blanked_lines(tree: ast.Module) -> set[int]:
    lines: set[int] = set()
    for node in ast.walk(tree):
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            lines.update(range(node.lineno - 1, node.end_lineno or node.lineno))
        elif isinstance(node, FUNCTION) and (is_stub(node) or is_trivial_init(node)):
            start = min([decorator.lineno for decorator in node.decorator_list] + [node.lineno])
            lines.update(range(start - 1, node.end_lineno or node.lineno))
    return lines


Edit = tuple[int, int, int, int, bytes]


def end_of(node: ast.expr | ast.stmt) -> tuple[int, int]:
    return (node.end_lineno or node.lineno) - 1, node.end_col_offset or 0


def edits_of(tree: ast.Module, cuts: "count[int]") -> list[Edit]:
    edits: list[Edit] = []
    f_strings = [node for node in ast.walk(tree) if isinstance(node, ast.JoinedStr)]
    inside_f_strings = {
        id(part) for node in f_strings for part in ast.walk(node) if part is not node
    }
    for node in ast.walk(tree):
        if isinstance(node, ast.expr) and is_string(node) and id(node) not in inside_f_strings:
            end = end_of(node)
            if end[0] > node.lineno - 1:
                digest = hashlib.sha1(ast.unparse(node).encode("utf-8")).hexdigest()[:8]
                edits.append((node.lineno - 1, node.col_offset, *end, f'"s{digest}"'.encode()))
        if isinstance(node, (*FUNCTION, ast.ClassDef)):
            end = end_of(node)
            edits.append((*end, *end, f' "cutpy{next(cuts)}"'.encode()))
    return edits


def prepare(text: str, cuts: "count[int]") -> str:
    tree = ast.parse(text)
    lines = [line.encode("utf-8") for line in text.split("\n")]
    for start_line, start_col, end_line, end_col, new in sorted(edits_of(tree, cuts), reverse=True):
        lines[start_line] = lines[start_line][:start_col] + new + lines[end_line][end_col:]
        for index in range(start_line + 1, end_line + 1):
            lines[index] = b""
    for index in blanked_lines(tree):
        lines[index] = b""
    return "\n".join(line.decode("utf-8") for line in lines)


def main() -> None:
    cuts = count(1)
    for path in json.load(sys.stdin):
        with open(path, encoding="utf-8") as file:
            text = file.read()
        with open(path, "w", encoding="utf-8") as file:
            file.write(prepare(text, cuts))


if __name__ == "__main__":
    main()
