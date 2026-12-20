#!/usr/bin/env bash
# Explicit operator backup; configure libpq PGHOST, PGDATABASE, PGUSER, PGSSLMODE and
# restricted PGPASSFILE outside Git. Never pass credentials as command-line arguments.
set -euo pipefail
umask 077
: "${PGHOST:?Set PGHOST}" "${PGDATABASE:?Set PGDATABASE}" "${PGUSER:?Set PGUSER}"
dest=${1:?Usage: backup-postgres.sh /absolute/private/backup-directory}
[[ "$dest" = /* && -d "$dest" && ! -L "$dest" ]] || { echo 'Private existing absolute directory required' >&2; exit 2; }
root=$(cd "$(dirname "$0")/../../.." && pwd -P)
dest=$(cd "$dest" && pwd -P)
[[ "$dest" != "$root" && "$dest" != "$root/"* ]] || { echo 'Backup must be outside checkout' >&2; exit 2; }
[[ $(stat -c '%a' "$dest") == 700 ]] || { echo 'Backup directory must have mode 700' >&2; exit 2; }
command -v pg_dump >/dev/null; command -v pg_restore >/dev/null
tmp=$(mktemp "$dest/.pending.XXXXXXXX")
trap 'rm -f "$tmp"' EXIT
pg_dump --no-password --format=custom --file="$tmp"
pg_restore --list "$tmp" >/dev/null
name="researchos-$(date -u +%Y%m%dT%H%M%SZ)-${tmp##*.}.dump"
mv "$tmp" "$dest/$name"
(cd "$dest"; sha256sum "$name" > "$name.sha256")
echo "Backup archive and checksum created: $name (restore drill still required)"
