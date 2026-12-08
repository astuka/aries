#!/usr/bin/env bash
# Build locally and upload the static site to Vercel from a temp directory with
# no .git, so the Vercel project is never linked to the (public) GitHub repo and
# no deployment URL ever shows up on commits.
#   ARIES_VERCEL_PROJECT=<name> scripts/deploy-vercel.sh     (or put it in .env.local)
set -euo pipefail
cd "$(dirname "$0")/.."
PROJECT="${ARIES_VERCEL_PROJECT:-$(sed -n 's/^ARIES_VERCEL_PROJECT=//p' .env.local 2>/dev/null)}"
[[ -n "$PROJECT" ]] || { echo "Set ARIES_VERCEL_PROJECT (a random, non-identifying name)" >&2; exit 1; }
npm run build
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
cp -r dist/. "$STAGE/"
cp vercel.json "$STAGE/"
cd "$STAGE"
npx -y vercel@latest link --yes --project "$PROJECT" >/dev/null
npx -y vercel@latest deploy --prod --yes
