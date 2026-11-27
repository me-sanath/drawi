#!/usr/bin/env bash
# Builds and deploys to Cloudflare Pages. Reads CLOUDFLARE_ACCOUNT_ID from ./.env
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -f .env ]; then set -a; . ./.env; set +a; fi
: "${CLOUDFLARE_ACCOUNT_ID:?Set CLOUDFLARE_ACCOUNT_ID in .env (see .env.example)}"
npm run build
XDG_CONFIG_HOME="$HOME/.config/drawi-wrangler" \
  wrangler pages deploy apps/web/dist --project-name drawi --branch main --commit-dirty=true
