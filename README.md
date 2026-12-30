# Knowledge graph chat

Two Nuxt applications. The importer makes a Neo4j knowledge graph from your documents. The search application
answers questions from it with an agent on the Anthropic Messages API.

| Application | Where it operates | Address |
| --- | --- | --- |
| Importer | Your computer | `http://127.0.0.1:7110` |
| Search | A container | `http://127.0.0.1:7100` |

```bash
npm install
cp .env.example .env        # then set the values
scripts/langfuse-env.sh     # one time: adds the Langfuse keys to .env
docker compose up -d --build
npm run dev:importer
```

Refer to the [documentation](docs/index.md).
