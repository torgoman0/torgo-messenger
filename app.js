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
  online:'<svg class="face" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="fy" cx=".35" cy=".3" r=".85"><stop offset="0" stop-color="#FFF08A"/><stop offset=".6" stop-color="#FFCC00"/><stop offset="1" stop-color="#E0A400"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#fy)" stroke="#8A6D00"/><circle cx="5.6" cy="6.5" r="1.1" fill="#2B2B2B"/><circle cx="10.4" cy="6.5" r="1.1" fill="#2B2B2B"/><path d="M4.9 9.6c1.5 2 4.7 2 6.2 0" stroke="#2B2B2B" stroke-width="1.3" fill="none" stroke-linecap="round"/></svg>',
  busy:'<svg class="face" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="fr" cx=".35" cy=".3" r=".85"><stop offset="0" stop-color="#FF9C8A"/><stop offset=".6" stop-color="#E0453A"/><stop offset="1" stop-color="#A82A20"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#fr)" stroke="#7A1A12"/><circle cx="5.6" cy="6.4" r="1.1" fill="#2B2B2B"/><circle cx="10.4" cy="6.4" r="1.1" fill="#2B2B2B"/><path d="M5 10.6h6" stroke="#2B2B2B" stroke-width="1.3" stroke-linecap="round"/></svg>',
  away:'<svg class="face" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="fy" cx=".35" cy=".3" r=".85"><stop offset="0" stop-color="#FFF08A"/><stop offset=".6" stop-color="#FFCC00"/><stop offset="1" stop-color="#E0A400"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#fy)" stroke="#8A6D00"/><circle cx="8" cy="8" r="4.6" fill="#fff" stroke="#2B2B2B" stroke-width=".9"/><path d="M8 5.4V8l2.2 1.5" stroke="#2B2B2B" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg>',
  brb:'<svg class="face" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="fo" cx=".35" cy=".3" r=".85"><stop offset="0" stop-color="#FFE0A0"/><stop offset=".6" stop-color="#E8A600"/><stop offset="1" stop-color="#B87C00"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#fo)" stroke="#8A6200"/><circle cx="8" cy="8" r="4.6" fill="#fff" stroke="#2B2B2B" stroke-width=".9"/><path d="M8 5.4V8l2.2 1.5" stroke="#2B2B2B" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg>',
  invisible:'<svg class="face" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="fg" cx=".35" cy=".3" r=".85"><stop offset="0" stop-color="#E6E3D8"/><stop offset="1" stop-color="#B4B0A4"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#fg)" stroke="#6B6B6B"/><path d="M4.4 6.2h2.6M9 6.2h2.6" stroke="#4A4A4A" stroke-width="1.2" stroke-linecap="round"/><path d="M4.9 10c1.5 1.4 4.7 1.4 6.2 0" stroke="#4A4A4A" stroke-width="1.3" fill="none" stroke-linecap="round"/></svg>',
  offline:'<svg class="face" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#DEDBD1" stroke="#8A8A8A"/><circle cx="5.6" cy="6.5" r="1.1" fill="#8A8A8A"/><circle cx="10.4" cy="6.5" r="1.1" fill="#8A8A8A"/><path d="M5.4 10.4h5.2" stroke="#8A8A8A" stroke-width="1.3" stroke-linecap="round"/></svg>'
};

const EMO = {
  ':)':'<svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="ey" cx=".35" cy=".28" r=".9"><stop offset="0" stop-color="#FFF3A0"/><stop offset=".55" stop-color="#FFCC00"/><stop offset="1" stop-color="#DDA200"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ey)" stroke="#8A6D00"/><circle cx="5.7" cy="6.4" r="1.05" fill="#2B2B2B"/><circle cx="10.3" cy="6.4" r="1.05" fill="#2B2B2B"/><path d="M4.9 9.4c1.6 2.2 4.6 2.2 6.2 0" stroke="#2B2B2B" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg>',
  ':D':'<svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="ey" cx=".35" cy=".28" r=".9"><stop offset="0" stop-color="#FFF3A0"/><stop offset=".55" stop-color="#FFCC00"/><stop offset="1" stop-color="#DDA200"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ey)" stroke="#8A6D00"/><circle cx="5.7" cy="6.1" r="1.05" fill="#2B2B2B"/><circle cx="10.3" cy="6.1" r="1.05" fill="#2B2B2B"/><path d="M4.4 8.6c1.4 3.4 5.8 3.4 7.2 0z" fill="#7A2B00"/></svg>',
  ';)':'<svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="ey" cx=".35" cy=".28" r=".9"><stop offset="0" stop-color="#FFF3A0"/><stop offset=".55" stop-color="#FFCC00"/><stop offset="1" stop-color="#DDA200"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ey)" stroke="#8A6D00"/><path d="M4.5 6.6c.6-.9 1.8-.9 2.4 0" stroke="#2B2B2B" stroke-width="1.1" fill="none" stroke-linecap="round"/><circle cx="10.4" cy="6.4" r="1.05" fill="#2B2B2B"/><path d="M4.9 9.4c1.6 2.2 4.6 2.2 6.2 0" stroke="#2B2B2B" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg>',
  ':(':'<svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="ey" cx=".35" cy=".28" r=".9"><stop offset="0" stop-color="#FFF3A0"/><stop offset=".55" stop-color="#FFCC00"/><stop offset="1" stop-color="#DDA200"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ey)" stroke="#8A6D00"/><circle cx="5.7" cy="6.4" r="1.05" fill="#2B2B2B"/><circle cx="10.3" cy="6.4" r="1.05" fill="#2B2B2B"/><path d="M4.9 11c1.6-2.2 4.6-2.2 6.2 0" stroke="#2B2B2B" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg>',
  ":'(":'<svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="ey" cx=".35" cy=".28" r=".9"><stop offset="0" stop-color="#FFF3A0"/><stop offset=".55" stop-color="#FFCC00"/><stop offset="1" stop-color="#DDA200"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ey)" stroke="#8A6D00"/><circle cx="5.7" cy="6.4" r="1.05" fill="#2B2B2B"/><circle cx="10.3" cy="6.4" r="1.05" fill="#2B2B2B"/><path d="M4.9 11c1.6-2.2 4.6-2.2 6.2 0" stroke="#2B2B2B" stroke-width="1.2" fill="none" stroke-linecap="round"/><path d="M4.3 7.4c0 1.8-.7 3-1.3 3s-1.3-1.2-1.3-3z" fill="#4FA8E0"/><path d="M11.7 7.4c0 1.8-.7 3-1.3 3s-1.3-1.2-1.3-3z" fill="#4FA8E0"/></svg>',
  ':P':'<svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="ey" cx=".35" cy=".28" r=".9"><stop offset="0" stop-color="#FFF3A0"/><stop offset=".55" stop-color="#FFCC00"/><stop offset="1" stop-color="#DDA200"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ey)" stroke="#8A6D00"/><circle cx="5.7" cy="6.1" r="1.05" fill="#2B2B2B"/><path d="M10.3 5.4v2" stroke="#2B2B2B" stroke-width="1.3" stroke-linecap="round"/><path d="M4.8 9.2h6.4" stroke="#2B2B2B" stroke-width="1.2" stroke-linecap="round"/><path d="M6.6 9.8h3v3.4a1.5 1.5 0 0 1-3 0z" fill="#E8768A" stroke="#B4485C" stroke-width=".5"/></svg>',
  '8)':'<svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="ey" cx=".35" cy=".28" r=".9"><stop offset="0" stop-color="#FFF3A0"/><stop offset=".55" stop-color="#FFCC00"/><stop offset="1" stop-color="#DDA200"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ey)" stroke="#8A6D00"/><path d="M1.6 5.6h12.8v2.6a2 2 0 0 1-2 2H3.6a2 2 0 0 1-2-2z" fill="#2B2B2B"/><path d="M2.2 6.2h3.6v1.2H2.2z" fill="#fff" opacity=".55"/><path d="M4.9 11.4c1.6 1.6 4.6 1.6 6.2 0" stroke="#2B2B2B" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg>',
  '<3':'<svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M8 13.6S2.1 9.9 2.1 6.1A3.1 3.1 0 0 1 8 4.7a3.1 3.1 0 0 1 5.9 1.4c0 3.8-5.9 7.5-5.9 7.5z" fill="#E23B2E" stroke="#8A1A12" stroke-width=".8"/><ellipse cx="5.4" cy="5.8" rx="1.5" ry="1" fill="#fff" opacity=".5" transform="rotate(-25 5.4 5.8)"/></svg>',
  ':|':'<svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="ey" cx=".35" cy=".28" r=".9"><stop offset="0" stop-color="#FFF3A0"/><stop offset=".55" stop-color="#FFCC00"/><stop offset="1" stop-color="#DDA200"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ey)" stroke="#8A6D00"/><circle cx="5.7" cy="6.4" r="1.05" fill="#2B2B2B"/><circle cx="10.3" cy="6.4" r="1.05" fill="#2B2B2B"/><path d="M5.2 10.4h5.6" stroke="#2B2B2B" stroke-width="1.2" stroke-linecap="round"/></svg>',
  ':o':'<svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="ey" cx=".35" cy=".28" r=".9"><stop offset="0" stop-color="#FFF3A0"/><stop offset=".55" stop-color="#FFCC00"/><stop offset="1" stop-color="#DDA200"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ey)" stroke="#8A6D00"/><circle cx="5.7" cy="6" r="1.1" fill="#2B2B2B"/><circle cx="10.3" cy="6" r="1.1" fill="#2B2B2B"/><ellipse cx="8" cy="10.8" rx="1.9" ry="2.4" fill="#7A2B00"/></svg>',
  '(y)':'<svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M4.6 7.4h2.2v6.4H4.6z" fill="#FFCC00" stroke="#8A6D00" stroke-width=".7"/><path d="M7.6 13.6V7.8l2.4-4.2c.9.2 1.4.9 1.2 1.9l-.6 2.4h2.9c1 0 1.6.8 1.4 1.8l-1 3.4c-.2.8-.9 1.3-1.7 1.3z" fill="#FFD84A" stroke="#8A6D00" stroke-width=".7"/></svg>',
  ':@':'<svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="ar" cx=".35" cy=".28" r=".9"><stop offset="0" stop-color="#FFC49A"/><stop offset=".55" stop-color="#F06A4A"/><stop offset="1" stop-color="#B93A1E"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ar)" stroke="#8A2A12"/><path d="M4.4 4.6l2.6 1.2M11.6 4.6l-2.6 1.2" stroke="#2B2B2B" stroke-width="1.1" stroke-linecap="round"/><circle cx="5.9" cy="7" r="1" fill="#2B2B2B"/><circle cx="10.1" cy="7" r="1" fill="#2B2B2B"/><path d="M5.2 11.4c1.6-1.6 4-1.6 5.6 0" stroke="#2B2B2B" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg>',
  ':$':'<svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="ey" cx=".35" cy=".28" r=".9"><stop offset="0" stop-color="#FFF3A0"/><stop offset=".55" stop-color="#FFCC00"/><stop offset="1" stop-color="#DDA200"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ey)" stroke="#8A6D00"/><circle cx="5.7" cy="6.6" r="1" fill="#2B2B2B"/><circle cx="10.3" cy="6.6" r="1" fill="#2B2B2B"/><circle cx="3.4" cy="9.4" r="1.5" fill="#F08080" opacity=".75"/><circle cx="12.6" cy="9.4" r="1.5" fill="#F08080" opacity=".75"/><path d="M6.2 10.6c1.1.9 2.5.9 3.6 0" stroke="#2B2B2B" stroke-width="1.1" fill="none" stroke-linecap="round"/></svg>',
  ':*':'<svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="ey" cx=".35" cy=".28" r=".9"><stop offset="0" stop-color="#FFF3A0"/><stop offset=".55" stop-color="#FFCC00"/><stop offset="1" stop-color="#DDA200"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ey)" stroke="#8A6D00"/><circle cx="5.7" cy="6.4" r="1.05" fill="#2B2B2B"/><path d="M9.6 6.2c.9-.5 1.6.1 1.4.9" stroke="#2B2B2B" stroke-width="1.1" fill="none" stroke-linecap="round"/><path d="M6.2 10.6c1.2-1 2.4-1 3.6 0" stroke="#C0392B" stroke-width="1.4" fill="none" stroke-linecap="round"/></svg>'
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
  function audio(){
    if (!AC) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; AC = new C(); }
    if (AC.state === 'suspended') AC.resume();
    return AC;
  }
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
  const playMsg   = () => { tone(1318.5, 0, 0.09, 'sine', 0.13); tone(1760, 0.07, 0.17, 'sine', 0.12); };
  const playLogin = () => { tone(523.3, 0, 0.11); tone(659.3, 0.1, 0.11); tone(784, 0.2, 0.16); };
  function playBuzz(){
    const ac = audio(); if (!ac) return;
    for (let i=0;i<16;i++) tone(92, i*0.042, 0.03, 'square', 0.17);
    for (let i=0;i<8;i++) tone(184, i*0.084, 0.05, 'sawtooth', 0.07);
    if (navigator.vibrate) navigator.vibrate([180,60,180]);
  }

  /* ---------------- ui helpers ---------------- */
  let toastT = null;
  function toast(msg){
    const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), 2600);
  }
  const STATUS = { online:'متاح', busy:'مشغول', away:'بعيد', invisible:'مخفي', offline:'أوفلاين' };
  const dotCls = st => (st === 'offline' ? 'offline' : st);

  /* ---------------- auth screens ---------------- */
  const showLogin = () => {
    $('#loginWin').classList.remove('hidden');
    $('#buddyWin').classList.add('hidden');
    $('#imLayer').innerHTML = '';
    S.wins.clear();
  };

  $('#toRegister').addEventListener('click', e => {
    e.preventDefault();
    $('#loginForm').classList.add('hidden'); $('#regForm').classList.remove('hidden');
    $('#toRegister').classList.add('hidden'); $('#toLogin').classList.remove('hidden');
    $('#regName').focus();
  });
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
      const r = await rpc('tg_login', { p_username:user, p_hash:hash, p_status:$('#loginStatus').value });
      if (!r || r.error) { err.textContent = r && r.error === 'bad_password' ? 'كلمة السر غلط' : 'مش عارف أدخّلك، جرّب تاني'; return; }
      startSession(r);
    } catch (ex) {
      err.textContent = 'مشكلة في الاتصال: ' + ex.message;
    } finally {
      btn.disabled = false; btn.textContent = 'دخول';
    }
  });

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
      const r = await rpc('tg_register', { p_username:user, p_display:name, p_hash:h.hash, p_salt:h.salt, p_iter:h.iter });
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

  /* ---------------- session ---------------- */
  function startSession(r){
    S.token = r.token; S.me = r.user;
    localStorage.setItem(SKEY, JSON.stringify({ token:r.token, user:r.user }));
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
      RT.channel = RT.client.channel('tg:' + S.me.id)
        .on('broadcast', { event: 'ping' }, () => { quickSync(); poll(); })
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
  async function rtPing(peerId){
    const cfg = window.TORGO_CONFIG || {};
    if (!cfg.supabaseUrl || !cfg.anonKey || !peerId) return;
    try {
      await fetch(cfg.supabaseUrl + '/realtime/v1/api/broadcast', {
        method: 'POST',
        headers: { 'Content-Type':'application/json', apikey: cfg.anonKey, Authorization: 'Bearer ' + cfg.anonKey },
        body: JSON.stringify({ messages: [{ topic: 'tg:' + peerId, event: 'ping', payload: { from: S.me ? S.me.id : null } }] })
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
    localStorage.removeItem(SKEY);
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
    const off = S.contacts.filter(c => c.status === 'offline');
    const tri = '<svg class="tri" viewBox="0 0 9 9"><path d="M0 1h9L4.5 7z" fill="#000"/></svg>';
    const rows = [];
    const group = (title, list) => {
      rows.push(`<div class="grp">${tri}<span>${title}</span><span class="cnt">(${list.length})</span></div>`);
      if (!list.length) rows.push('<div class="empty">مفيش حد هنا لسه</div>');
      list.forEach(c => {
        const n = S.unread[c.id] || 0;
        rows.push(`<div class="buddy ${c.status === 'offline' ? 'off' : ''} ${n ? 'unread' : ''}" data-id="${c.id}" title="${esc(c.display)} — ${STATUS[c.status] || ''}">
          ${FACE[c.status] || FACE.offline}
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
    S.wins.forEach(w => { const c = S.byId[w.peer]; if (c) updateWinHeader(w, c); });
  }

  /* ---------------- IM windows ---------------- */
  function openWin(peerId){
    const peer = S.byId[peerId];
    if (!peer) { toast('الحساب ده مش موجود'); return; }
    let w = S.wins.get(peerId);
    if (w) { focusWin(w); return; }
    const el = mk('section', 'win im-win');
    el.innerHTML = `
<section class="win im-win">
  <header class="titlebar" data-drag="1">
    <span class="tb-left"><span class="logo-badge"></span><span class="tb-title">${esc(peer.display)} — محادثة</span><span class="peer-status">${STATUS[peer.status] || ''}</span></span>
    <span class="tb-btns"><button class="tb-btn tb-min" title="تصغير"></button><button class="tb-btn tb-max" title="تكبير"></button><button class="tb-btn tb-x" data-close="1" title="إغلاق"></button></span>
  </header>
  <div class="menubar">
    <span class="mi"><u>م</u>حادثة</span><span class="mi"><u>ت</u>عديل</span><span class="mi">عرض</span><span class="mi">إجراءات</span><span class="mi">مساعدة</span>
    <label class="im-search"><i class="mag"></i><input placeholder="ابحث في الويب"></label>
  </div>
  <div class="im-bigtoolbar">
    <button class="tb-pill"><svg class="ph" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs><radialGradient id="c" cx=".35" cy=".28" r=".85"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".72" stop-color="#F1EFF7"/><stop offset="1" stop-color="#D8D4E4"/></radialGradient>
<linearGradient id="h" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9E8AE8"/><stop offset="1" stop-color="#52339E"/></linearGradient></defs>
<circle cx="16" cy="16" r="14.2" fill="url(#c)" stroke="#B7B2C6"/>
<ellipse cx="13" cy="10" rx="8" ry="5" fill="#fff" opacity=".8"/>
<path d="M10.6 9.2h2.9c.7 0 1.2.5 1.2 1.2v1.9c0 .7-.5 1.2-1.2 1.2h-.8c.5 3.1 3.5 6.1 6.6 6.6v-.8c0-.7.5-1.2 1.2-1.2h1.9c.7 0 1.2.5 1.2 1.2v2.9c0 .7-.5 1.2-1.2 1.2-7.4 0-13.4-6-13.4-13.4 0-.7.5-1.2 1.2-1.2z" fill="url(#h)" stroke="#3F2780" stroke-width=".9"/></svg><span class="lbl">اتصال</span><span class="seg"></span></button>
    <button class="im-bigbtn"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs><linearGradient id="g1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#D7F2AE"/><stop offset="1" stop-color="#8CC63F"/></linearGradient>
<linearGradient id="g2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F0FBDD"/><stop offset="1" stop-color="#BCE08A"/></linearGradient></defs>
<g transform="translate(3 5)"><path d="M0 0h6a2.6 2.6 0 1 1 5.2 0H16v5.2a2.6 2.6 0 1 1 0 5.2V16h-5.2a2.6 2.6 0 1 0-5.2 0H0v-5.2a2.6 2.6 0 1 0 0-5.2z" fill="url(#g2)" stroke="#7FAE4A" stroke-width=".8"/></g>
<g transform="translate(11 9)"><path d="M0 0h6.4a2.8 2.8 0 1 1 5.6 0H18v5.6a2.8 2.8 0 1 1 0 5.6V18h-5.6a2.8 2.8 0 1 0-5.6 0H0v-5.6a2.8 2.8 0 1 0 0-5.6z" fill="url(#g1)" stroke="#5E9430" stroke-width=".9"/>
<path d="M0 1.5h18v4H0z" fill="#fff" opacity=".45"/></g></svg><span>إضافات</span></button>
    <button class="im-bigbtn"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs><radialGradient id="s" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".65" stop-color="#DCDCE6"/><stop offset="1" stop-color="#A9A9B8"/></radialGradient>
<linearGradient id="l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7FB4E8"/><stop offset="1" stop-color="#1E3F73"/></linearGradient></defs>
<path d="M22 26l4 4" stroke="#8A8A99" stroke-width="2.4" stroke-linecap="round"/>
<g transform="rotate(-14 16 14)"><circle cx="16" cy="13" r="10" fill="url(#s)" stroke="#8F8F9E"/>
<circle cx="16" cy="13" r="6.2" fill="url(#l)" stroke="#2C4E80"/>
<circle cx="13.6" cy="10.6" r="2" fill="#fff" opacity=".85"/>
<rect x="9" y="21.5" width="14" height="3.4" rx="1.7" fill="#C9C9D6" stroke="#8F8F9E"/></g></svg><span>كاميرا</span></button>
    <button class="im-bigbtn has-menu"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs><linearGradient id="d" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".55" stop-color="#FBE6F1"/><stop offset="1" stop-color="#E4B4D2"/></linearGradient></defs>
<g transform="rotate(-12 16 16)"><rect x="6" y="6" width="20" height="20" rx="3.4" fill="url(#d)" stroke="#B5839F"/>
<path d="M6.6 9c3 3 18 3 19.4 0" stroke="#fff" stroke-width="1.2" fill="none" opacity=".9"/>
<g fill="#3A2430"><circle cx="11.5" cy="11.5" r="1.9"/><circle cx="20.5" cy="11.5" r="1.9"/><circle cx="16" cy="16" r="1.9"/><circle cx="11.5" cy="20.5" r="1.9"/><circle cx="20.5" cy="20.5" r="1.9"/></g></g></svg><span>ألعاب</span></button>
    <button class="im-bigbtn"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs><linearGradient id="pg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#DCE8F7"/></linearGradient>
<linearGradient id="cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F2F2F6"/><stop offset="1" stop-color="#9FA0AC"/></linearGradient></defs>
<g transform="translate(9 4) rotate(6 12 12)"><path d="M2 0h12l6 6v18H2z" fill="url(#pg)" stroke="#7E8EA8"/><path d="M14 0l6 6h-6z" fill="#B9CBE4" stroke="#7E8EA8"/>
<g stroke="#6E9BC9" stroke-width="1.6"><path d="M5 11h10M5 15h10M5 19h7"/></g></g>
<path d="M12.5 27.5c-2.6 1.4-5.6.6-6.6-1.6-1-2.2.2-4.2 3-5.6l7.6-3.9c2-1 3.9-.5 4.6 1 .7 1.5 0 3-2 4l-7.4 3.8c-1 .5-1.9.3-2.2-.4-.3-.7.1-1.4 1-1.9l6-3.1" fill="none" stroke="url(#cg)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M12.5 27.5c-2.6 1.4-5.6.6-6.6-1.6-1-2.2.2-4.2 3-5.6l7.6-3.9c2-1 3.9-.5 4.6 1 .7 1.5 0 3-2 4l-7.4 3.8c-1 .5-1.9.3-2.2-.4-.3-.7.1-1.4 1-1.9l6-3.1" fill="none" stroke="#fff" stroke-width=".8" opacity=".8"/></svg><span>إرسال ملف</span></button>
    <button class="im-bigbtn"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#CFE9FB"/><stop offset="1" stop-color="#8FC6EC"/></linearGradient></defs>
<g transform="rotate(-10 14 16)"><rect x="2" y="6" width="20" height="16" rx="1.4" fill="#E7F1FA" stroke="#8FA7BC"/></g>
<g transform="rotate(6 18 16)"><rect x="8" y="8" width="20" height="16" rx="1.4" fill="#fff" stroke="#8FA7BC"/>
<rect x="9.4" y="9.4" width="17.2" height="13.2" fill="url(#sky)"/>
<circle cx="21" cy="13.4" r="2.8" fill="#FFD24A"/>
<path d="M9.4 22.6l5-6 4 4.2 3-3 4.6 4.8z" fill="#6FBF5A"/>
<path d="M9.4 10.6h17.2v3H9.4z" fill="#fff" opacity=".35"/></g></svg><span>صور</span></button>
    <button class="tb-chevron" title="باقي الأدوات"></button>
  </div>
  <div class="im-banner" hidden>
    <svg class="st-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="fy" cx=".35" cy=".3" r=".85"><stop offset="0" stop-color="#FFF08A"/><stop offset=".6" stop-color="#FFCC00"/><stop offset="1" stop-color="#E0A400"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#fy)" stroke="#8A6D00"/><circle cx="8" cy="8" r="4.6" fill="#fff" stroke="#2B2B2B" stroke-width=".9"/><path d="M8 5.4V8l2.2 1.5" stroke="#2B2B2B" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg>
    <span class="st-text">بتظهر دلوقتي أوفلاين لـ ${esc(peer.display)}.</span>
    <span class="st-actions">
      <button class="st-btn"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C6F07E"/><stop offset=".5" stop-color="#7FC93B"/><stop offset="1" stop-color="#3E8F1C"/></linearGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ag)" stroke="#2F6E12"/><path d="M8 3.6v8.8M3.6 8h8.8" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg><span>أضف</span></button>
      <button class="st-btn"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><linearGradient id="ig" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F5A79C"/><stop offset=".5" stop-color="#D8453A"/><stop offset="1" stop-color="#9E2A20"/></linearGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ig)" stroke="#7A1A12"/><path d="M3.2 12.8L12.8 3.2" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg><span>تجاهل</span></button>
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><linearGradient id="bc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#CBD8E8"/></linearGradient></defs><rect x="1" y="1.5" width="14" height="13" rx="1.6" fill="url(#bc)" stroke="#6E7E92"/><circle cx="8" cy="6" r="2.6" fill="#4A7CC0"/><path d="M3.4 13c0-2.6 2-4.2 4.6-4.2s4.6 1.6 4.6 4.2z" fill="#4A7CC0"/></svg>
    </span>
  </div>
  <div class="im-transcript"></div>
    <div class="line"><span class="t">2:04 م</span><span class="n own">أحمد:</span> الحمد لله تمام، بجرّب الشكل الجديد</div>
    <div class="line"><span class="t">2:05 م</span><span class="n other">منى:</span> شكله زي القديم بالظبط <svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="ey" cx=".35" cy=".28" r=".9"><stop offset="0" stop-color="#FFF3A0"/><stop offset=".55" stop-color="#FFCC00"/><stop offset="1" stop-color="#DDA200"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ey)" stroke="#8A6D00"/><path d="M1.6 5.6h12.8v2.6a2 2 0 0 1-2 2H3.6a2 2 0 0 1-2-2z" fill="#2B2B2B"/><path d="M2.2 6.2h3.6v1.2H2.2z" fill="#fff" opacity=".55"/><path d="M4.9 11.4c1.6 1.6 4.6 1.6 6.2 0" stroke="#2B2B2B" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg> عايز أشوفه على الموبايل</div>
    <div class="line"><span class="t">2:05 م</span><span class="n own">أحمد:</span> أهو ده اللي كنت عايزه من الأول <svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M4.6 7.4h2.2v6.4H4.6z" fill="#FFCC00" stroke="#8A6D00" stroke-width=".7"/><path d="M7.6 13.6V7.8l2.4-4.2c.9.2 1.4.9 1.2 1.9l-.6 2.4h2.9c1 0 1.6.8 1.4 1.8l-1 3.4c-.2.8-.9 1.3-1.7 1.3z" fill="#FFD84A" stroke="#8A6D00" stroke-width=".7"/></svg></div>
  </div>
  <div class="im-emorow">
    <button class="smile emo-btn has-menu" data-smile=":)"><svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="ey" cx=".35" cy=".28" r=".9"><stop offset="0" stop-color="#FFF3A0"/><stop offset=".55" stop-color="#FFCC00"/><stop offset="1" stop-color="#DDA200"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ey)" stroke="#8A6D00"/><circle cx="5.7" cy="6.4" r="1.05" fill="#2B2B2B"/><circle cx="10.3" cy="6.4" r="1.05" fill="#2B2B2B"/><path d="M4.9 9.4c1.6 2.2 4.6 2.2 6.2 0" stroke="#2B2B2B" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg></button>
    <button class="smile emo-btn" data-smile=":D"><svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="ey" cx=".35" cy=".28" r=".9"><stop offset="0" stop-color="#FFF3A0"/><stop offset=".55" stop-color="#FFCC00"/><stop offset="1" stop-color="#DDA200"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ey)" stroke="#8A6D00"/><circle cx="5.7" cy="6.1" r="1.05" fill="#2B2B2B"/><circle cx="10.3" cy="6.1" r="1.05" fill="#2B2B2B"/><path d="M4.4 8.6c1.4 3.4 5.8 3.4 7.2 0z" fill="#7A2B00"/></svg></button>
    <button class="smile emo-btn" data-smile=";)"><svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="ey" cx=".35" cy=".28" r=".9"><stop offset="0" stop-color="#FFF3A0"/><stop offset=".55" stop-color="#FFCC00"/><stop offset="1" stop-color="#DDA200"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ey)" stroke="#8A6D00"/><path d="M4.5 6.6c.6-.9 1.8-.9 2.4 0" stroke="#2B2B2B" stroke-width="1.1" fill="none" stroke-linecap="round"/><circle cx="10.4" cy="6.4" r="1.05" fill="#2B2B2B"/><path d="M4.9 9.4c1.6 2.2 4.6 2.2 6.2 0" stroke="#2B2B2B" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg></button>
    <button class="smile emo-btn" data-smile=":P"><svg class="emo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><radialGradient id="ey" cx=".35" cy=".28" r=".9"><stop offset="0" stop-color="#FFF3A0"/><stop offset=".55" stop-color="#FFCC00"/><stop offset="1" stop-color="#DDA200"/></radialGradient></defs><circle cx="8" cy="8" r="7" fill="url(#ey)" stroke="#8A6D00"/><circle cx="5.7" cy="6.1" r="1.05" fill="#2B2B2B"/><path d="M10.3 5.4v2" stroke="#2B2B2B" stroke-width="1.3" stroke-linecap="round"/><path d="M4.8 9.2h6.4" stroke="#2B2B2B" stroke-width="1.2" stroke-linecap="round"/><path d="M6.6 9.8h3v3.4a1.5 1.5 0 0 1-3 0z" fill="#E8768A" stroke="#B4485C" stroke-width=".5"/></svg></button>
    <button class="fmt emo-btn" data-fmt="**"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><text x="10" y="15" font-family="Georgia,serif" font-size="15" font-weight="bold" text-anchor="middle" fill="#3A3A3A">T</text>
<circle cx="15" cy="14" r="4.2" fill="#E8A600" stroke="#8A6200"/><path d="M13 12.6h4M13 14.4h4M13 16.2h2.6" stroke="#fff" stroke-width=".9"/></svg></button>
    <button class="buzz emo-btn" data-buzz="1"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><defs><radialGradient id="bs" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="#FFE08A"/><stop offset="1" stop-color="#E8830A"/></radialGradient></defs>
<g stroke="#E8830A" stroke-width="1.6" stroke-linecap="round"><path d="M10 1.5v2.4M10 16.1v2.4M1.5 10h2.4M16.1 10h2.4M4 4l1.7 1.7M14.3 14.3L16 16M16 4l-1.7 1.7M5.7 14.3L4 16"/></g>
<circle cx="10" cy="10" r="4.6" fill="url(#bs)" stroke="#C06A00"/></svg></button>
    <button class="imv-btn"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><defs><linearGradient id="iv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#B7EE9A"/><stop offset=".5" stop-color="#5FC23A"/><stop offset="1" stop-color="#2C7A18"/></linearGradient></defs>
<path d="M2 3h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4v-4H2a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill="url(#iv)" stroke="#1F5C10"/>
<path d="M4 5h12v3H4z" fill="#fff" opacity=".5"/>
<circle cx="7" cy="10.5" r="1.4" fill="#FFE066"/><circle cx="13" cy="10.5" r="1.4" fill="#FFE066"/></svg><span>IMVironment</span></button>
    <span class="sep"></span>
    <button class="buddy-btn" title="حجب المستخدم"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><defs><linearGradient id="bc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#CBD8E8"/></linearGradient></defs><rect x="1" y="1.5" width="14" height="13" rx="1.6" fill="url(#bc)" stroke="#6E7E92"/><circle cx="8" cy="6" r="2.6" fill="#4A7CC0"/><path d="M3.4 13c0-2.6 2-4.2 4.6-4.2s4.6 1.6 4.6 4.2z" fill="#4A7CC0"/></svg></button>
  </div>
  <div class="im-compose">
    <textarea class="im-input" placeholder="اكتب رسالتك… (Enter يبعت)"></textarea>
    <div class="im-actions"><button class="btn send">إرسال</button></div>
    <button class="display-img"><svg class="ph" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="ap" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#C9C6D6"/></linearGradient></defs>
<circle cx="32" cy="24" r="11" fill="url(#ap)" stroke="#9A96AC"/><path d="M8 60c0-13 11-21 24-21s24 8 24 21z" fill="url(#ap)" stroke="#9A96AC"/></svg><span>تغيير صورة العرض</span><i class="chev"></i></button>
  </div>
  <div class="im-footer im-foot"></div>
</section>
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
    makeDraggable(el, el.querySelector('.titlebar'));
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
    w.foot.textContent = 'آخر رسالة في المحادثة: ' + date + ' الساعة ' + time;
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
  function updateWinHeader(w, c){
    const t = w.el.querySelector('.tb-title'); if (t) t.textContent = c.display + ' — محادثة';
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
    d.innerHTML = `<span class="n ${mine ? 'own' : 'other'}" style="color:${color}">${esc(who)}:</span> ${body}`;
    w.trans.appendChild(d);
    renderFoot(w, m.at);
  }

  function addSys(w, text){
    const d = mk('div', 'line sys', esc(text));
    w.trans.appendChild(d);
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

  /* ---------------- dialogs ---------------- */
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
      dialog({
        title:'إضافة صاحب',
        html:'<p class="dlg-p">اكتب اسم المستخدم بتاع صاحبك (زي ahmed):</p><input type="text" id="addUser" placeholder="username" spellcheck="false">',
        buttons:[{label:'إغلاق'}, {label:'ابعت الطلب', primary:true, onClick: async (el) => {
          const v = el.querySelector('#addUser').value.trim().toLowerCase();
          if (!v) { toast('اكتب اسم المستخدم'); return false; }
          try {
            const r = await rpc('tg_friend_request', { p_token:S.token, p_username:v });
            if (r && r.error) { toast(REQ_ERR[r.error] || 'مش عارف أبعت الطلب'); return false; }
            toast('الطلب اتبعت لـ ' + (r && r.to ? r.to.display : v) + ' — مستني موافقته');
            poll();
          } catch (e) { toast('مشكلة في الاتصال'); return false; }
        }}],
        onOpen(el){ const i = el.querySelector('#addUser'); if (i) i.focus(); }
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
            const saved = JSON.parse(localStorage.getItem(SKEY) || '{}');
            saved.user = S.me; localStorage.setItem(SKEY, JSON.stringify(saved));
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
    const saved = localStorage.getItem(SKEY);
    if (saved) {
      try {
        const s = JSON.parse(saved);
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
          poll(); startPolling();
          return;
        }
      } catch (e) { localStorage.removeItem(SKEY); }
    }
    showLogin();
    const bar = document.querySelector('#loginWin .titlebar');
    if (bar) makeDraggable($('#loginWin'), bar);
  })();
})();
