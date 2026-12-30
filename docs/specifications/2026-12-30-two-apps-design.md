# Design: importer application and search application

Status: approved on 2026-12-30.

## Purpose

The application becomes two applications. The importer operates on the computer of the user. Thus it can read
each absolute path. The search application operates in a container. `docker compose up` starts it with the
services that it needs.

## Goals

- The command `docker compose up -d` starts the search application, Neo4j and Langfuse.
- The importer adds directories by absolute path, as the application does now.
- The title of a file opens the file in the search application, also when the importer is stopped.
- Shared code is in one place only.
- The data that is in Neo4j stays valid. It is not necessary to import the files again.

## Not goals

- A change of the graph model, the agent or the extraction.
- Access from other computers.
- A model server in Docker.

## Approaches

| Approach | Result | Disadvantage |
| --- | --- | --- |
| Two applications and a shared package | Each application has only its own code. | Most files move. |
| One application with a mode setting | Small change. | The container has the import code. Each function must examine the mode. |
| Two separate projects | Each project is easy to read. | Duplicated graph code, which can become different. |

The user selected two applications and a shared package.

For the file copies, the user selected this: the importer saves a copy of each file where the search
application can read it. The other choices were a link to the importer and a view of the extracted text.

## Layout

The repository uses npm workspaces. It has one `package-lock.json` and one `.env` file.

```
apps/importer/   import page and routes           computer of the user, port 7110
apps/search/     chat page and routes             container, port 7100
packages/core/   domain, adapters, shared types, shared page parts
```

`packages/core` is a Nuxt layer. Both applications use it. The rule for the domain code does not change:
it depends only on `ports.ts`.

| Function | Importer | Search application |
| --- | --- | --- |
| Add a directory, show the progress | Yes | No |
| Remove files | Yes | No |
| File list with filter | Yes | Yes |
| Open a file | Yes | Yes |
| Select files and ask questions | No | Yes |
| Titles and topics | Yes | Shows them |
| Failure reports | No | Yes |
| Traces | Import | Questions |

## File copies

- The folder is `data/originals`. `ORIGINALS_DIR` in `.env` changes the folder. Git ignores the folder.
- The name of a copy is the SHA-256 hash of the file path. Thus a path has one copy, and no document
  text is in a file name.
- The importer writes the copy before the extraction. A file that fails also has a copy.
- The importer deletes the copy when the file leaves the graph.
- At each start, the importer makes the missing copies. It does this only if the file on the disk did not change.
  A failed file gets a copy if it is on the disk.
- Both applications open a file from the copy, and only if the file is in the file index.
- If there is no copy, the application shows "The file is not available".
- The domain uses the copies through a new interface, `OriginalStore`, in `ports.ts`.
- The container reads the folder. It cannot write to it.

> **CAUTION:** THE FOLDER KEEPS THE FULL CONTENT OF YOUR DOCUMENTS. PROTECT IT AS YOU PROTECT THE DOCUMENTS.

## Search page

The search page has the file list at the left and the chat at the right. It has no directory form and no
button to remove files.

The page reads the file list at the start, when the window gets the focus, and each 10 seconds. If a file
leaves the list or has a new import date, the page clears the conversation.

The importer page has the directory form, the progress and the file list with the removal button.

The two layouts are made first in the Stitch project "Knowledge Graph Chat".

## Containers

| Service | Starts with `docker compose up` | Host port |
| --- | --- | --- |
| `search` | Yes | 7100 |
| `neo4j` | Yes | 7474, 7475 |
| Langfuse services | Yes | 7200 |
| `neo4j-test` | No, only with the `test` profile | 7476 |

- All host ports accept connections only from the same computer.
- `search` and `neo4j` start again after a restart of the computer, unless you stopped them.
- `search` waits until Neo4j is healthy.
- In the container, the search application uses `bolt://neo4j:7687` and `http://langfuse-web:3000`.
- The container writes the failure reports to `docs/feedback/failures`, with your user identifier.
- Langfuse needs its keys in `.env`. Do `scripts/langfuse-env.sh` one time before the first start.

The model server stays outside Docker. In the container, `localhost` is not your computer. If `LLM_BASE_URL`
uses `localhost`, set `SEARCH_LLM_BASE_URL` with `host.docker.internal`. The model server must then accept
connections from the container.

## Commands

| Command | Function |
| --- | --- |
| `docker compose up -d --build` | Build and start the search application and its services |
| `npm run dev:importer` | Start the importer |
| `npm run dev:search` | Start the search application without a container. Stop the `search` container first. |

## Tests

- The unit, component and integration tests move with their code.
- New tests examine the copies: write, delete, missing copies and a file that is not in the index.
- New component tests examine each page, also for accessibility.
- The end-to-end test starts the importer on port 7151 and the search application on port 7150.
  It imports a file, asks a question and opens the file.
- A check of the container: `docker compose up`, then a question and a file in the search page.

## Documents to change

`README.md`, `CLAUDE.md`, the architecture document and the user guide.
