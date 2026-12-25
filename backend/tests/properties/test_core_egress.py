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
HOST = st.from_regex(r"[a-z0-9]([a-z0-9.-]{0,28}[a-z0-9])?", fullmatch=True)
HOSTS = st.frozensets(HOST)
REMOTES = st.sampled_from(("https://{}/team/repo.git", "ssh://git@{}/repo.git", "git@{}:repo.git"))


@given(st.text())
def test_any_remote_gives_a_lowercase_host_or_none(url: str) -> None:
    host = remote_host(url)
    assert host is None or (host == host.lower() and host != "" and "/" not in host)


@given(HOSTS, HOST, REMOTES, MANIFESTS)
def test_a_policy_allows_the_provider_and_nothing_it_was_not_given(
    provider: frozenset[str], git: str, remote: str, manifests: list[str]
) -> None:
    registries = {host for name in manifests for host in REGISTRY_HOSTS.get(name, ())}
    assert egress_policy(provider, remote.format(git), manifests).hosts == (
        provider | {git} | registries
    )
    assert egress_policy(provider, None, manifests).hosts == provider | registries


@given(HOST, REMOTES)
def test_the_host_of_a_remote_is_read_in_lowercase(git: str, remote: str) -> None:
    assert remote_host(remote.format(git.upper())) == git


@given(st.text())
def test_any_remote_host_is_a_name_the_policy_accepts(url: str) -> None:
    host = remote_host(url)
    if host is not None:
        assert HOST_NAME.fullmatch(host)
        assert EgressPolicy(frozenset({host})).hosts == {host}
