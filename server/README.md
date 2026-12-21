# Dark Alley alert server

A small Cloudflare Worker that turns app alerts into real ones. API keys for texting and Noonlight live here, never in the app.

## What it does

| App event | Server action |
|---|---|
| Level 2 (or a level 2/3 code phrase) | Texts every trusted contact a private live location link (`/l/<id>`). |
| Every ~10 s during an alert | Updates the live map (and Noonlight, if a help request is open). |
| Level 3 | Opens a Noonlight alarm. **Sandbox (practice) by default: no real police.** Texts contacts that it was a practice run. |
| Safe word / cancel | Texts "false alarm, I'm safe", cancels the Noonlight alarm. |

| Alert screen shows (even if cancelled) | Every recording from that incident is uploaded to the phone's private cloud folder (R2), and new segments upload as they're recorded. |

Recordings that never reach an alert screen stay on the phone only and are deleted when the trip ends safely ("Stop everything" at all clear). Video is 720p at about 1.2 Mbps (about 9 MB a minute). Each phone has its own secret device key; the cloud folder is named by its hash, so only that phone can list or download its recordings.

If the server can't be reached, the app shows a red bar with a one-tap "text my contacts" (or "Call 911") backup.

Incidents delete themselves after 3 days. The live page shows only name, threat type, map and status.

## Setup

```
bash server/setup.sh
```

Signs in to Cloudflare once (browser), deploys, creates the app key and prints the link to paste into the app under **Settings › Real alerts**. On a brand-new Cloudflare account wrangler asks you to pick a `workers.dev` name the first time.

Cloud recordings use Cloudflare R2 (free up to 10 GB, then about 1.5 cents per GB a month). Cloudflare asks for a card on file once to turn R2 on.

Out of the box the server is in **log-only mode**: it creates the live page but doesn't send texts (the app then offers to text the link from your own phone). Turn on real texts with Twilio:

```
cd server
npx wrangler secret put TWILIO_ACCOUNT_SID
npx wrangler secret put TWILIO_AUTH_TOKEN
npx wrangler secret put TWILIO_FROM            # the toll-free number, e.g. +18885550123
# set SMS_PROVIDER = "twilio" in wrangler.toml, then
npx wrangler deploy
```

A US toll-free number can't text until Twilio approves its **toll-free verification** (free, needs the business name, website and how contacts opt in). Twilio's free trial only allows template messages, so a paid account is needed.

Noonlight practice server: `npx wrangler secret put NOONLIGHT_SANDBOX_TOKEN` (from developer.noonlight.com).

### Live 911 dispatch (keep off until the Noonlight contract is signed)

Live needs all three, on purpose: `NOONLIGHT_MODE = "live"`, `LIVE_DISPATCH = "yes"` in `wrangler.toml`, and the secret `NOONLIGHT_LIVE_TOKEN`. Anything less falls back to the sandbox.

## Settings (`wrangler.toml` `[vars]`)

- `SMS_PROVIDER`: `log` (default), `twilio`, or `textbelt` (`TEXTBELT_KEY` secret).
- `NOONLIGHT_MODE`: `sandbox` (default), `off`, `live`.
- `MAX_ALERTS_PER_HOUR`: default 6, so a leaked app key can't be used to text strangers in bulk.
- `TEST_LABEL`: texts start with `TEST` unless this is `no`. Keep it while testing with friends.
- Secret `ALLOWED_PHONES` (optional): comma-separated list; only these numbers can ever be texted. Good for the test week.

## Develop

```
cd server && npm install
echo "APP_KEY=devkey" > .dev.vars
npm run dev        # http://127.0.0.1:8787
npm test
```

In the app, set the server link to `http://127.0.0.1:8787/#key=devkey`.

## API

All JSON. `x-app-key` header for the first three; the incident `token` (Bearer) for the rest.

- `GET /api/health` – texting and Noonlight status
- `POST /api/test-text` `{phone, contactName, name}` – welcome text to a new contact
- `POST /api/incidents` `{name, phone, type, contacts:[{name,phone}], lat, lng, acc}` → `{id, token, url, results}`
- `POST /api/incidents/:id/location` `{lat, lng, acc}`
- `POST /api/incidents/:id/dispatch` `{kind: "police"|"medical"|"fire"}`
- `POST /api/incidents/:id/cancel`
- `PUT /api/recordings/:incident/:time` (headers `x-app-key`, `x-device`) – upload a recording segment
- `GET /api/recordings`, `GET /api/recordings/file?key=…` (same headers) – list and download this phone's recordings
- `GET /l/:id` live page, `GET /api/view/:id` its data
