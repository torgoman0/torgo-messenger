'use strict';
(function(){
  const CFG   = window.TORGO_CONFIG || {};
  const API   = String(CFG.supabaseUrl || '').replace(/\/+$/,'') + '/rest/v1/rpc/';
  const KEY   = CFG.anonKey || '';
  const SKEY  = 'torgo-sess-v1';
  const POLL_MS = 3000;    // fallback cadence
  const POLL_MS_RT = 8000;  // once realtime is confirmed

  const $ = s => document.querySelector(s);
  const mk = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  const S = { token:null, me:null, contacts:[], byId:{}, lastId:0, seen:new Set(), wins:new Map(), timer:null, unread:{}, zTop:10, quiet:false, requests:[], statusMsg:'' };
  const cursorKey = () => 'torgo-cursor-' + (S.me ? S.me.id : 'x');

  /* ---------------- backend ---------------- */
  async function rpc(fn, params){
    const res = await fetch(API + fn, {
      method:'POST',
      headers:{ 'apikey':KEY, 'Authorization':'Bearer ' + KEY, 'Content-Type':'application/json', 'Accept':'application/json' },
      body: JSON.stringify(params || {})
    });
    const txt = await res.text();
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + txt.slice(0,160));
    return txt ? JSON.parse(txt) : null;
  }

  const hex = b => Array.from(b).map(x => x.toString(16).padStart(2,'0')).join('');
  const unhex = h => { const a = new Uint8Array(h.length/2); for (let i=0;i<a.length;i++) a[i] = parseInt(h.substr(i*2,2),16); return a; };

  async function pbkdf2(pass, saltHex, iter){
    const salt = saltHex ? unhex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name:'PBKDF2', salt, iterations: iter || 150000, hash:'SHA-256' }, key, 256);
    return { hash: hex(new Uint8Array(bits)), salt: hex(salt), iter: iter || 150000 };
  }


  const FACE = {
    online:'<svg class="face" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#ffcc00" stroke="#8a6d00"/><circle cx="5.6" cy="6.5" r="1.1" fill="#2b2b2b"/><circle cx="10.4" cy="6.5" r="1.1" fill="#2b2b2b"/><path d="M4.9 9.6c1.5 2 4.7 2 6.2 0" stroke="#2b2b2b" stroke-width="1.3" fill="none" stroke-linecap="round"/></svg>',
    busy:'<svg class="face" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#e0453a" stroke="#7a1a12"/><circle cx="5.6" cy="6.3" r="1.1" fill="#2b2b2b"/><circle cx="10.4" cy="6.3" r="1.1" fill="#2b2b2b"/><path d="M5 10.6h6" stroke="#2b2b2b" stroke-width="1.3" stroke-linecap="round"/></svg>',
    away:'<svg class="face" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#ffcc00" stroke="#8a6d00"/><circle cx="8" cy="8" r="4.4" fill="#fff" stroke="#2b2b2b" stroke-width="1"/><path d="M8 5.6V8l2 1.4" stroke="#2b2b2b" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg>',
    invisible:'<svg class="face" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#c9c6bb" stroke="#6b6b6b"/><circle cx="5.6" cy="6.5" r="1.1" fill="#4a4a4a"/><circle cx="10.4" cy="6.5" r="1.1" fill="#4a4a4a"/><path d="M4.9 9.8c1.5 1.4 4.7 1.4 6.2 0" stroke="#4a4a4a" stroke-width="1.3" fill="none" stroke-linecap="round"/></svg>',
    offline:'<svg class="face" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#d8d5cb" stroke="#8a8a8a"/><circle cx="5.6" cy="6.5" r="1.1" fill="#7a7a7a"/><circle cx="10.4" cy="6.5" r="1.1" fill="#7a7a7a"/><path d="M5.4 10.2h5.2" stroke="#7a7a7a" stroke-width="1.3" stroke-linecap="round"/></svg>'
  };
  const EMO = {
    ':)':'<svg class="emo" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#ffcc00" stroke="#8a6d00"/><circle cx="5.6" cy="6.4" r="1" fill="#2b2b2b"/><circle cx="10.4" cy="6.4" r="1" fill="#2b2b2b"/><path d="M4.9 9.5c1.5 2.1 4.7 2.1 6.2 0" stroke="#2b2b2b" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg>',
    ':D':'<svg class="emo" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#ffcc00" stroke="#8a6d00"/><circle cx="5.6" cy="6.2" r="1" fill="#2b2b2b"/><circle cx="10.4" cy="6.2" r="1" fill="#2b2b2b"/><path d="M4.6 9c1.6 3 5.2 3 6.8 0z" fill="#7a2b00"/></svg>',
    ';)':'<svg class="emo" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#ffcc00" stroke="#8a6d00"/><path d="M4.6 6.4h2" stroke="#2b2b2b" stroke-width="1.2" stroke-linecap="round"/><circle cx="10.4" cy="6.4" r="1" fill="#2b2b2b"/><path d="M4.9 9.5c1.5 2.1 4.7 2.1 6.2 0" stroke="#2b2b2b" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg>',
    ':(':'<svg class="emo" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#ffcc00" stroke="#8a6d00"/><circle cx="5.6" cy="6.4" r="1" fill="#2b2b2b"/><circle cx="10.4" cy="6.4" r="1" fill="#2b2b2b"/><path d="M4.9 11c1.5-2 4.7-2 6.2 0" stroke="#2b2b2b" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg>',
    ":'(":'<svg class="emo" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#ffcc00" stroke="#8a6d00"/><circle cx="5.6" cy="6.4" r="1" fill="#2b2b2b"/><circle cx="10.4" cy="6.4" r="1" fill="#2b2b2b"/><path d="M4.9 11.2c1.5-2 4.7-2 6.2 0" stroke="#2b2b2b" stroke-width="1.2" fill="none" stroke-linecap="round"/><path d="M5.4 7.6c0 1.6-.5 2.6-1 2.6s-1-1-1-2.6z" fill="#4fa8e0"/></svg>',
    ':P':'<svg class="emo" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#ffcc00" stroke="#8a6d00"/><circle cx="5.6" cy="6.4" r="1" fill="#2b2b2b"/><circle cx="10.4" cy="6.4" r="1" fill="#2b2b2b"/><path d="M4.8 9.2h6.4" stroke="#2b2b2b" stroke-width="1.2" stroke-linecap="round"/><path d="M7.2 9.6h3.2v3h-3.2z" fill="#e8768a"/></svg>',
    '8)':'<svg class="emo" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#ffcc00" stroke="#8a6d00"/><path d="M3.2 6h9.6v3.2H3.2z" fill="#2b2b2b"/><path d="M4.6 9.8c1.6 1.6 5.2 1.6 6.8 0" stroke="#2b2b2b" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg>',
    '<3':'<svg class="emo" viewBox="0 0 16 16"><path d="M8 13.4S2.2 9.6 2.2 5.9A3 3 0 0 1 8 4.6a3 3 0 0 1 5.8 1.3c0 3.7-5.8 7.5-5.8 7.5z" fill="#e23b2e" stroke="#8a1a12"/></svg>',
    ':|':'<svg class="emo" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#ffcc00" stroke="#8a6d00"/><circle cx="5.6" cy="6.4" r="1" fill="#2b2b2b"/><circle cx="10.4" cy="6.4" r="1" fill="#2b2b2b"/><path d="M5.2 10h5.6" stroke="#2b2b2b" stroke-width="1.2" stroke-linecap="round"/></svg>',
    ':o':'<svg class="emo" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#ffcc00" stroke="#8a6d00"/><circle cx="5.6" cy="6.2" r="1" fill="#2b2b2b"/><circle cx="10.4" cy="6.2" r="1" fill="#2b2b2b"/><ellipse cx="8" cy="10.4" rx="1.7" ry="2.1" fill="#7a2b00"/></svg>'
  };
  function emo(text){
    let out = text;
    Object.keys(EMO).forEach(function(k){
      out = out.split(k).join(EMO[k]);
    });
    return out;
  }

  /* ---------------- sounds (synthesised, no files) ---------------- */
  let AC = null;
  const SOUND_KEY = 'torgo-sound';
  const SHOW_OFF_KEY = 'torgo-show-offline';
  let showOff = localStorage.getItem(SHOW_OFF_KEY) !== 'off';
  let soundOn = localStorage.getItem(SOUND_KEY) !== 'off';
  function setSound(on){ soundOn = !!on; localStorage.setItem(SOUND_KEY, soundOn ? 'on' : 'off'); renderSoundBtn(); }
  function renderSoundBtn(){ const b = $('#soundBtn'); if (b) { b.innerHTML = soundOn ? '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 6h3l4-3v10L5 10H2z" fill="#2b2b2b"/><path d="M11 5.5c1.4 1.4 1.4 3.6 0 5" stroke="#1a7a1a" fill="none" stroke-width="1.4"/><path d="M12.8 3.6c2.4 2.4 2.4 6.4 0 8.8" stroke="#1a7a1a" fill="none" stroke-width="1.2"/></svg>' : '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 6h3l4-3v10L5 10H2z" fill="#2b2b2b"/><path d="M10.5 6l4 4M14.5 6l-4 4" stroke="#c62828" stroke-width="1.5"/></svg>'; b.title = soundOn ? 'الصوت شغال — اضغط لتقفله' : 'الصوت مقفول — اضغط تشغله'; } }
  function audio(){
    if (!AC) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; AC = new C(); }
    if (AC.state === 'suspended') AC.resume();
    return AC;
  }
  function primeAudio(){ const ac = audio(); if (ac && ac.state === 'suspended') ac.resume(); }
  document.addEventListener('pointerdown', primeAudio, { passive: true });
  document.addEventListener('keydown', primeAudio);

  function tone(freq, at, dur, type, vol){
    const ac = audio(); if (!ac) return;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    const t0 = ac.currentTime + at;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.16, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  /* أصوات الماسنجر الكلاسيكي: بنحمّلها من sounds.js (WAV صغيرة جوه الملف) */
  const SNDBUF = {};
  function playSnd(name, vol){
    if (!soundOn) return;
    const src = window.TORGO_SOUNDS && window.TORGO_SOUNDS[name];
    if (!src) return;
    const ac = audio(); if (!ac) return;
    const fire = () => {
      const b = SNDBUF[name]; if (!b) return;
      try {
        const node = ac.createBufferSource(); node.buffer = b;
        const g = ac.createGain(); g.gain.value = (vol === undefined ? 1 : vol);
        node.connect(g); g.connect(ac.destination); node.start(0);
      } catch (e) {}
    };
    if (SNDBUF[name]) { fire(); return; }
    fetch(src).then(r => r.arrayBuffer()).then(ab => ac.decodeAudioData(ab))
      .then(buf => { SNDBUF[name] = buf; fire(); })
      .catch(() => {});
  }
  const playMsg   = () => playSnd('chimeup');          /* رسالة داخلة */
  const playSend  = () => playSnd('pow', 0.45);        /* رسالة طالعة */
  const playOnline  = () => playSnd('knock');          /* صاحب دخل */
  const playOffline = () => playSnd('door');           /* صاحب خرج */
  const playLogin = () => { if (!soundOn) return; tone(523.3, 0, 0.11); tone(659.3, 0.1, 0.11); tone(784, 0.2, 0.16); };
  function playBuzz(){
    playSnd('doorbell');
    if (soundOn && navigator.vibrate) navigator.vibrate([220, 80, 220, 80, 220]);
  }

  /* ---------------- ui helpers ---------------- */
  let toastT = null;
  function toast(msg){
    const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), 2600);
  }
  const STATUS = { online:'متاح', busy:'مشغول', away:'بعيد', invisible:'مخفي', offline:'أوفلاين' };
  const dotCls = st => (st === 'offline' ? 'offline' : st);

  /* ---------------- invite link ---------------- */
  const INVITE = (function(){
    try {
      const v = new URLSearchParams(location.search).get('invite');
      return v ? String(v).trim().toLowerCase().slice(0, 20) : '';
    } catch (e) { return ''; }
  })();

  function showInviteNote(){
    const note = $('#inviteNote');
    if (!note) return;
    if (!INVITE) { note.hidden = true; note.textContent = ''; return; }
    note.hidden = false;
    note.textContent = (window.T ? T('دعاك') : 'دعاك') + ' ' + INVITE + ' — ' +
      (window.T ? T('اعمل حسابك وهتلاقي طلب صداقة منه مستنيك') : 'اعمل حسابك وهتلاقي طلب صداقة منه مستنيك');
  }

  /* ---------------- auth screens ---------------- */
  const showLogin = () => {
    $('#loginWin').classList.remove('hidden');
    if (INVITE) { toRegisterScreen(); }
    $('#buddyWin').classList.add('hidden');
    $('#imLayer').innerHTML = '';
    S.wins.clear();
  };

  function toRegisterScreen(){
    $('#loginForm').classList.add('hidden'); $('#regForm').classList.remove('hidden');
    $('#toRegister').classList.add('hidden'); $('#toLogin').classList.remove('hidden');
    showInviteNote();
    const f = $('#regName'); if (f) f.focus();
  }
  $('#toRegister').addEventListener('click', e => { e.preventDefault(); toRegisterScreen(); });
  $('#toLogin').addEventListener('click', e => {
    e.preventDefault();
    $('#regForm').classList.add('hidden'); $('#loginForm').classList.remove('hidden');
    $('#toLogin').classList.add('hidden'); $('#toRegister').classList.remove('hidden');
  });

  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('#loginErr'); err.textContent = '';
    const user = $('#loginUser').value.trim().toLowerCase();
    const pass = $('#loginPass').value;
    if (!user || !pass) { err.textContent = 'اكتب اسم المستخدم وكلمة السر'; return; }
    const btn = $('#loginBtn'); btn.disabled = true; btn.textContent = 'بيدخل…';
    try {
      audio();
      const s = await rpc('tg_salt', { p_username:user });
      if (!s || s.error) { err.textContent = 'مفيش حساب بالاسم ده'; return; }
      const { hash } = await pbkdf2(pass, s.salt, s.iter);
      const r = await rpc('tg_login', { p_username:user, p_hash:hash, p_status:$('#loginStatus').value,
        p_remember: !$('#rememberMe') || $('#rememberMe').checked });
      if (!r || r.error) {
        const code = r && r.error;
        err.textContent =
          code === 'bad' ? 'كلمة السر غلط — جرّب تاني' :
          code === 'locked' ? 'قفلنا الدخول بعد ٥ محاولات غلط — استنى ربع ساعة وجرّب' :
          code === 'slow_down' ? 'محاولات كتير في وقت قصير — استنى شوية' :
          'مش عارف أدخّلك، جرّب تاني';
        return;
      }
      startSession(r);
    } catch (ex) {
      err.textContent = 'مشكلة في الاتصال: ' + ex.message;
    } finally {
      btn.disabled = false; btn.textContent = 'دخول';
    }
  });

  /* "ادخل مخفي" والحالة بيعبّروا عن نفس الحاجة */
  (function(){
    const inv = $('#loginInvisible'), lst = $('#loginStatus');
    if (!inv || !lst) return;
    inv.addEventListener('change', () => {
      if (inv.checked) lst.value = 'invisible';
      else if (lst.value === 'invisible') lst.value = 'online';
    });
    lst.addEventListener('change', () => { inv.checked = lst.value === 'invisible'; });
  })();

  (function(){
    const sel = $('#loginLang');
    if (!sel) return;
    sel.value = window.TG ? TG.lang() : 'ar';
    sel.addEventListener('change', () => { if (window.TG) TG.setLang(sel.value); });
  })();

  $('#regForm').addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('#regErr'); err.textContent = '';
    const name = $('#regName').value.trim();
    const user = $('#regUser').value.trim().toLowerCase();
    const p1 = $('#regPass').value, p2 = $('#regPass2').value;
    if (!name) { err.textContent = 'اكتب اسمك'; return; }
    if (!/^[a-z0-9_]{3,20}$/.test(user)) { err.textContent = 'اسم المستخدم ٣ حروف إنجليزي على الأقل، من غير مسافات'; return; }
    if (p1.length < 6) { err.textContent = 'كلمة السر ٦ حروف على الأقل'; return; }
    if (p1 !== p2) { err.textContent = 'كلمتين السر مش زي بعض'; return; }
    const btn = $('#regBtn'); btn.disabled = true; btn.textContent = 'بيتعمل…';
    try {
      const h = await pbkdf2(p1);
      const r = await rpc('tg_register', { p_username:user, p_display:name, p_hash:h.hash, p_salt:h.salt, p_iter:h.iter, p_invite:INVITE || null });
      if (!r || r.error) {
        err.textContent = r && r.error === 'taken' ? 'الاسم ده محجوز، جرّب غيره' : 'مش عارف أعمل الحساب';
        return;
      }
      startSession(r);
    } catch (ex) {
      err.textContent = 'مشكلة في الاتصال: ' + ex.message;
    } finally {
      btn.disabled = false; btn.textContent = 'اعمل حساب';
    }
  });

  /* ---------------- media: display pictures, photos, files ---------------- */
  const AV = {};      /* user id -> data url */
  const MEDIA = {};   /* media id -> data url */
  const AVATAR_MAX = 3 * 1024 * 1024;

  function fmtSize(n){
    if (!n) return '';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }
  /* postgres بيرجّع base64 فيه سطور جديدة، والسطور دي بتخلي url("...") باطل
     في الـ CSS فالصورة ماكانتش بترسم جوه نافذة المحادثة */
  function dataUrl(mime, b64){ return 'data:' + (mime || 'application/octet-stream') + ';base64,' + String(b64 || '').replace(/\s+/g, ''); }

  async function fetchMedia(id){
    if (MEDIA[id]) return MEDIA[id];
    try {
      const r = await rpc('tg_media_get', { p_token:S.token, p_id:id });
      if (!r || r.error) return null;
      MEDIA[id] = dataUrl(r.mime, r.data);
      return MEDIA[id];
    } catch (e) { return null; }
  }

  const AV_BUSY = {};
  async function loadAvatar(u){
    if (!u || !u.avatar || AV[u.id] || AV_BUSY[u.id]) return;
    AV_BUSY[u.id] = true;
    const url = await fetchMedia(u.avatar);
    delete AV_BUSY[u.id];
    AV[u.id] = url || '';
    if (url) renderContacts();
  }
  function avatarOf(u){ return (u && AV[u.id]) || ''; }

  function faceHtml(c){
    const av = avatarOf(c);
    if (av) return '<img class="face av" src="' + av + '" alt="">';
    return FACE[c.status] || FACE.offline;
  }

  function fileToBase64(f){
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => { const s = String(fr.result || ''); res(s.slice(s.indexOf(',') + 1)); };
      fr.onerror = rej;
      fr.readAsDataURL(f);
    });
  }
  function pickFile(accept, cb){
    const inp = document.createElement('input');
    inp.type = 'file';
    if (accept) inp.accept = accept;
    inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0];
      inp.remove();
      if (f) cb(f);
    });
    inp.click();
  }
  const UP_ERR = {
    bad_type:'النوع ده مش مسموح',
    too_big:'الحد الأقصى ٣ ميجا',
    slow_down:'بعّد شوية وكمان جرّب',
    auth:'الجلسة انتهت — ادخل تاني',
    empty:'الملف فاضي'
  };
  async function uploadFile(f){
    if (!f) return null;
    if (f.size > AVATAR_MAX) { toast('الحد الأقصى ٣ ميجا'); return null; }
    const b64 = await fileToBase64(f);
    const r = await rpc('tg_upload', { p_token:S.token, p_mime:f.type || 'application/octet-stream', p_name:f.name || '', p_data:b64 });
    if (!r || r.error) { toast(UP_ERR[r && r.error] || 'مش عارف أرفع الملف'); return null; }
    return { id:r.id, mime:r.mime, size:r.size, name:f.name || '', b64:b64 };
  }

  /* ---------------- session ---------------- */
  /* الجلسة تتخزن في localStorage لو "تفتكرني" متعلمة، وإلا في sessionStorage
     فتنسى أول ما التاب يقفل. */
  function saveSession(){
    const raw = JSON.stringify({ token:S.token, user:S.me });
    const box = $('#rememberMe');
    const remember = !box || box.checked;
    try {
      if (remember) { localStorage.setItem(SKEY, raw); sessionStorage.removeItem(SKEY); }
      else { sessionStorage.setItem(SKEY, raw); localStorage.removeItem(SKEY); }
    } catch (e) {}
  }
  function readSession(){
    try { return JSON.parse(localStorage.getItem(SKEY) || sessionStorage.getItem(SKEY) || '{}'); } catch (e) { return {}; }
  }
  function dropSession(){
    try { localStorage.removeItem(SKEY); sessionStorage.removeItem(SKEY); } catch (e) {}
  }

  function startSession(r){
    S.token = r.token; S.me = r.user;
    saveSession();
    $('#loginWin').classList.add('hidden');
    $('#buddyWin').classList.remove('hidden');
    $('#meName').textContent = S.me.display;
    const av1 = $('#meAvatar'); if (av1) av1.textContent = (S.me.display || '?').trim().charAt(0);
    $('#statusSel').value = S.me.status === 'invisible' ? 'invisible' : (S.me.status || 'online');
    playLogin();
    S.cursor = Number(localStorage.getItem(cursorKey()) || 0);
    S.lastId = S.cursor;
    S.quiet = S.cursor === 0;
    S.seen.clear();
    renderSoundBtn();
    poll(); startPolling();
  }

  let RT = { client:null, channel:null };
  function rtConnect(){
    const cfg = window.TORGO_CONFIG || {};
    if (!window.supabase || !cfg.supabaseUrl || !S.me) return;
    try {
      if (!RT.client) RT.client = window.supabase.createClient(cfg.supabaseUrl, cfg.anonKey);
      window.__rt = RT;
      if (RT.channel) { try { RT.client.removeChannel(RT.channel); } catch (e) {} }
      RT.channel = RT.client.channel('tg:' + (S.me.rt || S.me.id))
        .on('broadcast', { event: 'ping' }, (msg) => {
          const pl = (msg && msg.payload) || {};
          if (pl.g) applyRemoteGame(pl.from, pl.g);
          quickSync();
          poll();
        })
        .on('broadcast', { event: 'signal' }, (msg) => { onSignal((msg && msg.payload) || {}); })
        .subscribe((status) => {
          window.__rtStatus = status;
          if (status === 'SUBSCRIBED') {
            S.rt = true;
            if (S.timer) { clearInterval(S.timer); S.timer = setInterval(poll, POLL_MS_RT); }
          }
        });
    } catch (e) {}
  }
  async function quickSync(){
    try {
      const r = await rpc('tg_since', { p_token:S.token, p_after:S.cursor || 0 });
      if (!r || r.error || !r.messages || !r.messages.length) return;
      r.messages.forEach(m => { if (m.id > S.cursor) S.cursor = m.id; handleMsg(m); });
      localStorage.setItem(cursorKey(), String(S.cursor));
    } catch (e) {}
  }
  async function rtPing(peerId, game){
    const cfg = window.TORGO_CONFIG || {};
    if (!cfg.supabaseUrl || !cfg.anonKey || !peerId) return;
    try {
      const peer = S.byId[peerId];
      const topic = 'tg:' + ((peer && peer.rt) || peerId);
      const payload = { from: S.me ? S.me.id : null };
      if (game) payload.g = game;   /* gid|move|cell — عشان اللعبة تتحرك على طول */
      await fetch(cfg.supabaseUrl + '/realtime/v1/api/broadcast', {
        method: 'POST',
        headers: { 'Content-Type':'application/json', apikey: cfg.anonKey, Authorization: 'Bearer ' + cfg.anonKey },
        body: JSON.stringify({ messages: [{ topic: topic, event: 'ping', payload: payload }] })
      });
    } catch (e) {}
  }

  function startPolling(){
    if (S.timer) clearInterval(S.timer);
    S.rt = false;
    S.timer = setInterval(poll, POLL_MS);
    rtConnect();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  }

  async function poll(){
    if (!S.token) return;
    try {
      const r = await rpc('tg_poll', { p_token:S.token, p_since:S.cursor });
      if (!r || r.error === 'auth') { doLogout(true); return; }
      setNet(true);
      const prevSt = S.prevStatus || {};
      (r.contacts || []).forEach(c => {
        const was = prevSt[c.id];
        if (!was || was === c.status) return;
        const wasOff = (was === 'offline' || was === 'invisible');
        const nowOff = (c.status === 'offline' || c.status === 'invisible');
        if (wasOff && !nowOff) playOnline();
        else if (!wasOff && nowOff) playOffline();
      });
      S.prevStatus = {};
      (r.contacts || []).forEach(c => { S.prevStatus[c.id] = c.status; });
      S.contacts = r.contacts || [];
      S.requests = r.requests || [];
      S.statusMsg = r.status_msg || '';
      S.byId = {}; S.contacts.forEach(c => S.byId[c.id] = c);
      renderContacts(); updateReqBadge();
      S.wins.forEach(w => renderBanner(w));
      (r.messages || []).forEach(m => { if (m.id > S.cursor) S.cursor = m.id; handleMsg(m); });
      localStorage.setItem(cursorKey(), String(S.cursor));
      S.quiet = false;
    } catch (e) { setNet(false); }
  }

  function setNet(ok){
    if (ok === S.net) return;
    S.net = ok;
    const ns = $('#netState'); if (!ns) return;
    ns.textContent = ok ? 'متصل' : 'النت واقف — بحاول';
    ns.style.color = ok ? '' : '#b3261e';
    const cd = $('#connDot'); if (cd) cd.className = 'conn-dot' + (ok ? '' : ' bad');
  }

  async function doLogout(silent){
    if (S.timer) { clearInterval(S.timer); S.timer = null; }
    if (S.token && !silent) { try { await rpc('tg_logout', { p_token:S.token }); } catch (e) {} }
    S.token = null; S.me = null; S.contacts = []; S.lastId = 0;
    dropSession();
    document.title = 'TorGo Messenger';
    showLogin();
    if (silent) toast('انتهت الجلسة — ادخل تاني');
  }

  const lo = $('#logoutBtn'); if (lo) lo.addEventListener('click', () => doLogout(false));
  const rf = $('#refreshBtn'); if (rf) rf.addEventListener('click', () => poll());
  $('#statusSel').addEventListener('change', async e => {
    const st = e.target.value;
    $('#meDot').className = 'dot ' + dotCls(st);
    try { await rpc('tg_set_status', { p_token:S.token, p_status:st }); } catch (err) { toast('الحالة مش اتظبطت'); }
    poll();
  });

  /* ---------------- buddy list ---------------- */
  function renderContacts(){
    const box = $('#buddyList');
    const keepScroll = box ? box.scrollTop : 0;
    const focusedPeer = (function(){ const ids = Array.from(S.wins.keys()); return ids.length ? ids[ids.length - 1] : null; })();
    const on = S.contacts.filter(c => c.status !== 'offline');
    const off = showOff ? S.contacts.filter(c => c.status === 'offline') : [];
    const tri = '<svg class="tri" viewBox="0 0 9 9"><path d="M0 1h9L4.5 7z" fill="#000"/></svg>';
    const rows = [];
    const group = (title, list) => {
      rows.push(`<div class="grp">${tri}<span>${title}</span><span class="cnt">(${list.length})</span></div>`);
      list.forEach(c => {
        const n = S.unread[c.id] || 0;
        rows.push(`<div class="buddy ${c.status === 'offline' ? 'off' : ''} ${n ? 'unread' : ''}" data-id="${c.id}" title="${esc(c.display)} — ${STATUS[c.status] || ''}">
          ${faceHtml(c)}
          <span class="nm">${esc(c.display)}${c.status === 'offline' ? '' : ' <small>' + (STATUS[c.status] || '') + '</small>'}</span>
          ${n ? `<span class="badge">${n}</span>` : ''}
        </div>`);
      });
    };
    group('الأصحاب (متاح)', on); group('الأصحاب (أوفلاين)', off);
    box.innerHTML = rows.join('');
    if (keepScroll) box.scrollTop = keepScroll;
    if (focusedPeer) { const sel = box.querySelector('.buddy[data-id="' + focusedPeer + '"]'); if (sel) sel.classList.add('sel'); }
    box.querySelectorAll('.buddy').forEach(el => el.addEventListener('click', () => openWin(el.dataset.id)));
    const oc = $('#onlineCount'); if (oc) oc.textContent = '\u2066' + on.length + '\u2069 متاح';
    S.wins.forEach(w => {
      const c = S.byId[w.peer];
      if (c) updateWinHeader(w, c);
      paintAvatar(w);
    });
    S.contacts.forEach(c => { if (c.avatar && !AV[c.id]) loadAvatar(c); });
    if (S.me && S.me.avatar && !AV[S.me.id]) loadAvatar(S.me);
  }

  /* ---------------- IM windows ---------------- */
  function openWin(peerId){
    const peer = S.byId[peerId];
    if (!peer) { toast('الحساب ده مش موجود'); return; }
    let w = S.wins.get(peerId);
    if (w) { focusWin(w); return; }
    const el = mk('section', 'win im-win');
    el.innerHTML = `
            <header class="titlebar" data-drag="1">
              <span class="tb-left">
                <span class="tb-mark"></span>
                <span class="tb-title">${esc(peer.display)} — ${(window.T ? T('محادثة') : 'محادثة')}</span>
                <span class="peer-status">${STATUS[peer.status] || ''}</span>
              </span>
              <span class="tb-btns"><i class="tb-min"></i><i class="tb-max"></i><button class="tb-x" data-close="1" title="إغلاق">✕</button></span>
            </header>
      
            <div class="menubar im-menubar">
              <span class="mi">محادثة</span><span class="mi">تعديل</span><span class="mi">عرض</span><span class="mi">إجراءات</span><span class="mi">مساعدة</span>
              <span class="im-search"><input type="text" placeholder="ابحث في الويب" tabindex="-1"></span>
            </div>
      
            <div class="im-callbar">
              <span class="call-group">
                <button type="button" class="call-pill" title="اتصال"><span class="orb"></span><span>اتصال</span></button>
                <button type="button" class="call-caret" title="خيارات الاتصال"></button>
              </span>
              <button type="button" class="im-tool"><span class="ti ti-plug"></span><span class="tl">إضافات</span></button>
              <button type="button" class="im-tool"><span class="ti ti-cam"></span><span class="tl">ويب كام</span></button>
              <button type="button" class="im-tool"><span class="ti ti-dice"></span><span class="tl">ألعاب</span></button>
              <button type="button" class="im-tool"><span class="ti ti-file"></span><span class="tl">إرسال ملف</span></button>
              <button type="button" class="im-tool"><span class="ti ti-photos"></span><span class="tl">صور</span></button>
              <button type="button" class="im-more" title="أدوات تانية"></button>
            </div>
      
            <div class="im-presence">
              <span class="pres-face"></span>
              <span class="pres-name">${esc(peer.display)}</span>
              <span class="pres-acts">
                <button type="button" class="pres-btn pres-add">إضافة</button>
                <button type="button" class="pres-btn pres-ignore">تجاهل</button>
                <button type="button" class="pres-card" title="بياناته"></button>
              </span>
            </div>
      
            <div class="im-transcript">
              <div class="im-banner" hidden></div>
            </div>
      
            <div class="im-bottom">
              <div class="im-emo">
                <button type="button" class="smile" data-smile=":)" title=":)">${EMO[':)']}</button>
                <button type="button" class="smile" data-smile=":D" title=":D">${EMO[':D']}</button>
                <button type="button" class="smile" data-smile=";)" title=";)">${EMO[';)']}</button>
                <button type="button" class="smile" data-smile="<3" title="<3">${EMO['<3']}</button>
                <button type="button" class="smile" data-smile="8)" title="8)">${EMO['8)']}</button>
                <button type="button" class="fmt" data-fmt="**" title="عريض">B</button>
                <button type="button" class="fmt" data-fmt="__" title="مائل">I</button>
                <button type="button" class="imv" title="IMVironment">IMVironment</button>
                <button type="button" class="im-block" title="حجب المستخدم"></button>
                <button type="button" class="im-smilepick" title="الإيموشنز"></button>
              </div>
              <div class="im-compose">
                <textarea class="im-input" rows="3" placeholder="اكتب رسالتك… (Enter يبعت)"></textarea>
                <div class="im-actions">
                  <button type="button" class="btn send">إرسال</button>
                  <button type="button" class="btn buzz">Buzz</button>
                </div>
              </div>
              <div class="im-rail">
                <div class="im-rail-top"><span class="im-rail-txt">تغيير<br>صورة العرض</span></div>
                <div class="im-rail-caret"></div>
              </div>
            </div>
      
            <div class="im-foot"><span class="im-foot-txt"></span><span class="grip"></span></div>
      `;
    $('#imLayer').appendChild(el);

    const idx = S.wins.size;
    if (window.innerWidth > 760) {
      el.style.left = (330 + (idx % 4) * 26) + 'px';
      el.style.top  = (70 + (idx % 4) * 22) + 'px';
    }
    w = { peer:peerId, el, trans:el.querySelector('.im-transcript'), input:el.querySelector('.im-input'), lastId:0, loaded:false,
          foot:el.querySelector('.im-foot'), banner:el.querySelector('.im-banner') };
    renderBanner(w);
    S.wins.set(peerId, w);
    delete S.unread[peerId];
    renderContacts();

    el.addEventListener('mousedown', () => focusWin(w));
    el.querySelector('[data-close]').addEventListener('click', e => { e.stopPropagation(); closeWin(peerId); });
    el.querySelector('.send').addEventListener('click', () => send(w, 'msg'));
    el.querySelector('.buzz').addEventListener('click', () => send(w, 'buzz'));
    el.querySelectorAll('.fmt').forEach(b => b.addEventListener('click', () => wrapSel(w, b.dataset.fmt)));
    el.querySelectorAll('.smile').forEach(b => b.addEventListener('click', () => insertAtCursor(w.input, b.dataset.smile)));
    w.input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(w, 'msg'); }
    });
    /* ---- controls of the IM module ---- */
    const soon = (sel, msg) => el.querySelectorAll(sel).forEach(b => {
      b.title = msg || 'لسه مش متاح — جاي قريب';
      b.addEventListener('click', () => toast(b.title));
    });
    soon('.im-callbar .im-more, .imv, .im-block',
         'لسه مش متاح في النسخة الويب — جاي قريب');
    const toolBy = cls => { const i = el.querySelector('.im-tool .' + cls); return i ? i.closest('button') : null; };
    const photosBtn = toolBy('ti-photos'), fileBtn = toolBy('ti-file');
    const plugBtn = toolBy('ti-plug'), camBtn = toolBy('ti-cam'), gamesBtn = toolBy('ti-dice');
    if (plugBtn) { plugBtn.title = 'لسه مش متاح — جاي قريب'; plugBtn.addEventListener('click', () => toast(plugBtn.title)); }
    if (camBtn) { camBtn.title = 'مكالمة فيديو'; camBtn.addEventListener('click', () => startCall(w.peer, 'video')); }
    const callPill = el.querySelector('.im-callbar .call-pill');
    if (callPill) { callPill.title = 'مكالمة صوت'; callPill.addEventListener('click', () => startCall(w.peer, 'audio')); }
    const callCaret = el.querySelector('.im-callbar .call-caret');
    if (callCaret) callCaret.addEventListener('click', () => {
      dialog({
        title: 'خيارات الاتصال',
        html: '<p class="dlg-p">اتصل بـ <b>' + esc((S.byId[w.peer] || {}).display || '') + '</b></p>',
        buttons: [
          { label: 'مكالمة صوت', primary: true, onClick: () => { startCall(w.peer, 'audio'); } },
          { label: 'مكالمة فيديو', onClick: () => { startCall(w.peer, 'video'); } }
        ]
      });
    });
    if (gamesBtn) {
      gamesBtn.title = 'ألعاب';
      gamesBtn.addEventListener('click', () => {
        dialog({
          title:'ألعاب',
          html:'<p class="dlg-p">اختار لعبة:</p>',
          onOpen(el, close){
            const box = mk('div', 'dlg-list');
            const xo = mk('button', 'dlg-item', '<span>XO — تلاتة في صف</span>');
            xo.addEventListener('click', () => { close(); startXO(w); });
            box.appendChild(xo);
            const chess = mk('button', 'dlg-item', '<span>شطرنج — جاي قريب</span>');
            chess.disabled = true;
            box.appendChild(chess);
            el.querySelector('.dlg-body').appendChild(box);
          },
          buttons:[{label:'إغلاق'}]
        });
      });
    }
    if (photosBtn) {
      photosBtn.title = 'ابعت صورة';
      photosBtn.addEventListener('click', () => pickFile('image/*', async f => {
        const up = await uploadFile(f); if (up) sendMedia(w, 'img', up);
      }));
    }
    if (fileBtn) {
      fileBtn.title = 'ابعت ملف';
      fileBtn.addEventListener('click', () => pickFile(null, async f => {
        const up = await uploadFile(f); if (up) sendMedia(w, 'file', up);
      }));
    }
    const railTop = el.querySelector('.im-rail-top');
    if (railTop) {
      railTop.title = 'غيّر صورة العرض';
      railTop.style.cursor = 'pointer';
      railTop.addEventListener('click', () => pickFile('image/*', async f => {
        const up = await uploadFile(f); if (!up) return;
        const r = await rpc('tg_set_avatar', { p_token:S.token, p_id:up.id });
        if (!r || r.error) { toast('مش عارف أحفظ الصورة'); return; }
        S.me.avatar = r.avatar;
        AV[S.me.id] = dataUrl(up.mime, up.b64);
        const me = $('#meAvatar'); if (me) { me.style.backgroundImage = 'url("' + AV[S.me.id] + '")'; me.style.backgroundSize = 'cover'; }
        paintMyPic(w, AV[S.me.id]);
        paintAvatar(w);
        toast('صورة العرض اتغيرت');
        poll();
      }));
    }
    const railCaret = el.querySelector('.im-rail-caret');
    if (railCaret) { railCaret.title = 'خيارات صورة العرض'; railCaret.addEventListener('click', () => toast('اختار صورة من المربع اللي جنبها')); }
    paintAvatar(w);
    if (S.byId[w.peer]) loadAvatar(S.byId[w.peer]).then(() => paintAvatar(w));
    const addB = el.querySelector('.pres-add'), ignB = el.querySelector('.pres-ignore');
    if (addB) { addB.title = 'ده صاحبك بالفعل'; addB.addEventListener('click', () => toast('ده صاحبك بالفعل — مش محتاج تضيفه')); }
    if (ignB) { ignB.title = 'مش محتاج تتجاهله'; ignB.addEventListener('click', () => toast('انتوا أصحاب — مش محتاج تتجاهله')); }
    const card = el.querySelector('.pres-card');
    if (card) card.addEventListener('click', () => {
      const p = S.byId[w.peer] || {};
      dialog({
        title: 'بيانات ' + (p.display || ''),
        html: '<p class="dlg-p"><b>' + esc(p.display || '') + '</b></p>' +
              '<p class="dlg-p">اسم المستخدم: ' + esc(p.username || '—') + '</p>' +
              '<p class="dlg-p">حالته دلوقتي: ' + esc(STATUS[p.status] || 'أوفلاين') + '</p>' +
              (p.status_msg ? '<p class="dlg-p">رسالته: ' + esc(p.status_msg) + '</p>' : ''),
        buttons: [{ label:'إغلاق' }]
      });
    });
    const pick = el.querySelector('.im-smilepick');
    if (pick) pick.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const open = el.querySelector('.im-smilepop');
      if (open) { open.remove(); return; }
      const pop = mk('div', 'im-smilepop');
      Object.keys(EMO).forEach(k => {
        const b = mk('button', 'smile');
        b.title = k; b.innerHTML = EMO[k];
        b.addEventListener('click', () => { insertAtCursor(w.input, k); pop.remove(); });
        pop.appendChild(b);
      });
      el.appendChild(pop);
      const er = el.getBoundingClientRect(), pr = pick.getBoundingClientRect();
      pop.style.top = Math.max(4, pr.top - er.top - pop.offsetHeight - 4) + 'px';
      pop.style.left = Math.max(4, Math.min(pr.left - er.left - 40, er.width - pop.offsetWidth - 4)) + 'px';
    });

    const sIn = el.querySelector('.im-search input');
    if (sIn) {
      sIn.readOnly = true;
      sIn.title = 'البحث في الويب لسه مش متاح';
      sIn.addEventListener('click', () => toast('البحث في الويب لسه مش متاح'));
    }
    el.querySelectorAll('.im-menubar .mi').forEach(mi => {
      const t = mi.textContent.trim();
      if (t === 'محادثة') mi.addEventListener('click', () => w.input.focus());
      else if (t === 'عرض') mi.addEventListener('click', () => {
        el.classList.toggle('show-times');
        toast(el.classList.contains('show-times') ? 'الوقت ظاهر جنب كل رسالة' : 'الوقت بيظهر لما تقف على الرسالة');
      });
      else if (t === 'مساعدة') mi.addEventListener('click', () => { if (A.help) A.help(); });
      else mi.addEventListener('click', () => toast('«' + t + '» لسه مش متاح في النسخة الويب'));
    });

    makeDraggable(el, el.querySelector('.titlebar'));
    makeResizable(el, 400, 340);
    focusWin(w);
    loadHistory(w);
  }

  function renderBanner(w){
    if (!w.banner) return;
    const inv = S.me && S.me.status === 'invisible';
    if (!inv) { w.banner.hidden = true; w.banner.textContent = ''; return; }
    const peer = S.byId[w.peer];
    w.banner.hidden = false;
    w.banner.textContent = 'انت ظاهر «مخفي» لـ ' + (peer ? peer.display : '') + ' — بيشوفوك offline ومش هيعرفوا انك متاح.';
  }

  function renderFoot(w, when){
    if (!w.foot || !when) return;
    const d = new Date(when);
    const date = d.toLocaleDateString('ar-EG', { year:'numeric', month:'long', day:'numeric' });
    const time = d.toLocaleTimeString('ar-EG', { hour:'2-digit', minute:'2-digit' });
    let txt = w.foot.querySelector('.im-foot-txt');
    if (!txt) { txt = mk('span', 'im-foot-txt'); w.foot.insertBefore(txt, w.foot.firstChild); }
    const en = window.TG && TG.lang() === 'en';
    const dstr = d.toLocaleDateString(en ? 'en-GB' : 'ar-EG', { day:'2-digit', month:'2-digit', year:'numeric' });
    const tstr = d.toLocaleTimeString(en ? 'en-US' : 'ar-EG', { hour:'2-digit', minute:'2-digit' });
    txt.textContent = en ? ('Last message received on ' + dstr + ' at ' + tstr)
                         : ('آخر رسالة وصلت ' + dstr + ' الساعة ' + tstr);
  }

  function focusWin(w){
    w.el.style.zIndex = ++S.zTop;
    document.querySelectorAll('.buddy.sel').forEach(b => b.classList.remove('sel'));
    const row = document.querySelector(`.buddy[data-id="${w.peer}"]`);
    if (row) row.classList.add('sel');
  }
  function closeWin(peerId){
    const w = S.wins.get(peerId); if (!w) return;
    w.el.remove(); S.wins.delete(peerId);
    document.querySelectorAll('.buddy.sel').forEach(b => b.classList.remove('sel'));
  }
  function paintAvatar(w){
    const c = S.byId[w.peer];
    if (c && c.avatar) fetchMedia(c.avatar).then(url => {
      if (!url) return;
      const pf = w.el.querySelector('.pres-face');
      if (pf) { pf.style.backgroundImage = 'url("' + url + '")'; pf.style.backgroundSize = 'cover'; pf.style.backgroundPosition = 'center'; }
      const tm = w.el.querySelector('.tb-mark');
      if (tm) { tm.style.backgroundImage = 'url("' + url + '")'; tm.style.backgroundSize = 'cover'; }
    });
    if (S.me && S.me.avatar) fetchMedia(S.me.avatar).then(url => {
      if (!url) return;
      paintMyPic(w, url);
    });
  }
  /* صورتك انت في مربع «تغيير صورة العرض» */
  function paintMyPic(w, url){
    const box = w.el.querySelector('.im-rail-top') || w.el.querySelector('.im-rail');
    if (!box || !url) return;
    box.style.backgroundImage = 'url("' + url + '")';
    box.style.backgroundSize = 'contain';
    box.style.backgroundPosition = 'center';
    box.style.backgroundRepeat = 'no-repeat';
    const rail = w.el.querySelector('.im-rail');
    if (rail) rail.classList.add('has-pic');
  }

  function updateWinHeader(w, c){
    const t = w.el.querySelector('.tb-title'); if (t) t.textContent = c.display + ' — ' + (window.T ? T('محادثة') : 'محادثة');
    const s = w.el.querySelector('.peer-status'); if (s) s.textContent = STATUS[c.status] || '';
  }

  async function loadHistory(w){
    try {
      const r = await rpc('tg_history', { p_token:S.token, p_with:w.peer, p_limit:60 });
      if (!r || r.error) return;
      w.loaded = true;
      const list = r.messages || [];
      if (!list.length) {
        addSys(w, 'لسه مفيش كلام بينكم — ابدأ انت');
      } else {
        list.forEach(m => {
          if (S.seen.has(m.id)) return;
          S.seen.add(m.id);
          if (m.id > S.lastId) S.lastId = m.id;
          appendMsg(w, m, true);
        });
      }
      w.trans.scrollTop = w.trans.scrollHeight;
    } catch (e) { /* ignore */ }
  }

  function handleMsg(m){
    if (m.id <= S.lastId) { /* still route duplicates from other devices */ }
    else S.lastId = m.id;
    if (S.seen.has(m.id)) return;
    S.seen.add(m.id);
    if (S.seen.size > 800) S.seen = new Set(Array.from(S.seen).slice(-400));

    const mine = m.from === S.me.id;
    const peerId = mine ? m.to : m.from;
    if (S.quiet) {
      S.seen.delete(m.id);
      if (!mine) { S.unread[peerId] = (S.unread[peerId] || 0) + 1; renderContacts(); }
      return;
    }
    let w = S.wins.get(peerId);
    if (!w) {
      if (!mine) {
        openWin(peerId);
        w = S.wins.get(peerId);
        if (!w) return;
      } else {
        return;
      }
    }
    appendMsg(w, m, false);
    if (!mine) {
    if (m.kind === 'buzz') { w.el.classList.remove('shake'); void w.el.offsetWidth; w.el.classList.add('shake'); playBuzz(); }
      else { playMsg(); }
      const active = document.activeElement === w.input || document.hasFocus();
      if (!active) { S.unread[peerId] = (S.unread[peerId] || 0) + 1; renderContacts(); }
      document.title = '💬 رسالة من ' + (S.byId[peerId] ? S.byId[peerId].display : '') + ' — TorGo';
      setTimeout(() => { document.title = 'TorGo Messenger'; }, 6000);
    }
    w.trans.scrollTop = w.trans.scrollHeight;
  }

  function appendMsg(w, m, quiet){
    const mine = m.from === S.me.id;
    const who = mine ? 'أنا' : (S.byId[m.from] ? S.byId[m.from].display : 'صاحبك');
    const color = mine ? '#0000c0' : '#8b0000';
    const t = new Date(m.at);
    const hh = String(t.getHours()).padStart(2,'0'), mm = String(t.getMinutes()).padStart(2,'0');
      if (m.kind === 'game') { applyGameMsg(w, m); renderFoot(w, m.at); return; }
    if (m.kind === 'img' || m.kind === 'file') {
      const bits = String(m.body || '').split('|');
      const id = bits[0], size = Number(bits[1] || 0), nm = bits.slice(2).join('|');
      const d = mk('div', 'line');
      d.innerHTML = `<span class="n" style="color:${color}">${esc(who)}:</span> <span class="media-wait">…</span>`;
      w.trans.appendChild(d);
      const slot = d.querySelector('.media-wait');
      fetchMedia(id).then(url => {
        if (!slot) return;
        if (!url) { slot.textContent = '(الملف مش موجود)'; return; }
        if (m.kind === 'img') {
          const im = document.createElement('img');
          im.className = 'im-media'; im.src = url; im.alt = nm || '';
          im.addEventListener('load', () => { w.trans.scrollTop = w.trans.scrollHeight; });
          slot.replaceWith(im);
        } else {
          const a = document.createElement('a');
          a.className = 'im-file'; a.href = url; a.download = nm || 'file';
          a.textContent = '📎 ' + (nm || 'file') + ' (' + fmtSize(size) + ')';
          slot.replaceWith(a);
        }
      });
      renderFoot(w, m.at);
      return;
    }
    if (m.kind === 'buzz') {
      const d = mk('div', 'line');
      d.innerHTML = `<span class="t">[${hh}:${mm}]</span> <span class="buzzline">${mine ? 'أنت بعتّ Buzz!' : esc(who) + ' بعتلك Buzz!'}</span>`;
      w.trans.appendChild(d);
      renderFoot(w, m.at);
      return;
    }
    const HEART = '\u0001';
    let body = esc(String(m.body).split('<3').join(HEART));
    body = emo(body).split(HEART).join(EMO['<3'])
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/__([^_]+)__/g, '<i>$1</i>')
      .replace(/\n/g, '<br>');
    const d = mk('div', 'line');
    d.title = hh + ':' + mm;
    d.innerHTML = `<span class="n" style="color:${color}">${esc(who)}:</span> ${body}`;
    w.trans.appendChild(d);
    renderFoot(w, m.at);
  }

  function addSys(w, text){
    const d = mk('div', 'line sys', esc(text));
    w.trans.appendChild(d);
  }

  async function sendMedia(w, kind, up){
    try {
      const body = up.id + '|' + up.size + '|' + String(up.name || '').replace(/\|/g, ' ');
      const r = await rpc('tg_send', { p_token:S.token, p_to:w.peer, p_kind:kind, p_body:body });
      if (!r || r.error) { toast(r && r.error === 'slow_down' ? 'استنى شوية' : 'الرسالة مش اتبعتت'); return; }
      rtPing(w.peer);
      quickSync();
    } catch (e) { toast('مشكلة في الاتصال'); }
  }

  /* ---------------- games: XO ---------------- */
  const XO_WINS = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  function xoWinner(b){
    for (let i = 0; i < XO_WINS.length; i++) {
      const w = XO_WINS[i];
      if (b[w[0]] && b[w[0]] === b[w[1]] && b[w[0]] === b[w[2]]) return b[w[0]];
    }
    return b.every(v => v) ? 'draw' : null;
  }
  function gameState(w, gid, starterId){
    w.games = w.games || {};
    if (!w.games[gid]) w.games[gid] = { board:Array(9).fill(''), starter:starterId, turn:'X', line:null };
    return w.games[gid];
  }
  function paintGame(w, gid){
    const g = w.games && w.games[gid]; if (!g) return;
    if (!g.line || !g.line.isConnected) {
      g.line = mk('div', 'line game-line');
      g.line.innerHTML = '<div class="xo-head"></div><div class="xo-board"></div>';
      w.trans.appendChild(g.line);
      const boardEl = g.line.querySelector('.xo-board');
      for (let i = 0; i < 9; i++) {
        const b = mk('button', 'xo-cell');
        b.dataset.i = String(i);
        b.addEventListener('click', () => playCell(w, gid, i));
        boardEl.appendChild(b);
      }
    }
    const myMark = (g.starter === S.me.id) ? 'X' : 'O';
    const res = xoWinner(g.board);
    const head = g.line.querySelector('.xo-head');
    const label = res === 'draw' ? 'تعادل' : res ? (res === myMark ? 'كسبت!' : 'خسرت') :
      (g.turn === myMark ? 'دورك' : 'مستني صاحبك');
    head.textContent = (window.T ? T(label) : label);
    g.line.querySelectorAll('.xo-cell').forEach((c, i) => {
      c.textContent = g.board[i] || '';
      c.className = 'xo-cell' + (g.board[i] ? ' ' + g.board[i].toLowerCase() : '');
    });
    w.trans.scrollTop = w.trans.scrollHeight;
  }
  function applyRemoteGame(fromId, spec){
    if (!fromId) return;
    const w = S.wins.get(fromId);
    if (!w) return;
    const p = String(spec || '').split('|');
    const gid = p[0], act = p[1], cell = Number(p[2]);
    if (!gid) return;
    const g = gameState(w, gid, fromId);
    if (act === 'start') { g.board = Array(9).fill(''); g.turn = 'X'; g.starter = fromId; }
    else if (act === 'move' && !xoWinner(g.board) && g.board[cell] === '') {
      const mark = (fromId === g.starter) ? 'X' : 'O';
      g.board[cell] = mark;
      g.turn = (mark === 'X') ? 'O' : 'X';
    }
    paintGame(w, gid);
  }
  function applyGameMsg(w, m){
    const p = String(m.body || '').split('|');
    if (p[0] !== 'xo') return;
    const gid = p[1], act = p[2], cell = Number(p[3]);
    const g = gameState(w, gid, m.from);
    if (act === 'start') { g.board = Array(9).fill(''); g.turn = 'X'; g.starter = m.from; }
    else if (act === 'move' && !xoWinner(g.board) && g.board[cell] === '') {
      const mark = (m.from === g.starter) ? 'X' : 'O';
      g.board[cell] = mark;
      g.turn = (mark === 'X') ? 'O' : 'X';
    }
    paintGame(w, gid);
    if (act === 'start' && m.from !== S.me.id) {
      playMsg();
      toast(((S.byId[m.from] || {}).display || '') + ' بدأ لعبة XO');
    }
  }
  async function playCell(w, gid, i){
    const g = w.games && w.games[gid]; if (!g) return;
    const myMark = (g.starter === S.me.id) ? 'X' : 'O';
    if (xoWinner(g.board) || g.turn !== myMark || g.board[i]) return;
    g.board[i] = myMark;
    g.turn = (myMark === 'X') ? 'O' : 'X';
    paintGame(w, gid);
    try { await rpc('tg_send', { p_token:S.token, p_to:w.peer, p_kind:'game', p_body:'xo|' + gid + '|move|' + i }); rtPing(w.peer, gid + '|move|' + i); } catch (e) {}
  }
  function startXO(w){
    const gid = String(Date.now()).slice(-9);
    const g = gameState(w, gid, S.me.id);
    g.board = Array(9).fill(''); g.turn = 'X';
    paintGame(w, gid);
    try { rpc('tg_send', { p_token:S.token, p_to:w.peer, p_kind:'game', p_body:'xo|' + gid + '|start|' }); rtPing(w.peer, gid + '|start|'); } catch (e) {}
  }

  async function send(w, kind){
    const body = w.input.value.trim();
    if (kind === 'msg' && !body) return;
    w.input.value = '';
    try {
      const r = await rpc('tg_send', { p_token:S.token, p_to:w.peer, p_body:body || '', p_kind:kind });
      if (!r || r.error) {
        if (kind === 'msg' && !w.input.value) w.input.value = body;
        toast('الرسالة مش اتبعتت — النص رجع في الخانة');
        return;
      }
      if (kind === 'buzz') playBuzz(); else playSend();
      rtPing(w.peer);
      await poll();
    } catch (e) { toast('مشكلة في الاتصال'); }
  }

  function wrapSel(w, marker){
    const ta = w.input, a = ta.selectionStart, b = ta.selectionEnd;
    const val = ta.value, sel = val.slice(a, b) || 'نص';
    ta.value = val.slice(0, a) + marker + sel + marker + val.slice(b);
    ta.focus(); ta.selectionStart = a + marker.length; ta.selectionEnd = a + marker.length + sel.length;
  }
  function insertAtCursor(ta, text){
    const a = ta.selectionStart, b = ta.selectionEnd, val = ta.value;
    ta.value = val.slice(0, a) + text + val.slice(b);
    ta.focus(); ta.selectionStart = ta.selectionEnd = a + text.length;
  }

  /* ---------------- dragging ---------------- */
  function makeDraggable(win, handle){
    let sx = 0, sy = 0, ox = 0, oy = 0, on = false;
    handle.addEventListener('mousedown', e => {
      if (window.innerWidth <= 760) return;
      if (e.target.closest('[data-close]')) return;
      on = true; sx = e.clientX; sy = e.clientY;
      const r = win.getBoundingClientRect(); ox = r.left; oy = r.top;
      win.style.left = ox + 'px'; win.style.top = oy + 'px';
      document.body.style.userSelect = 'none';
      e.preventDefault();
    });
    document.addEventListener('mousemove', e => {
      if (!on) return;
      win.style.left = Math.max(0, Math.min(window.innerWidth - 80, ox + e.clientX - sx)) + 'px';
      win.style.top  = Math.max(0, Math.min(window.innerHeight - 40, oy + e.clientY - sy)) + 'px';
    });
    document.addEventListener('mouseup', () => { on = false; document.body.style.userSelect = ''; });
  }

  /* تكبير/تصغير النوافذ من الحواف والأركان */
  function makeResizable(win, minW, minH){
    if (win.querySelector('.rz')) return;
    minW = minW || 240; minH = minH || 220;
    ['n','s','e','w','ne','nw','se','sw'].forEach(d => {
      const h = document.createElement('div');
      h.className = 'rz rz-' + d;
      win.appendChild(h);
      h.addEventListener('mousedown', e => {
        if (window.innerWidth <= 760) return;
        e.preventDefault(); e.stopPropagation();
        const r = win.getBoundingClientRect();
        const st = { x:e.clientX, y:e.clientY, l:r.left, t:r.top, w:r.width, h:r.height, d };
        win.style.left = r.left + 'px'; win.style.top = r.top + 'px';
        win.style.width = r.width + 'px'; win.style.height = r.height + 'px';
        document.body.classList.add('tg-resizing');
        function move(ev){
          const dx = ev.clientX - st.x, dy = ev.clientY - st.y;
          let w = st.w, hh = st.h, l = st.l, t = st.t;
          if (st.d.indexOf('e') > -1) w = Math.max(minW, st.w + dx);
          if (st.d.indexOf('s') > -1) hh = Math.max(minH, st.h + dy);
          if (st.d.indexOf('w') > -1) { w = Math.max(minW, st.w - dx); l = st.l + (st.w - w); }
          if (st.d.indexOf('n') > -1) { hh = Math.max(minH, st.h - dy); t = st.t + (st.h - hh); }
          win.style.width = w + 'px'; win.style.height = hh + 'px';
          win.style.left = Math.max(0, l) + 'px'; win.style.top = Math.max(0, t) + 'px';
        }
        function up(){
          document.removeEventListener('mousemove', move);
          document.removeEventListener('mouseup', up);
          document.body.classList.remove('tg-resizing');
        }
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', up);
      });
    });
  }

  /* نافذة الأصحاب: تتحرك من شريط عنوانها وتتكبّر من حوافها */
  (function(){
    const bw = $('#buddyWin');
    const bb = bw && bw.querySelector('.titlebar');
    if (!bw || !bb) return;
    makeDraggable(bw, bb);
    makeResizable(bw, 236, 320);
  })();

  /* ---------------- dialogs ---------------- */
  /* ---------------- مكالمات صوت وفيديو (WebRTC — STUN بس) ----------------
     كل إعدادات ICE في config.js (window.TORGO_ICE) عشان لو حبينا نحط TURN
     بعدين نغيّر مكان واحد بس ومش نلمس منطق المكالمة. */
  const CALL = { state:'idle', peer:null, kind:'audio', cid:null, pc:null, stream:null, ui:null, ring:null, resend:null, offer:null };
  const ct = s => (window.T ? T(s) : s);

  function iceConfig(){
    const c = window.TORGO_ICE;
    return (c && c.iceServers && c.iceServers.length) ? c : { iceServers: [] };
  }

  async function rtSignal(peerId, payload){
    const cfg = window.TORGO_CONFIG || {};
    if (!cfg.supabaseUrl || !cfg.anonKey || !peerId || !S.me) return;
    const peer = S.byId[peerId];
    const topic = 'tg:' + ((peer && peer.rt) || peerId);
    const body = Object.assign({ from:S.me.id, name:S.me.display }, payload);
    if (body.cid === undefined) body.cid = CALL.cid;
    try {
      await fetch(cfg.supabaseUrl + '/realtime/v1/api/broadcast', {
        method:'POST',
        headers:{ 'Content-Type':'application/json', apikey:cfg.anonKey, Authorization:'Bearer ' + cfg.anonKey },
        body: JSON.stringify({ messages: [{ topic: topic, event: 'signal', payload: body }] })
      });
    } catch (e) {}
  }

  function callStatus(txt){
    if (!CALL.ui) return;
    const s = CALL.ui.querySelector('.call-status');
    if (s) s.textContent = txt;
  }

  function openCallWin(title, kind, withVideo){
    const el = mk('section', 'win call-win ' + (withVideo ? 'call-video' : 'call-audio'));
    el.innerHTML = `
      <header class="titlebar" data-drag="1">
        <span class="tb-left"><span class="logo-badge">T</span><span class="tb-title">${esc(title)}</span></span>
        <span class="tb-btns"><button class="tb-x" data-call-x="1" title="${esc(ct('إغلاق'))}">✕</button></span>
      </header>
      <div class="call-stage">
        <video class="call-remote" autoplay playsinline></video>
        <video class="call-local" autoplay playsinline muted></video>
        <div class="call-face"></div>
        <div class="call-status"></div>
      </div>
      <div class="call-foot">
        <button type="button" class="btn call-mute">${esc(ct('كتم الصوت'))}</button>
        <button type="button" class="btn call-cam"${withVideo ? '' : ' hidden'}>${esc(ct('الكاميرا'))}</button>
        <button type="button" class="btn primary call-end">${esc(ct('اقفل'))}</button>
      </div>`;
    el.style.zIndex = '99999';
    el.style.width = '360px';
    el.style.left = Math.max(8, Math.round((window.innerWidth - 360) / 2)) + 'px';
    el.style.top = '90px';
    $('#imLayer').appendChild(el);

    const remote = el.querySelector('.call-remote');
    const local = el.querySelector('.call-local');
    el.querySelector('[data-call-x]').addEventListener('click', () => endCall(true));

    const muteBtn = el.querySelector('.call-mute');
    muteBtn.addEventListener('click', () => {
      if (!CALL.stream) return;
      const tr = CALL.stream.getAudioTracks()[0];
      if (!tr) return;
      tr.enabled = !tr.enabled;
      muteBtn.textContent = tr.enabled ? ct('كتم الصوت') : ct('شغّل الصوت');
      muteBtn.classList.toggle('on', !tr.enabled);
    });
    const camBtn = el.querySelector('.call-cam');
    camBtn.addEventListener('click', () => {
      if (!CALL.stream) return;
      const tr = CALL.stream.getVideoTracks()[0];
      if (!tr) { toast(ct('المكالمة دي صوت بس')); return; }
      tr.enabled = !tr.enabled;
      camBtn.textContent = tr.enabled ? ct('الكاميرا') : ct('شغّل الكاميرا');
      camBtn.classList.toggle('on', !tr.enabled);
      local.classList.toggle('off', !tr.enabled);
    });
    el.querySelector('.call-end').addEventListener('click', () => endCall(true));

    el.setLocal = s => { try { local.srcObject = s; } catch (e) {} };
    el.setRemote = s => {
      try { remote.srcObject = s; } catch (e) {}
      remote.play && remote.play().catch(() => {});
    };
    return el;
  }

  function callFace(url){
    if (!CALL.ui) return;
    const f = CALL.ui.querySelector('.call-face');
    if (f && url) { f.style.backgroundImage = 'url("' + url + '")'; }
  }

  function callArmTimeout(){
    if (CALL.ring) clearTimeout(CALL.ring);
    CALL.ring = setTimeout(() => {
      if (CALL.state !== 'active') {
        callFailed(ct('الشبكة منعت المكالمة تعدي — الاتصال المباشر بينك وبينه مقفول. جرّب شبكة تانية، أو استنى لما نضيف سيرفر وسيط.'));
      }
    }, 22000);
  }

  function callFailed(msg){
    const was = CALL.state;
    endCall(false);
    if (msg) {
      toast(msg);
      dialog({ title: ct('المكالمة'), html: '<p class="dlg-p">' + esc(msg) + '</p>', buttons: [{ label: ct('تمام') }] });
    }
    return was;
  }

  function endCall(notify){
    const peer = CALL.peer, cid = CALL.cid;
    if (CALL.ring) { clearTimeout(CALL.ring); CALL.ring = null; }
    if (CALL.resend) { clearInterval(CALL.resend); CALL.resend = null; }
    if (CALL.pc) {
      try {
        CALL.pc.ontrack = null; CALL.pc.onicecandidate = null; CALL.pc.onconnectionstatechange = null;
        CALL.pc.close();
      } catch (e) {}
      CALL.pc = null;
    }
    if (CALL.stream) { CALL.stream.getTracks().forEach(tr => { try { tr.stop(); } catch (e) {} }); CALL.stream = null; }
    if (CALL.ui) { CALL.ui.remove(); CALL.ui = null; }
    CALL.state = 'idle'; CALL.peer = null; CALL.cid = null; CALL.offer = null;
    if (notify && peer && cid) rtSignal(peer, { kind:'bye', cid: cid });
  }

  function onConnState(pc){
    const st = pc.connectionState || pc.iceConnectionState;
    if (st === 'connected' || st === 'completed') {
      if (CALL.ring) { clearTimeout(CALL.ring); CALL.ring = null; }
      if (CALL.resend) { clearInterval(CALL.resend); CALL.resend = null; }
      CALL.state = 'active';
      callStatus(ct('متصل — المكالمة شغالة'));
    } else if (st === 'failed') {
      callFailed(ct('الشبكة منعت المكالمة تعدي — الاتصال المباشر بينك وبينه مقفول. جرّب شبكة تانية، أو استنى لما نضيف سيرفر وسيط.'));
    } else if (st === 'disconnected') {
      callStatus(ct('الخط واقع… بحاول أرجع'));
      callArmTimeout();
    } else if (st === 'closed') {
      if (CALL.state !== 'idle') callFailed(ct('المكالمة اتقفلت'));
    }
  }

  async function getCallMedia(kind){
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast(ct('المتصفح ده مش بيدعم المكالمات'));
      return null;
    }
    const want = kind === 'video' ? { audio:true, video:{ width:{ ideal:640 }, height:{ ideal:480 } } } : { audio:true, video:false };
    try { return await navigator.mediaDevices.getUserMedia(want); }
    catch (e) {
      const n = e && e.name;
      if (n === 'NotAllowedError' || n === 'SecurityError') toast(ct('محتاج إذن المايك والكاميرا من المتصفح عشان المكالمة تشتغل'));
      else if (n === 'NotFoundError' || n === 'OverconstrainedError') toast(ct('مفيش مايك أو كاميرا متوصلة'));
      else toast(ct('مش عارف أفتح المايك'));
      return null;
    }
  }

  function callTitle(peer, kind){ return (peer.display || '') + ' — ' + (kind === 'video' ? ct('مكالمة فيديو') : ct('مكالمة صوت')); }

  async function startCall(peerId, kind){
    if (CALL.state !== 'idle') { toast(ct('فيه مكالمة شغالة بالفعل')); return; }
    const peer = S.byId[peerId];
    if (!peer) { toast(ct('الحساب ده مش موجود')); return; }
    if (!window.RTCPeerConnection) { toast(ct('المتصفح ده مش بيدعم المكالمات')); return; }

    const stream = await getCallMedia(kind);
    if (!stream) return;

    CALL.state = 'calling'; CALL.peer = peerId; CALL.kind = kind;
    CALL.cid = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    CALL.stream = stream;

    const ui = openCallWin(callTitle(peer, kind), kind, kind === 'video');
    CALL.ui = ui;
    ui.setLocal(stream);
    callStatus(ct('بندق عليه…'));
    if (peer.avatar) fetchMedia(peer.avatar).then(u => { if (u) callFace(u); });

    const pc = new RTCPeerConnection(iceConfig());
    CALL.pc = pc;
    stream.getTracks().forEach(tr => pc.addTrack(tr, stream));
    pc.onicecandidate = ev => { if (ev.candidate) rtSignal(peerId, { kind:'ice', c: (ev.candidate.toJSON ? ev.candidate.toJSON() : ev.candidate) }); };
    pc.ontrack = ev => { ui.setRemote(ev.streams[0] || new MediaStream([ev.track])); };
    pc.onconnectionstatechange = () => onConnState(pc);

    try {
      const off = await pc.createOffer();
      await pc.setLocalDescription(off);
      CALL.offer = { kind:'offer', media:kind, sdp:pc.localDescription.sdp, type:pc.localDescription.type };
      await rtSignal(peerId, CALL.offer);
    } catch (e) {
      callFailed(ct('مش عارف أبدأ المكالمة'));
      return;
    }
    /* لو الرسالة ضاعت في السكة، بنعيد النداء كل ٤ ثواني لحد ما يرد */
    CALL.resend = setInterval(() => {
      if (CALL.state === 'calling' && CALL.offer && CALL.peer) rtSignal(CALL.peer, CALL.offer);
    }, 4000);
    callArmTimeout();
  }

  function incomingCall(pl){
    const who = S.byId[pl.from];
    const name = (who && who.display) || pl.name || ct('حد');
    CALL.state = 'incoming'; CALL.peer = pl.from; CALL.kind = pl.media === 'video' ? 'video' : 'audio';
    CALL.cid = pl.cid; CALL.offer = { kind:'offer', media:pl.media, sdp:pl.sdp, type:pl.type };
    const d = dialog({
      title: ct('مكالمة جاية'),
      html: '<p class="dlg-p"><b>' + esc(name) + '</b> ' + esc(pl.media === 'video' ? ct('بيتصل بيك بمكالمة فيديو') : ct('بيتصل بيك بمكالمة صوت')) + '</p>',
      buttons: [
        { label: ct('قبول'), primary: true, onClick: () => { acceptCall(); } },
        { label: ct('رفض'), onClick: () => { declineCall(); } }
      ],
      onOpen: (el, close) => { el._callClose = close; CALL.ui = el; }
    });
    CALL.ui = d.el;
    if (who && who.avatar) fetchMedia(who.avatar).then(u => { if (u) { const f = d.el.querySelector('.dlg-body'); if (f) f.style.backgroundImage = 'url("' + u + '")'; } });
    /* لو محدش رد في ٣٠ ثانية، المكالمة تسقط لوحدها */
    CALL.ring = setTimeout(() => { if (CALL.state === 'incoming') { declineCall(); toast(ct('المكالمة سقطت — محدش رد')); } }, 30000);
  }

  function declineCall(){
    if (CALL.state !== 'incoming') return;
    const peer = CALL.peer, cid = CALL.cid;
    if (CALL.ring) { clearTimeout(CALL.ring); CALL.ring = null; }
    if (CALL.ui) { CALL.ui.remove(); CALL.ui = null; }
    CALL.state = 'idle'; CALL.peer = null; CALL.cid = null; CALL.offer = null;
    rtSignal(peer, { kind:'decline', cid: cid });
  }

  async function acceptCall(){
    if (CALL.state !== 'incoming' || !CALL.offer) return;
    const peerId = CALL.peer, cid = CALL.cid, offer = CALL.offer, kind = CALL.kind;
    if (CALL.ring) { clearTimeout(CALL.ring); CALL.ring = null; }
    if (CALL.ui) { CALL.ui.remove(); CALL.ui = null; }

    const stream = await getCallMedia(kind);
    if (!stream) { rtSignal(peerId, { kind:'decline', cid: cid }); CALL.state = 'idle'; CALL.peer = null; CALL.cid = null; return; }
    CALL.stream = stream;
    const peer = S.byId[peerId] || { display: '' };
    const ui = openCallWin(callTitle(peer, kind), kind, kind === 'video');
    CALL.ui = ui;
    ui.setLocal(stream);
    callStatus(ct('بنجهز الخط…'));
    if (peer.avatar) fetchMedia(peer.avatar).then(u => { if (u) callFace(u); });

    const pc = new RTCPeerConnection(iceConfig());
    CALL.pc = pc;
    stream.getTracks().forEach(tr => pc.addTrack(tr, stream));
    pc.onicecandidate = ev => { if (ev.candidate) rtSignal(peerId, { kind:'ice', cid:cid, c: (ev.candidate.toJSON ? ev.candidate.toJSON() : ev.candidate) }); };
    pc.ontrack = ev => { ui.setRemote(ev.streams[0] || new MediaStream([ev.track])); };
    pc.onconnectionstatechange = () => onConnState(pc);

    try {
      await pc.setRemoteDescription({ type: offer.type || 'offer', sdp: offer.sdp });
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      await rtSignal(peerId, { kind:'answer', cid:cid, sdp:pc.localDescription.sdp, type:pc.localDescription.type });
    } catch (e) {
      callFailed(ct('مش عارف أرد على المكالمة'));
      return;
    }
    callArmTimeout();
  }

  async function onSignal(pl){
    if (!pl || !pl.from || !S.me || pl.from === S.me.id) return;
    if (pl.kind === 'offer') {
      if (CALL.state === 'incoming' && pl.cid === CALL.cid) return;   /* نفس النداء مكرر */
      if (CALL.state !== 'idle') { rtSignal(pl.from, { kind:'busy', cid: pl.cid }); return; }
      incomingCall(pl);
      return;
    }
    if (pl.kind === 'answer') {
      if (CALL.pc && pl.cid === CALL.cid && CALL.state === 'calling') {
        try { await CALL.pc.setRemoteDescription({ type:'answer', sdp: pl.sdp }); } catch (e) {}
      }
      return;
    }
    if (pl.kind === 'ice') {
      if (CALL.pc && pl.cid === CALL.cid && pl.c) { try { await CALL.pc.addIceCandidate(pl.c); } catch (e) {} }
      return;
    }
    if (pl.kind === 'decline') { if (pl.cid === CALL.cid && CALL.state === 'calling') callFailed(ct('مردش على المكالمة')); return; }
    if (pl.kind === 'busy') { if (pl.cid === CALL.cid && CALL.state === 'calling') callFailed(ct('مشغول في مكالمة تانية')); return; }
    if (pl.kind === 'bye') { if (CALL.state !== 'idle') { callFailed(ct('المكالمة اتقفلت')); } return; }
  }

  function dialog(opts){
    const el = mk('section', 'win dlg-win');
    el.innerHTML = `
      <header class="titlebar">
        <span class="tb-left"><span class="logo-badge">T</span><span class="tb-title">${esc(opts.title)}</span></span>
        <span class="tb-btns"><button class="tb-x" data-dlg-close="1" title="إغلاق">✕</button></span>
      </header>
      <div class="dlg-body">${opts.html || ''}</div>
      <div class="dlg-foot"></div>`;
    const foot = el.querySelector('.dlg-foot');
    function close(){ el.remove(); }
    (opts.buttons || [{label:'إغلاق'}]).forEach(b => {
      const btn = mk('button', 'btn' + (b.primary ? ' primary' : ''), esc(b.label));
      btn.addEventListener('click', async () => {
        if (b.onClick) { const r = await b.onClick(el); if (r === false) return; }
        close();
      });
      foot.appendChild(btn);
    });
    el.querySelector('[data-dlg-close]').addEventListener('click', close);
    el.style.zIndex = 9000;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    $('#imLayer').appendChild(el);
    try { el.setAttribute('tabindex', '-1'); el.focus(); } catch (e) {}
    el.style.left = Math.max(8, Math.round((window.innerWidth - 380) / 2) - 20) + 'px';
    el.style.top  = Math.max(8, 70 + ($('#imLayer').querySelectorAll('.dlg-win').length - 1) * 16) + 'px';
    if (opts.onOpen) opts.onOpen(el, close);
    return { el, close };
  }

  function updateReqBadge(){
    const btn = $('#reqBtn'); if (!btn) return;
    let b = btn.querySelector('.req-badge');
    const n = (S.requests || []).length;
    if (!n) { if (b) b.remove(); return; }
    if (!b) { b = mk('span', 'req-badge'); btn.appendChild(b); }
    b.textContent = n;
  }

  const REQ_ERR = {
    no_user:'مفيش حساب بالاسم ده',
    self:'ده اسمك انت',
    already:'انتوا أصحاب بالفعل',
    pending:'الطلب مبعوت قبل كده ومستني موافقته',
    they_asked:'هو بعتلك طلب — افتح «طلبات الصداقة» ووافق عليه'
  };

  const A = {
    refresh(){ poll(); },
    view(){ showOff = !showOff; localStorage.setItem(SHOW_OFF_KEY, showOff ? 'on' : 'off');
      renderContacts();
      toast(showOff ? 'بيظهر كل الأصحاب دلوقتي' : 'الأوفلاين مستخبي'); },
    sound(){ setSound(!soundOn); toast(soundOn ? 'الصوت شغال' : 'الصوت اتقفل'); },
    signout(){ doLogout(false); },

    messages(){
      const open = Array.from(S.wins.keys());
      if (open.length) { focusWin(S.wins.get(open[open.length - 1])); return; }
      if (!S.contacts.length) { toast('مفيش أصحاب عندك لسه — اضغط «إضافة»'); return; }
      dialog({
        title:'الرسائل', html:'<p class="dlg-p">اختار مين تحادثه:</p>',
        onOpen(el, close){
          const box = mk('div', 'dlg-list');
          S.contacts.forEach(c => {
            const b = mk('button', 'dlg-item', (FACE[c.status] || FACE.offline) + '<span>' + esc(c.display) + '</span>');
            b.addEventListener('click', () => { close(); openWin(c.id); });
            box.appendChild(b);
          });
          el.querySelector('.dlg-body').appendChild(box);
        },
        buttons:[{label:'إغلاق'}]
      });
    },

    add(){
      const link = location.origin + location.pathname + '?invite=' + ((S.me && S.me.username) || '');
      dialog({
        title:'إضافة صاحب',
        html:'<p class="dlg-p">اكتب اسم المستخدم بتاع صاحبك (زي ahmed):</p><input type="text" id="addUser" placeholder="username" spellcheck="false">' +
             '<hr class="dlg-sep">' +
             '<p class="dlg-p"><b>لينك الدعوة بتاعك:</b></p>' +
             '<div class="inv-row"><input type="text" id="inviteLink" readonly value="' + esc(link) + '"><button type="button" class="btn" id="copyInvite">انسخ</button></div>' +
             '<p class="dlg-p dlg-dim">أي حد يدخل من اللينك ده ويعمل حساب، بيبعتلك طلب صداقة لوحده.</p>' +
             '<p class="dlg-p"><b>اللي دخلوا من لينكك:</b></p>' +
             '<div id="inviteWho" class="dlg-dim">بيتحمّل…</div>',
        buttons:[{label:'إغلاق'}, {label:'ابعت الطلب', primary:true, onClick: async (el) => {
          const v = el.querySelector('#addUser').value.trim().toLowerCase();
          if (!v) { toast('اكتب اسم المستخدم'); return false; }
          try {
            const r = await rpc('tg_friend_request', { p_token:S.token, p_username:v });
            if (r && r.error) { toast(REQ_ERR[r.error] || 'مش عارف أبعت الطلب'); return false; }
            const toName = (r && r.to) ? (typeof r.to === 'string' ? r.to : (r.to.display || v)) : v;
            toast('الطلب اتبعت لـ ' + toName + ' — مستني موافقته');
            poll();
          } catch (e) { toast('مشكلة في الاتصال'); return false; }
        }}],
        onOpen(el){
          const i = el.querySelector('#addUser'); if (i) i.focus();
          const cp = el.querySelector('#copyInvite');
          if (cp) cp.addEventListener('click', async () => {
            const box = el.querySelector('#inviteLink');
            try { await navigator.clipboard.writeText(box.value); }
            catch (e) { box.select(); document.execCommand('copy'); }
            cp.textContent = 'اتنسخ';
            setTimeout(() => { cp.textContent = 'انسخ'; }, 1500);
          });
          const who = el.querySelector('#inviteWho');
          rpc('tg_invites', { p_token:S.token }).then(r => {
            if (!who) return;
            const list = (r && r.invited) || [];
            if (!list.length) { who.textContent = 'مفيش حد دخل من لينكك لسه'; return; }
            who.innerHTML = '';
            list.forEach(u => {
              const row = mk('div', 'inv-item');
              row.innerHTML = '<b>' + esc(u.display) + '</b> <small>@' + esc(u.username) + '</small> ' +
                '<span class="inv-tag">' + (u.friend ? 'صاحب بالفعل' : (u.pending ? 'طلب صداقة مبعوت' : 'لسه مش صاحب')) + '</span>';
              who.appendChild(row);
            });
          }).catch(() => { if (who) who.textContent = 'مش عارف أجيب القايمة'; });
        }
      });
    },

    requests(){
      const list = S.requests || [];
      dialog({
        title:'طلبات الصداقة',
        html: list.length ? '<p class="dlg-p">الناس اللي عايزة تضيفك:</p>' : '<p class="dlg-p">مفيش طلبات جديدة.</p>',
        onOpen(el){
          const box = mk('div', 'dlg-list');
          list.forEach(rq => {
            const row = mk('div', 'dlg-row');
            row.innerHTML = '<span class="nm">' + esc(rq.display) + ' <small>@' + esc(rq.username) + '</small></span>';
            const ok = mk('button', 'btn primary', 'موافقة');
            const no = mk('button', 'btn', 'رفض');
            ok.addEventListener('click', async () => {
              const r = await rpc('tg_friend_accept', { p_token:S.token, p_from:rq.id });
              if (r && r.error) { toast('الموافقة مش تمت'); poll(); return; }
              row.remove(); toast('بقيتوا أصحاب');
              if (!box.children.length) { el.querySelector('.dlg-body').innerHTML = '<p class="dlg-p">مفيش طلبات جديدة.</p>'; }
              poll();
            });
            no.addEventListener('click', async () => {
              const rd = await rpc('tg_friend_decline', { p_token:S.token, p_from:rq.id });
              if (rd && rd.error) { toast('الرفض مش تم'); poll(); return; }
              row.remove(); toast('الطلب اترفض');
              if (!box.children.length) { el.querySelector('.dlg-body').innerHTML = '<p class="dlg-p">مفيش طلبات جديدة.</p>'; }
              poll();
            });
            row.appendChild(ok); row.appendChild(no);
            box.appendChild(row);
          });
          el.querySelector('.dlg-body').appendChild(box);
        },
        buttons:[{label:'إغلاق'}]
      });
    },

    edit(){
      dialog({
        title:'تعديل بياناتي',
        html:'<label for="edName">الاسم اللي يظهر لأصحابك:</label><input type="text" id="edName" maxlength="24" value="' + esc(S.me ? S.me.display : '') + '">' +
             '<label for="edMsg">حالة مكتوبة (اختياري):</label><input type="text" id="edMsg" maxlength="80" value="' + esc(S.statusMsg || '') + '">',
        buttons:[{label:'إلغاء'}, {label:'حفظ', primary:true, onClick: async (el) => {
          const name = el.querySelector('#edName').value.trim();
          const msg = el.querySelector('#edMsg').value.trim();
          if (!name) { toast('اكتب الاسم'); return false; }
          try {
            const r = await rpc('tg_set_profile', { p_token:S.token, p_display:name, p_status_msg:msg });
            if (!r || r.error) { toast('مش عارف أحفظ'); return false; }
            S.me.display = r.user.display; S.statusMsg = r.status_msg || '';
            $('#meName').textContent = S.me.display;
            saveSession();
            toast('اتحفظ'); poll();
          } catch (e) { toast('مشكلة في الاتصال'); return false; }
        }}]
      });
    },

    mydetails(){
      rpc('tg_profile', { p_token:S.token }).then(r => {
        if (!r || r.error) { toast('مش عارف أجيب البيانات'); return; }
        const since = r.created_at ? new Date(r.created_at).toLocaleDateString('ar-EG') : '—';
        dialog({
          title:'بياناتي',
          html:'<div class="dlg-prof">' + FACE.online +
            '<div><div class="pname">' + esc(r.user.display) + '</div>' +
            '<div class="puser">@' + esc(r.user.username) + '</div>' +
            '<div class="pmsg">' + (r.status_msg ? esc(r.status_msg) : 'من غير حالة مكتوبة') + '</div></div></div>' +
            '<table class="dlg-tbl">' +
            '<tr><td>الحالة</td><td>' + (STATUS[r.user.status] || '') + '</td></tr>' +
            '<tr><td>أصحاب</td><td>' + r.friends + '</td></tr>' +
            '<tr><td>طلبات جاية</td><td>' + r.pending_in + '</td></tr>' +
            '<tr><td>طلبات مبعوتة</td><td>' + r.pending_out + '</td></tr>' +
            '<tr><td>على البرنامج من</td><td>' + since + '</td></tr>' +
            '</table>',
          buttons:[{label:'إغلاق'}, {label:'تعديل', primary:true, onClick:()=>{ setTimeout(A.edit, 10); }}]
        });
      });
    },

    settings(){
      const cur = window.TG ? TG.lang() : 'ar';
      dialog({
        title:'إعدادات',
        html:'<p class="dlg-p">اللغة / Language:</p>' +
             '<select id="setLang" class="status-sel" style="height:22px">' +
             '<option value="ar"' + (cur === 'ar' ? ' selected' : '') + '>العربية</option>' +
             '<option value="en"' + (cur === 'en' ? ' selected' : '') + '>English (U.S.)</option>' +
             '</select>' +
             '<p class="dlg-p" style="margin-top:12px">الجلسات:</p>' +
             '<button class="dlg-item" id="setOutAll">تسجيل الخروج من كل الأجهزة</button>' +
             '<p class="dlg-p" style="color:#555;margin-top:4px">لو حسابك مفتوح على جهاز تاني، ده بيقفل الجلسات كلها. هتحتاج تكتب كلمة السر تاني هنا كمان.</p>',
        buttons:[{label:'إغلاق'}],
        onOpen(el){
          const sel = el.querySelector('#setLang');
          if (sel) sel.addEventListener('change', () => { if (window.TG) TG.setLang(sel.value); });
          const b = el.querySelector('#setOutAll');
          if (b) b.addEventListener('click', async () => {
            if (b.dataset.armed !== '1') {
              b.dataset.armed = '1';
              b.textContent = 'متأكد؟ اضغط تاني';
              setTimeout(() => { if (b.isConnected && b.dataset.armed === '1') { b.dataset.armed = ''; b.textContent = 'تسجيل الخروج من كل الأجهزة'; } }, 6000);
              return;
            }
            b.disabled = true;
            b.textContent = 'بيتم...';
            try {
              const r = await rpc('tg_logout_all', { p_token:S.token });
              if (!r || r.error) { toast('مش عارف أقفل الجلسات — جرّب تاني'); b.disabled = false; b.dataset.armed = ''; b.textContent = 'تسجيل الخروج من كل الأجهزة'; return; }
              toast('اتقفلت كل الجلسات — ادخل تاني بكلمة السر');
              setTimeout(() => doLogout(true), 700);
            } catch (e) { toast('مشكلة في الاتصال'); b.disabled = false; b.dataset.armed = ''; b.textContent = 'تسجيل الخروج من كل الأجهزة'; }
          });
        }
      });
    },

    help(){
      dialog({
        title:'مساعدة',
        html:'<div class="dlg-help">' +
          '<p><b>الدخول:</b> باسم المستخدم وكلمة السر. لو جديد اعمل «حساب جديد».</p>' +
          '<p><b>الأصحاب:</b> اضغط «إضافة» واكتب اسم المستخدم — الطلب بيوصله وهو يوافق، وبعدها بيظهر في قايمتك.</p>' +
          '<p><b>الشات:</b> دوس على اسم أي صاحب. Enter بيبعت، وShift+Enter بينزل سطر.</p>' +
          '<p><b>Buzz:</b> زرار في نافذة الشات — بيهزّ نافذة صاحبك.</p>' +
          '<p><b>الحالة:</b> متاح / مشغول / بعيد / مخفي من صف «الحالة» تحت.</p>' +
          '<p><b>رسايل وانت أوفلاين:</b> بتوصل أول ما تفتح البرنامج.</p>' +
          '</div>',
        buttons:[{label:'تمام'}]
      });
    },

    about(){
      dialog({
        title:'عن البرنامج',
        html:'<div class="dlg-about"><div class="big">TorGo Messenger</div>' +
          '<div>نسخة 1.2</div><p>شات ويب بشكل الماسنجر القديم: قايمة أصحاب بحالات، نوافذ محادثة، Buzz، وأصوات. ' +
          'بيفتح من أي جهاز من المتصفح، والبيانات على قاعدة بيانات.</p>' +
          '<p class="small">الأيقونات والوجوه والأصوات كلها من صنعنا.</p></div>',
        buttons:[{label:'إغلاق'}]
      });
    },

    friends(){
      const open = Array.from(S.wins.values());
      if (window.innerWidth <= 760 && open.length) { const w = open[open.length - 1]; w.el.remove(); S.wins.delete(w.peer); renderContacts(); }
      const bl = $('#buddyList'); if (bl) bl.scrollTop = 0;
      toast('قايمة الأصحاب: ' + S.contacts.length + ' صاحب');
    },

    status(){
      dialog({
        title:'حالتي',
        html:'<p class="dlg-p">اختار حالتك:</p><div class="dlg-list" id="stList"></div>',
        onOpen(el, close){
          const box = el.querySelector('#stList');
          ['online','busy','away','invisible'].forEach(st => {
            const b = mk('button', 'dlg-item' + (($('#statusSel').value === st) ? ' on' : ''), (FACE[st] || FACE.online) + '<span>' + STATUS[st] + '</span>');
            b.addEventListener('click', async () => {
              $('#statusSel').value = st;
              $('#meDot').className = 'dot ' + dotCls(st);
              try {
                const rs = await rpc('tg_set_status', { p_token:S.token, p_status:st });
                if (rs && rs.error) { toast('الحالة مش اتغيرت'); poll(); return; }
                toast('حالتك بقت ' + STATUS[st]); poll();
              } catch (e) { toast('مش عارف أغير الحالة'); }
              close();
            });
            box.appendChild(b);
          });
        },
        buttons:[{label:'إغلاق'}]
      });
    }
  };

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    e.preventDefault();
    const fn = A[el.dataset.action];
    if (fn) fn();
  });

  /* ---------------- boot ---------------- */
  (function boot(){
    /* مش بنسمح إن حد يحطّنا جوه فريم ويخدع المستخدم */
    try {
      if (window.top !== window.self) { window.top.location.replace(window.self.location.href); return; }
    } catch (e) { document.documentElement.innerHTML = ''; return; }

    const saved = readSession();
    if (saved && saved.token) {
      try {
        const s = saved;
        if (s && s.token && s.user) {
          S.token = s.token; S.me = s.user;
          $('#loginWin').classList.add('hidden');
          $('#buddyWin').classList.remove('hidden');
          $('#meName').textContent = S.me.display;
          const av2 = $('#meAvatar'); if (av2) av2.textContent = (S.me.display || '?').trim().charAt(0);
          $('#statusSel').value = S.me.status || 'online';
          $('#meDot').className = 'dot ' + dotCls(S.me.status || 'online');
          S.lastId = Number(localStorage.getItem(cursorKey()) || 0);
          S.quiet = S.lastId === 0;
          renderSoundBtn();
    poll(); startPolling();
          return;
        }
      } catch (e) { dropSession(); }
    }
    showLogin();
    const bar = document.querySelector('#loginWin .titlebar');
    if (bar) makeDraggable($('#loginWin'), bar);
  })();
})();
