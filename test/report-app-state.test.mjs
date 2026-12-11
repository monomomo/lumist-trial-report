import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('report app declares current report state before initialization', async () => {
  const source = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  const declarationIndex = source.indexOf('let currentReportData = null;');
  const initializationIndex = source.indexOf('currentReportData = buildFallbackReport');
  assert.notEqual(declarationIndex, -1);
  assert.notEqual(initializationIndex, -1);
  assert.ok(declarationIndex < initializationIndex);
});

test('group feedback review is the recommended classroom record entry', async () => {
  const source = await readFile(new URL('../public/report/paper-workspace.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /家长版试听结论（选填）/);
  assert.match(source, /推荐：从两份群反馈自动整理课堂记录/);
  assert.match(source, /feedbackImport\.open = true/);
  assert.ok(source.indexOf('sourceNotes.before(conclusion, feedbackImport)') < source.indexOf('sourceNotes.after'));
});

test('stage shortcuts stay inside the course plan editor', async () => {
  const html = await readFile(new URL('../public/report/index.html', import.meta.url), 'utf8');
  const courseEditorIndex = html.indexOf('id="course-plan-modal"');
  const shortcutsIndex = html.indexOf('id="workspace-stage-shortcuts"');
  const courseHeaderIndex = html.indexOf('id="course-plan-editor-title"');
  assert.ok(courseEditorIndex >= 0);
  assert.ok(shortcutsIndex > courseEditorIndex);
  assert.ok(shortcutsIndex < courseHeaderIndex);
});

test('summary editor header does not reserve course stage navigation space', async () => {
  const styles = await readFile(new URL('../public/report/styles.css', import.meta.url), 'utf8');
  assert.match(styles, /#summary-editor-modal\.workspace-inline-editor \.plan-editor-header \{ top:86px; \}/);
  assert.match(styles, /\.workspace-stage-shortcuts \{ position:sticky; top:86px;/);
  assert.match(styles, /#course-plan-modal\.workspace-inline-editor \.plan-editor-header \{ position:static; top:auto; \}/);
});

test('course plan pagination reserves print safety space', async () => {
  const source = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  const styles = await readFile(new URL('../public/report/styles.css', import.meta.url), 'utf8');
  assert.match(source, /CSS_PIXELS_PER_INCH = 96/);
  assert.match(source, /MILLIMETERS_PER_INCH = 25\.4/);
  assert.match(source, /REPORT_PAGE_HEIGHT_MM = 296/);
  assert.match(source, /PLAN_PAGE_VERTICAL_PADDING = 84/);
  assert.match(source, /PLAN_PAGE_SAFETY_MARGIN = 32/);
  assert.match(source, /scrollHeight > PLAN_PAGE_AVAILABLE_HEIGHT/);
  assert.equal(source.includes('page.clientHeight'), false);
  assert.match(source, /page = makePage\(\)/);
  assert.match(styles, /\.plan-measurement-host \.plan-page-body \{ overflow:hidden; \}/);
  assert.equal(styles.includes('.plan-measurement-host .plan-page-body { height:100%'), false);
  assert.match(styles, /contain:layout paint; break-inside:avoid-page;/);
  assert.match(styles, /height:296mm !important; min-height:296mm !important; max-height:296mm !important;/);
  assert.match(styles, /\.report-page \{ width:min\(100%,210mm\); aspect-ratio:210 \/ 296;/);
});

test('parent course plan renders stage hours and optional assessment, not lessons', async () => {
  const source = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  const renderer = source.slice(source.indexOf('function renderCoursePlan('), source.indexOf('function renderCoursePlan(') + 6100);
  assert.match(renderer, /compact-plan-stage/);
  assert.match(renderer, /calculateTotalHours/);
  assert.match(renderer, /阶段测/);
  assert.match(renderer, /includesMock && !mock/);
  assert.doesNotMatch(renderer, /plan-lesson-row/);
});

test('summary page compacts and splits by measured A4 content height', async () => {
  const source = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  const styles = await readFile(new URL('../public/report/styles.css', import.meta.url), 'utf8');
  const html = await readFile(new URL('../public/report/index.html', import.meta.url), 'utf8');
  assert.match(html, /class="summary-page-content"/);
  assert.match(html, /class="summary-profile-section"/);
  assert.match(html, /class="summary-learning-section"/);
  assert.match(source, /function layoutSummaryPages\(\)/);
  assert.match(source, /summary-page-compact/);
  assert.match(source, /summary-page-condensed/);
  assert.match(source, /summary-continuation-page/);
  assert.match(source, /scrollHeight <= PLAN_PAGE_AVAILABLE_HEIGHT/);
  assert.match(source, /pageNumber\(item\.dataset\.contentsPage\)/);
  assert.match(styles, /\.summary-measurement-host/);
});

test('parent report identifies the assigned teacher without showing a permanent role label', async () => {
  const source = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  const html = await readFile(new URL('../public/report/index.html', import.meta.url), 'utf8');
  assert.match(html, /<small>任课教师<\/small><b id="info-teacher"><\/b>/);
  assert.doesNotMatch(html, /info-teacher-credentials/);
  assert.doesNotMatch(source, /\['#info-teacher-credentials', activeTeacher\?\.title\]/);
});

test('student trial summary can be edited and persisted with the report', async () => {
  const source = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  const html = await readFile(new URL('../public/report/index.html', import.meta.url), 'utf8');
  const styles = await readFile(new URL('../public/report/styles.css', import.meta.url), 'utf8');

  assert.match(html, /id="edit-summary"/);
  assert.match(html, /id="summary-editor-modal"/);
  assert.match(source, /function openSummaryEditor\(\)/);
  assert.match(source, /Object\.assign\(currentReportData, cloneReportSummary\(draftSummary\)\)/);
  assert.match(source, /renderReport\(currentReportData\)/);
  assert.match(styles, /\.summary-editor-content/);
  assert.match(styles, /\.summary-editor-shell \{[^}]*display:flex;[^}]*flex-direction:column;/);
  assert.match(styles, /\.summary-editor-content \{[^}]*flex:1 1 auto;[^}]*height:0;[^}]*overflow-y:scroll;[^}]*display:flex;[^}]*flex-direction:column;/);
  assert.match(styles, /\.summary-editor-content>\.summary-editor-section \{[^}]*flex:none;/);
  assert.match(styles, /scrollbar-gutter:stable/);
  assert.match(styles, /#edit-summary \{ display:none !important; \}/);
});

test('report headers keep one size and page position across content density modes', async () => {
  const styles = await readFile(new URL('../public/report/styles.css', import.meta.url), 'utf8');
  assert.match(styles, /\.report-brand-header \{[^}]*width:285px;[^}]*height:69px;[^}]*margin:0 0 18px;/);
  assert.match(styles, /\.summary-page \{ padding:42px 53px 38px; \}/);
  assert.match(styles, /\.reference-plan-page \{ padding:42px 53px 38px;/);
  assert.equal(styles.includes('report-brand-header { width:250px'), false);
  assert.equal(styles.includes('report-brand-header { width:225px'), false);
});

test('the compact PDF retains the original promotional appendices without the paused services page', async () => {
  const html = await readFile(new URL('../public/report/index.html', import.meta.url), 'utf8');
  for (const id of ['report-trial-summary', 'report-plan-overview', 'report-promotion']) {
    assert.ok(html.includes('data-contents-page="' + id + '"'));
  }
  assert.doesNotMatch(html, /id="report-services"|班主任跟进/);
  assert.doesNotMatch(html, /teacher-page/);
  const appendices = ['sat-results-page', 'ap-subject-results-page', 'company-page', 'course-introduction-page', 'closing-page'];
  assert.deepEqual([...html.matchAll(/<article class="report-page (\S+)[^"]*report-promotion-page/g)].map(match => match[1]), appendices);
});

test('new report form starts with empty teacher inputs', async () => {
  const source = await readFile(new URL('../public/report/index.html', import.meta.url), 'utf8');
  for (const id of ['student-name', 'target-score', 'total-hours']) {
    const input = source.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))?.[0] || '';
    assert.equal(input.includes('value='), false);
  }
  assert.match(source, /<textarea id="teacher-notes"[^>]*><\/textarea>/);
  assert.match(source, /id="planning-scenario"/);
  assert.match(source, /id="lesson-count"/);
  assert.match(source, /请根据实际授课安排独立填写/);
  assert.match(source, /id="planning-focus-options"/);
  assert.match(source, /课程规划侧重点（选填，最多 3 项）/);
  assert.equal(source.match(/data-scenario-sample=/g)?.length, 3);
});

test('scenario samples follow the selected SAT or AP subject', async () => {
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  const htmlSource = await readFile(new URL('../public/report/index.html', import.meta.url), 'utf8');
  assert.match(appSource, /getPlanningScenarioSample\(scenario, currentSubjectCode\)/);
  assert.match(appSource, /当前提供 \$\{getSubjectShortName\(code\)\} 的预习、同步和冲刺样例/);
  assert.match(htmlSource, /id="scenario-sample-hint"/);
});

test('total hours and lesson count are entered independently', async () => {
  const source = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /function suggestLessonCount/);
  assert.doesNotMatch(source, /\$\('#lesson-count'\)\.value = String\(range\.minimum\)/);
  assert.match(source, /element\.dataset\.workflowFocus = message\.focus \|\| ''/);
  assert.match(source, /function clearResolvedLessonCountError\(\)[\s\S]*?notice\.dataset\.workflowFocus !== '#lesson-count'[\s\S]*?课时与课次已确认/);
  assert.match(source, /\$\('#total-hours'\)\.addEventListener\('input', clearResolvedLessonCountError\)/);
  assert.match(source, /\$\('#lesson-count'\)\.addEventListener\('input', clearResolvedLessonCountError\)/);
});

test('switching between SAT and AP clears every teacher-entered field', async () => {
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  assert.match(appSource, /getSubjectTrack\(currentSubjectCode\) !== getSubjectTrack\(code\)/);
  assert.match(appSource, /if \(trackChanged\) resetFormForTrackChange\(options\)/);
  assert.match(appSource, /function resetFormForTrackChange\(\{ clearRecovery = true \} = \{\}\)[\s\S]*?currentReportId = null[\s\S]*?#student-name[\s\S]*?#current-score[\s\S]*?#target-score[\s\S]*?#total-hours[\s\S]*?#lesson-count[\s\S]*?#teacher-notes/);
  assert.match(appSource, /#planning-scenario'\)\.value = ''/);
  assert.match(appSource, /renderPlanningFocusOptions\(\[\]\)[\s\S]*?renderSatMathHoursInputs\(\)/);
  assert.match(appSource, /#language-test-type[\s\S]*?#language-overall-score[\s\S]*?#language-reading-score[\s\S]*?#language-test-date/);
  assert.match(appSource, /uploadedCoursePlan = null[\s\S]*?selectedCoursePlanFile = null[\s\S]*?setPlanningSource\('ai'\)[\s\S]*?if \(clearRecovery\) clearGenerationRecovery\(\)/);
});

test('AP subjects use upcoming May exam options', async () => {
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  const htmlSource = await readFile(new URL('../public/report/index.html', import.meta.url), 'utf8');
  assert.match(htmlSource, /id="ap-exam-date"/);
  assert.match(appSource, /subjectCode\.startsWith\('ap_'\)/);
  assert.match(appSource, /new Date\(\)\.getFullYear\(\) \+ 1/);
  assert.match(appSource, /Array\.from\(\{ length: 5 \}/);
  assert.match(appSource, /`\$\{year\}年5月`/);
});

test('AP subjects use 5 as the default target score', async () => {
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  const routeSource = await readFile(new URL('../app/api/generate-report/route.ts', import.meta.url), 'utf8');

  assert.match(appSource, /目标 AP 成绩（默认 5）/);
  assert.match(appSource, /resolveTargetScore\(currentSubjectCode, \$\('#target-score'\)\.value\)/);
  assert.match(routeSource, /const targetScore = parsed\.data\.targetScore \|\| \(subject\.code\.startsWith\('ap_'\) \? '5' : ''\)/);
  assert.match(routeSource, /promptData = \{[\s\S]*?targetScore,/);
});

test('generation requires a confirmed subject and valid subject scores', async () => {
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  const routeSource = await readFile(new URL('../app/api/generate-report/route.ts', import.meta.url), 'utf8');

  assert.match(appSource, /let subjectSelectionConfirmed = true/);
  assert.match(appSource, /subjectSelectionConfirmed = false/);
  assert.match(appSource, /请从下拉列表中选择课程科目/);
  assert.match(appSource, /validateSubjectScores\(/);
  assert.match(appSource, /if \(!validateGenerationInputs\(\)\) return/);
  assert.match(routeSource, /validateSubjectScores\(subject\.code, parsed\.data\.currentScore, targetScore\)/);
  assert.match(routeSource, /failureResponse\('INVALID_SCORE'/);
});

test('generation rejects missing authentication configuration and malformed subjects before AI execution', async () => {
  const routeSource = await readFile(new URL('../app/api/generate-report/route.ts', import.meta.url), 'utf8');
  const authIndex = routeSource.indexOf("stage = 'authentication'");
  const apiKeyIndex = routeSource.indexOf('const apiKey = process.env.OPENAI_API_KEY');
  assert.ok(authIndex >= 0 && authIndex < apiKeyIndex);
  assert.match(routeSource, /auth\.status === AUTH_STATUS\.SUPABASE_NOT_CONFIGURED/);
  assert.match(routeSource, /failureResponse\('SYSTEM_NOT_CONFIGURED'/);
  assert.match(routeSource, /subjectCode: z\.enum\(SUBJECT_CODES/);
  assert.match(routeSource, /const requestBody = await readRequestBody\(request\)/);
  assert.match(routeSource, /lockedCoursePlan:normalizeLockedCoursePlanInput\(requestBody\.lockedCoursePlan\)/);
});

test('course plan hour changes require confirmation and update the form total', async () => {
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');

  assert.match(appSource, /总课时将从 \$\{previousTotalHours\}h 调整为 \$\{draftCoursePlan\.totalHours\}h/);
  assert.match(appSource, /\$\('#total-hours'\)\.value = String\(draftCoursePlan\.totalHours\)/);
  assert.match(appSource, /\$\('#total-hours'\)\.value = String\(currentReportData\.coursePlan\.totalHours\)/);
});

test('generation waits for checklist confirmation and renders a non-blocking quality review', async () => {
  const htmlSource = await readFile(new URL('../public/report/index.html', import.meta.url), 'utf8');
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  const routeSource = await readFile(new URL('../app/api/generate-report/route.ts', import.meta.url), 'utf8');

  assert.match(htmlSource, /id="generation-checklist-modal"/);
  assert.match(htmlSource, /确认并生成/);
  assert.match(appSource, /if \(!await openGenerationChecklist\(\)\) return/);
  assert.match(appSource, /buildGenerationChecklist\(/);
  assert.match(appSource, /buildReportQualityChecks\(/);
  assert.match(routeSource, /qualityReview: \{/);
  assert.match(routeSource, /subjectScopePassed: !hasSubjectScopeViolation/);
});

test('generation failures expose a safe reference id and unexpected language becomes a report warning', async () => {
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  const routeSource = await readFile(new URL('../app/api/generate-report/route.ts', import.meta.url), 'utf8');
  const promptSource = await readFile(new URL('../lib/subjects/prompt.ts', import.meta.url), 'utf8');
  const guideSource = await readFile(new URL('../docs/老师使用指南.md', import.meta.url), 'utf8');

  assert.match(routeSource, /createGenerationDiagnostics\(\)/);
  assert.match(routeSource, /getUnexpectedLanguageIssues\(report\)/);
  assert.match(routeSource, /\.\.\.finalLanguageIssues/);
  assert.match(routeSource, /criticalWarnings,/);
  assert.doesNotMatch(routeSource, /failureResponse\('UNEXPECTED_LANGUAGE'/);
  assert.match(routeSource, /'x-request-id': diagnostics\.requestId/);
  const requestSource = await readFile(new URL('../public/report/request-utils.js', import.meta.url), 'utf8');
  assert.match(requestSource, /error\.requestId = result\?\.requestId/);
  assert.match(requestSource, /error\.reason = result\.reason/);
  assert.match(requestSource, /error\.suggestion = result\.suggestion/);
  assert.match(appSource, /getWorkflowError/);
  assert.match(appSource, /参考编号/);
  assert.match(promptSource, /不使用日文、韩文、俄文或其他语言文字/);
  assert.match(guideSource, /报告仍会生成，但页面顶部会显示红色警示/);
});

test('generation repairs repeated course wording and preserves remaining issues as warnings', async () => {
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  const routeSource = await readFile(new URL('../app/api/generate-report/route.ts', import.meta.url), 'utf8');
  assert.match(routeSource, /getCoursePlanWordingIssues\(modelReport\)/);
  assert.match(routeSource, /\.\.\.finalWordingIssues/);
  assert.doesNotMatch(routeSource, /failureResponse\('COURSE_PLAN_STYLE_REPETITION'/);
  assert.match(routeSource, /reason: details\.reason/);
  assert.match(routeSource, /suggestion: details\.suggestion/);
  assert.match(appSource, /showWorkflowError/);
});

test('generation handles non-JSON platform timeout pages without exposing parser errors', async () => {
  const requestSource = await readFile(new URL('../public/report/request-utils.js', import.meta.url), 'utf8');
  assert.match(requestSource, /JSON\.parse\(text\)/);
  assert.match(requestSource, /response\.status === 502 \|\| response\.status === 504/);
  assert.match(requestSource, /生成请求等待超时/);
});

test('AI-led reports request a phase plan without generating detailed lessons', async () => {
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  const generationSource = await readFile(new URL('../lib/reports/batch-generation.ts', import.meta.url), 'utf8');
  assert.match(appSource, /operation: 'plan'/);
  assert.doesNotMatch(appSource, /operation: 'outline'|operation: 'stage'/);
  assert.match(generationSource, /只写阶段，不返回 lessons/);
  assert.match(generationSource, /allocatePhaseSlots\(stages, context\.lessonDurations\)/);
  assert.match(generationSource, /AI 没有为课程阶段关联正确的 AP 考纲部分/);
  assert.doesNotMatch(appSource, /generateAiReport[\s\S]*reconcileCoursePlanLessonCount/);
});

test('batched generation forbids invented classroom evidence', async () => {
  const routeSource = await readFile(new URL('../lib/reports/batch-generation.ts', import.meta.url), 'utf8');
  const guardSource = await readFile(new URL('../lib/reports/classroom-fact-guard.ts', import.meta.url), 'utf8');
  assert.match(routeSource, /都必须能在 teacherNotes 中找到直接依据/);
  assert.match(routeSource, /不得把未来课程计划改写成已经发生的课堂事实/);
  assert.match(routeSource, /不得新增或推断学生已经出现过的具体错误、课堂动作、正确率或提示后表现/);
  assert.match(routeSource, /applyClassroomFactGuard/);
  assert.match(routeSource, /applyClassroomFactGuard\(outline/);
  assert.match(guardSource, /具体作答过程将在后续练习中继续观察/);
});

test('Vercel generation saves the finished phase plan without requiring a Netlify worker', async () => {
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  assert.match(appSource, /saveGenerationCheckpoint\(commonPayload, result\)/);
  assert.match(appSource, /loadGenerationCheckpoint\(commonPayload\)/);
  assert.doesNotMatch(appSource, /report-generation-jobs|pollGenerationJob|\.netlify\/functions/);
});

test('displayable content risks do not block generation and render a prominent teacher warning', async () => {
  const htmlSource = await readFile(new URL('../public/report/index.html', import.meta.url), 'utf8');
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  const routeSource = await readFile(new URL('../app/api/generate-report/route.ts', import.meta.url), 'utf8');
  const stylesSource = await readFile(new URL('../public/report/styles.css', import.meta.url), 'utf8');

  assert.match(htmlSource, /id="report-critical-warning"/);
  assert.match(appSource, /renderReportCriticalWarning\(data\)/);
  assert.match(appSource, /报告存在需要老师重点核对的内容/);
  assert.match(routeSource, /\.\.\.finalSyllabusReview\.hardIssues/);
  assert.doesNotMatch(routeSource, /failureResponse\('SYLLABUS_COVERAGE_VIOLATION'/);
  assert.doesNotMatch(routeSource, /failureResponse\('SUBJECT_SCOPE_VIOLATION'/);
  assert.match(stylesSource, /\.report-critical-warning/);
  assert.match(stylesSource, /\.report-critical-warning,\.quality-notice/);
});

test('planning focus is collected, persisted and restored through planning context', async () => {
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  const routeSource = await readFile(new URL('../app/api/generate-report/route.ts', import.meta.url), 'utf8');
  assert.match(appSource, /planningFocusAreas: getSelectedPlanningFocusAreas\(\)/);
  assert.match(appSource, /focusAreas: normalizePlanningFocusAreas\(reportContext\?\.focusAreas \?\? getSelectedPlanningFocusAreas\(\), currentSubjectCode\)/);
  assert.match(appSource, /renderPlanningFocusOptions\(savedPlanningContext\.focusAreas \|\| \[\]\)/);
  assert.match(routeSource, /planningFocusAreas: z\.array/);
  assert.match(routeSource, /focusAreas: planningFocusAreas/);
});

test('parent copy protection applies teacher voice rules to every subject', async () => {
  const source = await readFile(new URL('../app/api/generate-report/route.ts', import.meta.url), 'utf8');
  assert.equal(source.includes("if (subjectCode !== 'sat_math') return report;"), false);
  assert.match(source, /sanitizeParentReport\(modelReport, subject\.code\)/);
  assert.match(source, /getParentVoiceIssues\(report\)/);
  assert.match(source, /上一版报告未通过校验/);
  assert.match(source, /上一版报告：/);
  assert.match(source, /reviewIssues = reviewReport\(modelReport\)/);
  assert.match(source, /reconcileCoursePlanLessonCount/);
  assert.doesNotMatch(source, /generatedLessonCount !== lessonDurations\.length/);
  assert.match(source, /diagnostics\.record\('accepted_with_warnings'/);
  assert.match(source, /原始课堂记录/);
  assert.match(source, /已知事实/);
  assert.match(source, /无可用/);
  assert.match(source, /第三者口吻/);
  assert.match(source, /本次试听课中，我先了解了学生目前与/);
  assert.match(source, /接下来我会通过具体任务继续观察/);
});

test('lesson durations are computed before generation and attached after validation', async () => {
  const source = await readFile(new URL('../app/api/generate-report/route.ts', import.meta.url), 'utf8');
  assert.match(source, /buildLessonDurationSlots\(parsed\.data\.totalHours, parsed\.data\.lessonCount\)/);
  assert.match(source, /buildUserInput\(subject, promptData\)/);
  assert.match(source, /getCoursePlanQualityIssues\(report, subject\.code, lessonDurations\.length\)/);
  assert.match(source, /applyLessonDurationSlots\(normalizedStages, lessonDurations\)/);
  assert.match(source, /lessonCountAdjustment\.warning/);
  assert.equal(source.includes('distributeLessonDurations'), false);
  assert.equal(source.includes('duration: z.number()'), false);
  assert.match(source, /content: z\.string\(\)\.min\(8\)\.max\(105\)/);
  assert.match(source, /goal: z\.string\(\)\.min\(8\)\.max\(80\)/);
});

test('teacher-uploaded course plans are locked before feedback and unified report generation', async () => {
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  const htmlSource = await readFile(new URL('../public/report/index.html', import.meta.url), 'utf8');
  assert.match(htmlSource, /name="planning-source" value="upload"/);
  assert.match(htmlSource, /AI 主导生成/);
  assert.match(htmlSource, /老师上传已有规划/);
  assert.match(htmlSource, /id="ai-generation-fields"/);
  assert.match(htmlSource, /accept="\.docx,\.xlsx,\.pdf"/);
  assert.match(htmlSource, /id="course-plan-dropzone"/);
  assert.match(htmlSource, /拖拽文件到这里，或点击选择文件/);
  assert.doesNotMatch(htmlSource, /id="parse-course-plan"/);
  assert.match(appSource, /ai-generation-fields/);
  assert.match(htmlSource, /id="feedback-section-title"/);
  assert.match(htmlSource, /id="teacher-notes-label"/);
  assert.match(appSource, /dataTransfer\.files\[0\]/);
  assert.match(appSource, /parseUploadedCoursePlan\(\)/);
  assert.match(appSource, /uploadedCoursePlanConfirmed/);
  assert.match(appSource, /lockedCoursePlan: cloneCoursePlan\(uploadedCoursePlan\)/);
  assert.match(appSource, /result\.lockedPlan && !satReviewWarnings\.length[\s\S]*confirmUploadedCoursePlan\(result\.lockedPlan\)/);
  assert.match(appSource, /function confirmUploadedCoursePlan\(coursePlan\)[\s\S]*uploadedCoursePlanConfirmed = true[\s\S]*请继续填写试听课反馈/);
  assert.match(appSource, /planningSource === 'upload' \? '填写试听课反馈'/);
  assert.match(appSource, /planningSource === 'upload' && !uploadedCoursePlanConfirmed/);
  assert.match(appSource, /planningSource === 'ai' && currentSubjectCode === 'sat_math'/);
  assert.match(appSource, /planningSource === 'ai' && currentSubjectCode === 'sat_english'/);
  assert.match(appSource, /SAT 课程范围提示/);
  assert.match(appSource, /系统不会修改原文件/);
  assert.match(appSource, /如系统发现范围风险，请复核确认后继续/);
  assert.match(appSource, /summary-editor-modal[\s\S]*isUploadedPlan/);
});

test('generation mode stays immutable from request creation through report saving', async () => {
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  assert.match(appSource, /const generationSource = planningSource;/);
  assert.match(appSource, /formData: collectFormData\(generationSource\)/);
  assert.match(appSource, /setGenerationControlsLocked\(true, generationSource\)/);
  assert.match(appSource, /document\.querySelectorAll\('#report-form input, #report-form select, #report-form textarea,[^']*\[data-form-next\][^']*'\)/);
  assert.match(appSource, /const report = await generateAiReport\(generationInput\)/);
  assert.match(appSource, /if \(source === 'upload'\) \{[\s\S]*if \(!formData\.lockedCoursePlan\) throw new Error\('LOCKED_PLAN_REQUIRED'\)/);
  assert.match(appSource, /if \(formData\.lockedCoursePlan\) throw new Error\('AI_MODE_LOCKED_PLAN_FORBIDDEN'\)/);
  assert.match(appSource, /const reportSource = currentReportData\.planningContext\?\.source === 'upload' \? 'upload' : 'ai';/);
  assert.match(appSource, /teacherNotes: \[\$\('#teacher-notes'\)\.value\.trim\(\), \.\.\.schoolExams\(\)/);
  assert.doesNotMatch(appSource, /teacherNotes: (?:reportSource|planningSource) === 'upload'/);
});

test('generated reports can return to populated inputs and regenerate over the same history record', async () => {
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  const htmlSource = await readFile(new URL('../public/report/index.html', import.meta.url), 'utf8');
  assert.match(htmlSource, /id="regenerate-report"[^>]*>\s*修改生成资料<\/button\s*>/);
  assert.match(appSource, /pendingRegenerationReportId = currentReportId/);
  assert.match(appSource, /currentReportId = pendingRegenerationReportId/);
  assert.match(appSource, /if \(reportSaved\) pendingRegenerationReportId = null/);
  assert.match(appSource, /更新报告/);
});

test('switching from upload mode back to AI isolates file state and restores the AI draft', async () => {
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  assert.match(appSource, /planningSource === 'ai' && nextSource === 'upload'[\s\S]*?aiModeDraft = collectFormDraft\(\)/);
  assert.match(appSource, /clearCoursePlanUploadState\(\)[\s\S]*?coursePlanParseVersion \+= 1[\s\S]*?selectedCoursePlanFile = null[\s\S]*?uploadedCoursePlan = null/);
  assert.match(appSource, /clearCoursePlanUploadState\(\);[\s\S]*?setPlanningSource\('ai'\);[\s\S]*?restoreAiModeDraft\(aiModeDraft\)/);
  assert.match(appSource, /source === 'upload' && uploadedCoursePlanConfirmed[\s\S]*?lockedCoursePlan/);
  assert.match(appSource, /if \(formData\.lockedCoursePlan\) throw new Error\('AI_MODE_LOCKED_PLAN_FORBIDDEN'\)/);
});

test('unlocking generation controls preserves the real generation result notice', async () => {
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  assert.match(appSource, /function setPlanningSource\(value, \{ preserveNotice = false \} = \{\}\)/);
  assert.match(appSource, /if \(!preserveNotice\) \{[\s\S]*generationNotice\.classList\.remove\('error', 'workflow-error'\)/);
  assert.match(appSource, /setPlanningSource\(planningSource, \{ preserveNotice: true \}\)/);
});

test('priority areas preserve complete bilingual subject terms', async () => {
  const routeSource = await readFile(new URL('../app/api/generate-report/route.ts', import.meta.url), 'utf8');
  const styles = await readFile(new URL('../public/report/styles.css', import.meta.url), 'utf8');
  assert.match(routeSource, /priorityAreas: z\.array\(z\.string\(\)\.min\(2\)\.max\(80\)\)/);
  assert.match(routeSource, /parentReport\.priorityAreas\.map\(normalizePlanTitle\)/);
  assert.match(styles, /\.needs-list span \{ max-width:100%; line-height:1\.45; overflow-wrap:anywhere; white-space:normal; \}/);
});

test('generated lessons cannot fail the whole report for page length', async () => {
  const source = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');
  assert.equal(source.includes("throw new Error('COURSE_PLAN_LESSON_TOO_LONG')"), false);
  assert.equal(source.includes('COURSE_PLAN_LESSON_TOO_LONG:'), false);
});

test('generated summary fields allow concise evidence instead of forcing filler', async () => {
  const routeSource = await readFile(new URL('../app/api/generate-report/route.ts', import.meta.url), 'utf8');

  assert.match(routeSource, /overview: z\.string\(\)\.min\(8\)\.max\(500\)/);
  assert.match(routeSource, /lessonSummary: z\.string\(\)\.min\(8\)\.max\(400\)/);
  assert.match(routeSource, /performance: z\.string\(\)\.min\(8\)\.max\(300\)/);
  assert.doesNotMatch(routeSource, /overview: z\.string\(\)\.min\(40\)/);
});

test('AI client supports an explicit OpenAI-compatible base URL', async () => {
  const routeSource = await readFile(new URL('../app/api/generate-report/route.ts', import.meta.url), 'utf8');
  const envSource = await readFile(new URL('../.env.example', import.meta.url), 'utf8');

  assert.match(routeSource, /baseURL: process\.env\.OPENAI_BASE_URL/);
  assert.match(envSource, /^OPENAI_BASE_URL=$/m);
});

test('DeepSeek generation disables thinking and handles non-JSON gateway errors', async () => {
  const routeSource = await readFile(new URL('../app/api/generate-report/route.ts', import.meta.url), 'utf8');
  const appSource = await readFile(new URL('../public/report/app.js', import.meta.url), 'utf8');

  assert.match(routeSource, /isDeepSeek \? 'none'/);
  assert.match(routeSource, /isDeepSeek \? client\.responses\.create\(payload\) : client\.responses\.parse\(payload\)/);
  assert.match(routeSource, /safeParse\(normalizeGeneratedReportCandidate\(value\)\)/);
  assert.match(routeSource, /reviewIssues\.length > 0 && lessonDurations\.length < 20/);
  const requestSource = await readFile(new URL('../public/report/request-utils.js', import.meta.url), 'utf8');
  assert.match(requestSource, /new Error\('INVALID_RESPONSE'\)/);
  assert.match(requestSource, /await response\.text\(\)/);
});
