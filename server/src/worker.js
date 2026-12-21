/* Dark Alley alert server.
 *
 * When the app raises an alert it calls this server. The server:
 *   1. texts every trusted contact a link to a live location page,
 *   2. keeps that page updated as the phone sends new positions,
 *   3. on level 3, opens a Noonlight alarm (sandbox by default: no real police),
 *   4. on cancel, texts "I'm safe" and cancels the Noonlight alarm.
 *
 * Secrets (set with `npx wrangler secret put NAME`, never in the app or the repo):
 *   APP_KEY                     the key the app sends with every request (required)
 *   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM or TWILIO_MESSAGING_SERVICE_SID
 *   TEXTBELT_KEY                if SMS_PROVIDER = "textbelt"
 *   NOONLIGHT_SANDBOX_TOKEN     Noonlight practice server token
 *   NOONLIGHT_LIVE_TOKEN        only after go-live; also needs NOONLIGHT_MODE=live and LIVE_DISPATCH=yes
 *   ALLOWED_PHONES              optional, comma separated: only these numbers can ever be texted
 */
import { DurableObject } from 'cloudflare:workers';
import { normPhone, newId, newToken, alertText, safeText, dispatchText, inviteText, noonlightPlan, noonlightBase, sameKey } from './lib.js';
import { viewerPage } from './viewer.js';

const KEEP_MS = 72 * 3600 * 1000;      // incidents delete themselves after 3 days
const MAX_POINTS = 500;
const MAX_CONTACTS = 10;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type, authorization, x-app-key, x-device, x-label',
  'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
  'access-control-max-age': '86400'
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });
const fail = (status, error) => json({ ok: false, error }, status);

async function body(req) { try { return await req.json(); } catch { return {}; } }
function num(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }
function point(b) {
  const lat = num(b.lat), lng = num(b.lng);
  if (lat == null || lng == null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, acc: Math.min(Math.round(num(b.acc) ?? 50), 100000), t: Date.now() };
}
const clean = (s, n = 60) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

/* ---------- texting ---------- */
function allowed(env, phone) {
  if (!env.ALLOWED_PHONES) return true;
  return env.ALLOWED_PHONES.split(',').map(p => normPhone(p)).includes(phone);
}
function smsReady(env) {
  const p = env.SMS_PROVIDER || 'log';
  if (p === 'twilio') return !!(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && (env.TWILIO_FROM || env.TWILIO_MESSAGING_SERVICE_SID));
  if (p === 'textbelt') return !!env.TEXTBELT_KEY;
  return p === 'log';
}
export async function sendSms(env, to, text) {
  const p = env.SMS_PROVIDER || 'log';
  if (!allowed(env, to)) return { ok: false, error: 'This number is not on the server’s allowed list.' };
  try {
    if (p === 'twilio') {
      const f = new URLSearchParams({ To: to, Body: text });
      if (env.TWILIO_MESSAGING_SERVICE_SID) f.set('MessagingServiceSid', env.TWILIO_MESSAGING_SERVICE_SID); else f.set('From', env.TWILIO_FROM);
      const r = await fetch(`${env.TWILIO_API_URL || 'https://api.twilio.com'}/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
        method: 'POST', body: f,
        headers: { authorization: 'Basic ' + btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`) }
      });
      const d = await r.json().catch(() => ({}));
      return r.ok ? { ok: true, id: d.sid } : { ok: false, error: d.message || `Twilio error ${r.status}` };
    }
    if (p === 'textbelt') {
      const r = await fetch('https://textbelt.com/text', { method: 'POST', body: new URLSearchParams({ phone: to, message: text, key: env.TEXTBELT_KEY }) });
      const d = await r.json().catch(() => ({}));
      return d.success ? { ok: true, id: d.textId } : { ok: false, error: d.error || `Textbelt error ${r.status}` };
    }
    console.log(`[log only] text to ${to}: ${text}`);
    return { ok: true, simulated: true };
  } catch (e) {
    return { ok: false, error: 'Could not reach the texting service: ' + e.message };
  }
}

/* ---------- Noonlight ---------- */
async function noonlight(plan, path, payload) {
  const r = await fetch(plan.base + path, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json', authorization: `Bearer ${plan.token}` },
    body: JSON.stringify(payload)
  });
  const d = await r.json().catch(() => ({}));
  return r.ok ? { ok: true, data: d } : { ok: false, error: d.message || d.error || `Noonlight error ${r.status}` };
}

/* ---------- one incident ---------- */
export class Incident extends DurableObject {
  async get() { return (await this.ctx.storage.get('s')) || null; }
  async put(s) { await this.ctx.storage.put('s', s); }
  // re-read before writing, so a location that arrived while we waited on Twilio/Noonlight isn't lost
  async patch(fn) { const s = await this.get(); if (s) { fn(s); await this.put(s); } return s; }

  async create(s) {
    if (await this.get()) return { ok: false, error: 'exists' };
    await this.put(s);
    await this.ctx.storage.setAlarm(Date.now() + KEEP_MS);
    const results = await Promise.all(s.contacts.map(async c => ({ name: c.name, ...(await sendSms(this.env, c.phone, alertText(this.env, s))) })));
    await this.patch(x => { x.texts = results; });
    return { ok: true, results };
  }

  async location(token, p) {
    const s = await this.get();
    if (!s || !sameKey(token, s.token)) return { ok: false, error: 'not found' };
    if (s.status !== 'active') return { ok: true, status: s.status };
    s.points.push(p); if (s.points.length > MAX_POINTS) s.points.splice(0, s.points.length - MAX_POINTS);
    // pass it on to Noonlight, at most every 10 seconds (their guidance)
    let nl = null;
    const plan = s.noonlight?.id && noonlightBase(this.env, s.noonlight.mode);
    const forward = plan?.token && s.noonlight.status === 'ACTIVE' && Date.now() - (s.noonlight.lastLoc || 0) >= 10000 && p.acc <= 1000;
    if (forward) s.noonlight.lastLoc = Date.now();
    await this.put(s);
    if (forward) nl = await noonlight(plan, `/alarms/${s.noonlight.id}/locations`, { coordinates: { lat: p.lat, lng: p.lng, accuracy: Math.max(p.acc, 5) } });
    return { ok: true, status: s.status, noonlight: nl ? nl.ok : undefined };
  }

  async dispatch(token, kind) {
    const s = await this.get();
    if (!s || !sameKey(token, s.token)) return { ok: false, error: 'not found' };
    if (s.status !== 'active') return { ok: false, error: 'This alert was already cancelled.' };
    if (s.noonlight?.id) return { ok: true, already: true, mode: s.noonlight.mode };
    const plan = noonlightPlan(this.env);
    if (this.dispatching) return { ok: true, already: true, mode: plan.mode };
    this.dispatching = true;
    try { return await this.#dispatch(s, plan, kind); } finally { this.dispatching = false; }
  }

  async #dispatch(s, plan, kind) {
    let res;
    if (plan.mode === 'off') res = { ok: false, mode: 'off', error: plan.why };
    else {
      const last = s.points[s.points.length - 1];
      if (!last) res = { ok: false, mode: plan.mode, error: 'No location yet, so Noonlight cannot be asked to send help.' };
      else if (!s.phone) res = { ok: false, mode: plan.mode, error: 'Noonlight needs your own phone number. Add it in Settings.' };
      else {
        const pin = String(Math.floor(1000 + Math.random() * 9000));
        const services = kind === 'medical' ? { medical: true } : kind === 'fire' ? { fire: true } : { police: true };
        const r = await noonlight(plan, '/alarms', {
          name: s.name || 'Dark Alley user',
          phone: s.phone.replace(/\D/g, ''),
          pin,
          services,
          location: { coordinates: { lat: last.lat, lng: last.lng, accuracy: Math.max(last.acc, 5) } }
        });
        if (r.ok) {
          s.noonlight = { id: r.data.id, status: r.data.status || 'ACTIVE', mode: plan.mode, pin, at: Date.now(), lastLoc: Date.now() };
          res = { ok: true, mode: plan.mode, id: r.data.id, note: plan.why };
        } else res = { ok: false, mode: plan.mode, error: r.error };
      }
    }
    await this.patch(x => { x.dispatch = { ...res, at: Date.now() }; if (s.noonlight) x.noonlight = s.noonlight; });
    // cancelled while we were waiting on Noonlight: cancel the alarm we just opened
    const now = await this.get();
    if (res.ok && now?.status !== 'active') {
      const c = await noonlight(plan, `/alarms/${s.noonlight.id}/status`, { status: 'CANCELED', pin: s.noonlight.pin });
      if (c.ok) await this.patch(x => { x.noonlight.status = 'CANCELED'; });
      return { ok: false, mode: plan.mode, error: 'The alert was cancelled, so the help request was cancelled too.' };
    }
    if (res.ok) await Promise.all(s.contacts.map(c => sendSms(this.env, c.phone, dispatchText(this.env, s, plan.mode))));
    return res;
  }

  async cancel(token) {
    const s = await this.get();
    if (!s || !sameKey(token, s.token)) return { ok: false, error: 'not found' };
    if (s.status !== 'active') return { ok: true, already: true };
    s.status = 'safe'; s.endedAt = Date.now();
    await this.put(s);
    let nl;
    if (s.noonlight?.id && s.noonlight.status === 'ACTIVE') {
      const plan = noonlightBase(this.env, s.noonlight.mode);
      nl = plan.token ? await noonlight(plan, `/alarms/${s.noonlight.id}/status`, { status: 'CANCELED', pin: s.noonlight.pin }) : { ok: false, error: 'Noonlight key missing' };
      if (nl.ok) await this.patch(x => { x.noonlight.status = 'CANCELED'; });
    }
    const results = await Promise.all(s.contacts.map(async c => ({ name: c.name, ...(await sendSms(this.env, c.phone, safeText(this.env, s))) })));
    return { ok: true, results, noonlight: nl ? nl.ok : undefined };
  }

  async view() {
    const s = await this.get();
    if (!s) return null;
    return {
      name: s.name, type: s.type, status: s.status, startedAt: s.startedAt, endedAt: s.endedAt || null,
      phone: s.phone || null, points: s.points.slice(-200),
      help: s.noonlight?.id ? { mode: s.noonlight.mode, status: s.noonlight.status } : null,
      test: s.test
    };
  }

  async alarm() { await this.ctx.storage.deleteAll(); }
}

/* ---------- rate limit per app key ---------- */
export class Limiter extends DurableObject {
  async hit(max, windowMs) {
    const now = Date.now();
    const hits = ((await this.ctx.storage.get('h')) || []).filter(t => now - t < windowMs);
    if (hits.length >= max) return false;
    hits.push(now); await this.ctx.storage.put('h', hits);
    return true;
  }
}

/* ---------- private recordings vault (R2) ----------
   Each phone has its own secret device key; recordings live under a folder named by its hash,
   so only that phone (and later, people it grants) can list or download them. */
const MAX_CLIP = 60 * 1024 * 1024;
async function devFolder(req) {
  const k = req.headers.get('x-device') || '';
  if (!/^[A-Za-z0-9]{24,64}$/.test(k)) return null;
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('dark-alley:' + k));
  return [...new Uint8Array(h)].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
}
async function recordings(req, env, path) {
  if (!env.RECORDINGS) return fail(503, 'Cloud storage is not set up on the server yet.');
  const dev = await devFolder(req);
  if (!dev) return fail(400, 'Missing device key.');
  let m;
  if (req.method === 'PUT' && (m = path.match(/^\/api\/recordings\/([A-Za-z0-9_-]{1,40})\/(\d{10,16})$/))) {
    const len = Number(req.headers.get('content-length') || 0);
    if (len > MAX_CLIP) return fail(413, 'Clip too big.');
    const type = (req.headers.get('content-type') || 'application/octet-stream').slice(0, 80);
    const ext = type.includes('mp4') ? 'mp4' : type.includes('webm') ? 'webm' : 'bin';
    const key = `${dev}/${m[1]}/${m[2]}.${ext}`;
    const obj = await env.RECORDINGS.put(key, req.body, { httpMetadata: { contentType: type }, customMetadata: { label: clean(decodeURIComponent(req.headers.get('x-label') || ''), 120) } });
    return json({ ok: true, key, size: obj?.size });
  }
  if (req.method === 'GET' && path === '/api/recordings') {
    const out = []; let cursor;
    do {
      const l = await env.RECORDINGS.list({ prefix: dev + '/', cursor, include: ['customMetadata'] });
      l.objects.forEach(o => out.push({ key: o.key.slice(dev.length + 1), size: o.size, at: o.uploaded, label: o.customMetadata?.label || '' }));
      cursor = l.truncated ? l.cursor : null;
    } while (cursor && out.length < 5000);
    return json({ ok: true, recordings: out });
  }
  if (req.method === 'GET' && path === '/api/recordings/file') {
    const k = new URL(req.url).searchParams.get('key') || '';
    if (!/^[A-Za-z0-9_-]{1,40}\/\d{10,16}\.(mp4|webm|bin)$/.test(k)) return fail(400, 'Bad key.');
    const o = await env.RECORDINGS.get(`${dev}/${k}`);
    if (!o) return fail(404, 'Not found.');
    return new Response(o.body, { headers: { 'content-type': o.httpMetadata?.contentType || 'application/octet-stream', 'cache-control': 'private, no-store', ...CORS } });
  }
  return fail(404, 'Not found.');
}

/* ---------- routes ---------- */
const stub = (env, id) => env.INCIDENTS.get(env.INCIDENTS.idFromName(id));
const bearer = req => (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    // public live location page and its data (the id in the link is the secret)
    let m;
    if (req.method === 'GET' && (m = path.match(/^\/l\/([A-Za-z0-9]{8,32})$/))) {
      return new Response(viewerPage(m[1]), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer' } });
    }
    if (req.method === 'GET' && (m = path.match(/^\/api\/view\/([A-Za-z0-9]{8,32})$/))) {
      const v = await stub(env, m[1]).view();
      return v ? json({ ok: true, ...v }) : fail(404, 'This alert has ended or the link is wrong.');
    }
    if (path === '/') return new Response('Dark Alley alert server is running.', { headers: CORS });

    // everything else needs the app key or an incident token
    if ((m = path.match(/^\/api\/incidents\/([A-Za-z0-9]{8,32})\/(location|dispatch|cancel)$/)) && req.method === 'POST') {
      const s = stub(env, m[1]), b = await body(req), tok = bearer(req);
      if (m[2] === 'location') { const p = point(b); if (!p) return fail(400, 'Bad location.'); const r = await s.location(tok, p); return r.ok ? json(r) : fail(404, r.error); }
      if (m[2] === 'dispatch') { const r = await s.dispatch(tok, clean(b.kind, 10)); return json(r, r.ok ? 200 : (r.error === 'not found' ? 404 : 502)); }
      const r = await s.cancel(tok); return r.ok ? json(r) : fail(404, r.error);
    }

    if (!env.APP_KEY) return fail(503, 'The server has no APP_KEY yet. Run: npx wrangler secret put APP_KEY');
    if (!sameKey(req.headers.get('x-app-key') || '', env.APP_KEY)) return fail(401, 'Wrong app key.');

    if (path.startsWith('/api/recordings')) return recordings(req, env, path);

    if (path === '/api/health' && req.method === 'GET') {
      const plan = noonlightPlan(env);
      return json({ ok: true, sms: env.SMS_PROVIDER || 'log', smsReady: smsReady(env), noonlight: plan.mode, noonlightNote: plan.why, cloud: !!env.RECORDINGS, test: env.TEST_LABEL !== 'no' });
    }

    if (path === '/api/test-text' && req.method === 'POST') {
      const b = await body(req), to = normPhone(b.phone);
      if (!to) return fail(400, 'That phone number does not look right.');
      if (!(await env.LIMITS.get(env.LIMITS.idFromName('test')).hit(20, 3600e3))) return fail(429, 'Too many test texts this hour.');
      const r = await sendSms(env, to, inviteText(env, clean(b.contactName, 40), clean(b.name, 40)));
      return r.ok ? json(r) : fail(502, r.error);
    }

    if (path === '/api/incidents' && req.method === 'POST') {
      const b = await body(req);
      const seen = new Set();
      const contacts = (Array.isArray(b.contacts) ? b.contacts : []).slice(0, MAX_CONTACTS)
        .map(c => ({ name: clean(c?.name, 40) || 'Contact', phone: normPhone(c?.phone) }))
        .filter(c => c.phone && !seen.has(c.phone) && seen.add(c.phone));
      const max = Number(env.MAX_ALERTS_PER_HOUR) || 6;
      if (!(await env.LIMITS.get(env.LIMITS.idFromName('alerts')).hit(max, 3600e3))) return fail(429, `More than ${max} alerts this hour. Wait a bit and try again.`);
      const id = newId(), token = newToken(), p = point(b);
      const s = {
        id, token, url: `${url.origin}/l/${id}`,
        name: clean(b.name, 40) || 'Your contact', phone: normPhone(b.phone) || '',
        type: clean(b.type, 60) || 'Unknown threat', status: 'active', startedAt: Date.now(),
        contacts, points: p ? [p] : [], test: env.TEST_LABEL !== 'no'
      };
      const r = await stub(env, id).create(s);
      if (!r.ok) return fail(500, 'Could not start the alert, try again.');
      return json({ ok: true, id, token, url: s.url, results: r.results, sms: env.SMS_PROVIDER || 'log' });
    }

    return fail(404, 'Not found.');
  }
};
