const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body) });
const val = (id) => $('#' + id).value;
const enabled = () => Object.keys(S.endpoints).filter((n) => !S.endpoints[n].disabled);
const opt = (value, label = value) => `<option value="${esc(value)}">${esc(label)}</option>`;
const percent = (x) => (!Number.isFinite(x) ? '—' : (100 * x).toFixed(1) + '%');
const stamp = (x) => (x ? new Date(x * 1000).toLocaleString() : '—');
const table = (headers, rows) =>
  `<div class="tw"><table><thead><tr>${headers.map((h) => `<th class="l">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td class="l">${v ?? '—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const card = (title, body) => `<div class="card"><div class="card-h"><h3>${title}</h3></div>${body}</div>`;
const empty = (s) => `<div class="empty">${s}</div>`;
const err = (e) => toast(e.message || String(e), 'err', 5000);
const statusPill = (ok, label) =>
  `<span class="pill ${ok ? 'g' : 'r'}">${esc(label || (ok ? '通过' : '失败'))}</span>`;
const CHECKS = {
  network: '网络连通',
  models: '模型列表',
  openai: 'Chat Completions',
  responses: 'Responses',
  anthropic: 'Messages',
  gemini: 'Gemini',
  stream: '流式与用量',
  tool: '工具调用',
  json: 'JSON Mode',
  schema: 'Structured Outputs',
  turns: '多轮对话',
  vision: '图片理解',
  context: '上下文召回',
  embedding: 'Embedding',
  rerank: 'Rerank',
  image: '图片生成',
  speech: '语音合成',
  transcribe: '语音识别',
};
for (const [k, v] of Object.entries(CHECKS)) {
  const extra = ['context', 'embedding', 'rerank', 'image', 'speech', 'transcribe'].includes(k);
  $(extra ? '#lab-aux' : '#lab-items').insertAdjacentHTML(
    'beforeend',
    `<label><input type="checkbox" value="${k}" ${extra ? '' : 'checked'}>${v}</label>`,
  );
}
let mode = 'inspect';
$$('#lab-modes button').forEach(
  (b) =>
    (b.onclick = () => {
      mode = b.dataset.mode;
      $$('#lab-modes button').forEach((x) => x.classList.toggle('on', b === x));
      $('#lab-inspect').hidden = mode !== 'inspect';
      $('#lab-tests').hidden = mode === 'inspect';
      $('#lab-all-label').hidden = mode === 'ladder';
      $('#lab-stages').hidden = $('#lab-break').hidden = mode !== 'ladder';
      $('#lab-format').hidden = mode !== 'consistency';
      $('#lab-help').textContent =
        mode === 'protocols'
          ? '每轮依次测试同一模型的 Chat、Responses、Messages 和 Gemini 流式生成。'
          : mode === 'ladder'
            ? '每阶请求数 = 并发 × 重复次数。优先选择成功率 ≥95%、无限流、首字 P95 未翻倍的最高总吞吐档。'
            : '比较返回模型名、文本哈希、格式和截断。别名或随机性都可能造成差异，不能证明模型身份。';
    }),
);
function setModels(prefix) {
  const models = modelsOf(S.endpoints[val(prefix + '-ep')]);
  if (prefix === 'mon') $('#mon-model').innerHTML = models.map((m) => opt(m)).join('');
  else {
    $('#lab-models').innerHTML = models.map((m) => opt(m)).join('');
    $('#lab-model').value = models[0] || '';
  }
}
for (const p of ['lab', 'mon']) $('#' + p + '-ep').onchange = () => setModels(p);
function selectEndpointControls() {
  for (const prefix of ['lab', 'mon', 'm']) {
    const sel = $('#' + prefix + '-ep'),
      cur = sel.value;
    sel.innerHTML =
      (prefix === 'm' ? opt('', '全部端点') : '') +
      enabled()
        .map((n) => opt(n))
        .join('');
    if (enabled().includes(cur)) sel.value = cur;
    if (prefix !== 'm') setModels(prefix);
  }
}
function openLab(n, m) {
  $('#lab-ep').value = n;
  setModels('lab');
  if (m) $('#lab-model').value = m;
  $('#lab-all').checked = false;
  clickMode('inspect');
  location.hash = '#/lab';
}
function clickMode(m) {
  $('#lab-modes [data-mode="' + m + '"]').click();
}
const jobLabels = { running: '运行中', done: '已完成', stopped: '已停止', error: '失败' };
function jobSummary({ status, budget, error }) {
  return [
    tr(jobLabels[status] || '未知'),
    budget.requests + ' ' + tr('次请求'),
    tr('估算费用') + ' ' + estimatedCost(budget),
    budget.unpriced ? budget.unpriced + ' ' + tr('次未定价') : '',
    error,
  ]
    .filter(Boolean)
    .join(' · ');
}
function renderLab(job) {
  let rs = job.rows,
    body = '';
  if (job.mode === 'inspect') {
    body = table(
      ['目标', '检测项目', '结果', '耗时', '依据'],
      rs.map((r) => [
        esc(r.endpoint + '/' + r.model),
        r.check === 'auth' ? '鉴权 · 列表' : CHECKS[r.check],
        r.ok == null ? '未知' : statusPill(r.ok, r.ok ? '通过' : '未通过'),
        fmtS(r.elapsed),
        esc(r.detail),
      ]),
    );
  } else if (job.mode === 'protocols') {
    const summary = group(rs, (r) => r.endpoint + ' / ' + CHECKS[r.provider]).map(([n, a]) => {
      const good = a.filter((r) => r.ok),
        measured = good.filter((r) => !r.estimated && !r.buffered);
      return [
        esc(n),
        good.length + '/' + a.length,
        fmtS(mean(good.map((r) => r.ttft))),
        fmtS(
          quantile(
            good.map((r) => r.ttft),
            0.95,
          ),
        ),
        fmtS(mean(good.map((r) => r.total))),
        fmtN(mean(measured.map((r) => r.tps))),
        esc(a.find((x) => x.error)?.error),
      ];
    });
    body = table(['端点 / 协议', '成功', 'TTFT', 'P95', '总耗时', '实测 tok/s', '错误'], summary);
  } else if (job.mode === 'ladder') {
    const x = rs.at(-1) || {};
    body =
      `<div class="card-b">建议并发 <b>${x.suggested || '—'}</b>　建议档总吞吐 ${fmtN(x.peak)} tok/s　首次限流 ${x.first_limit || '—'}　性能拐点 ${x.knee || '—'}　首字增量含排队与服务波动</div>` +
      table(
        ['并发', '请求数', '成功率', 'TTFT P95', '首字增量', '单请求 tok/s', '总 tok/s', '限流率', '异常'],
        rs.map((r) => [
          r.concurrency,
          r.n,
          percent(r.success),
          fmtS(r.ttft),
          Math.round(r.delta * 1000) + ' ms',
          fmtN(r.tps),
          fmtN(r.total_tps) + (r.estimated ? ' 估' : ''),
          percent(r.limited),
          esc(r.error),
        ]),
      );
  } else {
    const good = rs.filter((r) => r.ok),
      tokens = good.map((r) => r.output_tokens);
    body =
      `<div class="card-b">成功 ${good.length}/${rs.length}　不同回答 ${new Set(good.map((r) => r.text_hash)).size}　格式通过 ${good.filter((r) => r.format_ok).length}　${tokens.length && Math.max(...tokens) > 1.3 * Math.min(...tokens) ? '输出 Token 差异超过 30%' : ''}</div>` +
      table(
        [
          '请求目标',
          '返回模型',
          '状态',
          '哈希',
          '精确匹配',
          '输出 / 思考 tok',
          '流式片段',
          '最大卡顿',
          '截断',
          '预览或错误',
        ],
        rs.map((r) => [
          esc(r.endpoint + '/' + r.model),
          esc(r.response_model || '未返回') + (r.mismatch ? ' ⚠' : ''),
          statusPill(r.ok),
          esc(r.text_hash),
          statusPill(r.format_ok),
          r.output_tokens + ' / ' + r.reasoning_tokens,
          r.chunks,
          fmtS(r.max_gap),
          r.truncated ? '是' : '—',
          esc(r.error || r.preview || ''),
        ]),
      );
  }
  if (job.mode === 'inspect') {
    const accepted = rs.filter((r) => ['openai', 'responses', 'anthropic', 'gemini'].includes(r.check) && r.ok);
    body =
      `<div class="card-b">已验证生成协议　${accepted.map((r) => esc(r.endpoint) + ' · ' + CHECKS[r.check]).join('　') || '—'}<p class="muted">通过表示本次请求满足检查条件。鉴权按列表响应判断，无法确认上游是否强制校验 Key。</p></div>` +
      body;
  }
  $('#lab-out').innerHTML = card(esc(jobSummary(job)), body);
}
const liveJobs = {};
async function watchJob(prefix, body) {
  const key = prefix === 'm' ? 'm-batch' : 'lab-start';
  if (liveJobs[prefix]) return;
  liveJobs[prefix] = true;
  $('#' + key).disabled = true;
  try {
    const { id } = body ? await post('/api/lab', body) : { id: store.get(prefix + '.job') };
    store.set(prefix + '.job', id);
    const rows = [];
    const stop = $('#' + prefix + '-stop');
    stop.disabled = false;
    stop.onclick = () => api('/api/lab/' + id, { method: 'DELETE' }).catch(err);
    while (true) {
      let j;
      try {
        j = await api('/api/lab/' + id + '?offset=' + rows.length);
      } catch (e) {
        if (e.status === 404) {
          store.set(prefix + '.job', null);
          throw e;
        }
        if (e.status) throw e;
        await sleep(1500);
        continue;
      }
      if (j.mode !== 'batch' && mode !== j.mode) clickMode(j.mode);
      rows.push(...j.rows);
      if (prefix === 'lab') renderLab({ ...j, rows });
      else {
        for (const row of j.rows) updateModel(row);
        renderModels();
        $('#m-status').textContent = jobSummary(j);
      }
      if (j.status !== 'running') {
        store.set(prefix + '.job', null);
        if (j.error) toast(j.error, 'err');
        break;
      }
      await sleep(600);
    }
    await loadStats(1);
  } catch (e) {
    err(e);
  } finally {
    liveJobs[prefix] = false;
    $('#' + key).disabled = false;
    $('#' + prefix + '-stop').disabled = true;
  }
}
$('#lab-start').onclick = async () => {
  try {
    const name = val('lab-ep'),
      model = val('lab-model').trim();
    if (!name || !model) throw Error('请添加端点并选择模型');
    const targets = (
      mode !== 'ladder' && $('#lab-all').checked
        ? enabled().filter((n) => n === name || modelsOf(S.endpoints[n]).includes(model))
        : [name]
    ).map((endpoint) => ({ endpoint, model }));
    const checks = $$('#lab-inspect input[type=checkbox]:checked').map((x) => x.value);
    if (mode === 'inspect' && !checks.length) throw Error('请选择检测项目');
    const data = {
      mode,
      targets,
      checks,
      context: val('lab-context'),
      unit_price: val('lab-unit'),
      max_requests: val('lab-max'),
      budget: val('lab-budget'),
      steps: val('lab-steps'),
      repeat: val('lab-repeat'),
      stop_rate: val('lab-threshold'),
      tokens: val('lab-tokens'),
      prompt: val('lab-prompt'),
      expected: val('lab-expected'),
      preview: true,
    };
    if (mode === 'inspect' && checks.includes('transcribe')) {
      const f = $('#lab-audio').files[0];
      if (!f || f.size > 5000000) throw Error('请选择 5MB 内音频');
      data.audio = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(f);
      });
    }
    if (
      mode === 'ladder' &&
      !(await confirmDlg(
        '阶梯压测',
        `${name} / ${model} · 最多 ${data.max_requests || 100} 次请求，请确认端点承载能力。`,
      ))
    )
      return;
    if (targets.length > 1 && !(await confirmDlg('跨端点检测', targets.map((t) => t.endpoint).join('、')))) return;
    await watchJob('lab', data);
  } catch (e) {
    err(e);
  }
};
