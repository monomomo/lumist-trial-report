import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.env.REPORT_TEST_URL || 'http://localhost:3011';
const browser = await chromium.launch({
  headless: true,
  ...(process.env.REPORT_TEST_BROWSER_CHANNEL ? { channel: process.env.REPORT_TEST_BROWSER_CHANNEL } : {}),
});

// 原生报告页和工作台 iframe 分别使用原生输入框和 Ant Design 代理输入框。
async function checkHistorySearch(width, embedded) {
  const page = await browser.newPage({ viewport: { width, height: 844 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let requests = 0;
  let reports = [
    { id: '1', student_name: '林桥', subject: 'AP Calculus AB', status: 'completed', updated_at: '2026-01-02' },
    { id: '2', student_name: '姜小米', subject: 'SAT 数学', status: 'completed', updated_at: '2026-01-01' },
  ];
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/me') return route.fulfill({ json: { accountId: 'mock-teacher', displayName: '测试老师' } });
    if (path !== '/api/reports') return route.abort();
    requests++;
    return route.fulfill({ json: { reports } });
  });
  const wrapper = base + '/history-test';
  await page.route(wrapper, route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><iframe style="position:fixed;inset:0;width:100%;height:100%;border:none" src="/report/index.html"></iframe>',
  }));
  await page.goto(embedded ? wrapper : base + '/report/index.html');
  const view = embedded ? page.frameLocator('iframe') : page;
  const history = view.getByRole(embedded ? 'menuitem' : 'button', { name: '历史报告' });
  await history.click();
  const search = view.getByRole('searchbox', { name: '搜索学生姓名或科目' });
  await search.waitFor();
  const cards = view.locator('.history-card:visible');
  const loadedRequests = requests;
  assert.equal(await cards.count(), 2);
  await search.fill('小米');
  assert.match(await cards.innerText(), /姜小米/);
  await search.fill('ａｐＣaLC');
  assert.match(await cards.innerText(), /林桥/);
  await search.fill('未匹配科目');
  assert.equal(await cards.count(), 0);
  assert.equal(await view.locator('#history-no-match').isVisible(), true);
  assert.match(await view.locator('#history-count').innerText(), /0 \/ 2/);
  await view.locator('#history-clear').click();
  await view.locator('.history-search-box input:not(.report-ui-native):placeholder-shown').waitFor();
  assert.equal(await search.inputValue(), '');
  assert.equal(await cards.count(), 2);
  assert.equal(requests, loadedRequests);
  assert.ok(await view.locator('html').evaluate(root => root.scrollWidth <= root.clientWidth));
  reports = [];
  await history.click();
  await view.getByText('还没有保存过报告', { exact: false }).waitFor();
  assert.equal(await search.isVisible(), false);
  assert.deepEqual(errors, []);
  await page.close();
  console.log(`PASS: history search (${width}px, ${embedded ? 'iframe' : 'native'})`);
}

try {
  for (const width of [1366, 375]) {
    for (const embedded of [false, true]) await checkHistorySearch(width, embedded);
  }
} finally {
  await browser.close();
}
