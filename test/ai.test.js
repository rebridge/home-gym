// The AI routes, run against a stand-in for the Anthropic API so the request the
// server sends, and what it does with the reply, can be checked without a key.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, startFakeAnthropic } from './helpers/harness.js';

const TODAY = '2026-11-12';
const text = (t) => ({ content: [{ type: 'text', text: t }] });
const env = (fake) => ({ ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: fake.url });

const PLAN = {
  name: 'Pull Day', notes: 'Builds on last week.',
  exercises: [
    { name: 'Pull-up', equipment: 'pull-up bar', sets: 4, reps: 5, unit: 'reps', weightLb: null, rest: 90, note: null },
    { name: 'DB One-Arm Row', equipment: 'single dumbbell', sets: 3, reps: 10, unit: 'reps', weightLb: 23, rest: 60, note: 'slow lowering' },
    { name: 'Ball Crunch', equipment: 'yoga ball', sets: 3, reps: 15, unit: 'reps', weightLb: null, rest: 45, note: null },
    { name: 'Towel Row', equipment: 'bodyweight', sets: 3, reps: 8, unit: 'reps', weightLb: null, rest: 60, note: null },
    { name: 'Plank', equipment: 'bodyweight', sets: 2, reps: 45, unit: 's', weightLb: null, rest: 45, note: null },
  ],
};

test('workout generation: sends Haiku 5.5 at medium effort, scoped to the equipment on hand', async () => {
  const fake = await startFakeAnthropic(() => text(JSON.stringify(PLAN)));
  const app = await startApp(env(fake));
  try {
    await app.call('PATCH', '/api/settings', { equipment: { ball: false }, goal: 'First strict pull-up' });
    const r = await app.call('POST', '/api/ai/workout', { prompt: '25 min pull day, easy on the shoulders', minutes: 25, focus: 'upper pull', baseTemplateId: 'b-pull', today: TODAY });
    assert.equal(r.status, 200);

    // the request
    assert.equal(fake.requests.length, 1);
    const { url, headers, body } = fake.requests[0];
    assert.equal(url, '/v1/messages');
    assert.equal(headers.authorization, 'Bearer test-key', 'the key from the environment is what gets sent');
    assert.equal(body.model, 'claude-haiku-5-5');
    assert.equal(body.output_config.effort, 'medium');
    assert.deepEqual(body.thinking, { type: 'adaptive' });
    assert.equal(body.output_config.format.type, 'json_schema');
    assert.equal(body.temperature, undefined);
    const eqEnum = body.output_config.format.schema.properties.exercises.items.properties.equipment.enum;
    assert.deepEqual(eqEnum, ['bodyweight', 'pair of dumbbells', 'single dumbbell', 'pull-up bar'], 'yoga ball is off, so the model cannot even name it');
    assert.match(body.system, /Today is 2026-11-12/);
    assert.match(body.system, /a doorway pull-up bar/);
    assert.match(body.system, /right now also no yoga ball/);
    assert.doesNotMatch(body.system, /Ball Crunch/, 'library excludes exercises for equipment that is off');
    assert.match(body.system, /Pair, both loaded the same: 1\.5, 6\.5, 8\.5, 10\.5, 13\.5, 15\.5, 17\.5, 22\.5\./);
    assert.match(body.system, /GOAL: First strict pull-up/);
    const ask = body.messages[0].content;
    assert.match(ask, /What I asked for: 25 min pull day, easy on the shoulders/);
    assert.match(ask, /Time available: 25 minutes/);
    assert.match(ask, /Focus: upper pull/);
    assert.match(ask, /saved plan "Upper Pull"/);

    // the result
    assert.deepEqual(r.body.dropped, ['Ball Crunch'], 'anything needing switched-off equipment is removed');
    assert.deepEqual(r.body.plan.exercises, [
      { name: 'Pull-up', sets: 4, reps: 5, unit: 'reps', rest: 90 },
      { name: 'DB One-Arm Row', sets: 3, reps: 10, unit: 'reps', weightLb: 22.5, rest: 60, note: 'slow lowering' },
      { name: 'Towel Row', sets: 3, reps: 8, unit: 'reps', rest: 60 },
      { name: 'Plank', sets: 2, reps: 45, unit: 's', rest: 45 },
    ]);
    assert.equal(r.body.plan.name, 'Pull Day');
  } finally {
    await app.close();
    fake.close();
  }
});

test('workout generation works with no prompt, and model/effort can be overridden', async () => {
  const fake = await startFakeAnthropic(() => text(JSON.stringify(PLAN)));
  const app = await startApp({ ...env(fake), ANTHROPIC_MODEL: 'claude-sonnet-5-5', ANTHROPIC_EFFORT: 'low' });
  try {
    const r = await app.call('POST', '/api/ai/workout', { today: TODAY });
    assert.equal(r.status, 200);
    assert.equal(r.body.plan.exercises.length, 5);
    const { body } = fake.requests[0];
    assert.equal(body.model, 'claude-sonnet-5-5');
    assert.equal(body.output_config.effort, 'low');
    assert.match(body.messages[0].content, /I gave no specific request/);
    assert.equal((await app.call('POST', '/api/ai/workout', {})).status, 400);
  } finally {
    await app.close();
    fake.close();
  }
});

test('workout generation reports refusals, cut-off replies, unreadable plans and API errors', async () => {
  const replies = [
    { content: [], stop_reason: 'refusal' },
    { content: [{ type: 'text', text: '{"name": "Cut' }], stop_reason: 'max_tokens' },
    text('not json'),
    text(JSON.stringify({ name: 'Nothing', notes: '', exercises: [] })),
    { status: 401, error: { type: 'authentication_error', message: 'invalid x-api-key' } },
    { status: 400, error: { type: 'invalid_request_error', message: 'bad thing' } },
  ];
  const fake = await startFakeAnthropic((body, n) => replies[n - 1]);
  const app = await startApp(env(fake));
  try {
    const expected = [[422, /declined/], [502, /cut off/], [502, /could not read/], [502, /no usable exercises/], [502, /API key was rejected/], [502, /bad thing/]];
    for (const [status, message] of expected) {
      const r = await app.call('POST', '/api/ai/workout', { prompt: 'x', today: TODAY });
      assert.equal(r.status, status);
      assert.match(r.body.error, message);
    }
  } finally {
    await app.close();
    fake.close();
  }
});

test('AI routes say so when there is no key, and never call out', async () => {
  const fake = await startFakeAnthropic(() => text('{}'));
  const app = await startApp({ ANTHROPIC_BASE_URL: fake.url });
  try {
    for (const [url, body] of [['/api/ai/workout', { today: TODAY }], ['/api/ai/chat', { today: TODAY, turns: [{ role: 'user', content: 'hi' }] }]]) {
      const r = await app.call('POST', url, body);
      assert.equal(r.status, 503);
      assert.match(r.body.error, /no ANTHROPIC_API_KEY/);
    }
    assert.equal(fake.requests.length, 0);
  } finally {
    await app.close();
    fake.close();
  }
});

test('chat: tool calls log sets, show a plan, save a plan and set the goal', async () => {
  const thinking = { type: 'thinking', thinking: '', signature: 'sig-1' };
  const fake = await startFakeAnthropic((body, n) => {
    if (n === 1) {
      return {
        stop_reason: 'tool_use',
        content: [
          thinking,
          { type: 'tool_use', id: 'tu_1', name: 'log_sets', input: { exercise: 'pullups', reps: [5, 4, 3] } },
          { type: 'tool_use', id: 'tu_2', name: 'propose_workout', input: { name: 'Quick Pull', notes: 'Short one.', exercises: [
            { name: 'Chin-up', sets: 3, reps: 4 }, { name: 'DB Curl', sets: 3, reps: 10, weightLb: 11 }, { name: 'Ball Pike', sets: 2, reps: 8 }] } },
          { type: 'tool_use', id: 'tu_3', name: 'save_template', input: { name: 'Day 1', group: 'Starter', exercises: [{ name: 'Push-up', sets: 3, reps: 8 }] } },
          { type: 'tool_use', id: 'tu_4', name: 'set_goal', input: { goal: '5 clean pull-ups' } },
          { type: 'tool_use', id: 'tu_5', name: 'get_history', input: { days: 30 } },
          { type: 'tool_use', id: 'tu_6', name: 'save_template', input: { name: 'Empty', exercises: [] } },
        ],
      };
    }
    return text('Logged your pull-ups and put a plan above.');
  });
  const app = await startApp(env(fake));
  try {
    await app.call('PATCH', '/api/settings', { equipment: { ball: false } });
    const r = await app.call('POST', '/api/ai/chat', {
      today: TODAY,
      turns: [{ role: 'assistant', content: 'stray' }, { role: 'user', content: 'did pull-ups 5,4,3' }, { role: 'user', content: 'and plan me something short' }],
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.text, 'Logged your pull-ups and put a plan above.');

    // first request: history is cleaned up, tools are offered, same model settings
    const first = fake.requests[0].body;
    assert.equal(first.model, 'claude-haiku-5-5');
    assert.equal(first.output_config.effort, 'medium');
    assert.equal(first.output_config.format, undefined);
    assert.deepEqual(first.messages, [{ role: 'user', content: 'did pull-ups 5,4,3\n\nand plan me something short' }]);
    assert.deepEqual(first.tools.map((t) => t.name), ['log_sets', 'propose_workout', 'save_template', 'set_goal', 'get_history']);
    assert.equal(first.tool_choice, undefined);
    assert.match(first.system, /HOW TO REPLY/);

    // second request: the assistant turn goes back untouched, then one user turn with every result
    const second = fake.requests[1].body;
    assert.equal(second.system, first.system, 'nothing before the thinking block may change mid-turn');
    assert.deepEqual(second.tools, first.tools);
    assert.equal(second.messages.length, 3);
    assert.deepEqual(second.messages[1].content[0], thinking);
    assert.equal(second.messages[1].content.length, 7);
    const results = second.messages[2].content;
    assert.deepEqual(results.map((b) => [b.type, b.tool_use_id]), ['tu_1', 'tu_2', 'tu_3', 'tu_4', 'tu_5', 'tu_6'].map((id) => ['tool_result', id]));
    assert.deepEqual(JSON.parse(results[1].content).removed_for_missing_equipment, ['Ball Pike']);
    assert.equal(JSON.parse(results[4].content)[0].name, 'Logged', 'history includes the sets just logged');
    assert.equal(results[5].is_error, true);

    // what the app shows and stores
    assert.deepEqual(r.body.events.map((e) => e.type), ['note', 'plan', 'note', 'note']);
    assert.equal(r.body.events[0].text, 'Logged Pull-up: 5, 4, 3');
    assert.deepEqual(r.body.events[1].plan.exercises, [
      { name: 'Chin-up', sets: 3, reps: 4, unit: 'reps' },
      { name: 'DB Curl', sets: 3, reps: 10, unit: 'reps', weightLb: 10.5 },
    ]);
    assert.deepEqual(r.body.changes.map((c) => c.type), ['put', 'put', 'settings']);
    const s = (await app.call('GET', '/api/state')).body;
    const logged = Object.values(s.sessions);
    assert.equal(logged.length, 1);
    assert.equal(logged[0].date, TODAY);
    assert.deepEqual(logged[0].entries[0].sets.map((x) => x.reps), [5, 4, 3]);
    assert.equal(logged[0].source, 'chat');
    const saved = Object.values(s.templates);
    assert.deepEqual(saved.map((t) => [t.name, t.group]), [['Day 1', 'Starter']]);
    assert.equal(s.settings.goal, '5 clean pull-ups');
  } finally {
    await app.close();
    fake.close();
  }
});

test('chat: plain answers, refusals and bad requests', async () => {
  const replies = [text('You are doing fine.'), { content: [], stop_reason: 'refusal' }];
  const fake = await startFakeAnthropic((body, n) => replies[n - 1]);
  const app = await startApp(env(fake));
  try {
    let r = await app.call('POST', '/api/ai/chat', { today: TODAY, turns: [{ role: 'user', content: 'how am I doing?' }] });
    assert.deepEqual(r.body, { text: 'You are doing fine.', events: [], changes: [] });
    r = await app.call('POST', '/api/ai/chat', { today: TODAY, turns: [{ role: 'user', content: 'x' }] });
    assert.equal(r.status, 422);
    r = await app.call('POST', '/api/ai/chat', { today: TODAY, turns: [{ role: 'assistant', content: 'only me' }] });
    assert.equal(r.status, 400);
    assert.equal(fake.requests.length, 2);
  } finally {
    await app.close();
    fake.close();
  }
});
