// DOM helpers shared by every screen.
import { localDate } from '../shared/logic.js';

export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const today = () => localDate();
export const fmtDate = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
export const fmtDay = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function toast(text, ms = 2000) {
  $$('.toast').forEach((t) => t.remove());
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

let audioCtx;
/** Short beeps plus a vibration where the phone supports it. Needs a tap first (browsers block sound before one). */
export function beep(n = 1) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    for (let i = 0; i < n; i++) {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.connect(g);
      g.connect(audioCtx.destination);
      o.frequency.value = 880;
      g.gain.value = 0.15;
      const t = audioCtx.currentTime + i * 0.18;
      o.start(t);
      o.stop(t + 0.12);
    }
  } catch {}
  try {
    navigator.vibrate?.(n === 1 ? 80 : [80, 60, 80, 60, 120]);
  } catch {}
}

export function showView(v) {
  $$('.view').forEach((x) => x.classList.toggle('active', x.id === 'view-' + v));
  $$('.tab').forEach((t) => {
    const on = t.dataset.view === v;
    t.classList.toggle('on', on);
    if (on) t.setAttribute('aria-current', 'page');
    else t.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
}

/** JSON request to the app's own API. Throws an Error carrying the server's message; `offline` is set when the server was unreachable. */
export async function api(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': api.clientId || '' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error('Could not reach the Loadout server.'), { offline: true });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.error || `Server error ${res.status}`), { status: res.status, offline: !data && res.status >= 502 });
  return data;
}
