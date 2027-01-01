import re

_HUNK = re.compile(r"^@@ -\S+ \+(\d+)")


def added_lines(diff: str) -> list[tuple[str, int, str]]:
    added: list[tuple[str, int, str]] = []
    path = ""
    number = 0
    in_hunk = False
    for line in diff.split("\n"):
        hunk = _HUNK.match(line)
        if line.startswith("diff --git "):
            in_hunk = False
        elif not in_hunk and line.startswith("+++ "):
            path = line[len("+++ b/") :].rstrip("\t").strip('"')
        elif hunk:
            in_hunk = True
            number = int(hunk.group(1))
        elif in_hunk and line.startswith("+"):
            added.append((path, number, line[1:]))
            number += 1
    return added
