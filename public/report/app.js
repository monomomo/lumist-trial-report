import { hasClassroomFeedback, LEGACY_UPLOAD_REPORT_NOTE } from './classroom-feedback.js';
import { trialSummary } from './trial-summary.js';
import { firstApYear, profileGoal } from './profile-goal.js';
import { mountPaperWorkspace } from './paper-workspace.js?v=service-pages-1';
import { cloneCoursePlan, calculateTotalHours, validateCoursePlan, moveItem } from './course-plan-utils.js?v=teacher-desk-3';
import { SUBJECT_CODES, SUBJECT_CATALOG, resolveSubject, validateSubjectScores } from './catalog.js';
import { createSubjectViewModel, normalizeTeacherProfile, buildFallbackReport, resolveTargetScore } from './report-domain.js?v=profile-heading-1';
import { stageUnitLabel } from './stage-unit-label.js';
import { isSchoolFinal, schoolFinalPlacement } from './school-final.js';
import { SUMMARY_FIELD_RULES, cloneReportSummary, validateReportSummary } from './summary-editor-utils.js';
import { buildGenerationChecklist, buildReportQualityChecks, humanizeReportWarning } from './report-quality-utils.js?v=profile-heading-1';
import { PLANNING_SCENARIOS, MAX_PLANNING_FOCUS_AREAS, getPlanningScenarioSample, getPlanningFocusOptions, normalizePlanningFocusAreas, resolvePlanningScenario } from './planning-context.js';
import { detectInputConflicts } from './input-conflict-utils.js';
import { FORM_DRAFT_TTL_MS, GENERATION_CHECKPOINT_TTL_MS, createExpiringRecord, readFreshRecord, createGenerationFingerprint } from './generation-recovery.js';
import { SAT_MATH_AREA_CONFIG, createEmptySatMathHours, sumSatMathHours, validateSatEnglishAssessment, validateSatMathHours } from './sat-context.js';
import { normalizeGenerationInput, getGenerationAction, sameCoursePlan } from './generation-policy.js?v=profile-heading-1';
import { requestReportJson, requestFailureMetadata } from './request-utils.js';
import { getWorkflowError } from './workflow-errors.js?v=feedback-required';
import { waitForPrintImage } from './export-utils.js';

if (window.parent !== window) {
  document.documentElement.classList.add('embedded-workspace');
  import('./workspace-ui.js?v=teacher-desk-4').catch(error => console.warn('Report components unavailable', error));
}

const $ = (selector) => document.querySelector(selector);

function setDraftStatus(text, state = 'idle') {
  const status = $('#draft-status');
  status.textContent = text;
  status.dataset.state = state;
}
const setText = (selector, value) => { $(selector).textContent = value; };
const escapeHtml = (value) => String(value).replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
const CSS_PIXELS_PER_INCH = 96;
const MILLIMETERS_PER_INCH = 25.4;
const REPORT_PAGE_HEIGHT_MM = 296;
const PLAN_PAGE_VERTICAL_PADDING = 84;
const PLAN_PAGE_SAFETY_MARGIN = 32;
const PLAN_PAGE_AVAILABLE_HEIGHT = REPORT_PAGE_HEIGHT_MM / MILLIMETERS_PER_INCH * CSS_PIXELS_PER_INCH
  - PLAN_PAGE_VERTICAL_PADDING
  - PLAN_PAGE_SAFETY_MARGIN;

const SUBJECT_GROUPS = [
  { label: '标化考试', codes: ['sat_math', 'sat_english'] },
  { label: 'AP 数学', codes: ['ap_precalculus', 'ap_calculus_ab', 'ap_calculus_bc', 'ap_statistics'] },
  { label: 'AP 计算机', codes: ['ap_csa', 'ap_csp'] },
  { label: 'AP 物理', codes: ['ap_physics_1', 'ap_physics_2', 'ap_physics_c_mechanics', 'ap_physics_c_electricity_magnetism'] },
  { label: 'AP 自然科学', codes: ['ap_chemistry', 'ap_biology', 'ap_environmental_science'] },
  { label: 'AP 商科与经济', codes: ['ap_business_personal_finance', 'ap_microeconomics', 'ap_macroeconomics', 'ap_micro_macro_economics'] },
  { label: 'AP 历史', codes: ['ap_us_history', 'ap_world_history', 'ap_european_history'] },
  { label: 'AP 社会科学', codes: ['ap_psychology', 'ap_human_geography', 'ap_comparative_government', 'ap_us_government'] },
  { label: 'AP 英语', codes: ['ap_english_literature', 'ap_english_language'] },
  { label: 'AP 艺术', codes: ['ap_art_history', 'ap_music_theory'] },
  { label: 'AP 世界语言', codes: ['ap_chinese', 'ap_latin'] },
  { label: 'AP Capstone', codes: ['ap_seminar'] }
];

const SUBJECT_SEARCH_ALIASES = {
  sat_math: 'SAT数学 数学',
  sat_english: 'SAT英语 阅读 写作',
  ap_precalculus: 'AP预备微积分 预备微积分',
  ap_calculus_ab: 'AP微积分AB 微积分AB',
  ap_calculus_bc: 'AP微积分BC 微积分BC',
  ap_statistics: 'AP统计 统计学',
  ap_csa: 'AP计算机科学A APCSA CSA Java',
  ap_csp: 'AP计算机科学原理 APCSP CSP',
  ap_physics_1: 'AP物理1 代数物理',
  ap_physics_2: 'AP物理2 代数物理',
  ap_physics_c_mechanics: 'AP物理C力学 物理C力学 mechanics',
  ap_physics_c_electricity_magnetism: 'AP物理C电磁 物理C电磁 电磁学 electricity magnetism E&M',
  ap_chemistry: 'AP化学 化学',
  ap_biology: 'AP生物 生物',
  ap_environmental_science: 'AP环境科学 环科',
  ap_microeconomics: 'AP微观经济 微观经济学',
  ap_macroeconomics: 'AP宏观经济 宏观经济学',
  ap_micro_macro_economics: 'AP微观宏观联报 微观宏观 双科经济 Micro Macro economics 联动',
  ap_business_personal_finance: 'AP商业与个人理财 商业 个人理财 商科 Business Personal Finance BPF',
  ap_us_history: 'AP美国历史 APUSH 美史',
  ap_world_history: 'AP世界史 世界历史 WHAP',
  ap_european_history: 'AP欧洲史 欧洲历史',
  ap_psychology: 'AP心理学 心理',
  ap_human_geography: 'AP人文地理 人文地理',
  ap_comparative_government: 'AP比较政府与政治 比较政府 比较政治',
  ap_us_government: 'AP美国政府与政治 美国政府 AP Gov US Gov',
  ap_english_literature: 'AP英语文学与写作 英语文学 文学写作 AP Lit',
  ap_english_language: 'AP英语语言与写作 英语语言 语言写作 AP Lang',
  ap_art_history: 'AP艺术史 艺术历史',
  ap_music_theory: 'AP音乐理论 乐理',
  ap_chinese: 'AP汉语语言与文化 AP中文 汉语 中文',
  ap_latin: 'AP拉丁语 拉丁文',
  ap_seminar: 'AP研讨会 Seminar Capstone'
};

/* ── 科目选择 ── */

let currentSubjectCode = 'sat_math';
let currentReportData = null;
let currentReportId = null;
let reportAutoSaveTimer = null;
let historicalTeacherProfile = null;
let isQuickPreview = false;
let visibleSubjectCodes = [];
let activeSubjectOptionIndex = -1;
let subjectSelectionConfirmed = true;
let generationChecklistResolver = null;
let planningSource = 'ai';
let manualPlanningFields = new Set();
let feedbackRevision = 0;
let uploadedCoursePlan = null;
let uploadedCoursePlanConfirmed = false;
let selectedCoursePlanFile = null;
let coursePlanParseVersion = 0;
let aiModeDraft = null;
let recoveryStorageScope = '';
let formDraftSaveTimer = null;
let formHasUserInput = false;
let activeGenerationSource = null;
let pendingRegenerationReportId = null;
let reportGenerationBaseline = null;
let pendingReportSaveToken = null;
const FORM_DRAFT_STORAGE_KEY = 'lumist-report-form-draft-v1';
const GENERATION_CHECKPOINT_STORAGE_KEY = 'lumist-report-generation-checkpoint-v1';

function showWorkflowError(element, error, operation, progress = '') {
  error.requestId ||= globalThis.crypto?.randomUUID?.() || `support-${Date.now().toString(36)}`;
  const message = getWorkflowError(error, { operation });
  if (element.id === 'history-open-error' && message.actionId === 'history' && error.message !== 'REPORT_NOT_FOUND') {
    message.actionId = '';
    message.action = '请稍后点击该报告旁的“重试打开”，无需重新生成。';
  }
  if (operation === 'export' && error.imageLabel) {
    message.reason = `${error.imageLabel}未能加载。导出已自动重试一次。`;
  }
  if (element.id === 'account-notice' && message.actionId === 'login') {
    message.reason = '请保留当前页面。登录后切回本页，即可继续填写。';
    message.action = '';
  }
  const labels = { generate: '继续生成', save: '重新保存', upload: '重新解析', history: '重试读取', export: '重试导出', input: '检查填写内容', profile: '重新读取资料', 'edit-plan': '检查课程规划', 'edit-summary': '检查试听总结', 'quick-preview': '重试样式预览' };
  const action = message.actionId === 'login'
    ? '<a href="/" target="_blank" rel="noopener">在新窗口重新登录</a>'
    : message.actionId && labels[message.actionId]
      ? `<button type="button" class="secondary-btn" data-workflow-action="${message.actionId}" data-workflow-focus="${escapeHtml(message.focus || '')}" data-workflow-operation="${operation}">${labels[message.actionId]}</button>` : '';
  element.classList.remove('hidden');
  element.setAttribute('role', 'alert');
  element.classList.add('error', 'workflow-error');
  element.dataset.workflowFocus = message.focus || '';
  const reloadAction = message.category === 'render' ? '<button type="button" class="secondary-btn" data-workflow-action="render">重新加载报告</button>' : '';
  const close = element.id === 'generation-notice' ? '<button type="button" class="notice-close" data-workflow-action="dismiss" aria-label="关闭提示">×</button>' : '';
  element.innerHTML = `${close}<strong>${escapeHtml(message.title)}</strong><p>${escapeHtml(message.reason)}</p>${message.action ? `<p>下一步：${escapeHtml(message.action)}</p>` : ''}${progress ? `<p>${escapeHtml(progress)}</p>` : ''}<div class="workflow-actions">${action}${reloadAction}</div>${error.requestId ? `<details><summary>多次尝试仍失败？查看问题编号</summary>参考编号：${escapeHtml(error.requestId)}</details>` : ''}`;
  console.warn('report-workflow-failure', requestFailureMetadata(error, operation));
  return message;
}

function renderSatMathHoursInputs(values = createEmptySatMathHours()) {
  $('#sat-math-hours-grid').innerHTML = SAT_MATH_AREA_CONFIG.map((item) => `<label><span><b>${escapeHtml(item.label)}</b><small>${escapeHtml(item.description)}</small></span><span class="sat-math-hour-input"><input type="text" inputmode="decimal" data-sat-math-hours="${escapeHtml(item.code)}" value="${escapeHtml(values[item.code] ?? '')}" aria-label="${escapeHtml(item.label)}课时"><i>h</i></span></label>`).join('');
  updateSatMathHoursSummary();
}

function collectSatMathHours() {
  return Object.fromEntries([...document.querySelectorAll('[data-sat-math-hours]')].map((input) => [input.dataset.satMathHours, input.value.trim()]));
}

function collectSatEnglishAssessment() {
  const testType = $('#language-test-type').value;
  if (!testType) return null;
  return {
    testType,
    scoreScale: testType === 'ielts_academic' ? 'ielts_0_9' : $('#language-score-scale').value,
    overallScore: $('#language-overall-score').value.trim(),
    readingScore: $('#language-reading-score').value.trim(),
    testDate: $('#language-test-date').value,
  };
}

function updateLanguageAssessmentFields() {
  const testType = $('#language-test-type').value;
  const enabled = Boolean(testType);
  $('#language-score-scale-field').classList.toggle('hidden', testType !== 'toefl_ibt');
  $('#language-overall-field').classList.toggle('hidden', !enabled);
  $('#language-reading-field').classList.toggle('hidden', !enabled);
  $('#language-test-date-field').classList.toggle('hidden', !enabled);
  $('#language-score-scale').disabled = testType !== 'toefl_ibt';
  $('#language-overall-score').disabled = !enabled;
  $('#language-reading-score').disabled = !enabled;
  $('#language-test-date').disabled = !enabled;
  $('#language-overall-score').required = enabled;
  const isIelts = testType === 'ielts_academic';
  $('#language-overall-label').textContent = isIelts ? 'IELTS 总分' : 'TOEFL 总分';
  $('#language-reading-label').textContent = isIelts ? 'IELTS 阅读（选填）' : 'TOEFL 阅读（选填）';
  $('#language-overall-score').placeholder = isIelts ? '例如：7.0' : ($('#language-score-scale').value === 'new_1_6' ? '例如：5.0' : '例如：100');
  $('#language-reading-score').placeholder = isIelts ? '例如：7.5' : ($('#language-score-scale').value === 'new_1_6' ? '例如：5.0' : '例如：26');
  $('#language-overall-score').setCustomValidity('');
  $('#language-reading-score').setCustomValidity('');
}

function updateSatMathHoursSummary() {
  if (currentSubjectCode !== 'sat_math' || planningSource !== 'ai') return;
  document.querySelectorAll('[data-sat-math-hours]').forEach((input) => input.setCustomValidity(''));
  const hours = collectSatMathHours();
  const assigned = sumSatMathHours(hours);
  const hasInput = Object.values(hours).some((value) => value !== '');
  const totalInput = $('#total-hours');
  totalInput.value = hasInput ? String(assigned) : '';
  totalInput.setCustomValidity('');
  const summary = $('#sat-math-hours-summary');
  summary.classList.remove('complete', 'error');
  if (!hasInput) {
    summary.textContent = '填写各领域课时后，系统自动汇总总课时；不安排的项目请填写 0。';
    return;
  }
  const validation = validateSatMathHours(hours, assigned);
  if (!validation.valid) {
    summary.classList.add('error');
    summary.textContent = `当前合计 ${assigned}h；${validation.message}。`;
    return;
  }
  if (assigned < 2 || assigned > 60) {
    summary.classList.add('error');
    summary.textContent = `当前合计 ${assigned}h；总课时须为 2–60 小时，请调整各领域课时。`;
    return;
  }
  summary.classList.add('complete');
  summary.textContent = `总课时已自动汇总：${assigned}h。`;
}

function configureSatSubjectContext() {
  const isAi = planningSource === 'ai';
  const isSatEnglish = currentSubjectCode === 'sat_english' && isAi;
  const isSatMath = currentSubjectCode === 'sat_math' && isAi;
  $('#total-hours-label').textContent = isSatMath ? '总课时（自动汇总）' : '总课时（必填）';
  $('#total-hours').readOnly = isSatMath || (planningSource === 'upload' && uploadedCoursePlanConfirmed);
  $('#total-hours').required = isAi && !isSatMath;
  $('#total-hours').placeholder = isSatMath ? '填写下方各领域课时后自动计算' : '例如：50';
  $('#sat-english-context').classList.toggle('hidden', !isSatEnglish);
  $('#sat-math-context').classList.toggle('hidden', !isSatMath);
  $('#sat-english-context').querySelectorAll('input, select').forEach((control) => { control.disabled = !isSatEnglish; });
  $('#sat-math-context').querySelectorAll('input, button').forEach((control) => { control.disabled = !isSatMath; });
  $('.planning-exam-training-toggle').classList.toggle('hidden', !isAi || isSatMath);
  $('#include-exam-training').disabled = !isAi || isSatMath;
  if (isSatEnglish) updateLanguageAssessmentFields();
  if (isSatMath) updateSatMathHoursSummary();
}

function populateSubjectSelect() {
  const select = $('#subject-select');
  if (!select) return;
  select.innerHTML = '';
  SUBJECT_CODES.forEach((code) => {
    const option = document.createElement('option');
    option.value = code;
    option.textContent = SUBJECT_CATALOG[code].displayName;
    select.appendChild(option);
  });
  select.value = currentSubjectCode;
  $('#subject-search').value = getSubjectShortName(currentSubjectCode);
  renderSubjectOptions('');
  configureExamDateField(currentSubjectCode);
  applyReportBrandAssets(currentSubjectCode);
  renderPlanningFocusOptions([]);
  configureSatSubjectContext();
}

function normalizeSubjectSearch(value) {
  return String(value || '').toLocaleLowerCase().replace(/[\s:：·\-—_&]+/g, '');
}

function getSubjectShortName(code) {
  const shortName = (SUBJECT_SEARCH_ALIASES[code] || SUBJECT_CATALOG[code].displayName).split(' ')[0];
  return shortName.replace(/^SAT(?=数学|英语)/, 'SAT ');
}

function getFilteredSubjectGroups(query) {
  const normalizedQuery = normalizeSubjectSearch(query);
  return SUBJECT_GROUPS.map((group) => ({
    ...group,
    codes: group.codes.filter((code) => {
      const haystack = normalizeSubjectSearch(`${SUBJECT_CATALOG[code].displayName} ${SUBJECT_SEARCH_ALIASES[code] || ''}`);
      return !normalizedQuery || haystack.includes(normalizedQuery);
    })
  })).filter((group) => group.codes.length > 0);
}

function renderSubjectOptions(query) {
  const container = $('#subject-options');
  const groups = getFilteredSubjectGroups(query);
  visibleSubjectCodes = groups.flatMap((group) => group.codes);
  activeSubjectOptionIndex = visibleSubjectCodes.indexOf(currentSubjectCode);
  if (activeSubjectOptionIndex < 0 && visibleSubjectCodes.length > 0) activeSubjectOptionIndex = 0;
  container.innerHTML = groups.length > 0
    ? groups.map((group) => `<section class="subject-option-group"><div>${escapeHtml(group.label)}</div>${group.codes.map((code) => `<button id="subject-option-${escapeHtml(code)}" type="button" role="option" data-subject-code="${escapeHtml(code)}" aria-selected="${code === currentSubjectCode}"><span>${escapeHtml(SUBJECT_CATALOG[code].displayName)}</span><small>${escapeHtml((SUBJECT_SEARCH_ALIASES[code] || '').split(' ')[0])}</small></button>`).join('')}</section>`).join('')
    : '<p class="subject-empty">没有匹配的科目</p>';
  updateActiveSubjectOption();
}

function updateActiveSubjectOption() {
  document.querySelectorAll('[data-subject-code]').forEach((option) => option.classList.toggle('active', option.dataset.subjectCode === visibleSubjectCodes[activeSubjectOptionIndex]));
  const activeCode = visibleSubjectCodes[activeSubjectOptionIndex];
  if (activeCode) $('#subject-search').setAttribute('aria-activedescendant', `subject-option-${activeCode}`);
  else $('#subject-search').removeAttribute('aria-activedescendant');
}

function openSubjectOptions() {
  $('#subject-options').classList.remove('hidden');
  $('#subject-search').setAttribute('aria-expanded', 'true');
}

function closeSubjectOptions() {
  $('#subject-options').classList.add('hidden');
  $('#subject-search').setAttribute('aria-expanded', 'false');
  $('#subject-search').removeAttribute('aria-activedescendant');
}

$('#subject-combobox').addEventListener('report-subject-search', (event) => renderSubjectOptions(event.detail));
$('#subject-combobox').addEventListener('report-subject-choice', (event) => chooseSubject(event.detail));
$('#course-plan-dropzone').addEventListener('report-upload', (event) => selectCoursePlanFile(event.detail));

function chooseSubject(code) {
  if ($('#subject-select').disabled || !SUBJECT_CODES.includes(code)) return;
  subjectSelectionConfirmed = true;
  $('#subject-search').setCustomValidity('');
  $('#subject-select').value = code;
  $('#subject-search').value = getSubjectShortName(code);
  closeSubjectOptions();
  $('#subject-select').dispatchEvent(new Event('change'));
}

function applyReportBrandAssets(subjectCode) {
  const isAp = subjectCode.startsWith('ap_');
  const track = isAp ? 'ap' : 'sat';
  const trackLabel = isAp ? 'AP' : 'SAT';
  $('#parent-report').classList.toggle('ap-report', isAp);
  const report = $('#parent-report');
  report.querySelector('#report-services')?.removeAttribute('id');
  report.querySelector(isAp ? '.service-page.ap-only' : '.service-page:not(.ap-only)').id = 'report-services';
  report.querySelector('a[href="#report-services"] small').textContent = isAp ? 'AP 模考系统与班主任五维督学' : '班主任五维督学';
  const cover = $('#report-cover-image');
  cover.dataset.screenSrc = `assets/lumist-${track}-cover.png`;
  cover.dataset.printSrc = `assets/lumist-${track}-cover-print.jpg`;
  cover.src = cover.dataset.screenSrc;
  cover.alt = `路觅 ${trackLabel} 学员学情报告封面`;
  const highScore = $('#report-high-score-image');
  highScore.dataset.screenSrc = `assets/lumist-${track}-high-score-cases.jpg`;
  highScore.dataset.printSrc = `assets/lumist-${track}-high-score-cases-print.jpg`;
  highScore.src = highScore.dataset.screenSrc;
  highScore.alt = `路觅 2026 ${trackLabel} 学员高分案例`;
  const closing = $('#report-closing-image');
  closing.src = `assets/lumist-${track}-back.png`;
  closing.alt = `路觅 ${trackLabel} 学员学情报告封底`;
}

function configureExamDateField(subjectCode) {
  const isApSubject = subjectCode.startsWith('ap_');
  const input = $('#exam-date');
  const select = $('#ap-exam-date');
  $('#exam-date-label').textContent = isApSubject ? 'AP 考试时间（可选）' : '目标考试日期（可选）';
  input.classList.toggle('hidden', isApSubject);
  input.disabled = isApSubject;
  select.classList.toggle('hidden', !isApSubject);
  select.disabled = !isApSubject;
  if (!isApSubject) return;
  const firstExamYear = firstApYear();
  select.replaceChildren(new Option('待定或仅校内辅导', ''));
  Array.from({ length: 5 }, (_, index) => firstExamYear + index).forEach((year) => {
    select.add(new Option(`${year} 年 5 月 AP 考试`, `${year}年5月`));
  });
}

function onSubjectChange() {
  applySubjectSelection($('#subject-select').value);
  updateNotesCount();
  refreshPreview();
}

function getSubjectTrack(code) {
  return code.startsWith('ap_') ? 'ap' : 'sat';
}

function resetFormForTrackChange({ clearRecovery = true } = {}) {
  $('#school-exams').replaceChildren();
  if ($('#parent-conclusion')) $('#parent-conclusion').value = '';
  if (!editingReportSource) {
    pendingRegenerationReportId = null;
    reportGenerationBaseline = null;
    $('#regeneration-options').classList.add('hidden');
    currentReportId = null;
    currentReportData = null;
    historicalTeacherProfile = null;
  }
  $('#current-score').value = '';
  $('#target-score').value = '';
  $('#learning-goal').value = '';
  $('#exam-date').value = '';
  $('#total-hours').value = '';
  manualPlanningFields.clear();
  feedbackRevision++;
  $('#planning-review-hint').textContent = '';
  $('#planning-scenario').value = '';
  $('#include-exam-training').checked = false;
  $('#teacher-notes').value = '';
  $('#feedback-internal').value = '';
  $('#feedback-family').value = '';
  $('#feedback-review-status').textContent = '';
  if ($('#group-feedback')) $('#group-feedback').open = true;
  $('#language-test-type').value = '';
  $('#language-score-scale').value = 'new_1_6';
  $('#language-overall-score').value = '';
  $('#language-reading-score').value = '';
  $('#language-test-date').value = '';
  $('#current-score').setCustomValidity('');
  $('#target-score').setCustomValidity('');
  $('#total-hours').setCustomValidity('');
  $('#language-overall-score').setCustomValidity('');
  $('#language-reading-score').setCustomValidity('');
  renderPlanningFocusOptions([]);
  renderSatMathHoursInputs();
  uploadedCoursePlan = null;
  uploadedCoursePlanConfirmed = false;
  selectedCoursePlanFile = null;
  aiModeDraft = null;
  coursePlanParseVersion += 1;
  $('#course-plan-file').value = '';
  $('#course-plan-dropzone').classList.remove('has-file');
  $('#course-plan-file-name').textContent = '尚未选择文件';
  $('#course-plan-upload-review').classList.add('hidden');
  $('#course-plan-upload-review').innerHTML = '';
  $('#course-plan-upload-status').className = 'course-plan-upload-status';
  $('#course-plan-upload-status').textContent = '';
  setPlanningSource('ai');
  if (clearRecovery) clearGenerationRecovery();
}

function applySubjectSelection(code, options = {}) {
  if (code !== currentSubjectCode) {
    feedbackRevision++;
    $('#learning-goal').value = '';
    $('#target-score').value = '';
    $('#school-exams').replaceChildren();
    $('#planning-review-hint').textContent = '';
  }
  const selectedFocusAreas = getSelectedPlanningFocusAreas();
  const previousDate = code === currentSubjectCode ? getSelectedExamDate() : '';
  const trackChanged = getSubjectTrack(currentSubjectCode) !== getSubjectTrack(code);
  if (trackChanged) resetFormForTrackChange(options);
  currentSubjectCode = code;
  const vm = createSubjectViewModel(code);
  subjectSelectionConfirmed = true;
  $('#subject-select').value = code;
  $('#subject-search').value = getSubjectShortName(code);
  $('#subject-search').setCustomValidity('');
  $('#current-score').setCustomValidity('');
  $('#target-score').setCustomValidity('');
  $('#form-eyebrow').textContent = `${getSubjectShortName(code)}试听`;
  const scoreLabel = code.startsWith('ap_') ? 'AP 成绩' : vm.scoreLabel;
  $('#score-label-current').textContent = `当前 ${scoreLabel}（可选）`;
  $('#score-label-target').textContent = code.startsWith('ap_') ? '目标 AP 成绩（可选）' : `目标 ${scoreLabel}（可选）`;
  $('#current-score').placeholder = vm.scoreMax > 100 ? `例如：${Math.round((vm.scoreMin + vm.scoreMax) / 2)}` : `例如：${Math.round((vm.scoreMin + vm.scoreMax) / 2)}`;
  $('#target-score').placeholder = code.startsWith('ap_') ? '例如：5' : `例如：${vm.scoreMax}`;
  configureExamDateField(code);
  restoreExamDate(previousDate);
  applyReportBrandAssets(code);
  renderPlanningFocusOptions(trackChanged ? [] : selectedFocusAreas);
  $('#scenario-sample-hint').textContent = `当前提供 ${getSubjectShortName(code)} 的预习、同步和冲刺样例`;
  configureSatSubjectContext();
}

function refreshPreview() {
  if ($('#report-view').classList.contains('active')) return; // 报告已生成，不覆盖
  currentReportData = buildFallbackReport(currentSubjectCode, collectFormData());
  originalAiCoursePlan = cloneCoursePlan(currentReportData.coursePlan);
  renderReport(currentReportData);
}

/* ── 教师资料 ── */

let teacherProfile = null;

async function loadTeacherProfile() {
  try {
    const data = await requestReportJson('/api/me', undefined, { method: 'GET', timeoutMs: 15000 });
    recoveryStorageScope = typeof data.accountId === 'string' ? data.accountId : '';
    teacherProfile = normalizeTeacherProfile(data);
    $('#account-notice').classList.add('hidden');
    if (recoveryStorageScope && $('#draft-status').textContent === '草稿暂未保存') {
      setDraftStatus('草稿自动保存');
    }
    $('#sidebar-teacher').hidden = !teacherProfile;
    if (teacherProfile) {
      renderSidebarTeacher();
      setText('#info-teacher', getActiveTeacherProfile().displayName);
    }
    return Boolean(recoveryStorageScope);
  } catch (error) {
    $('#sidebar-teacher').hidden = true;
    setDraftStatus('草稿暂未保存', 'warning');
    showWorkflowError($('#account-notice'), error, 'profile');
    return false;
  }
}

let recheckProfileOnReturn = false;
$('#account-notice').addEventListener('click', (event) => {
  if (event.target.closest('a[target="_blank"]')) recheckProfileOnReturn = true;
});
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !recheckProfileOnReturn) return;
  recheckProfileOnReturn = false;
  if (await loadTeacherProfile() && formHasUserInput) saveFormDraft();
});

function renderSidebarTeacher() {
  if (!teacherProfile) return;
  const footer = $('#sidebar-teacher');
  footer.classList.remove('error', 'workflow-error');
  footer.removeAttribute('role');
  footer.innerHTML = `<div class="avatar">${escapeHtml(teacherProfile.displayPlaceholder)}</div><div><strong>${escapeHtml(teacherProfile.displayName)}</strong><small>${escapeHtml(teacherProfile.title)}</small></div>`;
}

function getActiveTeacherProfile() {
  return historicalTeacherProfile || teacherProfile;
}

/* ── 兜底默认规划（从 HTML 初始静态课时页提取） ── */

function layoutSummaryPages() {
  const page = $('#report-trial-summary');
  const host = document.createElement('div');
  host.className = 'summary-measurement-host report-document';
  const clone = page.cloneNode(true);
  clone.removeAttribute('id');
  const content = clone.querySelector('.summary-page-content');
  host.append(clone);
  document.body.append(host);
  try {
    const modes = ['summary-page-compact', 'summary-page-condensed', 'summary-page-dense'];
    page.classList.remove(...modes);
    clone.classList.remove(...modes);
    for (const mode of modes) {
      if (content.scrollHeight <= PLAN_PAGE_AVAILABLE_HEIGHT) break;
      clone.classList.add(mode);
      page.classList.add(mode);
    }
    const scale = Math.min(1, PLAN_PAGE_AVAILABLE_HEIGHT / content.scrollHeight);
    page.style.setProperty('--trial-scale', String(scale));
  } finally {
    host.remove();
  }
}

function renderTrialTimeline(coursePlan) {
  const notes = currentReportData?.generationInput?.teacherNotes || $('#teacher-notes').value;
  const summary = trialSummary(coursePlan, notes, $('#overview-text').textContent, $('#classroom-text').textContent);
  $('#classroom-text').hidden = !summary.showClassroom;
  $('#report-trial-summary .trial-stats').innerHTML = summary.stats.map(([label, value]) =>
    `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('');
  $('#report-trial-summary .trial-timeline').innerHTML = summary.steps.map(([label, value]) =>
    `<li><b>${escapeHtml(label)}</b><p>${escapeHtml(value)}</p></li>`).join('');
}

function isMockTraining(title) {
  return /模考|全真套卷|mock\s+(?:exam|test)|full[- ]length\s+(?:practice|test)/i.test(title);
}

function describeStage(stage) {
  const mock = stage.lessons.length > 0 && stage.lessons.every(lesson => isMockTraining(lesson.theme));
  const focus = stage.assessment?.task?.trim();
  const objective = stage.assessment?.objective?.trim() || stage.description?.trim();
  const logistics = /(?:\d+|[一二三四五六七八九十]+)\s*(?:分钟|小时|道|小题|%|％)|逐题/;
  const task = focus && !logistics.test(focus) ? focus : stage.assessment && objective ? objective : '';
  const topics = stage.parentDescription?.trim() || stage.description?.trim() || '';
  const includesMock = mock || isMockTraining(stage.title) || stage.lessons.some(lesson => isMockTraining(lesson.theme));
  return typeof stage.trainingKind === 'string'
    ? { mock: stage.trainingKind === 'mock', task, topics, includesMock: stage.trainingKind === 'mock' }
    : { mock, task, topics, includesMock };
}

function getVisibleReportPages(report) {
  const isAp = report.classList.contains('ap-report');
  return [...report.querySelectorAll(':scope > .report-page')].filter(sheet => isAp || !sheet.classList.contains('ap-only'));
}

function renderCoursePlan(coursePlan) {
  const report = $('#parent-report');
  const firstService = report.querySelector('.service-page');
  const measurement = document.createElement('div');
  measurement.className = 'plan-measurement-host';
  document.body.append(measurement);

  const totalHours = calculateTotalHours(coursePlan);
  const stages = coursePlan.stages;
  const modules = createSubjectViewModel(currentSubjectCode).modules.length;
  const pages = [];
  const exams = schoolExamsFromNotes(currentReportData?.generationInput?.teacherNotes)
    .filter(exam => !exam.date || exam.date >= new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }))
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
  const finals = currentSubjectCode.startsWith('ap_') ? exams.filter(isSchoolFinal) : [];
  const placed = new Set();
  const hasMock = stages.some(stage => describeStage(stage).includesMock);

  function makePage() {
    const page = document.createElement('article');
    const continuation = pages.length > 0;
    page.className = 'report-page reference-plan-page report-overview-page compact-plan-page';
    if (!continuation) page.id = 'report-plan-overview';
    page.innerHTML = `<div class="plan-page-body">
      <img class="report-brand-header" src="assets/lumist-report-header-black.png" alt="路觅教育">
      <p class="page-kicker">阶段安排与课时分配</p>
      <div class="plan-page-heading"><h2>整体课程规划${continuation ? '（续）' : ''}</h2>
      <div class="plan-total-hours"><b>${totalHours} 小时</b><span>${stages.length} 个阶段</span></div></div>
      <div class="compact-plan-legend"><span class="plan-tag plan-tag-knowledge">知识点</span><span class="plan-tag plan-tag-assessment">阶段测</span>${hasMock ? '<span class="plan-tag plan-tag-mock">模考</span>' : ''}</div>
      <div class="compact-plan-items"></div>
    </div>`;
    measurement.append(page);
    pages.push(page);
    return page;
  }

  let page = makePage();
  function appendItem(item) {
    const items = page.querySelector('.compact-plan-items');
    items.append(item);
    if (items.children.length > 1 && page.querySelector('.plan-page-body').scrollHeight > PLAN_PAGE_AVAILABLE_HEIGHT) {
      page = makePage();
      page.querySelector('.compact-plan-items').append(item);
    }
  }

  function appendExam(exam) {
    const item = document.createElement('section');
    item.className = 'compact-plan-exam';
    item.innerHTML = `<b>${escapeHtml(exam.name || '校内考试')} · ${escapeHtml(exam.date || '日期待确认')}</b>${exam.scope ? `<span>${escapeHtml(exam.scope)}</span>` : ''}`;
    appendItem(item);
  }

  try {
    for (const [index, stage] of stages.entries()) {
      for (const exam of finals) {
        if (schoolFinalPlacement(exam, finals, stages, currentReportData?.generationInput?.examDate) === index) {
          appendExam(exam);
          placed.add(exam);
        }
      }
      const { mock, task, topics, includesMock } = describeStage(stage);
      const objective = stage.assessment?.objective?.trim();
      const hours = calculateTotalHours({ stages: [stage] });
      const unitLabel = stageUnitLabel(currentSubjectCode, stage, modules);
      const item = document.createElement('section');
      item.className = 'compact-plan-stage';
      item.dataset.stageIndex = index;
      item.dataset.stageName = stage.title;
      item.innerHTML = `<div class="compact-stage-hours"><small>阶段 ${String(index + 1).padStart(2, '0')}</small><strong>${hours}</strong> 小时</div>
        <div class="compact-stage-copy">
          <h3><span class="plan-tag ${mock ? 'plan-tag-mock' : 'plan-tag-knowledge'}">${mock ? '模考' : '知识点'}</span>
          <span data-layout-path="plan.${index}.title">${escapeHtml(stage.title)}</span></h3>
          ${unitLabel ? `<p class="compact-stage-units">${escapeHtml(unitLabel)}</p>` : ''}
          ${topics && topics !== task ? `<p class="compact-stage-topics">${escapeHtml(topics)}</p>` : ''}
          ${objective && objective !== topics && objective !== task ? `<p><b>阶段目标：</b>${escapeHtml(objective)}</p>` : ''}
          ${stage.assessment?.examWeight ? `<p class="compact-stage-units">考试内容占比：${escapeHtml(stage.assessment.examWeight)}</p>` : ''}
          ${task ? `<p class="compact-stage-assessment"><span class="plan-tag plan-tag-assessment">阶段测</span><span${task === stage.assessment?.task ? ` data-layout-path="plan.${index}.assessment.task"` : ''}>${escapeHtml(task)}</span></p>` : ''}
          ${includesMock && !mock ? '<p class="compact-stage-assessment"><span class="plan-tag plan-tag-mock">模考</span><span>本阶段含模考或模考复盘</span></p>' : ''}
        </div>`;
      appendItem(item);
    }
    for (const exam of exams.filter(exam => !placed.has(exam))) appendExam(exam);
    report.querySelectorAll('.reference-plan-page').forEach(oldPage => oldPage.remove());
    firstService.before(...pages);
  } finally {
    measurement.remove();
  }

  renderTrialTimeline(coursePlan);
  layoutSummaryPages();
  const visiblePages = getVisibleReportPages(report);
  const pageNumber = id => visiblePages.findIndex(item => item.id === id) + 1;
  report.querySelectorAll('[data-contents-page]').forEach(item => {
    item.textContent = String(pageNumber(item.dataset.contentsPage)).padStart(2, '0');
  });
  for (const [index, sheet] of visiblePages.entries()) {
    if (sheet.matches('.cover-page, .report-promotion-page')) continue;
    let footer = sheet.querySelector('.report-page-number');
    if (!footer) {
      footer = document.createElement('footer');
      footer.className = 'report-page-number';
      sheet.append(footer);
    }
    footer.textContent = `P${index + 1} / ${visiblePages.length}`;
  }
}

function renderReport(data) {
  try {
    renderReportContent(data);
  } catch (error) {
    error.generationStage = 'render';
    throw error;
  }
}

function renderReportContent(data) {
  const name = $('#student-name').value.trim() || '学生';
  const target = resolveTargetScore(currentSubjectCode, $('#target-score').value);
  const subjectName = createSubjectViewModel(currentSubjectCode).displayName;
  const activeTeacher = getActiveTeacherProfile();
  const teacherName = activeTeacher ? activeTeacher.displayName : '老师';

  setText('#report-title', `${name}个性化学习报告`);
  setText('#contents-report-title', `${name}个性化学习报告`);
  setText('#contents-report-subject', subjectName);
  setText('#info-name', name);
  setText('#info-subject', subjectName);
  setText('#info-teacher', teacherName);
  const snapshot = data.generationInput || {};
  const goal = $('#learning-goal').value.trim();
  const profile = profileGoal({ score: target, goal, date: getSelectedExamDate(), exams: schoolExams() });
  const card = $('#info-target-cell');
  card.hidden = !(target || goal || profile.name || profile.examDate);
  card.classList.toggle('wide', profile.wide);
  setText('#info-goal-label', profile.label);
  for (const [selector, value] of [
    ['#info-target', target],
    ['#info-goal', goal],
    ['#info-school-exam', profile.name],
    ['#info-exam-date', profile.examDate],
    ['#info-progress', snapshot.schoolProgress || snapshot.teacherNotes?.match(/(?:^|\n)(?:校内进度|学校进度)[：:]\s*([^\n]+)/)?.[1]],
    ['#info-task', profile.task],
  ]) {
    const element = $(selector);
    element.textContent = value || '';
    const wrapper = element.closest('.profile-context > div') || element;
    wrapper.hidden = !value;
  }
  setText('#overview-text', data.overview);
  setText('#classroom-text', data.classroomStatus);
  const diagnoses = data.currentFocus.trim().split(/\n+/).map(line => {
    const item = document.createElement('span');
    const parts = line.trim().match(/^([^。！？：]{2,24}[。：])(.+)$/);
    if (parts) {
      const lead = document.createElement('strong');
      lead.textContent = parts[1];
      item.append(lead, parts[2]);
    } else {
      item.textContent = line;
    }
    return item;
  });
  $('#priority-text').replaceChildren(...diagnoses);
  setText('#sales-positive', data.salesFollowUp.positive);
  setText('#sales-urgent', data.salesFollowUp.urgent);
  setText('#sales-angle', data.salesFollowUp.angle);
  setText('#sales-script', data.salesFollowUp.script);
  renderCoursePlan(data.coursePlan);
  renderReportCriticalWarning(data);
  renderReportQualityNotice(data);
}

function renderReportCriticalWarning(data) {
  const warning = $('#report-critical-warning');
  const issues = Array.isArray(data.qualityReview?.criticalWarnings)
    ? data.qualityReview.criticalWarnings
      .filter((issue) => typeof issue === 'string' && issue.trim())
      .map(humanizeReportWarning)
    : [];
  warning.classList.toggle('hidden', issues.length === 0);
  warning.innerHTML = issues.length
    ? `<strong>报告存在需要老师重点核对的内容</strong><p>系统已保留并生成报告，请在交付家长前检查以下问题：</p><ul>${issues.map((issue) => `<li>${escapeHtml(issue)}</li>`).join('')}</ul><p class="report-critical-warning-footer">可使用上方“编辑试听总结”或“编辑课程规划”完成修正。</p>`
    : '';
}

function renderReportQualityNotice(data) {
  const qualityNotice = $('#report-quality-notice');
  const layoutWarnings = validateCoursePlan(data.coursePlan).warnings.filter(item => !item.path.includes('.lessons.'));
  const checks = buildReportQualityChecks({
    subjectCode: currentSubjectCode,
    report: data,
    targetScore: resolveTargetScore(currentSubjectCode, $('#target-score').value),
    learningGoal: $('#learning-goal').value.trim(),
    requestedTotalHours: $('#total-hours').value,
    layoutWarnings,
    qualityReview: data.qualityReview,
  });
  const warnings = checks.filter((check) => check.status === 'warning');
  qualityNotice.classList.remove('hidden');
  qualityNotice.classList.toggle('has-warnings', warnings.length > 0);
  qualityNotice.innerHTML = `<details ${warnings.length ? 'open' : ''}><summary class="quality-notice-header"><strong>报告质量检查</strong><span class="quality-notice-summary">${checks.length - warnings.length} 项通过${warnings.length ? ` · ${warnings.length} 项建议检查` : ''}</span></summary><ul class="quality-check-list">${checks.map((check) => `<li class="${check.status}"><span class="quality-check-icon">${check.status === 'passed' ? '✓' : '!'}</span><span class="quality-check-label">${escapeHtml(check.label)}</span><span class="quality-check-message">${escapeHtml(check.message)}</span></li>`).join('')}</ul></details>`;
}

function setQuickPreviewActions(enabled) {
  ['#save-report', '#edit-summary', '#edit-course-plan', '#regenerate-report', '#print-report'].forEach((selector) => $(selector).classList.toggle('hidden', enabled));
  $('#back-edit').textContent = enabled ? '返回继续填写' : '返回老师工作台';
}

function openQuickPreview() {
  const formData = collectFormData();
  currentReportData = buildFallbackReport(currentSubjectCode, formData);
  const parentConclusion = $('#parent-conclusion').value.trim();
  if (parentConclusion) currentReportData.overview = parentConclusion;
  currentReportData.generationInput = normalizeGenerationInput({...formData,subjectCode:currentSubjectCode,source:planningSource});
  currentReportId = null;
  historicalTeacherProfile = null;
  originalAiCoursePlan = cloneCoursePlan(currentReportData.coursePlan);
  isQuickPreview = true;
  renderReport(currentReportData);
  setQuickPreviewActions(true);
  setReportDisplayMode('reading');
  changeView('report');
  document.querySelector('#report-view .eyebrow').textContent = '快速预览 · 未生成、未保存';
  $('#report-mode-banner').innerHTML = '<div><strong>报告样式预览</strong><span>当前内容为即时示例，不会发送给 AI、不会保存，也不能导出。正式生成后可逐段编辑并导出 PDF。</span></div><button type="button" class="secondary-btn" data-preview-mode="preview">查看完整排版</button>';
}

function changeView(id) {
  if (id === 'new') updateNotesCount();
  document.querySelectorAll('.view').forEach((view) => view.classList.toggle('active', view.id === `${id}-view`));
  if (id !== 'report') {
    document.querySelectorAll('.nav-item').forEach((item) => {
      const current = item.dataset.view === id;
      item.classList.toggle('active', current);
      if (current) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

let draftSummary = null;
let summaryEditorBaseline = '';

function isSummaryEditorDirty() {
  return draftSummary !== null && JSON.stringify(draftSummary) !== summaryEditorBaseline;
}

function setSummaryEditorMessage(message, type = '') {
  const element = $('#summary-editor-message');
  element.textContent = message;
  element.className = `plan-editor-message ${type}`.trim();
}

function createSummaryEditorField(field, rule) {
  const label = document.createElement('label');
  label.className = 'summary-editor-field';
  label.innerHTML = `<span>${escapeHtml(rule.label)}</span><small>${draftSummary[field].length} / ${rule.maximum}</small>`;
  const textarea = document.createElement('textarea');
  textarea.value = draftSummary[field];
  textarea.rows = field === 'lessonTitle' ? 1 : 4;
  if (field === 'lessonTitle') label.classList.add('summary-title-field');
  textarea.dataset.summaryPath = field;
  label.appendChild(textarea);
  return label;
}

function createSummaryListEditor(field, title, maximum) {
  const section = document.createElement('section');
  section.className = 'summary-list-editor';
  section.innerHTML = `<header><div><b>${escapeHtml(title)}</b><span>${draftSummary[field].length} / ${maximum} 项</span></div><button type="button" class="secondary-btn" data-summary-action="add" data-summary-field="${field}" ${draftSummary[field].length >= maximum ? 'disabled' : ''}>新增一项</button></header>`;
  const list = document.createElement('div');
  draftSummary[field].forEach((item, index) => {
    const row = document.createElement('div');
    row.className = 'summary-list-row';
    row.innerHTML = `<span>${String(index + 1).padStart(2, '0')}</span><textarea rows="2" data-summary-path="${field}.${index}">${escapeHtml(item)}</textarea><button type="button" data-summary-action="delete" data-summary-field="${field}" data-summary-index="${index}" ${draftSummary[field].length === 1 ? 'disabled' : ''}>删除</button>`;
    list.appendChild(row);
  });
  section.appendChild(list);
  return section;
}

function renderSummaryEditor() {
  const content = $('#summary-editor-content');
  const previous = new Map([...content.querySelectorAll('details[data-summary-section]')].map((section) => [section.dataset.summarySection, section.open]));
  const sections = [
    ['conclusion', '家长版学情与诊断', ['overview', 'classroomStatus', 'currentFocus']],
    ['observation', '课堂记录（内部参考）', ['lessonTitle', 'lessonSummary', 'performance', 'strength']],
    ['outcomes', '学习收获与提升项（内部参考）', []],
  ];
  content.replaceChildren(...sections.map(([key, title, fields], index) => {
    const section = document.createElement('details');
    section.className = 'summary-editor-section';
    section.dataset.summarySection = key;
    section.open = previous.get(key) ?? index === 0;
    section.innerHTML = `<summary class="editor-disclosure">${title}</summary>`;
    if (fields.length) {
      const group = document.createElement('div');
      group.className = 'summary-editor-fields';
      group.append(...fields.map((field) => createSummaryEditorField(field, SUMMARY_FIELD_RULES[field])));
      section.append(group);
    } else {
      section.append(createSummaryListEditor('outcomes', '本节课收获', 5), createSummaryListEditor('priorityAreas', '后续需要优先提升的内容', 6));
    }
    return section;
  }));
  $('#summary-editor-student-name').textContent = $('#student-name').value.trim() || '学生';
}

function setSummaryDraftValue(path, value) {
  const [field, index] = path.split('.');
  if (index === undefined) draftSummary[field] = value;
  else draftSummary[field][Number(index)] = value;
  const input = $(`[data-summary-path="${path}"]`);
  const counter = input?.closest('.summary-editor-field')?.querySelector('small');
  if (counter) counter.textContent = `${value.length} / ${SUMMARY_FIELD_RULES[field].maximum}`;
  setSummaryEditorMessage('');
  syncWorkspaceSummary();
}

function syncWorkspaceSummary() {
  if (!$('#summary-editor-modal').classList.contains('workspace-inline-editor')) return;
  currentReportData = { ...currentReportData, ...cloneReportSummary(draftSummary) };
  document.querySelector('#report-view .eyebrow').textContent = '试听反馈已编辑 · 未云端保存';
  scheduleReportAutoSave();
}

function openSummaryEditor() {
  draftSummary = cloneReportSummary(currentReportData);
  summaryEditorBaseline = JSON.stringify(draftSummary);
  renderSummaryEditor();
  $('#summary-editor-modal').classList.remove('hidden');
  document.body.classList.add('modal-open');
}

function closeSummaryEditor() {
  draftSummary = null;
  $('#summary-editor-modal').classList.add('hidden');
  document.body.classList.remove('modal-open');
}

function cancelSummaryEditor() {
  if (isSummaryEditorDirty() && !window.confirm('当前修改尚未应用，确定取消吗？')) return;
  closeSummaryEditor();
}

function clearSummaryValidationErrors() {
  $('#summary-editor-content').querySelectorAll('.editor-field-error').forEach((element) => element.remove());
  $('#summary-editor-content').querySelectorAll('.is-invalid').forEach((element) => element.classList.remove('is-invalid'));
}

function showSummaryValidationErrors(errors) {
  clearSummaryValidationErrors();
  errors.forEach((error) => {
    const field = $(`[data-summary-path="${error.path}"]`);
    const target = field || $(`[data-summary-field="${error.path}"]`)?.closest('.summary-list-editor');
    const group = target?.closest('details');
    if (group) group.open = true;
    target?.classList.add('is-invalid');
    const reason = document.createElement('span');
    reason.className = 'editor-field-error';
    reason.textContent = error.message;
    target?.insertAdjacentElement('afterend', reason);
  });
}

function applySummaryEdits() {
  const validation = validateReportSummary(draftSummary);
  if (!validation.valid) {
    showSummaryValidationErrors(validation.errors);
    setSummaryEditorMessage(`共有 ${validation.errors.length} 项需要修改：${validation.errors[0].message}`, 'error');
    $(`[data-summary-path="${validation.errors[0].path}"]`)?.focus();
    return;
  }
  clearSummaryValidationErrors();
  Object.assign(currentReportData, cloneReportSummary(draftSummary));
  renderReport(currentReportData);
  document.querySelector('#report-view .eyebrow').textContent = '试听总结已编辑 · 未云端保存';
  closeSummaryEditor();
  document.querySelector('.summary-page')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function collectCoursePlan() {
  return currentReportData.coursePlan.stages;
}

let draftCoursePlan = null;
let originalAiCoursePlan = null;
let editorBaseline = '';
let collapsedStages = new WeakSet();

function isCoursePlanDirty() {
  return draftCoursePlan !== null && JSON.stringify(draftCoursePlan) !== editorBaseline;
}

function setPlanEditorMessage(message, type = '') {
  const element = $('#plan-editor-message');
  element.textContent = message;
  element.className = `plan-editor-message ${type}`.trim();
}

function updateEditorSummary() {
  draftCoursePlan.totalHours = calculateTotalHours(draftCoursePlan);
  $('#editor-student-name').textContent = $('#student-name').value.trim() || '学生';
  $('#editor-total-hours').textContent = `${draftCoursePlan.totalHours}h`;
  $('#editor-stage-count').textContent = String(draftCoursePlan.stages.length);
  $('#editor-lesson-count').textContent = String(draftCoursePlan.stages.reduce((total, stage) => total + stage.lessons.length, 0));
}

function markEditorDirty() {
  updateEditorSummary();
  setPlanEditorMessage('');
  if ($('#course-plan-modal').classList.contains('workspace-inline-editor')) syncWorkspaceCoursePlan();
}

function syncWorkspaceCoursePlan() {
  draftCoursePlan.totalHours = calculateTotalHours(draftCoursePlan);
  currentReportData.coursePlan = cloneCoursePlan(draftCoursePlan);
  $('#total-hours').value = String(draftCoursePlan.totalHours);
  const lessonCount = draftCoursePlan.stages.reduce((total, stage) => total + stage.lessons.length, 0);
  currentReportData.planningContext = buildCurrentPlanningContext(lessonCount);
  renderReportQualityNotice(currentReportData);
  document.querySelector('#report-view .eyebrow').textContent = '课程规划已编辑 · 未云端保存';
  scheduleReportAutoSave();
}

function clearValidationErrors() {
  document.querySelectorAll('.editor-field-error').forEach((element) => element.remove());
  document.querySelectorAll('.is-invalid').forEach((element) => element.classList.remove('is-invalid'));
}

function createEditorField(labelText, value, path, multiline = false) {
  const label = document.createElement('label');
  label.textContent = labelText;
  const input = multiline ? document.createElement('textarea') : document.createElement('input');
  input.value = value || '';
  input.dataset.path = path;
  if (multiline) input.rows = Math.min(8, Math.max(4, Math.ceil(input.value.length / 55)));
  label.appendChild(input);
  return label;
}

function renderPlanEditor() {
  const content = $('#plan-editor-content');
  const openSettings = new Set([...content.querySelectorAll('.stage-settings[open]')].map((element) => Number(element.closest('[data-stage-editor]').dataset.stageEditor)));
  content.innerHTML = '';
  draftCoursePlan.stages.forEach((stage, stageIndex) => {
    const section = document.createElement('section');
    section.className = collapsedStages.has(stage) ? 'plan-stage-editor is-collapsed' : 'plan-stage-editor';
    section.tabIndex = -1;
    section.dataset.stageEditor = String(stageIndex);
    const header = document.createElement('div');
    header.className = 'plan-stage-editor-header';
    header.innerHTML = `<div><span>阶段 ${String(stageIndex + 1).padStart(2, '0')}</span><b>${escapeHtml(stage.title || '未命名阶段')}</b><small>${calculateTotalHours({ stages: [stage] })} 小时</small></div><div class="editor-icon-actions"><button type="button" data-stage-action="up" data-stage-index="${stageIndex}" ${stageIndex === 0 ? 'disabled' : ''}>上移</button><button type="button" data-stage-action="down" data-stage-index="${stageIndex}" ${stageIndex === draftCoursePlan.stages.length - 1 ? 'disabled' : ''}>下移</button><button type="button" data-stage-action="collapse" data-stage-index="${stageIndex}" aria-expanded="${!collapsedStages.has(stage)}">${collapsedStages.has(stage) ? '展开' : '折叠'}</button></div>`;
    section.appendChild(header);
    if (!collapsedStages.has(stage)) {
      const fields = document.createElement('div');
      fields.className = 'plan-stage-fields';
      const description = createEditorField('知识点与阶段说明', stage.description, `stages.${stageIndex}.description`, true);
      description.querySelector('textarea').rows = 3;
      description.querySelector('textarea').maxLength = 300;
      fields.append(createEditorField('阶段名称', stage.title, `stages.${stageIndex}.title`), description);
      fields.querySelector('input').maxLength = 100;
      if (stage.assessment) {
        const assessment = document.createElement('div');
        assessment.className = 'stage-assessment-fields';
        for (const [field, label, limit] of [['objective', '阶段学习目标', 100], ['task', '阶段测重点', 120]]) {
          const path = `stages.${stageIndex}.assessment.${field}`;
          const control = createEditorField(label, stage.assessment[field] || '', path, true);
          const textarea = control.querySelector('textarea');
          textarea.maxLength = limit;
          textarea.rows = 3;
          assessment.append(control);
        }
        fields.append(assessment);
      }
      const settings = document.createElement('details');
      settings.className = 'stage-settings';
      settings.open = openSettings.has(stageIndex);
      settings.innerHTML = `<summary class="editor-disclosure">${stage.assessment ? '阶段名称、说明与测评' : '阶段名称与说明'}</summary>`;
      settings.append(fields);
      section.append(settings);
    }
    content.appendChild(section);
  });
  updateEditorSummary();
  renderWorkspaceStageShortcuts();
}

function renderWorkspaceStageShortcuts() {
  const shortcuts = $('#workspace-stage-shortcuts');
  if (!shortcuts || !draftCoursePlan?.stages?.length) return;
  shortcuts.innerHTML = `<span>课程阶段</span>${draftCoursePlan.stages.map((stage, index) => `<button type="button" data-workspace-stage="${index}" aria-pressed="${!collapsedStages.has(stage)}">阶段 ${index + 1} · ${escapeHtml(stage.title || '未命名阶段')}</button>`).join('')}`;
}

function setDraftValue(path, value) {
  const parts = path.split('.');
  let target = draftCoursePlan;
  parts.slice(0, -1).forEach((part) => { target = target[Number.isNaN(Number(part)) ? part : Number(part)]; });
  target[parts.at(-1)] = parts.at(-1) === 'duration' ? Number(value) : value;
  markEditorDirty();
  if (parts.at(-1) === 'title') {
    const stageIndex = Number(parts[1]);
    const title = value.trim() || '未命名阶段';
    const legacyShortcut = $(`[data-scroll-stage="${stageIndex}"]`);
    if (legacyShortcut) legacyShortcut.textContent = `${stageIndex + 1}. ${title}`;
    renderWorkspaceStageShortcuts();
    $(`[data-stage-editor="${stageIndex}"] .plan-stage-editor-header b`).textContent = title;
  }
}

function mountTeacherWorkspaceEditors() {
  const workspace = $('#teacher-workspace-editor');
  const summaryModal = $('#summary-editor-modal');
  const courseModal = $('#course-plan-modal');
  workspace.append(summaryModal, courseModal);
  summaryModal.classList.remove('plan-editor-modal', 'hidden');
  summaryModal.classList.add('workspace-inline-editor');
  courseModal.classList.remove('plan-editor-modal', 'hidden');
  courseModal.classList.add('workspace-inline-editor');
}

function initializeWorkspaceEditors() {
  draftSummary = cloneReportSummary(currentReportData);
  summaryEditorBaseline = JSON.stringify(draftSummary);
  draftCoursePlan = cloneCoursePlan(currentReportData.coursePlan);
  editorBaseline = JSON.stringify(draftCoursePlan);
  collapsedStages = new WeakSet(draftCoursePlan.stages.slice(1));
  renderSummaryEditor();
  renderPlanEditor();
}

function openPlanEditor() {
  draftCoursePlan = cloneCoursePlan(currentReportData.coursePlan);
  editorBaseline = JSON.stringify(draftCoursePlan);
  collapsedStages = new WeakSet(draftCoursePlan.stages.slice(1));
  $('[data-editor-action="restore"]').textContent = currentReportData?.planningContext?.source === 'upload' ? '恢复上传原始规划' : '恢复 AI 原始规划';
  renderPlanEditor();
  $('#course-plan-modal').classList.remove('hidden');
  document.body.classList.add('modal-open');
}

function closePlanEditor() {
  draftCoursePlan = null;
  $('#course-plan-modal').classList.add('hidden');
  document.body.classList.remove('modal-open');
}

function cancelPlanEditor() {
  if (isCoursePlanDirty() && !window.confirm('当前修改尚未应用，确定取消吗？')) return;
  closePlanEditor();
}

function showValidationErrors(errors) {
  clearValidationErrors();
  errors.forEach((error) => {
    const [, stageIndex] = error.path.split('.');
    const stage = draftCoursePlan.stages[Number(stageIndex)];
    if (collapsedStages.has(stage)) collapsedStages.delete(stage);
  });
  renderPlanEditor();
  errors.forEach((error) => {
    const stageIndex = Number(error.path.split('.')[1]);
    const field = $(`[data-path="${error.path}"]`);
    const target = field || $(`[data-stage-editor="${stageIndex}"]`);
    target?.classList.add('is-invalid');
    const reason = document.createElement('span');
    reason.className = 'editor-field-error';
    reason.textContent = error.message;
    if (field) {
      const group = field.closest('details');
      if (group) group.open = true;
      field.insertAdjacentElement('afterend', reason);
    }
    else target?.querySelector('.plan-stage-editor-header')?.insertAdjacentElement('afterend', reason);
  });
}

function focusValidationError(error) {
  const stageIndex = Number(error.path.split('.')[1]);
  const target = $(`[data-path="${error.path}"]`) || $(`[data-stage-editor="${stageIndex}"]`);
  target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target?.focus();
}

function applyCoursePlan() {
  draftCoursePlan.totalHours = calculateTotalHours(draftCoursePlan);
  const validation = validateCoursePlan(draftCoursePlan, { allowSparseLessons: currentReportData?.planningContext?.source === 'upload' });
  if (!validation.valid) {
    showValidationErrors(validation.errors);
    setPlanEditorMessage(`共有 ${validation.errors.length} 项需要修改：${validation.errors[0].message}`, 'error');
    focusValidationError(validation.errors[0]);
    return;
  }
  clearValidationErrors();
  if (validation.warnings.length && !window.confirm(`有 ${validation.warnings.length} 项内容较长，可能影响排版。仍要应用吗？`)) return;
  const previousTotalHours = Number(currentReportData.coursePlan.totalHours);
  if (Math.abs(previousTotalHours - draftCoursePlan.totalHours) > 0.001
    && !window.confirm(`总课时将从 ${previousTotalHours}h 调整为 ${draftCoursePlan.totalHours}h，是否确认？`)) return;
  renderCoursePlan(draftCoursePlan);
  currentReportData.coursePlan = cloneCoursePlan(draftCoursePlan);
  $('#total-hours').value = String(draftCoursePlan.totalHours);
  const lessonCount = draftCoursePlan.stages.reduce((total, stage) => total + stage.lessons.length, 0);
  currentReportData.planningContext = buildCurrentPlanningContext(lessonCount);
  renderReportQualityNotice(currentReportData);
  document.querySelector('#report-view .eyebrow').textContent = '课程规划已编辑 · 未云端保存';
  closePlanEditor();
  document.querySelector('.reference-plan-page')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function restoreOriginalCoursePlan() {
  if (!originalAiCoursePlan) return;
  const uploaded = currentReportData?.planningContext?.source === 'upload';
  if (!window.confirm(`确定恢复为本次${uploaded ? '上传并确认' : ' AI 生成'}的原始课程规划吗？当前课程规划修改将被覆盖。`)) return;
  currentReportData.coursePlan = cloneCoursePlan(originalAiCoursePlan);
  $('#total-hours').value = String(currentReportData.coursePlan.totalHours);
  const lessonCount = currentReportData.coursePlan.stages.reduce((total, stage) => total + stage.lessons.length, 0);
  currentReportData.planningContext = buildCurrentPlanningContext(lessonCount);
  renderCoursePlan(currentReportData.coursePlan);
  renderReportQualityNotice(currentReportData);
  document.querySelector('#report-view .eyebrow').textContent = `已恢复${uploaded ? '上传' : ' AI'}原始课程规划 · 未云端保存`;
  closePlanEditor();
  document.querySelector('.reference-plan-page')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function scheduleReportAutoSave() {
  if (!currentReportId) return;
  clearTimeout(reportAutoSaveTimer);
  reportAutoSaveTimer = setTimeout(() => {
    reportAutoSaveTimer = null;
    saveReport({ automatic: true });
  }, 900);
}

async function saveReport({ automatic = false } = {}) {
  if (!currentReportData) return false;
  const reportStatus = document.querySelector('#report-view .eyebrow');
  const saveButton = $('#save-report');
  const lessonCount = currentReportData.coursePlan.stages.reduce((total, stage) => total + stage.lessons.length, 0);
  const reportSource = currentReportData.planningContext?.source === 'upload' ? 'upload' : 'ai';
  currentReportData.planningContext = buildCurrentPlanningContext(lessonCount, reportSource);
  const { coursePlan, salesFollowUp, ...reportData } = currentReportData;
  const payload = {
    id: currentReportId,
    ...(!currentReportId ? { saveToken: pendingReportSaveToken ||= crypto.randomUUID() } : {}),
    studentName: $('#student-name').value.trim(),
    currentScore: $('#current-score').value.trim(),
    targetScore: resolveTargetScore(currentSubjectCode, $('#target-score').value),
    examDate: getSelectedExamDate(),
    teacherNotes: currentReportData.generationInput?.teacherNotes || collectFormData(reportSource).teacherNotes,
    subject: createSubjectViewModel(currentSubjectCode).displayName,
    reportData,
    coursePlan,
    salesFollowUp,
  };
  reportStatus.textContent = automatic ? '正在自动保存报告' : '正在保存报告';
  saveButton.disabled = true;
  saveButton.textContent = '保存中…';
  try {
    const result = await requestReportJson('/api/reports', payload, { method: currentReportId ? 'PATCH' : 'POST', attempts: 1, timeoutMs: 30000 });
    if (!result.saved) throw new Error(result.demo ? 'SYSTEM_NOT_CONFIGURED' : 'REPORT_SAVE_FAILED');
    if (result.id) currentReportId = result.id;
    reportStatus.textContent = '报告已保存';
    saveButton.textContent = '保存报告';
    $('#report-operation-notice').classList.add('hidden');
    return Boolean(result.saved);
  } catch (error) {
    reportStatus.textContent = automatic ? '自动保存失败 · 请手动保存' : '报告保存失败 · 请稍后重试';
    saveButton.textContent = '重新保存';
    showWorkflowError($('#report-view').classList.contains('active') ? $('#report-operation-notice') : $('#generation-notice'), error, 'save');
    return false;
  } finally {
    saveButton.disabled = false;
  }
}

function collectFormData(source = planningSource) {
  const languageAssessment = validateSatEnglishAssessment(collectSatEnglishAssessment());
  const mathHours = validateSatMathHours(collectSatMathHours(), $('#total-hours').value);
  return {
    studentName: $('#student-name').value.trim(),
    currentScore: $('#current-score').value.trim(),
    targetScore: resolveTargetScore(currentSubjectCode, $('#target-score').value),
    examDate: getSelectedExamDate(),
    learningGoal: $('#learning-goal').value.trim(),
    totalHours: $('#total-hours').value,
    ...(source === 'upload' && uploadedCoursePlan ? { lessonCount: uploadedCoursePlan.stages.flatMap(stage => stage.lessons).length } : {}),
    planningScenario: resolvePlanningScenario($('#planning-scenario').value),
    planningFocusAreas: getSelectedPlanningFocusAreas(),
    includeExamTraining: source === 'ai' && currentSubjectCode !== 'sat_math' && $('#include-exam-training').checked,
    teacherNotes: [$('#teacher-notes').value.trim(), ...schoolExams().map(exam => '【校内考试】'+JSON.stringify(exam))].filter(Boolean).join('\n'),
    ...(source === 'ai' && currentSubjectCode === 'sat_english' && languageAssessment.valid && languageAssessment.assessment ? { satEnglishAssessment: languageAssessment.assessment } : {}),
    ...(source === 'ai' && currentSubjectCode === 'sat_math' && mathHours.valid ? { satMathHours: mathHours.hours } : {}),
    ...(source === 'upload' && uploadedCoursePlanConfirmed ? { lockedCoursePlan: cloneCoursePlan(uploadedCoursePlan) } : {}),
  };
}

function getRecoveryStorageKey(baseKey) {
  return recoveryStorageScope ? `${baseKey}:${recoveryStorageScope}` : '';
}

function readRecoveryRecord(baseKey) {
  const storageKey = getRecoveryStorageKey(baseKey);
  if (!storageKey) return null;
  try {
    const serialized = window.localStorage.getItem(storageKey);
    const record = readFreshRecord(serialized, Date.now());
    if (!record && serialized) window.localStorage.removeItem(storageKey);
    return record;
  } catch {
    return null;
  }
}

function writeRecoveryRecord(baseKey, payload, ttl) {
  const storageKey = getRecoveryStorageKey(baseKey);
  if (!storageKey) return false;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(createExpiringRecord(payload, Date.now(), ttl)));
    return true;
  } catch {
    return false;
  }
}

function clearRecoveryRecord(baseKey) {
  const storageKey = getRecoveryStorageKey(baseKey);
  if (!storageKey) return;
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    return;
  }
}

function collectFormDraft() {
  return {
    planningSource,
    subjectCode: currentSubjectCode,
    studentName: $('#student-name').value,
    currentScore: $('#current-score').value,
    learningGoal: $('#learning-goal').value,
    targetScore: $('#target-score').value,
    examDate: getSelectedExamDate(),
    totalHours: $('#total-hours').value,
    planningScenario: $('#planning-scenario').value,
    planningFocusAreas: getSelectedPlanningFocusAreas(),
    includeExamTraining: $('#include-exam-training').checked,
    satEnglishAssessment: collectSatEnglishAssessment(),
    satMathHours: collectSatMathHours(),
    teacherNotes: $('#teacher-notes').value,
    parentConclusion: $('#parent-conclusion')?.value || '',
    schoolExams: schoolExams(),
    manualPlanningFields: [...manualPlanningFields],
    feedback: feedbackInputs(),
    feedbackReviewed: reviewedFeedbackKey === JSON.stringify(feedbackInputs()),
  };
}

function saveFormDraft() {
  if (planningSource !== 'ai') return;
  if (writeRecoveryRecord(FORM_DRAFT_STORAGE_KEY, collectFormDraft(), FORM_DRAFT_TTL_MS)) {
    setDraftStatus('草稿已保存', 'saved');
  } else {
    setDraftStatus('草稿保存失败，请复制课堂记录备份', 'warning');
  }
}

function scheduleFormDraftSave() {
  updateNotesCount();
  if (editingReportSource) return;
  formHasUserInput = true;
  window.clearTimeout(formDraftSaveTimer);
  formDraftSaveTimer = window.setTimeout(saveFormDraft, 400);
}

function applySavedFormData(data) {
  if (!data || typeof data !== 'object') return false;
  const subjectCode = SUBJECT_CODES.includes(data.subjectCode) ? data.subjectCode : currentSubjectCode;
  applySubjectSelection(subjectCode, { clearRecovery: false });
  setPlanningSource('ai');
  $('#student-name').value = String(data.studentName || '');
  $('#current-score').value = String(data.currentScore || '');
  $('#target-score').value = String(data.targetScore || '');
  $('#learning-goal').value = String(data.learningGoal || '');
  $('#total-hours').value = String(data.totalHours || '');
  $('#planning-scenario').value = data.planningScenario ? resolvePlanningScenario(data.planningScenario) : '';
  $('#include-exam-training').checked = data.includeExamTraining === true;
  const languageAssessment = data.satEnglishAssessment && typeof data.satEnglishAssessment === 'object' ? data.satEnglishAssessment : {};
  $('#language-test-type').value = languageAssessment.testType || '';
  $('#language-score-scale').value = languageAssessment.scoreScale === 'legacy_0_120' ? 'legacy_0_120' : 'new_1_6';
  $('#language-overall-score').value = languageAssessment.overallScore ?? '';
  $('#language-reading-score').value = languageAssessment.readingScore ?? '';
  $('#language-test-date').value = languageAssessment.testDate || '';
  renderSatMathHoursInputs(data.satMathHours && typeof data.satMathHours === 'object' ? data.satMathHours : createEmptySatMathHours());
  configureSatSubjectContext();
  restoreSchoolExams(data);
  if ($('#parent-conclusion')) $('#parent-conclusion').value = String(data.parentConclusion || '');
  $('#feedback-internal').value = data.feedback?.internal || '';
  $('#feedback-family').value = data.feedback?.family || '';
  manualPlanningFields = new Set(Array.isArray(data.manualPlanningFields) ? data.manualPlanningFields : [data.totalHours && "hours", data.planningScenario && "scenario", data.planningFocusAreas?.length && "focus", data.includeExamTraining && "training"].filter(Boolean));
  reviewedFeedbackKey = data.feedbackReviewed ? JSON.stringify(feedbackInputs()) : '';
  renderPlanningFocusOptions(Array.isArray(data.planningFocusAreas) ? data.planningFocusAreas : []);
  restoreExamDate(data.examDate);
  return true;
}

function phasePlanError(result, commonPayload) {
  const plan = result?.coursePlan;
  if (!result?.summary || !Array.isArray(plan?.stages) || !plan.stages.length) return 'EMPTY_MODEL_OUTPUT';
  if (plan.stages.some(stage => !Array.isArray(stage.lessons) || !stage.lessons.length)) return 'EMPTY_MODEL_OUTPUT';
  return plan.totalHours === Number(commonPayload.totalHours) && calculateTotalHours(plan) === plan.totalHours ? '' : 'PHASE_HOURS_MISMATCH';
}

function loadGenerationCheckpoint(commonPayload) {
  const record = readRecoveryRecord(GENERATION_CHECKPOINT_STORAGE_KEY);
  const checkpoint = record?.payload;
  if (!checkpoint || checkpoint.fingerprint !== createGenerationFingerprint(commonPayload)) return null;
  return !phasePlanError(checkpoint.phaseResult, commonPayload) ? checkpoint : null;
}

function saveGenerationCheckpoint(commonPayload, phaseResult) {
  writeRecoveryRecord(GENERATION_CHECKPOINT_STORAGE_KEY, {
    fingerprint: createGenerationFingerprint(commonPayload),
    commonPayload,
    phaseResult,
  }, GENERATION_CHECKPOINT_TTL_MS);
}

function clearGenerationRecovery() {
  clearRecoveryRecord(GENERATION_CHECKPOINT_STORAGE_KEY);
  clearRecoveryRecord(FORM_DRAFT_STORAGE_KEY);
  window.clearTimeout(formDraftSaveTimer);
  setDraftStatus('草稿自动保存');
}

function restoreGenerationRecovery() {
  const formRecord = readRecoveryRecord(FORM_DRAFT_STORAGE_KEY);
  const checkpointRecord = readRecoveryRecord(GENERATION_CHECKPOINT_STORAGE_KEY);
  let restored = false;
  if (!restored && formRecord?.payload?.planningSource === 'ai') restored = applySavedFormData(formRecord.payload);
  if (!restored && checkpointRecord?.payload?.commonPayload) restored = applySavedFormData(checkpointRecord.payload.commonPayload);
  if (!restored) return;
  setDraftStatus('已恢复上次草稿', 'saved');
  updateNotesCount();
  const commonPayload = { ...collectFormData(), subjectCode: currentSubjectCode };
  const checkpoint = loadGenerationCheckpoint(commonPayload);
  if (checkpoint) {
    $('#generation-notice').innerHTML = '<strong>已恢复阶段规划：</strong>确认信息后继续，系统会沿用已生成的阶段规划。';
  } else {
    $('#generation-notice').innerHTML = '<strong>已恢复草稿：</strong>请确认信息后继续生成。草稿会在成功生成后自动清除。';
  }
}

function setPlanningSource(value, { preserveNotice = false } = {}) {
  planningSource = value === 'upload' ? 'upload' : 'ai';
  document.querySelectorAll('[name="planning-source"]').forEach((input) => { input.checked = input.value === planningSource; });
  $('#course-plan-upload-panel').classList.toggle('hidden', planningSource !== 'upload');
  $('#ai-generation-fields').classList.remove('hidden');
  document.querySelectorAll('.ai-planning-only').forEach((element) => element.classList.toggle('hidden', planningSource === 'upload'));
  document.querySelectorAll('.ai-workflow-only').forEach((element) => element.classList.toggle('hidden', planningSource === 'upload'));
  $('#teacher-notes').required = true;
  $('#planning-scenario').required = planningSource === 'ai';
  $('#total-hours').required = planningSource === 'ai';
  $('#total-hours').readOnly = planningSource === 'upload' && uploadedCoursePlanConfirmed;
  $('#include-exam-training').disabled = planningSource === 'upload';
  configureSatSubjectContext();
  const generationNotice = $('#generation-notice');
  if (!preserveNotice) {
    generationNotice.classList.remove('error', 'workflow-error');
    generationNotice.removeAttribute('role');
    generationNotice.dataset.workflowFocus = '';
    generationNotice.innerHTML = planningSource === 'upload'
      ? uploadedCoursePlanConfirmed
        ? '<strong>课程规划已锁定：</strong>请填写本次试听课反馈，再统一生成完整报告。AI 不会修改上传规划。'
        : '<strong>上传模式：</strong>请先上传并确认课程规划，再填写本次试听课反馈。'
      : '<strong>生成原则：</strong>总课时由老师决定，AI 仅负责规划内容与课时分配。';
  }
  $('#generate-report').textContent = editingReportSource ? '更新报告' : '生成报告';
  $('#generate-report').classList.toggle('hidden', planningSource === 'upload' && !uploadedCoursePlanConfirmed);
  $('#quick-preview-report').classList.toggle('hidden', planningSource === 'upload');
  $('#regeneration-options').classList.toggle('hidden', planningSource === 'upload' || !reportGenerationBaseline);
  generationNotice.classList.remove('hidden');
  $('#feedback-section-title').textContent = planningSource === 'upload' ? '填写试听课反馈' : '学生背景与试听课反馈';
  $('#feedback-section-description').textContent = planningSource === 'upload'
    ? '课程规划来自上传文件；请单独记录本次课堂观察，系统会将两部分合并成完整报告。'
    : '像写微信反馈一样描述即可。系统会整理成报告与销售跟进话术。';
  updateNotesCount();
  $('#student-info-hint').textContent = planningSource === 'upload'
    ? '填写报告封面信息，课时和课次将从上传文件中自动读取。'
    : '只填写 AI 无法从课堂描述中可靠获取的信息。';
  if (!$('#form-review').hidden) renderFormReview();
}

function clearCoursePlanUploadState() {
  coursePlanParseVersion += 1;
  selectedCoursePlanFile = null;
  uploadedCoursePlan = null;
  uploadedCoursePlanConfirmed = false;
  $('#course-plan-file').value = '';
  $('#course-plan-dropzone').classList.remove('has-file', 'is-dragging');
  $('#course-plan-file-name').textContent = '尚未选择文件';
  $('#course-plan-upload-panel').classList.remove('is-reviewing');
  $('#course-plan-upload-review').classList.add('hidden');
  $('#course-plan-upload-review').innerHTML = '';
  $('#course-plan-upload-status').className = 'course-plan-upload-status';
  $('#course-plan-upload-status').textContent = '';
}

function restoreAiModeDraft(draft) {
  const data = draft?.subjectCode === currentSubjectCode ? draft : {};
  $('#student-name').value = String(data.studentName || '');
  $('#current-score').value = String(data.currentScore || '');
  $('#target-score').value = String(data.targetScore || '');
  $('#learning-goal').value = String(data.learningGoal || '');
  $('#total-hours').value = String(data.totalHours || '');
  $('#planning-scenario').value = PLANNING_SCENARIOS[data.planningScenario] ? data.planningScenario : '';
  $('#include-exam-training').checked = data.includeExamTraining === true;
  restoreSchoolExams(data);
  if ($('#parent-conclusion')) $('#parent-conclusion').value = String(data.parentConclusion || '');
  $('#feedback-internal').value = data.feedback?.internal || '';
  $('#feedback-family').value = data.feedback?.family || '';
  $('#feedback-review-status').textContent = '';
  if ($('#group-feedback')) $('#group-feedback').open = true;
  manualPlanningFields = new Set(Array.isArray(data.manualPlanningFields) ? data.manualPlanningFields : [data.totalHours && "hours", data.planningScenario && "scenario", data.planningFocusAreas?.length && "focus", data.includeExamTraining && "training"].filter(Boolean));
  reviewedFeedbackKey = data.feedbackReviewed ? JSON.stringify(feedbackInputs()) : '';
  const languageAssessment = data.satEnglishAssessment && typeof data.satEnglishAssessment === 'object' ? data.satEnglishAssessment : {};
  $('#language-test-type').value = languageAssessment.testType || '';
  $('#language-score-scale').value = languageAssessment.scoreScale === 'legacy_0_120' ? 'legacy_0_120' : 'new_1_6';
  $('#language-overall-score').value = languageAssessment.overallScore ?? '';
  $('#language-reading-score').value = languageAssessment.readingScore ?? '';
  $('#language-test-date').value = languageAssessment.testDate || '';
  renderSatMathHoursInputs(data.satMathHours && typeof data.satMathHours === 'object' ? data.satMathHours : createEmptySatMathHours());
  renderPlanningFocusOptions(Array.isArray(data.planningFocusAreas) ? data.planningFocusAreas : []);
  restoreExamDate(data.examDate);
  updateLanguageAssessmentFields();
  configureSatSubjectContext();
}

function switchPlanningSource(value) {
  const nextSource = value === 'upload' ? 'upload' : 'ai';
  if (nextSource === planningSource) {
    setPlanningSource(nextSource);
    return;
  }
  feedbackRevision++;
  $('#planning-review-hint').textContent = '';
  if (planningSource === 'ai' && nextSource === 'upload') {
    aiModeDraft = collectFormDraft();
    setPlanningSource('upload');
    return;
  }
  clearCoursePlanUploadState();
  setPlanningSource('ai');
  restoreAiModeDraft(aiModeDraft);
  aiModeDraft = null;
  scheduleFormDraftSave();
}

function showGenerationProgress(title, detail, completed, total) {
  $('#generation-progress-title').textContent = title;
  $('#generation-progress-detail').textContent = detail;
  const meter = $('#generation-progress-meter');
  if (total > 0) {
    meter.max = total;
    meter.value = completed;
  } else {
    meter.removeAttribute('value');
  }
}

function setGenerationControlsLocked(locked, source = null) {
  activeGenerationSource = locked ? source : null;
  $('#generation-progress').hidden = !locked;
  $('#report-form').classList.toggle('generation-in-progress', locked);
  document.querySelectorAll('#report-form input, #report-form select, #report-form textarea, [data-form-next], .writing-expand, [data-scenario-sample], #subject-toggle, #review-feedback, #manual-feedback, #quick-preview-report').forEach((control) => {
    if (locked) {
      control.dataset.disabledBeforeGeneration = String(control.disabled);
      control.disabled = true;
      return;
    }
    control.disabled = control.dataset.disabledBeforeGeneration === 'true';
    delete control.dataset.disabledBeforeGeneration;
  });
  if (!locked) setPlanningSource(planningSource, { preserveNotice: true });
  $('#report-form').setAttribute('aria-busy', String(locked));
}

function renderUploadedCoursePlan(result) {
  const warnings = Array.isArray(result.warnings) ? result.warnings : [];
  const satReviewWarnings = Array.isArray(result.satReviewWarnings) ? result.satReviewWarnings : [];
  const corrections = Array.isArray(result.extraction?.corrections) ? result.extraction.corrections : [];
  const stages = Array.isArray(result.extraction?.stages) ? result.extraction.stages : [];
  const needsDurationFix = !result.lockedPlan;
  const eyebrow = needsDurationFix ? '需要补充信息' : 'SAT 专项复核';
  const heading = needsDurationFix ? '调整课程规划' : '确认课程范围';
  const description = needsDurationFix
    ? `${result.extraction?.title || result.fileName || '已解析课程规划'} · AI 未能确认部分时长，请补全后填写试听反馈。`
    : `${result.extraction?.title || result.fileName || '已解析课程规划'} · 以下提示仅供老师复核，系统不会修改原文件。`;
  const confirmLabel = needsDurationFix ? '补全并确认课程规划' : '确认原课程规划';
  $('#course-plan-upload-review').innerHTML = `<header><div><p class="eyebrow">${eyebrow}</p><h3>${heading}</h3><p>${escapeHtml(description)}</p></div><div class="course-plan-review-actions"><button type="button" class="secondary-btn" data-upload-action="reselect">重新上传</button><button type="button" class="primary-btn" data-upload-action="confirm">${confirmLabel}</button></div></header>${satReviewWarnings.length ? `<section class="sat-upload-review"><strong>SAT 课程范围提示</strong><ul>${satReviewWarnings.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul><p>提示不会阻止使用原规划，也不会自动补课或删改内容。</p></section>` : ''}${warnings.length ? `<ul class="course-plan-upload-warnings">${warnings.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}${corrections.length ? `<details><summary>查看 ${corrections.length} 项文字修正</summary><ul class="course-plan-upload-warnings">${corrections.map((item) => `<li>${escapeHtml(item.original)} → ${escapeHtml(item.corrected)}</li>`).join('')}</ul></details>` : ''}<div>${stages.map((stage, stageIndex) => `<section class="uploaded-stage" data-upload-stage="${stageIndex}"><input aria-label="阶段名称" value="${escapeHtml(stage.title)}" maxlength="100" required><textarea aria-label="阶段说明" maxlength="300">${escapeHtml(stage.description || '')}</textarea><div class="uploaded-lessons">${stage.lessons.map((lesson, lessonIndex) => `<div class="uploaded-lesson" data-upload-lesson="${lessonIndex}"><input type="number" min="0.5" max="60" step="0.5" aria-label="课时时长" value="${escapeHtml(lesson.duration ?? '')}" placeholder="小时"><input aria-label="课程主题" value="${escapeHtml(lesson.theme)}" maxlength="120" required><textarea aria-label="课程内容" maxlength="4000" hidden>${escapeHtml(lesson.content || '')}</textarea><textarea aria-label="Excel原始内容" hidden>${escapeHtml(lesson.sourceText || '')}</textarea></div>`).join('')}</div></section>`).join('')}</div>`;
  $('#course-plan-upload-panel').classList.add('is-reviewing');
  $('#course-plan-upload-review').classList.remove('hidden');
  uploadedCoursePlanConfirmed = false;
  uploadedCoursePlan = null;
  $('#course-plan-upload-review').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function confirmUploadedCoursePlan(coursePlan) {
  uploadedCoursePlan = cloneCoursePlan(coursePlan);
  uploadedCoursePlanConfirmed = true;
  const lessonCount = coursePlan.stages.reduce((total, stage) => total + stage.lessons.length, 0);
  $('#total-hours').value = String(coursePlan.totalHours);
  $('#course-plan-upload-status').className = 'course-plan-upload-status success';
  $('#course-plan-upload-status').textContent = `课程规划已确认：${lessonCount} 节，共 ${coursePlan.totalHours} 小时。请继续填写试听课反馈。`;
  const confirmButton = $('#course-plan-upload-review [data-upload-action="confirm"]');
  if (confirmButton) confirmButton.textContent = '课程规划已确认';
  setPlanningSource('upload');
  $('#teacher-notes').closest('label').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function collectUploadedCoursePlan() {
  const stages = [...document.querySelectorAll('[data-upload-stage]')].map((stage) => ({
    title: stage.querySelector('[aria-label="阶段名称"]').value.trim(),
    description: stage.querySelector('[aria-label="阶段说明"]').value.trim(),
    lessons: [...stage.querySelectorAll('[data-upload-lesson]')].map((lesson) => ({
      duration: Number(lesson.querySelector('[aria-label="课时时长"]').value),
      theme: lesson.querySelector('[aria-label="课程主题"]').value.trim(),
      content: lesson.querySelector('[aria-label="课程内容"]').value.trim(),
      difficulty: '',
      goal: '',
      unitCodes: [],
      sourceText: lesson.querySelector('[aria-label="Excel原始内容"]')?.value.trim() || undefined,
    })),
  }));
  const lessons = stages.flatMap((stage) => stage.lessons);
  if (!stages.length || !lessons.length) throw new Error('请重新上传含有课程主题和课时的文件。');
  for (const [i, stage] of stages.entries()) {
    const section = document.querySelectorAll('[data-upload-stage]')[i];
    if (!stage.title || !stage.lessons.length) {
      section.querySelector('input').focus();
      throw new Error('第 ' + (i + 1) + ' 阶段缺少名称或课程，请补齐阶段名称并确认原文件包含课程。');
    }
    for (const [j, lesson] of stage.lessons.entries()) {
      if (lesson.theme && Number.isInteger(lesson.duration * 2) && lesson.duration > 0 && lesson.duration <= 60) continue;
      const row = section.querySelectorAll('[data-upload-lesson]')[j];
      row.querySelector(lesson.theme ? '[aria-label="课时时长"]' : '[aria-label="课程主题"]').focus();
      throw new Error('第 ' + (i + 1) + ' 阶段第 ' + (j + 1) + ' 课：' + (lesson.theme ? '请按 0.5 小时递增填写时长，不能为 0。' : '请补充课程主题。'));
    }
  }
  const totalHours = lessons.reduce((total, lesson) => total + lesson.duration, 0);
  if (lessons.length > 60 || totalHours < 2 || totalHours > 60) throw new Error('课程规划须为 1–60 节、总计 2–60 小时');
  return { totalHours, rationale: '', stages };
}

function validateUploadFeedback() {
  const pending = needsFeedbackReview(feedbackInputs());
  const notes = $('#teacher-notes');
  if (!pending && hasClassroomFeedback(notes.value)) return true;
  const code = pending ? 'UPLOAD_FEEDBACK_PENDING' : 'UPLOAD_FEEDBACK_REQUIRED';
  showWorkflowError($('#generation-notice'), new Error(code), 'upload');
  const field = pending ? $('#review-feedback') : notes;
  revealFormField(field);
  field.focus();
  return false;
}

async function parseUploadedCoursePlan() {
  if (!validateUploadFeedback()) return;
  const file = selectedCoursePlanFile || $('#course-plan-file').files[0];
  const parseVersion = coursePlanParseVersion;
  const status = $('#course-plan-upload-status');
  if (!file) {
    status.className = 'course-plan-upload-status error';
    status.textContent = '请先选择 DOCX、XLSX 或 PDF 文件。';
    return;
  }
  status.className = 'course-plan-upload-status';
  status.textContent = '正在读取并整理课程规划，请稍候…';
  try {
    const form = new FormData();
    form.append('teacherNotes', $('#teacher-notes').value.trim());
    form.append('file', file);
    form.append('subjectCode', currentSubjectCode);
    const result = await requestReportJson('/api/parse-course-plan', form, { timeoutMs: 245000 });
    if (parseVersion !== coursePlanParseVersion) return;
    const satReviewWarnings = Array.isArray(result.satReviewWarnings) ? result.satReviewWarnings : [];
    if (result.lockedPlan && !satReviewWarnings.length) {
      confirmUploadedCoursePlan(result.lockedPlan);
      return;
    }
    renderUploadedCoursePlan(result);
    status.className = `course-plan-upload-status ${result.lockedPlan ? '' : 'error'}`.trim();
    status.textContent = result.lockedPlan ? '请复核 SAT 课程范围提示，确认后继续。' : '部分课时时长无法确认，请补全后继续。';
  } catch (error) {
    if (parseVersion !== coursePlanParseVersion) return;
    status.className = 'course-plan-upload-status error';
    showWorkflowError(status, error, 'upload');
  }
}

function selectCoursePlanFile(file) {
  if (!validateUploadFeedback()) {
    $('#course-plan-file').value = '';
    return;
  }
  const status = $('#course-plan-upload-status');
  coursePlanParseVersion += 1;
  uploadedCoursePlan = null;
  uploadedCoursePlanConfirmed = false;
  $('#course-plan-upload-review').classList.add('hidden');
  $('#course-plan-upload-review').innerHTML = '';
  setPlanningSource('upload');
  const validExtension = /\.(docx|xlsx|pdf)$/i.test(file?.name || '');
  if (!file || !validExtension || file.size === 0 || file.size > 8 * 1024 * 1024) {
    selectedCoursePlanFile = null;
    $('#course-plan-dropzone').classList.remove('has-file');
    $('#course-plan-file-name').textContent = '尚未选择文件';
    status.className = 'course-plan-upload-status error';
    status.textContent = !validExtension ? '请选择 DOCX、XLSX 或 PDF 文件后重新上传。' : file?.size === 0 ? '文件为空，请保存课程规划后重新选择文件。' : '文件超过 8MB，请压缩或只保留本次规划后重新上传。';
    return;
  }
  selectedCoursePlanFile = file;
  uploadedCoursePlan = null;
  uploadedCoursePlanConfirmed = false;
  $('#course-plan-upload-review').classList.add('hidden');
  $('#course-plan-upload-review').innerHTML = '';
  $('#course-plan-dropzone').classList.add('has-file');
  $('#course-plan-file-name').textContent = `${file.name} · ${(file.size / 1024 / 1024).toFixed(2)}MB`;
  status.className = 'course-plan-upload-status';
  status.textContent = '文件已选择，AI 正在读取并整理课程规划…';
  parseUploadedCoursePlan();
}

function getSelectedPlanningFocusAreas() {
  return normalizePlanningFocusAreas(
    [...document.querySelectorAll('[name="planning-focus"]:checked')].map((input) => input.value),
    currentSubjectCode,
  );
}

function updatePlanningFocusState() {
  const selected = getSelectedPlanningFocusAreas();
  document.querySelectorAll('[name="planning-focus"]').forEach((input) => {
    input.disabled = selected.length >= MAX_PLANNING_FOCUS_AREAS && !input.checked;
  });
  $('#planning-focus-hint').textContent = selected.length
    ? `已选择 ${selected.length}/${MAX_PLANNING_FOCUS_AREAS} 项，只影响课程安排，不代表学生能力结论`
    : '未选择时，系统将根据课堂记录安排课程重点';
}

function renderPlanningFocusOptions(selectedValues = []) {
  const selected = new Set(normalizePlanningFocusAreas(selectedValues, currentSubjectCode));
  $('#planning-focus-options').innerHTML = getPlanningFocusOptions(currentSubjectCode)
    .map((option) => `<label><input type="checkbox" name="planning-focus" value="${escapeHtml(option.code)}"${selected.has(option.code) ? ' checked' : ''}>${escapeHtml(option.label)}</label>`)
    .join('');
  updatePlanningFocusState();
}

function buildCurrentPlanningContext(lessonCount, source = currentReportData?.planningContext?.source === 'upload' ? 'upload' : planningSource) {
  const reportContext = currentReportData?.planningContext;
  const formData = collectFormData(source);
  return {
    scenario: resolvePlanningScenario(reportContext?.scenario || $('#planning-scenario').value),
    ...(source === 'upload' ? { lessonCount } : {}),
    focusAreas: normalizePlanningFocusAreas(reportContext?.focusAreas ?? getSelectedPlanningFocusAreas(), currentSubjectCode),
    includeExamTraining: source === 'ai' && (reportContext?.includeExamTraining === true || $('#include-exam-training').checked),
    ...(source === 'ai' && currentSubjectCode === 'sat_english' && (formData.satEnglishAssessment || reportContext?.satEnglishAssessment) ? { satEnglishAssessment: formData.satEnglishAssessment || reportContext?.satEnglishAssessment } : {}),
    ...(source === 'ai' && currentSubjectCode === 'sat_math' && (formData.satMathHours || reportContext?.satMathHours) ? { satMathHours: formData.satMathHours || reportContext?.satMathHours } : {}),
    source,
  };
}

function restoreExamDate(value) {
  const date = String(value || '');
  const field = currentSubjectCode.startsWith('ap_') ? $('#ap-exam-date') : $('#exam-date');
  if (field.options && date && !Array.from(field.options).some(option => option.value === date)) {
    field.add(new Option(date, date));
  }
  field.value = date;
}

function getSelectedExamDate() {
  return currentSubjectCode.startsWith('ap_') ? $('#ap-exam-date').value : $('#exam-date').value.trim();
}

function getGenerationChecklistItems() {
  const formData = collectFormData();
  const teacher = getActiveTeacherProfile();
  const focusLabels = getPlanningFocusOptions(currentSubjectCode)
    .filter((option) => formData.planningFocusAreas.includes(option.code))
    .map((option) => option.label);
  const items = buildGenerationChecklist({
    studentName: formData.studentName,
    subjectName: createSubjectViewModel(currentSubjectCode).displayName,
    currentScore: formData.currentScore,
    targetScore: formData.targetScore,
    learningGoal: formData.learningGoal,
    examDate: formData.examDate,
    totalHours: formData.totalHours,
    lessonCount: formData.lessonCount,
    planningScenarioLabel: PLANNING_SCENARIOS[formData.planningScenario].label,
    planningFocusLabel: focusLabels.join('、'),
    teacherName: teacher?.displayName || '',
    notesLength: formData.teacherNotes.length,
  });
  if (planningSource !== 'upload') {
    if (reportGenerationBaseline) {
      const nextInput = normalizeGenerationInput({ ...formData, subjectCode: currentSubjectCode, source: planningSource });
      const forceNewPlan = $('[name="regeneration-plan-mode"]:checked')?.value === 'replace';
      const action = getGenerationAction(reportGenerationBaseline, nextInput, { forceNewPlan });
      items.push({
        label: '本次修改方式',
        value: action === 'reuse' ? '输入未变化，保留现有报告与人工修改' : action === 'summary-only' ? '仅更新试听总结，保留课程内容、课时和顺序' : '根据当前条件重新制定课程规划',
        status: 'ready',
      });
    }
    if (currentSubjectCode === 'sat_math' && formData.satMathHours) {
      items.push({
        label: 'SAT 数学课时分配',
        value: SAT_MATH_AREA_CONFIG.map((item) => `${item.label} ${formData.satMathHours[item.code]}h`).join('；'),
        status: 'ready',
      });
    }
    if (currentSubjectCode === 'sat_english') {
      const assessment = formData.satEnglishAssessment;
      items.push({
        label: '语言成绩参考',
        value: assessment ? `${assessment.testType === 'toefl_ibt' ? 'TOEFL iBT' : 'IELTS Academic'} ${assessment.overallScore}${assessment.readingScore !== undefined ? `，阅读 ${assessment.readingScore}` : ''}` : '未提供，按 SAT 诊断与课堂记录规划',
        status: assessment ? 'ready' : 'optional',
      });
    }
    return items;
  }
  return [
    ...items.filter((item) => !['辅导场景', '课程侧重点'].includes(item.label)),
    { label: '生成方式', value: '老师上传已有规划', status: 'ready' },
  ];
}

function getGenerationInputConflicts() {
  if (planningSource === 'upload') return [];
  const formData = collectFormData();
  return detectInputConflicts({
    teacherNotes: formData.teacherNotes,
    currentScore: formData.currentScore,
    targetScore: formData.targetScore,
    examDate: formData.examDate,
    totalHours: formData.totalHours,
    lessonCount: formData.lessonCount,
    includeExamTraining: formData.includeExamTraining,
  });
}

function renderFormReview() {
  const groups = [
    ['student', '学生信息', [$('#student-name').value.trim() || '待填写学生姓名', createSubjectViewModel(currentSubjectCode).displayName].join(' · ')],
    ['feedback', '试听反馈', `${$('#teacher-notes').value.trim().length} 字`],
    ['planning', '课程规划', planningSource === 'upload'
      ? (uploadedCoursePlanConfirmed ? '已确认上传规划' : '待确认上传规划')
      : `${$('#total-hours').value || '待填'} 小时`],
  ];
  $('#form-review-summary').innerHTML = groups.map(([module, label, value]) => `
    <section><div><h3>${label}</h3><p>${escapeHtml(value)}</p></div>
    <button type="button" class="secondary-btn" data-form-next="${module}">修改${label}</button></section>`).join('');
}

function showFormModule(module, { focus = false } = {}) {
  const panel = $(`#form-${module}`);
  if (!panel?.matches('[data-form-panel]')) return;
  if (module === 'review') renderFormReview();
  if (focus) {
    const heading = panel.querySelector('h2');
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    $('#new-view .topbar').scrollIntoView({ block: 'start' });
  }
}

function revealFormField(field) {
  const module = field?.closest('[data-form-panel]')?.dataset.formPanel;
  if (!module) return;
  showFormModule(module);
  if (field.closest('details')) field.closest('details').open = true;
  (field.closest('.writing-field') || field).scrollIntoView({ block: 'center' });
}

$('#report-form').addEventListener('click', (event) => {
  const button = event.target.closest('[data-form-next]');
  if (button) showFormModule(button.dataset.formNext, { focus: true });
});

function closeGenerationChecklist(confirmed) {
  $('#generation-checklist-modal').classList.add('hidden');
  document.body.classList.remove('modal-open');
  const resolve = generationChecklistResolver;
  generationChecklistResolver = null;
  resolve?.(confirmed);
}

function openGenerationChecklist() {
  if (generationChecklistResolver) closeGenerationChecklist(false);
  const items = getGenerationChecklistItems();
  const conflicts = getGenerationInputConflicts();
  $('#generation-conflict-summary').classList.toggle('hidden', conflicts.length === 0);
  $('#generation-conflict-summary').innerHTML = conflicts.length
    ? `<strong>发现 ${conflicts.length} 项信息可能冲突</strong><p>课堂记录与上方填写的信息不一致。建议返回修改。如果继续生成，课程规划的总课时仍以上方填写的数值为准。</p>`
    : '';
  $('#generation-checklist-content').innerHTML = [
    ...items.map((item) => `<div class="generation-checklist-item ${escapeHtml(item.status)}"><span>${escapeHtml(item.label)}</span><b>${escapeHtml(item.value)}</b></div>`),
    ...conflicts.map((conflict) => `<div class="generation-checklist-item conflict"><span>${escapeHtml(conflict.label)}冲突</span><b>文字记录：${escapeHtml(conflict.noteValue)}<br>上方填写：${escapeHtml(conflict.formValue)}</b></div>`),
  ].join('');
  $('[data-checklist-action="confirm"]').textContent = conflicts.length ? '已知晓，继续生成' : '确认并生成';
  $('#generation-checklist-modal').classList.remove('hidden');
  document.body.classList.add('modal-open');
  $('.generation-checklist-body').scrollTop = 0;
  $('[data-checklist-action="confirm"]').focus({ preventScroll: true });
  return new Promise((resolve) => {
    generationChecklistResolver = resolve;
  });
}

function validateGenerationInputs() {
  const notice = $('#generation-notice');
  for (const [selector, field, minimum, maximum] of [['#student-name', 'studentName', 1, 30], ['#teacher-notes', 'teacherNotes', $('#teacher-notes').minLength, 6000]]) {
    const value = $(selector).value.trim();
    if (value.length < minimum || value.length > maximum || (field === 'teacherNotes' && !hasClassroomFeedback(value))) {
      const error = new Error('INVALID_INPUT');
      error.issues = [{ path: field }];
      showWorkflowError(notice, error, 'generate');
      revealFormField($(selector));
      $(selector).focus();
      return false;
    }
  }
  if (!subjectSelectionConfirmed) {
    $('#subject-search').setCustomValidity('请从下拉列表中选择课程科目');
    notice.classList.add('error');
    notice.innerHTML = '<strong>科目未确认：</strong>请从搜索结果中点击或按 Enter 选择课程科目。';
    revealFormField($('#subject-search'));
    $('#subject-search').reportValidity();
    return false;
  }
  if (planningSource === 'upload' && !uploadedCoursePlanConfirmed) {
    notice.classList.add('error');
    notice.innerHTML = '<strong>课程规划尚未就绪：</strong>请上传文件；如系统发现范围风险，请复核确认后继续。';
    revealFormField($('#course-plan-upload-panel'));
    return false;
  }
  if (planningSource === 'ai') {
    const hours = Number($('#total-hours').value);
    const field = !$('#planning-scenario').value ? 'planningScenario' : currentSubjectCode !== 'sat_math' &&
      (!Number.isInteger(hours * 2) || hours < 2 || hours > 60) ? 'totalHours' : '';
    if (field) {
      const message = showWorkflowError(notice, Object.assign(new Error('INVALID_INPUT'), { issues: [{ path: field }] }), 'generate');
      revealFormField($(message.focus));
      return false;
    }
  }
  const currentScore = $('#current-score');
  const targetScore = $('#target-score');
  currentScore.setCustomValidity('');
  targetScore.setCustomValidity('');
  if (planningSource === 'ai' && currentSubjectCode === 'sat_math') {
    updateSatMathHoursSummary();
    const mathValidation = validateSatMathHours(collectSatMathHours(), $('#total-hours').value);
    document.querySelectorAll('[data-sat-math-hours]').forEach((input) => input.setCustomValidity(''));
    const total = Number($('#total-hours').value);
    if (!mathValidation.valid || total < 2 || total > 60) {
      const message = !mathValidation.valid ? mathValidation.message : '总课时须为 2–60 小时，请调整各领域课时';
      const input = !mathValidation.valid && mathValidation.code !== 'total'
        ? $(`[data-sat-math-hours="${mathValidation.code}"]`) : $('[data-sat-math-hours]');
      input?.setCustomValidity(message);
      notice.classList.add('error');
      notice.innerHTML = `<strong>数学课时分配有误：</strong>${escapeHtml(message)}`;
      revealFormField(input);
      input?.reportValidity();
      return false;
    }
  }
  if (planningSource === 'ai' && currentSubjectCode === 'sat_english') {
    const languageValidation = validateSatEnglishAssessment(collectSatEnglishAssessment());
    $('#language-overall-score').setCustomValidity('');
    $('#language-reading-score').setCustomValidity('');
    if (!languageValidation.valid) {
      const input = languageValidation.field === 'reading' ? $('#language-reading-score') : $('#language-overall-score');
      input.setCustomValidity(languageValidation.message);
      notice.classList.add('error');
      notice.innerHTML = `<strong>语言成绩填写有误：</strong>${escapeHtml(languageValidation.message)}`;
      revealFormField(input);
      input.reportValidity();
      return false;
    }
  }
  const validation = validateSubjectScores(
    currentSubjectCode,
    currentScore.value,
    resolveTargetScore(currentSubjectCode, targetScore.value),
  );
  if (validation.valid) return true;
  validation.errors.forEach((error) => {
    const input = error.path === 'currentScore' ? currentScore : targetScore;
    input.setCustomValidity(error.message);
  });
  notice.classList.add('error');
  notice.innerHTML = `<strong>成绩填写有误：</strong>${escapeHtml(validation.errors[0].message)}`;
  const firstInput = validation.errors[0].path === 'currentScore' ? currentScore : targetScore;
  revealFormField(firstInput);
  firstInput.reportValidity();
  return false;
}

function resolveStoredSubjectCode(subjectName) {
  return SUBJECT_CODES.find((code) => SUBJECT_CATALOG[code].displayName === subjectName) || 'sat_math';
}

function formatHistoryDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

// 只筛选当前账号已加载的报告。保留原卡片，避免打断打开中或重试中的操作。
function filterHistoryReports() {
  const normalize = (text) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  const query = normalize($('#history-search').value);
  const cards = document.querySelectorAll('#history-list .history-card');
  let count = 0;
  for (const card of cards) {
    card.hidden = !normalize(card.querySelector('h2').textContent).includes(query);
    if (!card.hidden) count++;
  }
  $('#history-clear').hidden = !$('#history-search').value;
  $('#history-count').textContent = query ? `匹配 ${count} / ${cards.length} 份` : `最近更新的 ${cards.length} 份报告`;
  $('#history-no-match').hidden = count !== 0 || cards.length === 0;
}

$('#history-search').addEventListener('input', filterHistoryReports);
$('#history-clear').addEventListener('click', () => {
  const search = $('#history-search');
  search.value = '';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  search.focus();
});

async function loadHistoryReports() {
  const container = $('#history-list');
  $('#history-filter').hidden = true;
  $('#history-no-match').hidden = true;
  container.innerHTML = '<div class="history-empty">正在读取历史报告…</div>';
  try {
    const result = await requestReportJson('/api/reports', undefined, { method: 'GET', timeoutMs: 20000 });
    if (result.demo) throw new Error('SYSTEM_NOT_CONFIGURED');
    if (!Array.isArray(result.reports)) throw new Error('REPORT_LIST_FAILED');
    if (!result.reports.length) {
      container.innerHTML = '<div class="history-empty">还没有保存过报告。生成报告后点击“保存报告”，这里就会出现历史记录。</div>';
      return;
    }
    container.innerHTML = result.reports.map((report) => `<article class="history-card"><div><span class="history-chip">${escapeHtml(report.status === 'completed' ? '已完成' : report.status)}</span><h2>${escapeHtml(report.student_name)} · ${escapeHtml(report.subject)}</h2><p>更新于 ${escapeHtml(formatHistoryDate(report.updated_at))}</p></div><button type="button" class="secondary-btn" data-history-id="${escapeHtml(report.id)}">打开报告</button></article>`).join('');
    $('#history-filter').hidden = false;
    filterHistoryReports();
  } catch (error) {
    container.innerHTML = '<div class="history-empty" id="history-error-notice"></div>';
    showWorkflowError($('#history-error-notice'), error, 'history');
  }
}

function buildHistoricalTeacherProfile(snapshot) {
  if (!snapshot?.displayName) return null;
  const publicPhoto = snapshot.photoAsset?.source === 'public' ? snapshot.photoAsset.path : null;
  const publicQr = snapshot.qrAsset?.source === 'public' ? snapshot.qrAsset.path : null;
  return normalizeTeacherProfile({
    ...snapshot,
    photoUrl: publicPhoto || teacherProfile?.photoUrl || null,
    qrUrl: publicQr || teacherProfile?.qrUrl || null,
  });
}

async function openHistoricalReport(reportId) {
  const result = await requestGeneratedJson(`/api/reports?id=${encodeURIComponent(reportId)}`, undefined, 'GET');
  if (!result.report) throw new Error('REPORT_NOT_FOUND');
  try {
    displayHistoricalReport(result.report);
  } catch (cause) {
    throw new Error('HISTORICAL_REPORT_RENDER_FAILED', { cause });
  }
}

function displayHistoricalReport(record) {
  const subjectCode = resolveStoredSubjectCode(record.subject);
  applySubjectSelection(subjectCode);
  $('#student-name').value = record.student_name || '';
  $('#current-score').value = record.current_score || '';
  $('#target-score').value = record.target_score || '';
  $('#learning-goal').value = record.report_data?.generationInput?.learningGoal || '';
  restoreSchoolExams({teacherNotes:record.report_data?.generationInput?.teacherNotes || (record.original_notes === LEGACY_UPLOAD_REPORT_NOTE ? '' : record.original_notes)});
  $('#feedback-internal').value = '';
  $('#feedback-family').value = '';
  $('#feedback-review-status').textContent = '';
  if ($('#group-feedback')) $('#group-feedback').open = true;
  $('#total-hours').value = record.course_plan?.totalHours || '';
  const savedPlanningContext = record.report_data?.planningContext || {};
  manualPlanningFields = new Set(['scenario','hours','focus','training']);
  $('#planning-review-hint').textContent = '';
  $('#planning-scenario').value = resolvePlanningScenario(savedPlanningContext.scenario);
  renderPlanningFocusOptions(savedPlanningContext.focusAreas || []);
  const savedLessons = record.course_plan?.stages?.flatMap((stage) => stage.lessons || []) || [];
  // The saved plan may have been edited after generation. Its actual lesson count wins on reopen.
  $('#include-exam-training').checked = savedPlanningContext.includeExamTraining === true;
  const languageAssessment = savedPlanningContext.satEnglishAssessment || {};
  $('#language-test-type').value = languageAssessment.testType || '';
  $('#language-score-scale').value = languageAssessment.scoreScale === 'legacy_0_120' ? 'legacy_0_120' : 'new_1_6';
  $('#language-overall-score').value = languageAssessment.overallScore ?? '';
  $('#language-reading-score').value = languageAssessment.readingScore ?? '';
  $('#language-test-date').value = languageAssessment.testDate || '';
  renderSatMathHoursInputs(savedPlanningContext.satMathHours || createEmptySatMathHours());
  configureSatSubjectContext();
  restoreExamDate(record.exam_date_text ?? record.report_data?.generationInput?.examDate);
  const savedPlan = record.course_plan || record.report_data?.coursePlan;
  const fallback = buildFallbackReport(subjectCode, {...collectFormData(),lessonCount:undefined}, savedPlan);
  currentReportData = {
    ...fallback,
    ...(record.report_data || {}),
    coursePlan: fallback.coursePlan,
    salesFollowUp: {
      ...fallback.salesFollowUp,
      ...(record.sales_follow_up || {}),
    },
  };
  currentReportId = record.id;
  pendingReportSaveToken = null;
  reportGenerationBaseline = record.report_data?.generationInput || normalizeGenerationInput({
    ...collectFormData(savedPlanningContext.source === 'upload' ? 'upload' : 'ai'),
    subjectCode,
    source: savedPlanningContext.source,
  });
  if (savedPlanningContext.source === 'upload') {
    planningSource = 'upload';
    uploadedCoursePlan = cloneCoursePlan(currentReportData.coursePlan);
    uploadedCoursePlanConfirmed = true;
    document.querySelector('[name="planning-source"][value="upload"]').checked = true;
    setPlanningSource('upload');
  } else {
    planningSource = 'ai';
    uploadedCoursePlan = null;
    uploadedCoursePlanConfirmed = false;
    document.querySelector('[name="planning-source"][value="ai"]').checked = true;
    setPlanningSource('ai');
  }
  historicalTeacherProfile = buildHistoricalTeacherProfile(record.teacher_snapshot);
  isQuickPreview = false;
  originalAiCoursePlan = cloneCoursePlan(currentReportData.coursePlan);
  renderReport(currentReportData);
  setQuickPreviewActions(false);
  teacherReportModule = 'summary';
  setReportDisplayMode('workspace');
  changeView('report');
  document.querySelector('#report-view .eyebrow').textContent = '历史报告 · 已保存';
  $('#save-report').textContent = '保存报告';
}

async function generateAiReport({ source, formData, subjectCode, preserveCoursePlan = null }) {
  if (preserveCoursePlan) {
    const result = await requestGeneratedJson('/api/generate-report', {
      ...formData,
      subjectCode,
      lockedCoursePlan: cloneCoursePlan(preserveCoursePlan),
      planningSource: 'ai',
    });
    if (!result.report?.coursePlan) throw new Error('INVALID_RESPONSE');
    return result.report;
  }
  if (source === 'upload') {
    if (!formData.lockedCoursePlan) throw new Error('LOCKED_PLAN_REQUIRED');
    const result = await requestGeneratedJson('/api/generate-report', {
      ...formData,
      subjectCode,
      planningSource: 'upload',
    });
    if (!result.report?.coursePlan) throw new Error('INVALID_RESPONSE');
    return result.report;
  }
  if (formData.lockedCoursePlan) throw new Error('AI_MODE_LOCKED_PLAN_FORBIDDEN');
  const commonPayload = {
    ...formData,
    subjectCode,
  };
  let result = loadGenerationCheckpoint(commonPayload)?.phaseResult;
  if (!result) {
    result = await retryGenerationStep(
      () => requestGeneratedJson('/api/generate-report-batch', { ...commonPayload, operation: 'plan' }),
      2,
      (attempt, attempts) => showGenerationProgress('正在制定阶段规划', attempt === 1
        ? '根据试听反馈与课时安排，整理阶段重点和阶段测。'
        : `正在重试（${attempt}/${attempts}）。`),
    );
    const errorCode = phasePlanError(result, commonPayload);
    if (errorCode) throw new Error(errorCode);
    saveGenerationCheckpoint(commonPayload, result);
  }
  const { coursePlan, summary } = result;
  const targetScore = result.targetScore || formData.targetScore || '';
  const subjectName = createSubjectViewModel(subjectCode).displayName;
  return {
    ...summary,
    coursePlan,
    salesFollowUp: buildBatchedSalesFollowUp(summary, subjectName, targetScore),
    teacherNotice: '',
    target: targetScore,
    planningContext: {
      scenario: formData.planningScenario,
      focusAreas: formData.planningFocusAreas || [],
      includeExamTraining: formData.includeExamTraining === true,
      ...(formData.satEnglishAssessment ? { satEnglishAssessment: formData.satEnglishAssessment } : {}),
    ...(formData.satMathHours ? { satMathHours: formData.satMathHours } : {}),
      source: 'ai',
    },
    qualityReview: {
      reviewCompleted: true,
      subjectScopePassed: true,
      teacherVoicePassed: true,
      criticalWarnings: [],
      modelWarnings: [],
    },
  };
}

async function requestGeneratedJson(path, payload, method = 'POST') {
  return requestReportJson(path, payload, { method, timeoutMs: path === '/api/reports/reuse' ? 8000 : 245000 });
}

async function presentGeneratedReport(report, generationSource, notice, generationInput) {
  const parentConclusion = $('#parent-conclusion').value.trim();
  if (parentConclusion) report.overview = parentConclusion;
  pendingReportSaveToken = null;
  $('[name="regeneration-plan-mode"][value="preserve"]').checked = true;
  report.generationInput = normalizeGenerationInput({
    ...generationInput.formData,
    subjectCode: generationInput.subjectCode,
    source: generationSource,
  });
  reportGenerationBaseline = report.generationInput;
  currentReportData = report;
  currentReportId = pendingRegenerationReportId;
  historicalTeacherProfile = null;
  isQuickPreview = false;
  originalAiCoursePlan = cloneCoursePlan(currentReportData.coursePlan);
  setQuickPreviewActions(false);
  changeView('report');
  renderReport(currentReportData);
  teacherReportModule = 'summary';
  setReportDisplayMode('workspace');
  document.querySelector('#report-view .eyebrow').textContent = 'AI 报告已生成 · 未云端保存';
  $('#save-report').textContent = '保存报告';
  editingReportSource = false;
  const reportSaved = await saveReport({ automatic: true });
  if (reportSaved) pendingRegenerationReportId = null;
  if (generationSource === 'ai' && reportSaved) clearGenerationRecovery();
  notice.innerHTML = generationSource === 'upload'
    ? '<strong>上传模式：</strong>课程规划来自老师确认的上传文件，系统未改动课次、顺序和时长。'
    : '<strong>生成完成：</strong>总课时由老师决定，AI 仅负责规划内容与课时分配。';
}

function displayGenerationFailure(notice, error, generationInput) {
  const checkpoint = generationInput?.source === 'ai'
    ? loadGenerationCheckpoint({ ...generationInput.formData, subjectCode: generationInput.subjectCode }) : null;
  const progress = checkpoint ? '已保留生成的阶段规划，继续时无需重新生成。' : '';
  const target = error.generationStage === 'render' ? $('#report-operation-notice') : notice;
  showWorkflowError(target, error, 'generate', progress);
}

async function retryGenerationStep(task, attempts, onAttempt = () => {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      onAttempt(attempt, attempts);
      return await task();
    } catch (error) {
      lastError = error;
      if ([400,404,413].includes(error.status) || ['NETWORK_ERROR', 'REQUEST_TIMEOUT'].includes(error.message) || [401, 403, 408, 429, 502, 503, 504].includes(error.status)) throw error;
    }
  }
  throw lastError;
}

function buildBatchedSalesFollowUp(report, subjectName, targetScore) {
  const priorities = report.priorityAreas.slice(0, 3).join('、') || report.currentFocus;
  const target = targetScore ? `，逐步向 ${targetScore} 的学习目标推进` : '';
  return {
    positive: `试听课中已观察到的积极表现：${report.strength}`,
    urgent: `后续建议优先关注：${report.currentFocus}。课程重点将根据课堂作答、错题类型和完成情况继续调整。`,
    angle: `沟通时可围绕“${priorities}”介绍后续安排，说明课程会依据学生的实际表现动态调整。`,
    script: `家长您好，本次 ${subjectName} 试听课中，${report.performance}。目前比较积极的表现是：${report.strength}。接下来建议围绕${report.currentFocus}安排课程，并根据后续作答、错题和完成情况动态调整${target}。`,
  };
}


$('#report-form').addEventListener('invalid', (event) => {
  event.preventDefault();
  if (event.target !== $('#report-form').querySelector(':invalid')) return;
  const fields = { 'student-name': 'studentName', 'subject-search': 'subjectCode', 'current-score': 'currentScore', 'target-score': 'targetScore', 'total-hours': 'totalHours', 'planning-scenario': 'planningScenario', 'teacher-notes': 'teacherNotes', 'language-overall-score': 'satEnglishAssessment', 'language-reading-score': 'satEnglishAssessment' };
  const error = new Error('INVALID_INPUT');
  error.issues = [{ path: fields[event.target.id] || (event.target.dataset.satMathHours ? 'satMathHours' : '') }];
  showWorkflowError($('#generation-notice'), error, 'generate');
  revealFormField(event.target);
  event.target.focus();
}, true);
const feedbackInputs = () => ({
  internal: $('#feedback-internal').value.trim(),
  family: $('#feedback-family').value.trim(),
  subject: currentSubjectCode,
});
const schoolExamFields = [['name','考试名称','text',48],['date','考试日期','date',0],['scope','考试范围','text',100],['hours','考前可上课时（小时）','number',0]];
function schoolExamsFromNotes(notes) {
  return String(notes || '').split('\n').flatMap(line => {
    if (!line.startsWith('【校内考试】')) return [];
    try { const item = JSON.parse(line.slice('【校内考试】'.length)); return item && typeof item === 'object' ? [item] : []; } catch { return []; }
  });
}
function schoolExams() {
  return [...$('#school-exams').children].map(row => Object.fromEntries(schoolExamFields.map(([key]) => [key,row.querySelector('[data-exam="'+key+'"]').value.trim()]))).filter(item => Object.values(item).some(Boolean));
}
function addSchoolExam(item = {}) {
  if ($('#school-exams').children.length >= 8) return;
  const row = document.createElement('fieldset');
  row.className = 'school-exam';
  row.innerHTML = '<legend>校内考试</legend>' + schoolExamFields.map(([key,label,type,max]) => `<label>${label}<input data-exam="${key}" type="${type}" ${max ? 'maxlength="'+max+'"' : ''} ${key === 'hours' ? 'min="0" max="60" step="0.5"' : ''}></label>`).join('') + '<button type="button" class="text-btn">移除此考试</button>';
  for (const [key] of schoolExamFields) row.querySelector('[data-exam="'+key+'"]').value = String(item[key] ?? '');
  row.querySelector('button').onclick = () => { row.remove(); scheduleFormDraftSave(); };
  $('#school-exams').appendChild(row);
}
function restoreSchoolExams(data) {
  $('#school-exams').replaceChildren();
  $('#teacher-notes').value = String(data.teacherNotes || '').split('\n').filter(line => !line.startsWith('【校内考试】')).join('\n');
  updateNotesCount();
  const exams = Array.isArray(data.schoolExams) ? data.schoolExams : schoolExamsFromNotes(data.teacherNotes);
  exams.forEach(addSchoolExam);
}
$('#add-school-exam').onclick = () => addSchoolExam();
let reviewedFeedbackKey = '';

// 独立报告页没有组件代理。旧浏览器在回填、编辑和可用宽度变化时按正文重新测量。
function fitNativeWritingFields() {
  const fields = Array.from(document.querySelectorAll('.writing-field > label > textarea:not(.report-ui-native)'))
    .filter(input => input.clientWidth);
  const offsets = fields.map(input => input.scrollTop);
  fields.forEach(input => { input.style.height = 'auto'; });
  const heights = fields.map(input => input.scrollHeight + input.offsetHeight - input.clientHeight);
  fields.forEach((input, index) => {
    input.style.height = `${heights[index]}px`;
    input.scrollTop = offsets[index];
  });
}

const nativeSizingFallback = !CSS.supports('field-sizing: content') && window.parent === window;
if (nativeSizingFallback) {
  const writingObserver = new ResizeObserver(() => requestAnimationFrame(fitNativeWritingFields));
  for (const field of document.querySelectorAll('#form-feedback .textarea-label')) writingObserver.observe(field);
}

// 草稿恢复、识别回填和手动编辑共用课堂记录的字数提示。
function updateNotesCount() {
  if (nativeSizingFallback) requestAnimationFrame(fitNativeWritingFields);
  const notes = $('#teacher-notes');
  const count = notes.value.trim().length;
  const remaining = notes.minLength - count;
  const counter = $('#notes-count');
  counter.textContent = count === 0 ? `至少 ${notes.minLength} 字` :
    remaining > 0 ? `还需 ${remaining} 字` : `${count} / ${notes.maxLength} 字`;
  counter.classList.toggle('short', count > 0 && remaining > 0);
}

function needsFeedbackReview(feedback) {
  return Boolean(feedback.internal || feedback.family) && reviewedFeedbackKey !== JSON.stringify(feedback);
}

function applyFeedbackPlanning(result) {
  if (planningSource !== 'ai') return '课程规划以上传文件为准。';
  const summary = [];
  const missing = [];
  const scenario = $('#planning-scenario');
  const hours = $('#total-hours');
  const training = $('#include-exam-training');
  const math = currentSubjectCode === 'sat_math';
  const fill = (name, apply) => {
    if (!manualPlanningFields.has(name)) apply();
  };
  fill('scenario', () => {
    scenario.value = Object.hasOwn(PLANNING_SCENARIOS, result.scenario) ? result.scenario : '';
    scenario.setCustomValidity('');
  });
  fill('focus', () => renderPlanningFocusOptions(result.focus || []));
  if (scenario.value) summary.push(PLANNING_SCENARIOS[scenario.value].label);
  else missing.push('辅导场景');
  if (!math) {
    fill('hours', () => {
      hours.value = result.totalHours ?? '';
      hours.setCustomValidity('');
    });
    fill('training', () => { training.checked = result.examTraining === true; });
    if (hours.value) summary.push(hours.value + ' 小时');
    else missing.push('全程总课时');
    if (training.checked) summary.push('含考试训练与模考');
  } else if (Number(hours.value) < 2 || Number(hours.value) > 60 || !validateSatMathHours(collectSatMathHours(), hours.value).valid) {
    missing.push('SAT 数学各领域课时');
  }
  const selected = getSelectedPlanningFocusAreas();
  summary.push(...getPlanningFocusOptions(currentSubjectCode).filter(item => selected.includes(item.code)).map(item => item.label));
  const message = (summary.length ? '请核对课程规划：' + summary.join('、') + '。' : '') +
    (missing.length ? '请在“课程规划”补充：' + missing.join('、') + '。' : '');
  $('#planning-review-hint').textContent = message;
  document.dispatchEvent(new Event('change'));
  return message;
}

function recordManualPlanning(event) {
  const field = event.target.name === 'planning-focus' ? 'focus' : {
    'planning-scenario': 'scenario', 'total-hours': 'hours', 'include-exam-training': 'training',
  }[event.target.id];
  if (field && planningSource === 'ai') {
    manualPlanningFields.add(field);
    $('#planning-review-hint').textContent = '';
    if (reviewedFeedbackKey && reviewedFeedbackKey === JSON.stringify(feedbackInputs())) $('#feedback-review-status').textContent = '课程规划已手动修改，以当前表单为准。';
  }
}
$('#report-form').addEventListener('input', recordManualPlanning);
$('#report-form').addEventListener('change', recordManualPlanning);

$('#manual-feedback').addEventListener('click', () => {
  reviewedFeedbackKey = JSON.stringify(feedbackInputs());
  $('#group-feedback').open = false;
  $('#feedback-review-status').textContent = '已跳过识别，原反馈已保留。请在下方填写或核对课堂记录，再生成规划。';
  scheduleFormDraftSave();
  $('#teacher-notes').focus({ preventScroll: true });
  revealFormField($('#teacher-notes'));
});

$('#review-feedback').addEventListener('click', async () => {
  const input = feedbackInputs();
  const key = JSON.stringify(input);
  const revision = feedbackRevision;
  const status = $('#feedback-review-status');
  if (input.internal.length + input.family.length < 20) {
    status.textContent = '请粘贴至少 20 字的课堂反馈，可只用一份。';
    $('#feedback-internal').focus();
    return;
  }
  for (const field of ['internal', 'family']) {
    if (input[field].length > 6000) {
      status.textContent = (field === 'internal' ? '内部群' : '学生群') + '反馈超过 6000 字，请去掉重复内容后重新识别。';
      $('#feedback-' + field).focus();
      return;
    }
  }
  const previousNotes = $('#teacher-notes').value;
  if (previousNotes.trim() && !window.confirm('识别结果将替换当前核对记录。是否继续？')) return;
  const button = $('#review-feedback');
  // 返回识别结果会折叠原始反馈，等待期间避免在将被折叠的区域打开模态编辑器。
  const expandButtons = document.querySelectorAll('#report-form .writing-expand');
  expandButtons.forEach(control => { control.disabled = true; });
  button.disabled = true;
  status.classList.remove('error', 'workflow-error');
  status.textContent = '正在整理反馈…';
  $('#manual-feedback').disabled = true;
  try {
    const result = await requestReportJson('/api/review-feedback', input);
    if (revision !== feedbackRevision || key !== JSON.stringify(feedbackInputs()) || previousNotes !== $('#teacher-notes').value) {
      status.textContent = '填写内容已变动，请重新识别。';
      return;
    }
    if (typeof result.notes !== 'string' || !result.notes.trim() || !Array.isArray(result.schoolExams ?? [])) throw new Error('EMPTY_MODEL_OUTPUT');
    $('#teacher-notes').value = result.notes;
    const existingExams = new Set(schoolExams().map(exam => JSON.stringify(exam)));
    for (const exam of result.schoolExams || []) {
      const key = JSON.stringify(Object.fromEntries(schoolExamFields.map(([field])=>[field,String(exam[field] ?? '')])));
      if (!existingExams.has(key)) { addSchoolExam(exam); existingExams.add(key); }
    }
    reviewedFeedbackKey = key;
    $('#group-feedback').open = false;
    if (result.schoolExams?.length) $('#school-exams').closest('details').open = true;
    const planning = applyFeedbackPlanning(result);
    status.textContent = ['已识别反馈，请核对课堂记录。', planning, ...(result.missing || [])].join(' ');
    scheduleFormDraftSave();
    $('#teacher-notes').focus({ preventScroll: true });
    revealFormField($('#teacher-notes'));
  } catch (error) {
    showWorkflowError(status, error, 'feedback');
  } finally {
    $('#manual-feedback').disabled = false;
    button.disabled = false;
    expandButtons.forEach(control => { control.disabled = Boolean(activeGenerationSource); });
  }
});

$('#report-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (activeGenerationSource) return;
  const button = $('#generate-report');
  const notice = $('#generation-notice');
  const feedback = feedbackInputs();
  if (needsFeedbackReview(feedback)) {
    $('#feedback-review-status').textContent = '反馈尚未识别或已改动。请选择“识别反馈”，或点击“手动填写”跳过识别。';
    $('#group-feedback').open = true;
    revealFormField($('#review-feedback'));
    $('#review-feedback').focus();
    return;
  }
  showFormModule('review');
  if (!validateGenerationInputs()) return;
  if (!await openGenerationChecklist()) return;
  const generationSource = planningSource;
  const generationInput = {
    source: generationSource,
    subjectCode: currentSubjectCode,
    formData: collectFormData(generationSource),
  };
  const nextInput = normalizeGenerationInput({ ...generationInput.formData, subjectCode: generationInput.subjectCode, source: generationSource });
  const forceNewPlan = generationSource === 'ai' && !$('#regeneration-options').classList.contains('hidden')
    && $('[name="regeneration-plan-mode"]:checked')?.value === 'replace';
  const examsChanged = JSON.stringify(schoolExamsFromNotes(reportGenerationBaseline?.teacherNotes)) !== JSON.stringify(schoolExamsFromNotes(nextInput.teacherNotes));
  let action = getGenerationAction(reportGenerationBaseline, nextInput, { forceNewPlan:forceNewPlan || (generationSource === 'ai' && examsChanged) });
  if (generationSource === 'upload' && !sameCoursePlan(currentReportData?.coursePlan, generationInput.formData.lockedCoursePlan)) action = 'new-plan';
  if (action === 'reuse' && currentReportData && !isQuickPreview) {
    const conclusion = $('#parent-conclusion').value.trim();
    const conclusionChanged = conclusion && conclusion !== currentReportData.overview;
    if (conclusionChanged) currentReportData.overview = conclusion;
    editingReportSource = false;
    changeView('report');
    setReportDisplayMode('workspace');
    renderReport(currentReportData);
    if (conclusionChanged) await saveReport({ automatic: true });
    else document.querySelector('#report-view .eyebrow').textContent = '输入未变化 · 已保留当前报告与人工修改';
    return;
  }
  if (action === 'summary-only' && generationSource === 'ai' && currentReportData && !isQuickPreview) {
    generationInput.preserveCoursePlan = cloneCoursePlan(currentReportData.coursePlan);
  }
  setGenerationControlsLocked(true, generationSource);
  button.disabled = true;
  notice.classList.remove('error', 'workflow-error');
  notice.textContent = '';
  showGenerationProgress('正在准备报告', generationSource === 'upload'
    ? '使用已确认的课程规划，整理试听反馈。'
    : '正在检查是否已有相同的报告。');
  try {
    if (!forceNewPlan && !generationInput.preserveCoursePlan && !editingReportSource && !$('#parent-conclusion').value.trim()) {
      let existing = {};
      try {
        existing = await requestGeneratedJson('/api/reports/reuse', {
          ...nextInput,
          ...(generationSource === 'upload' ? { lockedCoursePlan: generationInput.formData.lockedCoursePlan } : {}),
        });
      } catch (error) {
        if ([401, 403].includes(error.status) || ['UNAUTHORIZED', 'FORBIDDEN'].includes(error.message)) throw error;
        console.warn('report-reuse-check-unavailable', requestFailureMetadata(error, 'reuse-check'));
        showGenerationProgress('正在生成新报告', '暂时无法检查历史结果，继续使用本次填写的信息。');
      }
      if (existing.id) {
        try {
          await openHistoricalReport(existing.id);
          pendingRegenerationReportId = null;
          document.querySelector('#report-view .eyebrow').textContent = '输入未变化 · 已打开之前保存的报告';
          return;
        } catch (error) {
          if (!error.requestPath?.startsWith('/api/reports?') || [401, 403].includes(error.status)) throw error;
          console.warn('report-reuse-open-unavailable', requestFailureMetadata(error, 'reuse-open'));
          showGenerationProgress('正在生成新报告', '暂时无法读取历史报告，继续使用本次填写的信息。');
        }
      }
    }
    if (generationInput.preserveCoursePlan) showGenerationProgress('正在更新试听总结', '沿用当前课程规划。');
    const report = await generateAiReport(generationInput);
    showGenerationProgress('正在排版并保存报告', '排版完成后将打开报告工作台。');
    try {
      await presentGeneratedReport(report, generationSource, notice, generationInput);
    } catch (error) {
      error.generationStage = 'render';
      throw error;
    }
  } catch (error) {
    displayGenerationFailure(notice, error, generationInput);
  } finally {
    setGenerationControlsLocked(false);
    button.disabled = false;
    button.textContent = editingReportSource ? '更新报告' : '生成报告';
  }
});
document.querySelectorAll('[data-scenario-sample]').forEach((button) => button.addEventListener('click', () => {
  if ($('#teacher-notes').value.trim() && !window.confirm('载入样例将替换课堂记录和辅导场景，是否继续？')) return;
  const scenario = resolvePlanningScenario(button.dataset.scenarioSample);
  manualPlanningFields.add('scenario');
  $('#planning-scenario').value = scenario;
  $('#teacher-notes').value = getPlanningScenarioSample(scenario, currentSubjectCode);
  scheduleFormDraftSave();
}));
$('#subject-search').addEventListener('focus', (event) => {
  event.target.select();
  renderSubjectOptions(subjectSelectionConfirmed ? '' : event.target.value);
  openSubjectOptions();
});
$('#subject-combobox').addEventListener('click', (event) => {
  if (event.target.closest('[data-subject-code]')) return;
  if (event.target.closest('#subject-toggle')) return;
  renderSubjectOptions(subjectSelectionConfirmed ? '' : $('#subject-search').value);
  openSubjectOptions();
});
$('#subject-search').addEventListener('input', (event) => {
  subjectSelectionConfirmed = false;
  event.target.setCustomValidity('');
  renderSubjectOptions(event.target.value);
  openSubjectOptions();
});
$('#subject-search').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    subjectSelectionConfirmed = true;
    event.target.value = getSubjectShortName(currentSubjectCode);
    event.target.setCustomValidity('');
    closeSubjectOptions();
    event.target.blur();
    return;
  }
  if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return;
  event.preventDefault();
  openSubjectOptions();
  if (event.key === 'ArrowDown' && visibleSubjectCodes.length > 0) activeSubjectOptionIndex = (activeSubjectOptionIndex + 1) % visibleSubjectCodes.length;
  if (event.key === 'ArrowUp' && visibleSubjectCodes.length > 0) activeSubjectOptionIndex = (activeSubjectOptionIndex - 1 + visibleSubjectCodes.length) % visibleSubjectCodes.length;
  if (event.key === 'Enter' && visibleSubjectCodes[activeSubjectOptionIndex]) {
    chooseSubject(visibleSubjectCodes[activeSubjectOptionIndex]);
    return;
  }
  updateActiveSubjectOption();
  document.querySelector(`[data-subject-code="${visibleSubjectCodes[activeSubjectOptionIndex]}"]`)?.scrollIntoView({ block: 'nearest' });
});
$('#subject-toggle').addEventListener('click', () => {
  if ($('#subject-options').classList.contains('hidden')) {
    renderSubjectOptions(subjectSelectionConfirmed ? '' : $('#subject-search').value);
    openSubjectOptions();
    $('#subject-search').focus();
  } else {
    closeSubjectOptions();
  }
});
$('#subject-options').addEventListener('mousedown', (event) => event.preventDefault());
$('#subject-options').addEventListener('click', (event) => {
  const option = event.target.closest('[data-subject-code]');
  if (option) chooseSubject(option.dataset.subjectCode);
});
document.addEventListener('click', (event) => {
  if (!event.target.closest('#subject-combobox')) closeSubjectOptions();
});
$('#subject-select').addEventListener('change', onSubjectChange);
$('#subject-select').addEventListener('change', () => {
  if (planningSource !== 'upload') return;
  uploadedCoursePlan = null;
  uploadedCoursePlanConfirmed = false;
  $('#course-plan-upload-review').classList.add('hidden');
  $('#course-plan-upload-review').innerHTML = '';
  $('#course-plan-upload-status').className = 'course-plan-upload-status';
  $('#course-plan-upload-status').textContent = '科目已改变，请重新解析课程规划。';
  setPlanningSource('upload');
});
$('#current-score').addEventListener('input', (event) => event.target.setCustomValidity(''));
$('#target-score').addEventListener('input', (event) => event.target.setCustomValidity(''));
$('#total-hours').addEventListener('input', updateSatMathHoursSummary);
$('#language-test-type').addEventListener('change', updateLanguageAssessmentFields);
$('#language-score-scale').addEventListener('change', updateLanguageAssessmentFields);
$('#language-overall-score').addEventListener('input', (event) => event.target.setCustomValidity(''));
$('#language-reading-score').addEventListener('input', (event) => event.target.setCustomValidity(''));
$('#sat-math-hours-grid').addEventListener('input', (event) => {
  event.target.setCustomValidity('');
  updateSatMathHoursSummary();
});
$('#planning-focus-options').addEventListener('change', updatePlanningFocusState);
document.querySelectorAll('[name="planning-source"]').forEach((input) => input.addEventListener('change', (event) => {
  if (activeGenerationSource) {
    setPlanningSource(activeGenerationSource);
    return;
  }
  switchPlanningSource(event.target.value);
}));
$('#report-form').addEventListener('input', scheduleFormDraftSave);
$('#report-form').addEventListener('change', scheduleFormDraftSave);
$('#course-plan-file').addEventListener('click', event => {
  if (!validateUploadFeedback()) event.preventDefault();
});
$('#course-plan-file').addEventListener('change', (event) => selectCoursePlanFile(event.target.files[0]));
['dragenter', 'dragover'].forEach((eventName) => $('#course-plan-dropzone').addEventListener(eventName, (event) => {
  event.preventDefault();
  $('#course-plan-dropzone').classList.add('is-dragging');
}));
$('#course-plan-dropzone').addEventListener('dragleave', (event) => {
  if (!$('#course-plan-dropzone').contains(event.relatedTarget)) $('#course-plan-dropzone').classList.remove('is-dragging');
});
$('#course-plan-dropzone').addEventListener('drop', (event) => {
  event.preventDefault();
  $('#course-plan-dropzone').classList.remove('is-dragging');
  selectCoursePlanFile(event.dataTransfer.files[0]);
});
$('#course-plan-upload-review').addEventListener('input', () => {
  if (!uploadedCoursePlanConfirmed) return;
  uploadedCoursePlanConfirmed = false;
  uploadedCoursePlan = null;
  $('#course-plan-upload-status').className = 'course-plan-upload-status';
  $('#course-plan-upload-status').textContent = '规划内容已修改，请重新确认。';
  setPlanningSource('upload');
});
$('#course-plan-upload-review').addEventListener('click', async (event) => {
  if (event.target.dataset.uploadAction === 'reselect') {
    coursePlanParseVersion += 1;
    selectedCoursePlanFile = null;
    $('#course-plan-file').value = '';
    $('#course-plan-upload-panel').classList.remove('is-reviewing');
    $('#course-plan-upload-review').classList.add('hidden');
    $('#course-plan-file').click();
    return;
  }
  if (event.target.dataset.uploadAction !== 'confirm') return;
  try {
    confirmUploadedCoursePlan(collectUploadedCoursePlan());
  } catch (error) {
    $('#course-plan-upload-status').className = 'course-plan-upload-status error';
    $('#course-plan-upload-status').textContent = /^第 \d+ 阶段|^请重新上传含有|^课程规划须为/.test(error.message) ? error.message : '未能确认课程规划，请检查各阶段名称、课程主题和时长后重新确认。';
  }
});
$('#generation-checklist-modal').addEventListener('click', (event) => {
  if (event.target.dataset.checklistAction === 'edit') closeGenerationChecklist(false);
  if (event.target.dataset.checklistAction === 'confirm') closeGenerationChecklist(true);
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && generationChecklistResolver) closeGenerationChecklist(false);
});
document.querySelectorAll('.nav-item').forEach((item) => item.addEventListener('click', () => {
  pendingRegenerationReportId = null;
  changeView(item.dataset.view);
  if (item.dataset.view === 'history') loadHistoryReports();
}));
$('#history-list').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-history-id]');
  if (!button) return;
  button.disabled = true;
  button.textContent = '正在打开…';
  try {
    await openHistoricalReport(button.dataset.historyId);
  } catch (error) {
    button.disabled = false;
    button.textContent = '重试打开';
    let notice = $('#history-open-error');
    if (!notice) {
      notice = document.createElement('div');
      notice.id = 'history-open-error';
      $('#history-list').prepend(notice);
    }
    showWorkflowError(notice, error, 'history');
  }
});
$('#back-edit').addEventListener('click', () => {
  if (isQuickPreview) {
    isQuickPreview = false;
    changeView('new');
    return;
  }
  setReportDisplayMode('workspace', { resetEditors: false });
  window.scrollTo({ top: 0 });
});
async function prepareSourceEdit() {
  if (reportAutoSaveTimer) {
    clearTimeout(reportAutoSaveTimer);
    reportAutoSaveTimer = null;
    if (!await saveReport({ automatic: true })) return;
  }
  pendingRegenerationReportId = currentReportId;
  reportGenerationBaseline = currentReportData?.generationInput || normalizeGenerationInput({
    ...collectFormData(),
    subjectCode: currentSubjectCode,
    source: currentReportData?.planningContext?.source,
  });
  reportGenerationBaseline = {
    ...reportGenerationBaseline,
    totalHours: Number(currentReportData.coursePlan.totalHours),
    lessonCount: currentReportData.coursePlan.stages.reduce((total, stage) => total + stage.lessons.length, 0),
  };
  $('[name="regeneration-plan-mode"][value="preserve"]').checked = true;
  editingReportSource = true;
  clearTimeout(formDraftSaveTimer);
  $('#parent-conclusion').value = currentReportData.overview || '';
  showFormModule('feedback');
  const reportSource = currentReportData?.planningContext?.source === 'upload' ? 'upload' : 'ai';
  if (reportSource === 'upload') {
    uploadedCoursePlan = cloneCoursePlan(currentReportData.coursePlan);
    uploadedCoursePlanConfirmed = true;
  }
  setPlanningSource(reportSource);
  if (reportSource === 'upload' && uploadedCoursePlanConfirmed) {
    const lessonCount = uploadedCoursePlan.stages.reduce((total, stage) => total + stage.lessons.length, 0);
    $('#course-plan-upload-status').className = 'course-plan-upload-status success';
    $('#course-plan-upload-status').textContent = `当前报告的课程规划已锁定：${lessonCount} 节，共 ${uploadedCoursePlan.totalHours} 小时。修改试听反馈后可直接重新生成。`;
  }
  $('#generation-notice').classList.remove('error');
  $('#generation-notice').innerHTML = currentReportId
    ? '<strong>重新生成当前报告：</strong>修改下方原始信息后再次生成，系统将更新当前历史报告，不会新增重复记录。'
    : '<strong>重新生成当前报告：</strong>修改下方原始信息后再次生成；生成成功后将保存为一条历史报告。';
  $('#generate-report').textContent = '更新报告';
  return true;
}
function cancelSourceEdit(snapshot) {
  const originalPlan = currentReportData?.coursePlan;
  applySavedFormData(snapshot);
  if (snapshot.planningSource === 'upload' && originalPlan) {
    uploadedCoursePlan = cloneCoursePlan(originalPlan);
    uploadedCoursePlanConfirmed = true;
    setPlanningSource('upload');
  }
  editingReportSource = false;
  pendingRegenerationReportId = null;
}

function getCoursePlanForEditing() {
  return {
    plan: cloneCoursePlan(currentReportData.coursePlan),
    original: originalAiCoursePlan ? cloneCoursePlan(originalAiCoursePlan) : null,
    uploaded: currentReportData.planningContext?.source === 'upload',
  };
}

function commitCoursePlanFromPaper(plan) {
  draftCoursePlan = cloneCoursePlan(plan);
  syncWorkspaceCoursePlan();
  setReportDisplayMode('layout');
}
$('#save-report').addEventListener('click', saveReport);
$('#quick-preview-report').addEventListener('click', () => {
  try {
    openQuickPreview();
  } catch {
    showWorkflowError($('#generation-notice'), new Error('QUICK_PREVIEW_FAILED'), 'preview');
  }
});
function switchReportImageSources(mode) {
  const sourceKey = mode === 'print' ? 'printSrc' : 'screenSrc';
  const typeKey = mode === 'print' ? 'printType' : 'screenType';
  document.querySelectorAll('#parent-report [data-print-src]').forEach(element => {
    if (element.closest('.ap-only') && !element.closest('.ap-report')) return;
    if (element.tagName === 'SOURCE') {
      element.srcset = element.dataset[sourceKey];
      element.type = element.dataset[typeKey];
    } else {
      element.src = element.dataset[sourceKey];
    }
  });
}

async function waitForReportImages() {
  const report = $('#parent-report');
  const isAp = report.classList.contains('ap-report');
  const images = [...report.querySelectorAll('img')].filter((image) => isAp || !image.closest('.ap-only'));
  const results = await Promise.allSettled(images.map((image) => waitForPrintImage(image, () => {
    $('#print-report').textContent = '正在重试加载图片…';
  })));
  const failure = results.find((result) => result.status === 'rejected');
  if (failure) throw failure.reason;
}

function renderParentReading() {
  const reading = $('#parent-reading');
  const sheets = getVisibleReportPages($('#parent-report')).map(sheet => sheet.cloneNode(true));
  for (const sheet of sheets) sheet.classList.remove('ap-only');
  reading.replaceChildren(...sheets);
  reading.querySelectorAll('[id]').forEach(element => { element.id = `reading-${element.id}`; });
  reading.querySelectorAll('a[href^="#"]').forEach(link => {
    link.setAttribute('href', `#reading-${link.getAttribute('href').slice(1)}`);
  });
}

const layoutPlanFieldRules = {
  title: { label: '阶段名称', maximum: 100, required: true },
  description: { label: '阶段说明', maximum: 300 },
  theme: { label: '课次主题', maximum: 120, required: true },
  content: { label: '授课内容', maximum: 4000 },
  goal: { label: '当课目标', maximum: 180 },
  difficulty: { label: '重难点', maximum: 180 },
  task: { label: '阶段测任务与评分依据', maximum: 120, required: true },
  examValue: { label: '对考试有什么用', maximum: 100, required: false },
  objective: { label: '阶段目标', maximum: 100, required: true },
  target: { label: '计划达标线', maximum: 100, required: true },
  adjustment: { label: '未达标时怎么调整', maximum: 120, required: true },
};
const layoutListFieldRules = {
  outcomes: { label: '本节课收获', maximum: 120, required: true },
  priorityAreas: { label: '后续优先提升', maximum: 80, required: true },
};
let activeLayoutEdit = null;
let editingReportSource = false;

function getLayoutField(path) {
  const [scope, ...parts] = path.split('.');
  const key = parts.at(-1);
  if (scope === 'student') {
    if (key === 'goal') return { label: '学习目标', maximum: 100, control: $('#learning-goal') };
    return key === 'name'
      ? { label: '学生姓名', maximum: 30, required: true, control: $('#student-name') }
      : { label: '目标分数', maximum: 10, control: $('#target-score') };
  }
  if (scope === 'summary') {
    const field = parts.length === 1
      ? { ...SUMMARY_FIELD_RULES[key], required: true } : layoutListFieldRules[parts[0]];
    return { ...field, parts };
  }
  const rules = layoutPlanFieldRules[key];
  const required = rules.required || (parts[1] === 'lessons' && currentReportData.planningContext?.source !== 'upload');
  return { ...rules, required, parts: ['coursePlan', 'stages', ...parts] };
}

function configureLayoutFields(enabled) {
  document.querySelectorAll('#parent-report [data-layout-path]').forEach((element) => {
    if (enabled) {
      element.tabIndex = 0;
      element.setAttribute('role', 'button');
      element.setAttribute('aria-label', `编辑${getLayoutField(element.dataset.layoutPath).label}`);
    } else {
      ['tabindex', 'role', 'aria-label'].forEach((attribute) => element.removeAttribute(attribute));
    }
  });
}

function findLayoutFieldTarget(report, parts) {
  return parts.slice(0, -1).reduce((target, part) => target[part], report);
}

const layoutEditDialog = $('#layout-edit-dialog');
const compactLayoutEditor = window.matchMedia('(max-width: 720px)');
const reportFrame = window.frameElement;
const editorViewport = reportFrame ? window.parent.visualViewport : window.visualViewport;

function positionLayoutEditor() {
  if (!layoutEditDialog.open || !activeLayoutEdit?.anchor) return;
  const anchor = activeLayoutEdit.anchor.getBoundingClientRect();
  const frame = reportFrame?.getBoundingClientRect();
  const viewportLeft = editorViewport ? editorViewport.offsetLeft - (frame?.left || 0) : 0;
  const viewportTop = editorViewport ? editorViewport.offsetTop - (frame?.top || 0) : 0;
  const left = Math.max(0, viewportLeft);
  const top = Math.max(0, viewportTop);
  const right = Math.min(innerWidth, viewportLeft + (editorViewport?.width || innerWidth));
  const bottom = Math.min(innerHeight, viewportTop + (editorViewport?.height || innerHeight));
  const inset = 12;
  layoutEditDialog.style.setProperty('--editor-width', `${Math.max(0, right - left - inset * 2)}px`);
  layoutEditDialog.style.setProperty('--editor-height', `${Math.max(0, bottom - top - inset * 2)}px`);
  const width = layoutEditDialog.offsetWidth;
  const x = compactLayoutEditor.matches ? (left + right - width) / 2 : anchor.left;
  const y = compactLayoutEditor.matches ? top + inset : anchor.bottom + 8;
  layoutEditDialog.style.left = `${Math.max(left + inset, Math.min(x, right - width - inset))}px`;
  layoutEditDialog.style.top = `${Math.max(top + inset, Math.min(y, bottom - layoutEditDialog.offsetHeight - inset))}px`;
}

function stopTrackingLayoutViewport() {
  editorViewport?.removeEventListener('resize', positionLayoutEditor);
  editorViewport?.removeEventListener('scroll', positionLayoutEditor);
  window.removeEventListener('resize', positionLayoutEditor);
}

function openLayoutEdit(anchor) {
  if (layoutEditDialog.open) return;
  const path = anchor.dataset.layoutPath;
  const field = getLayoutField(path);
  const input = $('#layout-edit-value');
  const value = field.control?.value ?? findLayoutFieldTarget(currentReportData, field.parts)[field.parts.at(-1)];
  activeLayoutEdit = { anchor, field, path, previousTop: anchor.getBoundingClientRect().top };
  $('#layout-edit-title').textContent = field.label;
  $('#layout-edit-error').hidden = true;
  input.value = value || '';
  if (path === 'student.target') input.placeholder = '留空不显示目标分数';
  else input.removeAttribute('placeholder');
  anchor.classList.add('layout-edit-selected');
  document.body.classList.add('layout-edit-open');
  layoutEditDialog.showModal();
  editorViewport?.addEventListener('resize', positionLayoutEditor);
  editorViewport?.addEventListener('scroll', positionLayoutEditor);
  window.addEventListener('resize', positionLayoutEditor);
  positionLayoutEditor();
  input.focus({ preventScroll: true });
  if (compactLayoutEditor.matches) input.setSelectionRange(input.value.length, input.value.length);
  else input.select();
}

$('#parent-report').addEventListener('click', (event) => {
  const anchor = event.target.closest('[data-layout-path]');
  if (anchor && $('#parent-report').classList.contains('layout-edit-mode')) openLayoutEdit(anchor);
});
$('#parent-report').addEventListener('keydown', (event) => {
  const anchor = event.target.closest('[data-layout-path]');
  if (anchor && $('#parent-report').classList.contains('layout-edit-mode') && ['Enter', ' '].includes(event.key)) {
    event.preventDefault();
    openLayoutEdit(anchor);
  }
});
$('#layout-edit-cancel').addEventListener('click', () => $('#layout-edit-dialog').close());
layoutEditDialog.addEventListener('close', () => {
  stopTrackingLayoutViewport();
  const edit = activeLayoutEdit;
  activeLayoutEdit = null;
  document.body.classList.remove('layout-edit-open');
  if (!edit?.anchor) return;
  edit.anchor.classList.remove('layout-edit-selected');
  edit.anchor.focus({ preventScroll: true });
  window.scrollBy({ top: edit.anchor.getBoundingClientRect().top - edit.previousTop, behavior: 'instant' });
});
$('#layout-edit-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const { anchor, field, path } = activeLayoutEdit;
  const value = $('#layout-edit-value').value.trim();
  const errorText = $('#layout-edit-error');
  let error = value.length > field.maximum ? `${field.label}最多 ${field.maximum} 字。` : '';
  if (field.required && !value) error = `请填写${field.label}。`;
  if (!error && path === 'student.target' && value) {
    const validation = validateSubjectScores(currentSubjectCode, $('#current-score').value, value);
    error = validation.errors.find((item) => item.path === 'targetScore')?.message || '';
  }
  if (error) {
    errorText.textContent = error;
    errorText.hidden = false;
    positionLayoutEditor();
    return;
  }

  const selector = `#parent-report [data-layout-path="${path}"]`;
  const position = [...document.querySelectorAll(selector)].indexOf(anchor);
  const previousReport = currentReportData;
  const previousValue = field.control?.value;
  if (field.control) {
    field.control.value = value;
    if (currentReportData.generationInput) {
      const key = { 'student.goal': 'learningGoal', 'student.target': 'targetScore', 'student.name': 'studentName' }[path];
      currentReportData = { ...currentReportData, generationInput: { ...currentReportData.generationInput, [key]: value } };
    }
  } else {
    const nextReport = structuredClone(currentReportData);
    findLayoutFieldTarget(nextReport, field.parts)[field.parts.at(-1)] = value;
    currentReportData = nextReport;
  }
  try {
    renderReport(currentReportData);
    configureLayoutFields(true);
    initializeWorkspaceEditors();
  } catch {
    currentReportData = previousReport;
    if (field.control) field.control.value = previousValue;
    renderReport(currentReportData);
    configureLayoutFields(true);
    activeLayoutEdit.anchor = document.querySelectorAll(selector)[position] || $(selector);
    errorText.textContent = '修改后的报告暂时无法排版，请缩短文字后重试。';
    errorText.hidden = false;
    return;
  }

  const updated = document.querySelectorAll(selector)[position] || $(selector);
  activeLayoutEdit.anchor = updated;
  $('#layout-edit-dialog').close();
  document.querySelector('#report-view .eyebrow').textContent = '版面已编辑 · 未云端保存';
  scheduleReportAutoSave();
});

let teacherReportModule = 'summary';

function selectReportModule(module) {
  document.querySelectorAll('[data-report-tab]').forEach((button) => {
    if (button.dataset.reportTab === module) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
}

function setReportDisplayMode(mode, { resetEditors = true } = {}) {
  const isPreview = mode !== 'workspace';
  const isReading = mode === 'reading';
  const isLayout = mode === 'layout' && !isQuickPreview;
  const isUploadedPlan = currentReportData?.planningContext?.source === 'upload';
  $('#parent-report').classList.toggle('layout-edit-mode', isLayout);
  $('#parent-report').classList.toggle('paper-readonly', mode === 'preview');
  document.body.classList.toggle('editing-report-a4', isLayout || mode === 'preview');
  if (isPreview && currentReportData) renderReport(currentReportData);
  configureLayoutFields(isLayout);
  if (!isPreview && currentReportData && resetEditors) initializeWorkspaceEditors();
  if (isUploadedPlan) teacherReportModule = 'plan';
  $('[data-report-tab="summary"]').hidden = Boolean(isUploadedPlan) || isQuickPreview;
  $('[data-report-tab="plan"]').hidden = isQuickPreview;
  $('[data-report-tab="sales"]').hidden = isQuickPreview;
  $('[data-report-tab="layout"]').hidden = isQuickPreview;
  selectReportModule(isLayout ? 'layout' : isPreview ? 'parent' : teacherReportModule);
  $('#sales-card').classList.add('hidden');
  $('#report-mode-banner').classList.toggle('hidden', !isPreview);
  $('#print-report').classList.toggle('hidden', isQuickPreview);
  $('#back-edit').classList.toggle('hidden', !isPreview);
  $('#parent-report').classList.toggle('teacher-workspace-mode', !isPreview);
  $('#parent-report').classList.toggle('parent-preview-mode', isPreview);
  $('#parent-report').classList.toggle('hidden', !isPreview || isReading);
  $('#parent-reading').classList.toggle('hidden', !isReading);
  $('#parent-reading').dataset.active = String(isReading);
  if (isReading) renderParentReading();
  $('#teacher-workspace-editor').classList.toggle('hidden', isPreview);
  $('#summary-editor-modal').classList.toggle('hidden', isPreview || teacherReportModule !== 'summary');
  $('#course-plan-modal').classList.toggle('hidden', isPreview || teacherReportModule !== 'plan');
  $('#report-mode-banner').classList.toggle('preview-mode', isPreview);
  $('#report-mode-banner').innerHTML = isLayout
    ? '<div><strong>在 A4 版面上编辑</strong><span>点击带下划线的文字。应用修改后，报告按 PDF 页宽重新排版。</span></div><div class="layout-jumps"><button type="button" class="secondary-btn" data-layout-jump="summary">跳到试听总结</button><button type="button" class="secondary-btn" data-layout-jump="plan">跳到课程规划</button></div>'
    : isReading
    ? '<div><strong>家长版阅读预览</strong></div><button type="button" class="secondary-btn" data-preview-mode="preview">查看完整排版</button>'
    : isPreview
    ? '<div><strong>家长版预览</strong><span>与导出的 PDF 内容一致。</span></div><button type="button" class="secondary-btn" data-preview-mode="reading">返回阅读预览</button>'
    : isUploadedPlan
      ? '<div><strong>课程规划调整</strong><span>请核对阶段主题和阶段测重点。</span></div><span class="report-mode-status">可编辑</span>'
      : '<div><strong>老师工作台</strong><span>请核对试听反馈与阶段规划。</span></div><span class="report-mode-status">待老师核对</span>';
  $('#preview-report').textContent = isPreview ? '返回老师工作台' : '预览家长版';
  $('#preview-report').setAttribute('aria-pressed', String(isPreview));
}

$('#report-mode-banner').addEventListener('click', (event) => {
  const jump = event.target.closest('[data-layout-jump]')?.dataset.layoutJump;
  if (jump) {
    $(jump === 'summary' ? '.summary-page' : '.reference-plan-page')?.scrollIntoView({ block: 'start' });
    return;
  }
  const mode = event.target.closest('[data-preview-mode]')?.dataset.previewMode;
  if (!mode) return;
  try {
    setReportDisplayMode(mode);
    $('#report-mode-banner [data-preview-mode]')?.focus();
  } catch (error) {
    error.generationStage = 'render';
    showWorkflowError($('#report-operation-notice'), error, 'generate');
  }
});

$('#preview-report').addEventListener('click', () => {
  const isPreview = $('#parent-report').classList.contains('parent-preview-mode');
  try {
    setReportDisplayMode(isPreview ? 'workspace' : 'reading');
    $('#report-operation-notice').classList.add('hidden');
    $('#report-mode-banner').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    error.generationStage = 'render';
    showWorkflowError($('#report-operation-notice'), error, 'generate');
  }
});

$('#print-report').addEventListener('click', async () => {
  const printButton = $('#print-report');
  const previousButtonText = printButton.textContent;
  const previousMode = $('#parent-report').classList.contains('layout-edit-mode') ? 'layout'
    : !$('#parent-reading').classList.contains('hidden') ? 'reading'
    : $('#parent-report').classList.contains('parent-preview-mode') ? 'preview' : 'workspace';
  let restored = false;
  const restorePrintState = () => {
    if (restored) return;
    restored = true;
    try {
      switchReportImageSources('screen');
      setReportDisplayMode(previousMode, { resetEditors: false });
    } catch {
      $('#parent-report').classList.add('hidden');
      $('#teacher-workspace-editor').classList.remove('hidden');
    } finally {
      printButton.disabled = false;
      printButton.textContent = previousButtonText;
    }
  };
  printButton.disabled = true;
  printButton.textContent = '正在准备 PDF…';
  try {
    $('#report-operation-notice').classList.add('hidden');
    setReportDisplayMode('preview');
    switchReportImageSources('print');
    await waitForReportImages();
    window.addEventListener('afterprint', restorePrintState, { once: true });
    window.print();
  } catch (error) {
    restorePrintState();
    showWorkflowError($('#report-operation-notice'), error, 'export');
  }
});
$('#edit-summary').addEventListener('click', openSummaryEditor);
$('#summary-editor-content').addEventListener('input', (event) => {
  if (event.target.dataset.summaryPath) setSummaryDraftValue(event.target.dataset.summaryPath, event.target.value);
});
$('#summary-editor-modal').addEventListener('click', (event) => {
  const action = event.target.dataset.summaryAction;
  const field = event.target.dataset.summaryField;
  if (action === 'add') {
    draftSummary[field].push('');
    syncWorkspaceSummary();
    renderSummaryEditor();
    $(`[data-summary-path="${field}.${draftSummary[field].length - 1}"]`)?.focus();
  }
  if (action === 'delete') {
    draftSummary[field].splice(Number(event.target.dataset.summaryIndex), 1);
    syncWorkspaceSummary();
    renderSummaryEditor();
  }
  if (action === 'cancel') cancelSummaryEditor();
  if (action === 'apply') applySummaryEdits();
});
$('#edit-course-plan').addEventListener('click', openPlanEditor);
$('#plan-editor-content').addEventListener('input', (event) => {
  if (event.target.dataset.path) setDraftValue(event.target.dataset.path, event.target.value);
});
$('#plan-editor-content').addEventListener('click', (event) => {
  const action = event.target.closest('[data-stage-action]');
  if (!action) return;
  const stageIndex = Number(action.dataset.stageIndex);
  const stage = draftCoursePlan.stages[stageIndex];
  if (action.dataset.stageAction === 'collapse') {
    const wasCollapsed = collapsedStages.has(stage);
    collapsedStages = new WeakSet(draftCoursePlan.stages.filter((item) => !wasCollapsed || item !== stage));
    renderPlanEditor();
    $(`[data-stage-editor="${stageIndex}"] [data-stage-action="collapse"]`)?.focus();
    return;
  }
  const target = stageIndex + (action.dataset.stageAction === 'up' ? -1 : 1);
  draftCoursePlan.stages = moveItem(draftCoursePlan.stages, stageIndex, target);
  markEditorDirty();
  renderPlanEditor();
  $(`[data-stage-editor="${target}"]`)?.focus();
});
$('#workspace-stage-shortcuts').addEventListener('click', (event) => {
  const stageIndex = Number(event.target.dataset.workspaceStage);
  if (!Number.isInteger(stageIndex) || !draftCoursePlan?.stages?.[stageIndex]) return;
  collapsedStages = new WeakSet(draftCoursePlan.stages.filter((_, index) => index !== stageIndex));
  renderPlanEditor();
  $(`[data-stage-editor="${stageIndex}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});
window.addEventListener('beforeunload', (event) => {
  if (!isCoursePlanDirty() && !isSummaryEditorDirty()) return;
  event.preventDefault();
  event.returnValue = '';
});
$('#course-plan-modal').addEventListener('click', (event) => {
  const action = event.target.dataset.editorAction;
  if (action === 'cancel') cancelPlanEditor();
  if (action === 'apply') applyCoursePlan();
  if (action === 'restore') restoreOriginalCoursePlan();
});
$('.report-module-nav').addEventListener('click', (event) => {
  const module = event.target.closest('[data-report-tab]')?.dataset.reportTab;
  if (!module || module === $('[data-report-tab][aria-current]')?.dataset.reportTab) return;
  try {
    if (module === 'parent' || module === 'layout') {
      setReportDisplayMode(module === 'layout' ? 'layout' : 'reading', { resetEditors: false });
    } else if (module === 'sales') {
      $('#parent-report').classList.remove('layout-edit-mode');
      document.body.classList.remove('editing-report-a4');
      selectReportModule(module);
      ['#parent-report', '#parent-reading', '#teacher-workspace-editor', '#report-mode-banner'].forEach((selector) => $(selector).classList.add('hidden'));
      $('#sales-card').classList.remove('hidden');
      $('#print-report').classList.add('hidden');
      $('#back-edit').classList.add('hidden');
    } else {
      teacherReportModule = module;
      setReportDisplayMode('workspace', { resetEditors: false });
    }
    if (module === 'layout') $('.summary-page')?.scrollIntoView({ block: 'start' });
    else window.scrollTo({ top: 0 });
  } catch (error) {
    error.generationStage = 'render';
    showWorkflowError($('#report-operation-notice'), error, 'generate');
  }
});
$('#copy-script').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('#sales-script').textContent);
    $('#copy-script').textContent = '已复制';
    setTimeout(() => { $('#copy-script').textContent = '复制话术'; }, 1200);
  } catch {
    showWorkflowError($('#report-operation-notice'), new Error('COPY_FAILED'), 'copy');
  }
});
document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-workflow-action]');
  if (!button) return;
  const action = button.dataset.workflowAction;
  const notice = button.closest('.workflow-error, .notice') || $('#generation-notice');
  try {
    if (notice.id === 'generation-notice' && (action === 'dismiss' || action === 'input')) {
      notice.classList.remove('error', 'workflow-error');
      notice.removeAttribute('role');
      notice.replaceChildren();
    }
    if (action === 'generate') $('#report-form').requestSubmit();
    if (action === 'render') {
      renderReport(currentReportData);
      if (editingReportSource) {
        editingReportSource = false;
        setReportDisplayMode('workspace');
      }
      notice.classList.add('hidden');
    }
    if (action === 'save') {
      const saved = await saveReport();
      if (saved && $('#new-view').classList.contains('active')) {
        notice.classList.remove('error', 'workflow-error');
        notice.innerHTML = '<strong>报告已保存。</strong>请点击左侧“历史报告”重新打开，无需再次生成。';
      }
    }
    if (action === 'upload') await parseUploadedCoursePlan();
    if (action === 'history') { changeView('history'); await loadHistoryReports(); }
    if (action === 'profile') await loadTeacherProfile();
    if (action === 'export') $('#print-report').click();
    if (action === 'quick-preview') $('#quick-preview-report').click();
    if (action === 'edit-plan') $('#edit-course-plan').click();
    if (action === 'edit-summary') $('#edit-summary').click();
    if (action === 'input') {
      changeView('new');
      if (button.dataset.workflowOperation === 'save') {
        $('#generation-notice').innerHTML = '<strong>请修改刚才提示的填写项。</strong>完成后保存当前报告，无需重新生成。<button type="button" class="secondary-btn" data-workflow-action="save">保存当前报告</button>';
      }
      const target = $(button.dataset.workflowFocus || '#student-name');
      revealFormField(target);
      (target?.matches('input, select, textarea') ? target : target?.querySelector('input, select, textarea'))?.focus();
    }
  } catch (error) {
    showWorkflowError(notice || $('#generation-notice'), error, action === 'export' ? 'export' : action === 'history' ? 'history' : 'generate');
  }
});

function initializeApp() {
  updateNotesCount();
  renderSatMathHoursInputs();
  populateSubjectSelect();
  const initialData = collectFormData();
  currentReportData = buildFallbackReport(currentSubjectCode, initialData);
  originalAiCoursePlan = cloneCoursePlan(currentReportData.coursePlan);
  mountTeacherWorkspaceEditors();
  renderReport(currentReportData);
  initializeWorkspaceEditors();
  setReportDisplayMode('workspace');
  loadTeacherProfile().then(async () => {
    if (formHasUserInput) {
      saveFormDraft();
      return;
    }
    restoreGenerationRecovery();
    currentReportData = buildFallbackReport(currentSubjectCode, collectFormData());
    originalAiCoursePlan = cloneCoursePlan(currentReportData.coursePlan);
    renderReport(currentReportData);
  });
}

mountPaperWorkspace({
  setReportDisplayMode, prepareSourceEdit, cancelSourceEdit, collectFormDraft,
  getCoursePlan: getCoursePlanForEditing, commitCoursePlan: commitCoursePlanFromPaper,
  isQuickPreview: () => isQuickPreview,
  reportError: (error) => showWorkflowError($('#report-operation-notice'), error, 'generate'),
});
initializeApp();
