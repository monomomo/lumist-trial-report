import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { buildFallbackReport } from '../public/report/report-domain.js';
import { normalizeGenerationInput } from '../public/report/generation-policy.js';
import { reportCreateSchema, reportUpdateSchema } from '../lib/reports/schema.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ headless: true, ...(process.env.REPORT_TEST_BROWSER_CHANNEL ? { channel: process.env.REPORT_TEST_BROWSER_CHANNEL } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
const input = normalizeGenerationInput({
  source: 'ai', subjectCode: 'ap_calculus_ab', studentName: '稳定性测试学生',
  currentScore: '3', targetScore: '5', examDate: '2027年5月',
  totalHours: 2, lessonCount: 2, planningScenario: 'synchronous', planningFocusAreas: [],
  includeExamTraining: false,
  teacherNotes: '本次课堂完成函数分析，学生能解释图像特征，但对定义域的判断还需练习。',
});
const report = buildFallbackReport(input.subjectCode, input);
report.planningContext = { source: 'ai', scenario: 'synchronous', lessonCount: 2, focusAreas: [], includeExamTraining: false };
report.generationInput = input;
const teachingPlan = (plan) => JSON.parse(JSON.stringify(plan, (key, value) => key === 'id' ? undefined : value));
const id = 'd9428888-122b-4e5f-a3d6-5270e4fd5f3e';
let record = {
  id, student_name: input.studentName, subject: 'AP Calculus AB',
  current_score: input.currentScore, target_score: input.targetScore, exam_date_text: input.examDate,
  original_notes: input.teacherNotes, report_data: report, course_plan: report.coursePlan,
  sales_follow_up: report.salesFollowUp, teacher_snapshot: {}, status: 'completed', updated_at: new Date().toISOString(),
};
const requests = [];
let reusableId = null;
let failReuse = false;
let failGeneration = false;
let batchGate = null;
let feedbackGate = null;
let failSave = false;
let failHistory = false;
let uploadError = 'EMPTY_DOCUMENT';
let expireProfile = false;
const uploadedPlan = {
  totalHours: 2,
  rationale: '原始 Excel 规划，保留老师确认的时长及顺序。',
  stages: [{
    title: '极限与连续判断',
    description: '',
    lessons: [
      {duration:0.5,theme:'读取左右极限',content:'使用图像比较左极限及右极限。',difficulty:'',goal:'',unitCodes:[],sourceText:'示例原始安排 A'},
      {duration:1.5,theme:'分段函数连续性',content:'完整保留老师的具体排课：列出两个区间，再核对连接点函数值。',difficulty:'',goal:'',unitCodes:[],sourceText:'示例原始安排 B'},
    ],
  }],
};
await page.route('**/api/**', async (route) => {
  const request = route.request();
  const path = new URL(request.url()).pathname;
  const body = request.method() === 'GET' || !request.headers()['content-type']?.includes('application/json') ? null : request.postDataJSON();
  requests.push({ path, method: request.method(), body });
  let response;
  if (path === '/api/me') {
    if (expireProfile) return route.fulfill({ status: 401, json: { error: 'UNAUTHORIZED' } });
    response = { accountId: 'mock-teacher', displayName: '测试老师' };
  }
  else if (path === '/api/review-feedback') {
    await feedbackGate?.promise;
    response = { scenario:'intensive', totalHours:30, focus:['knowledge_foundation'], examTraining:true, notes: input.teacherNotes, missing: ['请核对已有阶段测成绩，未测时可安排初测。'] };
  }
  else if (path === '/api/reports/reuse') {
    if (failReuse) return route.abort('failed');
    response = { id: reusableId };
  }
  else if (path === '/api/reports' && request.method() === 'GET') {
    if (failHistory && !new URL(request.url()).searchParams.has('id')) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'REPORT_LIST_FAILED' }) });
    response = new URL(request.url()).searchParams.has('id') ? { report: record } : { reports: [record] };
  } else if (path === '/api/reports') {
    assert.ok(['POST', 'PATCH'].includes(request.method()));
    const validation = (request.method() === 'PATCH' ? reportUpdateSchema : reportCreateSchema).safeParse(body);
    assert.equal(validation.success, true, JSON.stringify(validation.error?.issues));
    if (request.method() === 'PATCH') assert.equal(body.id, id);
    record = { ...record, student_name: body.studentName, original_notes: body.teacherNotes, report_data: body.reportData, course_plan: body.coursePlan, sales_follow_up: body.salesFollowUp };
    if (failSave) return route.abort('failed');
    response = { saved: true, id };
  } else if (path === '/api/generate-report') {
    if (body.planningSource === 'upload') {
      assert.deepEqual(teachingPlan(body.lockedCoursePlan), uploadedPlan);
      response = { report: { ...report, coursePlan: { ...body.lockedCoursePlan, stages: body.lockedCoursePlan.stages.map(stage => ({
        ...stage, parentDescription: '结合图像和分段函数，判断连接处的连续性。',
      })) }, planningContext: { ...report.planningContext, source:'upload' } } };
    } else {
      assert.equal(body.planningSource, 'ai');
      response = { report: { ...report, overview: '我根据补充的课堂观察更新了本次试听总结。', coursePlan: body.lockedCoursePlan } };
    }
  } else if (path === '/api/generate-report-batch') {
    if (failGeneration) return route.abort('failed');
    if (batchGate) await batchGate[body.operation]?.promise;
    assert.equal(body.operation, 'plan');
    const { coursePlan, salesFollowUp, generationInput, planningContext, ...summary } = report;
    const stage = coursePlan.stages[0];
    response = { summary, targetScore:'5', coursePlan: { ...coursePlan, stages: [{
      ...stage, trainingKind:'knowledge',
      assessment: {task:'结合图像判断函数连续性。',target:'能够解释不连续的原因。',adjustment:'复练左右极限。'},
      lessons: coursePlan.stages.flatMap(item => item.lessons).map(lesson => ({...lesson, content:'', goal:'', difficulty:''})),
    }] } };
  } else if (path === '/api/parse-course-plan') {
    if (!uploadError) return route.fulfill({status:200, json:{lockedPlan:uploadedPlan, satReviewWarnings:[]}});
    return route.fulfill({ status: uploadError === 'UNAUTHORIZED' ? 401 : 400, contentType: 'application/json', body: JSON.stringify({ error: uploadError }) });
  } else throw new Error('Unexpected API: ' + path);
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(response) });
});

async function showFormModule(module) {
  if (module === 'review') return;
  await page.locator(`.view.active #form-${module}`).scrollIntoViewIfNeeded();
  if (module === 'student') await page.locator('#draft-student + details').evaluate(details => { details.open = true; });
  if (module === 'feedback') await page.locator('details:has(.feedback-review)').evaluate(details => { details.open = true; });
}

async function requestGeneration() {
  await showFormModule('review');
  await page.locator('#generate-report').click();
}

async function submit() {
  await requestGeneration();
  await page.locator('[data-checklist-action="confirm"]').click();
  await page.locator('#report-view.active #parent-report.layout-edit-mode').waitFor();
}

try {
  await page.goto((process.env.REPORT_TEST_URL || 'http://localhost:3011') + '/report/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#draft-summary').waitFor();
  assert.equal(await page.locator('#planning-scenario').inputValue(), '');
  assert.deepEqual(await page.locator('#new-view .draft-title').allTextContents(), ['学生信息', '试听反馈', '课程规划']);
  assert.equal(await page.locator('#new-view .paper-rail, .form-module-nav').count(), 0);
  const feedbackField = page.locator('#feedback-internal');
  const initialHeight = (await feedbackField.boundingBox()).height;
  const feedbackText = '随堂练习：能画出函数图像，还需检查端点。\n'.repeat(8);
  await feedbackField.fill(feedbackText);
  assert.ok((await feedbackField.boundingBox()).height > initialHeight);
  await page.getByRole('button', { name:'展开编辑内部群反馈' }).click();
  await page.getByRole('dialog', { name:'内部群反馈' }).waitFor();
  await feedbackField.press('End');
  await feedbackField.press('Enter');
  await page.keyboard.insertText('补充课堂观察。');
  await page.keyboard.press('Escape');
  await page.locator('.writing-field > label #feedback-internal').waitFor();
  assert.equal(await feedbackField.inputValue(), feedbackText + '\n补充课堂观察。');
  await feedbackField.fill('');
  assert.equal((await feedbackField.boundingBox()).height, initialHeight);
  console.log('PASS: native feedback grows, expands in place and keeps edits on Escape');
  console.log('Opened report form');
  const sidebarWidth = (await page.locator('.sidebar').boundingBox()).width;
  await page.getByRole('button', { name:'收起导航' }).click();
  assert.ok((await page.locator('.sidebar').boundingBox()).width < sidebarWidth);
  await page.reload();
  await page.getByRole('button', { name:'展开导航' }).waitFor();
  await page.getByRole('button', { name:'展开导航' }).click();
  assert.equal((await page.locator('.sidebar').boundingBox()).width, sidebarWidth);
  await page.setViewportSize({ width:390, height:844 });
  await page.getByRole('button', { name: '历史报告', exact: true }).click();
  await page.locator('#history-view').waitFor({ state:'visible' });
  await page.setViewportSize({ width:1440, height:1000 });
  await page.locator('[data-history-id]').click();
  await page.locator('#report-view').waitFor({ state: 'visible' });
  assert.equal(await page.locator('.report-actions #regenerate-report').count(), 1);
  assert.equal(await page.locator('.paper-rail #regenerate-report, .paper-mobile-nav option[value="source"]').count(), 0);
  await page.locator('#regenerate-report').click();
  assert.equal(await page.locator('#teacher-notes').inputValue(), input.teacherNotes);
  assert.equal(await page.locator('[name="regeneration-plan-mode"][value="preserve"]').isChecked(), true);
  const previousCount = requests.length;
  const checklist = page.locator('#generation-checklist-modal');
  for (const [width, height] of [[1440, 900], [820, 430], [390, 420], [320, 440]]) {
    await page.setViewportSize({ width, height });
    await requestGeneration();
    await checklist.waitFor();
    const body = checklist.locator('.generation-checklist-body');
    const confirm = checklist.locator('[data-checklist-action="confirm"]');
    const position = await confirm.boundingBox();
    assert.ok(position.y >= 0 && position.y + position.height <= height);
    assert.equal(await body.evaluate(element => element.scrollTop), 0);
    const scrollDistance = await body.evaluate(element => {
      element.scrollTop = element.scrollHeight;
      return element.scrollTop;
    });
    if (width === 1440) assert.equal(scrollDistance, 0);
    if (width === 390) assert.ok(scrollDistance > 0);
    assert.deepEqual(await confirm.boundingBox(), position);
    await checklist.getByRole('button', { name: '返回修改' }).click();
    await checklist.waitFor({ state: 'hidden' });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  console.log('PASS: generation checklist scrolls independently of its confirmation controls');
  await submit();
  assert.equal(requests.slice(previousCount).some((item) => item.path.includes('generate-report') || item.method === 'PATCH'), false);
  console.log('PASS: identical current input preserves the report without generation or duplicate saves');

  await page.locator('#regenerate-report').click();
  await page.locator('#teacher-notes').fill(input.teacherNotes + '补充：学生能独立检查边界条件。');
  await submit();
  await page.waitForFunction(() => document.querySelector('#report-view.active .eyebrow')?.textContent === '报告已保存');
  assert.deepEqual(teachingPlan(record.course_plan), teachingPlan(report.coursePlan));
  assert.equal(requests.filter((item) => item.path === '/api/generate-report').length, 1);
  assert.equal(requests.filter((item) => item.path === '/api/generate-report-batch').length, 0);
  console.log('PASS: feedback-only changes update the same saved report and preserve every lesson');

  await page.locator('#regenerate-report').click();
  await showFormModule('planning');
  await page.locator('[name="regeneration-plan-mode"][value="replace"]').check();
  await showFormModule('feedback');
  await page.locator('#teacher-notes').fill('');
  await page.locator('#feedback-family').fill(input.teacherNotes);
  feedbackGate = Promise.withResolvers();
  await page.locator('#review-feedback').click();
  assert.equal(await page.locator('.writing-expand:disabled').count(), 3);
  feedbackGate.resolve();
  feedbackGate = null;
  await page.locator('#feedback-review-status').getByText(/可安排初测/).waitFor();
  assert.equal(await page.locator('.writing-expand:disabled').count(), 0);
  assert.equal(await page.locator('#teacher-notes').inputValue(), input.teacherNotes);
  assert.equal(await page.locator('#group-feedback').evaluate(node => node.open), false);
  await page.locator('#group-feedback summary').filter({ hasText:'查看或修改原始群反馈' }).click();
  await page.locator('#feedback-family').fill(input.teacherNotes + '补充观察。');
  await requestGeneration();
  assert.match(await page.locator('#feedback-review-status').textContent(), /跳过识别/);
  await page.locator('#manual-feedback').click();
  batchGate = { plan:Promise.withResolvers() };
  await requestGeneration();
  await page.locator('[data-checklist-action="confirm"]').click();
  await page.getByText('正在制定阶段规划', { exact:true }).waitFor();
  assert.equal(await page.locator('#planning-scenario').isDisabled(), true);
  assert.equal(await page.locator('.writing-expand:disabled').count(), 3);
  assert.equal(await page.locator('#generation-notice').isVisible(), false);
  const savedBatch = page.waitForResponse(response => response.url().endsWith('/api/reports') && response.request().method() === 'PATCH');
  batchGate.plan.resolve();
  batchGate = null;
  await savedBatch;
  await page.waitForFunction(() => document.querySelector('#report-view.active .eyebrow')?.textContent === '报告已保存');
  assert.equal(requests.filter((item) => item.path === '/api/generate-report-batch').length, 1);
  assert.equal(record.course_plan.stages[0].assessment.target, '能够解释不连续的原因。');
  assert.ok(record.course_plan.stages[0].lessons.every(lesson => !lesson.content && !lesson.goal && !lesson.difficulty));
  assert.equal(await page.locator('#parent-report .compact-plan-stage').count(), 1);
  console.log('PASS: explicit replanning calls the phase endpoint once and does not generate lesson details');
  await page.locator('#report-view:not(.paper-source-editing) #parent-report.layout-edit-mode').waitFor();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.locator('.reference-plan-page').first().evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await page.locator('#report-view [data-paper-chapter="plan"][aria-current]').waitFor();
  await page.getByRole('button', { name: '调整阶段规划' }).click();
  const planDialog = page.getByRole('dialog', { name: '调整阶段规划' });
  assert.ok((await planDialog.getByRole('textbox', { name: '阶段 1 名称' }).inputValue()).trim());
  assert.equal(await planDialog.locator('[data-lesson-row]').count(), 0);
  await planDialog.getByRole('textbox', { name: '阶段重点' }).fill('放弃此次阶段修改');
  await planDialog.getByRole('button', { name: '取消', exact: true }).click();
  await page.locator('#report-view [data-paper-chapter="summary"]').click();
  await page.locator('#overview-text').click();
  const inline = page.locator('#layout-edit-dialog');
  const edited = '纸面编辑后的家长版结论。';
  await inline.getByLabel('本次试听结论').fill(edited);
  await inline.getByRole('button', { name: '应用修改' }).click();
  await page.waitForFunction(value => document.querySelector('#overview-text').textContent === value, edited);
  await page.getByRole('button', { name: '家长版预览' }).click();
  assert.equal(await page.locator('#overview-text').getAttribute('role'), null);
  assert.equal(await page.locator('#overview-text').textContent(), edited);
  await page.getByRole('button', { name: '继续编辑' }).click();
  await page.locator('#regenerate-report').click();
  const source = page.locator('#report-view.paper-source-editing #report-form');
  await source.waitFor();
  assert.equal(await page.locator('#new-view').isVisible(), false);
  assert.equal(await page.locator('#parent-conclusion').inputValue(), edited);
  await page.locator('#teacher-notes').fill('放弃这次资料修改');
  await page.getByRole('button', { name: '取消修改' }).click();
  assert.equal(await page.locator('#overview-text').textContent(), edited);
  console.log('PASS: paper directory tracks scrolling, the phase editor omits lessons and source editing stays on the same report');

  reusableId = id;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await showFormModule('student');
  await page.locator('#subject-search').fill('AP Calculus AB');
  await page.locator('[data-subject-code="ap_calculus_ab"]').click();
  await page.locator('#student-name').fill(record.student_name);
  await page.locator('#current-score').fill('3');
  await page.locator('#target-score').fill('5');
  await page.locator('#ap-exam-date').selectOption(input.examDate);
  await showFormModule('planning');
  await page.locator('#total-hours').fill('2');
  assert.equal(await page.locator('#lesson-count').count(), 0);
  await page.locator('#planning-scenario').evaluate((element) => {
    element.value = 'synchronous';
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await showFormModule('feedback');
  await page.locator('#teacher-notes').fill(record.original_notes);
  const generationCount = requests.filter((item) => item.path.includes('generate-report')).length;
  await submit();
  assert.equal(requests.filter((item) => item.path.includes('generate-report')).length, generationCount);
  assert.match(await page.locator('#report-view .eyebrow').first().textContent(), /已打开之前保存的报告/);
  assert.deepEqual(errors, []);
  console.log('PASS: repeated input in a fresh page opens the existing history record');
  await page.getByRole('button', { name: '新建试听报告', exact: true }).click();
  await showFormModule('student');
  await page.locator('#subject-search').fill('SAT 数学');
  await page.locator('[data-subject-code="sat_math"]').click();
  assert.equal(await page.locator('#total-hours').getAttribute('readonly'), '');
  await showFormModule('planning');
  assert.equal(await page.locator('#lesson-count').count(), 0);
  const mathInputs = page.locator('[data-sat-math-hours]');
  for (const [index, hours] of [5, 6, 3, 4, 2].entries()) await mathInputs.nth(index).fill(String(hours));
  assert.equal(await page.locator('#total-hours').inputValue(), '20');
  await mathInputs.nth(0).fill('5.5');
  assert.equal(await page.locator('#total-hours').inputValue(), '20.5');
  assert.equal(await page.locator('#lesson-count').count(), 0);
  await mathInputs.nth(0).fill('');
  assert.match(await page.locator('#sat-math-hours-summary').textContent(), /填写全部/);
  await showFormModule('student');
  await page.locator('#student-name').fill('切换科目测试');
  await page.locator('#subject-search').fill('AP Calculus AB');
  await page.locator('[data-subject-code="ap_calculus_ab"]').click();
  assert.equal(await page.locator('#student-name').inputValue(), '切换科目测试');
  assert.equal(await page.locator('#planning-scenario').inputValue(), '');
  assert.equal(await page.locator('#teacher-notes').inputValue(), '');
  assert.equal(await page.locator('#total-hours').getAttribute('readonly'), null);
  assert.equal(await page.locator('#total-hours').inputValue(), '');
  assert.deepEqual(errors, []);
  console.log('PASS: SAT Math automatically sums area hours, omits lesson counts and restores AP manual entry');
  failReuse = true;
  await page.locator('#student-name').fill(input.studentName);
  await page.locator('#current-score').fill('3');
  await page.locator('#target-score').fill('5');
  await showFormModule('planning');
  await page.locator('#total-hours').fill('2');
  assert.equal(await page.locator('#lesson-count').count(), 0);
  await page.locator('#planning-scenario').evaluate((element) => { element.value = 'synchronous'; element.dispatchEvent(new Event('change', { bubbles: true })); });
  await showFormModule('feedback');
  await page.locator('#teacher-notes').fill(input.teacherNotes);
  const reuseCount = requests.filter((item) => item.path === '/api/reports/reuse').length;
  const batchCount = requests.filter((item) => item.path === '/api/generate-report-batch').length;
  await submit();
  await page.waitForFunction(() => document.querySelector('#report-view.active .eyebrow')?.textContent === '报告已保存');
  assert.equal(requests.filter((item) => item.path === '/api/reports/reuse').length - reuseCount, 2);
  assert.equal(requests.filter((item) => item.path === '/api/generate-report-batch').length - batchCount, 1);
  console.log('PASS: a persistent reuse lookup network failure retries twice and still generates the report');
  failGeneration = true;
  await page.locator('#regenerate-report').click();
  await showFormModule('planning');
  await page.locator('[name="regeneration-plan-mode"][value="replace"]').check();
  const failedBatchStart = requests.filter((item) => item.path === '/api/generate-report-batch').length;
  await requestGeneration();
  await page.locator('[data-checklist-action="confirm"]').click();
  await page.waitForFunction(() => document.querySelector('#generation-notice').classList.contains('error'));
  const notice = await page.locator('#generation-notice').textContent();
  assert.match(notice, /网络连接中断/);
  assert.doesNotMatch(notice, /渲染异常/);
  assert.equal(requests.filter((item) => item.path === '/api/generate-report-batch').length - failedBatchStart, 2);
  assert.deepEqual(errors, []);
  console.log('PASS: persistent generation connection failures stop after two attempts and are not labeled rendering errors');
  failGeneration = false;
  failSave = true;
  await page.locator('#generation-notice [data-workflow-action="generate"]').click();
  await page.locator('[data-checklist-action="confirm"]').click();
  await page.locator('#report-operation-notice:not(.hidden)').waitFor();
  assert.match(await page.locator('#report-operation-notice').textContent(), /报告尚未保存/);
  assert.match(await page.locator('#report-operation-notice').textContent(), /不要关闭页面/);
  const failedSave = requests.filter((item) => item.path === '/api/reports' && item.method === 'PATCH').at(-1);
  assert.equal(failedSave.body.id, id);
  const beforeSaveRetry = requests.filter((item) => item.path.includes('generate-report')).length;
  failSave = false;
  await page.locator('#report-operation-notice [data-workflow-action="save"]').click();
  await page.locator('#report-operation-notice').waitFor({ state: 'hidden' });
  const retriedSave = requests.filter((item) => item.path === '/api/reports' && item.method === 'PATCH').at(-1);
  assert.equal(retriedSave.body.id, failedSave.body.id);
  assert.equal(requests.filter((item) => item.path.includes('generate-report')).length, beforeSaveRetry);
  console.log('PASS: failed saves retain the report and retry the same report update without regenerating');

  await page.locator('#regenerate-report').click();
  await showFormModule('planning');
  await page.locator('[name="regeneration-plan-mode"][value="replace"]').check();
  await page.evaluate(() => {
    Object.defineProperty(document.querySelector('#overview-text'), 'textContent', {
      configurable: true,
      set() { delete this.textContent; throw new Error('TypeError private_debug_details'); },
    });
  });
  await requestGeneration();
  await page.locator('[data-checklist-action="confirm"]').click();
  await page.locator('#report-operation-notice:not(.hidden)').waitFor();
  const renderNotice = await page.locator('#report-operation-notice').textContent();
  assert.match(renderNotice, /先保存报告/);
  assert.doesNotMatch(renderNotice, /private_debug|TypeError/);
  assert.equal(await page.locator('#report-operation-notice [data-workflow-action="save"]').isVisible(), true);
  const beforeRenderRetry = requests.filter((item) => item.path.includes('generate-report')).length;
  await page.locator('#report-operation-notice [data-workflow-action="render"]').click();
  await page.locator('#report-operation-notice').waitFor({ state: 'hidden' });
  assert.equal(requests.filter((item) => item.path.includes('generate-report')).length, beforeRenderRetry);
  await page.locator('#save-report').click();
  console.log('PASS: rendering failures offer saving and reloading the valid report without regenerating');

  await page.route(/test-image-failure/, (route) => route.abort('failed'));
  failHistory = true;
  await page.getByRole('button', { name: '历史报告', exact: true }).click();
  await page.locator('#history-error-notice').waitFor();
  assert.match(await page.locator('#history-error-notice').textContent(), /不表示历史报告已丢失/);
  failHistory = false;
  await page.locator('#history-error-notice [data-workflow-action="history"]').click();
  await page.locator('[data-history-id]').click();
  await page.locator('#report-view').waitFor({ state: 'visible' });
  console.log('PASS: historical lookup errors can be retried in place without regenerating reports');

  await page.locator('#parent-report .report-contents-page img').evaluate(image => {
    image.src += '?test-image-failure';
  });
  await page.evaluate(() => { window.print = () => { window.testPrintCalls = (window.testPrintCalls || 0) + 1; }; });
  await page.locator('#print-report').click();
  await page.locator('#report-operation-notice:not(.hidden)').waitFor();
  assert.match(await page.locator('#report-operation-notice').textContent(), /未能加载。导出已自动重试一次/);
  assert.equal(await page.locator('#print-report').isEnabled(), true);
  assert.equal(await page.evaluate(() => window.testPrintCalls || 0), 0);
  console.log('PASS: image failures stop incomplete PDF export, explain the next step, and restore the export button');
  await page.unroute(/test-image-failure/);
  await page.locator('#parent-report .report-contents-page img').evaluate(image => {
    image.src = image.src.split('?')[0];
  });

  await page.getByRole('button', { name: '新建试听报告', exact: true }).click();
  await showFormModule('planning');
  await page.locator('label:has([name="planning-source"][value="upload"])').click();
  await page.locator('#teacher-notes').fill('');
  const uploadsBefore = requests.filter(item => item.path === '/api/parse-course-plan').length;
  await page.locator('#course-plan-file').setInputFiles({name:'plan.xlsx', mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer:Buffer.from('file')});
  assert.match(await page.locator('#generation-notice').textContent(), /课堂反馈/);
  assert.equal(requests.filter(item => item.path === '/api/parse-course-plan').length, uploadsBefore);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'teacher-notes');
  await page.locator('#generation-notice [data-workflow-action="dismiss"]').click();
  await page.locator('#teacher-notes').fill(input.teacherNotes);
  console.log('PASS: an Excel file alone never starts an upload');
  await page.locator('#course-plan-file').setInputFiles({ name: 'scanned-plan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('scanned PDF fixture') });
  await page.locator('#course-plan-upload-status.workflow-error').waitFor();
  assert.match(await page.locator('#course-plan-upload-status').textContent(), /扫描件或图片 PDF/);
  assert.match(await page.locator('#course-plan-upload-status').textContent(), /Word、Excel/);
  assert.deepEqual(errors, []);
  console.log('PASS: scan-only upload errors explain which readable file format to upload instead');
  uploadError = 'UNAUTHORIZED';
  const notesBeforeExpiry = await page.locator('#teacher-notes').inputValue();
  await page.locator('#course-plan-file').setInputFiles({ name: 'retry-plan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('PDF fixture') });
  await page.locator('#course-plan-upload-status a[target="_blank"]').waitFor();
  assert.match(await page.locator('#course-plan-upload-status').textContent(), /不要刷新或关闭/);
  assert.equal(await page.locator('#teacher-notes').inputValue(), notesBeforeExpiry);
  console.log('PASS: expired login offers a new login window and preserves existing form contents');
  await page.locator('label:has([name="planning-source"][value="ai"])').click();
  await showFormModule('student');
  await page.locator('#student-name').fill('   ');
  const requestsBeforeInvalidInput = requests.length;
  await requestGeneration();
  assert.match(await page.locator('#generation-notice').textContent(), /请检查学生姓名/);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'student-name');
  assert.equal(requests.length, requestsBeforeInvalidInput);
  await page.getByRole('button', { name:'关闭提示' }).click();
  assert.equal(await page.locator('#generation-notice').isVisible(), false);
  await requestGeneration();
  await page.locator('#generation-notice [data-workflow-action="input"]').click();
  assert.equal(await page.locator('#generation-notice').isVisible(), false);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'student-name');
  console.log('PASS: whitespace-only student names are identified before any generation request');
  await page.locator('#student-name').fill(input.studentName);
  await showFormModule('feedback');
  await page.locator('#teacher-notes').fill('太短');
  await requestGeneration();
  assert.match(await page.locator('#generation-notice').textContent(), /20–6000/);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'teacher-notes');
  console.log('PASS: short feedback receives Chinese writing guidance and field focus');

  await page.evaluate(() => {
    Object.defineProperty(document.querySelector('#overview-text'), 'textContent', {
      configurable: true,
      set() { delete this.textContent; throw new Error('preview_error_private_details'); },
    });
  });
  await showFormModule('review');
  await page.locator('#quick-preview-report').click();
  assert.match(await page.locator('#generation-notice').textContent(), /还没有生成正式报告/);
  assert.equal(await page.locator('#generation-notice [data-workflow-action="save"]').count(), 0);
  await page.locator('#generation-notice [data-workflow-action="quick-preview"]').click();
  await page.locator('#report-view').waitFor({ state: 'visible' });
  assert.match(await page.locator('#report-view .eyebrow').first().textContent(), /未生成、未保存/);
  assert.equal(await page.locator('#save-report').isVisible(), false);
  await page.locator('[data-preview-mode="preview"]').click();
  assert.equal(await page.locator('#back-edit').isVisible(), true);
  await page.locator('#back-edit').click();
  assert.equal(await page.locator('#new-view').isVisible(), true);
  assert.deepEqual(errors, []);
  console.log('PASS: style preview can retry and return to the form from the complete layout');
  await showFormModule('student');
  await page.locator('#subject-search').fill('SAT 数学');
  await page.locator('[data-subject-code="sat_math"]').click();
  await page.locator('#quick-preview-report').click();
  assert.equal(await page.locator('#parent-reading .report-promotion-page:visible').count(), 5);
  assert.match(await page.locator('#parent-reading > .report-page').first().locator('img').getAttribute('src'), /sat-cover\.png$/);
  assert.match(await page.locator('#reading-report-services img').getAttribute('src'), /supervision/);
  assert.equal(await page.locator('#parent-reading .service-page').count(), 1);
  assert.match(await page.locator('#reading-report-high-score-image').getAttribute('src'), /sat-high-score/);
  await page.locator('[data-preview-mode="preview"]').click();
  await page.emulateMedia({ media:'print' });
  assert.equal(await page.locator('#parent-report .report-promotion-page:visible').count(), 5);
  if (process.env.REPORT_TEST_SAT_PDF) {
    await page.pdf({path:process.env.REPORT_TEST_SAT_PDF, preferCSSPageSize:true, printBackground:true});
  }
  await page.emulateMedia({ media:'screen' });
  await page.locator('#back-edit').click();
  console.log('PASS: SAT reading and print views retain supervision and the four original promotional pages');
  const shortRecord = record;
  const longStages = Array.from({ length:20 }, (_, index) => ({
    ...report.coursePlan.stages[0], title:'阶段' + index + '阶段主题'.repeat(12),
    description:'本阶段练习与课堂反馈'.repeat(12),
    assessment:{ objective:'能独立判断函数是否连续并解释依据', task:'完成阶段测', target:'根据阶段测试检验学习表现'.repeat(9), adjustment:'复练后再次测评' },
    lessons:[{ ...report.coursePlan.stages[0].lessons[0], ...(index === 19 ? {theme:'考前全真模考'} : {}) }],
  }));
  const longPlan = { ...report.coursePlan, totalHours:20, stages:longStages };
  record = { ...record, course_plan:longPlan, report_data:{ ...record.report_data, coursePlan:longPlan,
    generationInput:{ ...input, teacherNotes:input.teacherNotes+'\n【校内考试】{"name":"校内单元测验","date":"","scope":"连续性","hours":"2"}' },
  } };
  await page.getByRole('button', {name:'历史报告', exact:true}).click();
  await page.locator('[data-history-id]').click();
  await page.waitForFunction(() => document.querySelectorAll('#parent-report .compact-plan-stage').length === 20);
  assert.equal(await page.locator('#parent-report .compact-plan-stage .plan-tag-mock').count(), 1);
  assert.match(await page.locator('.reference-plan-page').getByText('校内单元测验 · 日期待确认',{exact:true}).textContent(),/日期待确认/);
  await page.locator('#report-view [data-paper-chapter="plan"]').click();
  const stageMenu = page.locator('.paper-stage-jump');
  await stageMenu.locator('summary').click();
  assert.equal(await stageMenu.locator('.paper-stage-choice').count(), 20);
  await stageMenu.locator('.paper-stage-choice').nth(3).click();
  assert.equal(await stageMenu.getAttribute('open'), null);
  await page.getByRole('button', { name:'调整阶段规划' }).click();
  assert.equal(await planDialog.getByRole('button', { name:'编辑阶段 4', exact:true }).getAttribute('aria-current'), 'true');
  await planDialog.getByRole('button', { name:'编辑阶段 2', exact:true }).click();
  assert.equal(await planDialog.getByRole('textbox', { name:'阶段 2 名称' }).count(), 1);
  assert.equal(await planDialog.getByRole('textbox', { name:'阶段 4 名称' }).count(), 0);
  const grip = planDialog.getByRole('button', { name:'编辑阶段 2', exact:true });
  const movingStage = await planDialog.getByRole('textbox', { name:'阶段 2 名称' }).inputValue();
  const start = await grip.boundingBox();
  const end = await planDialog.locator('[data-stage-item="0"]').boundingBox();
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps:8 });
  await page.mouse.up();
  assert.equal(await planDialog.getByRole('textbox', { name:'阶段 1 名称' }).inputValue(), movingStage);
  await planDialog.getByRole('button', { name:'编辑阶段 1', exact:true }).press('ArrowDown');
  assert.equal(await planDialog.getByRole('textbox', { name:'阶段 2 名称' }).inputValue(), movingStage);

  await planDialog.getByRole('button', { name:'取消', exact:true }).click();
  await page.emulateMedia({ media:'print' });
  assert.equal(await page.locator('#report-operation-notice').isVisible(), false);
  const layout = await page.locator('#parent-report > .report-page').evaluateAll(pages => ({
    size: pages.length,
    appendices: pages.filter(sheet => sheet.matches('.report-promotion-page')).length,
    stageCount: pages.flatMap(sheet => [...sheet.querySelectorAll('.compact-plan-stage')]).length,
    clipped: pages.some(sheet => sheet.scrollHeight > sheet.clientHeight + 1),
    contents: [...pages[1].querySelectorAll('[data-contents-page]')].map(item => [
      Number(item.textContent), pages.findIndex(sheet => sheet.id === item.dataset.contentsPage) + 1,
    ]),
  }));
  assert.ok(layout.size - layout.appendices <= 10 && layout.size - layout.appendices > 4);
  assert.equal(layout.appendices, 7);
  assert.equal(layout.stageCount, 20);
  assert.equal(layout.clipped, false);
  assert.equal(layout.contents.length, 4);
  assert.equal(layout.contents[0][0], 3);
  assert.ok(layout.contents.every(([label, page]) => label === page && page > 0));
  if (process.env.REPORT_TEST_LONG_PDF) {
    await page.pdf({path:process.env.REPORT_TEST_LONG_PDF, preferCSSPageSize:true, printBackground:true});
  }
  console.log('PASS: twenty stages paginate with a live table of contents and no content clipped');
  await page.emulateMedia({ media:'screen' });
  record = shortRecord;
  await page.getByRole('button', { name: '历史报告', exact: true }).click();
  await page.locator('[data-history-id]').click();
  await page.locator('#parent-report.layout-edit-mode').waitFor();
  const manuallyWritten = '这段是老师写给家长的试听结论。';
  await page.locator('#report-view [data-paper-chapter="summary"]').click();
  await page.locator('#overview-text').click();
  await inline.getByLabel('本次试听结论').fill(manuallyWritten);
  const manualStart = requests.length;
  const savedConclusion = page.waitForResponse(response => response.url().endsWith('/api/reports') && response.request().method() === 'PATCH');
  await inline.getByRole('button', {name:'应用修改'}).click();
  await savedConclusion;
  assert.equal(record.report_data.overview, manuallyWritten);
  assert.equal(record.course_plan.stages.length, shortRecord.course_plan.stages.length);
  assert.equal(requests.slice(manualStart).some(item => item.path.includes('generate-report')), false);
  await page.getByRole('button', { name: '家长版预览' }).click();
  const preview = page.locator('#parent-report.paper-readonly');
  assert.equal(await preview.locator('#overview-text').textContent(), manuallyWritten);
  async function conclusionGeometry() {
    return preview.locator('#overview-text').evaluate(field => {
      const sheet = field.closest('.report-page').getBoundingClientRect();
      const bounds = field.getBoundingClientRect();
      return [sheet.width, sheet.height, bounds.left - sheet.left, bounds.top - sheet.top].map(Math.round);
    });
  }
  const previewGeometry = await conclusionGeometry();
  await page.evaluate(() => {
    window.print = () => {
      window.printAssets = [...document.querySelectorAll('#parent-report :is(.cover-page,.report-promotion-page) img')].map(image => image.currentSrc);
    };
  });
  await page.locator('#print-report').click();
  await page.waitForFunction(() => window.printAssets?.length === 8);
  const printAssets = await page.evaluate(() => window.printAssets);
  assert.match(printAssets[0], /ap-cover-print\.jpg/);
  assert.match(printAssets[1], /ap-mock-print/);
  assert.match(printAssets[2], /supervision-print/);
  assert.match(printAssets[3], /ap-high-score-cases-print\.jpg/);
  assert.match(printAssets[5], /company-introduction-print\.jpg/);
  await page.emulateMedia({ media: 'print' });
  assert.deepEqual(await conclusionGeometry(), previewGeometry);
  assert.equal(await page.locator('#report-view .paper-rail').isVisible(), false);
  assert.equal(await page.locator('#parent-report .reference-plan-page').count(), 1);
  assert.equal(await page.locator('#parent-report .reference-plan-page h2').textContent(), '整体课程规划');
  const pdf = await page.pdf({ path: process.env.REPORT_TEST_SHORT_PDF, preferCSSPageSize: true, printBackground: true });
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  console.log('PASS: hand-written conclusions update the same report and appear in the A4 preview and PDF');
  await page.getByRole('button', { name: '继续编辑' }).click();
  await page.locator('#report-view [data-paper-chapter="plan"]').click();
  await page.getByRole('button', { name: '调整阶段规划' }).click();
  const savedLessons = teachingPlan(record.course_plan.stages[0].lessons);
  await planDialog.getByRole('textbox', { name: '阶段 1 名称' }).fill('阶段名称已更新');
  const savedPlan = page.waitForResponse(response => response.url().endsWith('/api/reports') && response.request().method() === 'PATCH');
  await planDialog.getByRole('button', { name: '应用到报告' }).click();
  await savedPlan;
  assert.deepEqual(teachingPlan(record.course_plan.stages[0].lessons), savedLessons);
  assert.equal(record.course_plan.stages[0].title, '阶段名称已更新');
  assert.equal(await page.locator('#parent-report [data-layout-path="plan.0.title"]').textContent(), '阶段名称已更新');
  console.log('PASS: applying the phase editor updates the printed plan and saves the same history record');
  await page.setViewportSize({ width:390, height:844 });
  const mobileReport = page.locator('#parent-report.layout-edit-mode');
  await page.waitForFunction(() => {
    const report = document.querySelector('#parent-report');
    return report.scrollWidth <= report.clientWidth + 1;
  });
  await page.getByRole('button', { name:'放大报告' }).click();
  assert.ok(await mobileReport.evaluate(report => report.scrollWidth > report.clientWidth));
  await page.getByRole('button', { name:'报告适配屏宽' }).click();
  assert.ok(await mobileReport.evaluate(report => report.scrollWidth <= report.clientWidth + 1));
  await page.locator('#report-view .paper-mobile-nav').selectOption('summary');
  await page.locator('#overview-text').click();
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, 'height', { value:300, configurable:true });
    visualViewport.dispatchEvent(new Event('resize'));
  });
  const editDialog = page.locator('#layout-edit-dialog');
  const editButton = await editDialog.getByRole('button', { name:'应用修改' }).boundingBox();
  assert.ok(editButton.y >= 0 && editButton.y + editButton.height <= 300);
  await editDialog.getByRole('button', { name:'取消' }).click();
  await page.evaluate(() => { delete visualViewport.height; });
  await page.waitForFunction(() => document.activeElement.id === 'overview-text');
  console.log('PASS: mobile report fits the screen, zooms on demand and keeps the editor clear of the keyboard');
  expireProfile = true;
  await page.reload({ waitUntil:'domcontentloaded' });
  const accountNotice = page.locator('.main > #account-notice');
  await accountNotice.getByRole('link', { name:'在新窗口重新登录' }).waitFor();
  assert.equal(await page.locator('#sidebar-teacher').isVisible(), false);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height:900 });
    assert.ok(await accountNotice.evaluate((notice) => notice.scrollWidth <= notice.clientWidth));
    assert.equal(await page.locator('#quick-preview-report').isVisible(), true);
  }
  assert.equal(await page.locator('#draft-status').textContent(), '草稿暂未保存');
  expireProfile = false;
  await accountNotice.getByRole('link', { name:'在新窗口重新登录' }).evaluate((link) => {
    link.addEventListener('click', (event) => event.preventDefault(), { once:true });
    link.click();
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await accountNotice.waitFor({ state:'hidden' });
  assert.equal(await page.locator('#sidebar-teacher').isVisible(), true);
  console.log('PASS: expired teacher session is readable and is rechecked after returning');
  reusableId = null;
  uploadError = '';
  await showFormModule('student');
  await page.locator('#subject-search').fill('AP Calculus AB');
  await page.locator('[data-subject-code="ap_calculus_ab"]').click();
  await page.locator('#student-name').fill('上传流程测试');
  await showFormModule('feedback');
  await page.locator('#teacher-notes').fill('');
  await page.locator('#feedback-internal').fill('建议冲刺，完整规划总课时30小时。需要模考和知识基础补习。');
  await page.locator('#review-feedback').click();
  await page.locator('#feedback-review-status').getByText(/30 小时/).waitFor();
  assert.equal(await page.locator('#planning-scenario').inputValue(), 'intensive');
  assert.equal(await page.locator('#total-hours').inputValue(), '30');
  assert.equal(await page.locator('#include-exam-training').isChecked(), true);
  assert.equal(await page.locator('[name="planning-focus"][value="knowledge_foundation"]').isChecked(), true);
  await showFormModule('planning');
  await page.locator('#total-hours').fill('25');
  await showFormModule('feedback');
  await page.locator('#teacher-notes').fill('');
  await page.locator('#review-feedback').click();
  await page.locator('#feedback-review-status').getByText(/25 小时/).waitFor();
  console.log('PASS: feedback prefill respects manual changes');
  await showFormModule('planning');
  await page.locator('label:has([name="planning-source"][value="upload"])').click();
  await page.locator('#course-plan-file').setInputFiles(process.env.REPORT_TEST_XLSX || {
    name:'阶段规划.xlsx', mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer:Buffer.from('mock file'),
  });
  await page.locator('#course-plan-upload-status').getByText(/课程规划已确认：2 节，共 2 小时/).waitFor();
  await showFormModule('feedback');
  await page.locator('#teacher-notes').fill('');
  await page.locator('#feedback-family').fill(input.teacherNotes);
  await page.locator('#review-feedback').click();
  await page.locator('#feedback-review-status').getByText(/上传文件为准/).waitFor();
  assert.equal(await page.locator('#total-hours').inputValue(), '2');
  const uploadedStart = requests.length;
  const savedUpload = page.waitForResponse(response => response.url().endsWith('/api/reports') && response.request().method() === 'POST');
  await submit();
  await savedUpload;
  const uploadedRequests = requests.slice(uploadedStart);
  assert.equal(uploadedRequests.filter(item => item.path === '/api/generate-report').length, 1);
  assert.ok(uploadedRequests.every(item => item.path !== '/api/generate-report-batch'));
  assert.deepEqual(teachingPlan(record.course_plan.stages[0].lessons), uploadedPlan.stages[0].lessons);
  assert.equal(await page.locator('#parent-report .compact-stage-topics').textContent(), '结合图像和分段函数，判断连接处的连续性。');
  assert.doesNotMatch(await page.locator('#parent-report').textContent(), /完整保留老师的具体排课|班主任跟进/);
  await page.emulateMedia({ media:'print' });
  if (process.env.REPORT_TEST_UPLOAD_PDF) {
    await page.pdf({path:process.env.REPORT_TEST_UPLOAD_PDF, preferCSSPageSize:true, printBackground:true});
  }
  await page.emulateMedia({ media:'screen' });
  console.log('PASS: workbook upload generates only stage explanations and preserves locked lesson rows exactly');

  // 登录后使用 iframe 中的 Ant Design 代理控件，必须实际点击可见按钮，不能只检查原生节点。
  const host = (process.env.REPORT_TEST_URL || 'http://localhost:3011') + '/workspace-test';
  await page.route(host, route => route.fulfill({
    contentType:'text/html',
    body:'<!doctype html><iframe src="/report/index.html" style="position:fixed;inset:0;width:100%;height:100%;border:0"></iframe>',
  }));
  const desk = page.frameLocator('iframe');
  const control = id => desk.locator(`[data-ui-control="${id}"]`);
  for (const width of [1366, 375, 320]) {
    await page.setViewportSize({ width, height:844 });
    await page.goto(host);
    await control('student-name').fill('导航测试');
    const previewBox = await control('quick-preview-report').boundingBox();
    const generateBox = await control('generate-report').boundingBox();
    assert.ok(Math.abs(previewBox.y - generateBox.y) < 3, '预览与生成操作应保持同一行');
    const subject = desk.locator('.report-subject-host .ant-select');
    assert.equal((await subject.boundingBox()).height, (await control('student-name').boundingBox()).height);
    await subject.click();
    const options = desk.locator('.ant-select-dropdown:visible');
    await options.locator('[aria-selected="true"] .anticon-check').waitFor();
    await subject.getByRole('combobox').fill('没有这门课程');
    await options.getByText('没有匹配的科目').waitFor();
    await page.keyboard.press('Escape');
    await options.waitFor({ state:'hidden' });
    assert.equal(await desk.locator('#new-view .paper-rail, .form-module-nav').count(), 0);
    assert.equal((await desk.locator('#draft-feedback').boundingBox()).width, (await desk.locator('#new-view .topbar').boundingBox()).width);
    const family = control('feedback-family');
    const shortHeight = (await family.boundingBox()).height;
    const longFeedback = '今天通过数形结合分析了函数的变化规律。\n'.repeat(32);
    await family.fill(longFeedback);
    const inlineHeight = (await family.boundingBox()).height;
    assert.ok(inlineHeight > shortHeight && inlineHeight < 844 / 2);
    const expand = desk.getByRole('button', { name:'展开编辑学生群反馈' });
    await expand.click();
    const writing = desk.getByRole('dialog', {name:'学生群反馈'});
    await writing.waitFor();
    assert.ok(await family.evaluate(node => node === document.activeElement));
    assert.ok((await family.boundingBox()).height > inlineHeight);
    await family.fill(longFeedback + '课后复习。');
    await writing.getByRole('button', { name:'完成' }).click();
    await desk.locator('.writing-field > label [data-ui-control="feedback-family"]').waitFor();
    assert.ok(await expand.evaluate(node => node === document.activeElement));
    assert.equal(await family.inputValue(), longFeedback + '课后复习。');
    assert.equal(await desk.locator('#feedback-family').inputValue(), await family.inputValue());
    await family.fill('');
    assert.equal((await family.boundingBox()).height, shortHeight);
    await control('feedback-internal').fill('老师填写的原始反馈');
    await control('manual-feedback').click();
    assert.equal(await desk.locator('.recommended-feedback-import').evaluate(node => node.open), false);
    assert.ok(await control('teacher-notes').evaluate(node => node.matches(':focus')));
    if (width === 375) {
      // 让自动保存覆盖整个上限，刷新后检查回填、换行、计数和可滚动范围。
      const fullNotes = '课堂观察与建议。\n'.repeat(700).slice(0, 6000);
      await desk.locator('#draft-status').evaluate(status => {
        // 上次自动保存的提示可能仍然可见，只等待本轮保存完成。
        const observer = new MutationObserver(() => {
          if (status.dataset.state !== 'saved') return;
          observer.disconnect();
          status.dataset.testSaved = 'true';
        });
        observer.observe(status, { childList:true });
      });
      await control('teacher-notes').fill(fullNotes);
      await desk.locator('#draft-status[data-test-saved]').waitFor();
      await page.reload();
      await desk.locator('#draft-status').filter({ hasText:'已恢复上次草稿' }).waitFor();
      await page.waitForFunction(text =>
        document.querySelector('iframe').contentDocument.querySelector('[data-ui-control="teacher-notes"]')?.value === text, fullNotes);
      assert.equal(await desk.locator('#notes-count').textContent(), '6000 / 6000 字');
      assert.ok(await control('teacher-notes').evaluate(el => el.clientHeight > 200 && el.scrollHeight > el.clientHeight));
      // 重新收起恢复的群反馈，再验证下方短文本和重开流程。
      await control('manual-feedback').click();
    }
    await control('teacher-notes').fill('课堂记录');
    assert.equal(await desk.locator('#notes-count').textContent(), '还需 16 字');
    await desk.locator('.recommended-feedback-import summary').click();
    assert.equal(await control('feedback-internal').inputValue(), '老师填写的原始反馈');
    await desk.locator('#draft-plan').scrollIntoViewIfNeeded();
    assert.ok(await desk.locator('#draft-plan').isVisible());
    assert.ok(await desk.locator('html').evaluate(root => root.scrollWidth <= root.clientWidth));
    await desk.getByRole('menuitem', { name:'历史报告' }).click();
    // 历史列表异步插入，等待可见的代理按钮，避免定位到即将隐藏的原生按钮。
    await desk.locator('.history-card .report-ui-host').getByRole('button', { name:'打开报告' }).click();
    await control('regenerate-report').waitFor();
    if (width < 1050) {
      // 目录与实际显示页必须一致，不能按缩放前的 A4 尺寸滚动。
      await page.waitForFunction(() => {
        const doc = document.querySelector('iframe').contentDocument;
        const top = doc.querySelector('#parent-report .summary-page')?.getBoundingClientRect().top;
        const bottom = doc.querySelector('.paper-mobile-controls').getBoundingClientRect().bottom;
        return top >= bottom && top <= bottom + 24;
      });
      await desk.locator('.paper-mobile-controls .ant-select').click();
      await options.getByRole('option', { name:'课程规划' }).click();
    } else {
      await desk.locator('#report-view .paper-rail .report-ui-host').getByRole('button', { name:'课程规划' }).click();
    }
    await desk.locator('.report-stage-jump-trigger').click();
    const menu = desk.locator('.ant-dropdown-menu:visible');
    await menu.locator('.stage-option').first().waitFor();
    const bounds = await menu.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1, '阶段菜单应完整显示在屏幕内');
    await page.keyboard.press('Escape');
    await desk.locator('.paper-course-actions .report-ui-host .paper-course-edit').click();
    const editor = desk.locator('.paper-plan-dialog[open]');
    await editor.locator('.report-ui-host .paper-plan-apply').waitFor();
    assert.ok(await editor.evaluate(node => node.scrollWidth <= node.clientWidth));
    await editor.locator('footer .report-ui-host').getByRole('button', { name:'取消', exact:true }).click();
    await editor.waitFor({ state:'hidden' });
    console.log(`PASS: subject search, stage menu and plan dialog at ${width}px`);
    const savedNotes = await desk.locator('#teacher-notes').inputValue();
    const savedCount = await desk.locator('#notes-count').textContent();
    await control('regenerate-report').click();
    await desk.getByRole('button', { name:'更新报告', exact:true }).waitFor();
    assert.equal(await desk.locator('#report-view .paper-rail:visible, #report-view .paper-mobile-controls:visible').count(), 0);
    assert.equal((await desk.locator('#draft-feedback').boundingBox()).width, (await desk.locator('#report-view .paper-workspace').boundingBox()).width);
    const original = await control('teacher-notes').inputValue();
    const editedNotes = original + '补充学生在课堂上独立解决的问题。';
    await desk.getByRole('button', { name:'展开编辑课堂记录' }).click();
    await control('teacher-notes').fill(editedNotes);
    await page.keyboard.press('Escape');
    await desk.locator('.writing-field > label #teacher-notes').waitFor({ state:'attached' });
    assert.equal(await desk.locator('#teacher-notes').inputValue(), editedNotes);
    const navigateAway = () => desk.getByRole('menuitem', { name:'新建试听报告' }).click();
    let prompt = '';
    page.once('dialog', async dialog => {
      prompt = dialog.message();
      await dialog.dismiss();
    });
    await navigateAway();
    assert.match(prompt, /放弃本次修改/);
    assert.equal(await control('teacher-notes').inputValue(), editedNotes);
    assert.equal(await desk.locator('.paper-source-editing').isVisible(), true);
    await desk.getByRole('button', { name:'取消修改', exact:true }).click();
    await control('regenerate-report').waitFor();
    await control('regenerate-report').click();
    await desk.getByRole('button', { name:'更新报告', exact:true }).waitFor();
    if (width === 1366) {
      await control('teacher-notes').fill('临时修改内容');
      page.once('dialog', dialog => dialog.accept());
    }
    await navigateAway();
    await desk.locator('#new-view.active').waitFor();
    await desk.locator('#new-view .notes-field').waitFor();
    assert.equal(await desk.locator('#notes-count').textContent(), savedCount);
    await page.waitForFunction(notes =>
      document.querySelector('iframe').contentDocument.querySelector('[data-ui-control="teacher-notes"]').value === notes, savedNotes);
    console.log(`PASS: embedded workspace navigation, manual feedback and history editing at ${width}px`);
  }
  // 320px 下成绩分制可能换行，切换焦点后相邻的语言考试选中项仍需完整可见。
  const activeOptions = desk.locator('.ant-select-dropdown:visible');
  await desk.locator('.report-subject-host .ant-select').click();
  await activeOptions.getByRole('option', { name:'SAT 英语' }).click();
  const extra = desk.locator('#draft-summary .paper-options');
  if (!await extra.evaluate(element => element.open)) await extra.locator('summary').click();
  await control('language-test-type').click();
  await activeOptions.getByRole('option', { name:'TOEFL iBT' }).click();
  await control('language-score-scale').click();
  await activeOptions.getByRole('option', { name:/新制/ }).waitFor();
  const selections = desk.locator('.subject-context-grid .ant-select-content:visible');
  assert.equal(await selections.count(), 2);
  assert.ok(await selections.evaluateAll(elements => elements.every(el => el.scrollHeight <= el.clientHeight + 1)));
  await page.keyboard.press('Escape');
  console.log('PASS: SAT English selections stay visible at 320px');
  assert.deepEqual(errors, []);
} catch (error) {
  const view = page.frames().find(frame => frame.url().includes('/report/index.html')) || page;
  console.error({ errors, apiRequests: requests.map(({ path, method }) => ({ path, method })), history: await view.locator('#history-list').allTextContents(), examOptions: await view.locator('#ap-exam-date').allTextContents() });
  throw error;
} finally {
  await browser.close();
}
