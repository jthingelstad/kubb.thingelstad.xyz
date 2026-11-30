#!/bin/sh
# Deploy with the selected Worker's PUSH_SECRET already in the environment.
# Dev also requires DEV_KEY. Use CLOUDFLARE_API_TOKEN or a configured cf login.
# README.md shows the asm-exec references for each Worker. Only the names of
# the resolved variables go into cf's temporary secrets file.
set +x
set -eu

mode="${1:-}"
case "$mode" in
production | dev) ;;
*)
  echo "usage: deploy.sh production|dev" >&2
  exit 2
  ;;
esac

# An unresolved reference must never replace a working Worker secret.
resolved() {
  case "$1" in
  "" | *'{{resolve:'*) return 1 ;;
  *) return 0 ;;
  esac
}

if ! resolved "${PUSH_SECRET:-}"; then
  echo "deploy: supply the resolved $mode PUSH_SECRET (see README.md)" >&2
  exit 1
fi
if [ "$mode" = dev ] && ! resolved "${DEV_KEY:-}"; then
  echo "deploy: supply the resolved dev bearer DEV_KEY (see README.md)" >&2
  exit 1
fi
if [ -n "${CLOUDFLARE_API_TOKEN:-}" ] && ! resolved "$CLOUDFLARE_API_TOKEN"; then
  echo "deploy: unresolved CLOUDFLARE_API_TOKEN" >&2
  exit 1
fi

cd "$(dirname "$0")"
vars="$(mktemp ./.prod.vars.unattended.XXXXXX)"
trap 'rm -f "$vars"' EXIT INT TERM
chmod 600 "$vars"
printf '%s\n' 'PUSH_SECRET=${PUSH_SECRET}' >"$vars"
if [ "$mode" = production ]; then
  unset DEV_KEY
  npx cf deploy --mode production --secrets-file "$vars" </dev/null
else
  printf '%s\n' 'DEV_KEY=${DEV_KEY}' >>"$vars"
  npx cf deploy --secrets-file "$vars" </dev/null
fi
