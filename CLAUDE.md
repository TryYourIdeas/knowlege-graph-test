# Knowledge graph chat

Documentation: [docs/index.md](docs/index.md). Keep it current. It obeys STE rules.

- Two applications, `apps/importer` and `apps/search`, share the layer `packages/core`.
- Domain code (`packages/core/domain`, `apps/*/domain`) depends only on domain code, the `ports.ts` files and the `shared` types. An application keeps what only it uses.
- Design tasks use the Stitch project "Knowledge Graph Chat".
- Integration and end-to-end tests use the database on port 7476 only. Port 7475 has the user's data.
- All host ports of this project are in the range 7000-7500. Port 7000 is free for a local LLM server.
