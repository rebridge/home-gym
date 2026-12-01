// The full-screen workout: a timed warm-up, then one exercise at a time with big
// reps / weight steppers, a Log button and a rest countdown. The in-progress
// session is saved after every action, so a reload or a dead phone can resume it.

import { Store } from './store.js';
import { $, $$, esc, toast, beep, showView } from './ui.js';
import { EQ_NAMES } from '../shared/library.js';
import {
  uid, mmss, localDate, norm, warmups, availableEx, achievable, nearest, loadoutText, stepWeight, exEq, isWeightedEq,
  exUnit, findEx, lastSetsOf,
} from '../shared/logic.js';

const RING = 628; // circumference of the warm-up ring (r = 100)

/* Keep the screen on during a session where the browser allows it (needs HTTPS). */
let wake = null;
async function keepAwake(on) {
  try {
    if (on && !wake && navigator.wakeLock) {
      wake = await navigator.wakeLock.request('screen');
      wake.addEventListener('release', () => { wake = null; });
    } else if (!on && wake) {
      await wake.release();
      wake = null;
    }
  } catch {}
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && Session.s) keepAwake(true); });

export const Session = {
  s: null,
  tick: null,

  start(plan) {
    const s = {
      id: uid(), startedAt: new Date().toISOString(), plan, phase: 'warmup', warmIdx: 0,
      warmEndsAt: Date.now() + Store.settings.warmS * 1000, idx: 0, logged: {}, restEndsAt: null, restNext: '', reps: null, weight: null,
    };
    if (plan.templateId) Store.setSettings({ lastPlanId: plan.templateId });
    this.open(s);
  },
  /** Show a session: a new one, or one being resumed. */
  open(s) {
    const now = Date.now();
    // Resumed after a break: restart the current warm-up move rather than racing through the rest of them.
    if (s.phase === 'warmup' && s.warmEndsAt < now) s.warmEndsAt = now + Store.settings.warmS * 1000;
    if (s.restEndsAt && s.restEndsAt < now) s.restEndsAt = null;
    this.s = s;
    Store.holdActive = true;
    this.save();
    $('#session').classList.add('open');
    document.body.classList.add('locked');
    this.render();
    $('#rest-next').textContent = s.restNext || '';
    $('#restpanel').classList.toggle('open', Boolean(s.restEndsAt));
    clearInterval(this.tick);
    this.tick = setInterval(() => this.onTick(), 250);
    this.onTick();
    beep(1);
    keepAwake(true);
  },
  close() {
    clearInterval(this.tick);
    $('#session').classList.remove('open');
    $('#restpanel').classList.remove('open');
    document.body.classList.remove('locked');
    Store.holdActive = false;
    this.s = null;
    keepAwake(false);
  },
  save() { Store.setActive(this.s); },
  cur() { return this.s.plan.exercises[this.s.idx]; },
  setsFor(i) { return this.s.logged[i] || (this.s.logged[i] = []); },

  onTick() {
    const s = this.s;
    if (!s) return;
    const now = Date.now();
    const el = $('#s-elapsed');
    if (el) el.textContent = mmss((now - new Date(s.startedAt)) / 1000);
    if (s.phase === 'warmup') {
      const left = (s.warmEndsAt - now) / 1000;
      const clock = $('#warm-clock');
      if (clock) clock.textContent = mmss(Math.ceil(left));
      const fg = $('#warm-fg');
      if (fg) fg.style.strokeDashoffset = String(RING * (1 - Math.max(0, left) / Store.settings.warmS));
      if (left <= 0) this.warmNext();
    }
    if (s.restEndsAt) {
      const left = (s.restEndsAt - now) / 1000;
      $('#rest-clock').textContent = mmss(Math.ceil(left));
      if (left <= 0) this.endRest(true);
    }
  },

  /* ---- warm-up ---- */
  warmNext() {
    const s = this.s;
    s.warmIdx++;
    if (s.warmIdx >= warmups(Store.settings).length) {
      s.phase = 'work';
      beep(2);
    } else {
      s.warmEndsAt = Date.now() + Store.settings.warmS * 1000;
      beep(1);
    }
    this.render();
    this.save();
  },
  skipWarm() {
    this.s.phase = 'work';
    this.render();
    this.save();
  },

  /* ---- sets ---- */
  /** Starting reps and weight: the last set logged for this exercise today, else the plan's target, else last time. */
  defaults() {
    const ex = this.cur();
    const done = this.setsFor(this.s.idx);
    if (done.length) return { reps: done[done.length - 1].reps, weight: done[done.length - 1].weightLb };
    const hist = lastSetsOf(Store.data, ex.name)[0];
    const eq = exEq(ex);
    let weight = ex.weightLb ?? hist?.weightLb ?? null;
    if (isWeightedEq(eq)) {
      const list = achievable(Store.settings, eq);
      weight = weight ? nearest(list, weight)?.lb ?? weight : list[0]?.lb ?? 0;
    }
    return { reps: ex.reps || hist?.reps || 10, weight };
  },
  stepWeight(dir) {
    this.s.weight = stepWeight(achievable(Store.settings, exEq(this.cur())), this.s.weight, dir);
    this.render();
  },
  logSet() {
    const s = this.s;
    const ex = this.cur();
    if (!ex) return;
    const sets = this.setsFor(s.idx);
    sets.push({ reps: s.reps, weightLb: isWeightedEq(exEq(ex)) ? s.weight || null : null, at: new Date().toISOString() });
    beep(1);
    const next = s.plan.exercises[s.idx + 1];
    if (sets.length >= ex.sets && !next) {
      toast('Last set done. Finish when you are ready.', 2600);
    } else {
      s.restEndsAt = Date.now() + (ex.rest || Store.settings.restS) * 1000;
      s.restNext = sets.length >= ex.sets ? 'Next: ' + next.name : `Set ${sets.length + 1} of ${ex.sets} · ${ex.name}`;
      $('#rest-next').textContent = s.restNext;
      $('#restpanel').classList.add('open');
      this.onTick();
    }
    this.render();
    this.save();
  },
  endRest(chime) {
    if (!this.s) return;
    this.s.restEndsAt = null;
    $('#restpanel').classList.remove('open');
    if (chime) beep(3);
    this.save();
  },
  addRest(sec) {
    if (this.s?.restEndsAt) {
      this.s.restEndsAt += sec * 1000;
      this.onTick();
      this.save();
    }
  },

  /* ---- moving around ---- */
  go(i) {
    const s = this.s;
    s.idx = Math.max(0, Math.min(s.plan.exercises.length - 1, i));
    s.reps = null;
    s.weight = null;
    this.render();
    this.save();
  },
  addExercise(name) {
    const lib = findEx(name);
    const exName = lib ? lib.name : name;
    const e = { name: exName, sets: 3, reps: lib?.unit === 's' ? 30 : 10, unit: exUnit(exName), rest: lib?.rest || Store.settings.restS };
    const last = lastSetsOf(Store.data, exName)[0];
    if (last?.weightLb) e.weightLb = last.weightLb;
    this.s.plan.exercises.push(e);
    if (this.s.phase === 'warmup') this.s.phase = 'work';
    this.go(this.s.plan.exercises.length - 1);
  },
  removeCurrent() {
    const s = this.s;
    s.plan.exercises.splice(s.idx, 1);
    const logged = {};
    for (const k of Object.keys(s.logged)) {
      const i = +k;
      if (i < s.idx) logged[i] = s.logged[k];
      else if (i > s.idx) logged[i - 1] = s.logged[k];
    }
    s.logged = logged;
    this.go(Math.min(s.idx, s.plan.exercises.length - 1));
  },
  /** End the session and save whatever was logged. */
  finish() {
    const s = this.s;
    const entries = s.plan.exercises
      .map((e, i) => ({ exercise: e.name, unit: e.unit || 'reps', sets: this.setsFor(i) }))
      .filter((e) => e.sets.length);
    Store.setActive(null);
    this.close();
    if (entries.length) {
      Store.put('sessions', s.id, {
        id: s.id, date: localDate(s.startedAt), startedAt: s.startedAt, endedAt: new Date().toISOString(),
        planName: s.plan.name, templateId: s.plan.templateId || null, entries, source: 'session',
      });
    } else {
      Store.emit();
    }
    toast(entries.length ? 'Session saved' : 'Session ended, nothing logged');
    showView('today');
  },
  /** End from the middle of a workout: ask first if planned sets are still open. */
  endEarly() {
    const s = this.s;
    const open = s.plan.exercises.some((e, i) => this.setsFor(i).length < e.sets);
    const any = Object.values(s.logged).some((x) => x.length);
    if (open && any && !confirm('End the session now? The sets you logged are saved.')) return;
    this.finish();
  },

  /* ---- drawing ---- */
  render() {
    const s = this.s;
    if (!s) return;
    const box = $('#session-in');
    const on = (id, fn) => { const el = $(id, box); if (el) el.onclick = fn; };
    const head = (name) => `<div class="stitle"><span class="name">${esc(name)}</span><span class="elapsed" id="s-elapsed">0:00</span></div>`;

    if (s.phase === 'warmup') {
      const warm = warmups(Store.settings);
      const m = warm[s.warmIdx] || warm[warm.length - 1];
      const next = warm[s.warmIdx + 1];
      box.innerHTML = `${head('Warm-up')}
        <div class="dots">${warm.map((_, i) => `<span class="${i < s.warmIdx ? 'done' : i === s.warmIdx ? 'cur' : ''}"></span>`).join('')}</div>
        <div class="ring"><svg viewBox="0 0 220 220" aria-hidden="true"><circle class="bg" cx="110" cy="110" r="100"/><circle class="fg" id="warm-fg" cx="110" cy="110" r="100" stroke-dasharray="${RING}" stroke-dashoffset="0"/></svg><div class="c"><div class="clock" id="warm-clock">${mmss(Store.settings.warmS)}</div></div></div>
        <div class="movename">${esc(m.name)}</div><div class="upnext">${esc(m.cue)}</div>
        <div class="upnext small">${next ? 'Next: ' + esc(next.name) : 'Then: ' + esc(s.plan.exercises[0]?.name || 'your first exercise')}</div>
        <div class="exnav"><button class="btn" id="w-next">Next move</button><button class="btn primary" id="w-skip">Skip to workout</button></div>
        <div class="upnext small">Plan: <b>${esc(s.plan.name)}</b> · ${s.plan.exercises.length ? s.plan.exercises.map((e) => esc(e.name)).join(' · ') : 'add exercises as you go'}</div>
        <button class="btn ghost danger full" id="s-end">End session</button>`;
      on('#w-next', () => this.warmNext());
      on('#w-skip', () => this.skipWarm());
      on('#s-end', () => this.finish());
      this.onTick();
      return;
    }

    const ex = this.cur();
    if (!ex) {
      box.innerHTML = `${head(s.plan.name)}
        <div class="card"><h2>What are you doing first?</h2><div class="small muted">Pick from the library. Reps and weight default to your last time.</div><button class="btn primary full" style="margin-top:10px" id="s-add">Add exercise</button></div>
        <button class="btn ghost danger full" id="s-end">End session</button>`;
      on('#s-add', () => Picker.open((n) => this.addExercise(n)));
      on('#s-end', () => this.finish());
      this.onTick();
      return;
    }

    if (s.reps == null || s.weight == null) {
      const d = this.defaults();
      if (s.reps == null) s.reps = d.reps;
      if (s.weight == null) s.weight = d.weight;
    }
    const eq = exEq(ex);
    const weighted = isWeightedEq(eq);
    const secs = ex.unit === 's';
    const done = this.setsFor(s.idx);
    const hist = lastSetsOf(Store.data, ex.name);
    const allDone = done.length >= ex.sets;
    const isLast = s.idx === s.plan.exercises.length - 1;
    const last = hist.length ? ` · last time ${hist.map((x) => x.reps).join('/')}${hist[0].weightLb ? ' @ ' + hist[0].weightLb : ''}` : '';
    box.innerHTML = `${head(s.plan.name)}
      <div class="dots">${s.plan.exercises.map((e, i) => `<span class="${this.setsFor(i).length >= e.sets ? 'done' : i === s.idx ? 'cur' : ''}"></span>`).join('')}</div>
      <div><div class="eyebrow" style="text-align:center">Exercise ${s.idx + 1} of ${s.plan.exercises.length}${ex.note ? ' · ' + esc(ex.note) : ''}</div><div class="movename">${esc(ex.name)}</div>
      <div class="upnext">Target ${ex.sets} × ${ex.reps}${secs ? ' s' : ''}${ex.weightLb ? ' @ ' + ex.weightLb + ' lb' : ''}${last}</div></div>
      <div class="setdots">${Array.from({ length: Math.max(ex.sets, done.length) }, (_, i) => `<span class="${i < done.length ? 'done' : i === done.length ? 'cur' : ''}">${i + 1}</span>`).join('')}</div>
      <div class="stepper"><button id="r-minus" aria-label="${secs ? 'Fewer seconds' : 'Fewer reps'}">−</button><div class="val"><div class="n">${s.reps}</div><div class="l">${secs ? 'seconds' : 'reps'}</div></div><button id="r-plus" aria-label="${secs ? 'More seconds' : 'More reps'}">+</button></div>
      ${weighted ? `<div class="stepper"><button id="w-minus" aria-label="Lighter">−</button><div class="val"><div class="n">${s.weight ?? 0}</div><div class="l">${eq === 'db1' ? 'lb, one dumbbell' : 'lb per dumbbell'}</div></div><button id="w-plus" aria-label="Heavier">+</button></div><div class="loadout">${esc(loadoutText(Store.settings, eq, s.weight))}</div>` : ''}
      <button class="logbtn" id="log-set">${allDone ? 'Log extra set' : 'Log set ' + (done.length + 1)}</button>
      ${done.length ? `<div class="prevsets">${done.map((x, i) => `<span>${i + 1}: ${x.reps}${secs ? 's' : ''}${x.weightLb ? ' @' + x.weightLb : ''}</span>`).join('')}</div>` : ''}
      <div class="exnav"><button class="btn" id="ex-prev" ${s.idx === 0 ? 'disabled' : ''}>Prev</button>${isLast ? `<button class="btn ${allDone ? 'primary' : ''}" id="s-finish">Finish</button>` : `<button class="btn ${allDone ? 'primary' : ''}" id="ex-next">Next exercise</button>`}</div>
      <div class="row nowrap"><button class="btn sm ghost" id="s-add">Add exercise</button><button class="btn sm ghost" id="ex-skip">Remove</button><button class="btn sm ghost danger push" id="s-end">End</button></div>`;
    const step = secs ? 5 : 1;
    on('#r-minus', () => { s.reps = Math.max(0, s.reps - step); this.render(); });
    on('#r-plus', () => { s.reps += step; this.render(); });
    on('#w-minus', () => this.stepWeight(-1));
    on('#w-plus', () => this.stepWeight(1));
    on('#log-set', () => this.logSet());
    on('#ex-prev', () => this.go(s.idx - 1));
    on('#ex-next', () => this.go(s.idx + 1));
    on('#s-finish', () => (allDone ? this.finish() : this.endEarly()));
    on('#s-add', () => Picker.open((n) => this.addExercise(n)));
    on('#ex-skip', () => this.removeCurrent());
    on('#s-end', () => this.endEarly());
    this.onTick();
  },
};

/* ---- exercise picker (bottom sheet) ---- */
export const Picker = {
  cb: null,
  open(cb) {
    this.cb = cb;
    $('#picker').classList.add('open');
    $('#picker-search').value = '';
    this.list('');
  },
  close() { $('#picker').classList.remove('open'); },
  list(q) {
    const n = norm(q);
    const rows = availableEx(Store.settings).filter((e) => !n || norm(e.name).includes(n) || e.group.includes(n) || norm(EQ_NAMES[e.eq]).includes(n));
    const custom = q.trim() && !rows.length ? `<div class="item" data-n="${esc(q.trim())}" tabindex="0" role="button"><span class="t">Add “${esc(q.trim())}”</span><span class="d">custom</span></div>` : '';
    $('#picker-list').innerHTML = rows.map((e) => `<div class="item" data-n="${esc(e.name)}" tabindex="0" role="button"><span class="t">${esc(e.name)}</span><span class="d">${EQ_NAMES[e.eq]} · ${e.group}</span></div>`).join('') + custom;
    for (const el of $$('#picker-list .item')) {
      const pick = () => { this.close(); this.cb?.(el.dataset.n); };
      el.onclick = pick;
      el.onkeydown = (e) => { if (e.key === 'Enter') pick(); };
    }
  },
};

export function initSession() {
  $('#rest-skip').onclick = () => Session.endRest(false);
  $('#rest-plus').onclick = () => Session.addRest(30);
  $('#picker-close').onclick = () => Picker.close();
  $('#picker-search').addEventListener('input', (e) => Picker.list(e.target.value));
  $('#picker').addEventListener('click', (e) => { if (e.target.id === 'picker') Picker.close(); });
}
