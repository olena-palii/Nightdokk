import re

_ERROR = "##[error]"
_NOISE = re.compile(r"^\ufeff?\d{4}-\d\d-\d\dT[\d:.]+Z ?|\x1b\[[0-9;]*[A-Za-z]", re.MULTILINE)
_LINE_END = re.compile("[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]")
_NEITHER_NOISE_NOR_ERROR = re.compile(r"[^\ufeff\x1b#\d]")
_LONGEST_NOISE = 1_000
SENT_CHARACTERS = 1024 * 1024


def _begins_a_line(log: str, at: int) -> bool:
    earliest = max(at - _LONGEST_NOISE, 0)
    start = max(log.rfind("\n", earliest, at) + 1, earliest)
    before = _NOISE.sub("", log[start:at])
    return not before or _LINE_END.match(before[-1]) is not None


def _end_of_last_error(log: str) -> int:
    at = log.rfind(_ERROR)
    while at != -1 and not _begins_a_line(log, at):
        at = log.rfind(_ERROR, 0, at)
    line_end = None if at == -1 else _LINE_END.search(log, at)
    return len(log) if line_end is None else line_end.start()


def _safe_cut(log: str, at: int) -> int:
    safe = _NEITHER_NOISE_NOR_ERROR.search(log, at, at + _LONGEST_NOISE)
    return at if safe is None else safe.start()


def needed_part(log: str, limit: int = SENT_CHARACTERS) -> str:
    if len(log) <= limit:
        return log
    end = _end_of_last_error(log)
    return log[_safe_cut(log, end - limit) if end > limit else 0 : end]
