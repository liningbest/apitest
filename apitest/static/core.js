// ============================================================ i18n
i18nBoot();
document.getElementById('lang-sel').value = LANG;
document.getElementById('lang-sel').onchange = (e) => setLang(e.target.value);
// ============================================================ utils
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const fmtS = (x) => (!x || x <= 0 ? '-' : x < 1 ? Math.round(x * 1000) + 'ms' : x.toFixed(2) + 's');
const fmtN = (x, d = 1) => (!x || x <= 0 ? '-' : Number(x).toFixed(d));
const fmtCost = (x) => {
  const cny = S.defaults.currency === 'CNY' && +S.defaults.exchange > 0;
  return x == null ? '—' : (cny ? '¥' : '$') + (x * (cny ? S.defaults.exchange : 1)).toFixed(x < 0.01 ? 6 : 4);
};
function estimatedCost(budget) {
  if (!budget || (budget.unpriced > 0 && budget.unpriced === budget.requests)) return '—';
  return fmtCost(budget.estimated_usd);
}
const cTtft = (x) => (x <= 0 ? 'mu' : x < 0.6 ? 'g' : x < 1.5 ? 'y' : 'r');
const cTps = (x) => (x <= 0 ? 'mu' : x >= 60 ? 'g' : x >= 25 ? 'y' : 'r');
const cRate = (r) => (r >= 0.99 ? 'g' : r >= 0.9 ? 'y' : 'r');
const PALETTE = [
  '#1f6f8b',
  '#c05621',
  '#2f855a',
  '#b83280',
  '#5a67d8',
  '#b7791f',
  '#c53030',
  '#319795',
  '#805ad5',
  '#718096',
];
const hasChart = typeof Chart !== 'undefined';
const provBadge = (p) => `<span class="badge badge-${esc(p || 'auto')}">${esc(p || 'auto')}</span>`;
const modelsOf = (ep) => {
  const m = (ep && (ep.models ?? ep.model)) || [];
  return Array.isArray(m)
    ? m.map(String)
    : String(m)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(Error(data.error || 'HTTP ' + r.status), { status: r.status });
  return data;
}
function toast(msg, type = 'info', ms = 3200) {
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => {
    t.style.opacity = '0';
    t.style.transition = '.3s';
    setTimeout(() => t.remove(), 300);
  }, ms);
}
function confirmDlg(title, body) {
  return new Promise((res) => {
    $('#cf-title').textContent = title;
    $('#cf-body').textContent = body;
    const d = $('#dlg-confirm');
    d.showModal();
    d.oncancel = () => res(false);
    const done = (v) => {
      d.close();
      $('#cf-yes').onclick = $('#cf-no').onclick = null;
      res(v);
    };
    $('#cf-yes').onclick = () => done(true);
    $('#cf-no').onclick = () => done(false);
  });
}
function showText(title, text) {
  $('#tx-title').textContent = title;
  $('#tx-body').textContent = text;
  $('#dlg-text').showModal();
}
$('#tx-close').onclick = () => $('#dlg-text').close();
const store = {
  get(k, d) {
    try {
      return JSON.parse(localStorage.getItem('apitest.' + k)) ?? d;
    } catch (e) {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('apitest.' + k, JSON.stringify(v));
    } catch (e) {}
  },
};

// ============================================================ theme
function applyTheme(t) {
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#theme-btn').textContent = dark ? '浅色' : '深色';
  $$('#theme-seg button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  store.set('theme', t);
  if (hasChart) {
    Chart.defaults.color = dark ? '#a19e93' : '#625f56';
    Chart.defaults.borderColor = dark ? '#2f302b' : '#e6e3da';
    Chart.defaults.font.family = getComputedStyle(document.documentElement).getPropertyValue('--mono');
    Chart.defaults.font.size = 11;
    for (const c of Object.values(S.charts)) c.update();
  }
}
$('#theme-btn').onclick = () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
$$('#theme-seg button').forEach((b) => (b.onclick = () => applyTheme(b.dataset.t)));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (store.get('theme', 'auto') === 'auto') applyTheme('auto');
});

// ============================================================ state & router
const S = {
  endpoints: {},
  defaults: {},
  presets: {},
  selected: new Set(),
  run: null,
  es: null,
  charts: {},
  cards: {},
  live: {},
  prev: {},
  sort: { key: null, asc: true },
  lastSnap: null,
  histRuns: [],
  histSel: new Set(),
  modelCache: [],
  pickerModels: [],
};
const pageSelector = $('#page-sel');
pageSelector.setAttribute('aria-label', tr('页面'));
for (const link of $$('nav a')) {
  pageSelector.add(new Option(link.firstChild.textContent.trim(), link.dataset.page));
}
pageSelector.onchange = () => (location.hash = '#/' + pageSelector.value);
function route() {
  S.replay = null;
  $('#replay-loading').hidden = true;
  if ($('#results').hidden) $('#results-empty').hidden = false;
  const [p0, qs] = (location.hash.replace('#/', '') || 'overview').split('?');
  const p = p0 || 'overview',
    q = new URLSearchParams(qs || '');
  $$('.page').forEach((s) => s.classList.toggle('active', s.dataset.page === p));
  $$('nav a').forEach((a) => a.classList.toggle('active', a.dataset.page === p));
  pageSelector.value = p;
  $('nav a.active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  if (p === 'overview') home().catch(err);
  if (p === 'monitor') monitorPage().catch(err);
  if (p === 'models') {
    renderModels();
    loadStats(1).then(renderModels).catch(err);
  }
  if (p === 'endpoints') loadStats(1).then(renderEndpoints).catch(err);
  if (p === 'run' && q.get('replay')) replayRun(q.get('replay'), q.get('only'));
  if (p === 'history')
    loadHistory().then(() => {
      if (q.get('show')) showHistory(q.get('show'));
    });
  if (p === 'endpoints') renderEndpoints();
  if (p === 'ping') {
    renderPingEps();
    loadPingHistory();
  }
  if (p === 'settings') renderSettings();
}
addEventListener('hashchange', route);

// ============================================================ config
async function loadConfig() {
  const c = await api('/api/config');
  S.endpoints = c.endpoints || {};
  S.defaults = c.defaults || {};
  S.presets = c.presets || {};
  S.cfg = c;
  $('#cfg-status').textContent = c.exists ? c.path.split('/').pop() : '未创建配置文件';
  $('#cfg-status').title = c.path || '';
  $('#presets').innerHTML = Object.entries(S.presets)
    .map(([k, v]) => `<button data-p="${k}" title="${esc(v.desc)}">${k}</button>`)
    .join('');
  $$('#presets button').forEach((b) => (b.onclick = () => setPreset(b.dataset.p)));
  $('#s-preset').innerHTML = Object.keys(S.presets)
    .map((k) => `<option value="${k}">${k}</option>`)
    .join('');
  const d = S.defaults;
  if (d.rounds) $('#o-rounds').value = d.rounds;
  if (d.concurrency) $('#o-concurrency').value = d.concurrency;
  if (d.max_tokens) $('#o-max_tokens').value = d.max_tokens;
  if (d.timeout) $('#o-timeout').value = d.timeout;
  if (d.system) $('#o-system').value = d.system;
  if (d.proxy) $('#o-proxy').value = d.proxy;
  setPreset(d.prompt_preset && S.presets[d.prompt_preset] ? d.prompt_preset : 'medium', false);
  restoreOpts();
  loadPlans();
  refreshAll();
}
function refreshAll() {
  renderTargets();
  renderEndpoints();
  refreshEpSelects();
  $('#nav-ep-cnt').textContent = Object.keys(S.endpoints).length || '';
}
async function saveEndpoints(msg = '已保存到配置文件') {
  try {
    const r = await api('/api/config', { method: 'POST', body: JSON.stringify({ endpoints: S.endpoints }) });
    S.endpoints = r.endpoints;
    S.cfg.path = r.path;
    $('#cfg-status').textContent = r.path.split('/').pop();
    if (msg) toast(msg, 'ok', 1800);
  } catch (e) {
    toast('保存失败: ' + e.message, 'err');
    S.endpoints = (await api('/api/config')).endpoints;
  }
  refreshAll();
}
function refreshEpSelects() {
  selectEndpointControls();
}
