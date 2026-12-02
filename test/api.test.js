import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { startApp } from './helpers/harness.js';
import { Store } from '../server/store.js';
import { SLASH_SCRIPT_HASH } from '../server/app.js';
import crypto from 'node:crypto';

const session = (id, date = '2026-11-12') => ({
  id, date, startedAt: date + 'T10:00:00.000Z', endedAt: date + 'T10:30:00.000Z', planName: 'Full Body A', templateId: 'b-fba',
  entries: [{ exercise: 'Goblet Squat', unit: 'reps', sets: [{ reps: 10, weightLb: 22.5, at: date + 'T10:05:00.000Z' }] }], source: 'session',
});

test('state starts empty with default settings and AI off', async () => {
  const app = await startApp();
  try {
    const r = await app.call('GET', '/api/state');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.sessions, {});
    assert.deepEqual(r.body.settings.equipment, { db: true, bar: true, ball: true });
    assert.deepEqual(r.body.ai, { enabled: false, model: 'claude-haiku-5-5', effort: 'medium' });
    assert.equal((await app.call('GET', '/healthz')).status, 200);
    assert.equal((await app.call('GET', '/api/nope')).status, 404);
  } finally {
    await app.close();
  }
});

test('sessions and plans: put, validate, delete, and survive a restart', async () => {
  const app = await startApp();
  try {
    assert.equal((await app.call('PUT', '/api/sessions/s1', session('s1'))).status, 200);
    assert.equal((await app.call('PUT', '/api/sessions/s2', { date: 'yesterday', entries: [] })).status, 400);
    assert.equal((await app.call('PUT', '/api/sessions/bad%20id', session('x'))).status, 400);
    const t = { name: 'Mine', group: 'G', exercises: [{ name: 'Push-up', sets: 3, reps: 10 }] };
    assert.equal((await app.call('PUT', '/api/templates/t1', t)).status, 200);
    assert.equal((await app.call('PUT', '/api/templates/t2', { name: 'Empty', exercises: [] })).status, 400);
    assert.equal((await app.call('PUT', '/api/active', { session: { id: 'a1', plan: { name: 'X', exercises: [] }, phase: 'warmup' } })).status, 200);
    assert.equal((await app.call('PUT', '/api/active', { session: { nope: true } })).status, 400);
    assert.equal((await app.call('PATCH', '/api/settings', { goal: '5 pull-ups', equipment: { bar: false }, hax: 1 })).status, 200);

    let s = (await app.call('GET', '/api/state')).body;
    assert.deepEqual(Object.keys(s.sessions), ['s1']);
    assert.equal(s.templates.t1.id, 't1');
    assert.equal(s.active.id, 'a1');
    assert.equal(s.settings.goal, '5 pull-ups');
    assert.deepEqual(s.settings.equipment, { db: true, bar: false, ball: true });
    assert.equal(s.settings.hax, undefined);

    // what is on disk is what a restarted server loads
    await app.store.flush();
    const reopened = await Store.open(app.dir);
    assert.deepEqual(reopened.snapshot(), JSON.parse(JSON.stringify(app.store.snapshot())));
    assert.deepEqual(await fs.readdir(app.dir), ['homegym.json'], 'no temp file left behind');

    assert.equal((await app.call('DELETE', '/api/sessions/s1')).status, 200);
    assert.equal((await app.call('PUT', '/api/active', { session: null })).status, 200);
    s = (await app.call('GET', '/api/state')).body;
    assert.deepEqual(s.sessions, {});
    assert.equal(s.active, null);
  } finally {
    await app.close();
  }
});

test('a damaged data file stops startup instead of being replaced', async () => {
  const app = await startApp();
  await app.close();
  await fs.mkdir(app.dir, { recursive: true });
  await fs.writeFile(path.join(app.dir, 'homegym.json'), '{"sessions": {');
  await assert.rejects(Store.open(app.dir), /not valid JSON/);
  assert.equal(await fs.readFile(path.join(app.dir, 'homegym.json'), 'utf8'), '{"sessions": {');
  await fs.rm(app.dir, { recursive: true, force: true });
});

test('changes are pushed to other devices over the event stream', async () => {
  const app = await startApp();
  const ctl = new AbortController();
  try {
    const res = await fetch(app.base + '/api/events', { signal: ctl.signal });
    assert.match(res.headers.get('content-type'), /^text\/event-stream/);
    const reader = res.body.getReader();
    const seen = [];
    const pump = (async () => {
      const dec = new TextDecoder();
      let buf = '';
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, i);
            buf = buf.slice(i + 2);
            if (chunk.startsWith('data: ')) seen.push(JSON.parse(chunk.slice(6)));
          }
        }
      } catch {}
    })();
    await app.call('PUT', '/api/sessions/s1', session('s1'), { 'x-client-id': 'phone' });
    await app.call('PATCH', '/api/settings', { goal: 'x' }, { 'x-client-id': 'phone' });
    await app.call('DELETE', '/api/sessions/s1');
    for (let i = 0; i < 50 && seen.length < 3; i++) await new Promise((r) => setTimeout(r, 20));
    ctl.abort();
    await pump;
    assert.deepEqual(seen.map((e) => [e.type, e.origin ?? null]), [['put', 'phone'], ['settings', 'phone'], ['del', null]]);
    assert.equal(seen[0].doc.id, 's1');
    assert.equal(seen[1].settings.goal, 'x');
  } finally {
    ctl.abort();
    await app.close();
  }
});

test('export downloads the data; import merges an artifact export and ignores food data', async () => {
  const app = await startApp();
  try {
    await app.call('PUT', '/api/sessions/s1', session('s1'));
    const exp = await fetch(app.base + '/api/export');
    assert.match(exp.headers.get('content-disposition'), /attachment; filename="loadout-\d{4}-\d{2}-\d{2}\.json"/);
    const dump = await exp.json();
    assert.deepEqual(Object.keys(dump.sessions), ['s1']);

    const r = await app.call('POST', '/api/import', {
      sessions: { old: session('old', '2026-10-01') },
      templates: { tt: { id: 'tt', name: 'From artifact', exercises: [{ name: 'Plank', sets: 3, reps: 45, unit: 's' }] } },
      meals: { m: { kcal: 600 } },
      settings: { goal: 'imported goal', fuel: { kcalTarget: 2000 } },
    });
    assert.deepEqual(r.body.imported, { sessions: 1, templates: 1, settings: true });
    const s = (await app.call('GET', '/api/state')).body;
    assert.deepEqual(Object.keys(s.sessions).sort(), ['old', 's1']);
    assert.equal(s.templates.tt.name, 'From artifact');
    assert.equal(s.settings.goal, 'imported goal');
    assert.equal(s.settings.fuel, undefined);
    assert.equal(s.meals, undefined);
    assert.equal((await app.call('POST', '/api/import', { meals: {} })).status, 400);
  } finally {
    await app.close();
  }
});

test('the page, shared modules and fonts are served', async () => {
  const app = await startApp();
  try {
    const page = await fetch(app.base + '/');
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>Loadout<\/title>/);
    assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
    for (const p of ['/js/app.js', '/shared/logic.js', '/shared/library.js', '/styles.css', '/manifest.webmanifest', '/icon-180.png',
      '/fonts/barlow/barlow-latin-400-normal.woff2', '/fonts/barlow-condensed/barlow-condensed-latin-700-normal.woff2']) {
      assert.equal((await fetch(app.base + p)).status, 200, p);
    }
  } finally {
    await app.close();
  }
});

test('the front end only uses relative URLs, so the app works under a path prefix', async () => {
  const root = path.resolve(import.meta.dirname, '..', 'public');
  const files = ['index.html', 'styles.css', 'manifest.webmanifest', ...(await fs.readdir(path.join(root, 'js'))).map((f) => 'js/' + f)];
  for (const f of files) {
    const text = await fs.readFile(path.join(root, f), 'utf8');
    // A quote, backtick or "url(" followed by "/" and a word: "/api/...", '/shared/...', url(/fonts/...).
    const hits = text.match(/(["'`]|url\()\/(?=[a-z])/gi) || [];
    assert.deepEqual(hits, [], `${f} has a root-absolute URL`);
  }
});

test('the inline trailing-slash script matches the hash the CSP allows', async () => {
  const html = await fs.readFile(path.resolve(import.meta.dirname, '..', 'public', 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  assert.equal('sha256-' + crypto.createHash('sha256').update(scripts[0]).digest('base64'), SLASH_SCRIPT_HASH);
});
