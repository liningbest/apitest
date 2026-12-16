const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
  const b = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined });
  try {
    const p = await b.newPage({ locale: 'zh-CN', viewport: { width: 1366, height: 820 } });
    const base = process.argv[2],
      errors = [];
    p.setDefaultTimeout(10000);
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('request', (r) => {
      if (!r.url().startsWith(base + '/')) errors.push(r.url());
    });
    const at = (s) => p.locator(s).first(),
      press = (s) => at(s).click();
    const go = async (name, lang = 'zh-CN') => {
      await p.goto(base + '/?lang=' + lang + '#/' + name);
      await at('.page.active[data-page=' + name + ']').waitFor();
    };
    const emptyHistory = '**/api/history?summary=1&last=8';
    await p.route(emptyHistory, (route) =>
      route.fulfill({
        json: [[], [{ n: 0, ok: 0 }], [{ n: 1, ok: 0 }]].map((summaries, i) => ({
          id: 'empty-' + i,
          meta: { time: 'sample ' + i },
          summaries,
        })),
      }),
    );
    await go('overview');
    await at('#home-data a[href*="empty-0"]').waitFor();
    assert.doesNotMatch(await at('#home-data').innerText(), /NaN|Infinity/);
    const rates = await p.locator('#home-data tr:has(a[href*="empty-"]) td:last-child').allTextContents();
    assert.deepEqual(rates, ['—', '—', '0.0%']);
    await p.unroute(emptyHistory);
    await go('run');
    await at('#tg-search').fill('mock-fast');
    await press('#targets [data-all]');
    assert.match(await at('#sel-count').innerText(), /1 个/);
    await press('#tg-all');
    assert.match(await at('#sel-count').innerText(), /2 个/);
    await press('[data-sc=quick]');
    await at('#o-baseline').selectOption({ index: 1 });
    await p.route('**/events', (route) => route.abort());
    await press('#btn-start');
    await at('#export a').waitFor();
    assert.doesNotMatch(await at('#podium').innerText(), /最稳定/);
    const out = await (await p.request.get(base + (await at('#export a').getAttribute('href')))).json();
    assert.equal(out.meta.max_tokens, 64);
    assert.equal(out.summaries.length, 2);
    assert.equal(out.summaries[0].baseline, true);
    assert.ok(Number.isFinite(out.summaries[1].ttft_vs_base));
    await p.unroute('**/events');
    await press('#toggle-plan');
    await press('[data-sc=standard]');
    await at('#o-rounds').fill('20');
    await press('#btn-start');
    await at('#btn-stop:enabled').waitFor();
    await p.waitForFunction(() => document.querySelector('#run-status').textContent.match(/[1-9]/));
    await p.reload();
    console.log('Stopping the active benchmark after reload');
    await press('#btn-stop:enabled');
    await at('#export a').waitFor();
    assert.match(await at('#run-info').innerText(), /已停止/);
    console.log('Stop confirmed');
    await go('history');
    await press('#h-list tr.click');
    const href = await at('#h-detail a[href*=replay]').getAttribute('href');
    const id = new URLSearchParams(href.split('?')[1]).get('replay');
    let resume;
    const held = new Promise((resolve) => {
      resume = resolve;
    });
    await p.route(
      base + '/api/history/' + id,
      async (route) => {
        await held;
        await route.continue();
      },
      { times: 1 },
    );
    await press('#h-detail a[href*=replay]');
    try {
      await at('#replay-loading').waitFor();
      assert.equal(await p.locator('#export a').count(), 0);
    } finally {
      resume();
    }
    await at('#export a[href*="/api/history/"]').waitFor();
    assert.equal(await p.locator('#export a').count(), 4);
    for (const a of await p.locator('#export a').all()) {
      const url = await a.getAttribute('href');
      assert.equal(url.split('?')[0], '/api/history/' + id + '/export');
      assert.equal((await p.request.get(base + url)).status(), 200);
    }
    await press('#toggle-plan');
    await press('[data-sc=quick]');
    await press('#adv summary');
    await press('#o-stream + span');
    await press('#btn-start');
    await at('#export a').waitFor();
    await go('history');
    await at('#h-list tr.click').waitFor();
    assert.doesNotMatch(await at('#h-list').innerText(), /1000000000/);
    await go('models');
    await at('#m-ep').selectOption('A');
    await press('#m-fetch');
    await at('#m-ep').selectOption('B');
    const requested = p.waitForRequest((r) => r.url() === base + '/api/lab');
    await press('#m-list [data-test]');
    assert.equal((await requested).postDataJSON().targets[0].endpoint, 'B');
    await at('#m-batch:enabled').waitFor();
    assert.match(await at('#m-list').innerText(), /可用/);
    assert.match(await at('#m-status').innerText(), /^已完成/);
    await go('lab');
    await press('#lab-start');
    await at('#lab-start:enabled').waitFor();
    assert.match(await at('#lab-out').innerText(), /已验证生成协议/);
    assert.match(await at('#lab-out h3').innerText(), /^已完成/);
    await press('[data-mode=protocols]');
    await at('#lab-repeat').fill('1');
    await press('#lab-start');
    await at('#lab-start:enabled').waitFor();
    assert.equal(await p.locator('#lab-out tbody tr').count(), 4);
    await go('monitor');
    await at('#heat-target:disabled').waitFor();
    assert.equal(await at('#heat-target option:disabled').textContent(), '暂无采样目标');
    await press('#mon-form button');
    await at('#mon-panel [data-toggle]').waitFor();
    await press('#mon-panel [data-toggle]');
    await p.waitForFunction(() => document.querySelector('#mon-panel [data-toggle]').textContent === '恢复');
    await p.setViewportSize({ width: 390, height: 844 });
    for (const name of [
      'overview',
      'run',
      'lab',
      'models',
      'monitor',
      'endpoints',
      'settings',
      'ping',
      'history',
    ]) {
      await go(name);
      await p.waitForTimeout(100);
      assert.equal(await p.evaluate(() => document.body.scrollWidth), 390, name);
      assert.equal(await at('#page-sel').inputValue(), name);
    }
    for (const lang of ['zh-CN', 'zh-TW', 'en']) {
      await go('overview', lang);
      for (const width of [320, 390, 759, 760, 800, 845, 901, 1024, 1319, 1320, 1366]) {
        await p.setViewportSize({ width, height: 844 });
        const rect = async (s) => at(s).boundingBox();
        const header = await rect('.top');
        const sel = await rect('#lang-sel');
        const start = await rect('[data-page="overview"].page .btn-primary');
        const key = lang + ' ' + width;
        assert.ok(sel.width >= 88 && sel.y >= 0 && sel.y + sel.height <= header.height, key);
        assert.ok(sel.x + sel.width <= width && start.y >= header.height, key);
        if (width < 760) {
          const menu = await rect('#page-sel');
          assert.ok(menu.x + menu.width <= sel.x, key);
          assert.equal(await p.locator('#page-sel option').count(), 9);
        } else {
          assert.ok(await at('nav').evaluate((n) => n.scrollWidth <= n.clientWidth), key);
          assert.ok(await at('nav a:last-child').isVisible(), key);
        }
      }
    }
    await p.setViewportSize({ width: 390, height: 844 });
    await at('#page-sel').selectOption('settings');
    await at('.page.active[data-page=settings]').waitFor();
    await p.goBack();
    await at('.page.active[data-page=overview]').waitFor();
    assert.equal(await at('#page-sel').inputValue(), 'overview');
    await at('#page-sel').selectOption('lab');
    await press('[data-mode=protocols]');
    await at('#lab-repeat').fill('1');
    await press('#lab-start');
    await at('#lab-start:enabled').waitFor();
    assert.match(await at('#lab-out h3').innerText(), /^Completed/);
    assert.deepEqual(errors, []);
    console.log('Playwright acceptance passed');
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
