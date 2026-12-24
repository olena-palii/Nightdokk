import ast
import re
import shutil
import subprocess
import sys
import tokenize
from io import BytesIO
from pathlib import Path

_DIRECTIVE = (
    r"#\s*(?:type:\s*ignore(?:\[[^\]]*\])?"
    r"|noqa(?::\s*[A-Z]+\d+(?:\s*,\s*[A-Z]+\d+)*)?"
    r"|pyright:\s*ignore(?:\[[^\]]*\])?)"
)
_DIRECTIVES = re.compile(rf"(?:{_DIRECTIVE}\s*)+")
MESSAGE = (
    "Code carries no comments or docstrings. Say it with names, types or a test, and record "
    "a known problem in docs/known-issues.md. Only tool directives stay."
)


def _is_directive(token: tokenize.TokenInfo) -> bool:
    shebang = token.start == (1, 0) and token.string.startswith("#!")
    return shebang or _DIRECTIVES.fullmatch(token.string) is not None


def _comment_lines(source: bytes) -> list[int]:
    return [
        token.start[0]
        for token in tokenize.tokenize(BytesIO(source).readline)
        if token.type == tokenize.COMMENT and not _is_directive(token)
    ]


def _is_bare_string(node: ast.AST) -> bool:
    if not isinstance(node, ast.Expr):
        return False
    value = node.value
    return isinstance(value, ast.JoinedStr) or (
        isinstance(value, ast.Constant) and isinstance(value.value, str)
    )


def comment_lines(source: bytes) -> list[int]:
    docstrings = [
        node.lineno
        for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.Expr) and _is_bare_string(node)
    ]
    return sorted([*_comment_lines(source), *docstrings])


def _python_files(root: Path) -> list[Path]:
    git = shutil.which("git")
    if git is None:
        raise RuntimeError("git binary not found on PATH")
    listing = subprocess.run(
        [git, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "*.py"],
        cwd=root,
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    return [root / name for name in listing.split("\0") if name and (root / name).is_file()]


def check(root: Path) -> list[str]:
    return [
        f"{path.relative_to(root).as_posix()}:{line}"
        for path in _python_files(root)
        for line in comment_lines(path.read_bytes())
    ]


def main() -> int:
    problems = check(Path(sys.argv[1]).resolve())
    if not problems:
        return 0
    print(MESSAGE, *problems, sep="\n", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
