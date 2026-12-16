let page = 0;
let searchTimer;
async function loadHistory() {
  const params = new URLSearchParams({ summary: '1', offset: page * 50, last: 51, q: val('h-search') });
  for (const k of ['from', 'to', 'target', 'model', 'provider', 'preset', 'tag'])
    if (val('h-' + k)) params.set(k, val('h-' + k));
  if ($('#h-fav').checked) params.set('favorite', 1);
  try {
    S.histRuns = await api('/api/history?' + params);
    $('#h-page').textContent = page + 1;
    $('#h-next').disabled = S.histRuns.length <= 50;
    $('#h-back').disabled = !page;
    S.histRuns = S.histRuns.slice(0, 50);
  } catch (e) {
    $('#h-list').innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    return;
  }
  renderHistoryList();
  renderTrendSelect();
}
function renderHistoryList() {
  const q = $('#h-search').value.toLowerCase();
  const runs = S.histRuns;
  if (!runs.length) {
    $('#h-list').innerHTML = '<div class="empty">暂无历史记录</div>';
    return;
  }
  let h =
    '<table><thead><tr><th></th><th class="l">时间</th><th class="l">标签</th><th class="l">预设</th><th class="l">目标</th><th>请求</th><th>最快 TTFT</th><th>最高 tok/s</th><th></th></tr></thead><tbody>';
  for (const run of runs) {
    const m = run.meta || {},
      sums = run.summaries || [],
      oks = sums.filter((s) => s.ok > 0);
    const bestT = oks.some((s) => s.ttft.n) ? Math.min(...oks.filter((s) => s.ttft.n).map((s) => s.ttft.mean)) : 0,
      bestP = oks.length
        ? Math.max(0, ...oks.filter((s) => !s.buffered && !s.tokens_estimated).map((s) => s.tps.mean || 0))
        : 0,
      n = sums.reduce((a, s) => a + s.n, 0);
    h += `<tr class="click" data-id="${esc(run.id)}"><td><input type="checkbox" data-sel="${esc(run.id)}" ${S.histSel.has(run.id) ? 'checked' : ''}></td><td class="l">${esc(m.time || '')}${m.source === 'web' ? '' : ' <span class="badge badge-auto">cli</span>'}</td><td class="l">${m.favorite ? '★ ' : ''}${esc(m.tag || '-')} ${esc(m.note || '')}</td><td class="l">${esc(m.preset || '自定义')}</td>
      <td class="l">${sums
        .slice(0, 3)
        .map((s) => `<span class="pill mu" style="font-weight:500">${esc(s.target)}/${esc(s.model)}</span>`)
        .join(
          ' ',
        )}${sums.length > 3 ? ` <span class="mu">+${sums.length - 3}</span>` : ''}</td><td>${n}</td><td class="${cTtft(bestT)}">${fmtS(bestT)}</td><td class="${cTps(bestP)}">${fmtN(bestP)}</td>
      <td><button class="btn btn-sm btn-ghost btn-danger" data-del="${esc(run.id)}">删除</button></td></tr>`;
  }
  $('#h-list').innerHTML = h + '</tbody></table>';
  $$('#h-list tr.click').forEach(
    (tr) =>
      (tr.onclick = (e) => {
        if (e.target.closest('button,input')) return;
        showHistory(tr.dataset.id);
      }),
  );
  $$('#h-list [data-sel]').forEach(
    (cb) =>
      (cb.onchange = () => {
        cb.checked ? S.histSel.add(cb.dataset.sel) : S.histSel.delete(cb.dataset.sel);
        updateCompare();
      }),
  );
  $$('#h-list [data-del]').forEach(
    (b) =>
      (b.onclick = async () => {
        if (await confirmDlg('删除记录', '确定删除这条测速记录？')) {
          await api('/api/history/' + b.dataset.del, { method: 'DELETE' });
          S.histSel.delete(b.dataset.del);
          updateCompare();
          $('#h-detail').innerHTML = '';
          toast('已删除', 'ok');
          loadHistory();
        }
      }),
  );
}
function updateCompare() {
  $('#h-compare').textContent = '对比选中 (' + S.histSel.size + ')';
  $('#h-compare').disabled = S.histSel.size < 2;
}
$('#h-back').onclick = () => {
  page--;
  loadHistory();
};
$('#h-next').onclick = () => {
  page++;
  loadHistory();
};
$('#h-search').oninput = $('#filters').onchange = () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    page = 0;
    loadHistory();
  }, 250);
};
$('#h-refresh').onclick = loadHistory;
S.hcharts = {};
async function showHistory(id) {
  const run = await api('/api/history/' + id);
  const m = run.meta || {},
    sums = run.summaries || [],
    results = run.results || null;
  for (const c of Object.values(S.hcharts)) c.destroy();
  S.hcharts = {};
  const el = $('#h-detail');
  el.innerHTML = `<div class="card"><div class="card-h"><div><h3>记录 ${esc(run.id)}</h3><span class="muted">${esc(m.time)} · 标签 ${esc(m.tag || '-')} · 预设 ${esc(m.preset || '自定义')} · max_tokens ${m.max_tokens} · ${m.rounds ? m.rounds + ' 轮' : '持续 ' + m.duration + 's'} · 并发 ${m.concurrency} · ${m.stream ? '流式' : '非流式'}${m.interrupted ? ' · <span class="y">中途停止</span>' : ''}</span></div>
      <div class="row"><a class="btn btn-sm" href="/api/history/${esc(run.id)}/export?fmt=json" download>导出 JSON</a><a class="btn btn-sm" href="/api/history/${esc(run.id)}/export?fmt=csv" download>导出 CSV</a><a class="btn btn-sm" href="/api/history/${esc(run.id)}/export?fmt=md" download>导出 MD</a><a class="btn btn-sm" href="/api/history/${esc(run.id)}/export?fmt=html" download>HTML</a><a class="btn btn-sm" href="#/run?replay=${esc(run.id)}">回放</a><button class="btn btn-sm" id="h-repeat">原样复测</button><button class="btn btn-sm" id="h-like">${m.favorite ? '取消收藏' : '收藏'}</button><button class="btn btn-sm" id="h-billed">实付 ${fmtCost(m.billed_usd)}</button><button class="btn btn-sm" id="h-note">备注</button><button class="btn btn-sm btn-ghost" id="h-close">× 关闭</button></div></div></div>
    <div class="kpis">${kpiHtml(sums, results, m.elapsed, true)}</div>
    <div class="charts">${results && hasChart ? '<div class="chart"><canvas id="h-ch-ttft"></canvas></div><div class="chart"><canvas id="h-ch-tps"></canvas></div>' : ''}${hasChart ? '<div class="chart"><canvas id="h-ch-bar"></canvas></div><div class="chart"><canvas id="h-ch-dist"></canvas></div>' : ''}</div>
    <div class="podium" id="h-podium"></div>
    <div class="card"><div class="card-h"><h3>汇总</h3><span class="muted">${results ? '点击行展开每次请求' : ''}</span></div><div class="tw" id="h-sum"></div><div class="legend">TTFT=首个 token（文本或思考）· TTFT 文本=首个可见文本 token · tok/s=可见 tokens ÷ 文本生成时长 · ±=标准差 · CV=标准差/均值 · 卡顿=流式相邻 chunk 最长间隔 · 估=token 数为估算，不参与吞吐排名 · vs 基线=相对基线目标的增量（正数=更慢）· ↻n=经重试</div></div>
    ${results ? `<div class="card"><div class="card-h"><h3>逐次明细</h3><div class="row"><label class="switch"><input type="checkbox" id="h-dt-fail"><span></span>只看失败</label><input class="input input-sm" id="h-dt-search" placeholder="搜索目标 / 内容…"></div></div><div class="tw" id="h-details"></div></div>` : '<div class="muted" style="padding:4px 2px 12px">该记录由旧版本生成，没有保存逐次明细与实时曲线。</div>'}`;
  const patch = async (data) => {
    await api('/api/history/' + id, { method: 'PATCH', body: JSON.stringify(data) });
    await loadHistory();
    showHistory(id);
  };
  $('#h-repeat').onclick = () => rerun(run);
  $('#h-like').onclick = () => patch({ favorite: !m.favorite });
  $('#h-billed').onclick = () => {
    const x = prompt('按账单手动录入实付 USD，留空清除', m.billed_usd ?? '');
    if (x != null) patch({ billed_usd: x.trim() || null });
  };
  $('#h-note').onclick = () => {
    const note = prompt('备注', m.note || '');
    if (note != null) patch({ note });
  };
  $('#h-close').onclick = () => {
    for (const c of Object.values(S.hcharts)) c.destroy();
    S.hcharts = {};
    el.innerHTML = '';
  };
  if (hasChart) {
    S.hcharts.bar = mkBar($('#h-ch-bar'));
    fillBar(S.hcharts.bar, sums);
    S.hcharts.dist = mkDist($('#h-ch-dist'));
    fillDist(S.hcharts.dist, sums);
    if (results) {
      S.hcharts.ttft = mkLine($('#h-ch-ttft'), tr('首字延迟 TTFT'), 'ms');
      S.hcharts.tps = mkLine($('#h-ch-tps'), tr('输出吞吐'), 'tok/s');
      fillLines(S.hcharts.ttft, S.hcharts.tps, results);
    }
  }
  S.curNotes = m.notes || [];
  renderPodium(sums, rankOf(sums), $('#h-podium'));
  renderSummary($('#h-sum'), sums, results, false);
  if (results) {
    const draw = () => {
      const q = $('#h-dt-search').value.toLowerCase(),
        onlyFail = $('#h-dt-fail').checked;
      drawDetails(
        $('#h-details'),
        results.filter(
          (r) =>
            (!onlyFail || !r.ok) &&
            (!q ||
              (r.target + '/' + r.model + ' ' + (r.text || '') + ' ' + (r.error || '')).toLowerCase().includes(q)),
        ),
      );
    };
    $('#h-dt-search').oninput = draw;
    $('#h-dt-fail').onchange = draw;
    draw();
  }
  el.scrollIntoView({ behavior: 'smooth' });
}
$('#h-compare').onclick = async () => {
  const runs = (await Promise.all([...S.histSel].map((id) => api('/api/history/' + id)))).sort((a, b) =>
    a.meta.time.localeCompare(b.meta.time),
  );
  const base = runs[0],
    rows = [];
  for (const run of runs) {
    const diffs = Object.keys({ ...base.meta.conditions, ...run.meta.conditions }).filter(
      (k) => base.meta.conditions?.[k] !== run.meta.conditions?.[k],
    );
    for (const x of run.summaries) {
      const name = x.target + '/' + x.model,
        orig = base.summaries.find((y) => y.target === x.target && y.model === x.model);
      const equal =
        orig && run.meta.fingerprints?.[name] && run.meta.fingerprints[name] === base.meta.fingerprints?.[name];
      const delta = (k) => {
        if (
          !equal ||
          !orig[k].n ||
          !x[k].n ||
          !orig[k].mean ||
          (k === 'tps' && (orig.tokens_estimated || x.tokens_estimated || x.buffered || orig.buffered))
        )
          return '—';
        const d = x[k].mean / orig[k].mean - 1;
        return (d > 0 ? '+' : '') + percent(d);
      };
      rows.push([
        esc(name),
        esc(run.meta.time),
        run === base ? '基线' : equal ? '相同' : esc(diffs.join(', ') || '目标、协议、参数不同或缺失'),
        fmtS(x.ttft.mean),
        delta('ttft'),
        fmtN(x.tps.mean),
        delta('tps'),
        fmtS(x.total.mean),
        delta('total'),
        percent(x.success_rate),
        equal ? ((x.success_rate - orig.success_rate) * 100).toFixed(1) + ' pp' : '—',
      ]);
    }
  }
  const el = $('#h-compare-box');
  el.innerHTML =
    card(
      '对比 · 最早一次为基线，条件不同不计算变化',
      table(['目标', '时间', '条件差异', 'TTFT', 'Δ', 'tok/s', 'Δ', '总耗时', 'Δ', '成功率', 'Δ'], rows),
    ) + '<button class="btn" id="compare-close">关闭</button>';
  $('#compare-close').onclick = () => {
    el.innerHTML = '';
    S.histSel.clear();
    updateCompare();
    renderHistoryList();
  };
  el.scrollIntoView();
};
function renderTrendSelect() {
  const labels = [
    ...new Set(S.histRuns.flatMap((r) => (r.summaries || []).map((s) => s.target + '/' + s.model))),
  ].sort();
  const sel = $('#h-trend-sel'),
    cur = sel.value;
  sel.innerHTML =
    labels.map((l) => `<option value="${esc(l)}">${esc(l)}</option>`).join('') ||
    '<option value="">暂无数据</option>';
  if (cur && labels.includes(cur)) sel.value = cur;
  renderTrend();
}
$('#h-trend-sel').onchange = renderTrend;
function renderTrend() {
  if (!hasChart) return;
  const l = $('#h-trend-sel').value;
  const samples = S.histRuns
    .map((r) => ({
      t: r.meta?.time || r.id,
      fp: r.meta?.fingerprints?.[l],
      s: r.summaries.find((s) => s.target + '/' + s.model === l),
    }))
    .filter((p) => p.s?.ok > 0);
  const ref = samples[0]?.fp,
    pts = (ref ? samples.filter((p) => p.fp === ref) : samples.slice(0, 1)).reverse();
  if (S.charts.trend) S.charts.trend.destroy();
  S.charts.trend = new Chart($('#ch-trend'), {
    type: 'line',
    data: {
      labels: pts.map((p) => p.t.slice(5, 16)),
      datasets: [
        {
          label: tr('TTFT 均值 (ms)'),
          data: pts.map((p) => (p.s.ttft.n ? +(p.s.ttft.mean * 1000).toFixed(0) : null)),
          borderColor: '#1f6f8b',
          backgroundColor: '#1f6f8b',
          yAxisID: 'y',
          tension: 0.2,
          borderWidth: 1.5,
          pointRadius: 2,
        },
        {
          label: tr('吞吐 (tok/s)'),
          data: pts.map((p) => +p.s.tps.mean.toFixed(1)),
          borderColor: '#2f855a',
          backgroundColor: '#2f855a',
          yAxisID: 'y1',
          tension: 0.2,
          borderWidth: 1.5,
          pointRadius: 2,
        },
      ],
    },
    options: {
      animation: false,
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'bottom',
          labels: { boxWidth: 8, boxHeight: 8, usePointStyle: true, pointStyle: 'rect' },
        },
        title: { display: !pts.length, text: tr('该目标暂无成功记录') },
      },
      scales: {
        y: { beginAtZero: true, title: { display: true, text: 'ms' } },
        y1: {
          beginAtZero: true,
          position: 'right',
          grid: { drawOnChartArea: false },
          title: { display: true, text: 'tok/s' },
        },
      },
    },
  });
}
