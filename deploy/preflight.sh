#!/usr/bin/env bash
# READ-ONLY preflight. Changes nothing. Run before every deploy:   deploy/preflight.sh
# Exits non-zero if the host is not ready; the messages say exactly what to fix.
. "$(dirname "$0")/common.sh"

say "Docker"
command -v docker >/dev/null || die "docker is not installed or not on PATH"
docker compose version >/dev/null 2>&1 || die "the docker compose plugin is not available"
ok "docker $(docker --version | cut -d' ' -f3 | tr -d ,)"

say "Environment file"
[ -f "${ROOT}/.env" ] || die ".env is missing next to compose.yaml (copy .env.vps.example and fill it in; chmod 600)"
perm="$(stat -c '%a' "${ROOT}/.env" 2>/dev/null || echo unknown)"
[ "${perm}" = "600" ] || warn ".env permissions are ${perm}; run: chmod 600 .env"
for key in CRM_API_KEY CRM_COMPANY_ID GMAIL_SENDER_EMAIL GMAIL_APP_PASSWORD; do
  [ -n "$(env_value "${key}")" ] || die "${key} is not set in .env"
done
ok "required variables are present (values not shown)"
[ "$(env_value CRM_API_KEY | wc -c)" -gt 32 ] || die "CRM_API_KEY is shorter than 32 characters (the CRM treats a shorter key as 'not configured')"
ok "CRM_API_KEY has at least 32 characters"
ingest="$(env_value LEAD_INGEST_SECRET)"
# Every request to the CRM must be signed (signing v2): a production website without a usable secret sends nothing (src/lib/crm-api/config.ts) and a production
# CRM refuses unsigned requests. There is deliberately no switch that lets a deployment go ahead without it.
[ -n "${ingest}" ] || die "LEAD_INGEST_SECRET is not set. Every request to the CRM must be signed: set it, identical to the CRM's LEAD_INGEST_SECRET, on both sides (openssl rand -base64 32)."
case "${ingest}" in
  *[[:space:]]*|*'<'*|*'>'*) die "LEAD_INGEST_SECRET contains a space or looks like the example placeholder: set the real random value (identical on the CRM)" ;;
esac
[ "$(printf '%s' "${ingest}" | wc -c)" -ge 32 ] || die "LEAD_INGEST_SECRET is shorter than 32 characters"
[ "${ingest}" != "$(env_value CRM_API_KEY)" ] || die "LEAD_INGEST_SECRET is the same value as CRM_API_KEY: each credential needs its own value"
ok "LEAD_INGEST_SECRET is set (every request to the CRM is signed, signing v2; visitor IP / location travel inside the signature)"
# OPTIONAL edge proof (docs/IP_AND_LOCATION_CAPTURE.md section 6). Off while empty. A value that is set but too short is refused by the application (it fails closed: no visitor IP
# or location would be believed), so it is caught here instead of in production.
edge_proof="$(env_value EDGE_PROOF_SECRET)"
if [ -n "${edge_proof}" ]; then
  [ "$(printf '%s' "${edge_proof}" | wc -c)" -ge 24 ] || die "EDGE_PROOF_SECRET is set but shorter than 24 characters (the application would believe no visitor IP or location at all)"
  case "${edge_proof}" in
    *[[:space:]]*|*'<'*|*'>'*) die "EDGE_PROOF_SECRET contains a space or looks like a placeholder: set a real random value (the application would believe no visitor IP or location at all)" ;;
  esac
  # Its own value: the proof is copied into a Cloudflare rule, so reusing a signing or API key there would hand that key to everyone who can read the rule.
  if [ "${edge_proof}" = "$(env_value LEAD_INGEST_SECRET)" ] || [ "${edge_proof}" = "$(env_value CRM_API_KEY)" ]; then die "EDGE_PROOF_SECRET must not be the same value as LEAD_INGEST_SECRET or CRM_API_KEY"; fi
  ok "EDGE_PROOF_SECRET is set (Cloudflare headers are believed only on requests that carry it; make sure the Cloudflare request-header rule is in place)"
fi
edge_mode="$(env_value EDGE_PROOF_MODE)"
case "${edge_mode}" in
  ""|enforce|observe) ;;
  *) die "EDGE_PROOF_MODE must be empty, 'observe' or 'enforce' (a misspelling would silently mean enforce)" ;;
esac
# A secret with NO mode means enforce (the code's default): every request without a valid proof would lose its Cloudflare headers, so if the Cloudflare rule does not exist yet every visitor
# looks unattributed. Starting that way by omission is how a lock-out happens, so the choice has to be written down: observe first, enforce only after deploy/check-edge-proof.sh passes.
if [ -n "${edge_proof}" ] && [ -z "${edge_mode}" ]; then die "EDGE_PROOF_SECRET is set but EDGE_PROOF_MODE is empty, which means ENFORCE. Write the choice down: EDGE_PROOF_MODE=observe (nothing is refused; the first step, docs/EDGE_PROOF_ACTIVATION_RUNBOOK.md) or EDGE_PROOF_MODE=enforce (only once the Cloudflare rule is verified)"; fi
if [ -n "${edge_mode}" ] && [ -z "${edge_proof}" ]; then die "EDGE_PROOF_MODE is set but EDGE_PROOF_SECRET is empty: the mode has no effect without a secret (set both, or neither)"; fi
if [ "${edge_mode}" = "observe" ]; then ok "EDGE_PROOF_MODE=observe: nothing is refused yet; check the [edge-proof] log lines and /api/edge-check, then switch to enforce"; fi
csp_mode="$(env_value CSP_SCRIPT_MODE)"
case "${csp_mode}" in
  ""|strict) ;;
  compat) warn "CSP_SCRIPT_MODE=compat: scripts are allowed inline again ('unsafe-inline'); this is the kill switch, not the intended setting (docs/CSP_HARDENING.md)" ;;
  *) die "CSP_SCRIPT_MODE must be empty, 'strict' or 'compat' (a misspelling would silently mean strict)" ;;
esac
CRM_URL="$(env_or_default CRM_API_URL http://compass-crm:3000)"
case "${CRM_URL}" in
  http://*|https://*) ok "CRM_API_URL is an http(s) URL" ;;
  *) die "CRM_API_URL must start with http:// or https:// (default http://compass-crm:3000)" ;;
esac
# The host the website will actually resolve (no scheme, credentials, port or path). The reachability check below verifies THIS name, not a
# fixed one: 'compass-crm' is only an alias the CRM's own compose file may or may not define, so it is never assumed.
CRM_HOST="${CRM_URL#*://}"; CRM_HOST="${CRM_HOST%%/*}"; CRM_HOST="${CRM_HOST##*@}"; CRM_HOST="${CRM_HOST%%:*}"
[ -n "${CRM_HOST}" ] || die "CRM_API_URL has no host"
case "${CRM_HOST}" in *[!A-Za-z0-9._-]*) die "CRM_API_URL's host must be a Docker network name (letters, digits, '.', '_' and '-' only)" ;; esac

say "The website must have NO database configuration"
# The architecture is website -> authenticated CRM API -> CRM database. Database credentials in the website's .env would be unused AND a risk.
# Default: a hard failure, because credentials the website does not need have no business in its .env. ONE explicit, loud, per-run exception
# exists for the first redeploy over the previous (database-backed) release: that release's compose file REQUIRES DATABASE_URL, so the live .env
# still holds it, and removing it would also break the rollback to the previous image. The exception is read from the operator's shell, never
# from .env, so it cannot be left behind in the file; it still refuses if the rendered compose configuration would forward a database variable
# to the container (checked below). The values are never printed, only the names.
legacy=""
for key in DATABASE_URL DIRECT_URL DATABASE_SSL_MODE DATABASE_SSL_CA DATABASE_SSL_VERIFY DATABASE_AUTO_INIT; do
  if [ -n "$(env_value "${key}")" ]; then
    if [ "${PREFLIGHT_ALLOW_LEGACY_DATABASE_VARS:-}" = "yes" ]; then
      legacy="${legacy} ${key}"
    else
      die "${key} is set in .env. The website does not use a database: remove it (and never give the website the CRM database's credentials). If this .env is shared with the previous database-backed release and must keep it for a rollback, run this once as: PREFLIGHT_ALLOW_LEGACY_DATABASE_VARS=yes deploy/preflight.sh (compose does not forward these to the website container; remove them from .env after the rollback window)."
    fi
  fi
done
if [ -n "${legacy}" ]; then
  warn "legacy database variable(s) present in .env, tolerated for this run only:${legacy}. The website ignores them; keep the file mode 600 and remove them once a rollback to the database-backed release is no longer needed."
else
  ok "no database variables in .env"
fi

say "Rendered compose configuration"
compose config -q || die "compose configuration is invalid"
if compose config | grep -qE '^\s+(ports|published):'; then die "the rendered configuration publishes a host port - it must not"; fi
ok "valid; no published host ports"
if [ -n "${legacy}" ] && compose config | grep -qE 'DATABASE_|DIRECT_URL'; then die "the rendered configuration forwards a database variable to the website container. Tolerating legacy variables in .env is only allowed while compose.yaml does not pass them on."; fi
compose config --services | grep -qx "${SERVICE}" || die "service '${SERVICE}' not found"
[ "$(compose config --services | wc -l)" = "1" ] || die "this project must define exactly one service"
ok "exactly one service: ${SERVICE}"

say "External networks (compose never creates them)"
API_NET="$(crm_api_network)"; TUN_NET="$(tunnel_network)"
docker network inspect "${API_NET}" >/dev/null 2>&1 || die "network '${API_NET}' does not exist. It is created by the CRM's own compose project (network 'compass-tools-website-api'); start the CRM first, or read the real name with: docker network ls   (then set CRM_API_NETWORK_NAME in .env)"
ok "CRM API network '${API_NET}' exists"
docker network inspect "${TUN_NET}" >/dev/null 2>&1 || die "network '${TUN_NET}' does not exist. It must be the network the Cloudflare Tunnel connector is on. Read the real name with: docker network ls   (then set TUNNEL_NETWORK_NAME in .env)"
ok "tunnel network '${TUN_NET}' exists"

# Aliases a container answers to on a network (docker inspect, read-only).
aliases_of() { docker inspect -f "{{range \$k,\$v := .NetworkSettings.Networks}}{{if eq \$k \"$2\"}}{{range \$v.Aliases}}{{.}} {{end}}{{end}}{{end}}" "$1"; }

say "The CRM API is reachable by the name '${CRM_HOST}' (from CRM_API_URL), the database is NOT reachable, and no name collides"
crm=""; dbfound=""; clash=""
for NET in "${API_NET}" "${TUN_NET}"; do
  for c in $(docker network inspect "${NET}" -f '{{range .Containers}}{{.Name}} {{end}}'); do
    a=" $(aliases_of "${c}" "${NET}") "
    if [ "${NET}" = "${API_NET}" ]; then case "${a}" in *" ${CRM_HOST} "*) crm="${c}";; esac; fi
    # The website has no database and must have no network path to one: a database container on either network is a layout error. The boundary is
    # enforced on what the container IS, not only on what it is called: the usual database names (db, postgres, postgresql, pgbouncer) OR an image that is
    # PostgreSQL / a PostgreSQL-compatible server (a database named 'main-store' would otherwise pass). Names are the website's own view (aliases).
    case "${a}" in *" db "*|*" postgres "*|*" postgresql "*|*" pgbouncer "*) dbfound="${dbfound} ${c}@${NET}";; esac
    img="$(docker inspect -f '{{.Config.Image}}' "${c}" 2>/dev/null | tr 'A-Z' 'a-z')"
    case "${img}" in *postgres*|*postgis*|*pgvector*|*timescale*|*pgbouncer*|*pgpool*) dbfound="${dbfound} ${c}@${NET}(image)";; esac
    # Docker DNS answers a name from every container that carries it. Another container (not ours) already called bft-web would make the
    # tunnel and the website's own health traffic land on the wrong place.
    if [ "${c}" != "${CONTAINER}" ]; then case "${a}" in *" bft-web "*) clash="${clash} ${c}";; esac; fi
  done
done
[ -n "${crm}" ] || die "no container on '${API_NET}' answers to '${CRM_HOST}'. The CRM must be up on that network under the name CRM_API_URL uses (default http://compass-crm:3000: an alias the CRM's compose file must define - read the real aliases with docker network inspect)."
ok "container '${crm}' answers to '${CRM_HOST}' on '${API_NET}'"
[ -z "${dbfound}" ] || die "a container answering to 'db' (or running a PostgreSQL image) shares a network with the website:${dbfound}. The website must not have any route to the database. Use the CRM's separate tunnel network (TUNNEL_NETWORK_NAME), not one that carries PostgreSQL."
ok "no database container on either network"
[ -z "${clash}" ] || die "another container already answers to 'bft-web':${clash}. Resolve this before deploying."
ok "no other container answers to 'bft-web'"

say "Tunnel connector (informational - the owner adds the routes in the Cloudflare dashboard; see the guide)"
if docker network inspect "${TUN_NET}" -f '{{range .Containers}}{{.Name}} {{end}}' | grep -qi cloudflared; then
  ok "a cloudflared container is attached to '${TUN_NET}'"
else
  warn "no cloudflared container is attached to '${TUN_NET}' - the tunnel could not reach http://bft-web:3000 from there"
fi

say "Host resources"
df -h "${ROOT}" | tail -n1 | awk '{printf "  disk free: %s of %s (%s used)\n", $4, $2, $5}'
free -m | awk '/^Mem:/ {printf "  memory: %s MB free of %s MB\n", $7, $2}'

say "Existing website container (if any)"
if docker inspect "${CONTAINER}" >/dev/null 2>&1; then
  ok "running image: $(docker inspect -f '{{.Config.Image}}' "${CONTAINER}")  health: $(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}n/a{{end}}' "${CONTAINER}")"
else
  ok "none yet (first deploy)"
fi
say "Preflight passed"
