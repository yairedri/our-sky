// Gives the page the four services it uses (data, who is viewing, calendar, who is online),
// on Firebase and on each person's own Google Calendar.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import { getFirestore, doc, collection, query, where, getDoc, setDoc, updateDoc, deleteDoc, addDoc, onSnapshot, runTransaction } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';

const cfg = window.FIREBASE_CONFIG || {}, gate = document.getElementById('gate'), say = document.getElementById('gatemsg');
const ERR = { 'permission-denied': 'invalid_argument', 'not-found': 'invalid_argument', 'invalid-argument': 'invalid_argument', 'resource-exhausted': 'resource_exhausted', unavailable: 'unavailable' };
const wrap = p => p.catch(e => { throw { code: ERR[e.code] || 'upstream_error', message: e.message }; });
let done, ready = new Promise(r => done = r);
window.claude = { use: async n => (await ready)[n] ?? null };

if (!cfg.apiKey) say.textContent = 'האתר עוד לא חובר ל-Firebase. צריך למלא את config.js.';
else {
  const app = initializeApp(cfg), auth = getAuth(app), fs = getFirestore(app);

  /* ---- calendar access: a Google token lives about an hour, so a click renews it ---- */
  const KEY = 'gcal';
  let tok = null;
  try { tok = JSON.parse(sessionStorage.getItem(KEY)); } catch {}
  const fresh = () => tok && tok.uid === auth.currentUser?.uid && tok.until > Date.now();
  let popup = null;
  const google = calendar => popup ||= (async () => {
    const p = new GoogleAuthProvider();
    if (calendar) p.addScope('https://www.googleapis.com/auth/calendar.events');
    if (auth.currentUser?.email) p.setCustomParameters({ login_hint: auth.currentUser.email });
    const r = await signInWithPopup(auth, p), t = calendar && GoogleAuthProvider.credentialFromResult(r)?.accessToken;
    tok = t ? { t, uid: r.user.uid, until: Date.now() + 55 * 60e3 } : null;
    try { sessionStorage.setItem(KEY, JSON.stringify(tok)); } catch {}
  })().finally(() => popup = null);
  window.claude.connectCalendar = async force => { if (!window.CALENDAR_ON) throw new Error('calendar off'); if (force || !fresh()) await google(true); };

  async function api(method, path, body, q = {}) {
    if (!fresh()) throw { code: 'needs_reauth', message: '' };
    let r;
    try {
      r = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events' + path + '?' + new URLSearchParams(q), { method, headers: { Authorization: 'Bearer ' + tok.t, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    } catch { throw { code: 'server_unavailable', message: 'אין חיבור', retryable: true }; }
    if (r.status === 204) return {};
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    const why = j.error?.errors?.[0]?.reason || '';
    if (r.status === 401 || why === 'insufficientPermissions') { tok = null; throw { code: 'needs_reauth', message: '' }; }
    if (r.status === 429 || r.status >= 500 || /rateLimit/i.test(why)) throw { code: 'server_unavailable', message: 'היומן עמוס', retryable: true };
    throw { code: 'tool_error', message: j.error?.message || 'שגיאה ' + r.status };
  }
  const utc = (local, tz) => { const g = new Date(local + 'Z'), l = new Date(g.toLocaleString('sv-SE', { timeZone: tz }).replace(' ', 'T') + 'Z'); return new Date(2 * g - l).toISOString(); };
  const event = i => {
    const at = v => i.allDay ? { date: v.slice(0, 10), dateTime: null, timeZone: null } : { dateTime: v, timeZone: i.timeZone, date: null };
    return { summary: i.summary, description: i.description, colorId: i.colorId, start: at(i.startTime), end: at(i.endTime) };
  };
  const tools = {
    create_event: i => api('POST', '', event(i)),
    update_event: i => api('PATCH', '/' + encodeURIComponent(i.eventId), event(i)),
    get_event: i => api('GET', '/' + encodeURIComponent(i.eventId)),
    delete_event: i => api('DELETE', '/' + encodeURIComponent(i.eventId)),
    list_events: async i => ({ events: (await api('GET', '', null, { q: i.fullText, timeMin: utc(i.startTime, i.timeZone), timeMax: utc(i.endTime, i.timeZone) })).items || [] })
  };
  const mcp = { callTool: async (_, tool, input) => ({ payload: await tools[tool](input) }) };

  /* ---- shared data ---- */
  const flat = (o, pre = '') => Object.entries(o).reduce((a, [k, v]) => v && typeof v === 'object' && !Array.isArray(v) ? { ...a, ...flat(v, pre + k + '.') } : { ...a, [pre + k]: v }, {});
  const snap = s => ({ id: s.id, exists: s.exists(), data: () => s.data(), metadata: s.metadata });
  const D = path => { const r = doc(fs, path); return {
    id: r.id, path,
    get: () => wrap(getDoc(r)).then(snap),
    set: d => wrap(setDoc(r, d)),
    update: d => wrap(updateDoc(r, flat(d))),
    delete: () => wrap(deleteDoc(r)),
    acquire: ({ holder, ttlMs = 30000 }) => wrap(runTransaction(fs, async t => {
      const l = (await t.get(r)).data();
      if (l && l.holder !== holder && l.until > Date.now()) return { acquired: false };
      t.set(r, { holder, until: Date.now() + ttlMs });
      return { acquired: true };
    })),
    onSnapshot: (f, e) => onSnapshot(r, s => f(snap(s)), x => e?.({ code: 'revoked', message: x.message }))
  }; };
  const C = (name, conds = []) => ({
    where: (...w) => C(name, [...conds, where(...w)]),
    add: d => wrap(addDoc(collection(fs, name), d)),
    onSnapshot: (f, e) => onSnapshot(query(collection(fs, name), ...conds), s => f({ docs: s.docs.map(snap), metadata: s.metadata, docChanges: () => s.docChanges().map(c => ({ type: c.type, doc: snap(c.doc) })) }), x => e?.({ code: 'revoked', message: x.message }))
  });
  const db = { doc: D, collection: C };

  /* ---- who is online: a small heartbeat ---- */
  const presence = uid => ({
    presence: async () => { const beat = () => document.visibilityState === 'visible' && D('presence/' + uid).set({ at: Date.now() }).catch(() => {}); beat(); setInterval(beat, 60e3); document.addEventListener('visibilitychange', beat); },
    onPeers: f => { let last = {}; const tell = () => f({ peers: Object.entries(last).filter(([id, at]) => id !== uid && Date.now() - at < 150e3).map(() => ({ kind: 'viewer', isMe: false })) });
      C('presence').onSnapshot(s => { last = Object.fromEntries(s.docs.map(d => [d.id, d.data().at])); tell(); }); setInterval(tell, 30e3); }
  });

  /* ---- entrance ---- */
  const btn = document.getElementById('login'), who = document.getElementById('whoami');
  btn.hidden = false; say.textContent = '';
  btn.onclick = () => google(false).catch(e => { say.textContent = e.code === 'auth/popup-blocked' ? 'הדפדפן חסם את חלון הכניסה. אשרו חלונות קופצים ונסו שוב.' : 'הכניסה לא הושלמה. נסו שוב.'; });
  document.getElementById('logout').onclick = async () => { try { sessionStorage.removeItem(KEY); } catch {} await signOut(auth); location.reload(); };
  let entered = false;
  onAuthStateChanged(auth, async u => {
    if (!u || entered) return;
    entered = true; btn.hidden = true;
    try {
      const me = D('people/' + u.uid), s = await me.get();
      let p = s.data()?.who;
      if (!p) {
        who.hidden = false;
        p = await new Promise(r => who.querySelectorAll('button').forEach(b => b.onclick = () => r(b.value)));
        await me.set({ who: p });
      }
      gate.hidden = true;
      done({ db, mcp, room: presence(u.uid), user: { isOwner: async () => p === 'yair' } });
    } catch (e) {
      entered = false; who.hidden = true; btn.hidden = false;
      await signOut(auth);
      say.textContent = e.code === 'invalid_argument' ? 'לכתובת ' + u.email + ' אין גישה לאתר הזה.' : 'לא הצלחנו לטעון את הנתונים. נסו שוב.';
    }
  });
}
