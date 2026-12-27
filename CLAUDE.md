# Knowledge graph chat

Documentation: [docs/index.md](docs/index.md). Keep it current. It obeys STE rules.

- Domain code in `server/domain` depends only on `server/domain/ports.ts`.
- Design tasks use the Stitch project "Knowledge Graph Chat".
- Integration and end-to-end tests use the database on port 7688 only. Port 7687 has the user's data.
