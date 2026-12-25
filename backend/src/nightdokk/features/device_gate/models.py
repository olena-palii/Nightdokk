_KINDS = (
    ("iPad", "iPad"),
    ("iPhone", "iPhone"),
    ("Android", "Android device"),
    ("Macintosh", "iPad or Mac"),
    ("Windows", "Windows computer"),
    ("CrOS", "Chromebook"),
    ("Linux", "Linux computer"),
)
_BROWSERS = (
    ("Edg", "Edge"),
    ("OPR/", "Opera"),
    ("SamsungBrowser/", "Samsung Internet"),
    ("FxiOS/", "Firefox"),
    ("Firefox/", "Firefox"),
    ("CriOS/", "Chrome"),
    ("Chrome/", "Chrome"),
    ("Safari/", "Safari"),
)


def _first(user_agent: str, names: tuple[tuple[str, str], ...]) -> str | None:
    return next((name for mark, name in names if mark in user_agent), None)


def device_name(user_agent: str) -> str:
    kind = _first(user_agent, _KINDS) or "Unknown device"
    browser = _first(user_agent, _BROWSERS)
    return kind if browser is None else f"{kind}, {browser}"
