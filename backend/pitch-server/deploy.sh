#!/bin/sh
# Deploys the pitch server's two Workers with nobody at the machine: no 1Password, no
# prompt. First `throwingwood-pitches`, which owns the objects and gets PUSH_SECRET and
# CARD_KEY, then
# `pitch`, the same code on pitch.throwingwood.workers.dev bound to those objects, with no
# secret (cloudflare.config.ts, README.md "Two addresses").
#
#   sh deploy.sh production
#
# (The `dev` mode and its Worker were removed on 2026-12-02: production is the only one.)
#
# Where the secrets come from, and where they never go:
#
# - PUSH_SECRET, the Worker's signing key: from the environment when it is set there;
#   else read from AWS Secrets Manager (`throwing-wood/push-secret-production`) as
#   AWS_PROFILE (default cloud-engineer) in AWS_REGION (default us-east-1).
# - CARD_KEY, the key player cards are checked with (PROTOCOL.md section 3b): the same
#   way, from `throwing-wood/card-key`, which the pitches stack makes (apply the stack
#   before the first deploy that reads it).
# - Cloudflare: CLOUDFLARE_API_TOKEN when it is set, else the `cf` login on this machine.
#
# A value read from Secrets Manager stays in this process's environment. The aws call's
# stderr is discarded, nothing prints a value, and the secrets file `cf deploy` is given
# holds references only (`PUSH_SECRET=${PUSH_SECRET}`, `CARD_KEY=${CARD_KEY}`), which cf
# expands from the environment. A supplied value that is empty or an unresolved `{{resolve:...}}`
# reference is refused, as is an empty or failed read: neither may replace a working
# Worker secret. Bump `VERSION` in cloudflare.config.ts first.
set +x
set -eu

mode="${1:-}"
case "$mode" in
production) ;;
*)
  echo "usage: deploy.sh production" >&2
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

take PUSH_SECRET throwing-wood/push-secret-production
take CARD_KEY throwing-wood/card-key
if [ -n "${CLOUDFLARE_API_TOKEN:-}" ] && ! resolved "$CLOUDFLARE_API_TOKEN"; then
  echo "deploy: unresolved CLOUDFLARE_API_TOKEN" >&2
  exit 1
fi

# The file holds references only (see above). Its name is one .gitignore already covers.
cd "$(dirname "$0")"
vars="$(mktemp ./.prod.vars.unattended.XXXXXX)"
trap 'rm -f "$vars"' EXIT INT TERM
chmod 600 "$vars"
printf '%s\n' 'PUSH_SECRET=${PUSH_SECRET}' 'CARD_KEY=${CARD_KEY}' >"$vars"
# never a DEV_KEY on the deployed Worker: /dev/pitch answers 404 there
unset DEV_KEY
# --no: the pinned `cf` in node_modules (npm ci) or nothing. With stdin not a terminal,
# a bare npx would fetch cf's newest release from the registry and hand it the secret.
npx --no cf deploy --mode production --secrets-file "$vars" </dev/null
# The second address. It binds the objects the first deploy just put in place, and it
# is given no secret: not in a file, not in its environment.
(
  unset PUSH_SECRET CARD_KEY
  npx --no cf deploy --mode pitch </dev/null
)
