// HTTP app: the sync API the browser talks to, the AI routes, and static files.

import express from 'express';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { AiError } from './ai.js';
import { validId, cleanSession, cleanTemplate, cleanSettingsPatch, cleanActive, readExport, localDate } from '../shared/logic.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const fontDir = (pkg) => path.join(path.dirname(require.resolve(`${pkg}/package.json`)), 'files');
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

// The one inline script in index.html (adds a missing trailing slash). Changing it means updating this hash; a test checks it.
export const SLASH_SCRIPT_HASH = 'sha256-gZGX7wH6N4pnj1RYnMKk4rxob1qFvgCDY582Yitnrxo=';

const CLEAN = { sessions: cleanSession, templates: cleanTemplate };

export function createApp({ store, ai }) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': `default-src 'self'; script-src 'self' '${SLASH_SCRIPT_HASH}'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'`,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    next();
  });
  app.use(express.json({ limit: '5mb' }));

  const origin = (req) => String(req.get('x-client-id') || '').slice(0, 40) || null;

  app.get('/healthz', (req, res) => res.json({ ok: true }));

  app.get('/api/state', (req, res) => {
    res.set('Cache-Control', 'no-store').json({ ...store.snapshot(), ai: ai.status() });
  });

  for (const coll of Object.keys(CLEAN)) {
    app.put(`/api/${coll}/:id`, (req, res) => {
      const doc = CLEAN[coll]({ ...req.body, id: req.params.id });
      if (!doc) return res.status(400).json({ error: `Not a valid ${coll.slice(0, -1)}.` });
      store.put(coll, doc.id, doc, origin(req));
      res.json({ ok: true, doc });
    });
    app.delete(`/api/${coll}/:id`, (req, res) => {
      if (!validId(req.params.id)) return res.status(400).json({ error: 'Bad id.' });
      store.del(coll, req.params.id, origin(req));
      res.json({ ok: true });
    });
  }

  app.patch('/api/settings', (req, res) => {
    const ev = store.setSettings(cleanSettingsPatch(req.body), origin(req));
    res.json({ ok: true, settings: ev.settings });
  });

  app.put('/api/active', (req, res) => {
    const session = cleanActive(req.body?.session ?? null);
    if (session === undefined) return res.status(400).json({ error: 'Not a valid in-progress session.' });
    store.setActive(session, origin(req));
    res.json({ ok: true });
  });

  // Server-sent events: every change, so other open devices update without a reload.
  app.get('/api/events', (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
    res.flushHeaders();
    res.write('retry: 3000\n\n');
    const send = (event) => res.write(`data: ${JSON.stringify(event)}\n\n`);
    const beat = setInterval(() => res.write(': keep-alive\n\n'), 25000);
    store.on('change', send);
    req.on('close', () => {
      clearInterval(beat);
      store.off('change', send);
    });
  });

  app.get('/api/export', (req, res) => {
    const { sessions, templates, settings } = store.snapshot();
    res
      .set({ 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="loadout-${localDate()}.json"` })
      .type('application/json')
      .send(JSON.stringify({ app: 'home-gym', exportedAt: new Date().toISOString(), sessions, templates, settings }, null, 1));
  });

  app.post('/api/import', (req, res) => {
    const parsed = readExport(req.body);
    const counts = { sessions: Object.keys(parsed.sessions).length, templates: Object.keys(parsed.templates).length, settings: Boolean(parsed.settings) };
    if (!counts.sessions && !counts.templates && !counts.settings) return res.status(400).json({ error: 'Nothing to import: no sessions, plans or settings found in that data.' });
    store.merge(parsed, origin(req));
    res.json({ ok: true, imported: counts });
  });

  app.post('/api/ai/workout', async (req, res) => {
    const b = req.body || {};
    if (!isDate(b.today)) return res.status(400).json({ error: 'Missing today.' });
    const minutes = Math.round(+b.minutes);
    const out = await ai.generateWorkout({
      prompt: String(b.prompt || '').trim().slice(0, 2000),
      focus: String(b.focus || '').trim().slice(0, 60),
      minutes: minutes >= 5 && minutes <= 180 ? minutes : null,
      baseTemplateId: validId(b.baseTemplateId) ? b.baseTemplateId : null,
      today: b.today,
    });
    res.json(out);
  });

  app.post('/api/ai/chat', async (req, res) => {
    const b = req.body || {};
    if (!isDate(b.today) || !Array.isArray(b.turns)) return res.status(400).json({ error: 'Missing today or turns.' });
    const out = await ai.chat({ turns: b.turns.slice(-16), today: b.today, now: new Date().toISOString() });
    res.json(out);
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  // Static files. The app itself is revalidated on every load so an updated container shows up at once; fonts never change.
  const fresh = { setHeaders: (res) => res.set('Cache-Control', 'no-cache') };
  const forever = { immutable: true, maxAge: '365d' };
  app.use('/fonts/barlow', express.static(fontDir('@fontsource/barlow'), forever));
  app.use('/fonts/barlow-condensed', express.static(fontDir('@fontsource/barlow-condensed'), forever));
  app.use('/shared', express.static(path.join(root, 'shared'), fresh));
  app.use(express.static(path.join(root, 'public'), fresh));

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof AiError) return res.status(err.status).json({ error: err.message });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'That is too much data for one request.' });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'That is not valid JSON.' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  return app;
}
