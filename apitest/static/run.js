const OPT_IDS = [
  'max_requests',
  'budget',
  'rounds',
  'concurrency',
  'max_tokens',
  'duration',
  'warmup',
  'retries',
  'timeout',
  'interval',
  'temperature',
  'proxy',
  'tag',
  'prompt',
  'system',
];
const CHK_IDS = ['stream', 'insecure', 'no_history'];
S.order = 'interleaved';
function setOrder(v, save = true) {
  S.order = v;
  $$('#o-order button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  if (save) saveOpts();
}
$$('#o-order button').forEach((b) => (b.onclick = () => setOrder(b.dataset.v)));
function updateBaselineOptions() {
  const sel = $('#o-baseline'),
    cur = sel.value || S.pendingBaseline || '';
  const labels = [...S.selected].map((k) => k.replace('|', '/')).sort();
  sel.innerHTML =
    '<option value="">不设基线</option>' +
    labels.map((l) => `<option value="${esc(l)}">${esc(l)}</option>`).join('');
  if (labels.includes(cur)) {
    sel.value = cur;
    S.pendingBaseline = '';
  }
}
$('#o-baseline').addEventListener('change', saveOpts);
function setPreset(k, save = true) {
  if (save) $('#o-max_tokens').value = '';
  S.preset = k;
  $$('#presets button').forEach((b) => b.classList.toggle('on', b.dataset.p === k));
  const p = S.presets[k];
  if (p) {
    $('#preset-desc').textContent = `${p.desc} · max_tokens ${p.max_tokens}`;
    $('#o-prompt').placeholder = p.prompt.slice(0, 160);
    $('#o-max_tokens').placeholder = '按预设 ' + p.max_tokens;
  }
  if (save) saveOpts();
}
function saveOpts() {
  schedulePreview();
  const o = { preset: S.preset, order: S.order, baseline: $('#o-baseline').value };
  OPT_IDS.forEach((k) => (o[k] = $('#o-' + k).value));
  CHK_IDS.forEach((k) => (o[k] = $('#o-' + k).checked));
  delete o.proxy;
  if (S.defaults.save_text === false) {
    delete o.prompt;
    delete o.system;
  }
  store.set('opts', o);
  store.set('selected', [...S.selected]);
}
function restoreOpts() {
  const o = store.get('opts', null);
  if (o) {
    OPT_IDS.forEach((k) => {
      if (
        o[k] !== undefined &&
        k !== 'proxy' &&
        (S.defaults.save_text !== false || !['prompt', 'system'].includes(k))
      )
        $('#o-' + k).value = o[k];
    });
    CHK_IDS.forEach((k) => {
      if (o[k] !== undefined) $('#o-' + k).checked = o[k];
    });
    if (o.preset && S.presets[o.preset]) setPreset(o.preset, false);
    if (o.order) setOrder(o.order, false);
    S.pendingBaseline = o.baseline || '';
  }
  (store.get('selected', []) || []).forEach((k) => {
    const [n, m] = k.split('|');
    if (S.endpoints[n] && modelsOf(S.endpoints[n]).includes(m)) S.selected.add(k);
  });
}
OPT_IDS.concat(CHK_IDS).forEach((k) => $('#o-' + k).addEventListener('change', saveOpts));
const SCENARIOS = {
  quick: { preset: 'short', rounds: 1, concurrency: 1, duration: '', hint: '1 轮短输出，验证 Key 与连通' },
  standard: { preset: 'medium', rounds: 5, concurrency: 1, duration: '', hint: '5 轮中等输出，兼顾首字与吞吐' },
  throughput: { preset: 'long', rounds: 3, concurrency: 1, duration: '', hint: '长输出，看稳定吞吐 tok/s' },
  stability: {
    preset: 'medium',
    rounds: 3,
    concurrency: 4,
    duration: 60,
    hint: '持续 60 秒 · 并发 4，看 P90 / CV / 卡顿',
  },
};
$$('#scenarios button').forEach(
  (b) =>
    (b.onclick = () => {
      const sc = SCENARIOS[b.dataset.sc];
      $$('#scenarios button').forEach((x) => x.classList.toggle('on', x === b));
      setPreset(sc.preset, false);
      $('#o-max_tokens').value = '';
      $('#o-prompt').value = '';
      $('#o-rounds').value = sc.rounds;
      $('#o-concurrency').value = sc.concurrency;
      $('#o-duration').value = sc.duration;
      $('#sc-hint').textContent = sc.hint;
      if (sc.duration) $('#adv').open = true;
      saveOpts();
    }),
);
function collectOptions() {
  const v = (id) => $('#o-' + id).value;
  const o = { preset: S.preset, order: S.order, baseline: $('#o-baseline').value };
  OPT_IDS.forEach((k) => (o[k] = v(k)));
  o.stream = $('#o-stream').checked;
  o.insecure = $('#o-insecure').checked;
  o.no_history = $('#o-no_history').checked;
  return o;
}

// ============================================================ targets
function renderTargets() {
  for (const k of S.selected) {
    const [n, m] = k.split('|');
    if (!enabled().includes(n) || !modelsOf(S.endpoints[n]).includes(m)) S.selected.delete(k);
  }
  schedulePreview();
  const box = $('#targets'),
    q = $('#tg-search').value.toLowerCase(),
    names = enabled();
  if (!names.length) {
    box.innerHTML = '<div class="empty">还没有端点，<a href="#/endpoints">去添加 →</a></div>';
    updateSelCount();
    return;
  }
  box.innerHTML =
    names
      .map((name) => {
        const ep = S.endpoints[name],
          ms = modelsOf(ep).filter((m) => !q || m.toLowerCase().includes(q) || name.toLowerCase().includes(q));
        if (!ms.length) return '';
        return `<div class="tg-group"><div class="hd"><b>${esc(name)}</b>${provBadge(ep.provider)}<span class="muted">${esc((ep.base_url || '').replace(/^https?:\/\//, ''))}</span><button class="btn btn-ghost btn-sm" data-all="${esc(name)}">全选</button></div>
      <div class="chips">${ms
        .map((m) => {
          const k = name + '|' + m;
          return `<span class="chip ${S.selected.has(k) ? 'on' : ''}" data-k="${esc(k)}">${esc(m)}</span>`;
        })
        .join('')}</div></div>`;
      })
      .join('') || '<div class="empty">无匹配模型</div>';
  $$('#targets .chip').forEach(
    (c) =>
      (c.onclick = () => {
        const k = c.dataset.k;
        S.selected.has(k) ? S.selected.delete(k) : S.selected.add(k);
        c.classList.toggle('on');
        updateSelCount();
        saveOpts();
      }),
  );
  $$('#targets [data-all]').forEach(
    (b) =>
      (b.onclick = () => {
        $$('.chip', b.closest('.tg-group')).forEach((x) => S.selected.add(x.dataset.k));
        renderTargets();
        saveOpts();
      }),
  );
  updateSelCount();
}
function updateSelCount() {
  $('#sel-count').textContent = S.selected.size ? `已选 ${S.selected.size} 个模型` : '未选择模型';
  updateBaselineOptions();
}
$('#tg-search').oninput = renderTargets;
$('#tg-all').onclick = () => {
  $$('#targets .chip').forEach((c) => S.selected.add(c.dataset.k));
  renderTargets();
  saveOpts();
};
$('#tg-none').onclick = () => {
  S.selected.clear();
  renderTargets();
  saveOpts();
};

// ============================================================ run
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !S.run && $('.page.active')?.dataset.page === 'run')
    startRun();
});
$('#btn-start').onclick = () => startRun();
$('#btn-stop').onclick = async () => {
  if (!S.run) return;
  $('#btn-stop').disabled = true;
  try {
    await api(`/api/run/${S.run.id}/stop`, { method: 'POST' });
  } catch (e) {
    if (S.run) $('#btn-stop').disabled = false;
    err(e);
  }
};
async function startRun(targetsOverride, optsOverride, silent = false) {
  const targets =
    targetsOverride ||
    [...S.selected].map((k) => {
      const [endpoint, model] = k.split('|');
      return { endpoint, model };
    });
  if (!targetsOverride && $$('#run-form input[type=number]').some((x) => !x.reportValidity()))
    return toast('请检查参数', 'err');
  if (!targets.length) return toast('请先勾选至少一个模型', 'err');
  if (S.run || S.starting) return toast('已有测速在进行中', 'err');
  const options = optsOverride || collectOptions();
  S.starting = true;
  let r;
  try {
    r = await api('/api/run', { method: 'POST', body: JSON.stringify({ targets, options }) });
  } catch (e) {
    return err(e);
  } finally {
    S.starting = false;
  }
  if (silent) return r;
  attachRun(r);
  return r;
}
function attachRun(r) {
  resetResults();
  store.set('active', r.id);
  S.run = { id: r.id, total: r.per_target_total, results: [], startedAt: Date.now() };
  $('#btn-start').disabled = true;
  $('#btn-stop').disabled = false;
  $('#run-indicator').hidden = false;
  r.targets.forEach(ensureCard);
  S.timer = setInterval(updateKpis, 500);
  subscribe(r.id);
}
function subscribe(id) {
  const es = (S.es = new EventSource('/api/run/' + id + '/events'));
  es.onmessage = (e) => {
    if (S.run?.id !== id) return;
    const m = JSON.parse(e.data);
    if (m.type === 'result') onResult(m.data);
    if (m.type === 'progress') onProgress(m);
    if (m.type === 'snapshot' || m.type === 'done') syncRun(m.data);
  };
  es.onerror = async () => {
    es.close();
    if (S.run?.id !== id) return;
    $('#run-info').textContent = '连接中断，正在恢复…';
    try {
      const snap = await api('/api/run/' + id);
      if (S.run?.id === id) syncRun(snap);
    } catch (e) {
      if (e.status === 404 && S.run?.id === id) {
        store.set('active', null);
        clearInterval(S.timer);
        S.run = null;
        $('#btn-start').disabled = false;
        $('#btn-stop').disabled = true;
        $('#run-indicator').hidden = true;
        $('#run-info').textContent = '任务不存在，请查看历史记录';
        return;
      }
    }
    if (S.run?.id === id)
      setTimeout(() => {
        if (S.run?.id === id) subscribe(id);
      }, 1200);
  };
}
function syncRun(snap) {
  S.run.startedAt = Date.now() - snap.elapsed * 1000;
  snap.results.forEach(onResult);
  if (snap.status !== 'running') onDone(snap);
  else $('#run-info').textContent = snap.targets.join(' · ') + ' · ' + snap.meta.max_tokens + ' tokens';
}
async function loadPrev(snap) {
  S.prev = {};
  try {
    const runs = await api('/api/history?last=200&summary=1');
    if (S.lastSnap !== snap) return;
    for (const run of runs) {
      if (run.id === snap.history_id || run.meta.time > snap.meta.time) continue;
      for (const s of run.summaries) {
        const l = s.target + '/' + s.model;
        if (!S.prev[l] && snap.meta.fingerprints?.[l] && snap.meta.fingerprints[l] === run.meta.fingerprints?.[l])
          S.prev[l] = { ...s, time: run.meta.time };
      }
    }
    renderSummaryTable();
  } catch (e) {
    err(e);
  }
}
async function replayRun(id, only) {
  if (S.run || S.starting) return toast('已有测速在进行中', 'err');
  const request = (S.replay = Symbol());
  $('#results').hidden = true;
  $('#results-empty').hidden = true;
  $('#replay-loading').hidden = false;
  $('#export').replaceChildren();
  S.lastSnap = null;
  let run;
  try {
    run = await api('/api/history/' + encodeURIComponent(id));
  } catch (e) {
    if (S.replay === request) toast('记录不存在: ' + e.message, 'err');
    return;
  } finally {
    if (S.replay === request) {
      $('#replay-loading').hidden = true;
      $('#results-empty').hidden = false;
    }
  }
  if (S.replay !== request || S.run || S.starting) return;
  const m = run.meta || {},
    results = (run.results || []).slice().sort((a, b) => a.started_at - b.started_at);
  if (!results.length) return toast('该记录没有逐次明细，无法回放', 'err');
  resetResults();

  S.run = { id, total: m.rounds || null, results: [], startedAt: Date.now() - (m.elapsed || 0) * 1000 };
  results.forEach((r) => {
    ensureCard(r.target + '/' + r.model);
    onResult(r);
  });
  // 实时输出面板用每个目标最后一次的输出填充
  const last = {};
  results.forEach((r) => {
    if (r.ok) last[r.target + '/' + r.model] = r;
  });
  $('#live-out').innerHTML = '';
  Object.entries(last)
    .slice(0, 4)
    .forEach(([l, r]) => {
      const el = document.createElement('div');
      el.className = 'lo done';
      el.innerHTML = `<div class="h"><b>${esc(l)} #${r.index + 1}</b><span class="st">完成 · ${fmtS(r.total)} · ${r.output_tokens} tok</span></div><pre>${esc(r.text || '')}</pre>`;
      $('#live-out').appendChild(el);
    });
  onDone({
    replay: true,
    status: m.interrupted ? 'stopped' : 'done',
    results,
    summaries: run.summaries || [],
    ranking: rankOf(run.summaries || []),
    meta: m,
    elapsed: m.elapsed || 0,
    history_id: id,
  });
  if (only) showTab(only === 'live' ? 'live' : 'summary');
}
function resetResults() {
  S.replay = null;
  $('#replay-loading').hidden = true;
  if (S.es) {
    S.es.close();
    S.es = null;
  }
  clearInterval(S.timer);
  S.seen = new Set();
  S.prev = {};
  setCollapsed(true);
  S.cards = {};
  S.live = {};
  S.lastSnap = null;
  S.sort = { key: null, asc: true };
  $('#results-empty').hidden = true;
  $('#results').hidden = false;
  $('#live-cards').innerHTML = '';
  $('#live-out').innerHTML = '<div class="empty">等待首个 token…</div>';
  $('#podium').innerHTML = '';
  $('#summary').innerHTML = '';
  $('#details').innerHTML = '';
  $('#export').innerHTML = '';
  $('#run-status').textContent = '';
  if (hasChart) {
    $('#charts').hidden = false;
    initCharts();
  } else $('#charts').hidden = true;
  showTab('live');
  $('#run-info').textContent = '';
  $('#cost-panel').innerHTML = '';
  if ($('.page.active')?.dataset.page === 'run') window.scrollTo(0, 0);
}
function colorFor(label) {
  if (!S.cards[label]) return PALETTE[0];
  return S.cards[label].color;
}
function ensureCard(label) {
  if (S.cards[label]) return;
  const color = PALETTE[Object.keys(S.cards).length % PALETTE.length];
  const el = document.createElement('div');
  el.className = 'lc';
  el.style.setProperty('--c', color);
  el.innerHTML = `<div class="t">${esc(label)}</div><canvas width="140" height="44"></canvas><div class="bar"><i></i></div>
    <div class="m"><span>完成 <b data-f="n">0</b></span><span>成功 <b data-f="ok">-</b></span><span>TTFB <b data-f="ttfb">-</b></span><span>TTFT <b data-f="ttft">-</b></span><span data-w="text" hidden>文本 <b data-f="ttft_text">-</b></span><span>tok/s <b data-f="tps">-</b></span><span>总耗时 <b data-f="total">-</b></span><span>输出 <b data-f="out">-</b></span><span>卡顿 <b data-f="gap">-</b></span><span data-w="think" hidden>思考 <b data-f="think">-</b></span></div><div class="err"></div>`;
  $('#live-cards').appendChild(el);
  S.cards[label] = { el, rs: [], color };
  if (hasChart)
    for (const k of ['ttft', 'tps'])
      S.charts[k].data.datasets.push({
        label,
        data: [],
        borderColor: color,
        backgroundColor: color,
        tension: 0.2,
        pointRadius: 2,
        borderWidth: 1.5,
      });
}
function drawSpark(canvas, vals, color) {
  const ctx = canvas.getContext('2d'),
    w = canvas.width,
    h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  if (vals.length < 2) return;
  const lo = Math.min(...vals),
    hi = Math.max(...vals),
    sp = hi - lo || 1;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  vals.forEach((v, i) => {
    const x = (i / (vals.length - 1)) * (w - 4) + 2,
      y = h - 3 - ((v - lo) / sp) * (h - 6);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  });
  ctx.stroke();
}
function onResult(r) {
  if (r.warmup) return;
  const key = JSON.stringify([r.target, r.model, r.index]);
  if (S.seen.has(key)) return;
  S.seen.add(key);
  const label = r.target + '/' + r.model;
  ensureCard(label);
  const c = S.cards[label];
  c.rs.push(r);
  S.run && S.run.results.push(r);
  const q = (f) => c.el.querySelector(`[data-f=${f}]`);
  const a = (c.aggregate ??= {
    ok: 0,
    tps: 0,
    tpsN: 0,
    ttft: 0,
    m2: 0,
    text: 0,
    textN: 0,
    think: 0,
    gap: 0,
    ttfb: 0,
    total: 0,
    out: 0,
    est: false,
    spark: [],
  });
  if (r.ok) {
    a.ok++;
    const d = r.ttft - a.ttft;
    a.ttft += d / a.ok;
    a.m2 += d * (r.ttft - a.ttft);
    if (r.tps > 0) {
      a.tps += r.tps;
      a.tpsN++;
    }
    if (r.ttft_text > 0) {
      a.text += r.ttft_text;
      a.textN++;
    }
    a.think += r.reasoning_tokens || 0;
    a.gap = Math.max(a.gap, r.max_gap || 0);
    a.ttfb += r.ttfb;
    a.total += r.total;
    a.out += r.output_tokens;
    a.est ||= r.tokens_estimated;
    a.spark.push(r.ttft * 1000);
    if (a.spark.length > 100) a.spark.shift();
  }
  const n = a.ok || 1,
    ttft = a.ttft,
    tps = a.tps / (a.tpsN || 1),
    ttftText = a.text / (a.textN || 1),
    think = a.think / n,
    ttftSd = n > 1 ? Math.sqrt(a.m2 / (n - 1)) : 0;
  q('n').textContent = c.rs.length + (S.run && S.run.total ? '/' + S.run.total : '');
  q('ok').textContent = `${a.ok}/${c.rs.length}`;
  q('ok').className = cRate(a.ok / c.rs.length);
  q('ttft').innerHTML = fmtS(ttft) + (ttftSd ? `<span class="sd">±${fmtS(ttftSd)}</span>` : '');
  q('ttft').className = cTtft(ttft);
  q('ttfb').textContent = fmtS(a.ttfb / n);
  const showText = ttftText > 0 && (think > 0 || Math.abs(ttftText - ttft) > 0.05);
  c.el.querySelector('[data-w=text]').hidden = !showText;
  q('ttft_text').textContent = fmtS(ttftText);
  c.el.querySelector('[data-w=think]').hidden = !(think > 0);
  q('think').textContent = think > 0 ? Math.round(think) : '-';
  const est = a.est;
  q('tps').innerHTML = fmtN(tps) + (est ? '<span class="est" title="token 数为估算">估</span>' : '');
  q('tps').className = est ? 'y' : cTps(tps);
  q('gap').textContent = fmtS(a.gap);
  q('total').textContent = fmtS(a.total / n);
  q('out').innerHTML = a.ok ? Math.round(a.out / n) + (est ? '<span class="est">估</span>' : '') : '-';
  c.el.querySelector('.bar i').style.width =
    S.run && S.run.total ? Math.min(100, (c.rs.length / S.run.total) * 100) + '%' : '100%';
  if (!r.ok) c.el.querySelector('.err').textContent = r.error;
  drawSpark(c.el.querySelector('canvas'), a.spark, c.color);
  if (r.ok && r.text)
    onProgress({ label, index: r.index, text: r.text || '', chars: r.text_chars, elapsed: r.total });
  const lo = S.live[label];
  if (lo) {
    lo.el.classList.remove('streaming');
    lo.el.classList.add('done');
    lo.el.querySelector('.st').textContent = r.ok ? `完成 · ${fmtS(r.total)} · ${r.output_tokens} tok` : '失败';
  }
  if (hasChart) {
    const i = c.rs.length;
    for (const k of ['ttft', 'tps']) {
      const ch = S.charts[k],
        ds = ch.data.datasets.find((d) => d.label === label);
      ds.data.push({ x: i, y: r.ok ? +(k === 'ttft' ? r.ttft * 1000 : r.tps).toFixed(1) : null });
      if (!$('#charts').hidden && !ch.pending) {
        ch.pending = requestAnimationFrame(() => {
          ch.pending = null;
          if (ch.canvas) ch.update('none');
        });
      }
    }
  }
}
function onProgress(m) {
  let lo = S.live[m.label];
  if (!lo) {
    if ($('#live-out .empty')) $('#live-out').innerHTML = '';
    const el = document.createElement('div');
    el.className = 'lo';
    el.innerHTML = `<div class="h"><b></b><span class="st"></span></div><pre></pre>`;
    $('#live-out').prepend(el);
    lo = S.live[m.label] = { el };
    while ($('#live-out').children.length > 6) $('#live-out').lastChild.remove();
  }
  lo.el.classList.add('streaming');
  lo.el.classList.remove('done');
  lo.el.querySelector('b').textContent = `${m.label} #${m.index + 1}`;
  lo.el.querySelector('.st').textContent = `${m.chars} 字 · ${m.elapsed}s`;
  lo.el.querySelector('pre').textContent = m.text;
  if (lo.el !== $('#live-out').firstChild) $('#live-out').prepend(lo.el);
}
function updateKpis(snap) {
  const rs = snap ? snap.results : S.run ? S.run.results : [];
  const oks = rs.filter((r) => r.ok);
  const avg = (arr, f) => (arr.length ? arr.reduce((a, x) => a + f(x), 0) / arr.length : 0);
  const el = snap ? snap.elapsed : S.run ? (Date.now() - S.run.startedAt) / 1000 : 0;
  const rate = rs.length ? oks.length / rs.length : 0,
    ttft = avg(
      oks.filter((r) => r.ttft > 0),
      (r) => r.ttft,
    ),
    tps = avg(
      oks.filter((r) => r.tps > 0),
      (r) => r.tps,
    );
  $('#kpis').innerHTML = [
    ['总请求', rs.length, snap ? '已结束' : '进行中'],
    [
      '成功率',
      rs.length ? `<span class="${cRate(rate)}">${(rate * 100).toFixed(0)}%</span>` : '-',
      `${oks.length} 成功 / ${rs.length - oks.length} 失败`,
    ],
    ['平均 TTFT', `<span class="${cTtft(ttft)}">${fmtS(ttft)}</span>`, '首个 token'],
    ['平均吞吐', `<span class="${cTps(tps)}">${fmtN(tps)}</span>`, 'tok/s'],
    ['用时', el.toFixed(1) + 's', `${Object.keys(S.cards).length} 个目标`],
  ]
    .map(
      ([k, v, s]) =>
        `<div class="kpi"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`,
    )
    .join('');
  if (S.run) $('#run-status').textContent = `已完成 ${rs.length} 次请求`;
}
function onDone(snap) {
  if (!S.run) return;
  if (S.es) {
    S.es.close();
    S.es = null;
  }
  clearInterval(S.timer);
  const id = S.run.id;
  store.set('active', null);
  S.run = null;
  S.lastSnap = snap;
  $('#btn-start').disabled = false;
  $('#btn-stop').disabled = true;
  $('#run-indicator').hidden = true;
  updateKpis(snap);
  const st =
    { done: '完成', stopped: '已停止（展示已完成部分）', error: '出错: ' + snap.error }[snap.status] ||
    snap.status;
  $('#run-status').textContent = `${st} · ${snap.results.length} 次请求 · ${snap.elapsed}s`;
  toast(`测速${st} · ${snap.results.length} 次请求`, snap.status === 'error' ? 'err' : 'ok');
  Object.values(S.live).forEach((l) => l.el.classList.remove('streaming'));
  S.curNotes = (snap.meta && snap.meta.notes) || [];
  renderPodium(snap.summaries, snap.ranking);
  renderSummaryTable();
  renderDetails();
  if (hasChart) {
    renderBar(snap.summaries);
    renderDist(snap.summaries);
  }
  const path = '/api/' + (snap.replay ? 'history' : 'run') + '/' + encodeURIComponent(id) + '/export?fmt=';
  $('#run-info').textContent =
    $('#run-status').textContent +
    ' · ' +
    snap.meta.max_tokens +
    ' tokens · ' +
    (snap.meta.budget?.requests ?? snap.results.length) +
    ' 次实际请求 · 估算 ' +
    estimatedCost(snap.meta.budget) +
    (snap.meta.budget?.unpriced ? ' · ' + snap.meta.budget.unpriced + ' 次未定价' : '') +
    ' ' +
    (snap.error || '');
  showTab('summary');
  loadPrev(snap);
  renderCost(snap);
  $('#export').innerHTML =
    ['json', 'csv', 'md', 'html']
      .map((f) => `<a class="btn" href="${path}${f}" download>导出 ${f.toUpperCase()}</a>`)
      .join('') +
    `<button class="btn" id="btn-copy-md">复制 Markdown</button>` +
    (snap.history_id ? `<span class="muted">历史 ID ${snap.history_id}</span>` : '');
  $('#btn-copy-md').onclick = async () => {
    try {
      const t = await (await fetch(`${path}md`)).text();
      await navigator.clipboard.writeText(t);
      toast('已复制 Markdown 报告', 'ok');
    } catch (e) {
      toast('复制失败: ' + e.message, 'err');
    }
  };
}
function renderPodium(sums, ranking, el) {
  el = el || $('#podium');
  if (!sums || sums.length < 2 || !ranking) {
    el.innerHTML = '';
    return;
  }
  const by = {};
  sums.forEach((s) => (by[s.target + '/' + s.model] = s));
  const items = [
    ['ttft', '', '最快首字', (l) => fmtS(by[l].ttft.mean)],
    ['tps', '', '最高吞吐', (l) => fmtN(by[l].tps.mean) + ' tok/s'],
    ['total', '', '最短总耗时', (l) => fmtS(by[l].total.mean)],
    [
      'stable',
      '',
      '最稳定',
      (l) => 'CV ' + (by[l].ttft.mean ? ((by[l].ttft.std / by[l].ttft.mean) * 100).toFixed(0) : 0) + '%',
    ],
    ['reliable', '', '最可靠', (l) => '成功率 ' + (by[l].success_rate * 100).toFixed(0) + '%'],
  ];
  el.innerHTML = items
    .filter(([k]) => ranking[k] && by[ranking[k]])
    .map(
      ([k, ico, name, f]) =>
        `<div class="po"><div style="min-width:0"><div class="k">${name}</div><div class="v" title="${esc(ranking[k])}">${esc(ranking[k])}</div><div class="n">${f(ranking[k])}</div></div></div>`,
    )
    .join('');
}
const SUM_COLS = [
  {
    k: 'label',
    t: '目标 / 模型',
    l: true,
    v: (s) => s.target + '/' + s.model,
    r: (s) => `<b>${esc(s.target)}</b><span class="mu">/${esc(s.model)}</span>`,
  },
  {
    k: 'rate',
    t: '成功',
    v: (s) => s.success_rate,
    r: (s) =>
      `<span class="pill ${cRate(s.success_rate)}">${s.ok}/${s.n}${s.retried ? ' ↻' + s.retried : ''}</span>`,
  },
  { k: 'first_pass', t: '首次成功', v: (s) => s.first_pass, r: (s) => percent(s.first_pass) },
  ...[
    ['reasoning_start', '首个思考'],
    ['thinking_time', '思考耗时'],
    ['overall_tps', '整体 tok/s'],
  ].map(([k, t]) => ({
    k,
    t,
    think: k !== 'overall_tps',
    v: (s) => s[k]?.mean || 0,
    r: (s) => (k === 'overall_tps' ? fmtN(s[k]?.mean) : fmtS(s[k]?.mean)),
  })),
  { k: 'ttfb', t: 'TTFB', v: (s) => s.ttfb.mean || 1e9, r: (s) => fmtS(s.ttfb.mean) },
  {
    k: 'ttft',
    t: 'TTFT',
    v: (s) => s.ttft.mean || 1e9,
    r: (s) =>
      `<span class="${cTtft(s.ttft.mean)}">${fmtS(s.ttft.mean)}</span>${s.ttft.n > 1 ? `<span class="sd" title="标准差">±${fmtS(s.ttft.std)}</span>` : ''}${delta(s, 'ttft', true)}`,
  },
  {
    k: 'ttft_text',
    t: 'TTFT 文本',
    v: (s) => (s.ttft_text && s.ttft_text.mean) || 1e9,
    r: (s) => (s.ttft_text && s.ttft_text.n ? fmtS(s.ttft_text.mean) : '-'),
    text: true,
  },
  {
    k: 'ttft_base',
    t: 'TTFT vs 基线',
    v: (s) => s.ttft_vs_base ?? 1e9,
    r: (s) => baseDelta(s, s.ttft_vs_base),
    base: true,
  },
  { k: 'ttft95', t: 'TTFT P95', v: (s) => s.ttft.p95, r: (s) => fmtS(s.ttft.p95), multi: true },
  { k: 'ttft90', t: 'TTFT P90', v: (s) => s.ttft.p90 || 1e9, r: (s) => fmtS(s.ttft.p90), multi: true },
  { k: 'total', t: '总耗时', v: (s) => s.total.mean || 1e9, r: (s) => fmtS(s.total.mean) },
  { k: 'total90', t: '总 P90', v: (s) => s.total.p90 || 1e9, r: (s) => fmtS(s.total.p90), multi: true },
  {
    k: 'total_base',
    t: '总 vs 基线',
    v: (s) => s.total_vs_base ?? 1e9,
    r: (s) => baseDelta(s, s.total_vs_base),
    base: true,
  },
  {
    k: 'out',
    t: '输出 tok',
    v: (s) => s.out_tokens.mean,
    r: (s) =>
      s.out_tokens.n
        ? Math.round(s.out_tokens.mean) +
          (s.tokens_source && s.tokens_source !== 'usage'
            ? '<span class="est" title="接口未返回 usage，按字符估算">估</span>'
            : '')
        : '-',
  },
  {
    k: 'think',
    t: '思考 tok',
    v: (s) => s.reasoning_tokens_mean || 0,
    r: (s) => (s.reasoning_tokens_mean ? Math.round(s.reasoning_tokens_mean) : '-'),
    think: true,
  },
  {
    k: 'chars',
    t: '字数',
    v: (s) => s.text_chars_mean || 0,
    r: (s) => (s.text_chars_mean ? Math.round(s.text_chars_mean) : '-'),
  },
  {
    k: 'trunc',
    t: '截断',
    v: (s) => s.truncated || 0,
    r: (s) => (s.truncated ? `<span class="r">${s.truncated}</span>` : '-'),
    trunc: true,
  },
  {
    k: 'tps',
    t: 'tok/s',
    v: (s) => s.tps.mean,
    r: (s) =>
      `<span class="${s.tokens_source && s.tokens_source !== 'usage' ? 'y' : cTps(s.tps.mean)}">${fmtN(s.tps.mean)}</span>${s.tokens_source && s.tokens_source !== 'usage' ? '<span class="est" title="估算值，不参与排名">估</span>' : ''}${delta(s, 'tps', false)}`,
  },
  {
    k: 'tpsr',
    t: 'tok/s 范围',
    v: (s) => s.tps.min,
    r: (s) => (s.tps.n ? `${fmtN(s.tps.min)}~${fmtN(s.tps.max)}` : '-'),
    multi: true,
  },
  {
    k: 'cv',
    t: '稳定 CV',
    v: (s) => (s.ttft.mean ? s.ttft.std / s.ttft.mean : 9),
    r: (s) => {
      const cv = s.ttft.mean ? s.ttft.std / s.ttft.mean : 0;
      return s.ttft.n > 1
        ? `<span class="${cv < 0.15 ? 'g' : cv < 0.4 ? 'y' : 'r'}">${(cv * 100).toFixed(0)}%</span>`
        : '-';
    },
    multi: true,
  },
  { k: 'gap', t: '卡顿', v: (s) => s.max_gap.max, r: (s) => (s.max_gap.n ? fmtS(s.max_gap.max) : '-'), gap: true },
  { k: 'cost', t: '费用', v: (s) => s.cost_total ?? 1e9, r: (s) => fmtCost(s.cost_total), cost: true },
];
function baseDelta(s, v) {
  if (s.baseline) return '<span class="base">基线</span>';
  if (v == null) return '-';
  return `<span class="${v > 0.02 ? 'r' : v < -0.02 ? 'g' : 'mu'}">${v >= 0 ? '+' : '-'}${fmtS(Math.abs(v))}</span>`;
}
function delta(s, k, lowerBetter) {
  const p = S.prev[s.target + '/' + s.model];
  if (k === 'tps' && (s.buffered || s.tokens_estimated || p?.buffered || p?.tokens_estimated)) return '';
  if (!S.showDelta || !p || !p[k] || !p[k].mean || !s[k].mean) return '';
  const d = (s[k].mean - p[k].mean) / p[k].mean;
  if (Math.abs(d) < 0.03) return `<span class="delta mu" title="与 ${p.time} 相比">≈</span>`;
  const good = lowerBetter ? d < 0 : d > 0;
  return `<span class="delta ${good ? 'g' : 'r'}" title="上次 ${k === 'ttft' ? fmtS(p[k].mean) : fmtN(p[k].mean)} (${p.time})">${d > 0 ? '▲' : '▼'}${Math.abs(d * 100).toFixed(0)}%</span>`;
}
function renderSummaryTable() {
  const snap = S.lastSnap;
  if (!snap) return;
  renderSummary($('#summary'), snap.summaries, snap.results, true);
}
function renderSummary(el, sums, results, sortable) {
  S.showDelta = !!sortable;
  if (!sums || !sums.length) {
    el.innerHTML = '<div class="empty">无结果</div>';
    return;
  }
  const multi = sums.some((s) => s.n > 1),
    gap = sums.some((s) => s.max_gap && s.max_gap.n > 0),
    cost = sums.some((s) => s.cost_total != null);
  const think = sums.some((s) => s.reasoning_tokens_mean > 0 || s.reasoning_start?.n),
    text =
      think || sums.some((s) => s.ttft_text && s.ttft_text.n && Math.abs(s.ttft_text.mean - s.ttft.mean) > 0.05),
    trunc = sums.some((s) => s.truncated),
    base = sums.some((s) => s.baseline);
  const cols = SUM_COLS.filter(
    (c) =>
      !store.get('hideCols', []).includes(c.k) &&
      (!c.multi || multi) &&
      (!c.gap || gap) &&
      (!c.cost || cost) &&
      (!c.think || think) &&
      (!c.text || text) &&
      (!c.trunc || trunc) &&
      (!c.base || base),
  );
  let list = [...sums];
  if (sortable && S.sort.key) {
    const c = cols.find((x) => x.k === S.sort.key);
    if (c)
      list.sort((a, b) => {
        const x = c.v(a),
          y = c.v(b);
        return (x > y ? 1 : x < y ? -1 : 0) * (S.sort.asc ? 1 : -1);
      });
  }
  let h =
    (S.curNotes && S.curNotes.length
      ? `<div class="note" style="margin:10px 14px 0">${S.curNotes.map((n) => `<div>⚠ ${esc(n)}</div>`).join('')}</div>`
      : '') +
    `<table><thead><tr><th>#</th>${cols.map((c) => `<th class="${c.l ? 'l ' : ''}${sortable ? 'sortable' : ''} ${S.sort.key === c.k ? 'sorted' : ''}" data-k="${c.k}">${c.t}${S.sort.key === c.k ? (S.sort.asc ? ' ↑' : ' ↓') : ''}</th>`).join('')}</tr></thead><tbody>`;
  list.forEach((s, i) => {
    const label = s.target + '/' + s.model;
    h += `<tr class="${results ? 'click' : ''}" data-l="${esc(label)}"><td class="mu">${i + 1}</td>${cols.map((c) => `<td class="${c.l ? 'l' : ''}">${c.r(s)}${c.k === 'label' && s.baseline ? '<span class="base">基线</span>' : ''}</td>`).join('')}</tr>`;
    if (results)
      h += `<tr class="sub" data-sub="${esc(label)}" hidden><td colspan="${cols.length + 1}"></td></tr>`;
  });
  h += '</tbody></table>';
  const errs = sums.flatMap((s) =>
    Object.entries(s.errors || {}).map(
      ([m, n]) =>
        `<div style="padding:4px 12px"><b>${esc(s.target)}/${esc(s.model)}</b> <span class="mu">×${n}</span> <span class="r">${esc(m)}</span></div>`,
    ),
  );
  if (errs.length)
    h += `<div style="padding:8px 0;border-top:1px solid var(--border)"><div class="muted" style="padding:2px 12px 4px">错误汇总</div>${errs.join('')}</div>`;
  el.innerHTML = h;
  if (sortable)
    $$('th.sortable', el).forEach(
      (th) =>
        (th.onclick = () => {
          S.sort = { key: th.dataset.k, asc: S.sort.key === th.dataset.k ? !S.sort.asc : true };
          renderSummaryTable();
        }),
    );
  if (results)
    $$('tr.click', el).forEach(
      (tr) =>
        (tr.onclick = () => {
          const sub = el.querySelector(`tr.sub[data-sub="${CSS.escape(tr.dataset.l)}"]`);
          if (!sub.hidden) {
            sub.hidden = true;
            return;
          }
          const rs = results.filter((r) => r.target + '/' + r.model === tr.dataset.l);
          if (rs.length > 100) drawDetails(sub.firstChild, rs);
          else
            sub.firstChild.innerHTML = `<table><thead><tr><th>#</th><th>状态</th><th>TTFB</th><th>TTFT</th><th>总耗时</th><th>输入</th><th>输出</th><th>tok/s</th><th>chunk</th><th>卡顿</th><th class="l">结束</th><th class="l">输出 / 错误</th></tr></thead><tbody>${rs.map((r) => detailRow(r, false)).join('')}</tbody></table>`;
          sub.hidden = false;
        }),
    );
}
function detailRow(r, withLabel) {
  const prev = r.ok
    ? (r.text || (r.text_chars ? '（未保存正文）' : '')).replace(/\s+/g, ' ').slice(0, 100)
    : r.error;
  return `<tr><td class="mu">${r.index + 1}</td>${withLabel ? `<td class="l">${esc(r.target)}/${esc(r.model)}</td>` : ''}<td><span class="pill ${r.ok ? 'g' : 'r'}">${r.ok ? 'OK' : 'FAIL'}${r.attempt > 1 ? ' ↻' + r.attempt : ''}</span></td><td>${fmtS(r.ttfb)}</td><td class="${cTtft(r.ttft)}">${fmtS(r.ttft)}</td><td>${fmtS(r.total)}</td><td>${r.input_tokens || '-'}</td><td>${r.output_tokens ? (r.tokens_estimated ? '~' : '') + r.output_tokens : '-'}</td><td class="${r.tokens_estimated ? 'y' : cTps(r.tps)}">${fmtN(r.tps)}${r.tokens_estimated ? '<span class="est">估</span>' : ''}</td><td>${r.chunks || '-'}</td><td>${r.max_gap > 0 ? fmtS(r.max_gap) : '-'}</td><td class="l ${r.truncated ? 'r' : 'mu'}" title="${esc(r.stop_reason || '')}">${r.truncated ? '截断' : r.stop_reason ? esc(r.stop_reason) : '-'}</td><td class="l ${r.ok ? 'mu' : 'r'}" style="max-width:360px;overflow:hidden;text-overflow:ellipsis;cursor:pointer" data-full="${esc((r.ok ? r.text : r.error) + (r.attempts?.length > 1 ? '\n\n' + JSON.stringify(r.attempts, null, 2) : ''))}" title="点击查看完整内容">${esc(prev)}</td></tr>`;
}
function renderDetails() {
  const snap = S.lastSnap;
  if (!snap) return;
  const q = $('#dt-search').value.toLowerCase(),
    onlyFail = $('#dt-fail').checked;
  const rs = snap.results.filter(
    (r) =>
      (!onlyFail || !r.ok) &&
      (!q || (r.target + '/' + r.model + ' ' + (r.text || '') + ' ' + (r.error || '')).toLowerCase().includes(q)),
  );
  drawDetails($('#details'), rs);
}
function drawDetails(el, rs) {
  let start = 0;
  function draw() {
    el.innerHTML =
      (rs.length > 100
        ? `<div class="row card-b"><button class="btn btn-sm" data-back ${start ? '' : 'disabled'}>上一页</button>${start + 1}–${Math.min(rs.length, start + 100)} / ${rs.length}<button class="btn btn-sm" data-next ${start + 100 >= rs.length ? 'disabled' : ''}>下一页</button></div>`
        : '') + detailsTable(rs.slice(start, start + 100));
    if (rs.length > 100) {
      $('[data-back]', el).onclick = () => {
        start -= 100;
        draw();
      };
      $('[data-next]', el).onclick = () => {
        start += 100;
        draw();
      };
    }
    el.scrollTop = 0;
  }
  draw();
}
function detailsTable(rs) {
  return rs.length
    ? `<table><thead><tr><th>#</th><th class="l">目标 / 模型</th><th>状态</th><th>TTFB</th><th>TTFT</th><th>总耗时</th><th>输入</th><th>输出</th><th>tok/s</th><th>chunk</th><th>卡顿</th><th class="l">结束</th><th class="l">输出预览 / 错误</th></tr></thead><tbody>${rs.map((r) => detailRow(r, true)).join('')}</tbody></table>`
    : '<div class="empty">无匹配记录</div>';
}
$('#dt-search').oninput = renderDetails;
$('#dt-fail').onchange = renderDetails;
document.addEventListener('click', (e) => {
  const td = e.target.closest('td[data-full]');
  if (td) showText('响应记录（历史仅保留前 400 字）', td.dataset.full);
});

// ---------- charts
const CH_BASE = () => ({
  animation: false,
  responsive: true,
  maintainAspectRatio: false,
  interaction: { mode: 'nearest', intersect: false },
  plugins: {
    legend: { position: 'bottom', labels: { boxWidth: 8, boxHeight: 8, usePointStyle: true, pointStyle: 'rect' } },
  },
});
function mkLine(canvas, title, yTitle) {
  const base = CH_BASE();
  return new Chart(canvas, {
    type: 'line',
    data: { datasets: [] },
    options: {
      ...base,
      parsing: false,
      plugins: {
        ...base.plugins,
        title: {
          display: true,
          text: title,
          font: { weight: '600', family: getComputedStyle(document.documentElement).getPropertyValue('--sans') },
        },
      },
      scales: {
        x: {
          type: 'linear',
          title: { display: true, text: tr('第 N 次请求') },
          ticks: { stepSize: 1, precision: 0 },
        },
        y: { beginAtZero: true, title: { display: true, text: yTitle } },
      },
    },
  });
}
function mkBar(canvas) {
  const base = CH_BASE();
  return new Chart(canvas, {
    type: 'bar',
    data: { labels: [], datasets: [] },
    options: {
      ...base,
      plugins: {
        ...base.plugins,
        title: {
          display: true,
          text: tr('平均对比'),
          font: { weight: '600', family: getComputedStyle(document.documentElement).getPropertyValue('--sans') },
        },
      },
      scales: {
        y: { beginAtZero: true, title: { display: true, text: 'TTFT ms' } },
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
function mkDist(canvas) {
  const base = CH_BASE();
  return new Chart(canvas, {
    type: 'bar',
    data: { labels: [], datasets: [] },
    options: {
      ...base,
      plugins: {
        ...base.plugins,
        title: {
          display: true,
          text: tr('TTFT 分布 (min / P50 / P90 / max)'),
          font: { weight: '600', family: getComputedStyle(document.documentElement).getPropertyValue('--sans') },
        },
      },
      scales: { y: { beginAtZero: true, title: { display: true, text: 'ms' } } },
    },
  });
}
function initCharts() {
  for (const c of Object.values(S.charts)) if (c.canvas && c.canvas.id !== 'ch-trend') c.destroy();
  S.charts.ttft = mkLine($('#ch-ttft'), tr('首字延迟 TTFT'), 'ms');
  S.charts.tps = mkLine($('#ch-tps'), tr('输出吞吐'), 'tok/s');
  S.charts.bar = mkBar($('#ch-bar'));
  S.charts.dist = mkDist($('#ch-dist'));
}
function fillBar(ch, sums) {
  if (!ch) return;
  ch.data.labels = sums.map((s) => s.target + '/' + s.model);
  ch.data.datasets = [
    {
      label: tr('TTFT 均值 (ms)'),
      data: sums.map((s) => +(s.ttft.mean * 1000).toFixed(0)),
      backgroundColor: '#1f6f8bcc',
      yAxisID: 'y',
      borderRadius: 0,
    },
    {
      label: tr('吞吐 (tok/s)'),
      data: sums.map((s) => +s.tps.mean.toFixed(1)),
      backgroundColor: '#2f855acc',
      yAxisID: 'y1',
      borderRadius: 0,
    },
  ];
  ch.update();
}
function fillDist(ch, sums) {
  if (!ch) return;
  ch.data.labels = sums.map((s) => s.target + '/' + s.model);
  const c = ['#b8c2cc', '#4a5568', '#c05621', '#c53030'];
  ch.data.datasets = ['min', 'p50', 'p90', 'max'].map((k, i) => ({
    label: k,
    data: sums.map((s) => +(s.ttft[k] * 1000).toFixed(0)),
    backgroundColor: c[i],
    borderRadius: 0,
  }));
  ch.update();
}
function fillLines(chT, chP, results) {
  const groups = {};
  results.forEach((r) => {
    if (r.warmup) return;
    const l = r.target + '/' + r.model;
    (groups[l] = groups[l] || []).push(r);
  });
  Object.entries(groups).forEach(([l, rs], i) => {
    const color = PALETTE[i % PALETTE.length];
    rs.sort((a, b) => a.index - b.index);
    chT.data.datasets.push({
      label: l,
      data: rs.map((r, j) => ({ x: j + 1, y: r.ok ? +(r.ttft * 1000).toFixed(0) : null })),
      borderColor: color,
      backgroundColor: color,
      tension: 0.2,
      pointRadius: 2,
      borderWidth: 1.5,
    });
    chP.data.datasets.push({
      label: l,
      data: rs.map((r, j) => ({ x: j + 1, y: r.ok ? +r.tps.toFixed(1) : null })),
      borderColor: color,
      backgroundColor: color,
      tension: 0.2,
      pointRadius: 2,
      borderWidth: 1.5,
    });
  });
  chT.update();
  chP.update();
}
const renderBar = (sums) => fillBar(S.charts.bar, sums),
  renderDist = (sums) => fillDist(S.charts.dist, sums);
function rankOf(sums) {
  const valid = sums.filter((s) => s.ok > 0),
    r = {};
  if (!valid.length) return r;
  const lab = (s) => s.target + '/' + s.model,
    minBy = (a, f) => a.reduce((m, x) => (f(x) < f(m) ? x : m)),
    maxBy = (a, f) => a.reduce((m, x) => (f(x) > f(m) ? x : m));
  const wt = valid.filter((s) => s.ttft.n > 0);
  if (wt.length) {
    r.ttft = lab(minBy(wt, (s) => s.ttft.mean));
    const stable = wt.filter((s) => s.ttft.n >= 5 && s.success_rate >= 0.95);
    if (stable.length > 1) r.stable = lab(minBy(stable, (s) => (s.ttft.mean ? s.ttft.std / s.ttft.mean : 0)));
  }
  const wp = valid.filter((s) => s.tps.n > 0 && !s.buffered && (!s.tokens_source || s.tokens_source === 'usage'));
  if (wp.length) r.tps = lab(maxBy(wp, (s) => s.tps.mean));
  r.total = lab(minBy(valid, (s) => s.total.mean));
  const enough = valid.filter((s) => s.n >= 5);
  if (enough.length > 1) r.reliable = lab(maxBy(enough, (s) => s.success_rate * 1e6 - s.total.mean));
  return r;
}
function kpiHtml(sums, results, elapsed, done) {
  const rs = results || [],
    oks = rs.filter((r) => r.ok),
    n = results ? rs.length : sums.reduce((a, s) => a + s.n, 0),
    ok = results ? oks.length : sums.reduce((a, s) => a + s.ok, 0);
  const w = (k) => {
    const v = sums.filter((s) => s[k].n > 0);
    const tot = v.reduce((a, s) => a + s[k].n, 0);
    return tot ? v.reduce((a, s) => a + s[k].mean * s[k].n, 0) / tot : 0;
  };
  const rate = n ? ok / n : 0,
    ttft = w('ttft'),
    tps = w('tps');
  return [
    ['总请求', n, done ? '已结束' : '进行中'],
    [
      '成功率',
      n ? `<span class="${cRate(rate)}">${(rate * 100).toFixed(0)}%</span>` : '-',
      `${ok} 成功 / ${n - ok} 失败`,
    ],
    ['平均 TTFT', `<span class="${cTtft(ttft)}">${fmtS(ttft)}</span>`, '首个 token'],
    ['平均吞吐', `<span class="${cTps(tps)}">${fmtN(tps)}</span>`, 'tok/s'],
    ['用时', elapsed != null ? Number(elapsed).toFixed(1) + 's' : '-', `${sums.length} 个目标`],
  ]
    .map(
      ([k, v, s]) =>
        `<div class="kpi"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`,
    )
    .join('');
}

function setCollapsed(hide) {
  $('#run-form').hidden = $('#planbar').hidden = $('#scenarios').hidden = hide;
  $('#toggle-plan').hidden = false;
  $('#toggle-plan').textContent = hide ? '展开配置' : '收起配置';
}
$('#toggle-plan').onclick = () => setCollapsed(!$('#run-form').hidden);
function showTab(tab) {
  $$('#result-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  $('.grid-live').hidden = tab !== 'live';
  $('#charts').hidden = tab !== 'charts' || !hasChart;
  $('#summary').closest('.card').hidden = $('#podium').hidden = $('#cols').hidden = tab !== 'summary';
  $('#details').closest('.card').hidden = tab !== 'details';
  $('#cost-panel').hidden = tab !== 'cost';
  $('#rerun').disabled = !S.lastSnap?.meta?.options || S.lastSnap?.meta?.save_text === false;
  $('#refail').disabled = !S.lastSnap?.results.some((r) => !r.ok);
  if (tab === 'charts')
    Object.values(S.charts).forEach((c) => {
      if (c.canvas) {
        c.resize();
        c.update('none');
      }
    });
}
$$('#result-tabs button').forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
$('#cols div').innerHTML = SUM_COLS.slice(1)
  .map(
    (c) =>
      `<label><input type="checkbox" value="${c.k}" ${store.get('hideCols', []).includes(c.k) ? '' : 'checked'}>${c.t}</label>`,
  )
  .join('');
$('#cols').onchange = () => {
  store.set(
    'hideCols',
    $$('#cols input:not(:checked)').map((c) => c.value),
  );
  renderSummaryTable();
};
function renderCost(snap) {
  $('#cost-panel').innerHTML = card(
    '费用估算 · 仅含有用量的结果，未含预热',
    table(
      ['目标', '输入 tok', '输出 tok', '估算费用', '每万输出 tok', '每次成功', '整体 tok/s'],
      snap.summaries.map((s) => {
        const n = s.out_tokens.mean * s.ok,
          fee = s.cost_total;
        return [
          esc(s.target + '/' + s.model),
          Math.round(s.in_tokens_mean * s.ok),
          Math.round(n),
          fmtCost(fee),
          fmtCost(n && fee != null ? (fee * 10000) / n : null),
          fmtCost(s.ok && fee != null ? fee / s.ok : null),
          fmtN(s.overall_tps?.mean),
        ];
      }),
    ),
  );
}
function rerun(snap, fail = false) {
  const m = snap.meta;
  if (!m?.options || m.save_text === false) return toast('缺少原始提示词，无法原样复测', 'err');
  const targets = fail
    ? snap.summaries.filter((s) => s.fail).map((s) => ({ endpoint: s.target, model: s.model }))
    : m.selections;
  if (!targets?.length) return;
  const o = {
    ...m.options,
    prompt: m.preset && S.presets[m.preset]?.prompt === m.options.prompt ? '' : m.options.prompt,
    preset: m.preset,
    tag: m.tag,
    baseline: m.baseline,
  };
  location.hash = '#/run';
  startRun(targets, o);
}
$('#rerun').onclick = () => rerun(S.lastSnap);
$('#refail').onclick = () => rerun(S.lastSnap, true);
let previewTimer,
  previewSeq = 0;
function schedulePreview() {
  const seq = ++previewSeq;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(async () => {
    const o = collectOptions(),
      targets = [...S.selected].map((k) => {
        const [endpoint, model] = k.split('|');
        return { endpoint, model };
      });
    const el = $('#effective');
    if (!targets.length) {
      el.textContent = '请选择测试模型';
      return;
    }
    try {
      const r = await post('/api/preview', { targets, options: o });
      if (seq === previewSeq)
        el.textContent = `${targets.length} 个目标 · ${o.prompt ? '自定义' : o.preset} · ${o.max_tokens || S.presets[o.preset]?.max_tokens} tokens · 并发 ${o.concurrency} · ${r.requests == null ? o.duration + 's / ' + r.cap + ' 次上限' : '最多 ' + Math.min(r.requests, r.cap) + ' 次'} · 估算 ${r.cost == null ? '未知' : fmtCost(r.cost)}`;
    } catch (e) {
      el.textContent = e.message;
    }
  }, 200);
}
const plans = new Map(store.get('plans', []));
function loadPlans() {
  $('#plans').innerHTML = opt('', '自定义测试方案') + [...plans.keys()].map((k) => opt(k)).join('');
  store.set('plans', [...plans]);
}
$('#plan-save').onclick = () => {
  const name = prompt('保存到此浏览器（含提示词），方案名称', val('plans') || '')?.trim();
  if (!name) return;
  const opts = collectOptions();
  delete opts.proxy;
  plans.set(name, { opts, targets: [...S.selected] });
  loadPlans();
  $('#plans').value = name;
};
$('#plan-delete').onclick = () => {
  plans.delete(val('plans'));
  loadPlans();
};
$('#plans').onchange = () => {
  const plan = plans.get(val('plans'));
  if (!plan) return;
  S.selected = new Set(plan.targets);
  store.set('opts', plan.opts);
  store.set('selected', [...S.selected]);
  OPT_IDS.forEach((k) => ($('#o-' + k).value = plan.opts[k] ?? ''));
  $('#o-baseline').value = '';
  restoreOpts();
  renderTargets();
};
