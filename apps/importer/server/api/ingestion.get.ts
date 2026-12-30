export default defineEventHandler(async () => (await useContainer()).ingestion.state())
