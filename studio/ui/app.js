// Studio UI. Plain DOM, no framework. All data rendered with textContent (no innerHTML).
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method ?? 'GET',
    headers: opts.body ? { 'content-type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

const LABEL = { newsletter: 'Newsletter', blog: 'Blog', youtube: 'YouTube', podcast: 'Podcast', x: 'X' };
const GROUPS = [
  ['read', 'Newsletters & blogs'],
  ['watch', 'YouTube'],
  ['listen', 'Podcasts'],
  ['follow', 'X accounts'],
];

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'narrow' });
function ago(iso) {
  if (!iso) return '';
  const diff = new Date(iso).getTime() - Date.now();
  for (const [unit, ms] of [['year', 31536e6], ['month', 2592e6], ['week', 6048e5], ['day', 864e5], ['hour', 36e5], ['minute', 6e4]])
    if (Math.abs(diff) >= ms) return rtf.format(Math.round(diff / ms), unit);
  return diff > 0 ? 'in under a minute' : 'just now';
}

const state = { tab: 'new', group: '', source: '', items: [], cur: 0, sources: [], last: null, editing: null };

// ---------- status bar ----------
let polling = false;
async function refreshState() {
  const s = await api('/api/state');
  state.sources = s.sources;
  polling = s.polling;
  $('[data-count="new"]').textContent = s.counts.new || '';
  $('[data-count="approved"]').textContent = s.counts.approved || '';
  const errs = s.sources.filter((x) => x.status?.last_error).length;
  $('[data-count="errors"]').textContent = errs ? `${errs} failing` : '';
  $('#poll-status').textContent = s.polling
    ? 'Checking sources…'
    : `Checked ${s.lastRun ? ago(s.lastRun.finished_at) : 'never'} · next ${s.nextPollAt ? ago(s.nextPollAt) : 'soon'}`;
  $('#poll-now').disabled = s.polling;

  const p = s.picks;
  const pending = [
    p.dirty ? `${p.changes} pick change${p.changes === 1 ? '' : 's'}` : null,
    s.git.dataDirty && !p.dirty ? 'source edits' : null,
    s.git.ahead ? `${s.git.ahead} unpushed commit${s.git.ahead === 1 ? '' : 's'}` : null,
  ].filter(Boolean);
  $('#publish').hidden = !pending.length;
  $('#publish-status').textContent = pending.length ? `Not published: ${pending.join(', ')}` : p.publishedCount ? 'Site is up to date' : '';

  const sel = $('#source-filter');
  const keep = sel.value;
  sel.replaceChildren(h('option', { value: '' }, 'All sources'), ...s.sources.map((x) => h('option', { value: x.id }, x.name + (x.kind === 'x' ? ` (@${x.handle})` : ''))));
  sel.value = keep;
  return s;
}

// ---------- items ----------
const srcOf = (id) => state.sources.find((s) => s.id === id) ?? { name: id, kind: 'blog' };

const PAGE = 100;
async function loadItems({ more = false } = {}) {
  const q = new URLSearchParams({ status: state.tab, limit: PAGE, offset: more ? state.items.length : 0 });
  if (state.group) q.set('group', state.group);
  if (state.source) q.set('source', state.source);
  const got = await api(`/api/items?${q}`);
  state.items = more ? [...state.items, ...got] : got;
  state.hasMore = state.tab !== 'new' && got.length === PAGE;
  state.cur = Math.min(state.cur, Math.max(0, state.items.length - 1));
  renderItems();
}
$('#load-more').addEventListener('click', () => loadItems({ more: true }));

function renderItems() {
  const list = $('#items');
  list.replaceChildren(...state.items.map((it, i) => itemEl(it, i)));
  const empty = $('#empty');
  empty.hidden = state.items.length > 0;
  empty.textContent = { new: 'Inbox zero. New posts arrive every 15 minutes.', approved: 'Nothing approved yet. Approve posts from the Inbox.', skipped: 'Nothing skipped.' }[state.tab];
  $('#skip-all').hidden = state.tab !== 'new' || !state.items.length;
  $('#load-more').hidden = !state.hasMore;
  $('#keys').hidden = state.tab !== 'new';
  markCurrent(false);
}

function itemEl(it, i) {
  const src = srcOf(it.source_id);
  const isX = src.kind === 'x';
  const tab = state.tab;
  const noteBox = h('div', { class: 'note-field', hidden: tab === 'new' && !it._noteOpen },
    h('textarea', {
      rows: 2,
      placeholder: 'Optional: one line on why this matters (shown on the site)',
      onblur: (e) => tab !== 'new' && saveNote(it, e.target.value),
      onkeydown: (e) => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); tab === 'new' ? decide(it, 'approved', e.target.value) : e.target.blur(); }
        if (e.key === 'Escape') e.target.blur();
      },
    }, it.note ?? ''),
    tab === 'new' ? h('div', { class: 'note-hint' }, 'Enter approves with this note · Esc to leave') : null,
  );

  const actions =
    tab === 'new'
      ? [
          h('button', { class: 'btn btn-small btn-approve', onclick: () => decide(it, 'approved', $('textarea', noteBox).value) }, 'Approve'),
          h('button', { class: 'btn btn-small', onclick: () => decide(it, 'skipped') }, 'Skip'),
          h('button', { class: 'btn btn-small btn-ghost', onclick: () => openNote(i) }, 'Add note'),
        ]
      : tab === 'approved'
        ? [h('button', { class: 'btn btn-small', onclick: () => decide(it, 'new') }, 'Back to inbox'), h('button', { class: 'btn btn-small btn-ghost', onclick: () => decide(it, 'skipped') }, 'Skip')]
        : [h('button', { class: 'btn btn-small', onclick: () => decide(it, 'new') }, 'Back to inbox'), h('button', { class: 'btn btn-small btn-ghost', onclick: () => decide(it, 'approved') }, 'Approve')];

  return h('li', { class: 'item', dataset: { i } , onclick: () => { state.cur = i; markCurrent(false); } },
    h('div', { class: 'item-body' },
      h('div', { class: 'meta' },
        h('span', { class: 'src' }, src.name),
        h('span', { class: `badge badge-${src.kind}` }, LABEL[src.kind]),
        it.extra?.repost ? h('span', { class: 'tag' }, 'Repost') : null,
        it.threadMore ? h('a', { class: 'tag', href: it.url, target: '_blank', rel: 'noopener', title: 'Open the thread on X' }, `Thread · ${it.threadMore} more`) : null,
        h('time', { datetime: it.date, title: new Date(it.date).toLocaleString() }, ago(it.date)),
        tab === 'approved' ? h('span', { class: `tag ${it.published ? 'live' : ''}` }, it.published ? 'On site' : 'Not published') : null,
      ),
      h('a', { class: `title${isX ? ' post' : ''}`, href: it.url, target: '_blank', rel: 'noopener' }, it.title),
      it.excerpt ? h('p', { class: 'excerpt' }, it.excerpt) : null,
      tab === 'new' ? null : noteBox,
      tab === 'new' ? noteBox : null,
      h('div', { class: 'actions' }, ...actions),
    ),
    it.thumbnail ? h('a', { class: 'thumb', href: it.url, target: '_blank', rel: 'noopener', tabindex: '-1' }, h('img', { src: it.thumbnail, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })) : null,
  );
}

function markCurrent(scroll = true) {
  $$('#items .item').forEach((el, i) => el.classList.toggle('current', i === state.cur && state.tab === 'new'));
  if (scroll) $(`#items .item[data-i="${state.cur}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function openNote(i) {
  state.cur = i;
  const el = $(`#items .item[data-i="${i}"]`);
  const box = $('.note-field', el);
  box.hidden = false;
  $('textarea', box).focus();
  markCurrent();
}

async function decide(it, status, note) {
  const el = $(`#items .item[data-i="${state.items.indexOf(it)}"]`);
  el?.classList.add('leaving');
  try {
    await api(`/api/items/${it.id}`, { method: 'PATCH', body: { status, ...(note !== undefined ? { note } : {}) } });
  } catch (err) {
    el?.classList.remove('leaving');
    return toast(`Couldn't save: ${err.message}`);
  }
  state.last = { it, prev: state.tab };
  const verb = { approved: 'Approved', skipped: 'Skipped', new: 'Moved to inbox' }[status];
  toast(verb, status !== 'new' ? () => undo() : null);
  setTimeout(async () => {
    state.items = state.items.filter((x) => x !== it);
    renderItems();
    refreshState();
  }, 150);
}

async function undo() {
  const last = state.last;
  if (!last) return;
  state.last = null;
  await api(`/api/items/${last.it.id}`, { method: 'PATCH', body: { status: last.prev } });
  await loadItems();
  refreshState();
}

async function saveNote(it, value) {
  if ((it.note ?? '') === value.trim()) return;
  try {
    await api(`/api/items/${it.id}`, { method: 'PATCH', body: { note: value } });
    it.note = value.trim();
    toast('Note saved');
    refreshState();
  } catch (err) {
    toast(`Couldn't save note: ${err.message}`);
  }
}

// ---------- toast ----------
let toastTimer;
function toast(msg, onUndo) {
  const t = $('#toast');
  t.replaceChildren(h('span', {}, msg), onUndo ? h('button', { onclick: () => { t.hidden = true; onUndo(); } }, 'Undo') : null);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 4000);
}

// ---------- sources ----------
async function renderNotify() {
  const n = await api('/api/notify');
  const info = $('#notify-info');
  if (!n.ntfyTopic) {
    info.textContent = 'Desktop notifications only. Add an ntfy topic in studio/data/settings.json for phone notifications.';
    return;
  }
  info.replaceChildren(
    'Subscribe to the topic ',
    h('code', {}, n.ntfyTopic),
    ' in the ntfy app (server ',
    h('code', {}, n.ntfyServer),
    ') to get a notification when new posts arrive. Keep the topic name private.',
  );
}
$('#notify-test').addEventListener('click', async () => {
  await api('/api/notify/test', { method: 'POST', body: {} });
  toast('Test notification sent');
});

function renderSources() {
  const wrap = $('#source-list');
  wrap.replaceChildren(
    ...GROUPS.flatMap(([g, title]) => {
      const list = state.sources.filter((s) => s.group === g);
      if (!list.length) return [];
      return [h('h3', { class: 'group-title' }, `${title} (${list.length})`), ...list.map(sourceRow)];
    }),
  );
}

function sourceRow(s) {
  const st = s.status;
  const health = !st
    ? h('div', { class: 'health muted' }, 'Not checked yet')
    : st.last_error
      ? h('div', { class: 'health bad' }, `Failing: ${st.last_error} (${ago(st.last_error_at)})`)
      : h('div', { class: 'health ok' }, `OK, ${st.last_count ?? 0} recent posts · checked ${ago(st.last_ok)}`);
  return h('div', { class: 'srow' },
    h('div', {},
      h('div', {}, h('a', { class: 'srow-name', href: s.url, target: '_blank', rel: 'noopener' }, s.name), ' ', h('span', { class: `badge badge-${s.kind}` }, LABEL[s.kind])),
      h('div', { class: 'srow-sub' }, [s.author, s.handle ? `@${s.handle}` : null, s.feed].filter(Boolean).join(' · ')),
      h('div', { class: 'srow-note' }, s.note),
      health,
    ),
    h('div', { class: 'srow-actions' },
      h('button', { class: 'icon-btn', title: 'Move up', 'aria-label': `Move ${s.name} up`, onclick: () => move(s, 'up') }, '↑'),
      h('button', { class: 'icon-btn', title: 'Move down', 'aria-label': `Move ${s.name} down`, onclick: () => move(s, 'down') }, '↓'),
      h('button', { class: 'icon-btn', onclick: () => openSourceDialog(s, 'edit') }, 'Edit'),
      h('button', { class: 'icon-btn danger', onclick: () => removeSource(s) }, 'Remove'),
    ),
  );
}

async function move(s, direction) {
  await api(`/api/sources/${s.id}/move`, { method: 'POST', body: { direction } });
  await refreshState();
  renderSources();
}

async function removeSource(s) {
  if (!confirm(`Remove ${s.name} from the list? Its unreviewed posts leave the inbox; posts you approved or skipped are kept.`)) return;
  await api(`/api/sources/${s.id}`, { method: 'DELETE', body: {} });
  await refreshState();
  renderSources();
  toast(`Removed ${s.name}`);
}

function openSourceDialog(src, mode) {
  state.editing = { src, mode };
  const f = $('#source-form');
  $('#source-dialog-title').textContent = mode === 'edit' ? `Edit ${src.name}` : 'Add source';
  for (const k of ['name', 'kind', 'author', 'handle', 'url', 'feed', 'note']) f.elements[k].value = src[k] ?? '';
  syncKind();
  const sample = $('#sample');
  sample.hidden = !src.sample?.length;
  if (src.sample?.length) sample.replaceChildren(h('strong', {}, 'Latest from this feed'), h('ul', {}, ...src.sample.map((x) => h('li', {}, `${x.title} (${ago(x.date)})`))));
  $('#source-error').hidden = true;
  $('#source-dialog').showModal();
  (mode === 'edit' ? f.elements.note : f.elements.name).focus();
}

function syncKind() {
  const f = $('#source-form');
  const isX = f.elements.kind.value === 'x';
  $('.x-only', f).hidden = !isX;
  $('.feed-only', f).hidden = isX;
  f.elements.handle.required = isX;
}

$('#source-form').elements.kind.addEventListener('change', syncKind);

$('#source-form').addEventListener('submit', async (e) => {
  if (e.submitter?.value !== 'save') return;
  e.preventDefault();
  const f = e.target;
  const source = Object.fromEntries(['name', 'kind', 'author', 'handle', 'url', 'feed', 'note'].map((k) => [k, f.elements[k].value]));
  const { src, mode } = state.editing;
  try {
    if (mode === 'edit') await api(`/api/sources/${src.id}`, { method: 'PUT', body: { source } });
    else await api('/api/sources', { method: 'POST', body: { source: { ...source, id: src.id }, position: 'top' } });
    $('#source-dialog').close();
    $('#detect-input').value = '';
    await refreshState();
    renderSources();
    toast(mode === 'edit' ? 'Saved' : `Added ${source.name}. Checking it now.`);
  } catch (err) {
    const el = $('#source-error');
    el.textContent = err.message;
    el.hidden = false;
  }
});

$('#detect-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#detect-input').value;
  const btn = $('button', e.target);
  const err = $('#detect-error');
  err.hidden = true;
  btn.disabled = true;
  btn.textContent = 'Looking up…';
  try {
    const draft = await api('/api/sources/detect', { method: 'POST', body: { input } });
    openSourceDialog(draft, 'add');
  } catch (ex) {
    err.textContent = ex.message;
    err.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Look up';
  }
});

// ---------- tabs, filters, buttons ----------
function setTab(tab) {
  state.tab = tab;
  history.replaceState(null, '', tab === 'new' ? location.pathname : `#${tab}`);
  state.cur = 0;
  $$('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  $('#items-view').hidden = tab === 'sources';
  $('#sources-view').hidden = tab !== 'sources';
  if (tab === 'sources') { renderSources(); renderNotify(); }
  else loadItems();
}
$$('.tabs button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));

$$('.chips button').forEach((b) =>
  b.addEventListener('click', () => {
    state.group = b.dataset.group;
    $$('.chips button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    loadItems();
  }),
);
$('#source-filter').addEventListener('change', (e) => { state.source = e.target.value; loadItems(); });

$('#skip-all').addEventListener('click', async () => {
  const n = state.items.length;
  if (!confirm(`Skip all ${n} posts shown?`)) return;
  await api('/api/items/bulk', { method: 'POST', body: { ids: state.items.map((i) => i.id), status: 'skipped' } });
  await loadItems();
  refreshState();
  toast(`Skipped ${n}`);
});

$('#poll-now').addEventListener('click', async () => {
  await api('/api/poll', { method: 'POST', body: {} });
  refreshState();
  watchPoll();
});

$('#publish').addEventListener('click', async (e) => {
  const btn = e.target;
  btn.disabled = true;
  btn.textContent = 'Tagging stories and publishing…';
  try {
    const r = await api('/api/publish', { method: 'POST', body: {} });
    const tagNote = r.stories?.error ? ` Story tagging failed: ${r.stories.error}` : r.stories?.failed ? ` Story tagging failed for ${r.stories.failed} day(s); kept the old tags.` : '';
    toast((r.pushed ? `Published ${r.count} picks. Netlify is rebuilding the site (about a minute).` : `Saved ${r.count} picks, but not pushed: ${r.reason ?? 'nothing new to commit'}`) + tagNote);
  } catch (err) {
    toast(`Publish failed: ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Publish';
    refreshState();
    if (state.tab === 'approved') loadItems();
  }
});

// Refresh the inbox when a check finishes.
let pollWatch;
function watchPoll() {
  clearInterval(pollWatch);
  pollWatch = setInterval(async () => {
    const s = await refreshState();
    if (!s.polling) {
      clearInterval(pollWatch);
      if (state.tab !== 'sources') loadItems();
      else renderSources();
    }
  }, 2000);
}

// ---------- keyboard ----------
document.addEventListener('keydown', (e) => {
  if (state.tab !== 'new' || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.closest('input, textarea, select, dialog')) return;
  const it = state.items[state.cur];
  const k = e.key;
  if (k === 'j' || k === 'ArrowDown') { state.cur = Math.min(state.cur + 1, state.items.length - 1); markCurrent(); }
  else if (k === 'k' || k === 'ArrowUp') { state.cur = Math.max(state.cur - 1, 0); markCurrent(); }
  else if (k === 'a' && it) decide(it, 'approved', $(`#items .item[data-i="${state.cur}"] textarea`)?.value);
  else if (k === 's' && it) decide(it, 'skipped');
  else if (k === 'n' && it) { e.preventDefault(); openNote(state.cur); }
  else if (k === 'o' && it) window.open(it.url, '_blank', 'noopener');
  else if (k === 'u') undo();
  else return;
  e.preventDefault();
});

// ---------- boot ----------
await refreshState();
if (polling) watchPoll();
setTab(['approved', 'skipped', 'sources'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'new');
setInterval(async () => {
  const before = Number($('[data-count="new"]').textContent || 0);
  const s = await refreshState();
  if (s.polling) watchPoll();
  else if (state.tab === 'new' && (s.counts.new || 0) !== before && !document.activeElement?.closest('textarea')) loadItems();
}, 60_000);
