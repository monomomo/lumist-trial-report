import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ headless: true, channel: process.env.REPORT_TEST_BROWSER_CHANNEL || 'chrome' });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.clock.setFixedTime(new Date('2026-12-18T08:00:00Z'));
page.setDefaultTimeout(5000);
await page.route('**/api/**', route => route.fulfill({ json: { accountId:'sample', displayName:'林老师', reports:[] } }));
const longGoal = '能独立判断函数的单调区间，结合导数符号解释极值，并用英文写出完整推理过程。期末复习时重点检查隐函数求导、链式法则与积分应用，能结合题意说明每个变量的含义，完成限时综合题后独立核对计算结果与变量的单位。';
assert.equal(longGoal.length, 100);
const samples = [];
try {
  await page.goto((process.env.REPORT_TEST_URL || 'http://localhost:3011') + '/report/index.html');
  for (const [subject, score, date, goal, school] of [
    ['ap_calculus_bc','5','2028年5月','',false],
    ['sat_math','780','2027年10月','',false],
    ['ap_calculus_ab','','','期末达到 90 分',true],
    ['ap_calculus_bc','','',longGoal,true],
    ['sat_math','','','',false],
  ]) {
    await page.locator('#subject-select').evaluate((el, value) => {
      el.value = value;
      el.dispatchEvent(new Event('change', { bubbles:true }));
    }, subject);
    await page.locator('#student-name').fill('陈同学');
    await page.locator('#target-score').fill(score);
    await page.locator('#learning-goal').fill(goal);
    await page.locator('#draft-student + details').evaluate(details => { details.open = true; });
    if (subject.startsWith('ap_')) await page.locator('#ap-exam-date').selectOption(date);
    else await page.locator('#exam-date').fill(date);
    if (school && !await page.locator('[data-exam="name"]').count()) {
      await page.locator('#add-school-exam').evaluate(button => button.click());
      for (const [key, value] of [['name','校内微积分期末考'],['date','2027-01-15']]) {
        await page.locator('[data-exam="'+key+'"]').evaluate((el, val) => { el.value = val; }, value);
      }
    }
    await page.locator('#quick-preview-report').click();
    await page.locator('#parent-reading .profile-heading').waitFor();
    const card = page.locator('#reading-info-target-cell');
    assert.equal(await card.isVisible(), Boolean(score || goal || date || school));
    assert.equal(await page.locator('#reading-info-goal').textContent(), goal);
    assert.equal(await page.locator('#reading-info-target').textContent(), score);
    assert.equal(await page.locator('#reading-info-exam-date').textContent(), school ? '2027年1月15日' : date);
    await page.setViewportSize({width:390,height:844});
    assert.ok(await page.locator('#parent-reading .profile-heading').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await page.setViewportSize({width:1440,height:1000});
    await page.locator('[data-preview-mode="preview"]').click();
    await page.emulateMedia({media:'print'});
    const heading = page.locator('#parent-report .profile-heading');
    assert.ok(await heading.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.closest('article').scrollHeight <= el.closest('article').clientHeight + 1));
    samples.push(await heading.evaluate(el => el.outerHTML));
    await page.emulateMedia({media:'screen'});
    await page.locator('#back-edit').click();
  }
  if (process.env.REPORT_HEADER_PDF) {
    await page.evaluate(items => {
      const root = document.createElement('main');
      root.className = 'report-document';
      root.innerHTML = '<article class="report-page summary-page">'+items.slice(0,4).join('<div style="height:42px"></div>')+'</article>';
      document.body.replaceChildren(root);
    }, samples);
    await page.pdf({path:process.env.REPORT_HEADER_PDF, preferCSSPageSize:true, printBackground:true});
  }
  console.log('PASS: AP, SAT, school exams, long goals and empty goals');
} finally {
  await browser.close();
}
