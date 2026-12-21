/* Dark Alley prototype. Without an alert server everything is simulated. With one (Settings > Alert server),
   contacts get real texts with a live location link, and level 3 opens a Noonlight alarm on the server
   (practice/sandbox unless the server owner turns live dispatch on). */
{
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm = s => ' ' + String(s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';

/* ---------- saved settings ---------- */
const DEFAULTS = {
  contacts: [],
  codes: [
    { phrase: 'is it going to rain later', level: 1 },
    { phrase: 'I should have brought my umbrella', level: 2 },
    { phrase: 'tell grandma I said hi', level: 3 }
  ],
  safeWord: 'pineapple',
  threats: [
    ['drop the phone',3],['drop your phone',3],['put the phone down',3],['hands up',3],['put your hands up',3],
    ['dont move',3],['empty your pockets',3],['give me your',2],['give me the',2],['get out of the car',2],
    ['ill kill you',3],['i will kill you',3],['ill shoot',3],['gun',2],['knife',2],['nobody has to get hurt',3],
    ['get off me',3],['please dont hurt me',3],['dont hurt me',3],['please stop',2],['let me go',3],['im scared',2],['no no no',2],['somebody help',3],['leave me alone',2],['where are you taking me',2],['let me out',2],['call the police',7],['call 911',7],['call nine one one',7],['call the cops',7],['help help help',7],['help help',4],['help me',3],['help',2],['shut up',1],['stop',1]
  ].map(([phrase, w]) => ({ phrase, w })),
  announce: true,
  announceText: 'For everyone’s safety, this ride is being recorded.',
  shout: true,
  discreet: true,
  cancelSec: 5,
  pin: '1234',
  duressPin: '9999',
  bufSec: 120,
  vision: true,
  camSrc: 'phone',
  me: '',
  myPhone: '',
  server: ''
};
let S;
try { S = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem('da.v1') || '{}')); } catch { S = { ...DEFAULTS }; }
// add distress phrases for people whose phrases were saved before they existed
if (!S.v2) {
  const have = new Set(S.threats.map(t => norm(t.phrase)));
  DEFAULTS.threats.forEach(t => { if (!have.has(norm(t.phrase))) S.threats.push({ ...t }); });
  S.v2 = true;
  try { localStorage.setItem('da.v1', JSON.stringify(S)); } catch {}
}
// v3: "call the police" and repeated "help" go straight to the top, 5 second cancel window
if (!S.v3) {
  const have = new Set(S.threats.map(t => norm(t.phrase)));
  DEFAULTS.threats.forEach(t => { if (!have.has(norm(t.phrase))) S.threats.push({ ...t }); });
  if (+S.cancelSec === 10) S.cancelSec = 5;
  S.v3 = true;
  try { localStorage.setItem('da.v1', JSON.stringify(S)); } catch {}
}
const save = () => { try { localStorage.setItem('da.v1', JSON.stringify(S)); } catch {} };

/* ---------- log ---------- */
let LOG = [];
try { LOG = JSON.parse(localStorage.getItem('da.log') || '[]'); } catch {}
function log(kind, text) {
  LOG.unshift({ t: Date.now(), kind, text });
  LOG = LOG.slice(0, 200);
  try { localStorage.setItem('da.log', JSON.stringify(LOG)); } catch {}
  renderLog();
}
function renderLog() {
  $('log').innerHTML = LOG.length ? LOG.map(e => `<li><time>${new Date(e.t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time><span class="k-${esc(e.kind)}">${esc(e.text)}</span></li>`).join('')
    : '<li><span></span><span style="color:var(--dim)">No activity yet.</span></li>';
}

/* ---------- recordings store (IndexedDB) ---------- */
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    try {
      const r = indexedDB.open('darkalley', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('clips', { keyPath: 'id', autoIncrement: true });
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    } catch (e) { rej(e); }
  });
  return dbp;
}
async function putClip(c) {
  try { const d = await db(); await new Promise((res, rej) => { const tx = d.transaction('clips', 'readwrite'); tx.objectStore('clips').add(c); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); }
  catch (e) { log('info', 'Could not save a clip on this phone: ' + e); }
  renderClips();
}
async function allClips() {
  try { const d = await db(); return await new Promise((res, rej) => { const r = d.transaction('clips').objectStore('clips').getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
  catch { return []; }
}
async function delClip(id) {
  try { const d = await db(); await new Promise(res => { const tx = d.transaction('clips', 'readwrite'); tx.objectStore('clips').delete(id); tx.oncomplete = res; }); } catch {}
  renderClips();
}
const urls = [];
async function renderClips() {
  const list = (await allClips()).sort((a, b) => b.t - a.t);
  urls.splice(0).forEach(u => URL.revokeObjectURL(u));
  if (!list.length) { $('clips').innerHTML = '<p class="note" style="margin:0">Nothing saved yet.</p>'; return; }
  $('clips').innerHTML = list.map(c => {
    const u = URL.createObjectURL(c.blob); urls.push(u);
    const media = c.kind === 'video' ? `<video controls playsinline src="${u}"></video>` : `<audio controls src="${u}"></audio>`;
    const where = c.cloud ? '☁ Backed up to your private cloud' : c.keep ? 'Kept · waiting to back up' : c.inc ? 'On this phone only · deleted after a safe trip' : '';
    return `<div class="clip"><div class="row"><b style="font-size:14px">${esc(c.label)}${where ? `<br><small style="color:var(--dim);font-weight:400">${where}</small>` : ''}</b><small class="fit" style="color:var(--dim)">${new Date(c.t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })}</small></div>${media}<div class="row"><button class="btn sm ghost fit" data-share="${c.id}">Share</button><button class="btn sm ghost fit" data-del="${c.id}">Delete</button></div></div>`;
  }).join('');
}
$('clips').addEventListener('click', async e => {
  const del = e.target.dataset.del, sh = e.target.dataset.share;
  if (del) delClip(+del);
  if (sh) {
    const c = (await allClips()).find(x => x.id === +sh); if (!c) return;
    const ext = (c.blob.type.includes('mp4') ? 'mp4' : 'webm');
    const file = new File([c.blob], `dark-alley-${c.t}.${ext}`, { type: c.blob.type });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: 'Dark Alley recording' });
      else log('info', 'Sharing files is not supported in this browser.');
    } catch {}
  }
});

/* ---------- rolling recorder ---------- */
function pickMime(kind) {
  if (typeof MediaRecorder === 'undefined') return null;
  const opts = kind === 'video' ? ['video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'] : ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];
  return opts.find(m => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
}
class Rolling {
  constructor(stream, kind, onChange) { this.stream = stream; this.kind = kind; this.seg = 10000; this.buf = []; this.keep = null; this.on = false; this.onChange = onChange || (() => {}); }
  start() { if (this.on) return; this.on = true; this.next(); }
  next() {
    if (!this.on) return;
    const mime = pickMime(this.kind); if (mime === null) { log('info', 'Recording is not supported in this browser.'); this.on = false; return; }
    let r;
    // 720p at about 1.2 Mbps: roughly 9 MB a minute, clear enough for faces and plates
    const opts = this.kind === 'video' ? { videoBitsPerSecond: 1200000, audioBitsPerSecond: 64000 } : { audioBitsPerSecond: 64000 };
    try { r = new MediaRecorder(this.stream, mime ? { mimeType: mime, ...opts } : opts); } catch (e) { log('info', 'Recorder failed to start: ' + e.message); this.on = false; return; }
    const chunks = [];
    r.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    r.onstop = () => {
      const fl = r.flush; if (!chunks.length) return;
      const seg = { t: Date.now(), blob: new Blob(chunks, { type: r.mimeType || chunks[0].type }) };
      if (fl) this.store(seg, fl.label, fl); else this.push(seg);
    };
    r.start(); this.r = r;
    this.timer = setTimeout(() => { try { r.stop(); } catch {} this.next(); }, this.seg);
  }
  push(s) {
    if (this.keep) { this.store(s, this.keep); return; }
    this.buf.push(s);
    const max = Math.max(1, Math.round(S.bufSec * 1000 / this.seg));
    while (this.buf.length > max) this.buf.shift();
    this.onChange();
  }
  store(s, label, o = {}) {
    // incident clips wait on the phone; they go to the cloud once an alert screen has shown,
    // and are deleted at the end of a safe trip if one never did. Manual saves (o.manual) and
    // the last piece of a kept incident (o.inc) are always kept.
    const keep = !!(o.manual || o.inc || VAULT.keep);
    putClip({ t: s.t, kind: this.kind, label, blob: s.blob, inc: o.manual ? null : (o.inc || VAULT.inc), keep, cloud: false }).then(() => { if (keep) uploadSoon(); });
  }
  // finish the segment being recorded right now and keep it (used when a kept alert is cancelled)
  flushNow(inc) {
    if (!this.keep || !this.r || this.r.state !== 'recording') return;
    this.r.flush = { label: this.keep, inc }; clearTimeout(this.timer);
    try { this.r.stop(); } catch {}
    this.next();
  }
  lock(label) { this.keep = label; this.buf.splice(0).forEach(s => this.store(s, label)); this.onChange(); }
  unlock() { this.keep = null; this.onChange(); }
  saveNow(label) {
    const n = this.buf.length; this.buf.splice(0).forEach(s => this.store(s, label, { manual: true }));
    if (this.r && this.r.state === 'recording') { this.r.flush = { label, manual: true }; try { this.r.stop(); } catch {} clearTimeout(this.timer); this.next(); }
    return n;
  }
  bufferedSec() { return this.buf.length * this.seg / 1000; }
  stop() { this.on = false; clearTimeout(this.timer); try { if (this.r && this.r.state !== 'inactive') this.r.stop(); } catch {} }
}
/* ---------- private cloud vault ----------
   Until an alert screen shows, incident recordings stay on the phone only. The moment one shows
   (even if it's cancelled), everything from that incident is kept and uploaded, and new segments
   upload as they're recorded. */
const VAULT = { inc: null, keep: false, busy: false, timer: null, warned: false };
if (!S.deviceKey) { S.deviceKey = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 56]).join(''); save(); }
async function updClip(c) {
  try { const d = await db(); await new Promise((res, rej) => { const tx = d.transaction('clips', 'readwrite'); tx.objectStore('clips').put(c); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); } catch {}
}
async function keepIncident(why) {
  if (VAULT.keep) return; VAULT.keep = true;
  for (const c of await allClips()) if (c.inc && c.inc === VAULT.inc && !c.keep) { c.keep = true; await updClip(c); }
  log('info', `Recording will be kept and backed up to your private cloud (${why}).`);
  uploadSoon(); renderClips();
}
function uploadSoon(ms = 300) { clearTimeout(VAULT.timer); VAULT.timer = setTimeout(uploadAll, ms); }
async function uploadAll() {
  if (VAULT.busy) return; const sv = server();
  const todo = (await allClips()).filter(c => c.keep && !c.cloud).sort((a, b) => a.t - b.t);
  if (!todo.length) return;
  if (!sv) { if (!VAULT.warned) { VAULT.warned = true; log('info', 'Recording kept on this phone. Set up the alert server in Settings to back it up to the cloud.'); } return; }
  VAULT.busy = true; let ok = 0;
  try {
    for (const c of todo) {
      const r = await fetch(`${sv.base}/api/recordings/${c.inc || 'saved'}/${c.t}`, { method: 'PUT', body: c.blob, headers: { 'content-type': c.blob.type || 'video/mp4', 'x-app-key': sv.key, 'x-device': S.deviceKey, 'x-label': encodeURIComponent(c.label || '') } });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `error ${r.status}`);
      c.cloud = true; await updClip(c); ok++;
    }
  } catch (e) {
    log('info', `Cloud backup paused (${e.message}). It will retry.`); uploadSoon(30000);
  } finally { VAULT.busy = false; }
  if (ok) { log('info', `Backed up ${ok} recording${ok > 1 ? 's' : ''} to your private cloud.`); renderClips(); }
}
addEventListener('online', () => uploadSoon(1000));
// end of a trip: if no alert screen ever showed, the incident clips are deleted
async function endTrip() {
  if (ST.level) return; // still mid-incident: keep everything
  let n = 0;
  for (const c of await allClips()) if (c.inc && !c.keep) { await delClip(c.id); n++; }
  if (n) log('info', `Safe trip: deleted ${n} recording${n > 1 ? 's' : ''} that never reached an alert.`);
  VAULT.inc = null; VAULT.keep = false;
}

/* ---------- threat engine ---------- */
const LV = [
  { name: 'All clear', desc: 'Listening quietly. Nothing unusual.', c: 'var(--l0)' },
  { name: 'Tension', desc: 'Recording and backing it up.', c: 'var(--l1)' },
  { name: 'Alert', desc: 'Your trusted contacts have been texted.', c: 'var(--l2)' },
  { name: 'Emergency', desc: 'Emergency help requested.', c: 'var(--l3)' }
];
const ST = { lines: [], listening: false, level: 0, shown: 0, score: 0, lastThreat: 0, hits: [], incident: null, alerted: false, dispatched: false, countdown: null };
const thresholds = [0, 1, 4, 7];

function renderDial() {
  const l = ST.shown, d = $('dial');
  d.style.setProperty('--lc', LV[l].c);
  $('lvlNum').textContent = l;
  $('lvlName').textContent = LV[l].name;
  $('lvlDesc').textContent = ST.listening || l ? LV[l].desc : 'Pick a mode below before a ride or a walk.';
  [...$('steps').children].forEach((el, i) => el.classList.toggle('on', i <= l));
  $('monBtn').textContent = ST.listening ? 'Stop everything' : 'Listen only (no camera)';
  const cl = $('camLvl'); if (cl) { cl.textContent = `Level ${l} · ${LV[l].name}`; cl.style.background = LV[l].c; cl.style.color = '#0d1014'; }
  $('monPill').textContent = ST.listening ? (SR ? 'Listening' : 'Test box only') : 'Monitor off';
  $('monPill').className = 'pill' + (ST.listening ? ' live' : '');
  const rec = !!(audioRec && audioRec.on) || !!(videoRec && videoRec.on && videoRec.keep);
  $('recPill').hidden = !rec;
}

function classify() {
  const t = ST.hits.join(' ');
  if (/gun|shoot|knife/.test(t)) return 'Possible armed robbery or weapon';
  if (/taking me|let me out/.test(t)) return 'Possible kidnapping';
  if (/get off me|leave me alone|hurt me|let me go|scared|please stop/.test(t)) return 'Possible assault';
  if (/phone|hands up|pockets|give me|dont move/.test(t)) return 'Possible robbery';
  if (/police|911|nine one one|cops|help/.test(t)) return 'Cry for help, possible assault';
  if (/shout/.test(t)) return 'Loud argument';
  if (/panic button/.test(t)) return 'Pressed the panic button';
  if (/code phrase/.test(t)) return 'Used a secret help phrase';
  return 'Unknown threat';
}

function addThreat(w, reason, note = '') {
  ST.score = Math.round((ST.score + w) * 10) / 10; ST.lastThreat = Date.now(); ST.hits.push(reason);
  log('threat', `Heard “${reason}”${note} (+${w}). Threat score ${ST.score}.`);
  let n = 0; thresholds.forEach((th, i) => { if (ST.score >= th) n = i; });
  if (n > ST.level) raise(n, { silent: false, why: reason });
}

function raise(n, { silent, why }) {
  const from = ST.level; if (n <= from) return;
  ST.level = n;
  if (!(silent && S.discreet)) ST.shown = Math.max(ST.shown, n);
  ST.score = Math.max(ST.score, thresholds[n]);
  if (from < 1) startIncident(why);
  if (n >= 2) {
    if (silent) { // code phrase: act right away, no countdown, no visible change
      if (n >= 2) sendAlert();
      if (n >= 3) dispatch();
    } else startCountdown();
  }
  renderDial();
}

async function startIncident(why) {
  ST.incident = 'Incident ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (!VAULT.inc) { VAULT.inc = 'i' + Date.now(); VAULT.keep = false; }
  ST.hits = ST.hits.length ? ST.hits : [why];
  log('threat', `Level 1: tension (${why}). Recording started.`);
  if (videoRec && videoRec.on) { videoRec.lock(ST.incident + ' · camera video'); }
  else {
    const s = await getMic(); if (!s) { log('info', 'Microphone recording is not available here, so nothing was recorded.'); return; }
    if (!audioRec || !audioRec.on) { audioRec = new Rolling(composed(null, s), 'video', renderDial); audioRec.start(); }
    audioRec.lock(ST.incident + ' · audio + summary video');
  }
  renderDial();
}

/* countdown with cancel window */
function startCountdown() {
  const target = ST.level >= 3 ? 3 : 2;
  if ((target === 2 && ST.alerted) || (target === 3 && ST.dispatched)) return;
  $('cdTitle').textContent = target === 3 ? 'Requesting emergency dispatch' : 'Texting your trusted contacts';
  $('cdText').textContent = `Say your safe word “${S.safeWord}” or tap cancel to stop.`;
  if (ST.countdown) return; // already running: the title now shows the higher level
  let left = S.cancelSec; $('cdN').textContent = left; $('cd').classList.add('on');
  $('cdPin').hidden = true; $('cdCancel').hidden = false; $('cdPinIn').value = '';
  try { localStorage.daPending = JSON.stringify({ level: ST.level, at: Date.now(), why: classify() }); } catch {}
  keepIncident('an alert screen came up');
  vibrate([200, 100, 200]);
  ST.countdown = setInterval(() => {
    left--; $('cdN').textContent = left;
    if (left <= 0) {
      stopCountdown();
      if (ST.level >= 2) sendAlert();
      if (ST.level >= 3) dispatch();
    }
  }, 1000);
}
function stopCountdown() { clearInterval(ST.countdown); ST.countdown = null; $('cd').classList.remove('on'); try { localStorage.removeItem('daPending'); } catch {} }
// Send right away, skipping what is left of the countdown.
function sendNow(why) {
  if (!ST.countdown) return;
  log('alert', `Sending now: ${why}.`);
  stopCountdown();
  if (ST.level >= 2) sendAlert();
  if (ST.level >= 3) dispatch();
}
// If the phone is knocked away, locked or the app is closed during a countdown, nobody can cancel
// it, so the alert goes out at once instead of waiting.
document.addEventListener('visibilitychange', () => { if (document.hidden) sendNow('the app left the screen during the countdown'); });
addEventListener('pagehide', () => sendNow('the app was closed during the countdown'));
// Duress PIN: looks exactly like a normal cancel, but the alert goes out quietly.
function duress() {
  const lvl = Math.max(ST.level, 2);
  stopCountdown();
  ST.level = Math.max(ST.level, 3); ST.shown = 0;
  log('code', 'Duress PIN entered. Screen shows all clear while help is sent quietly.');
  sendAlert(); if (lvl >= 2) dispatch();
  renderDial();
}

function where() {
  if (LOC.c && Date.now() - LOC.t < 60000) return Promise.resolve(LOC.c);
  return new Promise(res => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(p => res(p.coords), () => res(null), { enableHighAccuracy: true, timeout: 6000, maximumAge: 30000 });
  });
}
/* ---------- alert server: real texts, live location, Noonlight ---------- */
const SRV = { inc: null, creating: null, timer: null, lastSent: 0, lastC: null };
function server() {
  if (!S.server) return null;
  try {
    const u = new URL(S.server.trim());
    const key = new URLSearchParams(u.hash.slice(1)).get('key') || u.searchParams.get('key');
    const okHost = u.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(u.hostname);
    return key && okHost ? { base: u.origin, key } : null;
  } catch { return null; }
}
async function api(path, { body, token, method = 'POST', timeout = 15000 } = {}) {
  const sv = server(); if (!sv) throw new Error('No alert server set up.');
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(sv.base + path, {
      method, signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'x-app-key': sv.key, ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok && !('mode' in d)) throw new Error(d.error || `Server error ${r.status}`);
    return d;
  } catch (e) { throw new Error(e.name === 'AbortError' ? 'The alert server did not answer in time.' : e.message); }
  finally { clearTimeout(t); }
}
function watchLoc() {
  try { if (navigator.geolocation && LOC.watch == null) LOC.watch = navigator.geolocation.watchPosition(p => { LOC.c = p.coords; LOC.t = Date.now(); }, () => {}, { enableHighAccuracy: true, maximumAge: 10000 }); } catch {}
}
// send the phone's position to the live page every 10 seconds while the alert is on
function streamLoc() {
  watchLoc(); clearInterval(SRV.timer);
  SRV.timer = setInterval(async () => {
    const inc = SRV.inc, c = LOC.c; if (!inc || !c) return;
    const moved = !SRV.lastC || Math.abs(c.latitude - SRV.lastC.latitude) + Math.abs(c.longitude - SRV.lastC.longitude) > 0.00005;
    if (!moved && Date.now() - SRV.lastSent < 30000) return;
    SRV.lastSent = Date.now(); SRV.lastC = c;
    try { const r = await api(`/api/incidents/${inc.id}/location`, { token: inc.token, body: { lat: c.latitude, lng: c.longitude, acc: c.accuracy } }); if (r.status && r.status !== 'active') stopStream(); } catch {}
  }, 10000);
}
function stopStream() { clearInterval(SRV.timer); SRV.timer = null; SRV.lastC = null; }
function smsLink(phones, body) {
  const to = phones.map(p => p.replace(/[^\d+]/g, ''));
  return to.length > 1 ? `sms:/open?addresses=${to.join(',')}&body=${encodeURIComponent(body)}` : `sms:${to[0] || ''}&body=${encodeURIComponent(body)}`;
}
// when the server can't be reached, put a one-tap backup on screen
const BACKUP = [];
function backup(html) { const b = $('backup'); if (!b) return; BACKUP.push(html); b.innerHTML = BACKUP.map(h => `<div>${h}</div>`).join(''); b.hidden = false; }
function hideBackup() { BACKUP.length = 0; const b = $('backup'); if (b) b.hidden = true; }
function renderServer(msg) {
  const sv = server(), pill = document.querySelector('header .sim');
  if (pill) { pill.textContent = sv ? 'Real texts on' : 'Test mode'; pill.title = sv ? 'Trusted contacts get real texts. Emergency dispatch is practice-only unless the server owner turns it on.' : 'No real texts or 911 calls are made'; pill.classList.toggle('real', !!sv); }
  const st = $('srvStatus'); if (st) st.textContent = msg || (sv ? 'Saved. Tap Check connection.' : S.server ? 'That link is missing its key. Paste the whole link.' : 'Not set up. Alerts are simulated.');
}

async function sendAlert() {
  if (ST.alerted) return; ST.alerted = true;
  keepIncident('contacts were alerted');
  if (!S.contacts.length) log('alert', 'Level 2 reached, but you have no trusted contacts yet. Add one in Contacts.');
  if (server()) { SRV.creating = createIncident(); await SRV.creating; return; }
  const c = await where(), type = classify();
  const loc = c ? `https://maps.apple.com/?ll=${c.latitude.toFixed(5)},${c.longitude.toFixed(5)}` : '(location unavailable)';
  const msg = `Dark Alley alert: I may be in danger. ${type}. My location: ${loc}. Please call me now.`;
  S.contacts.forEach(k => log('alert', `SIMULATED text to ${k.name} (${k.phone}): “${msg}”`));
  log('alert', 'No real text was sent. Set up the alert server in Settings to send real texts.');
}
// starts the alert on the server: texts contacts and opens the live location page
async function createIncident() {
  const c = await where(), type = classify();
  try {
    const d = await api('/api/incidents', { body: { name: S.me || 'Your contact', phone: S.myPhone, type, contacts: S.contacts.map(k => ({ name: k.name, phone: k.phone })), ...(c ? { lat: c.latitude, lng: c.longitude, acc: c.accuracy } : {}) } });
    if (!ST.alerted) { api(`/api/incidents/${d.id}/cancel`, { token: d.token }).catch(() => {}); return null; } // cancelled while sending
    SRV.inc = { id: d.id, token: d.token, url: d.url };
    (d.results || []).forEach(r => log('alert', r.ok ? (r.simulated ? `Server is in log-only mode, so ${r.name} was not really texted.` : `Texted ${r.name} your live location.`) : `Could not text ${r.name}: ${r.error}`));
    log('alert', `Live location page: ${d.url}`);
    streamLoc();
    const failed = (d.results || []).filter(r => !r.ok || r.simulated).length;
    if (failed) backup(`${(d.results || []).some(r => r.simulated) ? 'The server can’t send texts yet.' : 'Some texts failed.'} <a href="${esc(smsLink(S.contacts.map(k => k.phone), `I may be in danger (${type}). Live location: ${d.url}`))}">Text my contacts myself</a>`);
    return SRV.inc;
  } catch (e) {
    log('alert', `The alert server did not send the alert (${e.message}). Tap the red bar to text your contacts yourself.`);
    const loc = c ? ` My location: https://maps.apple.com/?ll=${c.latitude.toFixed(5)},${c.longitude.toFixed(5)}` : '';
    backup(`Alert server unreachable. <a href="${esc(smsLink(S.contacts.map(k => k.phone), `I may be in danger (${type}).${loc} Please call me now.`))}">Text my contacts now</a>`);
    return null;
  }
}
async function dispatch() {
  if (ST.dispatched) return; ST.dispatched = true;
  keepIncident('emergency help was requested');
  if (server()) {
    if (!SRV.creating) { ST.alerted = true; SRV.creating = createIncident(); }
    const inc = await SRV.creating;
    if (inc) {
      try {
        const r = await api(`/api/incidents/${inc.id}/dispatch`, { token: inc.token, body: { kind: 'police' } });
        if (r.ok && r.mode === 'live') log('dispatch', 'Emergency help requested. A Noonlight dispatcher will call you and send police to your live location.');
        else if (r.ok) log('dispatch', 'Practice dispatch sent to Noonlight’s test server. NO real police were sent. Call 911 if you need help.');
        else { log('dispatch', `Emergency dispatch did not go through: ${r.error} Call 911 yourself.`); backup('Emergency dispatch is not on. <a href="tel:911">Call 911</a>'); }
      } catch (e) { log('dispatch', `Emergency dispatch failed (${e.message}). Call 911 yourself.`); backup('Emergency dispatch failed. <a href="tel:911">Call 911</a>'); }
      releaseRecordings('an emergency was dispatched');
      return;
    }
    log('dispatch', 'Could not reach the alert server to ask for emergency help. Call 911 yourself.');
    backup('Could not ask for help. <a href="tel:911">Call 911</a>');
    return;
  }
  const c = await where();
  log('dispatch', `SIMULATED emergency dispatch: type “${classify()}”, location ${c ? c.latitude.toFixed(5) + ', ' + c.longitude.toFixed(5) : 'unavailable'}, live recording attached. No real 911 or monitoring center was contacted.`);
  releaseRecordings('an emergency was dispatched');
}
function releaseRecordings(why) {
  if (ST.released) return; ST.released = true;
  const rel = S.contacts.filter(c => c.release);
  if (!rel.length) { log('dispatch', `Recordings would be released because ${why}, but nobody has release access. Turn it on in Contacts.`); return; }
  rel.forEach(c => log('dispatch', `SIMULATED: ${c.name} can now open your recordings vault and share it with police, because ${why}.`));
}

function resetAll(how) {
  const wasAlerted = ST.alerted;
  stopCountdown();
  if (ST.level || ST.score) log('cancel', `Cancelled by ${how}. Back to all clear.`);
  const inc = SRV.inc; SRV.inc = null; SRV.creating = null; stopStream(); hideBackup();
  if (inc) api(`/api/incidents/${inc.id}/cancel`, { token: inc.token })
    .then(r => { log('cancel', `Texted your contacts that you’re safe.${r.noonlight ? ' The Noonlight request was cancelled.' : ''}`); })
    .catch(e => { log('cancel', `Could not tell the server you’re safe (${e.message}). Text your contacts yourself.`); backup(`Tell your contacts you’re safe: <a href="${esc(smsLink(S.contacts.map(k => k.phone), 'False alarm, I’m safe now.'))}">Send text</a>`); });
  else if (wasAlerted && !server()) S.contacts.forEach(k => log('cancel', `SIMULATED text to ${k.name}: “False alarm, I’m safe now.”`));
  for (const k in recent) delete recent[k];
  if (VAULT.keep) [audioRec, videoRec].forEach(r => r && r.flushNow(VAULT.inc));
  VAULT.inc = null; VAULT.keep = false;
  ST.level = ST.shown = 0; ST.score = 0; ST.hits = []; ST.alerted = ST.dispatched = ST.released = false; ST.incident = null;
  if (audioRec) { audioRec.unlock(); if (!videoRec || !videoRec.on) { audioRec.stop(); audioRec = null; stopComposer(); } }
  if (videoRec) videoRec.unlock();
  renderDial();
}

/* score cools off slowly, but the level never drops on its own */
setInterval(() => {
  if (ST.score > thresholds[ST.level] && Date.now() - ST.lastThreat > 45000) ST.score = Math.max(thresholds[ST.level], ST.score - 0.5);
}, 15000);

/* ---------- hearing: phrases ---------- */
const recent = {};
function once(key) { const now = Date.now(); if (recent[key] && now - recent[key] < 8000) return false; recent[key] = now; return true; }

// true if phrase p appears in n and ends after position `from` (so text we already checked doesn't fire twice)
function hit(n, p, from) { let i = n.indexOf(p); while (i >= 0) { if (i + p.length > from) return true; i = n.indexOf(p, i + 1); } return false; }
function hear(text, final, from = 0) {
  const n = norm(text); if (n.trim() === '') return;
  if (Date.now() < quietUntil) return;   // that was the app's own announcement
  const has = p => hit(n, p, from);
  $('heard').innerHTML = `Heard: <em>${esc(text.length > 120 ? '…' + text.slice(-120) : text)}</em>`;
  if (final) { ST.lines.push(text.trim()); if (ST.lines.length > 3) ST.lines.shift(); }
  if (CI.ask && (has(' im ok ') || has(' i am ok ') || has(' im okay ') || has(norm(S.safeWord)))) { ciAnswer(true); return; }
  if (S.safeWord && has(norm(S.safeWord)) && once('safe')) { resetAll('safe word'); return; }
  for (const c of S.codes) {
    if (has(norm(c.phrase)) && once('code:' + c.phrase)) {
      log('code', `Code phrase for level ${c.level} heard. Acting quietly.`);
      ST.hits.push('code phrase');
      raise(+c.level, { silent: true, why: 'code phrase' });
      if (+c.level === 1 && ST.level >= 1 && !audioRec && !(videoRec && videoRec.on)) startIncident('code phrase');
    }
  }
  // count each threat once; skip a phrase that sits inside a longer match ("hands up" in "put your hands up")
  const hits = S.threats.filter(t => has(norm(t.phrase)));
  hits.filter(t => !hits.some(o => o !== t && norm(o.phrase).length > norm(t.phrase).length && norm(o.phrase).includes(norm(t.phrase))))
    .forEach(t => {
      if (!once('t:' + t.phrase)) return;
      const f = S.shout ? (+t.w >= 4 ? Math.max(1, toneFactor()) : toneFactor()) : 1, w = Math.round(+t.w * f * 10) / 10;
      addThreat(w, t.phrase, f === 1 ? '' : ` in ${toneNow() === 'agitated' ? 'an' : 'a'} ${toneNow()} voice, so it counted ${f === 0.5 ? 'half' : 'extra'}`);
    });
}

/* ---------- microphone + speech ---------- */
/* In the iPhone app (Capacitor), a native listener does speech-to-text. It keeps working with the
   screen locked and lets your music keep playing. In a browser, Safari's own speech API is used. */
const CAP = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() ? window.Capacitor : null;
const NATIVE = CAP && CAP.registerPlugin ? CAP.registerPlugin('DAListener') : null;
const SR = NATIVE || window.SpeechRecognition || window.webkitSpeechRecognition;
let nativeSubs = [];
async function startNativeSpeech() {
  try {
    const p = await NATIVE.authorize();
    if (!p.speech || !p.mic) { log('info', 'Speech recognition or microphone was not allowed. Turn them on in Settings › Dark Alley.'); }
    let last = '';
    nativeSubs.push(await NATIVE.addListener('result', d => {
      const t = d.text || '';
      const from = last && t.startsWith(last) ? norm(last).trimEnd().length : 0;
      hear(t, !!d.final, from); // only words after `from` can trigger phrases
      last = d.final ? '' : t;
    }));
    nativeSubs.push(await NATIVE.addListener('level', d => toneStep(+d.rms || 0, +d.f0 || 0)));
    await NATIVE.start();
  } catch (e) { log('info', 'Native listening failed: ' + (e.message || e)); }
}
async function stopNativeSpeech() { try { await NATIVE.stop(); } catch {} nativeSubs.forEach(h => { try { h.remove(); } catch {} }); nativeSubs = []; }
let rec = null, micStream = null, audioRec = null, videoRec = null, actx = null, shoutTimer = null, wake = null;

async function getMic() {
  if (NATIVE) return null;   // the native listener owns the mic in the iPhone app
  if (micStream && micStream.active) return micStream;
  if (rideStream && rideStream.getAudioTracks().length) return rideStream;
  try { micStream = await navigator.mediaDevices.getUserMedia({ audio: true }); return micStream; }
  catch (e) { log('info', 'Microphone was blocked: ' + e.message); return null; }
}

function startSpeech() {
  if (!SR) return;
  rec = new SR(); rec.continuous = true; rec.interimResults = true; rec.lang = 'en-US';
  rec.onresult = e => {
    for (let i = e.resultIndex; i < e.results.length; i++) hear(e.results[i][0].transcript, e.results[i].isFinal);
  };
  rec.onerror = e => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { log('info', 'Speech recognition was not allowed. Check microphone and Siri & Dictation settings.'); ST.listening = false; renderDial(); }
  };
  rec.onend = () => { if (ST.listening) setTimeout(() => { try { rec.start(); } catch {} }, 300); };
  try { rec.start(); } catch {}
}

/* ---------- tone of voice (runs on the phone, nothing is uploaded) ----------
   Reads how loud, how high-pitched and how jumpy voices are compared with the
   room's normal level. Raised, high, fast-changing voices read as agitated. */
const TONE = { level: 0, label: 'calm', sim: null, simUntil: 0, hist: [], base: { rms: [], f0: [] }, agit: 0 };
function toneNow() { return TONE.sim && Date.now() < TONE.simUntil ? TONE.sim : TONE.label; }
function median(a) { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; }
function pitchOf(buf, sr) {
  // simple autocorrelation on every 2nd sample; returns Hz or 0 when no clear voice
  const n = buf.length >> 1, x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = buf[i * 2];
  const fs = sr / 2, minL = Math.floor(fs / 450), maxL = Math.min(n - 1, Math.floor(fs / 75));
  let e = 0; for (let i = 0; i < n; i++) e += x[i] * x[i]; if (e < 1e-4) return 0;
  let best = 0, lag = 0;
  for (let l = minL; l <= maxL; l++) { let c = 0; for (let i = 0; i < n - l; i++) c += x[i] * x[i + l]; if (c > best) { best = c; lag = l; } }
  return best / e > 0.45 && lag ? fs / lag : 0;
}
function toneStep(rms, f0) {
  // learn the room's normal level and the usual voice pitch, slowly
  const B = TONE.base; B.rms.push(rms); if (B.rms.length > 600) B.rms.shift();
  if (f0) { B.f0.push(f0); if (B.f0.length > 300) B.f0.shift(); }
  TONE.hist.push({ rms, f0 }); if (TONE.hist.length > 20) TONE.hist.shift(); // last 2 seconds
  const baseR = Math.max(0.005, median(B.rms)), baseF = median(B.f0) || 160;
  const H = TONE.hist, voiced = H.filter(h => h.f0);
  const loudDb = 20 * Math.log10(Math.max(1e-4, H.reduce((m, h) => m + h.rms, 0) / H.length) / baseR);
  const pitchUp = voiced.length ? 12 * Math.log2(median(voiced.map(h => h.f0)) / baseF) : 0;
  let jump = 0; for (let i = 1; i < voiced.length; i++) jump += Math.abs(12 * Math.log2(voiced[i].f0 / voiced[i - 1].f0));
  jump = voiced.length > 1 ? jump / (voiced.length - 1) : 0;
  const clamp = v => Math.max(0, Math.min(1, v));
  const score = 0.45 * clamp((loudDb - 4) / 14) + 0.35 * clamp(pitchUp / 6) + 0.2 * clamp(jump / 3);
  TONE.level = TONE.level * 0.85 + score * 0.15;
  TONE.label = TONE.level > 0.55 ? 'agitated' : TONE.level > 0.3 ? 'tense' : 'calm';
  // agitated voices for about 3 seconds raise the threat level on their own
  TONE.agit = toneNow() === 'agitated' ? TONE.agit + 1 : Math.max(0, TONE.agit - 2);
  if (TONE.agit >= 30 && once('shout')) { TONE.agit = 0; addThreat(1, 'agitated, raised voices'); }
  renderTone();
}
function startTone(stream) {
  if (!S.shout || !stream) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume();
    const src = actx.createMediaStreamSource(stream), an = actx.createAnalyser(); an.fftSize = 2048; src.connect(an); toneAn = an;
    const buf = new Float32Array(an.fftSize);
    clearInterval(shoutTimer);
    shoutTimer = setInterval(() => {
      an.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) s += v * v;
      const rms = Math.sqrt(s / buf.length), f0 = rms > 0.01 ? pitchOf(buf, actx.sampleRate) : 0;
      toneStep(rms, f0);
    }, 100);
  } catch {}
}
function renderTone() {
  const t = toneNow(), el = $('tonePill'); if (!el) return;
  el.hidden = !(ST.listening || TONE.sim);
  el.textContent = 'Voice tone: ' + t;
  el.style.background = t === 'agitated' ? '#3a1418' : t === 'tense' ? '#3a2e10' : '#12301f';
  el.style.color = t === 'agitated' ? '#ff8b95' : t === 'tense' ? '#ffd98a' : '#8fe3b5';
}
function toneFactor() { const t = toneNow(); return t === 'agitated' ? 1.5 : t === 'calm' ? 0.5 : 1; }

async function startMonitor() {
  ST.listening = true; renderDial();
  if (S.announce && mode === 'ride') speak(S.announceText);
  try { wake = await navigator.wakeLock.request('screen'); } catch {}
  if (NATIVE) startNativeSpeech(); else if (SR) startSpeech();
  watchLoc();
  if (S.shout && !NATIVE) startTone(await getMic());
  log('info', SR ? 'Monitor started. Listening for phrases.' : 'Monitor started, but this browser cannot turn speech into text. Use the test box.');
}
function stopMonitor() {
  ST.listening = false;
  try { rec && rec.stop(); } catch {} rec = null;
  if (NATIVE) stopNativeSpeech();
  clearInterval(shoutTimer); renderTone();
  if (micStream && !ST.level) { micStream.getTracks().forEach(t => t.stop()); micStream = null; }
  try { wake && wake.release(); } catch {} wake = null;
  log('info', 'Monitor stopped.');
  renderDial();
}
// While the app talks (the Ride Mode announcement), the listener ignores what it hears so the app
// doesn't react to its own voice.
let quietUntil = 0;
function speak(t) {
  quietUntil = Date.now() + 1500 + String(t).split(/\s+/).length * 450;
  try { const u = new SpeechSynthesisUtterance(t); u.rate = 1; u.onend = () => { quietUntil = Date.now() + 1200; }; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch {}
}
function vibrate(p) { try { navigator.vibrate && navigator.vibrate(p); } catch {} }

/* ---------- incident video: one file with picture, sound, summary, place and time ----------
   Everything is drawn onto a canvas (camera picture, or a dark card with a sound wave when
   there's no camera), the summary is burned in, and the microphone sound is added. That one
   stream is what gets recorded, so every saved clip is a normal video file a monitoring
   center could take. */
const LOC = { c: null, t: 0, watch: null };
let toneAn = null, comp = null;
function composed(video, audioStream) {
  stopComposer();
  const cv = document.createElement('canvas');
  if (!cv.captureStream) { log('info', 'This browser cannot build the summary video, so the raw recording is kept.'); return audioStream; }
  cv.width = 720; cv.height = 1280;
  const ctx = cv.getContext('2d'), wave = new Float32Array(1024);
  const draw = () => {
    let W = cv.width, H = cv.height;
    if (video && video.videoWidth) {
      const sc = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
      const w = Math.round(video.videoWidth * sc), h = Math.round(video.videoHeight * sc);
      if (w !== W || h !== H) { cv.width = W = w; cv.height = H = h; }
      ctx.drawImage(video, 0, 0, W, H);
    } else {
      ctx.fillStyle = '#0d1014'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#9aa3b1'; ctx.font = '600 30px -apple-system, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Audio recording · no camera', W / 2, H * 0.36);
      if (toneAn) { toneAn.getFloatTimeDomainData(wave); ctx.strokeStyle = '#ff3b4e'; ctx.lineWidth = 4; ctx.beginPath(); for (let i = 0; i < wave.length; i += 4) { const x = i / wave.length * W, y = H * 0.45 + wave[i] * H * 0.18; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke(); }
      ctx.textAlign = 'start';
    }
    const u = Math.max(18, Math.round(Math.min(W, H) / 26)), pad = u;
    const lvC = ['#3ecf8e', '#f2c94c', '#ff8a3d', '#ff3b4e'][ST.level];
    ctx.fillStyle = 'rgba(0,0,0,.62)'; ctx.fillRect(0, 0, W, u * 2.6);
    ctx.fillStyle = '#fff'; ctx.font = `700 ${u}px -apple-system, sans-serif`; ctx.fillText('DARK ALLEY · TEST', pad, u * 1.65);
    ctx.textAlign = 'end'; ctx.font = `500 ${u * 0.85}px -apple-system, sans-serif`; ctx.fillText(new Date().toLocaleString(), W - pad, u * 1.65); ctx.textAlign = 'start';
    const c = LOC.c;
    const rows = [
      [`Level ${ST.level}: ${LV[ST.level].name}`, lvC, 700],
      [`Summary: ${ST.level ? classify() : 'No threat'}`, '#fff', 600],
      [`Voice tone: ${toneNow()}${VIS.text ? ' · Camera sees: ' + VIS.text : ''}`, '#fff', 500],
      [`Location: ${c ? c.latitude.toFixed(5) + ', ' + c.longitude.toFixed(5) + ' (±' + Math.round(c.accuracy) + ' m)' : 'unavailable'}`, '#fff', 500],
      ...ST.lines.slice(-2).map(l => [`Heard: “${l.length > 48 ? l.slice(0, 47) + '…' : l}”`, '#cfd5de', 400])
    ];
    const lh = u * 1.35, bh = rows.length * lh + u;
    ctx.fillStyle = 'rgba(0,0,0,.66)'; ctx.fillRect(0, H - bh, W, bh);
    ctx.fillStyle = lvC; ctx.fillRect(0, H - bh, u * 0.35, bh);
    rows.forEach(([t, col, wt], i) => { ctx.fillStyle = col; ctx.font = `${wt} ${u * 0.9}px -apple-system, sans-serif`; ctx.fillText(t, pad, H - bh + u * 0.6 + lh * (i + 0.75)); });
  };
  draw();
  const out = cv.captureStream(15);
  (audioStream ? audioStream.getAudioTracks() : []).forEach(t => out.addTrack(t));
  comp = { timer: setInterval(draw, 1000 / 15), out };
  return out;
}
function stopComposer() { if (comp) { clearInterval(comp.timer); comp.out.getVideoTracks().forEach(t => t.stop()); comp = null; } }

/* ---------- video AI: watches the camera for danger ----------
   Uses a small object-detection model (COCO-SSD) that runs on the phone. It can see people,
   knives and bats, and notices someone coming at the camera fast. It cannot recognise guns:
   that needs a custom-trained model later. */
const VIS = { det: null, timer: null, hist: [], text: '', loading: null, run: 0 };
// Bundled with the app (vendor/) so it starts in a second or two with no download. The CDN is
// only a fallback if the bundled copy is missing.
const TF_LOCAL = 'vendor/tf.min.js', COCO_LOCAL = 'vendor/coco-ssd.min.js', MODEL_LOCAL = 'vendor/ssdlite/model.json';
const TF_URL = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js';
const COCO_URL = 'https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js';
function loadScript(src) { return new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = () => { sc.remove(); rej(new Error('could not load ' + src)); }; document.head.appendChild(sc); }); }
function visPill(t) { const el = $('visPill'); el.hidden = !t; el.textContent = t; }
// Loads the model once and keeps it. Called at app start so it is ready before the camera opens.
function loadVision() {
  if (VIS.loading) return VIS.loading;
  VIS.loading = (async () => {
    crumb('vision');
    try { await loadScript(TF_LOCAL); await loadScript(COCO_LOCAL); }
    catch { await loadScript(TF_URL); await loadScript(COCO_URL); }
    try { await window.tf.ready(); window.tf.env().set('WEBGL_DELETE_TEXTURE_THRESHOLD', 0); } catch {}
    let det;
    try { det = await window.cocoSsd.load({ base: 'lite_mobilenet_v2', modelUrl: MODEL_LOCAL }); }
    catch { det = await window.cocoSsd.load({ base: 'lite_mobilenet_v2' }); }
    try { const c = document.createElement('canvas'); c.width = c.height = 64; await det.detect(c); } catch {}   // first run builds the GPU programs
    VIS.det = det; if (localStorage.daCrumb === 'vision') crumb('');
    return det;
  })();
  VIS.loading.catch(() => { VIS.loading = null; });
  return VIS.loading;
}
async function startVision(video) {
  if (!S.vision) return;
  crumb('vision'); setTimeout(() => { if (localStorage.daCrumb === 'vision') crumb(''); }, 20000);
  const run = ++VIS.run;
  try {
    if (!VIS.det) visPill('Video AI getting ready…');
    await loadVision();
    if (!rideStream || run !== VIS.run) return;
    log('info', 'Video AI is watching the camera.');
    visPill('Video AI: watching');
    VIS.hist = []; clearInterval(VIS.timer);
    let busy = false;
    VIS.timer = setInterval(async () => {
      if (busy || !video.videoWidth || document.hidden) return; busy = true;
      try { seeFrame(await VIS.det.detect(video, 10, 0.5), video.videoWidth * video.videoHeight); } catch {}
      busy = false;
    }, 700);
  } catch (e) { if (run === VIS.run) visPill('Video AI unavailable'); log('info', 'Video AI could not start: ' + e.message); }
}
// Crash guard: remember the step in progress. If the app restarts in the middle of it, the
// next launch says so and, for the video AI, turns it off so the camera still works.
function crumb(step) { try { if (step) localStorage.daCrumb = step; else localStorage.removeItem('daCrumb'); } catch {} }
function checkCrumb() {
  let p = null; try { p = JSON.parse(localStorage.daPending || 'null'); localStorage.removeItem('daPending'); } catch {}
  if (p) log('dispatch', `The app closed during a level ${p.level} countdown (${p.why}). SIMULATED: ${p.level >= 3 ? 'emergency dispatch and ' : ''}texts to your trusted contacts were sent anyway. No real 911 or texts in test mode.`);
  let c = ''; try { c = localStorage.daCrumb || ''; localStorage.removeItem('daCrumb'); } catch {}
  if (!c) return;
  if (c === 'vision' && S.vision) { S.vision = false; save(); $('sVision').checked = false; log('info', 'The app restarted while the video AI was starting, so the video AI is turned off for now. The camera and listening still work. You can turn it back on in Settings.'); }
  else log('info', `The app restarted while starting the ${c}. Please tell Claude.`);
}
function stopVision() { VIS.run++; clearInterval(VIS.timer); VIS.timer = null; VIS.text = ''; visPill(''); }
function seeFrame(preds, area) {
  const people = preds.filter(p => p.class === 'person');
  const weapons = preds.filter(p => ['knife', 'baseball bat', 'scissors'].includes(p.class));
  const near = people.reduce((m, p) => Math.max(m, p.bbox[2] * p.bbox[3] / area), 0);
  VIS.hist.push({ t: Date.now(), near }); VIS.hist = VIS.hist.filter(h => Date.now() - h.t < 3500);
  weapons.forEach(w => { if (once('v:' + w.class)) addThreat(3, `${w.class} seen on camera`); });
  const before = Math.min(...VIS.hist.map(h => h.near));
  if (near > 0.35 && before < 0.12 && once('v:rush')) addThreat(2, 'someone rushing toward the camera');
  if (people.length >= 3 && near > 0.15 && once('v:group')) addThreat(1, 'several people close by');
  const parts = [];
  if (people.length) parts.push(`${people.length} ${people.length === 1 ? 'person' : 'people'}`);
  weapons.forEach(w => parts.push(w.class));
  VIS.text = parts.length ? parts.join(', ') : 'nobody';
  visPill(`Video AI: ${VIS.text}${weapons.length ? ' ⚠' : ''}`);
}

/* ---------- camera slot: one slot, any camera ----------
   Ride Mode, the video AI and the incident video all read from one <video> element, so any
   camera that can be turned into a picture stream can fill the slot:
     phone      the phone's own front or back camera (follows the mode)
     dev:<id>   any other camera the phone or browser can see (USB, clip-on, Continuity Camera)
     glasses    smart glasses, through the native DAGlasses plugin (Meta glasses first).
                The plugin sends JPEG frames; frameStream() paints them onto a canvas and turns
                that into a normal video stream.
     demo       test only: the phone camera sent through the same frame path the glasses use,
                so the glasses pipeline can be tried without glasses.
   Sound always comes from the phone microphone. If an outside camera drops (glasses taken off,
   battery dead, out of range) the slot switches to the phone camera without stopping the
   recording, because the recorder draws from the <video> element, not from the camera. */
const GLASSES = CAP && CAP.registerPlugin ? CAP.registerPlugin('DAGlasses') : null;
const CAMS = { cur: null, list: [], glassesReady: false, lostTimer: null };
const PHONE_CAM = /front|back|rear|facetime|ultra|tele|dual|triple|wide|desk view|built-?in|integrated/i;
const srcName = id => (CAMS.list.find(c => c.id === id) || { name: 'Camera' }).name;
async function listCameras() {
  const list = [{ id: 'phone', name: 'Phone camera' }];
  if (GLASSES) {
    try { const s = await GLASSES.status(); CAMS.glassesReady = !!s.available; list.push({ id: 'glasses', name: s.available ? `Smart glasses${s.name ? ' · ' + s.name : ''}` : 'Smart glasses (connect in Meta AI app)' }); }
    catch { list.push({ id: 'glasses', name: 'Smart glasses' }); }
  }
  try {
    (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && d.label && !PHONE_CAM.test(d.label))
      .forEach(d => list.push({ id: 'dev:' + d.deviceId, name: 'Outside camera · ' + d.label }));
  } catch {}
  list.push({ id: 'demo', name: 'Glasses demo (test)' });
  CAMS.list = list;
  if (!list.some(c => c.id === S.camSrc)) list.push({ id: S.camSrc, name: 'Last used camera (not found now)' });
  $('camSrc').innerHTML = list.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  $('camSrc').value = S.camSrc;
}
// A video stream fed one picture at a time. push() takes anything drawImage takes.
function frameStream(tag) {
  const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 720;
  if (!cv.captureStream) throw new Error('this browser cannot turn pictures into video');
  const ctx = cv.getContext('2d'), stream = cv.captureStream(15);
  let last = 0, n = 0;
  return {
    stream,
    push(img, w, h) {
      if (w && h && (cv.width !== w || cv.height !== h)) { cv.width = w; cv.height = h; }
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      if (tag) { const u = Math.max(14, cv.height / 30); ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(cv.width - u * 9.5, cv.height - u * 1.9, u * 9.5, u * 1.9); ctx.fillStyle = '#fff'; ctx.font = `600 ${u}px -apple-system, sans-serif`; ctx.fillText(tag, cv.width - u * 9, cv.height - u * 0.6); }
      last = Date.now(); n++;
    },
    age: () => n ? Date.now() - last : 0,
    stop() { stream.getTracks().forEach(t => t.stop()); }
  };
}
async function phoneVideo(withAudio) {
  // In the iPhone app the native listener owns the microphone. Opening it a second time from the
  // web view fights over the mic and can crash the page, so there the camera opens without sound.
  return navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: withAudio && !NATIVE });
}
// Opens a camera. Returns { video: MediaStream with one video track, stop(), lost: () => bool }.
async function openSource(id) {
  if (id === 'phone') { const s = await phoneVideo(false); return { video: s, stop: () => s.getTracks().forEach(t => t.stop()), lost: () => s.getVideoTracks().every(t => t.readyState === 'ended') }; }
  if (id.startsWith('dev:')) {
    const s = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: id.slice(4) }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    return { video: s, stop: () => s.getTracks().forEach(t => t.stop()), lost: () => s.getVideoTracks().every(t => t.readyState === 'ended') };
  }
  if (id === 'demo') {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1008 }, height: { ideal: 756 } } });
    const hv = document.createElement('video'); hv.muted = true; hv.playsInline = true; hv.srcObject = s; try { await hv.play(); } catch {}
    const fs = frameStream('GLASSES DEMO');
    const timer = setInterval(() => { if (hv.videoWidth) fs.push(hv, hv.videoWidth, hv.videoHeight); }, 1000 / 12); // ~12 fps, like a glasses stream
    return { video: fs.stream, stop: () => { clearInterval(timer); fs.stop(); s.getTracks().forEach(t => t.stop()); }, lost: () => fs.age() > 4000 || s.getVideoTracks().every(t => t.readyState === 'ended') };
  }
  if (id === 'glasses') {
    if (!GLASSES) throw new Error('smart glasses need the Dark Alley iPhone app with glasses support turned on');
    const fs = frameStream();
    let busy = false;
    const sub = await GLASSES.addListener('frame', async f => {
      if (busy) return; busy = true;   // drop frames rather than fall behind
      try { const b = await (await fetch('data:image/jpeg;base64,' + f.jpeg)).blob(); const bm = await createImageBitmap(b); fs.push(bm, bm.width, bm.height); bm.close && bm.close(); } catch {}
      busy = false;
    });
    const stateSub = await GLASSES.addListener('state', s => log('info', 'Glasses: ' + s.text));
    await GLASSES.start({ fps: 15 });
    return { video: fs.stream, stop: () => { try { GLASSES.stop(); } catch {} sub.remove(); stateSub.remove(); fs.stop(); }, lost: () => fs.age() > 4000 };
  }
  throw new Error('unknown camera');
}
function watchSource() {
  clearInterval(CAMS.lostTimer);
  CAMS.lostTimer = setInterval(() => { if (CAMS.cur && CAMS.cur.id !== 'phone' && CAMS.cur.lost()) fallbackToPhone(`${srcName(CAMS.cur.id)} stopped sending video`); }, 1500);
}
// Swap the picture under the recorder. The recording, the video AI and the summary keep going.
async function useSource(id, label) {
  const old = CAMS.cur;
  const cam = await openSource(id);
  CAMS.cur = { id, ...cam };
  const audio = rideStream ? rideStream.getAudioTracks() : [];
  rideStream = new MediaStream([...cam.video.getVideoTracks(), ...audio]);
  const v = $('cam'); v.srcObject = cam.video; try { await v.play(); } catch {}
  if (old) old.stop();
  $('camSrcPill').hidden = id === 'phone'; $('camSrcPill').textContent = label || srcName(id).split(' (')[0];
  watchSource();
}
async function fallbackToPhone(why) {
  if (!rideStream || !CAMS.cur || CAMS.cur.id === 'phone') return;
  clearInterval(CAMS.lostTimer);
  log('info', `${why}. Switched to the phone camera so recording keeps going.`);
  vibrate([80, 60, 80]);
  try { CAMS.cur.stop(); } catch {}
  CAMS.cur = null;
  try { await useSource('phone'); } catch (e) { log('info', 'Phone camera could not start either: ' + e.message); }
}

/* ---------- Ride Mode ---------- */
let rideStream = null, facing = 'environment', mode = null;
const MODES = {
  alley: { title: 'Dark Alley Mode', facing: 'environment', note: 'Hold your phone with the back camera facing ahead, or keep it in a chest pocket with the lens out. Wearing smart glasses? Pick them under Camera and they see what you see. The AI listens and watches. Say your code phrase or safe word any time.' },
  ride: { title: 'Ride Mode', facing: 'user', note: 'Mount your phone on the dash with the screen facing the cabin. The front camera records the car like a dash cam while the AI listens.' }
};
// Mode taps are handled one at a time. Tapping back and forth quickly used to open several
// cameras at once, which can run the phone out of memory and blank the screen.
let modeBusy = Promise.resolve(), wantMode = null;
function startMode(m) {
  wantMode = m;
  modeBusy = modeBusy.then(() => wantMode === m ? doStartMode(m) : null).catch(e => log('info', 'Camera switch failed: ' + e.message));
  return modeBusy;
}
async function doStartMode(m) {
  const M = MODES[m]; if (!M) return;
  if (rideStream && mode === m) { showView('ride'); return; }
  if (rideStream) stopRide(true);
  mode = m; facing = M.facing;
  $('camTitle').textContent = M.title; $('camNote').textContent = M.note;
  $('mAlley').classList.toggle('on', m === 'alley'); $('mRide').classList.toggle('on', m === 'ride');
  showView('ride');
  await startRide();
}
document.addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (b) startMode(b.dataset.mode); });
function showView(v) {
  document.querySelectorAll('#nav button').forEach(x => x.setAttribute('aria-current', x.dataset.v === v));
  document.querySelectorAll('main section').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  scrollTo(0, 0);
}
async function startRide() {
  crumb('camera');
  const want = S.camSrc || 'phone';
  try {
    if (want === 'phone') { rideStream = await phoneVideo(true); const s = rideStream; CAMS.cur = { id: 'phone', video: s, stop: () => s.getVideoTracks().forEach(t => t.stop()), lost: () => false }; }
    else {
      let mic = null;
      if (!NATIVE) try { mic = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { log('info', 'Microphone was blocked: ' + e.message); }
      rideStream = mic || new MediaStream();
      try { await useSource(want); log('info', `Camera: ${srcName(want)}.`); }
      catch (e) { log('info', `${srcName(want)} could not start (${e.message}). Using the phone camera instead.`); await useSource('phone'); }
    }
  } catch (e) { log('info', 'Camera was blocked: ' + e.message); $('camPill').textContent = 'Camera blocked'; rideStream = null; return; }
  const v = $('cam'); if (!v.srcObject) v.srcObject = rideStream;
  try { await v.play(); } catch {}
  if (audioRec) { audioRec.stop(); audioRec = null; }
  videoRec = new Rolling(composed(v, rideStream), 'video', renderBuf); videoRec.start();
  if (ST.incident) videoRec.lock(ST.incident + ' · camera video');
  $('rideBtn').textContent = 'Stop ' + (mode ? MODES[mode].title : 'camera'); $('saveBufBtn').disabled = false;
  $('camPill').textContent = 'Camera on'; $('camPill').className = 'pill live';
  log('info', `${mode ? MODES[mode].title : 'Camera'} started. Rolling video buffer on.`);
  crumb('');
  startVision(v);
  if (!ST.listening) await startMonitor(); else if (S.announce && mode === 'ride') speak(S.announceText);
  renderBuf();
  listCameras();   // camera names show up once permission is given
}
function stopRide(switching) {
  if (videoRec) { videoRec.stop(); videoRec = null; }
  stopComposer(); stopVision();
  clearInterval(CAMS.lostTimer);
  if (CAMS.cur) { try { CAMS.cur.stop(); } catch {} CAMS.cur = null; }
  if (rideStream) { rideStream.getTracks().forEach(t => t.stop()); rideStream = null; }
  $('cam').srcObject = null; $('camSrcPill').hidden = true;
  $('rideBtn').textContent = 'Start camera'; $('saveBufBtn').disabled = true;
  if (!switching) { $('mAlley').classList.remove('on'); $('mRide').classList.remove('on'); mode = null; }
  $('camPill').textContent = 'Camera off'; $('camPill').className = 'pill'; $('bufPill').hidden = true;
  log('info', 'Camera stopped. Unsaved buffer discarded.');
}
function renderBuf() {
  if (!videoRec) return;
  $('bufPill').hidden = false;
  $('bufPill').textContent = videoRec.keep ? 'Saving everything' : `Buffer ${Math.round(videoRec.bufferedSec())}s of ${S.bufSec}s`;
  renderDial();
}
$('rideBtn').addEventListener('click', () => { if (rideStream) { wantMode = null; modeBusy = modeBusy.then(() => rideStream && stopRide()); } else startMode(mode || 'alley'); });
$('flipBtn').addEventListener('click', async () => {
  facing = facing === 'user' ? 'environment' : 'user';
  if (!rideStream) return;
  try { await useSource('phone'); } catch (e) { log('info', 'Phone camera could not start: ' + e.message); }
});
$('camSrc').addEventListener('change', async e => {
  S.camSrc = e.target.value; save();
  if (!rideStream) return;
  try { await useSource(S.camSrc); log('info', `Switched to ${srcName(S.camSrc)}.`); }
  catch (err) { log('info', `${srcName(S.camSrc)} could not start (${err.message}).`); }
});
try { navigator.mediaDevices.addEventListener('devicechange', listCameras); } catch {}
$('saveBufBtn').addEventListener('click', () => { if (!videoRec) return; const n = videoRec.saveNow('Saved clip · camera'); log('info', `Saved the last ${n * 10 + 10} seconds of dash cam.`); });

/* ---------- monitor controls ---------- */
$('monBtn').addEventListener('click', () => { if (ST.listening) { if (rideStream) stopRide(); stopMonitor(); endTrip(); } else startMonitor(); });
$('safeBtn').addEventListener('click', () => resetAll('the reset button'));
$('cdCancel').addEventListener('click', () => {
  if (!S.pin) { resetAll('the cancel button'); return; }
  $('cdCancel').hidden = true; $('cdPin').hidden = false; $('cdPinIn').value = ''; $('cdPinIn').focus();
});
function tryPin() {
  const v = $('cdPinIn').value.trim(); if (!v) return;
  if (S.duressPin && v === S.duressPin) { duress(); return; }
  if (v === S.pin) { resetAll('PIN'); return; }
  $('cdPinIn').value = ''; $('cdPinMsg').textContent = 'Wrong PIN. Still counting.'; vibrate(200);
}
$('cdPinOk').addEventListener('click', tryPin);
$('cdPinIn').addEventListener('keydown', e => { if (e.key === 'Enter') tryPin(); });
$('cdPinIn').addEventListener('input', () => { $('cdPinMsg').textContent = ''; const v = $('cdPinIn').value; if (v.length >= 4 && (v === S.pin || v === S.duressPin)) tryPin(); });
$('panicBtn').addEventListener('click', () => { ST.hits.push('panic button'); log('dispatch', 'Panic button pressed.'); raise(3, { silent: false, why: 'panic button' }); });
const simSay = () => { const t = $('simText').value.trim(); if (t) { hear(t, true); $('simText').value = ''; $('simText').blur(); scrollTo({ top: 0, behavior: 'smooth' }); } };
$('simGo').addEventListener('click', simSay);
$('simText').addEventListener('keydown', e => { if (e.key === 'Enter') simSay(); });
function renderChips() {
  const chips = ['Drop the phone', 'Put your hands up', 'Give me your wallet', 'I have a gun', ...S.codes.map(c => c.phrase), S.safeWord];
  $('simChips').innerHTML = chips.map(c => `<button data-say="${esc(c)}">${esc(c)}</button>`).join('') + '<button data-say="__shout">Simulate shouting</button><button data-say="__calm">Voice tone: calm</button><button data-say="__agitated">Voice tone: agitated</button>';
}
$('simChips').addEventListener('click', e => {
  const s = e.target.dataset.say; if (!s) return;
  if (s === '__calm' || s === '__agitated') { TONE.sim = s.slice(2); TONE.simUntil = Date.now() + 30000; renderTone(); log('info', `Simulating ${TONE.sim === 'agitated' ? 'an' : 'a'} ${TONE.sim} voice for 30 seconds.`); setTimeout(renderTone, 30100); return; }
  if (s === '__shout') { if (once('shout')) addThreat(1, 'loud shouting'); scrollTo({ top: 0, behavior: 'smooth' }); return; }
  hear(s, true); scrollTo({ top: 0, behavior: 'smooth' });
});

/* ---------- contacts ---------- */
function renderContacts() {
  $('contactList').innerHTML = S.contacts.length ? S.contacts.map((c, i) => `<div class="item"><div class="t"><b>${esc(c.name)}${c.release ? '<span class="tag">Release if missing</span>' : ''}</b><small>${esc(c.phone)} · <button class="x" style="width:auto;height:auto;font-size:13px;color:#9fd0ff;padding:4px 0" data-rel="${i}">${c.release ? 'Remove release access' : 'Allow release if missing'}</button></small></div><a class="btn sm ghost" style="display:inline-flex;align-items:center;text-decoration:none;border-radius:12px;border:1px solid var(--line);color:var(--ink);padding:0 12px;min-height:40px;font-size:14px" data-test="${i}" href="sms:${esc(c.phone.replace(/[^\d+]/g, ''))}&body=${encodeURIComponent('Hi! I added you as a trusted contact in my Dark Alley safety app (test).')}">Test text</a><button class="x" data-rmc="${i}" aria-label="Remove ${esc(c.name)}">×</button></div>`).join('')
    : '<p class="note" style="margin:0">No contacts yet. Add the person you would want texted first.</p>';
}
$('contactList').addEventListener('click', async e => {
  const a = e.target.closest('a[data-test]');
  if (a && server()) {
    e.preventDefault();
    const k = S.contacts[+a.dataset.test];
    try { await api('/api/test-text', { body: { phone: k.phone, contactName: k.name, name: S.me } }); log('info', `Sent ${k.name} a real welcome text from the alert server.`); a.textContent = 'Sent ✓'; }
    catch (err) { log('info', `Could not text ${k.name}: ${err.message}`); a.textContent = 'Failed'; }
    return;
  }
  const i = e.target.dataset.rmc; if (i != null) { S.contacts.splice(+i, 1); save(); renderContacts(); }
  const r = e.target.dataset.rel; if (r != null) { S.contacts[+r].release = !S.contacts[+r].release; save(); renderContacts(); }
});
$('cAdd').addEventListener('click', () => {
  const name = $('cName').value.trim(), phone = $('cPhone').value.trim();
  if (!name || !phone) return;
  S.contacts.push({ name, phone, release: $('cRel').checked }); save(); $('cName').value = $('cPhone').value = ''; $('cRel').checked = false; renderContacts();
});

/* ---------- phrases ---------- */
const LVN = { 1: 'Record and back up', 2: 'Text trusted contacts', 3: 'Emergency dispatch' };
function renderPhrases() {
  $('codeList').innerHTML = S.codes.length ? S.codes.map((c, i) => `<div class="item"><div class="t"><b>“${esc(c.phrase)}”</b><small>Level ${+c.level}: ${LVN[c.level]}</small></div><button class="x" data-rmp="${i}" aria-label="Remove phrase">×</button></div>`).join('')
    : '<p class="note" style="margin:0">No code phrases yet.</p>';
  $('threatList').innerHTML = S.threats.map((t, i) => `<div class="item"><div class="t"><b>${esc(t.phrase)}</b><small>Weight ${+t.w}</small></div><button class="x" data-rmt="${i}" aria-label="Remove phrase">×</button></div>`).join('');
  $('safeWord').value = S.safeWord;
  renderChips();
}
$('codeList').addEventListener('click', e => { const i = e.target.dataset.rmp; if (i != null) { S.codes.splice(+i, 1); save(); renderPhrases(); } });
$('threatList').addEventListener('click', e => { const i = e.target.dataset.rmt; if (i != null) { S.threats.splice(+i, 1); save(); renderPhrases(); } });
$('pAdd').addEventListener('click', () => { const p = $('pText').value.trim(); if (!p) return; S.codes.push({ phrase: p, level: +$('pAct').value }); save(); $('pText').value = ''; renderPhrases(); });
$('tAdd').addEventListener('click', () => { const p = $('tText').value.trim(); if (!p) return; S.threats.push({ phrase: p, w: +$('tW').value }); save(); $('tText').value = ''; renderPhrases(); });
$('safeWord').addEventListener('change', e => { const v = e.target.value.trim(); if (v) { S.safeWord = v; save(); renderChips(); } });

/* ---------- settings ---------- */
const binds = [['sAnnounce', 'announce', 'checked'], ['sShout', 'shout', 'checked'], ['sDiscreet', 'discreet', 'checked'], ['sVision', 'vision', 'checked'], ['sAnnText', 'announceText', 'value'], ['sCancel', 'cancelSec', 'value'], ['sPin', 'pin', 'value'], ['sDuress', 'duressPin', 'value'], ['sBuf', 'bufSec', 'value']];
binds.forEach(([id, key, prop]) => {
  $(id)[prop] = S[key];
  $(id).addEventListener('change', e => { const v = e.target[prop]; S[key] = prop === 'value' && /Sec$/.test(key) ? +v : v; save(); renderBuf(); });
});
[['sMe', 'me'], ['sMyPhone', 'myPhone'], ['sServer', 'server']].forEach(([id, key]) => {
  $(id).value = S[key] || '';
  $(id).addEventListener('change', e => { S[key] = e.target.value.trim(); save(); renderServer(); });
});
$('srvCheck').addEventListener('click', async () => {
  S.server = $('sServer').value.trim(); save();
  if (!server()) { renderServer(); return; }
  renderServer('Checking…');
  try {
    const h = await api('/api/health', { method: 'GET' });
    const sms = !h.smsReady ? 'Texting is not set up on the server yet.' : h.sms === 'log' ? 'Connected, but the server is in log-only mode: no real texts yet.' : 'Connected. Real texts are on.';
    const nl = h.noonlight === 'live' ? ' Emergency dispatch is LIVE (real police).' : h.noonlight === 'sandbox' ? ' Emergency dispatch is practice-only (no real police).' : ' Emergency dispatch is off.';
    renderServer(sms + nl + (S.me && S.myPhone ? '' : ' Add your name and number above.'));
  } catch (e) { renderServer('Could not connect: ' + e.message); }
});
$('backup').addEventListener('click', e => { if (e.target.tagName !== 'A') hideBackup(); });
$('clearLog').addEventListener('click', () => { LOG = []; try { localStorage.removeItem('da.log'); } catch {} renderLog(); });

/* ---------- check-in mode ---------- */
const TIPS = {
  date: ['Keep your drink in your hand or in sight.', 'You can leave whenever you want. You do not owe anyone your time.', 'Text a friend where you are, even just a quick “still here”.', 'Sit where you can see the exit.', 'Plan your own ride home rather than accepting one.'],
  walk: ['Stay on lit streets with other people around.', 'Keep one earbud out so you can hear what is around you.', 'Walk with purpose and keep your phone ready, not your face in it.', 'If something feels off, step into a store or busy place.', 'Cross the street if someone makes you uneasy. Trust that feeling.'],
  ride: ['Check the plate and driver match the app before you get in.', 'Sit in the back seat, behind the passenger side.', 'Follow the route on your own map.', 'Share your trip status with someone you trust.', 'If the driver goes off route, say your code phrase.'],
  other: ['Breathe slowly. You are doing fine.', 'Know where the nearest exit or busy place is.', 'Trust your gut. Leaving early is always allowed.', 'Keep your phone charged and close.']
};
const CI = { on: false, timer: null, ask: null, misses: 0, what: 'other', every: 15 };
const ANSWER_SEC = 60;
function ciStatus(t) { $('ciStatus').textContent = t; }
function ciSchedule() {
  clearTimeout(CI.timer);
  const next = new Date(Date.now() + CI.every * 60000);
  ciStatus(`Next check-in at ${next.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Missed so far: ${CI.misses}.`);
  CI.timer = setTimeout(ciAsk, CI.every * 60000);
}
function ciAsk() {
  const tips = TIPS[CI.what]; $('ciTip').textContent = tips[Math.floor(Math.random() * tips.length)];
  let left = ANSWER_SEC; $('ciN').textContent = left; $('ci').classList.add('on'); vibrate([300, 150, 300]);
  CI.ask = setInterval(() => {
    left--; $('ciN').textContent = left;
    if (left <= 0) { clearInterval(CI.ask); CI.ask = null; $('ci').classList.remove('on'); ciMissed(); }
  }, 1000);
}
function ciMissed() {
  CI.misses++;
  log('alert', `Missed check-in #${CI.misses}.`);
  if (CI.misses === 1) { ST.hits.push('missed check-in'); raise(Math.max(2, ST.level + 0), { silent: false, why: 'missed check-in' }); if (ST.level >= 2 && !ST.countdown && !ST.alerted) sendAlert(); }
  else if (CI.misses === 2) { log('dispatch', 'Two check-ins missed in a row. Treating you as possibly missing.'); releaseRecordings('you missed two check-ins in a row'); }
  if (CI.on) ciSchedule();
}
function ciAnswer(ok) {
  clearInterval(CI.ask); CI.ask = null; $('ci').classList.remove('on');
  if (ok) { log('cancel', 'Checked in: OK.'); CI.misses = 0; if (CI.on) ciSchedule(); }
  else { log('dispatch', 'Asked for help from a check-in.'); ST.hits.push('asked for help'); raise(3, { silent: false, why: 'asked for help' }); }
}
function ciStart() {
  CI.on = true; CI.misses = 0; CI.what = $('ciWhat').value; CI.every = +$('ciEvery').value;
  $('ciBtn').textContent = 'End check-in';
  log('info', `Check-in started: every ${CI.every} min.`);
  ciSchedule();
}
function ciStop() {
  CI.on = false; clearTimeout(CI.timer); clearInterval(CI.ask); CI.ask = null; $('ci').classList.remove('on');
  $('ciBtn').textContent = 'Start check-in'; ciStatus('Check-in is off.'); log('info', 'Check-in ended.');
}
$('ciBtn').addEventListener('click', () => CI.on ? ciStop() : ciStart());
$('ciOk').addEventListener('click', () => ciAnswer(true));
$('ciHelp').addEventListener('click', () => ciAnswer(false));

/* ---------- navigation ---------- */
$('nav').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  document.querySelectorAll('#nav button').forEach(x => x.setAttribute('aria-current', x === b));
  document.querySelectorAll('main section').forEach(s => s.classList.toggle('on', s.id === 'v-' + b.dataset.v));
  if (b.dataset.v === 'log') renderClips();
  scrollTo(0, 0);
});

/* ---------- environment check ---------- */
const warn = [];
if (!SR) warn.push('This browser cannot turn speech into text, so live listening is off. The test box below still works.');
if (!navigator.mediaDevices || !window.isSecureContext) warn.push('Camera and microphone need the app to be opened from its https link.');
$('envWarn').innerHTML = warn.map(w => `<div class="warn">${esc(w)}</div>`).join('');

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

checkCrumb();
renderDial(); renderContacts(); renderServer(); renderPhrases(); renderLog(); renderClips(); listCameras(); uploadSoon(3000);
if (S.vision) setTimeout(() => loadVision().catch(() => crumb('')), 500);   // get the video AI ready before the camera opens
}
