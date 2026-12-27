#!/usr/bin/env bash
# Native PG17 binaries published by Postgres.app (listed by postgresql.org/download/macosx/).
# This helper is only used by the disposable hosted ARM qualification. It does not
# install or launch Postgres.app, change local settings, or contact any database.
PG17_MOUNT= PG17_BIN= PG17_MOUNTED=0
pg17_prepare(){
  local tmp="$1" dmg app version name
  [[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_OS:-} == macOS && "$(uname -m)" == arm64 && ${RUNNER_TEMP:-} == /* && "$tmp" == "$RUNNER_TEMP"/* ]] || return 2
  dmg="$tmp/pg17.dmg"; PG17_MOUNT="$tmp/pg17-readonly"; mkdir "$PG17_MOUNT"
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-time 90 'https://github.com/PostgresApp/PostgresApp/releases/download/v2.9.7/Postgres-2.9.7-17.dmg' -o "$dmg"
  [[ "$(stat -f %z "$dmg")" == 119766608 ]]
  printf '%s  %s\n' 'e1f45cf63f2dfc4120e9ef3caae7ffe70dade56d54b9f0e00235dce347f847c9' "$dmg" | shasum -a 256 --check --strict
  hdiutil attach -readonly -nobrowse -mountpoint "$PG17_MOUNT" "$dmg" >/dev/null
  PG17_MOUNTED=1
  app="$PG17_MOUNT/Postgres.app"
  codesign --verify --deep --strict "$app"
  PG17_BIN="$app/Contents/Versions/17/bin"
  for name in postgres initdb pg_ctl createdb psql; do
    [[ -x "$PG17_BIN/$name" ]]
    lipo "$PG17_BIN/$name" -verify_arch arm64
    version="$("$PG17_BIN/$name" --version)"
    grep -Eq '^.*\(PostgreSQL\) 17\.12([[:space:]].*)?$' <<<"$version"
  done
  printf 'Attested digest-pinned native PG17.12 arm64 binary; read-only mount, no installation.\n'
}
pg17_unmount(){
  if [[ "$PG17_MOUNTED" == 1 ]]; then hdiutil detach "$PG17_MOUNT" >/dev/null || return 1; PG17_MOUNTED=0; fi
}
