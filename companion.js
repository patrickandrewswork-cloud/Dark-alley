/* Dark Alley talk mode: a calm voice that keeps you company and tells you what to do when
   things go wrong. It follows the app's threat level (it never decides alone to send help),
   and its own words are kept from setting off the app's phrase detection.

   Two "brains":
   - builtin: short, pre-written lines spoken by the phone's own voice. Free, works offline,
     answers instantly. Always used for emergency instructions if the AI is slow or offline.
   - gemini: Gemini Live, a real-time voice AI. More natural conversation, can hear a scared
     voice, and can raise a concern (one signal, never enough on its own to dispatch help). */
(() => {
  const $ = id => document.getElementById(id);
  const norm = s => ' ' + String(s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const DA = () => window.DA;

  /* ---------- settings (kept apart from the main settings) ---------- */
  const TDEF = { on: false, brain: 'builtin', chat: 'normal', danger: 'quiet', model: 'gemini-3.8-live', voice: 'Kore', key: '', tokenUrl: '' };
  let T; try { T = Object.assign({}, TDEF, JSON.parse(localStorage.getItem('da.talk') || '{}')); } catch { T = { ...TDEF }; }
  T.on = false; // talk mode always starts off; you turn it on for a walk
  const saveT = () => { try { const { on, ...rest } = T; localStorage.setItem('da.talk', JSON.stringify(rest)); } catch {} };
  const CHAT_SEC = { chatty: 45, normal: 90, quiet: 0 };

  /* ---------- what it says ---------- */
  // Lines avoid the app's own trigger words where they can. When a line has to include one
  // ("call 911"), the echo guard below stops the app from hearing it as you saying it.
  const L = {
    hello: {
      alley: ['I’m here with you. I’ll stay with you the whole way. Talk to me any time, or just walk, I’m listening.',
              'Hey, I’m right here with you. You’re not walking alone. Tell me if anything feels off.'],
      ride: ['I’m here with you for this ride. If anything feels off, just tell me.'],
      none: ['I’m here with you. Talk to me any time. I’m listening.']
    },
    idle: ['Still with me? I’m right here.', 'You’re doing great. Keep to the bright side of the street if you can.',
           'I’m here. Want to tell me where you’re headed?', 'Nice and steady. If anything feels wrong, just say so and I’ll tell you what to do.',
           'Quick tip: keep one earbud out so you can hear what’s around you.', 'Still here with you. How are you doing?',
           'Walk like you know where you’re going. You’ve got this.'],
    calm: ['I’ve got you. Take one slow breath with me. In. And out. Keep walking toward light and people.',
           'It’s okay to feel nervous. I’m right here. Keep moving toward somewhere bright and busy. If it gets worse, tell me and I’ll get people on it.'],
    follow: ['Okay. Don’t go home and don’t take a quiet shortcut. Cross the street and head for the nearest open store or busy place. I’m recording. If they keep coming, call 911.'],
    where: ['Head for somewhere bright with people: a store, a gas station, a restaurant. Stay in the open, away from alleys and parked vans.'],
    ok: ['Good. I’m still right here.', 'Okay. I’m with you.'],
    home: ['You made it. I’m really glad you’re safe. Tap Talk mode when you want me to go quiet.'],
    thanks: ['Any time. I’m right here.'],
    distract: ['Tell me about your day. What was the best part?', 'What are you going to do when you get there?', 'Name three things you can see right now. It helps keep your head clear.'],
    hush: ['Okay, I’ll be quiet. I’m still listening and I’ll speak up if something happens.'],
    back: ['Okay, I’m back. I’m here.'],
    lvl1: ['Something sounded off, so I’m recording just in case. Stay calm and keep moving toward light and people.'],
    lvl1again: ['I’m still here. Keep heading toward people and light. You’re doing fine.'],
    cd2: ['I’m about to text your trusted contacts. If you’re okay, say your safe word.'],
    sent2: ['Your contacts have your location now. Get somewhere bright and busy. Go into a store if you can. If you feel in danger, call 911 now.'],
    cd3: ['I’m getting you emergency help right now. Stay with me.'],
    sent3: {
      robbery: ['Emergency help is on the way. Give them what they want. Your things don’t matter, you do.'],
      weapon: ['Emergency help is on the way. Stay calm, keep your hands where they can see them, and give them what they want.'],
      kidnap: ['Emergency help is on the way. Don’t get into any car. Make noise and get toward people.'],
      assault: ['Emergency help is on the way. Get away and get loud. Run toward people and light. Call 911 now if you can.'],
      other: ['Emergency help is on the way. Get somewhere bright with people. If you can, call 911 now and stay on the line.']
    },
    still3: ['Help is coming. Stay with me. Keep toward people and light.'],
    reset: ['Okay. Back to all clear. I’m still here with you.']
  };
  function kind(type) {
    const t = String(type || '').toLowerCase();
    if (/weapon|armed/.test(t)) return 'weapon';
    if (/robbery/.test(t)) return 'robbery';
    if (/kidnap/.test(t)) return 'kidnap';
    if (/assault|help/.test(t)) return 'assault';
    return 'other';
  }
  // Someone is threatening you face to face: a voice from your phone could make it worse.
  function quietNow(s) { return T.danger === 'quiet' && s.level >= 2 && /weapon|robbery/.test(kind(s.type)); }

  /* ---------- echo guard ---------- */
  // Everything talk mode says is remembered for a few seconds after it finishes, so the
  // phrase detector can ignore those words if the microphone picks them up.
  const SAID = { lines: [], until: 0 }; // { n, t }
  const ECHO_MS = 4000;
  function remember(text) { SAID.lines.push({ n: norm(text), t: Date.now() }); if (SAID.lines.length > 12) SAID.lines.shift(); }
  function echoText() {
    const now = Date.now(), live = speaking() || now < SAID.until;
    SAID.lines = SAID.lines.filter(l => live || now - l.t < 20000);
    return live ? SAID.lines.map(l => l.n).join(' ') : '';
  }
  // true if most of what was heard is just talk mode's own words coming back
  function isEcho(n) {
    const e = echoText(); if (!e) return false;
    const words = n.trim().split(' ').filter(Boolean); if (!words.length) return true;
    const have = new Set(e.trim().split(' '));
    return words.filter(w => have.has(w)).length / words.length >= 0.6;
  }

  /* ---------- the phone's own voice ---------- */
  let voice = null, ttsEnd = 0, ttsBusy = false;
  function chooseVoice() {
    try {
      const vs = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang));
      voice = vs.find(v => /premium|enhanced/i.test(v.name)) || vs.find(v => /samantha|ava|allison|google us english/i.test(v.name)) || vs.find(v => v.lang === 'en-US') || vs[0] || null;
    } catch {}
  }
  try { chooseVoice(); speechSynthesis.addEventListener('voiceschanged', chooseVoice); } catch {}
  function say(text, { urgent } = {}) {
    if (!text) return;
    remember(text); caption(text);
    if (G.ws && G.playing()) G.stopAudio();
    // a rough length guess, in case the browser never reports that speech ended
    const guess = 1200 + text.split(' ').length * 420;
    ttsEnd = Date.now() + guess; SAID.until = ttsEnd + ECHO_MS;
    try {
      const u = new SpeechSynthesisUtterance(text);
      if (voice) u.voice = voice;
      u.rate = urgent ? 1.05 : 0.98; u.pitch = 1; u.volume = 1;
      u.onstart = () => { ttsBusy = true; };
      u.onend = u.onerror = () => { ttsBusy = false; ttsEnd = Date.now(); SAID.until = Date.now() + ECHO_MS; };
      if (urgent) speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch {}
  }
  function speaking() { return ttsBusy || Date.now() < ttsEnd || G.playing(); }

  /* ---------- Gemini Live ---------- */
  const WS = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.';
  const PROMPT = `You are the voice companion inside Dark Alley, a personal safety app. The user is walking somewhere that feels unsafe, or riding with a stranger, and you keep them company through their earbuds or phone speaker.
How to talk: warm, calm, steady, like a level-headed friend on the phone. One or two short sentences at a time. Never lecture. Let silence happen; check in now and then.
Messages that start with [Dark Alley] come from the app, not the user. They tell you the threat level, what has been sent, and what to say. Trust them. Never claim you called the police, texted anyone or sent help unless the app said so.
In danger: give short, direct instructions. Examples: "Call 911 now." "Get somewhere bright with people." "Cross the street and go into that store." "Give them what they want, your things don't matter." Do not argue with or address an attacker.
If you hear signs of danger, like the user sounding frightened or panicked, crying, screaming, someone demanding money or the phone, threats, or the user saying they are being followed, call the flag_danger tool. It is one warning signal for the app, which decides what to do. You cannot cancel alerts; if the user says they are fine, tell them to say their safe word or tap cancel.
If other people are talking near the user and not to you, stay quiet. Never repeat secret phrases or safe words.`;
  const FLAG = {
    name: 'flag_danger',
    description: 'Tell the Dark Alley app you noticed signs of danger. Level 1 = something seems off (worry, being followed, raised voices). Level 2 = clear danger (threats, demands, screaming, the user panicking).',
    parameters: { type: 'OBJECT', properties: { level: { type: 'INTEGER', description: '1 or 2' }, reason: { type: 'STRING', description: 'A few words, e.g. "user sounds panicked"' } }, required: ['level', 'reason'] }
  };
  const G = {
    ws: null, ready: false, ctx: null, srcs: [], playEnd: 0, line: '', lastAudio: 0, handle: null, mic: null, proc: null, retry: 0, closing: false,
    playing() { return !!this.ctx && this.ctx.currentTime < this.playEnd - 0.05; },
    stopAudio() { this.srcs.forEach(s => { try { s.stop(); } catch {} }); this.srcs = []; this.playEnd = 0; },
    async connect() {
      if (!T.key && !T.tokenUrl) throw new Error('Add a Gemini key or token link in Settings first');
      this.closing = false;
      let url;
      if (T.tokenUrl) {
        const r = await fetch(T.tokenUrl, { method: 'POST' }); if (!r.ok) throw new Error('token link answered ' + r.status);
        const j = await r.json(); url = WS + 'BidiGenerateContentConstrained?access_token=' + encodeURIComponent(j.token || j.name);
      } else url = WS + 'BidiGenerateContent?key=' + encodeURIComponent(T.key);
      this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)(); this.ctx.resume();
      return new Promise((res, rej) => {
        const ws = new WebSocket(url); this.ws = ws; this.ready = false;
        const fail = setTimeout(() => { rej(new Error('Gemini did not answer')); try { ws.close(); } catch {} }, 10000);
        ws.onopen = () => ws.send(JSON.stringify({ setup: {
          model: 'models/' + T.model,
          generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: T.voice } } } },
          systemInstruction: { parts: [{ text: PROMPT }] },
          tools: [{ functionDeclarations: [FLAG] }],
          inputAudioTranscription: {}, outputAudioTranscription: {},
          sessionResumption: this.handle ? { handle: this.handle } : {},
          contextWindowCompression: { slidingWindow: {} }
        } }));
        ws.onmessage = async e => {
          let m; try { m = JSON.parse(typeof e.data === 'string' ? e.data : await e.data.text()); } catch { return; }
          if (m.setupComplete) { clearTimeout(fail); this.ready = true; this.retry = 0; this.startMic(); res(); }
          this.onMsg(m);
        };
        ws.onerror = () => {};
        ws.onclose = ev => {
          clearTimeout(fail); const was = this.ready; this.ready = false; this.ws = null; this.stopMic();
          if (!was) return rej(new Error('Gemini closed the connection' + (ev.reason ? ': ' + ev.reason : '')));
          // sessions are limited in length: reconnect quietly while talk mode is on
          if (T.on && T.brain === 'gemini' && !this.closing && this.retry++ < 3) setTimeout(() => this.connect().catch(() => fallback('lost the connection')), 800);
          else if (T.on && T.brain === 'gemini' && !this.closing) fallback('lost the connection');
        };
      });
    },
    close() { this.closing = true; this.stopMic(); this.stopAudio(); try { this.ws && this.ws.close(); } catch {} this.ws = null; this.ready = false; this.handle = null; },
    send(o) { if (this.ws && this.ready) this.ws.send(JSON.stringify(o)); },
    text(t) { this.send({ realtimeInput: { text: t } }); },
    onMsg(m) {
      if (m.sessionResumptionUpdate && m.sessionResumptionUpdate.resumable && m.sessionResumptionUpdate.newHandle) this.handle = m.sessionResumptionUpdate.newHandle;
      if (m.toolCall) {
        const out = (m.toolCall.functionCalls || []).map(fc => {
          let result = 'ignored';
          if (fc.name === 'flag_danger') result = flagged(+(fc.args && fc.args.level) || 1, String((fc.args && fc.args.reason) || 'AI noticed danger'));
          return { name: fc.name, id: fc.id, response: { result } };
        });
        this.send({ toolResponse: { functionResponses: out } });
      }
      const c = m.serverContent; if (!c) return;
      if (c.interrupted) this.stopAudio();
      if (c.outputTranscription && c.outputTranscription.text) {
        this.line += c.outputTranscription.text; remember(this.line); caption(this.line);
      }
      const parts = (c.modelTurn && c.modelTurn.parts) || [];
      for (const p of parts) if (p.inlineData && /audio/.test(p.inlineData.mimeType || 'audio')) this.play(p.inlineData.data, p.inlineData.mimeType);
      if (c.turnComplete) { if (this.line) remember(this.line); this.line = ''; }
    },
    play(b64, mime) {
      const s = state(); if (quietNow(s)) return; // stay silent when someone is threatening you
      if (ttsBusy || Date.now() < ttsEnd) return;   // the built-in voice already said it
      const rate = +(/rate=(\d+)/.exec(mime || '') || [0, 24000])[1];
      const bin = atob(b64), n = bin.length >> 1, buf = this.ctx.createBuffer(1, n, rate), ch = buf.getChannelData(0);
      for (let i = 0; i < n; i++) { let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); if (v >= 32768) v -= 65536; ch[i] = v / 32768; }
      const src = this.ctx.createBufferSource(); src.buffer = buf; src.connect(this.ctx.destination);
      const at = Math.max(this.ctx.currentTime + 0.02, this.playEnd); src.start(at); this.playEnd = at + buf.duration;
      this.srcs.push(src); src.onended = () => { this.srcs = this.srcs.filter(x => x !== src); };
      this.lastAudio = Date.now(); SAID.until = Date.now() + (this.playEnd - this.ctx.currentTime) * 1000 + ECHO_MS;
    },
    // In a browser, Gemini hears the microphone directly, so it can tell a scared voice from a calm one.
    // In the iPhone app the native listener owns the microphone, so Gemini gets the words as text instead.
    async startMic() {
      const d = DA(); if (!d || d.native) return;
      const stream = await d.getMic(); if (!stream || !this.ws) return;
      try {
        const src = this.ctx.createMediaStreamSource(stream), proc = this.ctx.createScriptProcessor(4096, 1, 1), ratio = this.ctx.sampleRate / 16000;
        const mute = this.ctx.createGain(); mute.gain.value = 0;
        proc.onaudioprocess = e => {
          if (!this.ready) return;
          const x = e.inputBuffer.getChannelData(0), n = Math.floor(x.length / ratio), pcm = new Int16Array(n);
          for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, x[Math.floor(i * ratio)])); pcm[i] = v * 32767; }
          let s = ''; const b = new Uint8Array(pcm.buffer); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
          this.send({ realtimeInput: { audio: { data: btoa(s), mimeType: 'audio/pcm;rate=16000' } } });
        };
        src.connect(proc); proc.connect(mute); mute.connect(this.ctx.destination);
        this.mic = src; this.proc = proc;
      } catch (e) { d.log('info', 'Talk mode could not stream the microphone to Gemini: ' + e.message); }
    },
    stopMic() { try { this.proc && this.proc.disconnect(); this.mic && this.mic.disconnect(); } catch {} this.proc = this.mic = null; }
  };
  function flagged(level, reason) {
    const d = DA(); if (!d) return 'app not ready';
    d.flag(level >= 2 ? 3 : 1, 'talk mode AI noticed: ' + reason.slice(0, 60));
    return 'noted; the app decides what to send';
  }
  function fallback(why) {
    const d = DA(); d && d.log('info', `Talk mode: Gemini ${why}. Using the built-in voice instead.`);
    G.close(); setStatus('Built-in voice (Gemini ' + why + ')');
  }
  const useAI = () => T.brain === 'gemini' && G.ws && G.ready;

  /* ---------- reacting to the app ---------- */
  const state = () => (DA() ? DA().state() : { level: 0 });
  let last = null, lastSpoke = 0, hushed = false, chatTimer = null;
  // Say something about an app event. With Gemini, it gets the event and speaks in its own words;
  // if it hasn't started talking within 2.5 seconds, the built-in line plays so you are never left waiting.
  function event(line, aiNote, { urgent } = {}) {
    const s = state(); if (quietNow(s)) { caption('(Staying quiet so I don’t draw attention. Help is being handled.)'); return; }
    lastSpoke = Date.now();
    if (useAI()) {
      const asked = Date.now(); G.text(`[Dark Alley] ${aiNote} Say something like: "${line}"`);
      setTimeout(() => { if (G.lastAudio < asked) say(line, { urgent }); }, 2500);
    } else say(line, { urgent });
  }
  function watch() {
    if (!T.on) return;
    const s = state(), p = last; last = s;
    if (!p) return;
    const k = kind(s.type);
    if (s.level < p.level && s.level === 0) { event(pick(L.reset), 'Everything was cancelled and the level is back to all clear.'); return; }
    if (s.countdown && s.countdown !== p.countdown) {
      if (s.countdown === 3) event(pick(L.cd3), `Level 3, emergency. ${s.type}. Emergency dispatch is about to be requested.`, { urgent: true });
      else event(pick(L.cd2), `Level 2, alert. ${s.type}. The app is about to text the user's trusted contacts. Remind them their safe word cancels it, but do not say the safe word.`, { urgent: true });
      return;
    }
    if (s.dispatched && !p.dispatched) { event(pick(L.sent3[k] || L.sent3.other), `Emergency dispatch was requested. ${s.type}. Give one or two short direct instructions.`, { urgent: true }); return; }
    if (s.alerted && !p.alerted) { event(pick(L.sent2), `Trusted contacts were texted the user's location. ${s.type}. Tell them to get somewhere bright and busy and to call 911 if in danger.`, { urgent: true }); return; }
    // skip if talk mode just answered you (e.g. "I'm scared" both raises the level and gets a reply)
    if (s.level >= 1 && p.level < 1 && Date.now() - lastSpoke > 4000) { event(pick(L.lvl1), `Level 1, tension. The app heard: ${s.type}. It started recording. Calmly tell the user to keep moving toward light and people.`); return; }
  }
  function chat() {
    if (!T.on || hushed) return;
    const s = state(), every = CHAT_SEC[T.chat]; if (!s.listening && !useAI()) return;
    const gap = s.level >= 1 ? 40 : every; if (!gap) return;
    if (speaking() || Date.now() - lastSpoke < gap * 1000 || s.countdown || quietNow(s)) return;
    lastSpoke = Date.now();
    const line = s.level >= 3 ? pick(L.still3) : s.level >= 1 ? pick(L.lvl1again) : pick(L.idle);
    if (useAI()) G.text(`[Dark Alley] Quiet for a while. Level ${s.level}. Check in with the user in one short sentence.`);
    else say(line);
  }
  // What you say to talk mode. With Gemini it hears you itself; the built-in voice answers a few things.
  const INTENTS = [
    [/\b(be quiet|stop talking|shh+|hush|quiet please|mute)\b/, () => { hushed = true; return pick(L.hush); }],
    [/\b(talk to me|keep talking|youre back|unmute|say something)\b/, () => { const was = hushed; hushed = false; return was ? pick(L.back) : pick(L.distract); }],
    [/\b(following me|someone behind me|somebodys behind me|being followed|hes following|shes following|theyre following|man behind me|guy behind me)\b/, () => { DA() && DA().flag(1, 'you said someone is following you'); return pick(L.follow); }],
    [/\b(scared|afraid|nervous|freaked out|freaking out|anxious|creeped out|dont feel safe|not feel safe|panicking)\b/, () => pick(L.calm)],
    [/\b(where (do|should) i go|what (do|should) i do)\b/, () => pick(L.where)],
    [/\b(im home|made it|i got home|im here now|arrived|im inside|im safe now)\b/, () => pick(L.home)],
    [/\b(thank you|thanks)\b/, () => pick(L.thanks)],
    [/\b(distract me|tell me something|im bored)\b/, () => pick(L.distract)],
    [/\b(im ok|im okay|im fine|im good|all good)\b/, () => pick(L.ok)]
  ];
  function heard(text, n) {
    if (!T.on || isEcho(n)) return;
    if (useAI()) { if (DA() && DA().native) G.text(text); return; } // in the iPhone app Gemini gets your words as text
    const s = state(); if (quietNow(s) || s.countdown) return;
    const plain = n.trim();
    for (const [re, fn] of INTENTS) if (re.test(plain)) { const line = fn(); lastSpoke = Date.now(); say(line); return; }
  }

  /* ---------- turning it on and off ---------- */
  async function start() {
    T.on = true; hushed = false; last = state(); render();
    const d = DA(); if (d && !d.state().listening) await d.startMonitor();
    const m = (d && d.state().mode) || 'none';
    if (T.brain === 'gemini') {
      setStatus('Connecting to Gemini…');
      try {
        await G.connect(); setStatus('Gemini Live · ' + T.model);
        d && d.log('info', 'Talk mode on with Gemini Live.');
        G.text(`[Dark Alley] Talk mode just started (${m === 'ride' ? 'in a car ride' : m === 'alley' ? 'walking somewhere scary' : 'listening'}). Threat level ${state().level}. Greet the user warmly in one sentence and let them know you are with them.`);
        lastSpoke = Date.now();
      } catch (e) { fallback('could not connect: ' + e.message); say(pick(L.hello[m] || L.hello.none)); lastSpoke = Date.now(); }
    } else {
      setStatus('Built-in voice'); d && d.log('info', 'Talk mode on.');
      say(pick(L.hello[m] || L.hello.none)); lastSpoke = Date.now();
    }
    clearInterval(chatTimer); chatTimer = setInterval(chat, 5000);
  }
  function stop() {
    T.on = false; clearInterval(chatTimer); G.close();
    try { speechSynthesis.cancel(); } catch {}
    ttsEnd = 0; ttsBusy = false; render(); caption('');
    DA() && DA().log('info', 'Talk mode off.');
  }
  setInterval(watch, 300);

  /* ---------- screen ---------- */
  const css = document.createElement('style');
  css.textContent = `.talk{display:flex;align-items:center;gap:12px}.talk .t{flex:1}.talk b{display:block;font-size:17px}.talk small{color:var(--dim);font-size:13px}
#talkCap{margin:10px 0 0;font-size:15px;color:var(--ink);min-height:0;border-left:3px solid #7fb4ff;padding:2px 0 2px 10px}#talkCap:empty{display:none}
#talkBtn{min-width:96px}#talkBtn.on{background:var(--l0);color:#0d1014}`;
  document.head.appendChild(css);
  const card = document.createElement('div');
  card.className = 'card'; card.id = 'talkCard';
  card.innerHTML = `<div class="talk"><div class="t"><b>Talk mode</b><small id="talkStatus">A calm voice keeps you company and tells you what to do if something happens. Earbuds work best.</small></div><button class="btn" id="talkBtn" aria-pressed="false">Turn on</button></div><p id="talkCap" aria-live="polite"></p>`;
  const modes = document.querySelector('#v-monitor .modes');
  if (modes) modes.insertAdjacentElement('afterend', card);
  const setBox = document.createElement('div');
  setBox.innerHTML = `<h3>Talk mode</h3><div class="card">
  <label for="tBrain">Voice</label><select id="tBrain"><option value="builtin">Built-in voice (free, offline)</option><option value="gemini">Gemini Live AI (needs internet)</option></select>
  <div><label for="tChat">How often it checks in</label><select id="tChat"><option value="chatty">Often (every 45 s)</option><option value="normal">Now and then (every 90 s)</option><option value="quiet">Only when something happens</option></select></div>
  <div><label for="tDanger">If someone threatens you face to face</label><select id="tDanger"><option value="quiet">Go silent, don’t draw attention</option><option value="talk">Keep giving instructions</option></select></div>
  <div id="tGem"><p class="note">Gemini Live hears your voice, so it can notice when you sound scared and warn the app. It can’t send help on its own: the app still needs its own signal before calling for emergency help.</p>
    <label for="tToken">Token link from your Dark Alley server (best)</label><input id="tToken" autocomplete="off" placeholder="https://…/companion-token">
    <label for="tKey">Or a Gemini API key, for testing on your own phone only</label><input id="tKey" type="password" autocomplete="off" placeholder="AIza…">
    <div class="row"><div><label for="tModel">Model</label><input id="tModel" autocomplete="off"></div><div><label for="tVoice">Voice name</label><input id="tVoice" autocomplete="off"></div></div></div>
  </div>`;
  const clipsH = [...document.querySelectorAll('#v-log h3')].find(h => /recordings/i.test(h.textContent));
  if (clipsH) clipsH.before(...setBox.childNodes);
  [['tBrain', 'brain'], ['tChat', 'chat'], ['tDanger', 'danger'], ['tToken', 'tokenUrl'], ['tKey', 'key'], ['tModel', 'model'], ['tVoice', 'voice']].forEach(([id, k]) => {
    const el = $(id); if (!el) return; el.value = T[k];
    el.addEventListener('change', () => { T[k] = el.value.trim() || TDEF[k]; el.value = T[k]; saveT(); render(); });
  });
  function caption(t) { const c = $('talkCap'); if (c) c.textContent = t; }
  let statusText = '';
  function setStatus(t) { statusText = t; render(); }
  function render() {
    const b = $('talkBtn'); if (!b) return;
    b.textContent = T.on ? 'Turn off' : 'Turn on'; b.classList.toggle('on', T.on); b.setAttribute('aria-pressed', T.on);
    $('talkStatus').textContent = T.on ? `On · ${statusText}${hushed ? ' · quiet until you say “talk to me”' : ''}` : 'A calm voice keeps you company and tells you what to do if something happens. Earbuds work best.';
    const g = $('tGem'); if (g) g.hidden = T.brain !== 'gemini';
  }
  $('talkBtn') && $('talkBtn').addEventListener('click', () => {
    // the first tap unlocks sound on iPhones
    try { speechSynthesis.speak(new SpeechSynthesisUtterance('')); } catch {}
    T.on ? stop() : start();
  });
  render();

  /* ---------- what app.js calls ---------- */
  window.DA = window.DA || {};
  window.DA.companion = { echo: echoText, speaking, heard, isOn: () => T.on, _say: say, _lines: L, _G: G };
})();
