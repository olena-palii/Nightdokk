from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.egress import (
    HOST_NAME,
    REGISTRY_HOSTS,
    EgressPolicy,
    egress_policy,
    remote_host,
)

MANIFESTS = st.lists(st.sampled_from([*REGISTRY_HOSTS, "README.md", "Makefile"]))
HOSTS = st.frozensets(st.from_regex(r"[a-z0-9]([a-z0-9.-]{0,28}[a-z0-9])?", fullmatch=True))
KNOWN = frozenset(host for hosts in REGISTRY_HOSTS.values() for host in hosts)


@given(st.text())
def test_any_remote_gives_a_lowercase_host_or_none(url: str) -> None:
    host = remote_host(url)
    assert host is None or (host == host.lower() and host != "" and "/" not in host)


@given(HOSTS, st.none() | st.text(), MANIFESTS)
def test_a_policy_allows_the_provider_and_nothing_it_was_not_given(
    provider: frozenset[str], remote: str | None, manifests: list[str]
) -> None:
    hosts = egress_policy(provider, remote, manifests).hosts
    git = None if remote is None else remote_host(remote)
    assert provider <= hosts
    assert hosts - provider - {git} <= KNOWN


@given(st.text())
def test_any_remote_host_is_a_name_the_policy_accepts(url: str) -> None:
    host = remote_host(url)
    if host is not None:
        assert HOST_NAME.fullmatch(host)
        assert EgressPolicy(frozenset({host})).hosts == {host}
