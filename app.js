/* Dark Alley prototype. Test mode only: no real texts, calls, 911 or monitoring centers are ever contacted. */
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
    ['get off me',3],['leave me alone',2],['where are you taking me',2],['let me out',2],['help',2],['shut up',1],['stop',1]
  ].map(([phrase, w]) => ({ phrase, w })),
  announce: true,
  announceText: 'For everyone’s safety, this ride is being recorded.',
  shout: true,
  discreet: true,
  cancelSec: 10,
  bufSec: 120
};
let S;
try { S = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem('da.v1') || '{}')); } catch { S = { ...DEFAULTS }; }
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
    return `<div class="clip"><div class="row"><b style="font-size:14px">${esc(c.label)}</b><small class="fit" style="color:var(--dim)">${new Date(c.t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })}</small></div>${media}<div class="row"><button class="btn sm ghost fit" data-share="${c.id}">Share</button><button class="btn sm ghost fit" data-del="${c.id}">Delete</button></div></div>`;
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
    try { r = new MediaRecorder(this.stream, mime ? { mimeType: mime } : {}); } catch (e) { log('info', 'Recorder failed to start: ' + e.message); this.on = false; return; }
    const chunks = [];
    r.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    r.onstop = () => { if (chunks.length) this.push({ t: Date.now(), blob: new Blob(chunks, { type: r.mimeType || chunks[0].type }) }); };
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
  store(s, label) {
    putClip({ t: s.t, kind: this.kind, label, blob: s.blob });
    backupLog();
  }
  lock(label) { this.keep = label; this.buf.splice(0).forEach(s => this.store(s, label)); this.onChange(); }
  unlock() { this.keep = null; this.onChange(); }
  saveNow(label) {
    const n = this.buf.length; this.buf.splice(0).forEach(s => this.store(s, label));
    if (this.r && this.r.state === 'recording') { const old = this.keep; this.keep = label; try { this.r.stop(); } catch {} clearTimeout(this.timer); setTimeout(() => { this.keep = old; }, 400); this.next(); }
    return n;
  }
  bufferedSec() { return this.buf.length * this.seg / 1000; }
  stop() { this.on = false; clearTimeout(this.timer); try { if (this.r && this.r.state !== 'inactive') this.r.stop(); } catch {} }
}
let backupTimer = null;
function backupLog() {
  clearTimeout(backupTimer);
  backupTimer = setTimeout(() => log('info', 'Recording saved on this phone and marked for cloud backup (simulated upload).'), 1500);
}

/* ---------- threat engine ---------- */
const LV = [
  { name: 'All clear', desc: 'Listening quietly. Nothing unusual.', c: 'var(--l0)' },
  { name: 'Tension', desc: 'Recording and backing it up.', c: 'var(--l1)' },
  { name: 'Alert', desc: 'Your trusted contacts have been texted.', c: 'var(--l2)' },
  { name: 'Emergency', desc: 'Emergency dispatch requested (simulated).', c: 'var(--l3)' }
];
const ST = { listening: false, level: 0, shown: 0, score: 0, lastThreat: 0, hits: [], incident: null, alerted: false, dispatched: false, countdown: null };
const thresholds = [0, 1, 4, 7];

function renderDial() {
  const l = ST.shown, d = $('dial');
  d.style.setProperty('--lc', LV[l].c);
  $('lvlNum').textContent = l;
  $('lvlName').textContent = LV[l].name;
  $('lvlDesc').textContent = ST.listening || l ? LV[l].desc : 'Turn on the monitor before a ride or a walk.';
  [...$('steps').children].forEach((el, i) => el.classList.toggle('on', i <= l));
  $('monBtn').textContent = ST.listening ? 'Stop monitoring' : 'Start monitoring';
  $('monPill').textContent = ST.listening ? (SR ? 'Listening' : 'Test box only') : 'Monitor off';
  $('monPill').className = 'pill' + (ST.listening ? ' live' : '');
  const rec = !!(audioRec && audioRec.on) || !!(videoRec && videoRec.on && videoRec.keep);
  $('recPill').hidden = !rec;
}

function classify() {
  const t = ST.hits.join(' ');
  if (/gun|shoot|knife/.test(t)) return 'Possible armed robbery or weapon';
  if (/taking me|let me out/.test(t)) return 'Possible kidnapping';
  if (/get off me|leave me alone/.test(t)) return 'Possible assault';
  if (/phone|hands up|pockets|give me|dont move/.test(t)) return 'Possible robbery';
  if (/shout/.test(t)) return 'Loud argument';
  return 'Unknown threat';
}

function addThreat(w, reason) {
  ST.score += w; ST.lastThreat = Date.now(); ST.hits.push(reason);
  log('threat', `Heard “${reason}” (+${w}). Threat score ${ST.score}.`);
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
  ST.hits = ST.hits.length ? ST.hits : [why];
  log('threat', `Level 1: tension (${why}). Recording started.`);
  if (videoRec && videoRec.on) { videoRec.lock(ST.incident + ' · dash cam'); }
  else {
    const s = await getMic(); if (!s) { log('info', 'Microphone recording is not available here, so nothing was recorded.'); return; }
    if (!audioRec || !audioRec.on) { audioRec = new Rolling(s, 'audio', renderDial); audioRec.start(); }
    audioRec.lock(ST.incident + ' · audio');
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
function stopCountdown() { clearInterval(ST.countdown); ST.countdown = null; $('cd').classList.remove('on'); }

function where() {
  return new Promise(res => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(p => res(p.coords), () => res(null), { enableHighAccuracy: true, timeout: 6000, maximumAge: 30000 });
  });
}
async function sendAlert() {
  if (ST.alerted) return; ST.alerted = true;
  const c = await where();
  const loc = c ? `https://maps.apple.com/?ll=${c.latitude.toFixed(5)},${c.longitude.toFixed(5)}` : '(location unavailable)';
  const msg = `Dark Alley alert: I may be in danger. ${classify()}. My location: ${loc}. Please call me now.`;
  if (!S.contacts.length) log('alert', 'Level 2 reached, but you have no trusted contacts yet. Add one in Contacts.');
  S.contacts.forEach(k => log('alert', `SIMULATED text to ${k.name} (${k.phone}): “${msg}”`));
  log('alert', 'No real text was sent. This is test mode.');
}
async function dispatch() {
  if (ST.dispatched) return; ST.dispatched = true;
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
  if (wasAlerted) S.contacts.forEach(k => log('cancel', `SIMULATED text to ${k.name}: “False alarm, I’m safe now.”`));
  for (const k in recent) delete recent[k];
  ST.level = ST.shown = 0; ST.score = 0; ST.hits = []; ST.alerted = ST.dispatched = ST.released = false; ST.incident = null;
  if (audioRec) { audioRec.unlock(); if (!videoRec || !videoRec.on) { audioRec.stop(); audioRec = null; } }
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

function hear(text, final) {
  const n = norm(text); if (n.trim() === '') return;
  $('heard').innerHTML = `Heard: <em>${esc(text)}</em>`;
  if (CI.ask && (n.includes(' im ok ') || n.includes(' i am ok ') || n.includes(' im okay ') || n.includes(norm(S.safeWord)))) { ciAnswer(true); return; }
  if (S.safeWord && n.includes(norm(S.safeWord)) && once('safe')) { resetAll('safe word'); return; }
  for (const c of S.codes) {
    if (n.includes(norm(c.phrase)) && once('code:' + c.phrase)) {
      log('code', `Code phrase for level ${c.level} heard. Acting quietly.`);
      ST.hits.push('code phrase');
      raise(+c.level, { silent: true, why: 'code phrase' });
      if (+c.level === 1 && ST.level >= 1 && !audioRec && !(videoRec && videoRec.on)) startIncident('code phrase');
    }
  }
  // count each threat once; skip a phrase that sits inside a longer match ("hands up" in "put your hands up")
  const hits = S.threats.filter(t => n.includes(norm(t.phrase)));
  hits.filter(t => !hits.some(o => o !== t && norm(o.phrase).length > norm(t.phrase).length && norm(o.phrase).includes(norm(t.phrase))))
    .forEach(t => { if (once('t:' + t.phrase)) addThreat(+t.w, t.phrase); });
}

/* ---------- microphone + speech ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, micStream = null, audioRec = null, videoRec = null, actx = null, shoutTimer = null, wake = null;

async function getMic() {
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

function startShout(stream) {
  if (!S.shout || !stream) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume();
    const src = actx.createMediaStreamSource(stream), an = actx.createAnalyser(); an.fftSize = 1024; src.connect(an);
    const buf = new Float32Array(an.fftSize); let loud = 0;
    clearInterval(shoutTimer);
    shoutTimer = setInterval(() => {
      an.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) s += v * v;
      const rms = Math.sqrt(s / buf.length);
      loud = rms > 0.22 ? loud + 1 : Math.max(0, loud - 1);
      if (loud >= 12 && once('shout')) { loud = 0; addThreat(1, 'loud shouting'); }
    }, 100);
  } catch {}
}

async function startMonitor() {
  ST.listening = true; renderDial();
  if (S.announce) speak(S.announceText);
  try { wake = await navigator.wakeLock.request('screen'); } catch {}
  if (SR) startSpeech();
  if (S.shout) startShout(await getMic());
  log('info', SR ? 'Monitor started. Listening for phrases.' : 'Monitor started, but this browser cannot turn speech into text. Use the test box.');
}
function stopMonitor() {
  ST.listening = false;
  try { rec && rec.stop(); } catch {} rec = null;
  clearInterval(shoutTimer);
  if (micStream && !ST.level) { micStream.getTracks().forEach(t => t.stop()); micStream = null; }
  try { wake && wake.release(); } catch {} wake = null;
  log('info', 'Monitor stopped.');
  renderDial();
}
function speak(t) { try { const u = new SpeechSynthesisUtterance(t); u.rate = 1; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch {} }
function vibrate(p) { try { navigator.vibrate && navigator.vibrate(p); } catch {} }

/* ---------- Ride Mode ---------- */
let rideStream = null, facing = 'environment';
async function startRide() {
  try {
    rideStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: true });
  } catch (e) { log('info', 'Camera was blocked: ' + e.message); $('camPill').textContent = 'Camera blocked'; return; }
  const v = $('cam'); v.srcObject = rideStream; try { await v.play(); } catch {}
  videoRec = new Rolling(rideStream, 'video', renderBuf); videoRec.start();
  if (ST.incident) videoRec.lock(ST.incident + ' · dash cam');
  $('rideBtn').textContent = 'Stop Ride Mode'; $('saveBufBtn').disabled = false;
  $('camPill').textContent = 'Dash cam on'; $('camPill').className = 'pill live';
  log('info', 'Ride Mode started. Rolling dash cam buffer on.');
  if (!ST.listening) await startMonitor(); else if (S.announce) speak(S.announceText);
  renderBuf();
}
function stopRide() {
  if (videoRec) { videoRec.stop(); videoRec = null; }
  if (rideStream) { rideStream.getTracks().forEach(t => t.stop()); rideStream = null; }
  $('cam').srcObject = null;
  $('rideBtn').textContent = 'Start Ride Mode'; $('saveBufBtn').disabled = true;
  $('camPill').textContent = 'Camera off'; $('camPill').className = 'pill'; $('bufPill').hidden = true;
  log('info', 'Ride Mode stopped. Unsaved buffer discarded.');
}
function renderBuf() {
  if (!videoRec) return;
  $('bufPill').hidden = false;
  $('bufPill').textContent = videoRec.keep ? 'Saving everything' : `Buffer ${Math.round(videoRec.bufferedSec())}s of ${S.bufSec}s`;
  renderDial();
}
$('rideBtn').addEventListener('click', () => rideStream ? stopRide() : startRide());
$('flipBtn').addEventListener('click', async () => { facing = facing === 'user' ? 'environment' : 'user'; if (rideStream) { stopRide(); await startRide(); } });
$('saveBufBtn').addEventListener('click', () => { if (!videoRec) return; const n = videoRec.saveNow('Saved clip · dash cam'); log('info', `Saved the last ${n * 10 + 10} seconds of dash cam.`); });

/* ---------- monitor controls ---------- */
$('monBtn').addEventListener('click', () => ST.listening ? stopMonitor() : startMonitor());
$('safeBtn').addEventListener('click', () => resetAll('the reset button'));
$('cdCancel').addEventListener('click', () => resetAll('the cancel button'));
$('panicBtn').addEventListener('click', () => { ST.hits.push('panic button'); log('dispatch', 'Panic button pressed.'); raise(3, { silent: false, why: 'panic button' }); });
const simSay = () => { const t = $('simText').value.trim(); if (t) { hear(t, true); $('simText').value = ''; $('simText').blur(); scrollTo({ top: 0, behavior: 'smooth' }); } };
$('simGo').addEventListener('click', simSay);
$('simText').addEventListener('keydown', e => { if (e.key === 'Enter') simSay(); });
function renderChips() {
  const chips = ['Drop the phone', 'Put your hands up', 'Give me your wallet', 'I have a gun', ...S.codes.map(c => c.phrase), S.safeWord];
  $('simChips').innerHTML = chips.map(c => `<button data-say="${esc(c)}">${esc(c)}</button>`).join('') + '<button data-say="__shout">Simulate shouting</button>';
}
$('simChips').addEventListener('click', e => {
  const s = e.target.dataset.say; if (!s) return;
  if (s === '__shout') { if (once('shout')) addThreat(1, 'loud shouting'); scrollTo({ top: 0, behavior: 'smooth' }); return; }
  hear(s, true); scrollTo({ top: 0, behavior: 'smooth' });
});

/* ---------- contacts ---------- */
function renderContacts() {
  $('contactList').innerHTML = S.contacts.length ? S.contacts.map((c, i) => `<div class="item"><div class="t"><b>${esc(c.name)}${c.release ? '<span class="tag">Release if missing</span>' : ''}</b><small>${esc(c.phone)} · <button class="x" style="width:auto;height:auto;font-size:13px;color:#9fd0ff;padding:4px 0" data-rel="${i}">${c.release ? 'Remove release access' : 'Allow release if missing'}</button></small></div><a class="btn sm ghost" style="display:inline-flex;align-items:center;text-decoration:none;border-radius:12px;border:1px solid var(--line);color:var(--ink);padding:0 12px;min-height:40px;font-size:14px" href="sms:${esc(c.phone.replace(/[^\d+]/g, ''))}&body=${encodeURIComponent('Hi! I added you as a trusted contact in my Dark Alley safety app (test).')}">Test text</a><button class="x" data-rmc="${i}" aria-label="Remove ${esc(c.name)}">×</button></div>`).join('')
    : '<p class="note" style="margin:0">No contacts yet. Add the person you would want texted first.</p>';
}
$('contactList').addEventListener('click', e => {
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
const binds = [['sAnnounce', 'announce', 'checked'], ['sShout', 'shout', 'checked'], ['sDiscreet', 'discreet', 'checked'], ['sAnnText', 'announceText', 'value'], ['sCancel', 'cancelSec', 'value'], ['sBuf', 'bufSec', 'value']];
binds.forEach(([id, key, prop]) => {
  $(id)[prop] = S[key];
  $(id).addEventListener('change', e => { const v = e.target[prop]; S[key] = prop === 'value' && /Sec$/.test(key) ? +v : v; save(); renderBuf(); });
});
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

renderDial(); renderContacts(); renderPhrases(); renderLog(); renderClips();
}
