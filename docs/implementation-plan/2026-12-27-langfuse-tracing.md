# Langfuse tracing implementation plan

Design: [Langfuse tracing](../specifications/2026-12-27-langfuse-tracing-design.md)

| Task | Result | Check |
|---|---|---|
| 1 | `Tracer` interface in `ports.ts`, spans in the agent and in ingestion | `agent.test.ts`, `ingestion.test.ts` |
| 2 | `tracing.ts`, configuration and the server plugin | `tracing.test.ts`, `config.test.ts` |
| 3 | Langfuse services in `docker-compose.yml` and `scripts/langfuse-env.sh` | The containers are healthy |
| 4 | Check with the real model: read both trace types through the Langfuse API | Traces have nested model calls |
