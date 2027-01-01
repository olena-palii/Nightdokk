import os
import shutil
import subprocess
import sys
from pathlib import Path

from nightdokk.adapters.git_patch import added_lines
from nightdokk.core.forbidden import (
    Finding,
    ForbiddenPhrases,
    findings_in_text,
    load_message,
    render,
)

_SCISSORS = "# ------------------------ >8 ------------------------"


def message_text(raw: str) -> str:
    kept: list[str] = []
    for line in raw.splitlines():
        if line == _SCISSORS:
            break
        kept.append("" if line.startswith("#") else line)
    return "\n".join(kept)


def _git(root: Path, *args: str) -> str:
    git = shutil.which("git")
    if git is None:
        raise RuntimeError("git binary not found on PATH")
    return subprocess.run(
        [git, "-c", "core.quotepath=off", *args],
        cwd=root,
        check=True,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    ).stdout


def staged_findings(phrases: ForbiddenPhrases, root: Path) -> list[Finding]:
    names = _git(root, "diff", "--cached", "--name-only", "-z", "--diff-filter=ACMR")
    diff = _git(
        root,
        "diff",
        "--cached",
        "-U0",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        "--diff-filter=ACMR",
    )
    found = [
        Finding(mention.phrase, f"the name of {name}")
        for name in names.split("\0")
        for mention in phrases.mentions(name)
    ]
    for path, number, text in added_lines(diff):
        found.extend(
            Finding(mention.phrase, f"{path}:{number}") for mention in phrases.mentions(text)
        )
    return found


def _findings(args: list[str], phrases: ForbiddenPhrases) -> list[Finding]:
    if args[:1] == ["staged"]:
        return staged_findings(phrases, Path.cwd())
    if args[:1] == ["message"]:
        raw = Path(args[1]).read_text(encoding="utf-8", errors="replace")
        return findings_in_text(phrases, "the commit message", message_text(raw))
    if args[:1] == ["text"]:
        return findings_in_text(phrases, args[1], sys.stdin.read())
    raise SystemExit("usage: forbidden staged | message FILE | text LABEL (text on stdin)")


def main() -> int:
    phrases = ForbiddenPhrases.load(os.environ)
    if not phrases.rules:
        return 0
    found = _findings(sys.argv[1:], phrases)
    if not found:
        return 0
    print(render(found, load_message(os.environ)), file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
