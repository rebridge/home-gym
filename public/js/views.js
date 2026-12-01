// Today, Log and Gear tabs.

import { Store } from './store.js';
import { Session } from './session.js';
import { generateForToday } from './plans.js';
import { $, $$, esc, toast, api, today, fmtDate, fmtDay, showView } from './ui.js';
import { EX } from '../shared/library.js';
import {
  mmss, nextPlan, planFromTemplate, weekStats, sortedSessions, setsText, bests, parseEntries, quickLogSession,
  availableEx, achievable,
} from '../shared/logic.js';

const sessionLines = (s) =>
  s.entries.map((e) => `<div class="exline"><span>${esc(e.exercise)}</span><span class="r">${esc(setsText(e))}</span></div>`).join('') || '<div class="small muted">No sets logged.</div>';

/** Log free text ("pushups 3x10 and plank 45s") into today. Returns the lines logged, or null if any part was unreadable. */
export function quickLogText(text, source) {
  const parts = parseEntries(text);
  if (!parts.length || !parts.every(Boolean)) return null;
  const now = new Date().toISOString();
  for (const p of parts) {
    const sess = quickLogSession(Store.data, p, { today: today(), now, source });
    Store.put('sessions', sess.id, sess);
  }
  return parts;
}

/* ---- Today ---- */
export function renderToday() {
  const data = Store.data;
  $('#today-date').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const plan = nextPlan(data);
  $('#start-title').textContent = plan ? plan.name : 'Start';
  $('#start-sub').textContent = plan ? `${plan.exercises.length} exercises · warm-up first · next in rotation` : 'Warm up, then add exercises as you go';

  const banner = $('#resume-banner');
  const a = Session.s ? null : data.active;
  banner.hidden = !a;
  if (!a) banner.innerHTML = '';
  else {
    banner.innerHTML = `<div class="banner"><div><b>${esc(a.plan.name)}</b> in progress<div class="small muted">${a.phase === 'warmup' ? 'Warming up' : a.plan.exercises.length ? `Exercise ${a.idx + 1} of ${a.plan.exercises.length}` : 'No exercises yet'}</div></div><div class="row nowrap"><button class="btn sm ghost" id="discard-active">Discard</button><button class="btn sm primary" id="resume-active">Resume</button></div></div>`;
    $('#resume-active').onclick = () => Session.open(structuredClone(a));
    $('#discard-active').onclick = () => {
      if (!confirm('Discard the in-progress session?')) return;
      Store.setActive(null);
      Store.emit();
    };
  }

  const { days, by, total } = weekStats(data, today());
  $('#week-range').textContent = `${fmtDay(days[0])} – ${fmtDay(days[6])}`;
  $('#week-stats').innerHTML = [['sessions', total.sessions], ['sets', total.sets], ['lb moved', Math.round(total.vol).toLocaleString()]]
    .map(([l, v]) => `<div class="stat"><div class="v">${v}</div><div class="l">${l}</div></div>`).join('');
  const max = Math.max(1, ...days.map((d) => by[d].sets));
  $('#week-chart').innerHTML = days.map((d) => `<div class="col" tabindex="0"><span class="tip">${fmtDate(d)}: ${by[d].sets} set${by[d].sets === 1 ? '' : 's'}</span><div class="bar ${by[d].sets ? '' : 'empty'}" style="height:${by[d].sets ? Math.max(6, (by[d].sets / max) * 100) : 3}%"></div></div>`).join('');
  $('#week-days').innerHTML = days.map((d) => `<span>${new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'narrow' })}</span>`).join('');

  const last = sortedSessions(data)[0];
  $('#last-card').innerHTML = last
    ? `<div class="row between nowrap"><h2>Last: ${esc(last.planName)}</h2><span class="small muted">${fmtDate(last.date)}</span></div>${sessionLines(last)}`
    : '<h2>Nothing logged yet</h2><div class="small muted">Hit Start, or type something like <b>pushups 3x10</b> above. Sessions you finish land here.</div>';
}

function initToday() {
  $('#start-btn').onclick = () => {
    const t = nextPlan(Store.data);
    Session.start(t ? planFromTemplate(t, Store.settings) : { name: 'Freestyle', exercises: [] });
  };
  $('#warmup-only').onclick = () => Session.start({ name: 'Freestyle', exercises: [] });
  $('#pick-plan').onclick = () => {
    showView('plans');
    $('#groups-out').scrollIntoView({ behavior: 'smooth' });
  };
  $('#ai-plan-today').onclick = () => {
    showView('plans');
    generateForToday();
  };
  const quick = () => {
    const input = $('#quick-input');
    if (!input.value.trim()) return;
    const done = quickLogText(input.value, 'quick');
    if (!done) return toast('Could not read that. Try: pushups 3x10');
    input.value = '';
    toast('Logged ' + done.map((p) => p.name).join(', '));
  };
  $('#quick-btn').onclick = quick;
  $('#quick-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') quick(); });
}

/* ---- Log ---- */
let historyLimit = 60;
export function renderLog() {
  const sessions = sortedSessions(Store.data);
  const open = new Set($$('#history details[open]').map((d) => d.dataset.id));
  const row = (s) => {
    const timed = s.startedAt && s.endedAt && s.source === 'session' ? ' · ' + mmss((new Date(s.endedAt) - new Date(s.startedAt)) / 1000) : '';
    const n = s.entries.reduce((a, e) => a + e.sets.length, 0);
    return `<details class="item" data-id="${esc(s.id)}"${open.has(s.id) ? ' open' : ''}><summary><span><span class="t">${esc(s.planName)}</span> <span class="d">· ${fmtDate(s.date)}${timed}</span></span><span class="d">${n} set${n === 1 ? '' : 's'}</span></summary><div style="padding:6px 0 4px">${sessionLines(s)}<div class="row" style="margin-top:8px"><button class="btn sm ghost danger" data-del="${esc(s.id)}">Delete</button></div></div></details>`;
  };
  $('#history').innerHTML = sessions.length
    ? sessions.slice(0, historyLimit).map(row).join('') + (sessions.length > historyLimit ? `<button class="btn sm ghost full" id="history-more" style="margin-top:8px">Show older (${sessions.length - historyLimit} more)</button>` : '')
    : '<div class="small muted">No sessions yet.</div>';
  for (const b of $$('#history [data-del]')) b.onclick = () => { if (confirm('Delete this session?')) Store.del('sessions', b.dataset.del); };
  const more = $('#history-more');
  if (more) more.onclick = () => { historyLimit += 60; renderLog(); };

  const rows = bests(Store.data);
  $('#prs').innerHTML = rows.length
    ? rows.map((b) => `<div class="item"><span><span class="t">${esc(b.name)}</span><div class="d">${fmtDate(b.date)}</div></span><span class="num" style="font-size:20px;white-space:nowrap">${b.w ? b.w + ' lb × ' : ''}${b.reps}${b.unit === 's' ? ' s' : ''}</span></div>`).join('')
    : '<div class="small muted">Bests show up once you log.</div>';
}

/* ---- Gear ---- */
export function renderGear() {
  const st = Store.settings;
  const focused = document.activeElement;
  const set = (id, v) => { const el = $(id); if (el !== focused) el.value = v; };
  for (const k of ['db', 'bar', 'ball']) $('#eq-' + k).checked = st.equipment?.[k] !== false;
  $('#eq-count').textContent = `${availableEx(st).length} of ${EX.length} exercises available`;
  set('#p45', st.plates[4.5] ?? 0);
  set('#p35', st.plates[3.5] ?? 0);
  set('#p25', st.plates[2.5] ?? 0);
  set('#handle', st.handleLb);
  set('#rest', st.restS);
  set('#warmsec', st.warmS);
  set('#goal', st.goal || '');
  const chips = (mode) => achievable(st, mode).map((w) => `<span title="${w.desc.length ? 'per side: ' + w.desc.join(' + ') : 'empty handle'}">${w.lb}</span>`).join('');
  $('#weights-both').innerHTML = chips('db');
  $('#weights-single').innerHTML = chips('db1');
  const ai = Store.ai;
  $('#ai-status').innerHTML = ai.enabled
    ? `On. Workouts and chat use <b>${esc(ai.model)}</b> at <b>${esc(ai.effort)}</b> effort, with the API key set on the server.`
    : 'Off. Set <code>ANTHROPIC_API_KEY</code> for the container (see the README) and restart it to turn on workout generation and chat. The key stays on the server and is never sent to this page.';
}

function initGear() {
  for (const k of ['db', 'bar', 'ball']) {
    $('#eq-' + k).addEventListener('change', (e) => Store.setSettings({ equipment: { ...Store.settings.equipment, [k]: e.target.checked } }));
  }
  const savePlates = () => Store.setSettings({
    plates: { 4.5: +$('#p45').value || 0, 3.5: +$('#p35').value || 0, 2.5: +$('#p25').value || 0 },
    handleLb: +$('#handle').value || 0,
    restS: +$('#rest').value || 60,
    warmS: +$('#warmsec').value || 30,
  });
  for (const id of ['#p45', '#p35', '#p25', '#handle', '#rest', '#warmsec']) $(id).addEventListener('change', savePlates);
  const saveGoal = () => {
    const goal = $('#goal').value.trim();
    if (goal !== (Store.settings.goal || '')) Store.setSettings({ goal });
  };
  $('#goal').addEventListener('change', saveGoal);
  $('#save-goal').onclick = () => { saveGoal(); toast('Saved'); };

  $('#import-toggle').onclick = () => { $('#import-box').hidden = !$('#import-box').hidden; };
  $('#import-go').onclick = async () => {
    let json;
    try {
      json = JSON.parse($('#import-text').value);
    } catch {
      return toast('That is not valid JSON. Paste the whole export.', 3000);
    }
    try {
      const r = await api('POST', 'api/import', json);
      $('#import-text').value = '';
      $('#import-box').hidden = true;
      const n = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
      toast(`Imported ${n(r.imported.sessions, 'session')} and ${n(r.imported.templates, 'plan')}`, 3000);
      await Store.refresh();
    } catch (e) {
      toast(e.message, 3500);
    }
  };
}

export function initViews() {
  initToday();
  initGear();
}
