// AI coach: workout generation from a prompt, and the chat coach.
// Both are scoped to the equipment switched on in Gear plus bodyweight: the
// model is told what is on hand, and anything it returns that needs other
// equipment is removed before it reaches the app.

import Anthropic from '@anthropic-ai/sdk';
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';
import { coachContext } from './context.js';
import {
  availableEqLabels, normalizePlan, templateById, exerciseLine, findEx, exUnit, quickLogSession, quickLogSummary,
  sortedSessions, dateShift, uid,
} from '../shared/logic.js';

const MAX_TOKENS = 16000;
const MAX_CHAT_STEPS = 6;

/** An error whose message is safe and useful to show in the app. */
export class AiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function fromApiError(e) {
  if (e instanceof AiError) return e;
  if (e instanceof Anthropic.AuthenticationError) return new AiError(502, 'The Anthropic API key was rejected. Check ANTHROPIC_API_KEY on the server.');
  if (e instanceof Anthropic.PermissionDeniedError) return new AiError(502, 'This Anthropic API key is not allowed to use the configured model.');
  if (e instanceof Anthropic.NotFoundError) return new AiError(502, 'The configured model was not found. Check ANTHROPIC_MODEL on the server.');
  if (e instanceof Anthropic.RateLimitError) return new AiError(429, 'Rate limited by the Anthropic API. Try again in a bit.');
  if (e instanceof Anthropic.APIConnectionError) return new AiError(502, 'Could not reach the Anthropic API from the server.');
  if (e instanceof Anthropic.APIError) return new AiError(502, `Anthropic API error${e.status ? ' ' + e.status : ''}: ${e.message}`);
  return e;
}

const textOf = (message) => message.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();

function workoutSchema(settings) {
  const nullable = (type) => ({ anyOf: [{ type }, { type: 'null' }] });
  return {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Short workout name, 2-4 words' },
      notes: { type: 'string', description: 'One sentence on why this session fits the request and recent training' },
      exercises: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Exact library name when one fits' },
            equipment: { type: 'string', enum: availableEqLabels(settings), description: 'What this exercise needs' },
            sets: { type: 'integer' },
            reps: { type: 'integer', description: 'Reps per set, or seconds per set when unit is "s"' },
            unit: { type: 'string', enum: ['reps', 's'] },
            weightLb: { ...nullable('number'), description: 'lb per dumbbell from the loadable weights; null for anything without dumbbells' },
            rest: { type: 'integer', description: 'Seconds of rest after each set' },
            note: { ...nullable('string'), description: 'Optional short cue, such as tempo or a substitution' },
          },
          required: ['name', 'equipment', 'sets', 'reps', 'unit', 'weightLb', 'rest', 'note'],
          additionalProperties: false,
        },
      },
    },
    required: ['name', 'notes', 'exercises'],
    additionalProperties: false,
  };
}

const planArgs = {
  name: { type: 'string' },
  exercises: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Exact library name when one fits' },
        sets: { type: 'integer' },
        reps: { type: 'integer', description: 'Reps per set, or seconds when unit is "s"' },
        unit: { type: 'string', enum: ['reps', 's'] },
        weightLb: { type: 'number', description: 'lb per dumbbell; omit for anything without dumbbells' },
        rest: { type: 'integer', description: 'Seconds of rest after each set' },
        note: { type: 'string' },
      },
      required: ['name', 'sets', 'reps'],
    },
  },
};

function chatTools(settings) {
  const withEquipment = structuredClone(planArgs);
  withEquipment.exercises.items.properties.equipment = { type: 'string', enum: availableEqLabels(settings), description: 'What this exercise needs' };
  return [
    {
      name: 'log_sets',
      description: "Record completed sets for one exercise into today's log. Use it when the user reports what they did.",
      input_schema: {
        type: 'object',
        properties: {
          exercise: { type: 'string' },
          reps: { type: 'array', items: { type: 'number' }, description: 'One entry per set; seconds for timed moves' },
          weightLb: { type: 'number', description: 'lb per dumbbell, if weighted' },
          unit: { type: 'string', enum: ['reps', 's'] },
        },
        required: ['exercise', 'reps'],
      },
    },
    {
      name: 'propose_workout',
      description: 'Show the user a workout as a card with a Start button. Use it for any request to plan, design or suggest a workout, instead of describing the workout in prose.',
      input_schema: { type: 'object', properties: { ...withEquipment, notes: { type: 'string', description: 'One sentence on why' } }, required: ['name', 'exercises'] },
    },
    {
      name: 'save_template',
      description: 'Save a reusable plan, optionally into a named group. Plans in the same group form a rotation. Use it when asked to save, create or build plans or a rotation.',
      input_schema: { type: 'object', properties: { ...withEquipment, group: { type: 'string' } }, required: ['name', 'exercises'] },
    },
    {
      name: 'set_goal',
      description: "Update the user's stated training goal.",
      input_schema: { type: 'object', properties: { goal: { type: 'string' } }, required: ['goal'] },
    },
    {
      name: 'get_history',
      description: 'Fetch older sessions than the recent ones already shown to you.',
      input_schema: { type: 'object', properties: { days: { type: 'integer', description: 'How many days back to look; default 60' } } },
    },
  ];
}

export function createAi({ store, env = process.env } = {}) {
  const model = env.ANTHROPIC_MODEL || 'claude-haiku-5-5';
  const effort = env.ANTHROPIC_EFFORT || 'medium';
  const enabled = Boolean(env.ANTHROPIC_API_KEY);
  let client = null;
  const api = () => {
    if (!enabled) throw new AiError(503, 'AI is off: no ANTHROPIC_API_KEY is set on the server.');
    // The key and any ANTHROPIC_BASE_URL come from the container's environment.
    return (client ||= new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || undefined, timeout: 120_000 }));
  };

  /** Stop reasons that mean there is no usable answer. */
  function checkStop(message) {
    if (message.stop_reason === 'refusal') throw new AiError(422, 'The model declined that request. Try rewording it.');
    if (message.stop_reason === 'max_tokens') throw new AiError(502, 'The reply was cut off before it finished. Try a simpler request.');
  }

  /**
   * Design one workout from a free-text prompt.
   * Returns {plan, dropped}: dropped lists anything removed for needing equipment that is not on hand.
   */
  async function generateWorkout({ prompt, minutes, focus, baseTemplateId, today }) {
    const anthropic = api();
    const data = store.data;
    const base = baseTemplateId ? templateById(data, baseTemplateId) : null;
    const ask = [
      'Design one workout for me to do today.',
      prompt ? `What I asked for: ${prompt}` : 'I gave no specific request, so choose what best fits my goal and recent training.',
      focus ? `Focus: ${focus}.` : '',
      minutes ? `Time available: ${minutes} minutes. The app runs a short warm-up first (about 4 minutes), which counts toward that time, so do not include warm-up moves.` : '',
      base ? `Base it on my saved plan "${base.name}" (${base.exercises.map(exerciseLine).join(', ')}), adjusting exercises, loads and volume to fit the request and my logs.` : '',
      'Unless I asked otherwise, use 4 to 6 exercises and progress load or reps modestly from my most recent comparable sets. For timed holds use unit "s" and put the seconds in reps.',
      'If I asked for something that needs equipment I do not have, swap in the closest exercise that works with what is on hand and mention the swap in notes.',
    ].filter(Boolean).join('\n');

    let message;
    try {
      message = await anthropic.messages.create({
        model,
        max_tokens: MAX_TOKENS,
        thinking: { type: 'adaptive' },
        output_config: { effort, format: jsonSchemaOutputFormat(workoutSchema(data.settings)) },
        system: coachContext(data, today),
        messages: [{ role: 'user', content: ask }],
      });
    } catch (e) {
      throw fromApiError(e);
    }
    checkStop(message);
    let raw;
    try {
      raw = JSON.parse(textOf(message));
    } catch {
      throw new AiError(502, 'The model returned a plan the app could not read. Try again.');
    }
    const { plan, dropped } = normalizePlan(raw, data.settings);
    if (!plan.exercises.length) throw new AiError(502, 'The model returned a plan with no usable exercises. Try again.');
    return { plan, dropped };
  }

  /** Run one chat tool against the store. Returns the text handed back to the model. */
  function runTool(name, input, ctx) {
    const data = store.data;
    const i = input && typeof input === 'object' ? input : {};
    if (name === 'log_sets') {
      const exName = findEx(i.exercise)?.name || String(i.exercise || '').trim().slice(0, 60);
      const sets = (Array.isArray(i.reps) ? i.reps : []).map(Number).filter((n) => Number.isFinite(n) && n >= 0).slice(0, 20);
      if (!exName || !sets.length) return { error: 'Need an exercise name and at least one set.' };
      const parsed = { name: exName, sets, weightLb: +i.weightLb > 0 ? +i.weightLb : null, unit: exUnit(exName, i.unit === 's' ? 's' : null) };
      const sess = quickLogSession(data, parsed, { today: ctx.today, now: ctx.now, source: 'chat' });
      ctx.changes.push(store.put('sessions', sess.id, sess));
      const logged = quickLogSummary(parsed);
      ctx.events.push({ type: 'note', text: 'Logged ' + logged });
      return { ok: true, logged };
    }
    if (name === 'propose_workout' || name === 'save_template') {
      const { plan, dropped } = normalizePlan(i, data.settings);
      const removed = dropped.length ? { removed_for_missing_equipment: dropped } : {};
      if (!plan.exercises.length) return { error: 'No usable exercises. Use only the equipment on hand.', ...removed };
      const lines = plan.exercises.map(exerciseLine);
      if (name === 'propose_workout') {
        ctx.events.push({ type: 'plan', plan });
        return { ok: true, shown_to_user: true, exercises: lines, ...removed };
      }
      const group = String(i.group || '').trim().slice(0, 60) || 'AI generated';
      const doc = { id: uid(), name: plan.name, group, exercises: plan.exercises, updatedAt: ctx.now };
      ctx.changes.push(store.put('templates', doc.id, doc));
      ctx.events.push({ type: 'note', text: `Saved plan “${doc.name}” in ${group}` });
      return { ok: true, saved: doc.name, group, exercises: lines, ...removed };
    }
    if (name === 'set_goal') {
      const goal = String(i.goal || '').trim().slice(0, 500);
      if (!goal) return { error: 'Goal is empty.' };
      ctx.changes.push(store.setSettings({ goal }));
      ctx.events.push({ type: 'note', text: 'Goal updated' });
      return { ok: true };
    }
    if (name === 'get_history') {
      const days = Math.min(730, Math.max(1, Math.round(+i.days) || 60));
      const cutoff = dateShift(ctx.today, -days);
      return sortedSessions(data).filter((s) => s.date >= cutoff).map((s) => ({
        date: s.date,
        name: s.planName,
        entries: s.entries.map((e) => ({ exercise: e.exercise, unit: e.unit, sets: e.sets.map((x) => (x.weightLb ? `${x.reps}@${x.weightLb}` : x.reps)) })),
      }));
    }
    return { error: `Unknown tool ${name}` };
  }

  /**
   * One chat turn. `turns` is the recent conversation as plain text.
   * Returns {text, events, changes}: events are things to show in the thread
   * (notes and plan cards); changes are the stored documents the tools touched.
   */
  async function chat({ turns, today, now }) {
    const anthropic = api();
    // Text-only history; merge neighbours with the same role so turns alternate.
    const messages = [];
    for (const t of turns) {
      const role = t.role === 'assistant' ? 'assistant' : 'user';
      const content = String(t.content || '').trim().slice(0, 4000);
      if (!content) continue;
      const last = messages[messages.length - 1];
      if (last && last.role === role) last.content += '\n\n' + content;
      else messages.push({ role, content });
    }
    while (messages.length && messages[0].role !== 'user') messages.shift();
    if (!messages.length || messages[messages.length - 1].role !== 'user') throw new AiError(400, 'Nothing to reply to.');

    // Built once per turn: the tool loop below must not change what came before it.
    const system = `${coachContext(store.data, today)}

HOW TO REPLY: Answer the latest message. When the user reports sets they did, call log_sets. When asked to plan, design or suggest a workout, call propose_workout rather than writing the workout out, because the app shows it as a card with a Start button. When asked to save plans or build a rotation, call save_template once per plan. Keep replies under 120 words, in plain text without markdown, because the app shows your text as written.`;
    const tools = chatTools(store.data.settings);
    const ctx = { today, now, events: [], changes: [] };

    for (let step = 0; step < MAX_CHAT_STEPS; step++) {
      let message;
      try {
        message = await anthropic.messages.create({
          model,
          max_tokens: MAX_TOKENS,
          thinking: { type: 'adaptive' },
          output_config: { effort },
          system,
          tools,
          messages,
        });
      } catch (e) {
        throw fromApiError(e);
      }
      checkStop(message);
      if (message.stop_reason === 'pause_turn') {
        messages.push({ role: 'assistant', content: message.content });
        continue;
      }
      const calls = message.content.filter((b) => b.type === 'tool_use');
      if (message.stop_reason !== 'tool_use' || !calls.length) {
        return { text: textOf(message) || 'Done.', events: ctx.events, changes: ctx.changes };
      }
      // Hand the whole assistant turn back unchanged (thinking blocks included), then every tool result in one user turn.
      messages.push({ role: 'assistant', content: message.content });
      messages.push({
        role: 'user',
        content: calls.map((call) => {
          let result;
          try {
            result = runTool(call.name, call.input, ctx);
          } catch (e) {
            result = { error: String(e.message || e) };
          }
          return { type: 'tool_result', tool_use_id: call.id, content: JSON.stringify(result), ...(result?.error ? { is_error: true } : {}) };
        }),
      });
    }
    return { text: 'Done.', events: ctx.events, changes: ctx.changes };
  }

  return { status: () => ({ enabled, model, effort }), generateWorkout, chat };
}
