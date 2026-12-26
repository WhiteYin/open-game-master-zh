#!/bin/sh
set -eu

# A new or restored data folder may be empty. Create the targets before
# the normal entrypoint follows the links and opens the encrypted database.
mkdir -p /persist/data /persist/uploads /persist/generated /persist/generated-audio /persist/speech
if [ -s /persist/data/local-roleplay.sqlite ] && [ ! -s /persist/data/.db-key ] && [ -z "${DB_ENCRYPTION_KEY:-}" ]; then
  echo "Existing database has no key. Restore /persist/data/.db-key before starting." >&2
  exit 1
fi
export HOSTNAME=0.0.0.0
exec /app/scripts/docker-entrypoint.sh "$@"
