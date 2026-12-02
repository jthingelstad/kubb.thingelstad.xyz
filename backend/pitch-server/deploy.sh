#!/bin/sh
# Deploys the pitch server Worker with nobody at the machine: no 1Password, no prompt.
#
#   sh deploy.sh production
#   sh deploy.sh dev
#
# Where the secrets come from, and where they never go:
#
# - PUSH_SECRET, the selected Worker's signing key: from the environment when it is
#   set there; else read from AWS Secrets Manager (`throwing-wood/push-secret-<mode>`)
#   as AWS_PROFILE (default cloud-engineer) in AWS_REGION (default us-east-1).
# - DEV_KEY (dev only), the bearer key for /dev/pitch: the same way, from
#   `throwing-wood/pitch-dev-key`. A dev deploy without it is refused, since it would
#   take the key off the dev Worker.
# - Cloudflare: CLOUDFLARE_API_TOKEN when it is set, else the `cf` login on this machine.
#
# A value read from Secrets Manager stays in this process's environment. The aws call's
# stderr is discarded, nothing prints a value, and the secrets file `cf deploy` is given
# holds references only (`PUSH_SECRET=${PUSH_SECRET}`), which cf expands from the
# environment. A supplied value that is empty or an unresolved `{{resolve:...}}`
# reference is refused, as is an empty or failed read: neither may replace a working
# Worker secret. Bump the Worker's `version` in cloudflare.config.ts first.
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

# A secret's value on stdout; nothing on stderr and a failure when it cannot be read.
secret() {
  AWS_PROFILE="${AWS_PROFILE:-cloud-engineer}" AWS_REGION="${AWS_REGION:-us-east-1}" \
    aws secretsmanager get-secret-value --secret-id "$1" \
    --query SecretString --output text 2>/dev/null </dev/null
}

# Reads secret $2 into variable $1 unless $1 is already set; refuses a bad value.
take() {
  if eval "[ -n \"\${$1+set}\" ]"; then
    eval "resolved \"\${$1}\"" || {
      echo "deploy: the supplied $1 is empty or unresolved" >&2
      exit 1
    }
  else
    value="$(secret "$2")" || {
      echo "deploy: cannot read $2 as ${AWS_PROFILE:-cloud-engineer}" >&2
      exit 1
    }
    resolved "$value" || {
      echo "deploy: $2 is empty or unresolved" >&2
      exit 1
    }
    eval "$1=\$value"
    value=
  fi
  export "$1"
}

take PUSH_SECRET "throwing-wood/push-secret-$mode"
if [ "$mode" = dev ]; then
  take DEV_KEY throwing-wood/pitch-dev-key
fi
if [ -n "${CLOUDFLARE_API_TOKEN:-}" ] && ! resolved "$CLOUDFLARE_API_TOKEN"; then
  echo "deploy: unresolved CLOUDFLARE_API_TOKEN" >&2
  exit 1
fi

# The file holds references only (see above). Its name is one .gitignore already covers.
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
