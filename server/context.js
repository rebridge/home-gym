// What the AI coach is told about the user: equipment on hand, the weights the
// dumbbells can actually be loaded to, the exercise library, goal, saved plans
// and recent training. Built fresh for each request from the stored data.

import { EX, EQUIPMENT, EQ_NAMES } from '../shared/library.js';
import { haveEq, exEq, achievable, availableEx, allTemplates, sortedSessions, exerciseLine } from '../shared/logic.js';

function gearList(st) {
  const gear = [];
  if (haveEq(st, 'db')) {
    const plates = Object.entries(st.plates).filter(([, c]) => +c > 0).map(([lb, c]) => `${c}×${lb} lb`).join(', ') || 'none';
    gear.push(`a pair of adjustable dumbbells (plates: ${plates}; each handle ${st.handleLb} lb; one loaded dumbbell also works held like a kettlebell)`);
  }
  if (haveEq(st, 'bar')) gear.push('a doorway pull-up bar');
  if (haveEq(st, 'ball')) gear.push('a yoga / stability ball');
  gear.push('bodyweight and a sturdy chair');
  return gear;
}

function libraryText(st) {
  const groups = {};
  for (const e of availableEx(st)) (groups[EQ_NAMES[e.eq]] ||= []).push(e.name + (e.unit === 's' ? ' (seconds)' : ''));
  return Object.entries(groups).map(([eq, names]) => `- ${eq}: ${names.join(', ')}`).join('\n');
}

function historyText(data, limit) {
  const lines = sortedSessions(data).slice(0, limit).map((s) => `${s.date} ${s.planName}: ` + s.entries.map((e) => {
    const w = [...new Set(e.sets.map((x) => x.weightLb).filter(Boolean))];
    return `${e.exercise} ${e.sets.map((x) => x.reps).join('/')}${e.unit === 's' ? 's' : ''}${w.length ? ' @' + w.join('-') + 'lb' : ''}`;
  }).join('; '));
  return lines.join('\n') || '(no sessions logged yet)';
}

export function coachContext(data, today) {
  const st = data.settings;
  const off = EQUIPMENT.filter((q) => !haveEq(st, q.key)).map((q) => q.label.toLowerCase());
  const weights = haveEq(st, 'db')
    ? `WEIGHTS THE DUMBBELLS CAN BE LOADED TO (lb per dumbbell). Pair, both loaded the same: ${achievable(st, 'db').map((w) => w.lb).join(', ')}. Single dumbbell: ${achievable(st, 'db1').map((w) => w.lb).join(', ')}. Only prescribe weights from these lists.`
    : 'There are no dumbbells: progress with harder bodyweight variations, more reps or slower tempo instead of load.';
  // Saved plans, minus any exercise that needs equipment which is switched off.
  const templates = allTemplates(data)
    .map((t) => ({ t, usable: t.exercises.filter((e) => haveEq(st, exEq(e))) }))
    .filter((x) => x.usable.length)
    .map(({ t, usable }) => `- ${t.name}${t.group ? ' [' + t.group + ']' : ''}: ${usable.map(exerciseLine).join(', ')}`)
    .join('\n');
  return `You are the coach inside Loadout, a home workout tracker used by one person training at home. Be concise, practical and encouraging without fluff. Today is ${today}.

EQUIPMENT ON HAND: ${gearList(st).join('; ')}.
This is everything there is. There is no bench, barbell, rack, machine, cable or resistance band${off.length ? `, and right now also no ${off.join(', no ')}` : ''}, so every exercise you prescribe must be doable with only the equipment on hand or with bodyweight alone.
${weights}

EXERCISE LIBRARY (${availableEx(st).length} of ${EX.length} exercises fit the equipment on hand). Use these exact names whenever one fits; an exercise outside the library is fine only if it needs nothing beyond the equipment on hand:
${libraryText(st)}

GOAL: ${st.goal || 'not stated'}.

SAVED PLANS:
${templates}

RECENT SESSIONS (newest first; reps per set, "s" means seconds, @ is lb per dumbbell):
${historyText(data, 12)}`;
}
