import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, BUILTIN_TEMPLATES } from '../shared/library.js';
import {
  findEx, exEq, parseLine, parseEntries, parseTemplateBody, templateToText, achievable, nearest, loadoutText, stepWeight,
  availableEx, warmups, allTemplates, groupsOf, nextPlan, normalizePlan, weekStats, bests, quickLogSession, lastSetsOf,
  cleanSession, cleanTemplate, cleanSettingsPatch, mergeSettings, readExport, dateShift, availableEqLabels, UNGROUPED,
} from '../shared/logic.js';

const S = DEFAULT_SETTINGS;

test('findEx: exact, alias, DB prefix, plural, fuzzy', () => {
  assert.equal(findEx('Pull-up').name, 'Pull-up');
  assert.equal(findEx('pullups').name, 'Pull-up');
  assert.equal(findEx('romanian deadlift').name, 'DB Romanian Deadlift');
  assert.equal(findEx('goblet squats').name, 'Goblet Squat');
  assert.equal(findEx('goblet').name, 'Goblet Squat');
  assert.equal(findEx('Archer Push-up', { fuzzy: false }), null);
  assert.equal(findEx('zzz'), null);
});

test('parseLine reads the documented formats', () => {
  assert.deepEqual(parseLine('pull-ups 5,4,3'), { name: 'Pull-up', sets: [5, 4, 3], weightLb: null, restS: null, unit: 'reps' });
  assert.deepEqual(parseLine('goblet squat 3x10 @22.5'), { name: 'Goblet Squat', sets: [10, 10, 10], weightLb: 22.5, restS: null, unit: 'reps' });
  assert.deepEqual(parseLine('plank 45s'), { name: 'Plank', sets: [45], weightLb: null, restS: null, unit: 's' });
  assert.deepEqual(parseLine('dead hang 3x40s'), { name: 'Dead Hang', sets: [40, 40, 40], weightLb: null, restS: null, unit: 's' });
  assert.deepEqual(parseLine('pushups 12 10 8'), { name: 'Push-up', sets: [12, 10, 8], weightLb: null, restS: null, unit: 'reps' });
  assert.deepEqual(parseLine('Goblet Squat 3x10 @22.5 rest 60'), { name: 'Goblet Squat', sets: [10, 10, 10], weightLb: 22.5, restS: 60, unit: 'reps' });
  assert.deepEqual(parseLine('did curls 3x10 11.5lb'), { name: 'DB Curl', sets: [10, 10, 10], weightLb: 11.5, restS: null, unit: 'reps' });
  assert.equal(parseLine('pushups 12').sets.length, 1);
  assert.equal(parseLine('Plank 3x45').unit, 's', 'timed library moves default to seconds');
  assert.equal(parseLine('sled push 4x20').name, 'Sled Push', 'unknown names are kept, title-cased');
  assert.equal(parseLine('how am I doing?'), null);
  assert.equal(parseLine('12'), null);
  assert.equal(parseLine(''), null);
});

test('parseEntries splits on ; newline and "and"', () => {
  const p = parseEntries('pull-ups 5,4,3 and push-ups 3x12; plank 45s');
  assert.deepEqual(p.map((x) => x.name), ['Pull-up', 'Push-up', 'Plank']);
  assert.equal(parseEntries('what should I do today').every(Boolean), false);
});

test('template text round-trips', () => {
  for (const t of BUILTIN_TEMPLATES) {
    const back = parseTemplateBody(templateToText(t));
    assert.deepEqual(back, t.exercises, t.name);
  }
});

test('achievable weights follow the plate inventory', () => {
  const both = achievable(S, 'db').map((w) => w.lb);
  const single = achievable(S, 'db1').map((w) => w.lb);
  assert.deepEqual(both, [1.5, 6.5, 8.5, 10.5, 13.5, 15.5, 17.5, 22.5]);
  assert.equal(single[0], 1.5);
  assert.equal(single.at(-1), 1.5 + 2 * (2 * 4.5 + 2 * 3.5 + 2 * 2.5));
  assert.ok(single.length > both.length);
  for (const t of BUILTIN_TEMPLATES) for (const e of t.exercises) if (e.weightLb) {
    assert.equal(nearest(achievable(S, exEq(e)), e.weightLb).lb, e.weightLb, `${t.name}: ${e.name}`);
  }
  assert.equal(loadoutText(S, 'db', 15.5), 'per side: 4.5 + 2.5');
  assert.equal(loadoutText(S, 'db', 1.5), 'empty handle');
  assert.equal(loadoutText(S, 'body', 10), '');
  assert.deepEqual(achievable({ plates: {}, handleLb: 2 }, 'db').map((w) => w.lb), [2]);
});

test('stepWeight walks the buildable weights', () => {
  const list = achievable(S, 'db');
  assert.equal(stepWeight(list, 10.5, 1), 13.5);
  assert.equal(stepWeight(list, 10.5, -1), 8.5);
  assert.equal(stepWeight(list, 12, 1), 13.5);
  assert.equal(stepWeight(list, 12, -1), 10.5);
  assert.equal(stepWeight(list, 22.5, 1), 22.5);
  assert.equal(stepWeight(list, 1.5, -1), 1.5);
  assert.equal(stepWeight(list, null, 1), 1.5);
  assert.equal(stepWeight([], 5, 1), 7.5);
});

test('equipment switches scope exercises and warm-ups', () => {
  const none = { ...S, equipment: { db: false, bar: false, ball: false } };
  assert.ok(availableEx(none).every((e) => e.eq === 'body'));
  assert.ok(warmups(none).every((w) => !w.eq));
  assert.deepEqual(availableEqLabels(none), ['bodyweight']);
  assert.equal(availableEqLabels(S).length, 5);
  const noBar = { ...S, equipment: { db: true, bar: false, ball: true } };
  assert.ok(!availableEx(noBar).some((e) => e.name === 'Pull-up'));
  assert.ok(availableEx(noBar).some((e) => e.name === 'Goblet Squat'));
});

test('normalizePlan canonicalises, snaps weights and drops unavailable equipment', () => {
  const raw = { name: 'Test', notes: 'why', exercises: [
    { name: 'goblet squats', equipment: 'single dumbbell', sets: 3, reps: 10, unit: 'reps', weightLb: 21, rest: 60 },
    { name: 'Pull-up', equipment: 'pull-up bar', sets: 3, reps: 5, weightLb: 10 },
    { name: 'Plank', equipment: 'bodyweight', sets: 2, reps: 40, unit: 'reps' },
    { name: 'Archer Push-up', equipment: 'bodyweight', sets: 99, reps: 8 },
    { name: 'DB Hammer Curl', equipment: 'pair of dumbbells', sets: 3, reps: 10, weightLb: 12 },
    { name: '', sets: 1, reps: 1 },
  ] };
  const { plan, dropped } = normalizePlan(raw, S);
  assert.deepEqual(dropped, []);
  assert.deepEqual(plan.exercises, [
    { name: 'Goblet Squat', sets: 3, reps: 10, unit: 'reps', weightLb: 20.5, rest: 60 },
    { name: 'Pull-up', sets: 3, reps: 5, unit: 'reps' },
    { name: 'Plank', sets: 2, reps: 40, unit: 's' },
    { name: 'Archer Push-up', sets: 10, reps: 8, unit: 'reps' },
    { name: 'DB Hammer Curl', sets: 3, reps: 10, unit: 'reps', weightLb: 10.5, eq: 'db' },
  ]);
  const noGear = { ...S, equipment: { db: false, bar: false, ball: false } };
  const r = normalizePlan(raw, noGear);
  assert.deepEqual(r.dropped, ['Goblet Squat', 'Pull-up', 'DB Hammer Curl']);
  assert.deepEqual(r.plan.exercises.map((e) => e.name), ['Plank', 'Archer Push-up']);
  assert.equal(normalizePlan({}, S).plan.name, 'AI workout');
});

test('groups, overrides and rotation', () => {
  const data = { templates: {}, sessions: {}, settings: { ...S } };
  assert.equal(nextPlan(data).id, 'b-fba');
  data.settings.lastPlanId = 'b-fba';
  assert.equal(nextPlan(data).id, 'b-fbb');
  data.settings.lastPlanId = 'b-legs';
  assert.equal(nextPlan(data).id, 'b-push');
  // editing a built-in keeps its place in the rotation
  data.templates.u1 = { id: 'u1', name: 'Full Body B', group: 'Full Body A / B', overrides: 'b-fbb', exercises: [{ name: 'Push-up', sets: 1, reps: 1 }] };
  data.settings.lastPlanId = 'b-fba';
  assert.equal(nextPlan(data).id, 'u1');
  assert.ok(!allTemplates(data).some((t) => t.id === 'b-fbb'));
  // ungrouped and new-group templates still show up
  data.templates.u2 = { id: 'u2', name: 'Loose', exercises: [{ name: 'Push-up', sets: 1, reps: 1 }] };
  data.templates.u3 = { id: 'u3', name: 'AI one', group: 'AI generated', exercises: [{ name: 'Push-up', sets: 1, reps: 1 }] };
  const groups = groupsOf(data);
  assert.deepEqual(groups.find((g) => g.name === UNGROUPED).templateIds, ['u2']);
  assert.deepEqual(groups.find((g) => g.name === 'AI generated').templateIds, ['u3']);
  assert.deepEqual(groups.find((g) => g.name === 'Full Body A / B').templateIds, ['b-fba', 'u1']);
  data.settings.lastPlanId = 'gone';
  assert.equal(nextPlan(data).id, 'b-fba');
});

test('quick log appends to today, stats and bests add up', () => {
  const data = { sessions: {}, templates: {}, settings: { ...S } };
  const today = '2026-11-12';
  let s = quickLogSession(data, parseLine('goblet squat 3x10 @22.5'), { today, now: '2026-11-12T10:00:00.000Z' });
  data.sessions[s.id] = s;
  s = quickLogSession(data, parseLine('goblet squat 12 @22.5'), { today, now: '2026-11-12T10:05:00.000Z' });
  data.sessions[s.id] = s;
  s = quickLogSession(data, parseLine('plank 45s'), { today, now: '2026-11-12T10:06:00.000Z' });
  data.sessions[s.id] = s;
  assert.equal(Object.keys(data.sessions).length, 1);
  assert.equal(s.entries.length, 2);
  assert.equal(s.entries[0].sets.length, 4);
  const old = quickLogSession({ sessions: {} }, parseLine('pull-ups 5,4'), { today: dateShift(today, -7), now: '2026-11-05T10:00:00.000Z' });
  data.sessions[old.id] = old;
  const w = weekStats(data, today);
  assert.equal(w.days.length, 7);
  assert.equal(w.days[6], today);
  assert.deepEqual(w.total, { sets: 5, vol: 22.5 * 42, sessions: 1 });
  const b = bests(data);
  assert.deepEqual(b.find((x) => x.name === 'Goblet Squat'), { name: 'Goblet Squat', unit: 'reps', w: 22.5, reps: 12, date: today });
  assert.equal(b.find((x) => x.name === 'Pull-up').reps, 5);
  assert.equal(lastSetsOf(data, 'Goblet Squat').length, 4);
  assert.deepEqual(lastSetsOf(data, 'Nope'), []);
});

test('document cleaning rejects junk and keeps the shape', () => {
  assert.equal(cleanSession({ id: 'a', date: 'nope', entries: [] }), null);
  assert.equal(cleanSession({ id: '../x', date: '2026-01-01', entries: [] }), null);
  const c = cleanSession({ id: 'a1', date: '2026-01-01', planName: 'X', entries: [{ exercise: 'Push-up', unit: 'reps', sets: [{ reps: '12', weightLb: 0 }, { reps: 'x' }] }, { exercise: 'Empty', sets: [] }], extra: 1 });
  assert.deepEqual(c.entries, [{ exercise: 'Push-up', unit: 'reps', sets: [{ reps: 12, weightLb: null, at: null }] }]);
  assert.equal(c.extra, undefined);
  assert.equal(cleanTemplate({ id: 't', name: '', exercises: [{ name: 'a', sets: 1, reps: 1 }] }), null);
  const t = cleanTemplate({ id: 't', name: 'T', group: ' G ', overrides: 'b-fba', exercises: [{ name: 'Push-up', sets: 3, reps: 10, unit: 's', weightLb: 5, rest: 30, eq: 'db', junk: 1 }, null] });
  assert.deepEqual(t.exercises, [{ name: 'Push-up', sets: 3, reps: 10, unit: 's', weightLb: 5, rest: 30, eq: 'db' }]);
  assert.equal(t.group, 'G');
  assert.equal(t.overrides, 'b-fba');
  assert.deepEqual(cleanSettingsPatch({ plates: { 4.5: '6', 9: 3 }, restS: 2, goal: 'x', equipment: { bar: false, laser: true }, fuel: { a: 1 }, lastPlanId: '??' }),
    { plates: { 4.5: 6, 3.5: 0, 2.5: 0 }, restS: 5, goal: 'x', equipment: { bar: false }, lastPlanId: null });
  const m = mergeSettings({ ...S, goal: 'old' }, { equipment: { bar: false } });
  assert.deepEqual(m.equipment, { db: true, bar: false, ball: true });
  assert.equal(m.goal, 'old');
});

test('readExport keeps workouts and drops Fuel data from an artifact export', () => {
  const out = readExport({
    sessions: { s1: { id: 's1', date: '2026-10-01', planName: 'Full Body A', entries: [{ exercise: 'Plank', unit: 's', sets: [{ reps: 30, weightLb: null, at: 'x' }] }] }, bad: { date: 'x' } },
    templates: { t1: { id: 't1', name: 'Mine', exercises: [{ name: 'Push-up', sets: 3, reps: 10 }] } },
    meals: { m1: { kcal: 500 } }, days: {}, savedMeals: {}, activity: {}, notes: {},
    settings: { goal: '5 pull-ups', plates: { 4.5: 4, 3.5: 4, 2.5: 4 }, fuel: { kcalTarget: 2000 }, rotation: {} },
  });
  assert.deepEqual(Object.keys(out.sessions), ['s1']);
  assert.deepEqual(Object.keys(out.templates), ['t1']);
  assert.equal(out.settings.goal, '5 pull-ups');
  assert.equal(out.settings.fuel, undefined);
  assert.equal(out.meals, undefined);
});
