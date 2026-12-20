#!/usr/bin/env bash
# CI only: disposable PostgreSQL instance and ephemeral encryption key.
set -euo pipefail
umask 077
: "${PGHOST:?}" "${PGPORT:?}" "${PGUSER:?}" "${PGPASSWORD:?}"
[[ "$PGHOST" == 127.0.0.1 && "$PGUSER" == postgres && "$PGPASSWORD" == test-only-password ]] || exit 2
tmp=$(mktemp -d)
source_db="tradescope_backup_test_$$"
drill_db="tradescope_restore_drill_$$"
cleanup(){ dropdb --if-exists "$source_db" >/dev/null 2>&1 || true; dropdb --if-exists "$drill_db" >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT
export GNUPGHOME="$tmp/keys"
mkdir -m 700 "$GNUPGHOME" "$tmp/backups"
gpg --batch --pinentry-mode loopback --passphrase '' --quick-generate-key 'TradeScope disposable CI key' default default 1d >/dev/null 2>&1
export BACKUP_GPG_RECIPIENT=$(gpg --batch --with-colons --list-keys | awk -F: '$1=="fpr"{print $10;exit}')
createdb "$source_db"; createdb "$drill_db"
export PGDATABASE="$source_db"
psql -X -v ON_ERROR_STOP=1 -c "CREATE TABLE fixture(id int PRIMARY KEY, value text NOT NULL); INSERT INTO fixture VALUES (1,'restore-check');"
bash scripts/backup-encrypted.sh "$tmp/backups"
export PGDATABASE="$drill_db"
bash scripts/restore-drill.sh "$tmp"/backups/*.dump.gpg
[[ "$(psql -XAt -v ON_ERROR_STOP=1 -c 'SELECT value FROM fixture WHERE id=1')" == restore-check ]]
echo 'Encrypted backup/restore data round trip passed.'
