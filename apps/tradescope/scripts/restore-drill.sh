#!/usr/bin/env bash
# Restore only into an explicitly named, empty loopback drill database. Never a production target.
set -euo pipefail
umask 077
: "${PGHOST:?}" "${PGDATABASE:?}" "${PGUSER:?}"
[[ "$PGHOST" == 127.0.0.1 || "$PGHOST" == localhost ]] || { echo 'Loopback restore target required' >&2; exit 2; }
[[ "$PGDATABASE" =~ ^tradescope_restore_drill_[a-z0-9_]+$ ]] || { echo 'Dedicated drill database name required' >&2; exit 2; }
archive=${1:?Encrypted backup filename required}
[[ -f "$archive" && "$archive" == *.dump.gpg && -f "$archive.sha256" && ! -L "$archive" && ! -L "$archive.sha256" ]] || exit 2
[[ "$(psql -XAt --no-password -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_catalog.pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema')")" == 0 ]] || { echo 'Drill database is not empty' >&2; exit 2; }
base=$(basename "$archive")
(cd "$(dirname "$archive")"; [[ "$(cat "$base.sha256")" == "$(sha256sum "$base")" ]])
gpg --batch --decrypt "$archive" | pg_restore --no-password --exit-on-error --single-transaction --no-owner --no-privileges --dbname="$PGDATABASE"
psql -XAt --no-password -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_catalog.pg_tables WHERE schemaname='public'"
echo 'Isolated restore completed; verify record counts, journal integrity and access policy separately.'
