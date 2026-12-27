# Architecture

## Layers

| Directory | Contents |
| --- | --- |
| `server/domain` | Ingestion, extraction, agent and grounding. It depends only on the interfaces in `ports.ts`. |
| `server/infrastructure` | Neo4j, the Anthropic SDK, the file system and the configuration |
| `server/api` | Thin routes that examine input and call the domain |
| `server/utils` | `container.ts` connects the adapters to the domain |
| `app` | Page, components and composables |
| `shared` | Types that the page and the server use |

Only `neo4jGraph.ts` contains Cypher queries. Only `llm.ts` creates the SDK client.
Only `tracing.ts` knows Langfuse. The domain records spans through the `Tracer` interface.

## Data flow

Ingestion: directory, files, queue of `Pending` nodes, chunks, extraction by `LLM_INGEST_MODEL`, Neo4j.
One worker processes the queue. `server/plugins/lifecycle.ts` starts it at the start of the server.
An adapter reports `Unavailable` if its service does not respond. Then the worker keeps the file and tries again.

Titles and topics: one call for each file to `LLM_INGEST_MODEL`, then `Topic` nodes in Neo4j.
At the first request after a start, a job does this for the files without a title.

Question: page, `POST /api/chat`, agent loop with `LLM_SEARCH_MODEL`, read-only tools, Neo4j.
The answer goes back as one JSON object on each line.

## Traces

`tracing.ts` records each model call with the OpenInference instrumentation of the Anthropic SDK.
The domain adds one `chat` span for each question and one `ingest-file` span for each file. Each graph tool gets a `tool` span.
`server/plugins/lifecycle.ts` sends the remaining traces when the server stops.

## Server routes

| Route | Function |
| --- | --- |
| `POST /api/folders` | Start the ingestion of a directory |
| `GET /api/ingestion` | Read the progress |
| `GET /api/files` | Read the file index |
| `GET /api/files/content` | Open an indexed file |
| `POST /api/files/remove` | Remove files from the graph |
| `POST /api/chat` | Ask a question |

## Agent

The agent has four tools: `search_entities`, `get_relationships`, `search_chunks` and `read_chunks`.
It makes a maximum of 10 model calls for each question.
The last call is a plain request without tools. It contains the conversation and all tool results, and tells the model to answer.
A second agent writes the failure reports. A timer starts it, and it reads Langfuse through the `FailureSource` port.
Both agents use the tool loop in `server/domain/toolLoop.ts`.
A span that failed has the level `ERROR`. The report agent reads these spans, and its own model calls are not traced.
If the user selects files, each tool gives only data of these files. The queries apply this limit, not the model.

## Security

- The server accepts only requests with a local host name. A `POST` request must have a JSON content type.
- The server can read each directory that the user enters. Do not put the application on a network.
- The model cannot write data or run commands.
- The application sends document text to the LLM endpoint.
- If tracing is on, the application also sends questions, answers and document text to `LANGFUSE_BASE_URL`.

## Limits

- Citations show the sources. They do not prove that a statement is correct.
- Two different names for the same thing become two entities.
- The application sends no `thinking`, `effort` or fallback settings, because compatible endpoints can reject them.

## Ports

All host ports are in the range 7000-7500. This prevents a conflict with other projects.

| Port | Use |
|---|---|
| 7000 | Free for a local LLM server |
| 7100 | Application |
| 7150 | Application in the end-to-end test |
| 7160 | Stand-in LLM in the end-to-end test |
| 7200 | Langfuse web page |
| 7474 | Neo4j web page |
| 7475 | Neo4j database |
| 7476 | Neo4j test database |
