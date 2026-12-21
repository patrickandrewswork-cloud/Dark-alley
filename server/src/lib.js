/* Small pure helpers, kept apart so they can be tested with plain Node. */

// US-first phone cleanup: "404 555 0123" -> "+14045550123". Returns '' if it can't be a real number.
export function normPhone(v) {
  const s = String(v ?? '').trim();
  const d = s.replace(/\D/g, '');
  let out;
  if (s.startsWith('+')) out = '+' + d;
  else if (d.length === 10) out = '+1' + d;
  else if (d.length === 11 && d[0] === '1') out = '+' + d;
  else return '';
  return /^\+[1-9]\d{7,14}$/.test(out) ? out : '';
}

const ABC = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no look-alikes
function rand(n) {
  const b = crypto.getRandomValues(new Uint8Array(n));
  let s = ''; for (const x of b) s += ABC[x % ABC.length];
  return s;
}
export const newId = () => rand(14);     // ~80 bits: the live page link
export const newToken = () => rand(32);  // lets only this phone update or cancel the alert

export function sameKey(a, b) {
  a = String(a); b = String(b);
  if (!a || !b) return false;
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

const tag = env => (env.TEST_LABEL === 'no' ? '' : 'TEST ');

export function alertText(env, s) {
  return `${tag(env)}DARK ALLEY ALERT: ${s.name} may be in danger (${s.type}). Live location: ${s.url} ` +
    `Call ${s.name} now. If there's no answer, call 911.`;
}
export function safeText(env, s) {
  return `${tag(env)}Dark Alley: ${s.name} cancelled the alert and is safe. False alarm, no action needed.`;
}
export function dispatchText(env, s, mode) {
  return mode === 'live'
    ? `Dark Alley: ${s.name} asked for emergency help. A Noonlight dispatcher is contacting police. Live location: ${s.url}`
    : `${tag(env)}Dark Alley: ${s.name}'s alert reached level 3. This is a practice run, so NO police were sent. If you think it's real, call 911. ${s.url}`;
}
export function inviteText(env, contactName, name) {
  return `Hi${contactName ? ' ' + contactName : ''}, ${name || 'a friend'} added you as a trusted contact in the Dark Alley safety app. ` +
    `If they're ever in danger you'll get a text like this with their live location. Reply STOP to opt out.`;
}

// Decide which Noonlight server to use. Live needs three things on purpose, so it can't switch on by accident.
export function noonlightBase(env, mode) {
  if (mode === 'live') return { mode, base: env.NOONLIGHT_LIVE_URL || 'https://api.noonlight.com/dispatch/v1', token: env.NOONLIGHT_LIVE_TOKEN };
  if (mode === 'sandbox') return { mode, base: env.NOONLIGHT_SANDBOX_URL || 'https://api-sandbox.noonlight.com/dispatch/v1', token: env.NOONLIGHT_SANDBOX_TOKEN };
  return { mode: 'off' };
}
export function noonlightPlan(env) {
  const want = env.NOONLIGHT_MODE || 'sandbox';
  if (want === 'off') return { mode: 'off', why: 'Noonlight is turned off on the server.' };
  if (want === 'live') {
    if (env.LIVE_DISPATCH === 'yes' && env.NOONLIGHT_LIVE_TOKEN) return { ...noonlightBase(env, 'live'), why: 'LIVE: real dispatchers and police.' };
    if (env.NOONLIGHT_SANDBOX_TOKEN) return { ...noonlightBase(env, 'sandbox'), why: 'Live was asked for but is not fully switched on, so the practice server was used.' };
    return { mode: 'off', why: 'Live dispatch is not fully switched on.' };
  }
  if (!env.NOONLIGHT_SANDBOX_TOKEN) return { mode: 'off', why: 'No Noonlight practice key on the server yet.' };
  return { ...noonlightBase(env, 'sandbox'), why: 'Practice server: no real police are sent.' };
}
