// Plans tab: generate a workout from a prompt, the saved plans grouped into
// rotations, and the plain-text plan editor. Also the plan card used here and in Chat.

import { Store } from './store.js';
import { Session } from './session.js';
import { $, $$, esc, toast, api, today } from './ui.js';
import { EQUIPMENT } from '../shared/library.js';
import {
  uid, haveEq, groupsOf, allTemplates, templateById, nextPlan, planFromTemplate, runnablePlan, parseTemplateBody,
  templateToText, EQ_LABELS,
} from '../shared/logic.js';

/* ---- plan card (generated or proposed workouts) ---- */
export function planCard(plan, { dropped = [] } = {}) {
  const wrap = document.createElement('div');
  const line = (e) => `<div class="exline"><span>${esc(e.name)}${e.eq ? ` <span class="tag">${esc(EQ_LABELS[e.eq])}</span>` : ''}${e.note ? ` <span class="small muted">— ${esc(e.note)}</span>` : ''}</span><span class="r">${e.sets}×${e.reps}${e.unit === 's' ? 's' : ''}${e.weightLb ? ' @' + e.weightLb : ''}</span></div>`;
  wrap.innerHTML = `<div class="plancard"><div class="row between nowrap"><h3>${esc(plan.name)}</h3><span class="small muted">${plan.exercises.length} exercises</span></div>
    ${plan.notes ? `<div class="small muted" style="margin:4px 0 6px">${esc(plan.notes)}</div>` : ''}
    ${plan.exercises.map(line).join('')}
    ${dropped.length ? `<div class="notice" style="margin-top:8px">Left out because it needs equipment that is switched off in Gear: ${esc(dropped.join(', '))}</div>` : ''}
    <div class="row" style="margin-top:10px"><button class="btn primary" data-act="start">Start now</button><button class="btn ghost" data-act="save">Save as plan</button></div></div>`;
  const el = wrap.firstElementChild;
  $('[data-act=start]', el).onclick = () => Session.start(runnablePlan(plan, Store.settings));
  $('[data-act=save]', el).onclick = (e) => {
    saveTemplate({ name: plan.name, group: 'AI generated', exercises: plan.exercises });
    e.target.disabled = true;
    e.target.textContent = 'Saved';
    toast('Saved to Plans');
  };
  return el;
}

/** Save a plan. Editing a built-in plan saves a copy that takes its place. */
export function saveTemplate(t, replaceId) {
  const isBuiltin = Boolean(replaceId && replaceId.startsWith('b-'));
  const id = replaceId && !isBuiltin ? replaceId : uid();
  const doc = { id, name: t.name, exercises: t.exercises, updatedAt: new Date().toISOString() };
  if (t.group) doc.group = t.group;
  const overrides = isBuiltin ? replaceId : Store.data.templates[id]?.overrides;
  if (overrides) doc.overrides = overrides;
  Store.put('templates', id, doc);
  return doc;
}

/* ---- generate ---- */
let focus = '';

function scopeText() {
  const on = EQUIPMENT.filter((q) => haveEq(Store.settings, q.key)).map((q) => q.label.toLowerCase());
  return `Built only from ${on.length ? on.join(', ') + ' and ' : ''}bodyweight moves (set in Gear), your goal and your recent logs.`;
}

async function generate() {
  const out = $('#gen-out');
  const btn = $('#gen-btn');
  if (!Store.ai.enabled) return;
  out.innerHTML = '<div class="msg ai wait" style="max-width:100%">Building your workout</div>';
  btn.disabled = true;
  try {
    const r = await api('POST', 'api/ai/workout', {
      prompt: $('#gen-prompt').value.trim(),
      focus,
      minutes: $('#gen-minutes').value || null,
      baseTemplateId: $('#gen-template').value || null,
      today: today(),
    });
    out.replaceChildren(planCard(r.plan, { dropped: r.dropped }));
  } catch (e) {
    out.innerHTML = `<div class="notice">Couldn't generate: ${esc(e.message)}</div>`;
  }
  btn.disabled = false;
  out.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
/** Used by "Ask AI for today" on the Today tab. */
export function generateForToday() {
  if (Store.ai.enabled) generate();
  else $('#gen-card').scrollIntoView({ block: 'start' });
}

/* ---- editor ---- */
let editingId = null;

function editTemplate(t) {
  editingId = t.id;
  $('#tpl-editor-title').textContent = 'Edit: ' + t.name;
  $('#tpl-name').value = t.name;
  $('#tpl-group').value = t.group || '';
  $('#tpl-body').value = templateToText(t);
  const del = $('#tpl-delete');
  del.hidden = Boolean(t.builtin);
  del.textContent = t.overrides ? 'Reset to built-in' : 'Delete';
  $('#tpl-editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function clearEditor() {
  editingId = null;
  $('#tpl-editor-title').textContent = 'New plan';
  $('#tpl-name').value = '';
  $('#tpl-group').value = '';
  $('#tpl-body').value = '';
  $('#tpl-delete').hidden = true;
}

export function renderPlans() {
  const data = Store.data;
  const groups = groupsOf(data);
  const next = nextPlan(data);
  $('#groups-out').innerHTML = groups.map((g) => `<div class="card"><div class="row between nowrap"><h2>${esc(g.name)}</h2><span class="small muted">${g.templateIds.length} ${g.templateIds.length === 1 ? 'plan' : 'plans'}</span></div><div class="list">${g.templateIds.map((id) => {
    const t = templateById(data, id);
    return `<div class="item"><span><span class="t">${esc(t.name)}</span>${next && next.id === t.id ? ' <span class="tag next">Next</span>' : ''}<div class="d">${t.exercises.map((e) => esc(e.name)).join(' · ')}</div></span><span class="row nowrap" style="flex:none;gap:6px"><button class="btn sm ghost" data-edit="${esc(t.id)}">Edit</button><button class="btn sm primary" data-start="${esc(t.id)}">Start</button></span></div>`;
  }).join('')}</div></div>`).join('');
  for (const b of $$('#groups-out [data-start]')) b.onclick = () => Session.start(planFromTemplate(templateById(Store.data, b.dataset.start), Store.settings));
  for (const b of $$('#groups-out [data-edit]')) b.onclick = () => editTemplate(templateById(Store.data, b.dataset.edit));

  const sel = $('#gen-template');
  const cur = sel.value;
  sel.innerHTML = '<option value="">No base plan</option>' + allTemplates(data).map((t) => `<option value="${esc(t.id)}">Based on: ${esc(t.name)}</option>`).join('');
  sel.value = cur;
  if (sel.selectedIndex < 0) sel.value = '';
  $('#group-names').innerHTML = groups.map((g) => `<option value="${esc(g.name)}">`).join('');

  $('#gen-scope').textContent = scopeText();
  $('#gen-btn').disabled = !Store.ai.enabled || $('#gen-out .wait') != null;
  if (!Store.ai.enabled && !$('#gen-out .plancard')) {
    $('#gen-out').innerHTML = '<div class="notice">AI is off. Add your <code>ANTHROPIC_API_KEY</code> to the container (see the README), then restart it. Everything else works without it.</div>';
  } else if (Store.ai.enabled && $('#gen-out .notice code')) {
    $('#gen-out').innerHTML = '';
  }
}

export function initPlans() {
  $('#gen-focus').addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (!c) return;
    focus = focus === c.dataset.f ? '' : c.dataset.f; // tap again to clear
    for (const x of $$('#gen-focus .chip')) {
      x.classList.toggle('on', x.dataset.f === focus);
      x.setAttribute('aria-pressed', String(x.dataset.f === focus));
    }
  });
  $('#gen-btn').onclick = generate;
  $('#tpl-clear').onclick = clearEditor;
  $('#tpl-save').onclick = () => {
    const name = $('#tpl-name').value.trim();
    const exercises = parseTemplateBody($('#tpl-body').value);
    if (!name || !exercises.length) return toast('Need a name and at least one exercise line');
    saveTemplate({ name, group: $('#tpl-group').value.trim() || undefined, exercises }, editingId);
    clearEditor();
    toast('Plan saved');
  };
  $('#tpl-delete').onclick = () => {
    const t = editingId && Store.data.templates[editingId];
    if (!t) return;
    if (!confirm(t.overrides ? `Reset “${t.name}” to the built-in version?` : `Delete the plan “${t.name}”?`)) return;
    Store.del('templates', t.id);
    clearEditor();
    toast(t.overrides ? 'Back to the built-in plan' : 'Plan deleted');
  };
}
