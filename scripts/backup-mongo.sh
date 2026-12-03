#!/bin/sh
set -eu

if [ -z "${MONGO_URI:-}" ]; then
  echo "MONGO_URI is required; refusing to run without an explicit database URI." >&2
  exit 2
fi

if ! command -v mongodump >/dev/null 2>&1; then
  echo "mongodump is required (install MongoDB Database Tools)." >&2
  exit 127
fi

backup_dir="${BACKUP_DIR:-/app/backups}"
timestamp="$(date -u '+%Y%m%d_%H%M%S')"
backup_file="${backup_dir}/backup_${timestamp}.archive.gz"

umask 077
mkdir -p "$backup_dir"
error_log="$(mktemp "${backup_dir}/.mongodump-error.XXXXXX")"
trap 'rm -f "$error_log"' EXIT HUP INT TERM

if ! mongodump --uri="$MONGO_URI" --gzip --archive="$backup_file" >/dev/null 2>"$error_log"; then
  rm -f "$backup_file"
  echo "mongodump failed; diagnostic output was suppressed to avoid exposing connection details." >&2
  exit 1
fi

if [ ! -s "$backup_file" ]; then
  rm -f "$backup_file"
  echo "mongodump completed without producing a non-empty archive." >&2
  exit 1
fi

printf 'MongoDB archive created: %s\n' "$backup_file"
