#!/usr/bin/env bash
# Operator verifies the public recipient fingerprint independently. No plaintext dump on disk.
set -euo pipefail
umask 077
: "${PGHOST:?}" "${PGDATABASE:?}" "${PGUSER:?}" "${BACKUP_GPG_RECIPIENT:?Verified full GPG fingerprint required}"
[[ "$BACKUP_GPG_RECIPIENT" =~ ^[A-Fa-f0-9]{40}$ ]] || { echo 'Full fingerprint required' >&2;exit 2; }
dest=${1:?Private existing absolute directory required}
[[ "$dest" = /* && -d "$dest" && ! -L "$dest" ]] || exit 2
dest=$(cd "$dest" && pwd -P)
root=$(cd "$(dirname "$0")/../../.." && pwd -P)
[[ "$dest" != "$root" && "$dest" != "$root/"* && $(stat -c '%a' "$dest") == 700 ]] || exit 2
command -v pg_dump >/dev/null; command -v gpg >/dev/null
tmp=$(mktemp "$dest/.encrypted.XXXXXXXX")
trap 'rm -f "$tmp"' EXIT
pg_dump --no-password --format=custom | gpg --batch --yes --trust-model always --recipient "$BACKUP_GPG_RECIPIENT" --encrypt --output "$tmp"
name="researchos-$(date -u +%Y%m%dT%H%M%SZ)-${tmp##*.}.dump.gpg"
mv "$tmp" "$dest/$name"
(cd "$dest"; sha256sum "$name" > "$name.sha256")
echo "Encrypted backup created: $name; verify decrypt and isolated restore before relying on it."
