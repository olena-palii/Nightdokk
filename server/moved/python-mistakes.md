# Mistakes of Python

The move carries these over as they are, so that a difference always means a mistake of the move. They are fixed after the switch. What is left then goes to [known-issues.md](../../docs/known-issues.md).

| Mistake | Where | What happens with it |
|---|---|---|
| Half a line at the end of a saved log stays when another container wrote it, and when the log is archived | `SavedLog.open`, `LogArchive.compress` | done right in E8 |
| The folder is not flushed after the marker is renamed, nor when the first line creates the log | `SavedLog._announce`, `SavedLog.append` | done right in E8 |
| If the server stops after the archive of a log has its name and before the log is deleted, both stay. Every later start logs "stays uncompressed", because an existing archive is never replaced. Nothing is lost, and the retention deletes both | `archive_stream` with `keep_existing`, called by `LogArchive.compress` | kept |
| The error says "failure must only be set when the run failed", but a cancelled run may have one too | `OrchestratorRun` | kept |
