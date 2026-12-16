function renderEndpoints() {
  const g = $('#ep-grid'),
    names = matchingEndpoints().sort((a, b) => Number(!!S.endpoints[b].star) - Number(!!S.endpoints[a].star));
  if (!names.length && val('ep-search')) {
    g.innerHTML = empty('无匹配');
    return;
  }
  if (!names.length) {
    g.innerHTML =
      '<div class="empty big" style="grid-column:1/-1"><h4>还没有端点</h4><div>点击右上角「添加端点」，填入 Base URL 与 Key，即可拉取模型开始测速</div></div>';
    return;
  }
  g.innerHTML = names
    .map((n) => {
      const ep = S.endpoints[n],
        ms = modelsOf(ep);
      return `<div class="ep-card" data-n="${esc(n)}"><div class="hd"><b>${esc(n)}</b>${provBadge(ep.provider)}<span class="muted" style="margin-left:auto">${ms.length} 个模型</span></div>
    <div class="url" title="${esc(ep.base_url || '')}">${esc(ep.base_url || '（默认）')}</div>
    <div class="models">${ms
      .slice(0, 8)
      .map((m) => `<span>${esc(m)}</span>`)
      .join(
        '',
      )}${ms.length > 8 ? `<span>+${ms.length - 8}</span>` : ''}${!ms.length ? '<span class="muted">无模型</span>' : ''}</div>
    ${endpointHealth(n, ep)}<div class="qt" data-qt></div>
    <div class="acts"><button class="btn btn-sm btn-primary" data-act="test">快速测试</button><button class="btn btn-sm" data-act="edit">编辑</button><button class="btn btn-sm" data-act="models">拉取模型</button><button class="btn btn-sm" data-act="lab">体检</button><button class="btn btn-sm" data-act="dup">复制</button><button class="btn btn-sm btn-ghost btn-danger" data-act="del">删除</button></div></div>`;
    })
    .join('');
  $$('#ep-grid .ep-card').forEach((card) => {
    const n = card.dataset.n;
    card.querySelector('[data-act=lab]').onclick = () => openLab(n);
    for (const act of ['test', 'lab', 'models'])
      card.querySelector('[data-act=' + act + ']').disabled = !!S.endpoints[n].disabled;
    card.querySelector('[data-act=edit]').onclick = () => openEpDialog(n);
    card.querySelector('[data-act=models]').onclick = () => {
      $('#m-ep').value = n;
      location.hash = '#/models';
      setTimeout(() => $('#m-fetch').click(), 50);
    };
    card.querySelector('[data-act=dup]').onclick = () => {
      let k = n + '-copy',
        i = 2;
      while (S.endpoints[k]) k = `${n}-copy${i++}`;
      S.endpoints[k] = JSON.parse(JSON.stringify(S.endpoints[n]));
      saveEndpoints(`已复制为 ${k}`);
    };
    card.querySelector('[data-act=del]').onclick = async () => {
      if (await confirmDlg('删除端点', `确定删除端点「${n}」？该操作会写入配置文件。`)) {
        delete S.endpoints[n];
        [...S.selected].filter((k) => k.startsWith(n + '|')).forEach((k) => S.selected.delete(k));
        saveEndpoints('已删除');
      }
    };
    card.querySelector('[data-act=test]').onclick = () =>
      quickTest(
        n,
        modelsOf(S.endpoints[n])[0],
        card.querySelector('[data-qt]'),
        card.querySelector('[data-act=test]'),
      );
  });
}
async function quickTest(endpoint, model, out, btn) {
  if (!model) return toast('该端点没有模型', 'err');
  if (S.run) return toast('已有测速在进行中', 'err');
  btn.disabled = true;
  out.innerHTML = `<span class="spin"></span> 正在测试 ${esc(model)}…`;
  try {
    const r = await startRun(
      [{ endpoint, model }],
      { preset: 'short', rounds: 1, concurrency: 1, stream: true, timeout: 60, no_history: true, tag: 'quick' },
      true,
    );
    let snap;
    for (let i = 0; i < 240; i++) {
      await sleep(500);
      snap = await api('/api/run/' + r.id);
      if (snap.status !== 'running') break;
    }
    const s = snap.summaries[0],
      res = snap.results[0];
    if (s && s.ok)
      out.innerHTML = `<span class="g">OK</span> · TTFT <b>${fmtS(s.ttft.mean)}</b> · ${fmtN(s.tps.mean)} tok/s · 总 ${fmtS(s.total.mean)} <span class="mu">(${esc(model)})</span>`;
    else
      out.innerHTML = `<span class="r">FAIL</span> <span class="mu">${esc(res ? res.error : snap.error || '未知错误')}</span>`;
  } catch (e) {
    out.innerHTML = `<span class="r">${esc(e.message)}</span>`;
  }
  btn.disabled = false;
}
$('#btn-ep-add').onclick = () => openEpDialog(null);
$('#btn-ep-import').onclick = async () => {
  if (
    Object.keys(S.endpoints).length &&
    !(await confirmDlg('从示例导入', '会把示例中的 openai / anthropic / gemini 端点加入（不覆盖同名端点）。'))
  )
    return;
  const ex = {
    openai: {
      provider: 'openai',
      base_url: 'https://api.openai.com/v1',
      api_key: '${OPENAI_API_KEY}',
      models: ['gpt-4o-mini', 'gpt-4o'],
    },
    anthropic: {
      provider: 'anthropic',
      base_url: 'https://api.anthropic.com',
      api_key: '${ANTHROPIC_API_KEY}',
      models: ['claude-sonnet-5', 'claude-haiku-4-5'],
    },
    gemini: {
      provider: 'gemini',
      base_url: 'https://generativelanguage.googleapis.com',
      api_key: '${GEMINI_API_KEY}',
      models: ['gemini-2.5-flash'],
    },
  };
  for (const [k, v] of Object.entries(ex)) if (!S.endpoints[k]) S.endpoints[k] = v;
  saveEndpoints('已导入示例端点，请填入 Key');
};

// ---------- endpoint dialog
let editingName = null;
function openEpDialog(name) {
  editingName = name || null;
  const ep = name ? S.endpoints[name] : {};
  $('#ep-title').textContent = name ? '编辑端点 · ' + name : '添加端点';
  $('#ep-name').value = name || '';
  $('#ep-provider').value = ep.provider || '';
  $('#ep-url').value = ep.base_url || ep.url || '';
  $('#ep-key').value = ep.api_key || ep.key || '';
  $('#ep-key').type = 'password';
  $('#ep-key-toggle').textContent = '显示';
  $('#ep-models').value = modelsOf(ep).join('\n');
  $('#ep-headers').value = ep.headers ? JSON.stringify(ep.headers) : '';
  $('#ep-extra').value = ep.extra_body ? JSON.stringify(ep.extra_body) : '';
  $('#ep-price').value = ep.price ? JSON.stringify(ep.price) : '';
  fillEndpoint(ep);
  $('#ep-err').textContent = '';
  $('#ep-test-info').textContent = '';
  $('#ep-fetch-info').textContent = '';
  $('#ep-delete').hidden = !name;
  S.pickerModels = [];
  $('#ep-picker').hidden = true;
  $('#ep-picker-filter').value = '';
  $('#dlg-ep').showModal();
  setTimeout(() => $(name ? '#ep-url' : '#ep-name').focus(), 50);
}
$('#ep-cancel').onclick = $('#ep-close').onclick = () => $('#dlg-ep').close();
$('#ep-key-toggle').onclick = () => {
  const k = $('#ep-key');
  k.type = k.type === 'password' ? 'text' : 'password';
  $('#ep-key-toggle').textContent = k.type === 'password' ? '显示' : '隐藏';
};
function dialogEp() {
  const ep = {
    _source: editingName,
    active_key: +val('ep-active'),
    keys: val('ep-keys').split('\n').filter(Boolean),
    base_url: $('#ep-url').value.trim(),
    api_key: $('#ep-key').value.trim(),
    models: $('#ep-models')
      .value.split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean),
  };
  const p = $('#ep-provider').value;
  if (p) ep.provider = p;
  const h = $('#ep-headers').value.trim();
  if (h) ep.headers = JSON.parse(h);
  return ep;
}
$('#ep-test').onclick = async () => {
  $('#ep-test-info').innerHTML = '<span class="spin"></span> 测试中…';
  try {
    const ep = dialogEp();
    ep.models = ['-'];
    const r = await api('/api/ping', {
      method: 'POST',
      body: JSON.stringify({
        endpoints: { __tmp__: ep },
        endpoint: '__tmp__',
        rounds: 1,
        insecure: $('#o-insecure').checked,
        proxy: $('#o-proxy').value,
      }),
    });
    const x = r.rows[0];
    $('#ep-test-info').innerHTML = x.error
      ? `<span class="r">${esc(x.error)}</span>`
      : `<span class="${x.status < 400 ? 'g' : 'y'}">HTTP ${x.status}</span> · DNS ${fmtS(x.dns)} · TCP ${fmtS(x.tcp)} · TLS ${fmtS(x.tls)} · 请求 ${fmtS(x.http)}${x.status === 401 || x.status === 403 ? ' <span class="r">（Key 可能无效）</span>' : ''}`;
  } catch (e) {
    $('#ep-test-info').innerHTML = `<span class="r">${esc(e.message)}</span>`;
  }
};
$('#ep-fetch').onclick = async () => {
  $('#ep-err').textContent = '';
  $('#ep-fetch-info').innerHTML = '<span class="spin"></span> 拉取中…';
  $('#ep-fetch').disabled = true;
  try {
    const ep = dialogEp();
    ep.models = ['-'];
    if (!ep.base_url && ep.provider !== 'gemini') throw new Error('请先填写 Base URL');
    const r = await api('/api/models', {
      method: 'POST',
      body: JSON.stringify({
        endpoints: { __tmp__: ep },
        endpoint: '__tmp__',
        insecure: $('#o-insecure').checked,
      }),
    });
    S.pickerModels = r.models;
    $('#ep-fetch-info').textContent = `共 ${r.models.length} 个模型 · ${Math.round(r.elapsed * 1000)}ms，点击勾选`;
    $('#ep-picker').hidden = !r.models.length;
    renderPicker();
  } catch (e) {
    $('#ep-fetch-info').textContent = '';
    $('#ep-err').textContent = '拉取失败: ' + e.message;
  } finally {
    $('#ep-fetch').disabled = false;
  }
};
const epModelsSet = () =>
  new Set(
    $('#ep-models')
      .value.split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean),
  );
const epModelsWrite = (set) => {
  $('#ep-models').value = [...set].join('\n');
};
function renderPicker() {
  const f = $('#ep-picker-filter').value.toLowerCase(),
    have = epModelsSet(),
    list = S.pickerModels.filter((m) => m.id.toLowerCase().includes(f));
  $('#ep-picker-list').innerHTML =
    list
      .map(
        (m) =>
          `<span class="chip ${have.has(m.id) ? 'on' : ''}" data-id="${esc(m.id)}" title="${esc(m.name || '')}">${esc(m.id)}</span>`,
      )
      .join('') || '<span class="muted">无匹配</span>';
  $('#ep-picker-count').textContent =
    `已选 ${[...have].filter((id) => S.pickerModels.some((m) => m.id === id)).length} / ${S.pickerModels.length}`;
  $$('#ep-picker-list .chip').forEach(
    (c) =>
      (c.onclick = () => {
        const s = epModelsSet();
        s.has(c.dataset.id) ? s.delete(c.dataset.id) : s.add(c.dataset.id);
        epModelsWrite(s);
        renderPicker();
      }),
  );
}
$('#ep-picker-filter').oninput = renderPicker;
$('#ep-picker-all').onclick = () => {
  const s = epModelsSet(),
    f = $('#ep-picker-filter').value.toLowerCase();
  S.pickerModels.filter((m) => m.id.toLowerCase().includes(f)).forEach((m) => s.add(m.id));
  epModelsWrite(s);
  renderPicker();
};
$('#ep-picker-none').onclick = () => {
  const s = epModelsSet();
  S.pickerModels.forEach((m) => s.delete(m.id));
  epModelsWrite(s);
  renderPicker();
};
$('#ep-models').addEventListener('input', () => {
  if (S.pickerModels.length) renderPicker();
});
$('#ep-delete').onclick = async () => {
  if (editingName && (await confirmDlg('删除端点', `确定删除端点「${editingName}」？`))) {
    delete S.endpoints[editingName];
    [...S.selected].filter((k) => k.startsWith(editingName + '|')).forEach((k) => S.selected.delete(k));
    $('#dlg-ep').close();
    saveEndpoints('已删除');
  }
};
$('#ep-save').onclick = () => {
  const name = $('#ep-name').value.trim(),
    err = (m) => {
      $('#ep-err').textContent = m;
    };
  if (!name) return err('名称不能为空');
  if (name !== editingName && S.endpoints[name]) return err('名称已存在');
  const parseJ = (v, what) => {
    if (!v.trim()) return null;
    try {
      const o = JSON.parse(v);
      if (typeof o !== 'object') throw 0;
      return o;
    } catch (e) {
      throw new Error(what + ' 不是合法 JSON');
    }
  };
  let headers, extra, price;
  try {
    headers = parseJ($('#ep-headers').value, '请求头');
    extra = parseJ($('#ep-extra').value, '请求体');
    price = parseJ($('#ep-price').value, '价格');
  } catch (e) {
    return err(e.message);
  }
  const old = editingName ? S.endpoints[editingName] : {};
  const ep = {
    ...old,
    base_url: $('#ep-url').value.trim(),
    api_key: $('#ep-key').value.trim(),
    models: $('#ep-models')
      .value.split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean),
  };
  delete ep.url;
  delete ep.key;
  delete ep.model;
  const prov = $('#ep-provider').value;
  if (prov) ep.provider = prov;
  else delete ep.provider;
  if (headers) ep.headers = headers;
  else delete ep.headers;
  if (extra) ep.extra_body = extra;
  else delete ep.extra_body;
  if (price) ep.price = price;
  else delete ep.price;
  if (!ep.base_url && ep.provider !== 'gemini') return err('Base URL 不能为空');
  if (editingName && editingName !== name) {
    delete S.endpoints[editingName];
    [...S.selected]
      .filter((k) => k.startsWith(editingName + '|'))
      .forEach((k) => {
        S.selected.delete(k);
        S.selected.add(name + '|' + k.split('|')[1]);
      });
  }
  Object.assign(ep, {
    keys: val('ep-keys')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean),
    active_key: +val('ep-active'),
    group: val('ep-group'),
    tags: val('ep-tags'),
    star: $('#ep-star').checked,
    disabled: $('#ep-disabled').checked,
  });
  S.endpoints[name] = ep;
  $('#dlg-ep').close();
  saveEndpoints();
};

function endpointHealth(n, ep) {
  const samples = stats.samples.filter((x) => x.endpoint === n),
    checks = stats.checks.filter((x) => x.endpoint === n);
  const batch = checks.filter((x) => x.kind === 'batch'),
    last = samples.at(-1) || checks[0]?.data;
  const protocols = checks
    .filter((x) => ['responses', 'openai', 'anthropic', 'gemini'].includes(x.kind) && x.data.ok)
    .map((x) => x.kind);
  return `<div class="ep-health">${ep.star ? '★ ' : ''}${esc([ep.group, ep.tags].filter(Boolean).join(' · '))} ${ep.disabled ? '停用' : last ? statusPill(last.ok) : '待检测'}
 <p>批测可用 ${batch.filter((x) => x.data.ok).length}/${batch.length}　24h ${health(samples)}　TTFT ${fmtS(last?.ttft)}</p>
 <small>${stamp(samples.at(-1)?.at || checks[0]?.at)}　${esc([...new Set(protocols)].join(' / '))}</small><div class="r">${esc(last?.error || (!last?.ok && last?.detail) || '')}</div></div>`;
}
const priceFields = ['input', 'output', 'cached', 'written', 'reasoning', 'multiplier'];
function fillEndpoint(ep) {
  for (const k of ['group', 'tags']) $('#ep-' + k).value = ep[k] || '';
  for (const k of ['disabled', 'star']) $('#ep-' + k).checked = !!ep[k];
  $('#ep-keys').value = (ep.keys || []).join('\n');
  $('#ep-active').value = ep.active_key || 0;
  drawPrices();
}
function drawPrices() {
  const el = $('#price-grid');
  let prices;
  try {
    prices = JSON.parse(val('ep-price') || '{}');
  } catch {
    return;
  }
  const names = [...new Set([...epModelsSet(), ...Object.keys(prices)])];
  el.innerHTML = table(
    ['模型', '输入', '输出', '命中', '写入', '推理', '倍率'],
    names.map((m, i) => [
      esc(m),
      ...priceFields.map(
        (k, j) =>
          `<input class="input" type="number" step="any" min="0" data-row="${i}" data-k="${k}" value="${esc(prices[m]?.[k] ?? prices[m]?.[j] ?? '')}">`,
      ),
    ]),
  );
  el.oninput = () => {
    const p = {};
    $$('input', el).forEach((x) => {
      if (x.value !== '') (p[names[+x.dataset.row]] ??= {})[x.dataset.k] = +x.value;
    });
    $('#ep-price').value = Object.keys(p).length ? JSON.stringify(p) : '';
  };
}
$('#ep-models').addEventListener('input', drawPrices);
$('#ep-price').onchange = drawPrices;
$('#ep-picker').addEventListener('click', drawPrices);

function matchingEndpoints() {
  const q = val('ep-search').toLowerCase();
  return Object.entries(S.endpoints)
    .filter(([n, ep]) => [n, ep.group, ep.tags].join(' ').toLowerCase().includes(q))
    .map(([n]) => n);
}
$('#ep-search').oninput = renderEndpoints;
$('#ep-batch').onclick = async () => {
  const list = matchingEndpoints()
    .filter((n) => !S.endpoints[n].disabled && modelsOf(S.endpoints[n]).length)
    .map((endpoint) => ({ endpoint, model: modelsOf(S.endpoints[endpoint])[0] }));
  if (!list.length) return toast('无可测模型', 'err');
  if (!(await confirmDlg('批量检测', `检测 ${list.length} 个端点的首个模型，沿用模型中心请求和预算上限。`)))
    return;
  $('#m-ep').value = '';
  $('#m-search').value = '';
  location.hash = '#/models';
  batchModels(list);
};
