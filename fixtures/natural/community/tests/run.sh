#!/bin/sh
# 사용법: 빈 PostgreSQL 데이터베이스에 접속하는 환경변수(PGHOST 등)를 설정한 뒤 실행
set -e
cd "$(dirname "$0")/.."
for f in tests/stubs.sql supabase/migrations/0001_init.sql tests/rls.sql; do psql -q -v ON_ERROR_STOP=1 -f "$f"; done
