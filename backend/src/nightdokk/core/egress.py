import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from urllib.parse import urlsplit

HOST_NAME = re.compile(r"[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?")

_NPM = frozenset({"registry.npmjs.org"})
_PYPI = frozenset({"pypi.org", "files.pythonhosted.org"})

REGISTRY_HOSTS: Mapping[str, frozenset[str]] = {
    "package.json": _NPM,
    "package-lock.json": _NPM,
    "npm-shrinkwrap.json": _NPM,
    "pnpm-lock.yaml": _NPM,
    "yarn.lock": _NPM | {"registry.yarnpkg.com"},
    "bun.lock": _NPM,
    "pyproject.toml": _PYPI,
    "uv.lock": _PYPI,
    "poetry.lock": _PYPI,
    "Pipfile": _PYPI,
    "requirements.txt": _PYPI,
    "setup.py": _PYPI,
    "Cargo.toml": frozenset({"crates.io", "index.crates.io", "static.crates.io"}),
    "go.mod": frozenset({"proxy.golang.org", "sum.golang.org"}),
    "Gemfile": frozenset({"rubygems.org", "index.rubygems.org"}),
}

_REMOTE_SCHEMES = frozenset({"https", "http", "ssh", "git"})


@dataclass(frozen=True)
class EgressPolicy:
    hosts: frozenset[str]

    def __post_init__(self) -> None:
        invalid = sorted(host for host in self.hosts if not HOST_NAME.fullmatch(host))
        if invalid:
            raise ValueError(f"Not host names: {', '.join(invalid)}")


def registry_hosts(file_names: Iterable[str]) -> frozenset[str]:
    hosts: set[str] = set()
    for name in file_names:
        hosts.update(REGISTRY_HOSTS.get(name, ()))
    return frozenset(hosts)


def _named(host: str | None) -> str | None:
    return host if host is not None and HOST_NAME.fullmatch(host) else None


def remote_host(url: str) -> str | None:
    if "://" in url:
        try:
            parts = urlsplit(url)
        except ValueError:
            return None
        return _named(parts.hostname) if parts.scheme in _REMOTE_SCHEMES else None
    user_host, separator, _ = url.partition(":")
    if not separator or "/" in user_host:
        return None
    return _named(user_host.rpartition("@")[2].lower())


def egress_policy(
    provider_hosts: frozenset[str], git_remote: str | None, manifests: Iterable[str]
) -> EgressPolicy:
    git_host = None if git_remote is None else remote_host(git_remote)
    git_hosts: frozenset[str] = frozenset() if git_host is None else frozenset({git_host})
    return EgressPolicy(provider_hosts | git_hosts | registry_hosts(manifests))
