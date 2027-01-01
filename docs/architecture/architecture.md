# Architecture

## Applications

The importer operates on the computer of the user, because it reads the paths of that computer.
The search application operates in a container. Both use the same Neo4j database and the same folder of file copies.

## Layers

| Directory | Contents |
| --- | --- |
| `packages/core` | Nuxt layer of the two applications: `ports.ts`, configuration, Neo4j, model client, tracing, file copies, file list |
| `apps/importer` | `domain`: ingestion, extraction, summary. `infrastructure`: the file system. Page and routes for import. |
| `apps/search` | `domain`: agent, grounding, failure report. `infrastructure`: Langfuse failures, reports. Page and routes for chat. |

Domain code depends only on domain code, on the interfaces in the `ports.ts` files and on the `shared` types.
Code that only one application uses is in that application. `packages/core` has the code for the two applications.
Code outside `packages/core` imports it with the alias `#core`.
`server/utils/container.ts` of each application connects the adapters to the domain.
Only `neo4jGraph.ts` contains Cypher queries. Only `llm.ts` creates the SDK client.
Only `tracing.ts` knows Langfuse. The domain records spans through the `Tracer` interface.

## File copies

The importer saves a copy of each file before the extraction. `originals.ts` does this.
The name of a copy is the SHA-256 hash of the file path. The importer deletes the copy when the file leaves the graph.
At each start, the importer makes the missing copies of files that did not change on the disk.
Both applications open a file from its copy. The search container can only read the folder.

## Data flow

Ingestion: directory, files, queue of `Pending` nodes, chunks, extraction by `LLM_INGEST_MODEL`, Neo4j.
One worker processes the queue. The importer starts it at the start of its server.
Between two files of a job, the worker waits `IMPORT_PAUSE_SECONDS`.
An adapter reports `Unavailable` if its service does not respond. Then the worker keeps the file and tries again.

Titles and topics: one call for each file to `LLM_INGEST_MODEL`, then `Topic` nodes in Neo4j.
At the start of the importer, a job does this for the files without a title.

The search page reads the file list each 10 seconds. If a file leaves the list or changes, it clears the chat.

Question: page, `POST /api/chat`, agent loop with `LLM_SEARCH_MODEL`, read-only tools, Neo4j.
The answer goes back as one JSON object on each line.

## Traces

`tracing.ts` records each model call with the OpenInference instrumentation of the Anthropic SDK.
The domain adds one `chat` span for each question and one `ingest-file` span for each file. Each graph tool gets a `tool` span.
`server/plugins/lifecycle.ts` of each application sends the remaining traces when the server stops.

## Server routes

| Route | Application | Function |
| --- | --- | --- |
| `POST /api/folders` | Importer | Start the ingestion of a directory |
| `GET /api/ingestion` | Importer | Read the progress |
| `POST /api/files/remove` | Importer | Remove files from the graph |
| `POST /api/chat` | Search | Ask a question |
| `GET /api/files` | Both | Read the file index |
| `GET /api/files/content` | Both | Open the copy of an indexed file |

## Agent

The agent has four tools: `search_entities`, `get_relationships`, `search_chunks` and `read_chunks`.
It makes a maximum of 10 model calls for each question.
The last call is a plain request without tools. It contains the conversation and all tool results, and tells the model to answer.
A second agent writes the failure reports. A timer starts it, and it reads Langfuse through the `FailureSource` port.
Both agents use the tool loop in `apps/search/domain/toolLoop.ts`.
A span that failed has the level `ERROR`. The report agent reads these spans, and its own model calls are not traced.
If the user selects files, each tool gives only data of these files. The queries apply this limit, not the model.

## Security

- The server accepts only requests with a local host name. A `POST` request must have a JSON content type.
- The importer can read each directory that the user enters. Do not put the applications on a network.
- The search container can read only the file copies. All host ports accept connections only from the same computer.
- The file copies contain the full content of the documents.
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
| 7100 | Search application |
| 7110 | Importer |
| 7150 | Search application in the end-to-end test |
| 7151 | Importer in the end-to-end test |
| 7160 | Stand-in LLM in the end-to-end test |
| 7200 | Langfuse web page |
| 7474 | Neo4j web page |
| 7475 | Neo4j database |
| 7476 | Neo4j test database |
