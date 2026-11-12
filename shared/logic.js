// Pure workout logic shared by the browser and the server: exercise lookup,
// plate math, the quick-log parser, plan rotation, stats, and document cleaning.
// Nothing in here touches the DOM, the network or the clock unless a date is passed in.

import { EX, ALIASES, WARMUP, BUILTIN_TEMPLATES, BUILTIN_GROUPS, DEFAULT_SETTINGS, PLATE_SIZES } from './library.js';

/* ---------- small utilities ---------- */
export const pad = (n) => String(n).padStart(2, '0');
export const r1 = (n) => Math.round(n * 10) / 10;
export const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const mmss = (s) => {
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${pad(t % 60)}`;
};
/** Local calendar date (YYYY-MM-DD) in the runtime's time zone. */
export const localDate = (d) => {
  const x = d ? new Date(d) : new Date();
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
};
/** Shift a YYYY-MM-DD date by n days. */
export const dateShift = (iso, n) => {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const str = (v, max) => String(v ?? '').slice(0, max);
const clampInt = (v, lo, hi, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
const posNum = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/* ---------- exercise lookup ---------- */
const EQ_KEYS = ['body', 'db', 'db1', 'bar', 'ball'];
const BY_NORM = new Map(EX.map((e) => [norm(e.name), e]));
const BY_NORM_NO_DB = new Map(EX.filter((e) => /^db /i.test(e.name)).map((e) => [norm(e.name.replace(/^db /i, '')), e]));
const BY_NAME = new Map(EX.map((e) => [e.name, e]));

/**
 * Find a library exercise by name. Exact names, aliases ("pullups", "rdl") and
 * names without the "DB " prefix always match; with `fuzzy` (the default, meant
 * for typed input) a partial name such as "goblet" also matches.
 */
export function findEx(name, { fuzzy = true } = {}) {
  const n = norm(name);
  if (!n) return null;
  if (ALIASES[n]) return BY_NAME.get(ALIASES[n]);
  const exact = BY_NORM.get(n) || BY_NORM_NO_DB.get(n) || BY_NORM.get(n.replace(/s$/, ''));
  if (exact || !fuzzy || n.length < 4) return exact || null;
  return EX.find((e) => norm(e.name).includes(n) || n.includes(norm(e.name))) || null;
}
/** Equipment key for a planned exercise: library value first, else what the plan says, else bodyweight. */
export function exEq(nameOrEx) {
  const e = typeof nameOrEx === 'string' ? { name: nameOrEx } : nameOrEx || {};
  const lib = findEx(e.name, { fuzzy: false });
  if (lib) return lib.eq;
  if (EQ_KEYS.includes(e.eq)) return e.eq;
  return findEx(e.name)?.eq || 'body';
}
export const isWeightedEq = (eq) => eq === 'db' || eq === 'db1';
export function exUnit(name, given) {
  return given || findEx(name)?.unit || 'reps';
}
export function haveEq(settings, eq) {
  if (eq === 'body') return true;
  const inv = settings?.equipment || {};
  return inv[eq === 'db1' ? 'db' : eq] !== false;
}
export const availableEx = (settings) => EX.filter((e) => haveEq(settings, e.eq));
export const warmups = (settings) => WARMUP.filter((w) => !w.eq || haveEq(settings, w.eq));

/* ---------- plate math ---------- */
/**
 * Every weight (lb) one dumbbell can be loaded to.
 * mode 'db': both dumbbells loaded the same (each step uses 4 plates of a size);
 * mode 'db1': a single dumbbell (2 plates of a size per step).
 * Returns [{lb, desc}] ascending, where desc lists the plates on one side.
 */
export function achievable(settings, mode) {
  const div = mode === 'db1' ? 2 : 4;
  const plates = Object.entries(settings?.plates || {})
    .map(([lb, c]) => ({ lb: +lb, count: +c || 0 }))
    .filter((p) => p.lb > 0)
    .sort((a, b) => b.lb - a.lb);
  const handle = +settings?.handleLb || 0;
  const res = new Map();
  (function rec(i, perSide, desc) {
    if (i === plates.length) {
      const w = r1(handle + 2 * perSide);
      if (!res.has(w)) res.set(w, desc);
      return;
    }
    const max = Math.floor(plates[i].count / div);
    for (let n = 0; n <= max; n++) rec(i + 1, perSide + n * plates[i].lb, n ? [...desc, ...Array(n).fill(plates[i].lb)] : desc);
  })(0, 0, []);
  return [...res.entries()].sort((a, b) => a[0] - b[0]).map(([lb, desc]) => ({ lb, desc }));
}
export function nearest(list, lb) {
  if (!list.length) return null;
  return list.reduce((b, x) => (Math.abs(x.lb - lb) < Math.abs(b.lb - lb) ? x : b));
}
/** "per side: 4.5 + 2.5" for the closest buildable weight, or '' when not a dumbbell move. */
export function loadoutText(settings, eq, lb) {
  if (!isWeightedEq(eq) || !lb) return '';
  const n = nearest(achievable(settings, eq), lb);
  if (!n) return '';
  return n.desc.length ? `per side: ${n.desc.join(' + ')}` : 'empty handle';
}
/** Next heavier (dir 1) or lighter (dir -1) buildable weight. */
export function stepWeight(list, cur, dir) {
  const c = +cur || 0;
  if (!list.length) return r1(Math.max(0, c + dir * 2.5));
  if (dir > 0) return (list.find((w) => w.lb > c + 1e-9) || list[list.length - 1]).lb;
  const lower = list.filter((w) => w.lb < c - 1e-9);
  return (lower.length ? lower[lower.length - 1] : list[0]).lb;
}

/* ---------- quick-log parser ---------- */
// "pull-ups 5,4,3" | "goblet squat 3x10 @22.5" | "plank 45s" | "dead hang 3x40s" | "pushups 12 10 8" | "... rest 60"
export function parseLine(line) {
  let s = String(line || '').trim().replace(/^(log|logged|did|i did)\s+/i, '');
  if (!s) return null;
  let weight = null, rest = null, unit = null;
  s = s.replace(/rest\s*(\d+)\s*s?/i, (m, v) => { rest = +v; return ''; });
  s = s.replace(/@\s*(\d+(?:\.\d+)?)\s*(?:lbs?)?/i, (m, v) => { weight = +v; return ''; });
  s = s.replace(/(\d+(?:\.\d+)?)\s*lbs?\b/i, (m, v) => { weight = +v; return ''; });
  s = s.trim();
  let sets = null;
  let m = s.match(/(\d+)\s*[x×]\s*(\d+)\s*(s|sec|secs|seconds)?\b/i);
  if (m) {
    sets = Array(Math.min(20, +m[1])).fill(+m[2]);
    if (m[3]) unit = 's';
    s = s.replace(m[0], '');
  } else if ((m = s.match(/((?:\d+\s*(?:s|sec)?\s*[,\/ ]\s*)+\d+\s*(?:s|sec)?)\s*$/i))) {
    sets = m[1].split(/[,\/ ]+/).filter(Boolean).map((x) => parseInt(x, 10)).filter(Number.isFinite);
    if (/s/i.test(m[1])) unit = 's';
    s = s.replace(m[0], '');
  } else if ((m = s.match(/(\d+)\s*(s|sec|secs|seconds)\b/i))) {
    sets = [+m[1]];
    unit = 's';
    s = s.replace(m[0], '');
  } else if ((m = s.match(/(\d+)\s*(reps?)?\s*$/i))) {
    sets = [+m[1]];
    s = s.replace(m[0], '');
  }
  if (!sets || !sets.length) return null;
  const rawName = s.replace(/[:\-–,\s]+$/, '').trim();
  if (!rawName || !/[a-z]/i.test(rawName)) return null;
  const ex = findEx(rawName);
  const name = ex ? ex.name : rawName.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 60);
  return { name, sets, weightLb: weight, restS: rest, unit: exUnit(name, unit) };
}
/** Split free text into log lines ("a 3x10; b 5,4,3 and c 30s"). Unreadable parts come back as null. */
export function parseEntries(text) {
  return String(text || '').split(/[;\n]|\band\b/i).map((x) => x.trim()).filter(Boolean).map(parseLine);
}
export function parseTemplateBody(text) {
  return String(text || '').split('\n').map(parseLine).filter(Boolean).map((p) => {
    const e = { name: p.name, sets: p.sets.length, reps: p.sets[0] };
    if (p.weightLb) e.weightLb = p.weightLb;
    if (p.restS) e.rest = p.restS;
    if (p.unit === 's') e.unit = 's';
    return e;
  });
}
export const exerciseLine = (e) =>
  `${e.name} ${e.sets}x${e.reps}${e.unit === 's' ? 's' : ''}${e.weightLb ? ' @' + e.weightLb : ''}${e.rest ? ' rest ' + e.rest : ''}`;
export const templateToText = (t) => t.exercises.map(exerciseLine).join('\n');

/* ---------- templates, groups, rotation ---------- */
export function allTemplates(data) {
  const user = Object.values(data.templates || {});
  const hidden = new Set(user.filter((t) => t.overrides).map((t) => t.overrides));
  return [...BUILTIN_TEMPLATES.filter((t) => !hidden.has(t.id)), ...user];
}
export const templateById = (data, id) => allTemplates(data).find((t) => t.id === id);
export const UNGROUPED = 'My plans';
/** Plan groups (rotations): built-in groups plus any group a saved template names. */
export function groupsOf(data) {
  const templates = allTemplates(data);
  const byId = new Map(templates.map((t) => [t.id, t]));
  const override = new Map(templates.filter((t) => t.overrides).map((t) => [t.overrides, t]));
  const byName = new Map();
  for (const g of BUILTIN_GROUPS) {
    // an edited built-in keeps its slot in the rotation as long as it stays in the group
    const ids = g.templateIds.map((id) => {
      const o = override.get(id);
      return o && (o.group || UNGROUPED) === g.name ? o.id : id;
    });
    byName.set(g.name, { id: g.id, name: g.name, templateIds: ids });
  }
  for (const t of templates) {
    const name = t.group || UNGROUPED;
    if (!byName.has(name)) byName.set(name, { id: 'auto-' + norm(name), name, templateIds: [] });
    const g = byName.get(name);
    if (!g.templateIds.includes(t.id)) g.templateIds.push(t.id);
  }
  return [...byName.values()]
    .map((g) => ({ ...g, templateIds: g.templateIds.filter((id) => byId.has(id)) }))
    .filter((g) => g.templateIds.length);
}
/** The plan the Start button offers: the one after the last plan started, within its group. */
export function nextPlan(data) {
  const last = data.settings?.lastPlanId;
  if (last) {
    const g = groupsOf(data).find((g) => g.templateIds.includes(last));
    if (g) return templateById(data, g.templateIds[(g.templateIds.indexOf(last) + 1) % g.templateIds.length]);
  }
  return templateById(data, 'b-fba') || allTemplates(data)[0] || null;
}
/** Fill in unit and rest, and snap a dumbbell weight to one the plates can actually build. */
function withDefaults(e, settings) {
  const out = {
    ...e,
    unit: exUnit(e.name, e.unit),
    rest: e.rest || findEx(e.name, { fuzzy: false })?.rest || settings?.restS || DEFAULT_SETTINGS.restS,
  };
  const eq = exEq(e);
  if (e.weightLb && isWeightedEq(eq)) out.weightLb = nearest(achievable(settings, eq), e.weightLb)?.lb ?? e.weightLb;
  return out;
}
export const planFromTemplate = (t, settings) => ({ name: t.name, templateId: t.id, exercises: t.exercises.map((e) => withDefaults(e, settings)) });
/** A runnable copy of a generated or proposed plan. */
export const runnablePlan = (plan, settings) => ({ name: plan.name, exercises: plan.exercises.map((e) => withDefaults(e, settings)) });

/* ---------- AI plan normalisation ---------- */
export const EQ_LABELS = { body: 'bodyweight', db: 'pair of dumbbells', db1: 'single dumbbell', bar: 'pull-up bar', ball: 'yoga ball' };
const EQ_FROM_LABEL = Object.fromEntries(Object.entries(EQ_LABELS).map(([k, v]) => [v, k]));
/** Equipment labels the AI may use, given what is switched on in Gear. */
export const availableEqLabels = (settings) => EQ_KEYS.filter((k) => haveEq(settings, k)).map((k) => EQ_LABELS[k]);

/**
 * Turn a model-written plan into a clean one: canonical exercise names, weights
 * snapped to what the plates can build, and anything needing equipment that is
 * not switched on removed. Returns {plan, dropped}.
 */
export function normalizePlan(p, settings) {
  const exercises = [];
  const dropped = [];
  for (const e of Array.isArray(p?.exercises) ? p.exercises : []) {
    const raw = str(e?.name, 60).trim();
    if (!raw) continue;
    const lib = findEx(raw, { fuzzy: false });
    const name = lib ? lib.name : raw;
    const eq = lib ? lib.eq : EQ_FROM_LABEL[e.equipment] || (EQ_KEYS.includes(e.eq) ? e.eq : 'body');
    if (!haveEq(settings, eq)) { dropped.push(name); continue; }
    const out = {
      name,
      sets: clampInt(e.sets, 1, 10, 3),
      reps: clampInt(e.reps, 1, 600, 10),
      unit: e.unit === 's' || e.unit === 'seconds' ? 's' : lib?.unit || 'reps',
    };
    const w = posNum(e.weightLb ?? e.weight_lb);
    if (w && isWeightedEq(eq)) out.weightLb = nearest(achievable(settings, eq), w)?.lb || r1(w);
    const rest = clampInt(e.rest ?? e.restS, 0, 600, 0);
    if (rest) out.rest = rest;
    if (e.note) out.note = str(e.note, 140);
    if (!lib && eq !== 'body') out.eq = eq;
    exercises.push(out);
  }
  return { plan: { name: str(p?.name, 60).trim() || 'AI workout', notes: str(p?.notes, 300), exercises }, dropped };
}

/* ---------- sessions and stats ---------- */
export const sortedSessions = (data) =>
  Object.values(data.sessions || {})
    .filter((s) => s && s.date)
    .sort((a, b) => (b.startedAt || b.date).localeCompare(a.startedAt || a.date));
/** Sets from the most recent session that included this exercise. */
export function lastSetsOf(data, name) {
  for (const s of sortedSessions(data)) {
    const e = s.entries.find((e) => e.exercise === name);
    if (e && e.sets.length) return e.sets;
  }
  return [];
}
export function setsText(e) {
  const w = [...new Set(e.sets.map((x) => x.weightLb).filter(Boolean))];
  return `${e.sets.map((x) => x.reps).join('/')}${e.unit === 's' ? ' s' : ''}${w.length ? ' @ ' + w.join('-') + ' lb' : ''}`;
}
/** Sessions, sets and lb moved for the 7 days ending today. */
export function weekStats(data, today) {
  const days = Array.from({ length: 7 }, (_, i) => dateShift(today, i - 6));
  const by = Object.fromEntries(days.map((d) => [d, { sets: 0, vol: 0, sessions: 0 }]));
  for (const s of sortedSessions(data)) {
    const b = by[s.date];
    if (!b) continue;
    b.sessions++;
    for (const e of s.entries) for (const x of e.sets) {
      b.sets++;
      b.vol += (x.weightLb || 0) * (e.unit === 's' ? 0 : x.reps);
    }
  }
  const total = days.reduce((a, d) => ({ sets: a.sets + by[d].sets, vol: a.vol + by[d].vol, sessions: a.sessions + by[d].sessions }), { sets: 0, vol: 0, sessions: 0 });
  return { days, by, total };
}
/** Best set per exercise: heaviest weight first, then most reps (or seconds). */
export function bests(data) {
  const best = {};
  for (const s of sortedSessions(data)) for (const e of s.entries) for (const x of e.sets) {
    const b = best[e.exercise] || (best[e.exercise] = { unit: e.unit, w: 0, reps: 0, date: s.date });
    if ((x.weightLb || 0) * 1000 + x.reps > b.w * 1000 + b.reps) { b.w = x.weightLb || 0; b.reps = x.reps; b.date = s.date; }
  }
  return Object.entries(best).sort((a, b) => a[0].localeCompare(b[0])).map(([name, b]) => ({ name, ...b }));
}
/**
 * Add parsed sets to today's log: appended to today's most recent session if
 * there is one, otherwise a new "Logged" session. Returns the session to store.
 */
export function quickLogSession(data, parsed, { today, now, source = 'quick' }) {
  const existing = sortedSessions(data).find((s) => s.date === today);
  const sess = existing
    ? structuredClone(existing)
    : { id: uid(), date: today, startedAt: now, endedAt: now, planName: 'Logged', templateId: null, entries: [], source };
  let entry = sess.entries.find((e) => e.exercise === parsed.name);
  if (!entry) { entry = { exercise: parsed.name, unit: parsed.unit, sets: [] }; sess.entries.push(entry); }
  for (const v of parsed.sets) entry.sets.push({ reps: v, weightLb: parsed.weightLb || null, at: now });
  sess.endedAt = now;
  return sess;
}
export const quickLogSummary = (p) =>
  `${p.name}: ${p.sets.join(', ')}${p.unit === 's' ? ' s' : ''}${p.weightLb ? ' @ ' + p.weightLb + ' lb' : ''}`;

/* ---------- document cleaning (server writes and imports) ---------- */
export const validId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id);

export function cleanSession(d) {
  if (!d || typeof d !== 'object' || !validId(d.id) || !isDate(d.date) || !Array.isArray(d.entries)) return null;
  const entries = d.entries
    .filter((e) => e && typeof e === 'object' && e.exercise && Array.isArray(e.sets))
    .map((e) => ({
      exercise: str(e.exercise, 60),
      unit: e.unit === 's' ? 's' : 'reps',
      sets: e.sets
        .filter((x) => x && Number.isFinite(+x.reps))
        .slice(0, 100)
        .map((x) => ({ reps: Math.max(0, +x.reps), weightLb: posNum(x.weightLb), at: x.at ? str(x.at, 40) : null })),
    }))
    .filter((e) => e.sets.length);
  return {
    id: d.id,
    date: d.date,
    startedAt: d.startedAt ? str(d.startedAt, 40) : null,
    endedAt: d.endedAt ? str(d.endedAt, 40) : null,
    planName: str(d.planName, 60) || 'Logged',
    templateId: validId(d.templateId) ? d.templateId : null,
    entries,
    source: str(d.source, 20) || 'session',
  };
}
function cleanExercise(e) {
  if (!e || typeof e !== 'object' || !str(e.name, 60).trim()) return null;
  const out = { name: str(e.name, 60).trim(), sets: clampInt(e.sets, 1, 20, 3), reps: clampInt(e.reps, 1, 3600, 10) };
  if (e.unit === 's') out.unit = 's';
  if (posNum(e.weightLb)) out.weightLb = r1(+e.weightLb);
  if (posNum(e.rest)) out.rest = clampInt(e.rest, 1, 900, 60);
  if (e.note) out.note = str(e.note, 140);
  if (EQ_KEYS.includes(e.eq)) out.eq = e.eq;
  return out;
}
export function cleanTemplate(d) {
  if (!d || typeof d !== 'object' || !validId(d.id) || !Array.isArray(d.exercises)) return null;
  const name = str(d.name, 60).trim();
  const exercises = d.exercises.map(cleanExercise).filter(Boolean).slice(0, 40);
  if (!name || !exercises.length) return null;
  const out = { id: d.id, name, exercises, updatedAt: d.updatedAt ? str(d.updatedAt, 40) : null };
  if (str(d.group, 60).trim()) out.group = str(d.group, 60).trim();
  if (typeof d.overrides === 'string' && BUILTIN_TEMPLATES.some((t) => t.id === d.overrides)) out.overrides = d.overrides;
  return out;
}
/** Keep only known settings keys, coerced to the right types. Safe to merge over existing settings. */
export function cleanSettingsPatch(p) {
  const out = {};
  if (!p || typeof p !== 'object') return out;
  if (p.plates && typeof p.plates === 'object') {
    out.plates = {};
    for (const size of PLATE_SIZES) out.plates[size] = clampInt(p.plates[size], 0, 99, 0);
  }
  if (p.handleLb != null) out.handleLb = Math.min(50, Math.max(0, +p.handleLb || 0));
  if (p.restS != null) out.restS = clampInt(p.restS, 5, 900, DEFAULT_SETTINGS.restS);
  if (p.warmS != null) out.warmS = clampInt(p.warmS, 5, 600, DEFAULT_SETTINGS.warmS);
  if (p.goal != null) out.goal = str(p.goal, 500);
  if (p.equipment && typeof p.equipment === 'object') {
    out.equipment = {};
    for (const k of ['db', 'bar', 'ball']) if (k in p.equipment) out.equipment[k] = p.equipment[k] !== false;
  }
  if ('lastPlanId' in p) out.lastPlanId = validId(p.lastPlanId) ? p.lastPlanId : null;
  return out;
}
export function mergeSettings(base, patch) {
  const b = base || DEFAULT_SETTINGS;
  return { ...DEFAULT_SETTINGS, ...b, ...patch, equipment: { ...DEFAULT_SETTINGS.equipment, ...b.equipment, ...patch.equipment } };
}
/** An in-progress session: only checked for the shape the session screen relies on. */
export function cleanActive(d) {
  if (d == null) return null;
  if (typeof d !== 'object' || !validId(d.id) || !d.plan || !Array.isArray(d.plan.exercises)) return undefined;
  return d;
}
/**
 * Read an export (from this app, or from the original Loadout artifact) and
 * return the parts this app keeps: sessions, templates and workout settings.
 */
export function readExport(raw) {
  const out = { sessions: {}, templates: {}, settings: null };
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, d] of Object.entries(raw.sessions || {})) {
    const c = cleanSession({ ...d, id: d?.id || id });
    if (c && c.entries.length) out.sessions[c.id] = c;
  }
  for (const [id, d] of Object.entries(raw.templates || {})) {
    const c = cleanTemplate({ ...d, id: d?.id || id });
    if (c) out.templates[c.id] = c;
  }
  if (raw.settings && typeof raw.settings === 'object') out.settings = cleanSettingsPatch(raw.settings);
  return out;
}
