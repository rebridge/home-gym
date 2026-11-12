import path from 'node:path';
import { Store } from './store.js';
import { createAi } from './ai.js';
import { createApp } from './app.js';

const port = Number(process.env.PORT) || 8080;
const dataDir = path.resolve(process.env.DATA_DIR || './data');

const store = await Store.open(dataDir);
const ai = createAi({ store });
const server = createApp({ store, ai }).listen(port, () => {
  const s = ai.status();
  console.log(`Loadout listening on :${port}, data in ${dataDir}`);
  console.log(s.enabled ? `AI on: ${s.model}, effort ${s.effort}` : 'AI off: set ANTHROPIC_API_KEY to turn on workout generation and chat');
});

// Save anything pending before the container stops.
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  server.close();
  server.closeAllConnections();
  await store.flush().catch((e) => console.error('final save failed:', e));
  process.exit(0);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
