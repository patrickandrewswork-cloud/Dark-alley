#!/usr/bin/env bash
# One-time setup of the Dark Alley alert server on Cloudflare (free plan).
# Run from the repo:  bash server/setup.sh
# It opens a browser once to sign in to Cloudflare, deploys, creates the app key,
# and prints the link to paste into the app (Settings > Real alerts).
set -euo pipefail
cd "$(dirname "$0")"
npm install --silent
npx wrangler whoami 2>/dev/null | grep -q "logged in" || npx wrangler login
npx wrangler r2 bucket create dark-alley-recordings 2>/dev/null || true   # private recordings vault (R2 asks for a card on file once; free up to 10 GB)
npx wrangler deploy | tee /tmp/da-deploy.txt
URL=$(grep -Eo 'https://[a-zA-Z0-9.-]+\.workers\.dev' /tmp/da-deploy.txt | head -1)
[ -f .app-key ] || openssl rand -hex 24 > .app-key
KEY=$(cat .app-key)
printf '%s' "$KEY" | npx wrangler secret put APP_KEY
echo
echo "Alert server is live: $URL"
echo "Paste this into the app, Settings > Real alerts > Alert server link:"
echo "  $URL/#key=$KEY"
echo
echo "Add texting and Noonlight keys when you have them:"
echo "  npx wrangler secret put TWILIO_ACCOUNT_SID   (also TWILIO_AUTH_TOKEN and TWILIO_FROM)"
echo "  npx wrangler secret put NOONLIGHT_SANDBOX_TOKEN"
echo "  then set SMS_PROVIDER = \"twilio\" in wrangler.toml and run: npx wrangler deploy"
