#!/usr/bin/env bash
set -euo pipefail

guard_script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
guard_repo_root=$(cd "${guard_script_dir}/.." && pwd)
cd "${guard_repo_root}"

guard_failed=false

report_matches() {
  local guard_label=$1
  local guard_matches=$2
  if [ -n "${guard_matches}" ]; then
    printf '%s\n%s\n' "${guard_label}" "${guard_matches}" >&2
    guard_failed=true
  fi
}

# The child-process fixtures read their owned disposable-target opt-ins before
# application imports. Keep these exceptions limited to the two explicit CLIs.
backend_environment_reads=$(rg -n 'process\.env(\.|\[)' backend/src backend/knexfile.ts \
  --glob '*.ts' \
  --glob '!backend/src/config/environment.ts' \
  --glob '!backend/src/test/setupEnvironment.ts' \
  --glob '!backend/src/test/sessionTimezoneProbe.ts' \
  --glob '!backend/src/test/pwipeWebsiteProbe.ts' \
  --glob '!**/__tests__/**' || true)
report_matches 'Direct backend environment reads must use src/config/environment.ts:' \
  "${backend_environment_reads}"

frontend_environment_reads=$(rg -n 'import\.meta\.env' frontend \
  --glob '*.{ts,vue}' \
  --glob '!frontend/src/config/environment.ts' \
  --glob '!frontend/vitest.config.ts' \
  --glob '!**/__tests__/**' || true)
report_matches 'Direct frontend environment reads must use src/config/environment.ts:' \
  "${frontend_environment_reads}"

legacy_aliases=$(rg -n '\b(DURIS_DB_(HOST|PORT|USER|PASSWORD|NAME)|MUD_WS_HOST|REDIS_HOST|REDIS_PORT|MUD_ACCOUNTS_DIR)\b' \
  backend/src backend/knexfile.ts frontend/src \
  --glob '!backend/src/config/environment.ts' \
  --glob '!**/__tests__/**' || true)
report_matches 'Legacy configuration aliases remain outside the rejection boundary:' \
  "${legacy_aliases}"

# The owner-supplied policy contact is data, not deployment configuration. Match
# only complete contact declarations; other content in those files remains checked.
# The imported client history quotes its former public origin. Mask only that
# exact HTML link in content strings, then recheck the rest of the same line.
deployment_literal_pattern='(/home/(durissbs|duris)|static2\.zusuk\.com|duris\.com|\bduris\.sbs\b)'
deployment_literals=$(rg -ni "${deployment_literal_pattern}" \
  README.md docs backend/src frontend/src frontend/public frontend/index.html deploy scripts podman-compose.yml \
  --glob '!scripts/check-config-literals.sh' \
  --glob '!backend/src/**/__tests__/**' \
  --glob '!frontend/src/**/__tests__/**' \
  | sed '/^frontend\/src\/content\/clientChangelog\.json:[0-9][0-9]*: *"content": /s@<code>https://duris\.sbs</code>@<code>reviewed-client-origin</code>@g' \
  | rg -i "${deployment_literal_pattern}" \
  | rg -v -e '^docs/privacy-data-lifecycle\.md:[0-9]+:privacy policy\. Duris, contact `duris@playduris\.com`, was supplied as the$' \
    -e '^frontend/src/config/privacyNotice\.ts:[0-9]+:  email: [[:punct:]]duris@playduris\.com[[:punct:]],$' || true)
report_matches 'Known deployment-specific paths, domains, or branding remain active:' \
  "${deployment_literals}"

for obsolete_file in \
  backend/durisweb-backend.service \
  frontend/durisweb-frontend.service \
  deploy/systemd/playduris-cloudflared.service \
  deploy/systemd/durisweb-production.service \
  deploy/systemd/durisweb-redis.service \
  deploy/redis/redis.conf.example \
  nginx-durisweb-initial.conf \
  nginx-durisweb.conf; do
  if [ -e "${obsolete_file}" ]; then
    printf 'Obsolete deployment file remains: %s\n' "${obsolete_file}" >&2
    guard_failed=true
  fi
done

if [ "${guard_failed}" = true ]; then
  exit 1
fi

printf 'Configuration literal regression check passed.\n'
