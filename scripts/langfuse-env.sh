#!/bin/sh
# Adds the Langfuse variables that .env does not have. It does not change existing lines.
set -eu
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "Make .env first: cp .env.example .env" >&2; exit 1; }
[ -z "$(tail -c1 .env)" ] || echo >> .env

add() {
  grep -q "^$1=" .env || { echo "$1=$2" >> .env; echo "added $1"; }
}

add LANGFUSE_BASE_URL http://127.0.0.1:7200
add LANGFUSE_PUBLIC_KEY "pk-lf-$(openssl rand -hex 16)"
add LANGFUSE_SECRET_KEY "sk-lf-$(openssl rand -hex 16)"
add LANGFUSE_USER_EMAIL admin@example.com
add LANGFUSE_USER_PASSWORD "$(openssl rand -hex 12)"
for name in SALT NEXTAUTH_SECRET POSTGRES_PASSWORD CLICKHOUSE_PASSWORD REDIS_PASSWORD MINIO_PASSWORD ENCRYPTION_KEY; do
  add "LANGFUSE_$name" "$(openssl rand -hex 32)"
done
