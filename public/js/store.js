// Client-side data: an in-memory copy of everything, cached in localStorage so the
// app opens instantly and keeps working in a garage with bad Wi-Fi. Changes apply
// locally at once and wait in an outbox until the server has them; changes made on
// other devices arrive over a server-sent event stream.

import { DEFAULT_SETTINGS } from '/shared/library.js';
import { mergeSettings, uid } from '/shared/logic.js';
import { api, toast } from './ui.js';

const CACHE_KEY = 'loadout.cache.v1';
const OUTBOX_KEY = 'loadout.outbox.v1';
const RETRY_MS = 5000;

const load = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const save = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
};

export const Store = {
  clientId: uid(),
  data: { sessions: {}, templates: {}, settings: structuredClone(DEFAULT_SETTINGS), active: null },
  ai: { enabled: false },
  online: false,
  loaded: false,
  /** Set while this device is running a session, so another device's copy does not overwrite it. */
  holdActive: false,
  outbox: [],
  subs: [],
  statusSubs: [],

  get settings() { return this.data.settings; },
  onChange(fn) { this.subs.push(fn); },
  onStatus(fn) { this.statusSubs.push(fn); },
  emit() {
    for (const f of this.subs) {
      try { f(); } catch (e) { console.error(e); }
    }
  },
  status() {
    for (const f of this.statusSubs) f({ online: this.online, pending: this.outbox.length });
  },

  async init() {
    api.clientId = this.clientId;
    const cached = load(CACHE_KEY, null);
    if (cached) {
      this.data = { ...this.data, ...cached, settings: mergeSettings(cached.settings, {}) };
      this.ai = cached.ai || this.ai;
      delete this.data.ai;
    }
    this.outbox = load(OUTBOX_KEY, []);
    this.emit();
    await this.refresh();
    this.listen();
    window.addEventListener('online', () => this.refresh());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.refresh(); });
    setInterval(() => { if (!this.online || this.outbox.length) this.refresh(); }, RETRY_MS);
  },

  /** Fetch the server's copy, then re-apply anything still waiting in the outbox on top of it. */
  async refresh() {
    try {
      const s = await api('GET', '/api/state');
      const active = this.holdActive ? this.data.active : s.active;
      this.data = { sessions: s.sessions || {}, templates: s.templates || {}, settings: mergeSettings(s.settings, {}), active };
      this.ai = s.ai || { enabled: false };
      for (const op of this.outbox) this.applyLocal(op);
      this.loaded = true;
      this.setOnline(true);
      this.cache();
      this.emit();
      this.flush();
    } catch {
      this.setOnline(false);
    }
  },

  listen() {
    const es = new EventSource('/api/events');
    let dropped = false;
    es.onopen = () => { if (dropped) { dropped = false; this.refresh(); } };
    es.onerror = () => { dropped = true; this.setOnline(false); };
    es.onmessage = (e) => {
      let ev;
      try { ev = JSON.parse(e.data); } catch { return; }
      if (ev.origin && ev.origin === this.clientId) return;
      this.applyRemote(ev);
    };
  },

  setOnline(on) {
    this.online = on;
    this.status();
  },
  cache() {
    save(CACHE_KEY, { ...this.data, ai: this.ai });
  },

  /* ---- applying changes ---- */
  keyOf(op) {
    return op.type === 'put' || op.type === 'del' ? `${op.coll}/${op.id}` : op.type;
  },
  applyLocal(op) {
    const d = this.data;
    if (op.type === 'put') d[op.coll][op.id] = op.doc;
    else if (op.type === 'del') delete d[op.coll][op.id];
    else if (op.type === 'settings') d.settings = mergeSettings(d.settings, op.patch);
    else if (op.type === 'active') d.active = op.session;
  },
  /** A change from the server (another device, or the AI coach). A change still waiting here wins over it. */
  applyRemote(ev) {
    if (ev.type === 'reload') return this.refresh();
    if (this.outbox.some((op) => this.keyOf(op) === this.keyOf(ev))) return;
    const d = this.data;
    if (ev.type === 'put') d[ev.coll][ev.id] = ev.doc;
    else if (ev.type === 'del') delete d[ev.coll][ev.id];
    else if (ev.type === 'settings') d.settings = mergeSettings(ev.settings, {});
    else if (ev.type === 'active') { if (this.holdActive) return; d.active = ev.session; }
    else return;
    this.cache();
    this.emit();
  },

  /* ---- local writes ---- */
  put(coll, id, doc) { this.write({ type: 'put', coll, id, doc }); },
  del(coll, id) { this.write({ type: 'del', coll, id }); },
  setSettings(patch) { this.write({ type: 'settings', patch }); },
  /** The in-progress session. Saved locally right away; sent to the server after a short pause, without redrawing the screens behind it. */
  setActive(session) { this.write({ type: 'active', session }, { quiet: true, delay: 400 }); },

  write(op, { quiet = false, delay = 0 } = {}) {
    this.applyLocal(op);
    // Replace an older waiting change to the same thing (unless it is being sent right now).
    const key = this.keyOf(op);
    const i = this.outbox.findIndex((o) => !o.sending && this.keyOf(o) === key);
    if (i >= 0) {
      if (op.type === 'settings') op = { type: 'settings', patch: { ...this.outbox[i].patch, ...op.patch } };
      this.outbox.splice(i, 1);
    }
    this.outbox.push(op);
    this.persistOutbox();
    this.cache();
    this.status();
    if (!quiet) this.emit();
    clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => this.flush(), delay);
  },
  persistOutbox() {
    save(OUTBOX_KEY, this.outbox.map(({ sending, ...op }) => op));
  },

  async flush() {
    if (this.flushing || !this.loaded) return;
    this.flushing = true;
    try {
      while (this.outbox.length) {
        const op = this.outbox[0];
        op.sending = true;
        try {
          if (op.type === 'put') await api('PUT', `/api/${op.coll}/${op.id}`, op.doc);
          else if (op.type === 'del') await api('DELETE', `/api/${op.coll}/${op.id}`);
          else if (op.type === 'settings') await api('PATCH', '/api/settings', op.patch);
          else if (op.type === 'active') await api('PUT', '/api/active', { session: op.session });
        } catch (e) {
          op.sending = false;
          if (e.offline || !e.status || e.status >= 500) { this.setOnline(false); return; }
          toast('The server rejected a change: ' + e.message, 3500); // a 4xx will never succeed, so drop it
          setTimeout(() => this.refresh(), 0); // and show what the server actually has
        }
        this.outbox.splice(this.outbox.indexOf(op), 1);
        this.persistOutbox();
        this.setOnline(true);
      }
    } finally {
      this.flushing = false;
    }
  },
};
