let stats = { checks: [], samples: [], tasks: [] },
  fetched = {},
  fetchSerial = 0;
const modelKey = (n, m) => n + '|' + m;
const checkedModels = new Set();
const findings = new Map();
function updateModel(r, at = Date.now() / 1000) {
  const key = modelKey(r.endpoint, r.model);
  if (!findings.has(key) || findings.get(key).at <= at) findings.set(key, { ...r, at });
}
async function loadStats(days) {
  const s = await api('/api/status?days=' + days);
  stats = s;
  for (const x of s.checks)
    if (x.kind === 'batch') updateModel({ ...x.data, endpoint: x.endpoint, model: x.model }, x.at);
  return s;
}
function modelRows() {
  const q = val('m-search').trim().toLowerCase(),
    selected = val('m-ep');
  return enabled()
    .filter((n) => !selected || n === selected)
    .flatMap((n) => {
      const list = new Map(modelsOf(S.endpoints[n]).map((id) => [id, { id }]));
      for (const m of fetched[n] || []) list.set(m.id, m);
      return [...list.values()]
        .filter((m) => [m.id, m.name, n].join(' ').toLowerCase().includes(q))
        .map((m) => ({
          endpoint: n,
          model: m.id,
          info: m,
          key: modelKey(n, m.id),
          result: findings.get(modelKey(n, m.id)),
        }));
    });
}
function outcome(r) {
  if (!r) return '未检测';
  return r.ok
    ? '可用'
    : { 401: '鉴权失败', 403: '无权限', 404: '路径或模型不存在', 429: '限流', 502: '网关异常' }[r.status_code] ||
        { timeout: '超时', empty: '空响应', incomplete: '不完整', reasoning_only: '仅思考' }[r.error_kind] ||
        '失败';
}
function renderModels() {
  const list = modelRows(),
    shown = list.filter((x) => checkedModels.has(x.key)),
    good = list.filter((x) => x.result?.ok);
  $('#m-batch').textContent = checkedModels.size
    ? '检测选中 (' + shown.length + ')'
    : '检测全部筛选 (' + list.length + ')';
  $('#m-title').textContent = (val('m-ep') || '全部端点') + ' · ' + list.length + ' 个模型';
  $('#m-info').textContent =
    `已选 ${shown.length} · 可用 ${good.length} · 异常 ${list.filter((x) => x.result && !x.result.ok).length} · 未测 ${list.filter((x) => !x.result).length}`;
  const el = $('#m-list');
  el.innerHTML = list.length
    ? table(
        [
          '',
          '模型 ID',
          '端点',
          '状态',
          'TTFT',
          'tok/s',
          '工具调用',
          '输入 / 输出 USD',
          '最近检测',
          '操作',
          '名称 / 所有者',
          '创建',
          '错误',
        ],
        list.map(({ endpoint: n, model: m, key, info, result: r }, i) => {
          const price = S.endpoints[n].price?.[m];
          const tool = stats.checks.find((x) => x.endpoint === n && x.model === m && x.kind === 'tool');
          return [
            `<input type="checkbox" data-check="${i}" ${checkedModels.has(key) ? 'checked' : ''}>`,
            `<code>${esc(m)}</code>`,
            esc(n),
            r ? statusPill(r.ok, outcome(r)) : '未检测',
            fmtS(r?.ttft),
            fmtN(r?.tps) + (r?.tokens_estimated ? ' 估' : ''),
            tool ? statusPill(tool.data.ok) : '—',
            price ? esc((price.input ?? price[0]) + ' / ' + (price.output ?? price[1])) : '—',
            stamp(r?.at),
            `<button class="btn btn-sm" data-test="${i}">快速测速</button> <button class="btn btn-sm" data-add="${i}">加入测试</button> <button class="btn btn-sm" data-lab="${i}">体检</button>`,
            esc(info.name),
            esc(
              typeof info.created === 'number' ? new Date(info.created * 1000).toLocaleDateString() : info.created,
            ),
            esc(r?.error),
          ];
        }),
      )
    : empty('暂无模型，请添加端点或拉取模型列表');
  $$('[data-check]', el).forEach(
    (c) =>
      (c.onchange = () => {
        const k = list[+c.dataset.check].key;
        c.checked ? checkedModels.add(k) : checkedModels.delete(k);
        renderModels();
      }),
  );
  for (const act of ['test', 'add', 'lab'])
    $$('[data-' + act + ']', el).forEach(
      (b) =>
        (b.onclick = () => {
          const x = list[+b.dataset[act]];
          if (act === 'test') batchModels([x]);
          else if (act === 'lab') openLab(x.endpoint, x.model);
          else addModels([x]);
        }),
    );
}
async function addModels(list, go = false) {
  if (!list.length) return toast('请先选择模型', 'err');
  for (const { endpoint: n, model: m, key } of list) {
    const ep = S.endpoints[n];
    ep.models = [...new Set([...modelsOf(ep), m])];
    S.selected.add(key);
  }
  await saveEndpoints();
  saveOpts();
  renderModels();
  if (go) {
    location.hash = '#/run';
    setCollapsed(false);
  }
}
function batchModels(list) {
  if (!list.length) return toast('无匹配模型', 'err');
  watchJob('m', {
    mode: 'batch',
    targets: list.map(({ endpoint, model }) => ({ endpoint, model })),
    max_requests: val('m-max'),
    budget: val('m-budget'),
    proxy: val('o-proxy'),
    insecure: $('#o-insecure').checked,
  });
}
$('#m-ep').onchange = () => {
  fetchSerial++;
  $('#m-status').textContent = '';
  checkedModels.clear();
  renderModels();
};
$('#m-search').oninput = renderModels;
$('#m-fetch').onclick = async () => {
  const serial = ++fetchSerial,
    ep = val('m-ep'),
    failures = [];
  $('#m-status').textContent = '拉取中…';
  for (const endpoint of ep ? [ep] : enabled()) {
    try {
      const data = await post('/api/models', {
        endpoint,
        proxy: val('o-proxy'),
        insecure: $('#o-insecure').checked,
      });
      if (serial !== fetchSerial) return;
      fetched[endpoint] = data.models;
    } catch (e) {
      failures.push(endpoint + ' · ' + e.message);
    }
    if (serial !== fetchSerial) return;
    renderModels();
  }
  $('#m-status').textContent = failures.join(' · ') || '完成';
};
$('#m-all').onclick = () => {
  modelRows().forEach((x) => checkedModels.add(x.key));
  renderModels();
};
$('#m-clear').onclick = () => {
  checkedModels.clear();
  renderModels();
};
$('#m-batch').onclick = () => {
  const list = modelRows(),
    sel = list.filter((x) => checkedModels.has(x.key));
  batchModels(checkedModels.size ? sel : list);
};
$('#m-retry').onclick = () => batchModels(modelRows().filter((x) => x.result && !x.result.ok));
$('#m-available').onclick = () => addModels(modelRows().filter((x) => x.result?.ok));
$('#m-compare').onclick = () => {
  const sel = modelRows().filter((x) => checkedModels.has(x.key));
  if (sel.length) S.selected.clear();
  addModels(sel, true);
};
