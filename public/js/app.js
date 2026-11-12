// Boot: wire the tabs, draw every screen whenever the data changes, start syncing.

import { Store } from './store.js';
import { initSession } from './session.js';
import { initPlans, renderPlans } from './plans.js';
import { initViews, renderToday, renderLog, renderGear } from './views.js';
import { initChat } from './chat.js';
import { $, $$, showView, today } from './ui.js';

for (const t of $$('.tab')) t.addEventListener('click', () => showView(t.dataset.view));

initSession();
initPlans();
initViews();
initChat();

Store.onChange(() => {
  renderToday();
  renderLog();
  renderPlans();
  renderGear();
});

Store.onStatus(({ online, pending }) => {
  const pill = $('#syncpill');
  pill.classList.toggle('on', online && !pending);
  pill.classList.toggle('busy', online && pending > 0);
  pill.classList.toggle('off', !online);
  $('#synctext').textContent = online ? (pending ? 'Saving' : 'Synced') : pending ? `Offline · ${pending} to sync` : 'Offline';
});

// Redraw when the date rolls over, so "today" and the week chart stay right on a tab left open.
let day = today();
setInterval(() => {
  if (today() !== day) {
    day = today();
    Store.emit();
  }
}, 60000);

Store.init();
