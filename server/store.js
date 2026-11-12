// Single-user data store: one JSON file on the data volume, written atomically.
// Every change is announced on the 'change' event so open browsers stay in sync.

import fs from 'node:fs/promises';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { DEFAULT_SETTINGS } from '../shared/library.js';
import { mergeSettings } from '../shared/logic.js';

const COLLECTIONS = ['sessions', 'templates'];
const empty = () => ({ version: 1, sessions: {}, templates: {}, settings: structuredClone(DEFAULT_SETTINGS), active: null });

export class Store extends EventEmitter {
  constructor(file, data) {
    super();
    this.setMaxListeners(0); // one listener per open browser tab
    this.file = file;
    this.data = data;
    this.timer = null;
    this.writing = Promise.resolve();
  }

  /** Open (or create) the store in `dir`. A file that exists but cannot be read is an error, never silently replaced. */
  static async open(dir) {
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, 'homegym.json');
    let data = empty();
    let raw = null;
    try {
      raw = await fs.readFile(file, 'utf8');
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    if (raw != null) {
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (e) {
        throw new Error(`${file} is not valid JSON (${e.message}). Fix or move the file aside, then restart.`);
      }
      data = { ...data, ...parsed, settings: mergeSettings(parsed.settings, {}) };
      for (const c of COLLECTIONS) if (!data[c] || typeof data[c] !== 'object') data[c] = {};
    }
    return new Store(file, data);
  }

  snapshot() {
    const { sessions, templates, settings, active } = this.data;
    return { sessions, templates, settings, active };
  }

  put(coll, id, doc, origin) {
    this.data[coll][id] = doc;
    return this.#changed({ type: 'put', coll, id, doc, origin });
  }
  del(coll, id, origin) {
    delete this.data[coll][id];
    return this.#changed({ type: 'del', coll, id, origin });
  }
  setSettings(patch, origin) {
    this.data.settings = mergeSettings(this.data.settings, patch);
    return this.#changed({ type: 'settings', settings: this.data.settings, origin });
  }
  setActive(session, origin) {
    this.data.active = session;
    return this.#changed({ type: 'active', session, origin });
  }
  /** Merge an import: documents are added or replaced by id; settings are merged if present. */
  merge({ sessions, templates, settings }, origin) {
    Object.assign(this.data.sessions, sessions);
    Object.assign(this.data.templates, templates);
    if (settings) this.data.settings = mergeSettings(this.data.settings, settings);
    return this.#changed({ type: 'reload', origin });
  }

  #changed(event) {
    this.emit('change', event);
    if (!this.timer) this.timer = setTimeout(() => this.flush().catch((e) => console.error('save failed:', e)), 150);
    return event;
  }

  /** Write pending changes to disk (temp file, then rename, so a crash never leaves a half-written file). */
  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    const json = JSON.stringify(this.data);
    this.writing = this.writing.catch(() => {}).then(async () => {
      const tmp = this.file + '.tmp';
      await fs.writeFile(tmp, json);
      await fs.rename(tmp, this.file);
    });
    return this.writing;
  }
}
