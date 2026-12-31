# Installation and operation

## Necessary items

- Node.js 22.18 or later
- Docker with Docker Compose
- An endpoint that supports the Anthropic Messages API with tool calls

## Installation

1. Install the packages: `npm install`.
2. Copy `.env.example` to `.env`.
3. Set the values in `.env`. Set `LLM_BASE_URL` without `/v1`.
4. Add the Langfuse keys to `.env`: `scripts/langfuse-env.sh`.
5. If `id -u` or `id -g` does not show 1000, set `APP_UID` and `APP_GID` in `.env`.
6. If `LLM_BASE_URL` uses `localhost`, set `SEARCH_LLM_BASE_URL` with `host.docker.internal`.

If you use `llama-server`, start it with the `--jinja` option. Tool calls need this option.
For the container, the model server must accept connections that do not come from `localhost`.

## Operation

The application has two parts. The importer adds and removes files. The search application answers questions.

1. Start the search application and its services: `docker compose up -d --build`.
2. Start the importer: `npm run dev:importer`.
3. Open the importer at `http://127.0.0.1:7110`.
4. Open the search application at `http://127.0.0.1:7100`.

The services start again after a restart of the computer. The importer does not. Start it when you want to add files.
To stop the services, do this command: `docker compose stop`.

To start the search application without a container, stop the `search` service first. Then do `npm run dev:search`.

## File copies

The importer keeps a copy of each file in `data/originals`. The search application opens files from these copies.
Thus you can open a file when the importer is stopped. `ORIGINALS_DIR` in `.env` changes the folder.
After a change, do `docker compose up -d` again. Only your user can read the copies.

For files that you imported before, the importer makes the copies at its next start.
It cannot make a copy of a file that changed. Add the directory again for that file.
It cannot make a copy of a file that is gone from the disk. If you add its directory again, the file leaves the graph.

> **CAUTION:** THE FOLDER KEEPS THE FULL CONTENT OF YOUR DOCUMENTS. PROTECT IT AS YOU PROTECT THE DOCUMENTS.

## Add documents

Do these steps in the importer.

1. Enter the absolute path of a directory.
2. To add only the files that are directly in the directory, clear **Include subfolders**.
3. Select **Add folder**.
4. Wait until the progress bar goes away.

You can add more directories while the progress bar is visible. Their files go to the end of the queue.
If you restart the importer, the import continues. A file that was in progress starts again.
If the model endpoint or Neo4j does not respond, the files stay in the queue. The application tries again after 60 seconds.
You cannot remove a file or a directory from the queue.

The importer waits 60 seconds between two files. The line below the progress bar shows this pause.
To change the time, set `IMPORT_PAUSE_SECONDS` in `.env`, then restart the importer. The value 0 stops the pause.
While files are in the queue, you cannot remove files. The pause makes this time longer.

The line below the progress bar shows the current file and step. During extraction, it also shows the number of completed passages.

The application reads `.md`, `.txt` and `.pdf` files with text, with a maximum of 20 MB each.
If you add the same directory again, the importer reads only new and changed files.
It also removes files that are not on the disk.
If **Include subfolders** is clear, the importer does not change the files of subfolders.
The application always ignores hidden directories and `node_modules`.

A file with the status `failed` supplies no answers. Add the directory again to process it again.
If content leaves the graph, the search page clears the conversation in 10 seconds or less.

## The file list

The list shows the title and the status of each file.

- To find files, type text in **Filter by title or topic**. The list shows the files that have the text in the title or in a topic.
- Files that the filter hides stay selected. The check box in the header changes only the files that you see.
- To see the file, folder, topics and date, put the pointer or the keyboard focus on a title.
- To open the file in a new tab, select its title.

The model writes the title and a maximum of 5 topics from the start of the file.
For files that you added before this function, the importer writes them at its next start.
While it does this, you cannot remove files.

## Remove files

Do these steps in the importer.

> **CAUTION:** REMOVAL DELETES THE DATA OF THE SELECTED FILES FROM THE GRAPH. TO GET THE DATA BACK, ADD THE DIRECTORY AGAIN.

1. Select the files in the table.
2. Select **Remove selected**.
3. Select **OK** to agree.

The files on the disk do not change. The importer deletes their copies. The search page clears the conversation.

## Ask questions

Do these steps in the search application.

1. Enter the question and select **Send**.
2. Open an item below **Sources** to read the passage.

The label **not grounded** shows that the answer has no valid citation.

## Limit the chat to some files

1. Select the files in the table.
2. Enter the question and select **Send**.

The line above the question box shows the number of selected files. The answers then use only the passages of these files.
If no file is selected, the chat uses all files. Each question shows the number of files that it used.
The model gets only the earlier questions and answers that used the same files.

## Read the failure reports

The reports need Langfuse. Each hour, the application writes a report to `docs/feedback/failures` if there are failures.
The search application writes the reports. The first report starts when it starts. To change the interval, set `FAILURE_REPORT_MINUTES` in `.env`.

## See the graph

Open `http://127.0.0.1:7474` and sign in with the values of `NEO4J_USER` and `NEO4J_PASSWORD`.

The database keeps the first password that it gets. A change of `.env` does not change it.

## Traces in Langfuse

Langfuse shows what the model receives and returns. It starts with the other services.

1. Open `http://127.0.0.1:7200`.
2. Sign in with the values of `LANGFUSE_USER_EMAIL` and `LANGFUSE_USER_PASSWORD`.

To stop the traces, delete the value of `LANGFUSE_SECRET_KEY`. Then start the applications again.

> **CAUTION:** TRACES KEEP DOCUMENT TEXT. REMOVAL OF A FILE FROM THE GRAPH DOES NOT DELETE ITS TEXT FROM OLD TRACES.

## Tests

| Command | Function |
| --- | --- |
| `npm test` | Unit and component tests |
| `docker compose --profile test up -d --wait neo4j-test` | Start the test database |
| `npm run test:integration` | Tests of the Neo4j queries |
| `npx playwright install chromium` | Install the test browser |
| `npm run test:e2e` | Full flow of the two applications with a stand-in LLM |
| `npm run typecheck` | Examine the types |

The integration and end-to-end tests delete all data in the test database only.
