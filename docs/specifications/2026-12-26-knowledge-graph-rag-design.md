# Design: agentic RAG with a knowledge graph

Status: approved.

## Purpose

A small Nuxt application reads the documents in a directory that the user gives.
It makes a knowledge graph from the documents. The user asks questions in a chat
window. An agent answers from the data in the graph.

## Scope

In scope:

- One user on one computer.
- The user adds one directory at a time. Each directory adds to the same graph.
- An index of the added files. The user can select files and remove them from the graph.
- Files of type `.md`, `.txt` and `.pdf` that contain text. Subdirectories are included.

Not in scope:

- Scanned PDF files (OCR) and `.docx` files.
- Login and user accounts.
- Embeddings and vector search.
- A graph editor or a graph drawing in the application. Neo4j Browser shows the graph.

## Options for the graph storage

| Option | Advantage | Disadvantage |
| --- | --- | --- |
| Memory and a JSON file | No installation | Limited size |
| Neo4j in Docker | Graph queries and a visual browser | One container |
| SQLite | One file | Graph traversal in SQL |

The user selected Neo4j in Docker.

## Configuration

The application reads all settings from the `.env` file. The repository contains
`.env.example` without secrets. Git ignores `.env`.

| Variable | Function |
| --- | --- |
| `LLM_BASE_URL` | Address of an endpoint that supports the Anthropic Messages API, without `/v1` |
| `LLM_API_KEY` | API key for the endpoint |
| `LLM_INGEST_MODEL` | Model that extracts the graph. Example: `claude-haiku-5-5` |
| `LLM_SEARCH_MODEL` | Model that runs the agent. Example: `claude-sonnet-5-6` |
| `NEO4J_URI` | Address of the database |
| `NEO4J_USER` | Database user |
| `NEO4J_PASSWORD` | Database password. Docker Compose reads the same value. |

The application stops with a clear message if a necessary variable is missing.

The application uses `@anthropic-ai/sdk`. It sends only basic Messages API
features: messages, system prompt, tools and streaming. Thus other compatible
endpoints can work. An endpoint that supports only the OpenAI API does not work.

## Components

| Component | Function |
| --- | --- |
| Web page (Vue) | Directory input, ingestion progress, file index and chat window |
| Server routes (Nitro) | Start the ingestion, list and remove files, stream the chat answer |
| Ingestion | Reads files, divides the text, extracts data and writes the graph |
| Agent | Runs the tool loop with the search model |
| Graph repository | The only component that contains Cypher queries |
| LLM client | The only component that creates the SDK client |

All code is TypeScript. The server code keeps the domain rules apart from Neo4j
and the SDK. Unit tests can then use replacements for the two.

## Graph model

| Item | Properties |
| --- | --- |
| `Document` node | path (unique), directory, content hash, date, status, error message |
| `Chunk` node | text, position, page number for PDF files |
| `Entity` node | name, normalized name, type |
| `Document` to `Chunk` | `HAS_CHUNK` |
| `Chunk` to `Entity` | `MENTIONS` with a short description from that chunk |
| `Entity` to `Entity` | `RELATES_TO` with relation type, description and source chunk |

Entities with the same normalized name and the same type become one node. This
rule does not find two different names for the same thing.

## Ingestion

1. The user enters the path of a directory on the server. The check box **Include subfolders** is set at the start.
   Without it, the application reads only the files directly in the directory and keeps the files of subfolders.
2. The application finds the supported files and calculates a hash for each file.
3. It does not process files that did not change.
4. For each changed file, it removes the old data and divides the text into chunks.
5. The ingestion model returns entities and relationships through a tool call.
6. The application validates the data with a schema. If the data is not valid, it tries one more time.
   A passage that gives no valid data stays searchable. If all passages of a file fail, the file fails.
7. It writes the data to Neo4j.
8. The page shows the progress and the files that failed. A failed file has no content in the graph.
   Below the progress bar, the page shows the current file and step: read, extract or save.
   During extraction, it also shows the number of completed passages and the total.
9. If content leaves the graph, the page clears the conversation.

A new directory does not remove data from other directories. Entities from all
directories connect when their names and types are the same.

If the user adds the same directory again, the application processes new and
changed files. It removes files that are not on the disk. A file that is in two
added directories has only one entry, because the path is unique.

## File index

The `Document` nodes are the index of the added files. The page shows them in a
table with path, directory, date and status.

1. The user selects one or more files.
2. The page asks for confirmation.
3. The application removes the `Document` nodes, their chunks and the relationships from those chunks.
4. It removes entities that no chunk mentions.

The data of other files stays. The files on the disk do not change. If the user
adds the directory again, the application adds the removed files again.

The application runs one ingestion or removal at a time.

## Agent

The agent has these tools. All tools only read data.

| Tool | Result |
| --- | --- |
| `search_entities` | Entities that match the search words |
| `get_relationships` | Relationships of one entity, with source chunk identifiers |
| `search_chunks` | Chunks that match the search words |
| `read_chunks` | Text of the chunks with the given identifiers |

The model does not write Cypher queries. Each tool uses a fixed query with parameters.

The loop stops after a maximum of 10 model calls.

## Grounding

- The system prompt tells the agent to use only data from the tools.
- Each statement in the answer has a citation to a chunk.
- The server removes a citation if no tool returned that chunk.
- If an answer has no valid citation, the page shows a "not grounded" label.
- If the graph has no answer, the agent says this.

These controls show the sources. They do not prove that each statement is correct.

## Chat

The server streams the answer to the page. The page shows the tool steps, the
answer and the source passages. The browser keeps the conversation. A page reload
removes it.

## Security

- The application listens only on the local computer.
- The server reads any directory that the user enters. Do not put the application on a network.
- Document text is not trusted. The agent cannot write data or run commands.
- The text of the documents goes to the LLM endpoint.

## Tests

- Vitest for domain rules, ingestion and the agent loop, with a replacement LLM client.
- Testing Library for the Vue components and their accessibility.
- One integration test with a real Neo4j container.
- A Playwright script for ingestion, question, file removal and the same question again.
- One manual check with the real endpoint from `.env`.

## Documentation

The `docs` directory contains `domain`, `architecture`, `specifications`,
`implementation-plan` and `user-guides`. Each has an `index.md` file. `CLAUDE.md`
refers to `docs/index.md`. The text obeys STE rules.

## Decisions left to the implementation

- Versions of Nuxt, the SDK and the Neo4j image.
- Chunk size and prompt text.
- Screen layout. The Stitch server is the tool for this design.
