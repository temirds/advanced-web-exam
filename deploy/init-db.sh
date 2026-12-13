#!/bin/sh
# Runs once on an empty volume. The application gets its own role that owns only its database.
set -eu
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -v password="$APP_DB_PASSWORD" <<'SQL'
CREATE ROLE cityreq LOGIN PASSWORD :'password';
CREATE DATABASE cityreq OWNER cityreq;
SQL
