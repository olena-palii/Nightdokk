import sys
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import BinaryIO

from nightdokk.core.container_load import ContainerLoadPort, ContainerReading
from nightdokk.core.models import WorktreeInfo, WorktreeStatus
from nightdokk.core.ports import (
    AddedText,
    BranchAdditions,
    ContainerInfo,
    ExecutionNodePort,
    VcsPort,
)
from nightdokk.core.provider_limits import LimitAskerPort, LimitReading
from nightdokk.core.pull_requests import CopyPort, GitHubPort, PushPort
from nightdokk.core.secret_search import SecretSearchPort
from nightdokk.core.session_files import SavedAttachment, SessionFilesPort
from nightdokk.executor.git_messages import BranchHead, Worktree, WorktreeState
from nightdokk.executor.messages import ContainerState, LoadReading
from nightdokk.features.installation.service import InstalledCode
from nightdokk.features.updates.service import CodeRepository
from repo_checks.executor_ports import Differs, NotSent, Sent, Table, find_problems, port_names

_CONTAINER = Differs(renamed={"container_id": "container"})
_SESSION = Differs(renamed={"session_id": "session"})
_CHECK = Differs(renamed={"check_id": "check"})
_OWN_FOLDER = Differs(
    renamed={"repo_path": "project"},
    left_out={"worktrees_root": NotSent(Path | None, "project.set_folder told it to the executor")},
)
_NO_FOLDER = NotSent(Path, "The server names the check, not its folder")
_CODE = Differs(added={"folder": "The adapter belongs to one checkout"})
_COMPARED = Sent("code.compare_with_main", _CODE)
_HEAD = Differs(renamed={"head_sha": "head"})

TABLE = Table(
    ports={
        ExecutionNodePort: {
            "workspace_problem": Sent("container.workspace_problem"),
            "start_container": Sent(
                "container.create",
                Differs(
                    renamed={"session_id": "owner"},
                    left_out={
                        "artifacts": NotSent(Path, "They are those of the owner"),
                        "may_start": NotSent(
                            Callable[[], bool],
                            "The server decides between container.create and .start",
                        ),
                    },
                    added={"attempt": "It finds the container again after a lost answer"},
                ),
            ),
            "stop_container": Sent("container.stop", _CONTAINER),
            "remove_container": Sent("container.remove", _CONTAINER),
            "discard_container": Sent("container.discard", _CONTAINER),
            "release_network": Sent("container.release_network", _CONTAINER),
            "remove_abandoned_networks": Sent("network.remove_abandoned"),
            "inspect_container": Sent("container.inspect", _CONTAINER),
            "list_managed_containers": Sent("container.list"),
            "is_available": Sent("node.check"),
            "has_image": Sent("node.has_image"),
            "stream_logs": Sent(
                "container.read_lines",
                Differs(
                    renamed={"container_id": "container"},
                    added={
                        "after": "The server goes on after its last line",
                        "follow": "One message for a running and an ended container",
                        "max_bytes": "Null here",
                    },
                ),
            ),
            "read_ended_log": Sent(
                "container.read_lines",
                Differs(
                    renamed={"container_id": "container"},
                    also_null={"max_bytes": "The output of a running container has no limit"},
                    added={
                        "after": "The server goes on after its last line",
                        "follow": "One message for a running and an ended container",
                    },
                ),
            ),
            "check_disk_space_bytes": Sent(
                "node.check_free_space",
                Differs(left_out={"path": NotSent(Path, "The executor knows its own folders")}),
            ),
        },
        LimitAskerPort: {
            "ask_limits": Sent(
                "limits.ask",
                Differs(
                    left_out={
                        "read_answer": NotSent(
                            Callable[[str], tuple[LimitReading, ...] | None],
                            "The server reads the lines",
                        )
                    }
                ),
                NotSent(tuple[LimitReading, ...], "The server reads the lines"),
            ),
        },
        ContainerLoadPort: {
            "ceiling": Sent("container.ceiling"),
            "read": Sent("container.load", answer="readings"),
        },
        VcsPort: {
            "list_worktrees": Sent("git.list_worktrees", _OWN_FOLDER),
            "worktree_statuses": Sent("git.worktree_statuses", _OWN_FOLDER),
            "create_isolated_clone": Sent(
                "git.create_clone",
                Differs(
                    renamed={
                        "source_path": "project",
                        "branch_name": "branch",
                        "target_dir": "workspace",
                    },
                    added={"worktree": "When the source is a worktree of the project"},
                ),
            ),
            "clone_commit": Sent(
                "git.clone_commit",
                Differs(renamed={"source_path": "project", "target_dir": "workspace"}),
            ),
            "fetch_branch": Sent(
                "git.fetch_branch",
                Differs(
                    renamed={
                        "target_repo": "project",
                        "source_clone": "workspace",
                        "branch_name": "branch",
                    }
                ),
            ),
            "added_by_branch": Sent(
                "git.added_by_branch",
                Differs(
                    renamed={
                        "target_repo": "project",
                        "source_clone": "workspace",
                        "branch_name": "branch",
                    }
                ),
                lines="texts",
            ),
            "has_uncommitted_changes": Sent(
                "workspace.has_uncommitted_changes", Differs(renamed={"clone": "workspace"})
            ),
            "remove_workspace": Sent(
                "workspace.remove", Differs(renamed={"workspace_dir": "workspace"})
            ),
            "has_workspace": Sent("workspace.look", answer="exists"),
            "remote_url": Sent("git.remote_url", Differs(renamed={"repo_path": "project"})),
            "manifest_names": Sent("git.manifest_names", Differs(renamed={"repo_path": "project"})),
            "is_folder": Sent("folder.look", answer="exists"),
            "can_read_folder": Sent("folder.look", answer="readable"),
        },
        SecretSearchPort: {
            "is_ready": Sent("secrets.check"),
            "find": Sent("secrets.find_in_texts"),
        },
        SessionFilesPort: {
            "create_folders": Sent("files.create_folders", _SESSION),
            "copy_artifacts": Sent("files.copy_artifacts"),
            "open_artifact": Sent(
                "files.read_artifact",
                Differs(
                    renamed={"session_id": "session", "relative_path": "path"},
                    added={"offset": "A file travels in pieces", "size": "The same"},
                ),
                NotSent(BinaryIO, "A file travels in pieces"),
            ),
            "save_attachment": Sent(
                "files.write_attachment",
                Differs(
                    renamed={"session_id": "session"},
                    added={"offset": "A file travels in pieces", "is_last": "The same"},
                ),
                NotSent(SavedAttachment, "The server chooses the id and the name"),
            ),
            "remove_attachment": Sent(
                "files.remove_attachment",
                Differs(renamed={"session_id": "session", "relative_path": "name"}),
            ),
            "delete_artifacts": Sent("files.delete_artifacts", _SESSION),
            "start_check": Sent("files.start_check", _CHECK, _NO_FOLDER),
            "create_check_artifacts": Sent("files.create_check_artifacts", _CHECK, _NO_FOLDER),
            "delete_check": Sent("files.delete_check", _CHECK),
        },
        PushPort: {
            "push": Sent("git.push", Differs(renamed={"folder": "project"})),
            "new_subjects": Sent("git.new_subjects", Differs(renamed={"folder": "project"})),
            "has_work": Sent("git.has_work", Differs(renamed={"folder": "project"})),
        },
        CopyPort: {
            "refresh": Sent("git.refresh_copy", Differs(renamed={"folder": "project"})),
            "newest_base": Sent(
                "git.write_newest_base",
                Differs(
                    renamed={"folder": "project", "target": "session"},
                    added={"name": "The name of the file, the last part of the target"},
                ),
            ),
        },
        CodeRepository: {
            "running_code": Sent("code.read_version", _CODE),
            "has_remote": Sent("code.has_remote", _CODE),
            "fetch_main": Sent("code.fetch_main", _CODE),
            "compare_with_main": _COMPARED,
            "has_files": Sent(
                "code.has_files",
                Differs(
                    left_out={
                        "files": NotSent(
                            Mapping[str, str | None], "They are sent as a list of names and ids"
                        )
                    },
                    added={
                        "folder": "The adapter belongs to one checkout",
                        "files": "The same files as a list",
                    },
                ),
            ),
        },
        InstalledCode: {"compare_with_main": _COMPARED},
        GitHubPort: {
            "read": Sent("github.read_pull_request"),
            "merge": Sent(
                "github.merge_pull_request",
                Differs(renamed={"commit_and_title": ("commit", "title")}),
            ),
            "log": Sent("github.read_check_log"),
            "find": Sent("github.find_pull_request"),
            "open": Sent("github.open_pull_request"),
            "close": Sent("github.close_pull_request"),
            "reopen": Sent("github.reopen_pull_request"),
            "rerun": Sent("github.rerun_checks"),
            "comments": Sent("github.read_comments"),
            "answer": Sent("github.answer_comment"),
            "set_resolved": Sent("github.set_resolved"),
        },
    },
    structures={
        (ContainerInfo, ContainerState): Differs(
            renamed={"session_id": "session"},
        ),
        (ContainerReading, LoadReading): Differs(
            renamed={
                "container_id": "container",
                "session_id": "session",
                "cpu_nanos": "cpu_micros",
                "taken_nanos": "taken_micros",
            }
        ),
        (BranchAdditions, BranchHead): Differs(
            left_out={
                "texts": NotSent(
                    tuple[AddedText, ...], "They travel as lines, because a branch can be large"
                )
            }
        ),
        (WorktreeInfo, Worktree): _HEAD,
        (WorktreeStatus, WorktreeState): _HEAD,
    },
    without_a_port={
        "executor.echo": "Only tests ask for it",
        "code.commit": "In Python it is the method commit of GitCodeRepository",
        "node.image_is_old": "In Python it is the function image_is_old in adapters/podman.py",
        "container.start": "ExecutionNodePort.start_container creates and starts in one call",
        "node.read_sign_in_mark": "app/sign_ins.py opens the file itself",
        "project.set_folder": "The adapters get the folder with each call",
        "secrets.find_in_branch": "It joins added_by_branch and find, so the texts do not travel",
    },
    stay_out={
        "The server keeps the data": (
            "ActionRepositoryPort",
            "AnalyticsRepositoryPort",
            "ArtifactRepositoryPort",
            "BackupSwitch",
            "CheckRepositoryPort",
            "DatabaseProbe",
            "DeviceStore",
            "EventRepositoryPort",
            "IssueRepositoryPort",
            "LimitRepositoryPort",
            "NodeRepositoryPort",
            "OrchestratorRepositoryPort",
            "ProjectRepositoryPort",
            "PullRequestRepositoryPort",
            "RemoteAccessStore",
            "RequestAnswersRepositoryPort",
            "RequestChecksRepositoryPort",
            "RequestCommentsRepositoryPort",
            "RequestMergesRepositoryPort",
            "ResourceUsageRepositoryPort",
            "RetentionRepositoryPort",
            "RunCommentsPort",
            "RunCopyRepositoryPort",
            "RunPullRequestsPort",
            "RunRepositoryPort",
            "SessionRepositoryPort",
            "SignInRepositoryPort",
            "SnapshotRepositoryPort",
            "ThemeRepository",
            "TokenUsageRepositoryPort",
        ),
        "The server does it itself": (
            "AwakeClockPort",
            "Beside",
            "ClockPort",
            "ConnectionPort",
            "ConnectionsPort",
            "LinkRequests",
            "NetworkSite",
            "ProviderPort",
            "ReadSessions",
            "RunningServer",
            "StartGatePort",
            "UpdateCommand",
        ),
        "It only holds other ports": ("CheckHost", "CommentsHost", "CommentsRuntime"),
        "It is inside the executor": ("AgentFilesPort",),
        "No message yet, it comes with the move of the doctor": ("CommandResult", "HostProbe"),
    },
)

PACKAGE = Path(__file__).parents[1] / "nightdokk"


def main() -> int:
    problems = find_problems(TABLE, port_names(PACKAGE))
    for problem in problems:
        print(problem, file=sys.stderr)
    if problems:
        print(
            "Change the messages in backend/src/nightdokk/executor/ and the table in "
            "backend/src/repo_checks/executor_port_table.py",
            file=sys.stderr,
        )
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
