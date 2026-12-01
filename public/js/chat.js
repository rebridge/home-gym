// Chat tab: log sets in plain words, ask for a plan, ask how training is going.
// Simple log lines ("pull-ups 5,4,3") are handled right here without calling the
// AI; everything else goes to the coach on the server.

import { Store } from './store.js';
import { planCard } from './plans.js';
import { quickLogText } from './views.js';
import { $, api, today, showView } from './ui.js';
import { quickLogSummary } from '../shared/logic.js';

const turns = [];
let busy = false;

function add(cls, text) {
  const el = document.createElement('div');
  el.className = 'msg ' + cls;
  el.textContent = text;
  $('#msgs').appendChild(el);
  el.scrollIntoView({ block: 'end' });
  return el;
}
const say = (text) => {
  add('ai', text);
  turns.push({ role: 'assistant', content: text });
};

/** A message that is nothing but log lines, e.g. "did goblet squat 3x10 @22.5 and plank 45s". */
const looksLikeLog = (text) => /^(log|logged|did|i did)?\s*[a-z][a-z \-]*\s*\d/i.test(text) && !text.includes('?');

async function send(text) {
  text = text.trim();
  if (!text || busy) return;
  $('#chat-input').value = '';
  add('user', text);
  turns.push({ role: 'user', content: text });

  if (looksLikeLog(text)) {
    const done = quickLogText(text, 'chat');
    if (done) return say('Logged ' + done.map(quickLogSummary).join(' · '));
  }
  if (!Store.ai.enabled) {
    return say('The AI coach is off (no API key on the server), but logging works: try "pull-ups 5,4,3" or "goblet squat 3x10 @22.5".');
  }

  busy = true;
  $('#chat-send').disabled = true;
  const wait = add('ai wait', 'Thinking');
  try {
    const r = await api('POST', 'api/ai/chat', { turns: turns.slice(-16), today: today() });
    wait.remove();
    for (const change of r.changes || []) Store.applyRemote(change);
    for (const ev of r.events || []) {
      if (ev.type === 'note') add('sys', ev.text);
      else if (ev.type === 'plan') {
        const card = planCard(ev.plan);
        $('#msgs').appendChild(card);
      }
    }
    say(r.text || 'Done.');
  } catch (e) {
    wait.remove();
    add('ai', e.message || 'Something went wrong.');
  }
  busy = false;
  $('#chat-send').disabled = false;
}

export function initChat() {
  add('sys', "Log sets in plain words, ask for a plan, or ask how you're doing. Plans show up as cards you can start.");
  $('#chat-send').onclick = () => send($('#chat-input').value);
  $('#chat-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') send($('#chat-input').value); });
  $('#chat-chips').addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (!c) return;
    showView('chat');
    send(c.dataset.q);
  });
}
