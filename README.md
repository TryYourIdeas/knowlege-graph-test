# Knowledge graph chat

A Nuxt application that makes a Neo4j knowledge graph from your documents and answers questions from it
with an agent on the Anthropic Messages API.

```bash
npm install
cp .env.example .env   # then set the values
docker compose up -d neo4j
npm run dev
# Optional traces: scripts/langfuse-env.sh && docker compose --profile langfuse up -d --wait
```

Refer to the [documentation](docs/index.md).
