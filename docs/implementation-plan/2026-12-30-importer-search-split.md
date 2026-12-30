# Importer and search applications: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Divide the application into an importer on the host and a search application in Docker.

**Architecture:** npm workspaces with `apps/importer`, `apps/search` and the Nuxt layer `packages/core`.
The importer saves a copy of each file. Both applications open files from these copies.

**Tech stack:** Nuxt 4, Vue 3, TypeScript, Neo4j 5.26, Vitest, Testing Library, Playwright, Docker Compose.

**Spec:** [Design](../specifications/2026-12-30-two-apps-design.md)

## Global constraints

- Branch `feat/split-importer-search`. No commit to `main`.
- Ports: importer 7110, search 7100, end-to-end 7151 and 7150. All host ports bind to `127.0.0.1`.
- Domain code depends only on `packages/core/domain/ports.ts` and other domain code.
- Automated tests use the database on port 7476 only.
- One `.env` file and one `package-lock.json`, at the root.
- Code in a shared folder or in an application imports the core with the alias `#core` (`packages/core`).
- Use `git mv` for each file that moves.
- After each task, `npm test` and `npm run typecheck` pass.

## Review focus

1. The copy folder is absent or read-only: the file fails with the reason, and the worker continues (task 3).
2. A removal occurs while the importer makes missing copies: no copy stays for a removed file (task 3).
3. The search page cannot read the file list: it keeps the list and the conversation, and shows the error (task 5).
4. Docker makes `data/originals` as `root` and the importer cannot write: the folder is in Git (task 6).
5. A file changed on the disk after the import: no copy is made until the next import (task 3).

## Where the code goes

| Now | New location |
| --- | --- |
| `server/domain/{ports,view,text,structured,toolLoop}.ts` | `packages/core/domain/` |
| `server/domain/{ingestion,jobs,extraction,summary}.ts` | `apps/importer/domain/` |
| `server/domain/{agent,grounding,failureReport}.ts` | `apps/search/domain/` |
| `server/infrastructure/{config,neo4jGraph,llm,tracing,unavailable}.ts` | `packages/core/infrastructure/` |
| `server/infrastructure/files.ts` | `apps/importer/infrastructure/` |
| `server/infrastructure/{langfuseFailures,reportStore,schedule}.ts` | `apps/search/infrastructure/` |
| `server/middleware`, `server/utils/isAllowed.ts`, `server/api/files.get.ts`, `server/api/files/content.get.ts` | `packages/core/server/` |
| `server/api/{folders.post,ingestion.get}.ts`, `server/api/files/remove.post.ts`, `server/utils/errors.ts` | `apps/importer/server/` |
| `server/api/chat.post.ts`, `server/utils/reports.ts` | `apps/search/server/` |
| `server/plugins/lifecycle.ts`, `server/utils/container.ts` | one of each in each application |
| `shared/types.ts` | `packages/core/shared/` |
| `app/components/FileIndex.vue`, `app/composables/request.ts`, `app/assets/main.css` | `packages/core/app/` |
| `FolderForm.vue`, `useFiles.ts` | `apps/importer/app/` |
| `ChatPanel.vue`, `useChat.ts` | `apps/search/app/` |

---

### Task 1: Workspaces and the shared layer

The full current application moves to `apps/search`. Task 2 then takes the import code out.

**Files:**
- Create: `packages/core/{package.json,nuxt.config.ts}`, `apps/search/{package.json,nuxt.config.ts}`
- Move: the "shared" rows of the table to `packages/core`, all other code to `apps/search`
- Modify: `package.json`, `vitest.config.ts`, `tsconfig.json`, `.gitignore`, imports in `tests/**`

**Interfaces:**
- Produces: workspaces `@kg/core`, `@kg/search`. Nuxt `extends: ['../../packages/core']`. Alias `#core` in the layer and in all Vitest projects.
- Produces: root scripts `dev:search` (`nuxt dev apps/search --host 127.0.0.1 --port 7100 --dotenv ../../.env`), `build`, `start:search` (`HOST=127.0.0.1 PORT=7100 node --env-file=.env apps/search/.output/server/index.mjs`), `typecheck` (all workspaces).
- Note: routes in the layer use `useContainer()` from the `server/utils` of each application.

- [ ] Add the workspaces, the two `package.json` files and the two Nuxt configurations.
- [ ] Move the files with `git mv` and correct the imports.
- [ ] Run `npm install`, `npm test`, `npm run typecheck` and `npm run build`. All pass, with the same number of tests as before.
- [ ] Start `npm run dev:search`. Make sure that `GET /api/files` answers and that the server reads `.env`.
- [ ] Commit: `refactor: use npm workspaces and a shared layer`.

### Task 2: The importer application

**Files:**
- Create: `apps/importer/{package.json,nuxt.config.ts,app/app.vue}`, `apps/importer/server/{utils/container.ts,plugins/lifecycle.ts}`
- Move: the importer rows of the table
- Modify: `apps/search/server/{utils/container.ts,plugins/lifecycle.ts}`, `apps/search/app/app.vue`, root `package.json`
- Test: `tests/components/FileIndex.test.ts`

**Interfaces:**
- Produces: `useContainer()` in the importer gives `{ config, graph, files, ingestion, tracer }`. In search it gives `{ config, graph, llm, tracer }`.
- Produces: `FileIndex` props `{ files: FileEntry[]; busy?: boolean; remove?: (paths: string[]) => Promise<boolean> }`. Without `remove`, there is no removal button.
- Produces: scripts `dev:importer` and `start:importer`, port 7110.

- [ ] Write the test `without a removal function there is no removal button`: `queryByRole('button', { name: 'Remove selected' })` is `null`. Run it. It fails.
- [ ] Make `remove` optional. The test passes.
- [ ] Move the importer code. The importer page has `FolderForm` and `FileIndex` with `remove`. The search page has `FileIndex` without `remove`, and `ChatPanel`.
- [ ] Run `npm test`, `npm run typecheck` and `npm run build`. All pass.
- [ ] Make sure that the search build has no `ingestion` code: `grep -r "createIngestionService" apps/search/.output` finds nothing.
- [ ] Commit: `refactor: move the import functions to the importer application`.

### Task 3: File copies

**Files:**
- Create: `packages/core/infrastructure/originals.ts`, `tests/unit/originals.test.ts`, `data/originals/.gitkeep`
- Modify: `packages/core/domain/{ports,view}.ts`, `packages/core/infrastructure/config.ts`, `apps/importer/domain/ingestion.ts`, `apps/importer/infrastructure/files.ts`, both containers, `content.get.ts`, `.env.example`, `.gitignore`
- Test: `tests/unit/{ingestion,view,files,config}.test.ts`

**Interfaces:**

```ts
export interface OriginalStore {
  save(path: string, bytes: Uint8Array): Promise<void>
  read(path: string): Promise<Buffer>
  has(path: string): Promise<boolean>
  remove(paths: string[]): Promise<void>
}
export function createOriginalStore(dir: string): OriginalStore   // copy name: SHA-256 hex of the path
export function openDocument(graph: GraphRepository, originals: OriginalStore, path: string)
// FileSource gets: hash(path: string): Promise<string>   (the same value as in `scan`)
// Config gets: originalsDir: string   (ORIGINALS_DIR, default 'data/originals')
// Ingestion deps get: originals: OriginalStore. The service gets: backfill(): Promise<void>
```

- [ ] Write the store tests: `save then read gives the same bytes`, `the copy name has 64 hex characters`, `save makes the folder`, `remove of an absent copy does not fail`. Run them. They fail.
- [ ] Write `createOriginalStore`. The tests pass.
- [ ] Change the `openDocument` tests to use an `OriginalStore`. A path that is not in the index must not be read.
- [ ] Write the ingestion tests. Run them. They fail.
  - `saves the copy before the extraction` (the order of the calls)
  - `a file that fails has a copy`
  - `if the copy cannot be saved, the file is failed and the next file is imported`
  - `remove, and a file that is gone from the disk, delete the copy`
  - `backfill saves a copy of an indexed file with the same hash`
  - `backfill does not save a copy of a changed file`
  - `backfill saves a copy of a failed file that is on the disk`
  - `backfill does not save a copy of a file that was removed during the backfill`
- [ ] Implement. Save inside the `try` of `indexFile`, with `files.original(path)`. `backfill` uses the mutex for each file and ignores a file that it cannot read, with a log line.
- [ ] Call `backfill()` in the importer container without a wait, and log its error.
- [ ] Run `npm test` and `npm run typecheck`. All pass.
- [ ] Commit: `feat: save a copy of each imported file and open files from the copies`.

### Task 4: Page designs

**Files:**
- Modify: `docs/specifications/index.md`
- Create: `docs/specifications/importer-page.png`, `docs/specifications/search-page.png`

- [ ] In the Stitch project "Knowledge Graph Chat", make one screen for the importer and one for the search application, from the current design.
- [ ] Show the two screens to the user. Do not continue with the page layout until the user agrees.
- [ ] Save the pictures, add them to the index, and commit: `docs: page designs for the two applications`.

### Task 5: The two pages

**Files:**
- Create: `apps/search/app/composables/useLibrary.ts`, `tests/components/{useLibrary,ImporterApp,SearchApp}.test.ts`
- Modify: both `app.vue`, `packages/core/app/assets/main.css`, `packages/core/app/components/FileIndex.vue`

**Interfaces:**
- Produces: `useLibrary(): { files: Ref<FileEntry[]>; error: Ref<string>; resetKey: Ref<number>; refresh(): Promise<void>; start(): () => void }`. `start` reads now, on window focus and each 10 000 ms, and returns a stop function.

- [ ] Write the tests with fake timers. Run them. They fail.
  - `reads again after 10 seconds and on focus`
  - `resetKey increases when a file leaves the list`
  - `resetKey increases when a file has a new addedAt`
  - `resetKey does not change when a file is added`
  - `a failed read keeps the files and resetKey, and sets error`
- [ ] Write `useLibrary`. The tests pass.
- [ ] Write one test for each page: the landmarks and headings, the controls of the spec, and no `axe-core` violation.
- [ ] Make the layouts of task 4. Run `npm test` and `npm run typecheck`. All pass.
- [ ] Commit: `feat: separate pages for import and search`.

### Task 6: The container

**Files:**
- Create: `Dockerfile`, `.dockerignore`
- Modify: `docker-compose.yml`, `.env.example`, `scripts/langfuse-env.sh` (only if a variable is absent)

**Values:**
- `Dockerfile`: build stage with `npm ci` and the search build. The last stage has only `apps/search/.output`, on `node:26-slim`, with `HOST=0.0.0.0` and `PORT=3000`.
- Service `search`: `ports: 127.0.0.1:7100:3000`, `env_file: .env`, `restart: unless-stopped`, `user: ${APP_UID:-1000}:${APP_GID:-1000}`, `depends_on` `neo4j` healthy.
- Environment: `NEO4J_URI=bolt://neo4j:7687`, `LLM_BASE_URL=${SEARCH_LLM_BASE_URL:-${LLM_BASE_URL}}`, `LANGFUSE_BASE_URL=${LANGFUSE_SECRET_KEY:+http://langfuse-web:3000}`, `ORIGINALS_DIR=/data/originals`, `FAILURE_REPORT_DIR=/data/failures`.
- Volumes: `./data/originals:/data/originals:ro`, `./docs/feedback/failures:/data/failures`.
- `extra_hosts: host.docker.internal:host-gateway`.
- `neo4j`: `restart: unless-stopped`. Langfuse services: no `profiles`. `neo4j-test`: keeps `test`.
- `.dockerignore`: `.env`, `data`, `docs`, `node_modules`, `**/.nuxt`, `**/.output`, `.git`.

- [ ] Make the files. `docker compose config --services` shows `search`, `neo4j` and the Langfuse services, not `neo4j-test`.
- [ ] Run `docker compose build search`. It builds.
- [ ] Run the image on a free port against `neo4j-test`. `GET /api/files` answers `200`. Stop this container.
- [ ] Commit: `config: run the search application and its services with docker compose`.

### Task 7: End-to-end test

**Files:**
- Modify: `playwright.config.ts`, `tests/e2e/flow.spec.ts`

- [ ] Start two web servers: importer 7151, search 7150, with `ORIGINALS_DIR` in a temporary folder and the database on port 7476.
- [ ] Change the flow: add two folders in the importer. In search, open a file, ask, and limit the chat. Remove a file in the importer. The search page then clears the conversation.
- [ ] Add a step: delete the file on the disk, then open its title in search. The copy opens.
- [ ] Run `docker compose --profile test up -d --wait neo4j-test`, `npm run test:integration` and `npm run test:e2e`. All pass.
- [ ] Commit: `refactor: end-to-end test with the two applications`.

### Task 8: Documents and check of the full stack

**Files:**
- Modify: `README.md`, `CLAUDE.md` (domain rule), `docs/architecture/architecture.md`, `docs/user-guides/user-guide.md`, the spec (status)

- [ ] Update the documents to STE rules. Include `APP_UID`, `SEARCH_LLM_BASE_URL` and the CAUTION about `data/originals`.
- [ ] Ask the user before this step, because it makes the `neo4j` container again and reads the user's data: `docker compose up -d --build`.
- [ ] Start the importer. Make sure that the missing copies are in `data/originals`.
- [ ] In the search page, ask a question and open a file.
- [ ] Commit: `docs: importer and search applications`. Push the branch.
