# The search application. The importer runs on the host, because it reads paths of the host.
FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/importer/package.json apps/importer/
COPY apps/search/package.json apps/search/
COPY packages/core/package.json packages/core/
RUN npm ci
COPY . .
RUN npx nuxt build apps/search

FROM node:26-slim
WORKDIR /app
COPY --from=build /app/apps/search/.output ./.output
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
