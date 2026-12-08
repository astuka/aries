#!/usr/bin/env bash
# Local-only helper: create (or reuse) a throwaway test user on the Aries
# Supabase project and print a one-time magic-link URL for it.
# Uses the Supabase CLI login token from the desktop keyring; never prints keys.
#   scripts/dev-test-login.sh [email]      -> prints action link
#   scripts/dev-test-login.sh --delete [email]
set -euo pipefail
cd "$(dirname "$0")/.."
REF="${ARIES_SUPABASE_REF:-$(sed -n 's#^VITE_SUPABASE_URL=https://\([a-z0-9]*\)\.supabase\.co.*#\1#p' .env.local 2>/dev/null)}"
[[ -n "$REF" ]] || { echo "Set ARIES_SUPABASE_REF or VITE_SUPABASE_URL in .env.local" >&2; exit 1; }
REDIRECT="${ARIES_REDIRECT:-http://localhost:5173}"
busctl --user introspect org.kde.secretservicecompat / >/dev/null 2>&1 || true
PAT=$(secret-tool lookup service "Supabase CLI" username supabase)
SK=$(curl -s -H "Authorization: Bearer $PAT" "https://api.supabase.com/v1/projects/$REF/api-keys?reveal=true" \
  | python3 -c 'import json,sys; print([k["api_key"] for k in json.load(sys.stdin) if k.get("type")=="secret"][0])')
U="https://$REF.supabase.co/auth/v1"
H=(-H "apikey: $SK" -H "Authorization: Bearer $SK" -H "Content-Type: application/json")

if [[ "${1:-}" == "--delete" ]]; then
  EMAIL="${2:-aries-test@example.com}"
  ID=$(curl -s "${H[@]}" "$U/admin/users?per_page=200" | python3 -c "import json,sys; print(next((u['id'] for u in json.load(sys.stdin)['users'] if u['email']=='$EMAIL'),''))")
  [[ -n "$ID" ]] && curl -s -X DELETE "${H[@]}" "$U/admin/users/$ID" >/dev/null && echo "deleted $EMAIL"
  exit 0
fi

EMAIL="${1:-aries-test@example.com}"
curl -s -X POST "${H[@]}" "$U/admin/users" -d "{\"email\":\"$EMAIL\",\"email_confirm\":true}" >/dev/null
curl -s -X POST "${H[@]}" "$U/admin/generate_link" \
  -d "{\"type\":\"magiclink\",\"email\":\"$EMAIL\",\"redirect_to\":\"$REDIRECT\"}" \
  | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get("action_link") or d)'
