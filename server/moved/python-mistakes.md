# Mistakes of Python

The move carries these over as they are, so that a difference always means a mistake of the move. They are fixed after the switch. What is left then goes to [known-issues.md](../../docs/known-issues.md).

| Mistake | Where | What happens with it |
|---|---|---|
| Half a line at the end of a saved log stays when another container wrote it, and when the log is archived | `SavedLog.open`, `LogArchive.compress` | done right in E8 |
| The folder is not flushed after the marker is renamed, nor when the first line creates the log | `SavedLog._announce`, `SavedLog.append` | done right in E8 |
| If the server stops after the archive of a log has its name and before the log is deleted, both stay. Every later start logs "stays uncompressed", because an existing archive is never replaced. Nothing is lost, and the retention deletes both | `archive_stream` with `keep_existing`, called by `LogArchive.compress` | kept |
| If removing a workspace is interrupted after its `.git` is damaged, the folder stays and every later try refuses it | `GitVcsAdapter.remove_workspace` | kept |
| If a clone is stopped while it checks out its files, the folder stays without its mark `pushurl = DISABLED`, so removing the workspace refuses it. It holds no work of an agent yet | `GitVcsAdapter._clone` | kept |
| The error says "failure must only be set when the run failed", but a cancelled run may have one too | `OrchestratorRun` | kept |
| The Git remote `C:\repo` gives the host `c` | `remote_host` | kept |
| A Git remote with a line break after `https:` gives the host `https` | `remote_host` | kept |
| A host name with an empty part, such as `a..b`, is accepted | `EgressPolicy` | kept |
| Only the exact end marker of a log, a report or comments is made harmless. `</CHECK-LOG>` stays in the text for the agent | `checks_remark`, `mention_remark`, `comments_remark` | kept |
| The mark of an answer is read only for an id of letters, digits, `_`, `=` and `-`, but written for any id | `_MARK`, `answer_text` | kept |
| The time at the start of a line of a log stays if a color code stands before it | `_NOISE` in `pull_request_checks.py` | kept |
| A byte order mark before `# comment` in the first line of the list of forbidden phrases makes that line a phrase | `parse_phrases` | kept |
| If the path to the list of forbidden phrases leads to a folder, everything is allowed without a warning | `ForbiddenPhrases.load` | kept |
| The forbidden phrase `straße` does not find `STRASSE` | `ForbiddenPhrases.mentions` | kept |
| If Podman fails while `POST /api/runs` starts the agent, the answer is a plain 500 without a reason. The run is saved as failed, with the reason | `http_errors` in `start_run` | kept |
| The API on `127.0.0.1` looks at the name of the host and the origin only for the endpoints of remote access and updates. A page of another site whose name leads to `127.0.0.1` could use all others | `create_fastapi_app`, `known_visitor` | kept, as `EVERYONE` in `visitors.ts` |
| Backups are sorted by the date in their name. If the clock was wrong and seven daily or four weekly copies have a later date, a new copy is deleted as soon as it is made | `RetentionService._rotate` | kept |
| If the server is killed while it makes a backup, the folder with the unfinished copy stays in `backups` for ever | `RetentionService._rotate` | kept |
| A backup that already has the name of today or of this week is not checked again. If that file is empty or damaged, no new copy is made and the backup counts as good | `RetentionService._rotate` | kept |
| The copies that are made by switching backups on are made before the setting is saved, so they have backups off: the daily one, and the weekly one if that week had none. Whoever restores one of them has no daily backups until they switch them on again | `RetentionService._change` | kept |
| If the program that is asked for the limits ends before it has read its input, the error says "Broken pipe" instead of its exit code | `follow_within` in `podman_commands.py` | kept |
| If a newer commit is added while GitHub starts the checks of the older one again, the newer one shows "waiting" and loses its saved problem until it is published | `SqliteRequestChecksRepository.save_started_again` | kept |
| If a newer commit is added while broken checks of the older one are read, a refused merge is forgotten although no check starts again | `SqliteRequestChecksRepository.want_recheck` | kept |
| One saved answer about checks that cannot be read stops the reading of the checks of all runs | `SqliteRequestChecksRepository.published` | kept |
| If a person who may change the project writes a comment just before Nightdokk resolves its thread, the thread stays resolved and the comment can go unnoticed. In a resolved thread nobody asks GitHub whether the writer may change the project. A comment of the account that Nightdokk uses is noticed | `conversations` in `github_comments.py` | kept |
| Any error while reading the file with the agent's answers counts as no answer, also one that would pass. Nightdokk then posts that there is no answer, and never posts the real one. If the file can be read in the next look, 2 seconds later, it even resolves the thread | `AgentAnswers.read` | kept |
| An answer that contains a NUL character cannot be sent, because no program takes one as an argument. It is tried again every minute, and the later answers of the run wait behind it | `GitHubCli.answer`, `RequestComments._try_to_answer` | kept |
| An answer that GitHub refuses for good is tried again every minute as long as the run is open | `RequestComments._try_to_answer` | kept |
| If the search for secrets fails for one answer, or the list of forbidden phrases cannot be read, the later answers of that run wait too | `RequestComments._try_to_answer` | kept |
| If one answer works and another one in the same look fails, the next try comes after 2 seconds instead of a minute. This happens up to twice, or three times if the thread is opened again | `RequestComments._answer` | kept |
| If a reply with files cannot be saved after the files were written, they stay without an entry. If removing one fails, the others stay too, and its error hides the first one | `UploadStore.store_all`, `SessionService.reply` | done right in E4 |
| A reply to a session that cannot be resumed, because its conversation has no id or its provider is no longer configured, is refused, but its text and files are already saved | `SessionService.reply` | done right in E4 |
| A reply that is refused because of an unsafe workspace is refused after its text and files are saved, and each new try saves them again | `SessionService.reply` | kept |
| One project whose folder cannot be read stops the fetches of the runs after it in the queue | `RunCopies._fetch` | kept |
| If the owner changes `origin` or the default branch of a project, a run that waits can still start from the copy fetched before, for up to 10 minutes. Once the copy is fetched anew, its work goes to the new address | `RunCopies.source` | kept |
| An approval that is looked at late, because another merge took long, can end or refuse a newer approval of the same run. The owner has to approve again | `SqliteRequestMergesRepository.end`, `.save_refused` | kept |
| If the clone of one expired session cannot be removed, the whole clean-up ends there. The sessions after it and the backup are skipped, and every later clean-up ends at the same place until the clone can be removed | `RetentionService._prune` | kept |
| The statistics cannot be asked for a tag with a comma, because the list of tags is split at commas | `tag_analytics` | kept |
| While a check of the connection has no answer yet, a waiting session whose time has come is shown as waiting for the connection, also if it really waits for a sign-in or after an overload. The next look corrects it | `LimitScheduler._resume_with_connection`, `ConnectionWatch.holds` | kept |
| The waiting sessions are continued one after another, and the providers are asked for their limits one after another, so a slow one holds up the rest. If a look takes over a minute, the 20 minutes of silence start again | `LimitScheduler.tick`, `LimitReader._ask_each` | kept |
| If the container of a local check cannot be stopped after an hour, nobody tries it again until it ends by itself, the run is cancelled or gets a new commit, or Nightdokk restarts. No other check can start meanwhile | `LocalChecks._container` | kept |
| If the container or the folder of a local check that has ended cannot be removed, its verdict is lost, and the check runs again after 10 minutes | `LocalChecks._run`, `LocalChecks._container` | kept |
| If two containers of a session that the database does not know are left over, and the first one always refuses to be discarded, the second is never tried, because the pause after a failure counts for the session and not for the container | `ContainerCleanup._try` | kept |
| One damaged row of a session in the database stops the whole recovery after a start, if that session still has a container, or is starting or running. Podman then counts as unavailable and no agent starts until the row is repaired. A damaged row of an archived session that only has a log left does no harm | `ContainerCleanup._knows`, `StartupReconciler.reconcile` | kept |
| If a step that is done works again and Nightdokk stops between the start of the container and its save, the old result of the branch fetch stays. Commits of that agent then count as fetched. If the run is cancelled before the next start, its clone is deleted with them. The same happens without a stop, when the start is not saved | `SessionService.continue_work`, `SessionExecutor.launch` | done right in E5 |
| A leftover container that does not stop ends its run, because the branch fetch fails after two tries. The clone stays, and the cleanup stops the container later. After the switch: show the reason and offer to try again | `BranchFetcher` in `branches.py` | kept |
| If Nightdokk is cut off after Podman started the agent of a reply and before that start is saved, the recovery does not know the agent, because it looks only at sessions that are starting or running. Its container is stopped and removed, and its output is lost, also a new question. The session waits with its old question, and a new reply works. Seen in the tests of the server; in Python only read, not tried. A resume after a pause reads the same, and is not tried either | `StartupReconciler.reconcile`, `SessionService.reply` | kept |
| If the clock of the computer is set back, for example by an hour, the jobs of the background loop with a pause of their own rest for that hour. Nobody looks whether Podman is there, a cancel that failed is not tried again, and containers that nobody needs are not stopped | `BackgroundLoop.run_due` | done right in `NodeLoop` |
| If the clock is set back while an agent is silent, the agent is stopped later than after 20 minutes, by up to as much as the clock was set back. Only read, not tried | `is_stalled`, `LimitScheduler._quiet_from` | kept |
| If a container could not be stopped and the clock is set back before the next try, that container is tried again only when the clock has reached the old time. Only read, not tried | `ContainerCleanup._try` | kept |
| A page that asks for updates while Git hangs holds up the stop until its deadline of 60 seconds | `UpdateService.check_now` | done right in N1 |
