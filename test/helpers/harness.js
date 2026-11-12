// Test helpers: a temporary app instance, and a stand-in for the Anthropic API
// that records the requests it receives and replies with canned messages.

import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { Store } from '../../server/store.js';
import { createAi } from '../../server/ai.js';
import { createApp } from '../../server/app.js';

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

/** Start a fake Messages API. `reply(body, n)` returns {content, stop_reason} (or {status, error}) for the nth request. */
export async function startFakeAnthropic(reply) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      requests.push({ url: req.url, headers: req.headers, body });
      const r = reply(body, requests.length);
      res.setHeader('content-type', 'application/json');
      if (r.status) {
        res.statusCode = r.status;
        return res.end(JSON.stringify({ type: 'error', error: r.error }));
      }
      res.end(JSON.stringify({
        id: 'msg_' + requests.length, type: 'message', role: 'assistant', model: body.model,
        content: r.content, stop_reason: r.stop_reason || 'end_turn', stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 50 },
      }));
    });
  });
  const port = await listen(server);
  return { url: `http://127.0.0.1:${port}`, requests, close: () => server.close() };
}

/** Start the app on a random port with a fresh data directory. */
export async function startApp(env = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'home-gym-test-'));
  const store = await Store.open(dir);
  const ai = createAi({ store, env });
  const server = createApp({ store, ai }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
  };
  const close = async () => {
    server.close();
    server.closeAllConnections();
    await store.flush();
    await fs.rm(dir, { recursive: true, force: true });
  };
  return { base, dir, store, call, close };
}
