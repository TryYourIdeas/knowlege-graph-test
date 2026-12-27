# Failure report agent design

Status: proposed

## Purpose

An agent in the app server reads the Langfuse traces one time each hour. It writes a report about the failures.

## Decisions by the user

| Subject | Options | Decision |
|---|---|---|
| Failures | Errors and bad results, or errors only | Errors and bad results |
| Report | Agent with analysis, plain list, or list and agent summary | Agent with analysis |
| Location of the agent | App server, or a separate container | App server |
| Report files | Local only, committed without content, or committed with content | Local only |

## Failures

| Failure | Level in the trace |
|---|---|
| An exception | `ERROR` (the application does this now) |
| A tool call that failed | `ERROR` |
| A file that failed | `ERROR` |
| A chat that stopped with an error, for example at the limit of 10 model calls | `ERROR` |
| An answer that is not grounded | `WARNING` |
| Passages without graph data | `WARNING` |
| A file without a title or topics | `WARNING` |

The application does not record most of these levels now. The application will add them to the traces.
The report agent reads only the observations with the level `ERROR` or `WARNING`.

## Operation

1. A timer in the server starts the work each 60 minutes, and one time at the start of the server.
2. The code gets the failures since the last successful run, to a maximum of 7 days.
3. If there are no failures, the code writes no report.
4. The agent uses two tools: a list of the failures, and the content of one trace.
5. The agent puts the failures in groups. For each group, it gives the probable cause and a possible correction.
6. The code writes the report to `docs/feedback/failures/<date and time>.md`.

The report starts with the period and the number of failures, which the code writes.
The report ends with one line for each failure: time, name, reason and trace identifier. The code writes these lines.
Thus, the facts stay correct if the model makes an error.

The agent uses `LLM_SEARCH_MODEL`. Its own model calls do not go to Langfuse.
If Langfuse or the model endpoint does not respond, the next run does the same period again.

## Configuration

| Variable | Default | Function |
|---|---|---|
| `FAILURE_REPORT_MINUTES` | 60 | The interval. 0 stops the reports. |
| `FAILURE_REPORT_DIR` | `docs/feedback/failures` | The directory for the reports. |

Without the Langfuse variables, the agent does not start.

## Privacy

The reports can contain text of documents, questions and file paths. Git ignores all files in the report directory, but not `index.md`.

## Code

- The domain gets a port for the source of failures. A Langfuse adapter implements it.
- The chat agent and the report agent use the same tool loop.

## Limits

- Traces from before this change do not have the new levels. The first report shows only their exceptions.
- The agent runs only while the application runs.
- The quality of the analysis depends on the local model.
- The application does not delete old reports.

## Verification

- Unit tests for the levels, the period, the agent and the report file.
- A test of the adapter against the local Langfuse.
- One full run with the local model.
