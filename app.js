'use strict';
(function(){
  const CFG   = window.TORGO_CONFIG || {};
  const API   = String(CFG.supabaseUrl || '').replace(/\/+$/,'') + '/rest/v1/rpc/';
  const KEY   = CFG.anonKey || '';
  const SKEY  = 'torgo-sess-v1';
  const POLL_MS = 2000;

  const $ = s => document.querySelector(s);
  const mk = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  const S = { token:null, me:null, contacts:[], byId:{}, lastId:0, seen:new Set(), wins:new Map(), timer:null, unread:{}, zTop:10, quiet:false };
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
  const playMsg   = () => { tone(880, 0, 0.08, 'sine', 0.16); tone(1174.7, 0.075, 0.11, 'sine', 0.14); };
  const playLogin = () => { tone(523.3, 0, 0.11); tone(659.3, 0.1, 0.11); tone(784, 0.2, 0.16); };
  function playBuzz(){
    const ac = audio(); if (!ac) return;
    for (let i=0;i<5;i++) tone(88, i*0.12, 0.1, 'sawtooth', 0.22);
    if (navigator.vibrate) navigator.vibrate([120,60,120,60,160]);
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
    $('#meAvatar').textContent = (S.me.display || '?').trim().charAt(0);
    $('#statusSel').value = S.me.status === 'invisible' ? 'invisible' : (S.me.status || 'online');
    playLogin();
    S.lastId = Number(localStorage.getItem(cursorKey()) || 0);
    S.quiet = S.lastId === 0;
    S.seen.clear();
    poll(); startPolling();
  }

  function startPolling(){
    if (S.timer) clearInterval(S.timer);
    S.timer = setInterval(poll, POLL_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  }

  async function poll(){
    if (!S.token) return;
    try {
      const r = await rpc('tg_poll', { p_token:S.token, p_since:S.lastId });
      if (!r || r.error === 'auth') { doLogout(true); return; }
      setNet(true);
      S.contacts = r.contacts || [];
      S.byId = {}; S.contacts.forEach(c => S.byId[c.id] = c);
      renderContacts();
      (r.messages || []).forEach(handleMsg);
      localStorage.setItem(cursorKey(), String(S.lastId));
      S.quiet = false;
    } catch (e) { setNet(false); }
  }

  function setNet(ok){
    if (ok === S.net) return;
    S.net = ok;
    $('#netState').textContent = ok ? 'متصل' : 'النت واقف — بحاول';
    $('#netState').style.color = ok ? '' : '#b3261e';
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

  $('#logoutBtn').addEventListener('click', () => doLogout(false));
  $('#refreshBtn').addEventListener('click', () => poll());
  $('#statusSel').addEventListener('change', async e => {
    const st = e.target.value;
    $('#meDot').className = 'dot ' + dotCls(st);
    try { await rpc('tg_set_status', { p_token:S.token, p_status:st }); } catch (err) { toast('الحالة مش اتظبطت'); }
    poll();
  });

  /* ---------------- buddy list ---------------- */
  function renderContacts(){
    const box = $('#buddyList');
    const on = S.contacts.filter(c => c.status !== 'offline');
    const off = S.contacts.filter(c => c.status === 'offline');
    const rows = [];
    const group = (title, list) => {
      rows.push(`<div class="grp"><span>${title}</span><span>${list.length}</span></div>`);
      if (!list.length) rows.push('<div class="empty">مفيش حد هنا لسه</div>');
      list.forEach(c => {
        const n = S.unread[c.id] || 0;
        rows.push(`<div class="buddy ${c.status === 'offline' ? 'off' : ''} ${n ? 'unread' : ''}" data-id="${c.id}" title="افتح شات مع ${esc(c.display)}">
          <span class="dot ${dotCls(c.status)}"></span>
          <span class="nm"><b>${esc(c.display)}</b> <span style="font-size:10px;color:#8a7a60">${STATUS[c.status] || ''}</span></span>
          ${n ? `<span class="badge">${n}</span>` : ''}
        </div>`);
      });
    };
    group('متاح', on); group('أوفلاين', off);
    box.innerHTML = rows.join('');
    box.querySelectorAll('.buddy').forEach(el => el.addEventListener('click', () => openWin(el.dataset.id)));
    $('#onlineCount').textContent = on.length + ' متاح';
    // refresh open windows' headers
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
      <header class="titlebar" data-drag="1">
        <span class="tb-left"><span class="dot ${dotCls(peer.status)}"></span> <span class="peer-name">${esc(peer.display)}</span>
          <span class="peer-status">${STATUS[peer.status] || ''}</span></span>
        <span class="tb-btns"><i class="tb"></i><i class="tb"></i><button class="tb-x" data-close="1" title="إغلاق">✕</button></span>
      </header>
      <div class="im-toolbar">
        <button class="fmt" data-fmt="**" title="عريض"><b>B</b></button>
        <button class="fmt" data-fmt="__" title="مائل"><i>I</i></button>
        <span class="sep"></span>
        <button class="smile" data-smile=":)">:)</button>
        <button class="smile" data-smile=":D">:D</button>
        <button class="smile" data-smile=";)">;)</button>
        <button class="smile" data-smile="&lt;3">♥</button>
      </div>
      <div class="im-transcript"></div>
      <div class="im-compose">
        <textarea class="im-input" rows="3" placeholder="اكتب رسالتك… (Enter يبعت)"></textarea>
        <div class="im-actions">
          <button class="btn primary send">إرسال</button>
          <button class="btn buzz">Buzz</button>
        </div>
      </div>`;
    $('#imLayer').appendChild(el);

    const idx = S.wins.size;
    if (window.innerWidth > 760) {
      el.style.left = (330 + (idx % 4) * 26) + 'px';
      el.style.top  = (70 + (idx % 4) * 22) + 'px';
    }
    w = { peer:peerId, el, trans:el.querySelector('.im-transcript'), input:el.querySelector('.im-input'), lastId:0, loaded:false };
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
    const t = w.el.querySelector('.peer-name'); if (t) t.textContent = c.display;
    const s = w.el.querySelector('.peer-status'); if (s) s.textContent = STATUS[c.status] || '';
    const d = w.el.querySelector('.titlebar .dot'); if (d) d.className = 'dot ' + dotCls(c.status);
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
    const color = mine ? '#003399' : ((S.byId[m.from] && S.byId[m.from].color) || '#8a3b00');
    const t = new Date(m.at);
    const hh = String(t.getHours()).padStart(2,'0'), mm = String(t.getMinutes()).padStart(2,'0');
    if (m.kind === 'buzz') {
      const d = mk('div', 'line');
      d.innerHTML = `<span class="t">[${hh}:${mm}]</span> <span class="buzzline">📢 ${mine ? 'أنت بعتّ Buzz!' : esc(who) + ' بعتلك Buzz!'}</span>`;
      w.trans.appendChild(d);
      return;
    }
    const body = esc(m.body)
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/__([^_]+)__/g, '<i>$1</i>')
      .replace(/\n/g, '<br>');
    const d = mk('div', 'line');
    d.innerHTML = `<span class="t">[${hh}:${mm}]</span> <span class="n" style="color:${color}">${esc(who)}:</span> <span class="m">${body}</span>`;
    w.trans.appendChild(d);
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
      if (!r || r.error) { toast('الرسالة مش اتبعتت'); return; }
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
          $('#meAvatar').textContent = (S.me.display || '?').trim().charAt(0);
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
