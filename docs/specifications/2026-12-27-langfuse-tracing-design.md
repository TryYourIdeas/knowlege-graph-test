# Langfuse tracing design

Status: proposed

## Purpose

The user wants to see what the model receives and returns. The application sends traces to a Langfuse server on the same computer.

## Approaches

| Subject | Options | Decision by the user |
|---|---|---|
| Langfuse source | Published images, a git submodule of the fork, or a build from the fork | Published images. The fork is the reference. |
| Instrumentation | Spans in the application code, or automatic instrumentation of the Anthropic SDK | Automatic instrumentation |
| Content | Full text, or metadata only | Full text |

A build from the fork is slow, and the fork has no changes of its own.

## Containers

`docker-compose.yml` gets a `langfuse` profile with the web, worker, PostgreSQL, ClickHouse, Redis and MinIO services.
The Langfuse images use release 4.106.0. The AI gateway is not included.

Only the web page has a port on the host: `127.0.0.1:3100`. Port 3000 is in use.
Passwords and keys come from `.env`. The first start makes the organization, the project, the API keys and the user.

## Traces

The package `@arizeai/openinference-instrumentation-anthropic` records each model call.
This includes the input, the output, the model and the token counts.
The Langfuse packages `@langfuse/otel` and `@langfuse/tracing` send the data.

Automatic instrumentation does not group calls. Thus, the application adds these spans:

| Trace | Content |
|---|---|
| `chat` | The question and the answer. The model calls and one `tool` span for each graph tool are below it. |
| `ingest-file` | The file path. One model call for each passage is below it. |

The domain code gets a `Tracer` port in `ports.ts`. The Langfuse adapter is in `server/infrastructure`.

## Behavior

- Tracing is on only if `LANGFUSE_BASE_URL`, `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` have values.
- If the Langfuse server does not respond, the application continues. It writes the error to the log.
- When the server stops, the application sends the remaining traces.

## Limits

- Traces keep document text. If you remove a file from the graph, its text stays in old traces.
- Langfuse does not know the cost of a local model.
- The six containers use much more memory than Neo4j.

## Verification

- Unit tests examine the spans with an exporter in memory.
- The end-to-end test runs with tracing off.
- A check with the real model and the real containers reads the two trace types through the Langfuse API.
