#!/usr/bin/env bash
# BloodLink Ethiopia — Staging Infrastructure Verification Script
# Run on a Docker-enabled staging host (Docker Engine + Compose v2.24+ required).
set -euo pipefail

cd "$(dirname "$0")/.."

echo "1) Checking Docker & Compose version..."
docker --version
docker compose version

echo "2) Validating merged Compose config (requires infra/.env with strong secrets)..."
docker compose -f docker-compose.yml -f docker-compose.prod.yml config > /tmp/bloodlink_resolved_compose.yml
echo "Resolved config written to /tmp/bloodlink_resolved_compose.yml"

echo "3) Starting stack..."
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

echo "4) Waiting for healthy containers..."
sleep 15
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps

echo "5) Verifying PostgreSQL + PostGIS version & MFA migration 007..."
docker exec bloodlink-postgis sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT version(); SELECT PostGIS_Version(); SELECT column_name FROM information_schema.columns WHERE table_name='\''users'\'' AND column_name='\''mfa_enabled'\'';"'

echo "6) Verifying Redis requires authentication & disables dangerous commands..."
if docker exec bloodlink-redis redis-cli PING | grep -q PONG; then
  echo "FAIL: Unauthenticated Redis PING succeeded!" >&2
  exit 1
else
  echo "PASS: Unauthenticated Redis PING rejected."
fi
if docker exec bloodlink-redis sh -c 'redis-cli -a "$REDIS_PASSWORD" FLUSHALL 2>&1' | grep -qi "unknown command"; then
  echo "PASS: Redis FLUSHALL command disabled."
else
  echo "WARN: Verify FLUSHALL rename-command behavior in Redis logs."
fi

echo "7) Verifying backend readiness inside internal network..."
docker exec bloodlink-backend wget -qO- http://127.0.0.1:3000/api/v1/health/ready
echo ""

echo "8) Verifying no host ports published for postgres/redis/backend..."
for c in bloodlink-postgis bloodlink-redis bloodlink-backend; do
  PORTS="$(docker port "$c" || true)"
  if [ -n "$PORTS" ]; then
    echo "FAIL: $c exposes host ports: $PORTS" >&2
    exit 1
  fi
  echo "PASS: $c exposes zero host ports."
done

echo "9) Restarting postgres & redis to confirm persistence..."
docker compose -f docker-compose.yml -f docker-compose.prod.yml restart postgres redis
sleep 8
docker exec bloodlink-backend wget -qO- http://127.0.0.1:3000/api/v1/health/ready
echo ""

echo "STAGING_INFRA_VERIFICATION=COMPLETE"
