function renderPingEps() {
  const names = enabled();
  $('#p-eps').innerHTML =
    names.map((n) => `<span class="chip on" data-n="${esc(n)}">${esc(n)}</span>`).join('') ||
    '<span class="muted">暂无端点</span>';
  $$('#p-eps .chip').forEach((c) => (c.onclick = () => c.classList.toggle('on')));
}
$('#p-run').onclick = async () => {
  const names = $$('#p-eps .chip.on').map((c) => c.dataset.n);
  if (!names.length) return toast('请选择端点', 'err');
  $('#p-run').disabled = true;
  $('#p-result').innerHTML = '';
  for (const n of names) {
    const box = document.createElement('div');
    box.className = 'card';
    box.innerHTML = `<div class="card-h"><h3>${esc(n)}</h3><span class="muted"><span class="spin"></span> 诊断中…</span></div>`;
    $('#p-result').appendChild(box);
    try {
      const r = await api('/api/ping', {
        method: 'POST',
        body: JSON.stringify({
          endpoints: S.endpoints,
          endpoint: n,
          rounds: $('#p-n').value,
          proxy: $('#o-proxy').value,
          insecure: $('#o-insecure').checked,
        }),
      });
      const rows = r.rows,
        oks = rows.filter((x) => !x.error),
        avg = (f) => {
          const v = oks.map((x) => x[f]).filter((x) => x > 0);
          return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
        },
        mx = Math.max(...rows.map((x) => x.http), 0.001);
      box.innerHTML =
        timeline(rows) +
        `<div class="card-h"><h3>${esc(n)}</h3><span class="muted">${esc(r.url)} · ${oks.length}/${rows.length} 成功 · 平均 <b class="${cTtft(avg('http'))}">${fmtS(avg('http'))}</b></span></div><div class="tw"><table><thead><tr><th>#</th><th class="l">IP</th><th>DNS</th><th>TCP</th><th>TLS</th><th>HTTP</th><th class="l" style="width:200px">耗时</th><th class="l">状态</th><th class="l">服务器</th></tr></thead><tbody>${rows.map((x, i) => `<tr><td class="mu">${i + 1}</td><td class="l mu">${esc(x.ip)}</td><td>${fmtS(x.dns)}</td><td>${fmtS(x.tcp)}</td><td>${fmtS(x.tls)}</td><td class="${cTtft(x.http)}">${fmtS(x.http)}</td><td class="l"><div class="hbar"><i style="width:${(x.http / mx) * 100}%;background:var(--${x.http < 0.6 ? 'green' : x.http < 1.5 ? 'amber' : 'red'})"></i></div></td><td class="l ${x.error ? 'r' : x.status < 400 ? 'g' : 'y'}">${x.error ? esc(x.error) : 'HTTP ' + x.status}</td><td class="l mu">${esc(x.server)}</td></tr>`).join('')}<tr><td class="mu">均值</td><td></td><td>${fmtS(avg('dns'))}</td><td>${fmtS(avg('tcp'))}</td><td>${fmtS(avg('tls'))}</td><td><b>${fmtS(avg('http'))}</b></td><td colspan="3"></td></tr></tbody></table></div>`;
    } catch (e) {
      box.innerHTML = `<div class="card-h"><h3>${esc(n)}</h3><span class="r">${esc(e.message)}</span></div>`;
    }
  }
  $('#p-run').disabled = false;
  if (names.length === 1) $('#ph-ep').value = names[0];
  loadPingHistory();
};
// ---------- 诊断历史
S.pingHist = [];
S.pingChart = null;
async function loadPingHistory() {
  try {
    S.pingHist = await api('/api/ping/history?last=500');
  } catch (e) {
    $('#ph-list').innerHTML = `<div class="empty r">${esc(e.message)}</div>`;
    return;
  }
  const sel = $('#ph-ep'),
    cur = sel.value,
    eps = [...new Set([...S.pingHist.map((r) => r.endpoint), ...Object.keys(S.endpoints)])].sort();
  sel.innerHTML =
    '<option value="">全部端点</option>' + eps.map((e) => `<option value="${esc(e)}">${esc(e)}</option>`).join('');
  if (eps.includes(cur)) sel.value = cur;
  renderPingHistory();
}
function renderPingHistory() {
  const ep = $('#ph-ep').value,
    last = Math.max(5, +$('#ph-last').value || 50);
  const recs = S.pingHist.filter((r) => !ep || r.endpoint === ep).slice(0, last);
  $('#ph-clear').textContent = ep ? `清空 ${ep}` : '清空全部';
  // 趋势图：单端点时画 DNS/TCP/TLS/HTTP 四条线；全部端点时每个端点一条 HTTP 线
  if (hasChart) {
    if (S.pingChart) S.pingChart.destroy();
    const asc = [...recs].reverse(),
      fam = getComputedStyle(document.documentElement).getPropertyValue('--sans');
    let datasets, labels;
    if (ep) {
      labels = asc.map((r) => r.time.slice(5, 16));
      const mk = (k, name, color) => ({
        label: name,
        data: asc.map((r) => (r.ok ? +((r.avg[k] || 0) * 1000).toFixed(0) : null)),
        borderColor: color,
        backgroundColor: color,
        tension: 0.2,
        borderWidth: 1.5,
        pointRadius: 2,
      });
      datasets = [
        mk('dns', 'DNS', '#718096'),
        mk('tcp', 'TCP', '#b7791f'),
        mk('tls', 'TLS', '#5a67d8'),
        mk('http', 'HTTP', '#1f6f8b'),
      ];
    } else {
      const groups = {};
      asc.forEach((r) => (groups[r.endpoint] = groups[r.endpoint] || []).push(r));
      const times = [...new Set(asc.map((r) => r.time))];
      labels = times.map((t) => t.slice(5, 16));
      datasets = Object.entries(groups).map(([n, rs], i) => ({
        label: n,
        data: times.map((t) => {
          const r = rs.find((x) => x.time === t);
          return r && r.ok ? +((r.avg.http || 0) * 1000).toFixed(0) : null;
        }),
        borderColor: PALETTE[i % PALETTE.length],
        backgroundColor: PALETTE[i % PALETTE.length],
        tension: 0.2,
        borderWidth: 1.5,
        pointRadius: 2,
        spanGaps: true,
      }));
    }
    $('#ph-chart-wrap').hidden = !recs.length;
    if (recs.length)
      S.pingChart = new Chart($('#ph-chart'), {
        type: 'line',
        data: { labels, datasets },
        options: {
          animation: false,
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'nearest', intersect: false },
          plugins: {
            legend: {
              position: 'bottom',
              labels: { boxWidth: 8, boxHeight: 8, usePointStyle: true, pointStyle: 'rect' },
            },
            title: {
              display: true,
              text: tr(ep ? `${ep} · 各阶段耗时趋势 (ms)` : '各端点 HTTP 耗时趋势 (ms)'),
              font: { weight: '600', family: fam },
            },
          },
          scales: { y: { beginAtZero: true, title: { display: true, text: 'ms' } } },
        },
      });
  }
  if (!recs.length) {
    $('#ph-list').innerHTML = '<div class="empty">暂无诊断历史</div>';
    return;
  }
  $('#ph-list').innerHTML =
    `<table><thead><tr><th class="l">时间</th><th class="l">端点</th><th class="l">IP</th><th>DNS</th><th>TCP</th><th>TLS</th><th>HTTP 均值</th><th>HTTP 最大</th><th>成功</th><th class="l">状态</th><th class="l">来源</th><th></th></tr></thead><tbody>${recs.map((r) => `<tr class="click" data-id="${esc(r.id)}"><td class="l">${esc(r.time)}</td><td class="l"><b>${esc(r.endpoint)}</b></td><td class="l mu">${esc(r.ip || '-')}</td><td>${fmtS(r.avg.dns)}</td><td>${fmtS(r.avg.tcp)}</td><td>${fmtS(r.avg.tls)}</td><td class="${cTtft(r.avg.http)}">${fmtS(r.avg.http)}</td><td>${fmtS(r.http_max)}</td><td><span class="pill ${cRate(r.n ? r.ok / r.n : 0)}">${r.ok}/${r.n}</span></td><td class="l ${r.error && !r.ok ? 'r' : r.status < 400 ? 'g' : 'y'}">${r.ok ? 'HTTP ' + r.status : esc((r.error || '').slice(0, 50))}</td><td class="l mu">${esc(r.source || '')}${r.proxy ? ' · 代理' : ''}</td><td><button class="btn btn-sm btn-ghost btn-danger" data-del="${esc(r.id)}">删除</button></td></tr><tr class="sub" data-sub="${esc(r.id)}" hidden><td colspan="12"></td></tr>`).join('')}</tbody></table>`;
  $$('#ph-list tr.click').forEach(
    (tr) =>
      (tr.onclick = (e) => {
        if (e.target.closest('button')) return;
        const sub = $('#ph-list').querySelector(`tr.sub[data-sub="${CSS.escape(tr.dataset.id)}"]`);
        if (!sub.hidden) {
          sub.hidden = true;
          return;
        }
        const r = S.pingHist.find((x) => x.id === tr.dataset.id);
        sub.firstChild.innerHTML = `<table><thead><tr><th>#</th><th class="l">IP</th><th>DNS</th><th>TCP</th><th>TLS</th><th>HTTP</th><th class="l">状态</th></tr></thead><tbody>${(r.rows || []).map((x, i) => `<tr><td class="mu">${i + 1}</td><td class="l mu">${esc(x.ip || '')}</td><td>${fmtS(x.dns)}</td><td>${fmtS(x.tcp)}</td><td>${fmtS(x.tls)}</td><td class="${cTtft(x.http)}">${fmtS(x.http)}</td><td class="l ${x.error ? 'r' : x.status < 400 ? 'g' : 'y'}">${x.error ? esc(x.error) : 'HTTP ' + x.status}</td></tr>`).join('')}</tbody></table><div class="muted" style="padding:6px 12px">${esc(r.url || '')}${r.server ? ' · ' + esc(r.server) : ''}</div>`;
        sub.hidden = false;
      }),
  );
  $$('#ph-list [data-del]').forEach(
    (b) =>
      (b.onclick = async () => {
        if (await confirmDlg('删除记录', '确定删除这条诊断记录？')) {
          await api('/api/ping/history/' + b.dataset.del, { method: 'DELETE' });
          toast('已删除', 'ok');
          loadPingHistory();
        }
      }),
  );
}
$('#ph-ep').onchange = renderPingHistory;
$('#ph-last').onchange = renderPingHistory;
$('#ph-refresh').onclick = loadPingHistory;
$('#ph-clear').onclick = async () => {
  const ep = $('#ph-ep').value;
  if (await confirmDlg('清空诊断历史', ep ? `确定删除端点「${ep}」的全部诊断记录？` : '确定删除全部诊断记录？')) {
    await api('/api/ping/history' + (ep ? '?endpoint=' + encodeURIComponent(ep) : ''), { method: 'DELETE' });
    toast('已清空', 'ok');
    loadPingHistory();
  }
};

// ============================================================ settings page
function renderSettings() {
  const d = S.defaults;
  for (const k of [...Object.keys(limits), 'webhook', 'currency'])
    $('#s-' + k).value = d[k] ?? (k === 'currency' ? 'USD' : '');
  $('#s-save_text').checked = d.save_text !== false;
  loadStats(1).then(
    (s) => ($('#space').textContent = `${s.count} 份报告 · SQLite ${(s.size / 1048576).toFixed(2)} MB`),
  );
  ['rounds', 'concurrency', 'max_tokens', 'timeout', 'proxy', 'system'].forEach(
    (k) => ($('#s-' + k).value = d[k] ?? ''),
  );
  $('#s-preset').value = d.prompt_preset && S.presets[d.prompt_preset] ? d.prompt_preset : 'medium';
  $('#s-cfg-path').textContent = S.cfg?.path || '（未创建，保存时生成 ./apitest.yaml）';
  $('#s-hist-path').textContent = S.cfg?.history_path || '~/.apitest/history.jsonl.sqlite3';
}
$('#s-save').onclick = async () => {
  const d = { ...S.defaults };
  ['rounds', 'concurrency', 'max_tokens', 'timeout'].forEach((k) => {
    const v = $('#s-' + k).value;
    v ? (d[k] = Number(v)) : delete d[k];
  });
  ['proxy', 'system'].forEach((k) => {
    const v = $('#s-' + k).value.trim();
    v ? (d[k] = v) : delete d[k];
  });
  d.prompt_preset = $('#s-preset').value;
  for (const k of Object.keys(limits)) {
    const v = val('s-' + k);
    if (v !== '') d[k] = Number(v);
    else delete d[k];
  }
  d.save_text = $('#s-save_text').checked;
  d.webhook = val('s-webhook');
  d.currency = val('s-currency');
  if (d.currency === 'CNY' && !(d.exchange > 0)) return toast('请填写汇率', 'err');
  if (
    d.retention_days &&
    d.retention_days !== S.defaults.retention_days &&
    !(await confirmDlg('保留期限', '将自动清理超期记录，收藏的报告会保留。'))
  )
    return;

  try {
    const r = await api('/api/config', {
      method: 'POST',
      body: JSON.stringify({ defaults: d, endpoints: S.endpoints }),
    });
    S.cfg.path = r.path;
    S.defaults = r.defaults;
    S.endpoints = r.endpoints;
    for (const k of [
      'rounds',
      'concurrency',
      'max_tokens',
      'timeout',
      'proxy',
      'system',
      'max_requests',
      'budget',
    ])
      $('#o-' + k).value = r.defaults[k] ?? ({ rounds: 5, concurrency: 1, timeout: 120 }[k] || '');
    setPreset(d.prompt_preset, false);
    if (!d.save_text) $('#o-prompt').value = '';
    saveOpts();
    toast('已保存默认参数', 'ok');
    renderSettings();
  } catch (e) {
    toast('保存失败: ' + e.message, 'err');
  }
};
$('#s-raw').onclick = async () => showText('配置文件', await (await fetch('/api/config/raw')).text());
$('#s-clear-hist').onclick = async () => {
  if (await confirmDlg('清空历史', '确定删除全部历史测速记录？不可恢复。')) {
    await api('/api/history', { method: 'DELETE' });
    toast('历史已清空', 'ok');
  }
};

const limits = {
  max_requests: '单次任务请求上限',
  max_parallel: '最大并发',
  budget: '单次预算 USD',
  daily_budget: '每日预算 USD',
  exchange: '1 USD 折合 CNY',
  retention_days: '数据保留天数',
};
$('#limits').innerHTML =
  Object.entries(limits)
    .map(
      ([k, label]) =>
        `<div class="field"><label>${label}</label><input class="input" type="number" step="any" min="0" id="s-${k}"></div>`,
    )
    .join('') + '<p class="muted">留空沿用默认值。费用为估算，不能替代供应商限额。</p>';
$('#backup').onclick = async () => {
  if (!(await confirmDlg('备份配置', '备份文件包含密钥，请妥善保管。'))) return;
  const response = await fetch('/api/backup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!response.ok) return toast('备份失败', 'err');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await response.blob());
  a.download = 'apitest-backup.yaml';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
for (const id of ['merge', 'restore'])
  $('#' + id).onclick = () => {
    const input = $('#yaml');
    input.value = '';
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      if (!(await confirmDlg(file.name, id === 'merge' ? '仅导入未重名端点' : '将替换当前配置。建议先备份。')))
        return;
      try {
        await post('/api/restore', { yaml: await file.text(), merge: id === 'merge' });
        location.reload();
      } catch (e) {
        err(e);
      }
    };
    input.click();
  };
function timeline(rows) {
  const phases = [
    ['dns', 'DNS'],
    ['tcp', 'TCP'],
    ['tls', 'TLS'],
    ['wait', '等待响应'],
    ['read', '读取'],
  ];
  const r = rows.at(-1);
  return `<div class="card-b"><div class="track">${phases.map(([k, v], i) => `<i style="background:${PALETTE[i]};width:${r.http ? (r[k] / r.http) * 100 : 0}%"></i>`).join('')}</div><div class="row">${phases.map(([k, v], i) => `<span style="border-left:3px solid ${PALETTE[i]};padding-left:5px">${v} ${fmtS(r[k])}</span>`).join('')}<strong>${esc(r.error || '模型列表请求成功，生成能力请另行体检')}</strong></div><small>末次请求 · HTTP 为总耗时，代理模式只提供总耗时</small></div>`;
}
