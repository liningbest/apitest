const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
const quantile = (a, p) => {
  if (!a.length) return 0;
  const v = a.toSorted((x, y) => x - y),
    i = p * (v.length - 1);
  return v[Math.floor(i)] + (v[Math.ceil(i)] - v[Math.floor(i)]) * (i % 1);
};
const kpis = (items) =>
  '<div class="kpis">' +
  items
    .map(
      ([t, v, s]) =>
        `<div class="kpi"><div class="k">${t}</div><div class="v">${v}</div><div class="s">${s}</div></div>`,
    )
    .join('') +
  '</div>';
const latest = (a) => a.at(-1);
const health = (a) => (!a.length ? '—' : percent(a.filter((r) => r.ok).length / a.length));
function runSuccess(summaries = []) {
  const count = summaries.reduce((n, x) => n + x.n, 0);
  return count > 0 ? percent(summaries.reduce((n, x) => n + x.ok, 0) / count) : '—';
}
const group = (rs, key) => {
  const g = new Map();
  for (const r of rs) {
    const k = key(r);
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(r);
  }
  return [...g];
};
const clockHours = () => {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  return Array.from({ length: 24 }, (_, i) => d.getTime() / 1000 - (23 - i) * 3600);
};
let homeChart;
async function home() {
  const [s, runs] = await Promise.all([loadStats(1), api('/api/history?summary=1&last=8')]);
  const endpoints = Object.keys(S.endpoints),
    rs = s.samples,
    ok = rs.filter((r) => r.ok),
    all = runs.flatMap((r) => r.summaries || []);
  const checks = s.checks.filter((x) => x.kind === 'batch' && endpoints.includes(x.endpoint));
  const state = endpoints.map((n) => {
    const a = rs.filter((r) => r.endpoint === n),
      last = latest(a),
      good = a.filter((r) => r.ok);
    return [
      esc(n),
      S.endpoints[n].disabled ? '停用' : last ? statusPill(last.ok) : '暂无监控',
      health(a),
      fmtS(
        quantile(
          good.map((x) => x.ttft),
          0.95,
        ),
      ),
      fmtN(mean(good.map((x) => x.tps))),
      a.filter((x) => !x.ok).length,
    ];
  });
  $('#home-data').innerHTML =
    kpis([
      ['端点', endpoints.length, enabled().length + ' 启用'],
      ['已测可用模型', checks.filter((x) => x.data.ok).length, checks.length + ' 最近检测'],
      ['监控可用率', health(rs), rs.length + ' 次采样'],
      ['平均 TTFT', fmtS(mean(ok.map((r) => r.ttft))), '成功采样'],
      ['今日估算', fmtCost(s.today), '仅含已定价请求'],
    ]) +
    (!endpoints.length
      ? '<div class="card card-b"><a href="#/endpoints">添加端点</a> · 配置 Base URL 与 Key 后即可检测模型。</div>'
      : '') +
    '<div class="grid-2">' +
    card(
      '24 小时首字延迟 · ms',
      rs.length
        ? '<div class="chart"><canvas id="home-chart"></canvas></div>'
        : empty('<a href="#/monitor">创建监控</a>　按小时汇总首字延迟'),
    ) +
    card(
      '端点健康',
      state.length ? table(['端点', '最近状态', '可用率', 'P95', 'tok/s', '失败'], state) : empty('暂无端点'),
    ) +
    '</div><div class="grid-2">' +
    card(
      '最快首字 · 最近 8 份报告',
      table(
        ['目标', 'TTFT', '成功率'],
        group(
          all.filter((r) => r.ttft?.n),
          (r) => r.target + '/' + r.model,
        )
          .map(([k, a]) => [k, a[0]])
          .sort((a, b) => a[1].ttft.mean - b[1].ttft.mean)
          .slice(0, 5)
          .map(([k, r]) => [esc(k), fmtS(r.ttft.mean), percent(r.success_rate)]),
      ),
    ) +
    card('近期异常与恢复', recentEvents(rs)) +
    '</div>' +
    card(
      '最近测速',
      runs.length
        ? table(
            ['时间', '目标', '预设', '成功率'],
            runs.map((r) => [
              `<a href="#/history?show=${esc(r.id)}">${esc(r.meta.time)}</a>`,
              esc(r.meta.targets?.join(' · ')),
              esc(r.meta.preset || '自定义'),
              runSuccess(r.summaries || []),
            ]),
          )
        : empty('暂无历史记录'),
    );
  homeChart?.destroy();
  if (rs.length && hasChart) {
    const h = clockHours();
    homeChart = new Chart($('#home-chart'), {
      type: 'line',
      data: {
        labels: h.map((t) => new Date(t * 1000).getHours() + 'h'),
        datasets: group(ok, (r) => r.endpoint).map(([n, a], i) => ({
          label: n,
          borderColor: PALETTE[i % 10],
          borderWidth: 2,
          data: h.map((t) => {
            const points = a.filter((r) => r.at >= t && r.at < t + 3600);
            return points.length ? Math.round(mean(points.map((r) => r.ttft)) * 1000) : null;
          }),
        })),
      },
      options: CH_BASE(),
    });
  }
}
function recentEvents(rs) {
  const events = rs
    .filter((r) => r.notice || r.error)
    .slice(-10)
    .reverse();
  return events.length
    ? table(
        ['时间', '目标', '状态', '原因'],
        events.map((r) => [
          stamp(r.at),
          esc(r.endpoint + '/' + r.model),
          statusPill(r.ok, r.notice || '失败'),
          esc(r.error),
        ]),
      )
    : empty('暂无异常');
}
function heat(a, days) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - days + 1);
  const grouped = new Map(group(a, (x) => Math.floor(x.at / 3600)));
  let html = '<div class="heat"><b></b>' + Array.from({ length: 24 }, (_, i) => '<b>' + i + '</b>').join('');
  for (let i = 0; i < days; i++) {
    html += '<b>' + (d.getMonth() + 1) + '/' + d.getDate() + '</b>';
    for (let h = 0; h < 24; h++) {
      const bucket = grouped.get(Math.floor(d.getTime() / 3600000) + h) || [],
        avg = mean(bucket.filter((x) => x.ok).map((x) => x.ttft));
      html += `<span title="${h}h · ${bucket.length} 次 · ${health(bucket)} · ${fmtS(avg)}" class="${bucket.length ? (bucket.some((x) => !x.ok) ? 'bad' : avg < 0.6 ? 'fast' : avg < 1.5 ? 'medium' : 'slow') : ''}"></span>`;
    }
    d.setDate(d.getDate() + 1);
  }
  return '<div class="tw">' + html + '</div></div>';
}
async function monitorPage() {
  const days = +val('mon-range'),
    s = await loadStats(days);
  const list = s.tasks.map((t) => {
    const a = s.samples.filter((r) => r.task === t.id),
      ok = a.filter((r) => r.ok),
      expired = t.until < Date.now() / 1000;
    return [
      esc(t.endpoint + '/' + t.model),
      expired
        ? '到期'
        : !t.enabled
          ? '暂停'
          : esc(t.reason) ||
            (a.length ? statusPill(!t.down, t.down ? '故障' : latest(a).ok ? '正常' : '异常') : '待检测'),
      t.interval + ' min · ' + esc(t.hours),
      stamp(t.until),
      health(a),
      fmtS(
        quantile(
          ok.map((r) => r.ttft),
          0.95,
        ),
      ),
      fmtN(mean(ok.map((r) => r.tps))),
      a.filter((r) => r.notice === '故障').length,
      `<button data-toggle="${t.id}" class="btn btn-sm" ${expired ? 'disabled' : ''}>${t.enabled ? '暂停' : '恢复'}</button> <button data-del="${t.id}" class="btn btn-sm btn-danger">删除</button>`,
    ];
  });
  const panel = $('#mon-panel');
  const groups = group(s.samples, (r) => r.endpoint + '/' + r.model);
  panel.innerHTML =
    card(
      '监控任务',
      list.length
        ? table(['目标', '状态', '频率与时段', '到期', '可用率', 'TTFT P95', '平均 tok/s', '故障', '操作'], list)
        : empty('暂无监控任务'),
    ) +
    card(
      '首字延迟热力图 · 本地时间',
      `<div class="card-b row"><select id="heat-target" class="select input-sm">${groups.map(([n]) => opt(n)).join('')}</select>绿 &lt; 600ms　黄 &lt; 1.5s　橙 ≥ 1.5s　红 有失败　灰 无样本</div><div id="heat-data"></div>`,
    ) +
    card('近期异常与恢复', recentEvents(s.samples));
  const sel = $('#heat-target');
  if (!groups.length) {
    sel.disabled = true;
    sel.add(new Option(tr('暂无采样目标'), ''));
    sel.options[0].disabled = true;
  }
  if (groups.some(([n]) => n === S.heat)) sel.value = S.heat;
  sel.onchange = () => {
    S.heat = sel.value;
    $('#heat-data').innerHTML = heat(groups.find(([n]) => n === S.heat)?.[1] || [], days);
  };
  sel.onchange();
  $$('button', panel).forEach(
    (b) =>
      (b.onclick = async () => {
        const id = b.dataset.toggle || b.dataset.del;
        if (b.dataset.del && !(await confirmDlg('删除监控', '停止后保留已有采样。'))) return;
        await post('/api/monitor', {
          id,
          delete: !!b.dataset.del,
          enabled: !s.tasks.find((t) => t.id === id).enabled,
        });
        await monitorPage();
      }),
  );
}
$('#mon-form').onsubmit = async (e) => {
  e.preventDefault();
  const body = { endpoint: val('mon-ep') };
  for (const k of ['model', 'days', 'interval', 'hours', 'threshold']) body[k] = val('mon-' + k);
  try {
    await post('/api/monitor', body);
    toast('已创建监控', 'ok');
    await monitorPage();
  } catch (e) {
    err(e);
  }
};
$('#home-refresh').onclick = home;
$('#mon-refresh').onclick = $('#mon-range').onchange = monitorPage;
setInterval(() => {
  if (!document.hidden && location.hash === '#/monitor') monitorPage().catch(err);
}, 15000);
