import { mountPlanEditor } from './paper-plan-editor.js?v=phase-plan-1';
import { SUMMARY_FIELD_RULES } from './summary-editor-utils.js';

export function mountPaperWorkspace({
  setReportDisplayMode, prepareSourceEdit, cancelSourceEdit,
  collectFormDraft, getCoursePlan, commitCoursePlan, isQuickPreview, reportError,
}) {
  const $ = (selector) => document.querySelector(selector);
  const form = $('#report-form');
  const documentPages = $('#parent-report');
  const reportView = $('#report-view');
  const toolbar = $('.report-navigation');
  const originalTab = (key) => $(`[data-report-tab="${key}"]`);
  let sourceSnapshot = null;
  let sourceEditBaseline = '';
  $('#history-view').classList.add('paper-view');
  const sidebar = $('.sidebar');
  const sidebarToggle = $('.sidebar-toggle');
  const sidebarPreference = 'report-sidebar-collapsed';

  function setSidebarCollapsed(collapsed) {
    sidebar.classList.toggle('sidebar-collapsed', collapsed);
    sidebarToggle.setAttribute('aria-expanded', String(!collapsed));
    const label = collapsed ? '展开导航' : '收起导航';
    sidebarToggle.setAttribute('aria-label', label);
    sidebarToggle.title = label;
    sidebarToggle.firstElementChild.textContent = collapsed ? '→' : '←';
  }

  try {
    setSidebarCollapsed(localStorage.getItem(sidebarPreference) === 'true');
  } catch {
    setSidebarCollapsed(false);
  }
  sidebarToggle.addEventListener('click', () => {
    const collapsed = !sidebar.classList.contains('sidebar-collapsed');
    setSidebarCollapsed(collapsed);
    try {
      localStorage.setItem(sidebarPreference, String(collapsed));
    } catch {
      // The current page still keeps the selected navigation state.
    }
  });


  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function button(text, action, className = 'secondary-btn') {
    const control = element('button', className, text);
    control.type = 'button';
    control.addEventListener('click', action);
    return control;
  }

  function paper(heading, number, id) {
    const page = element('article', 'draft-paper');
    page.id = id;
    const title = element('h2', 'draft-title', heading);
    title.dataset.step = number;
    page.append(title);
    return page;
  }

  function disclosure(title, content) {
    const details = element('details', 'paper-options');
    details.append(element('summary', '', title), content);
    return details;
  }

  const formLabels = { summary:'学生信息', feedback:'试听反馈', plan:'课程规划' };
  const summary = paper(formLabels.summary, '01', 'draft-summary');
  const observation = paper(formLabels.feedback, '02', 'draft-feedback');
  const plan = paper(formLabels.plan, '03', 'draft-plan');
  const student = $('#form-student');
  const feedback = $('#form-feedback');
  const planning = $('#form-planning');

  const studentGrid = student.querySelector('.field-grid');
  studentGrid.id = 'draft-student';
  studentGrid.classList.add('paper-student-grid');
  const extraStudentFields = element('div', 'field-grid');
  extraStudentFields.append($('#current-score').closest('label'), $('#exam-date').closest('label'), $('#sat-english-context'));
  studentGrid.after(disclosure('当前成绩、考试日期与语言基础', extraStudentFields));

  const sourceNotes = $('#teacher-notes').closest('label');
  const conclusion = element('textarea', '');
  conclusion.id = 'parent-conclusion';
  conclusion.name = 'parentConclusion';
  conclusion.maxLength = SUMMARY_FIELD_RULES.overview.maximum;
  conclusion.hidden = true;
  sourceNotes.querySelector('textarea').placeholder = '记录本节课讲了什么、学生的表现，以及后续学习建议…';
  sourceNotes.querySelector('textarea').setAttribute('aria-label', '课堂原始记录');
  const feedbackReview = $('.feedback-review');
  const schoolExams = element('div', '');
  schoolExams.append($('#school-exams'), $('#add-school-exam'));
  planning.querySelector('.generation-mode-tabs').after(disclosure('校内考试安排（选填）', schoolExams));
  const feedbackImport = disclosure('从群反馈整理课堂记录', feedbackReview);
  feedbackImport.classList.add('recommended-feedback-import');
  feedbackImport.id = 'group-feedback';
  feedbackImport.open = true;
  feedbackImport.addEventListener('toggle', () => {
    feedbackImport.querySelector('summary').textContent = feedbackImport.open ? '从群反馈整理课堂记录' : '查看或修改原始群反馈';
  });
  sourceNotes.before(conclusion, feedbackImport, feedbackReview.querySelector('#feedback-review-status'));
  sourceNotes.after(element('p', 'paper-help', '请核对课堂记录，再到第 3 步确认课程规划。'));

  const draftContent = $('.form-module-main');
  draftContent.prepend(summary, observation, plan);
  summary.append(student);
  const feedbackHeader = element('div', 'feedback-heading');
  feedbackHeader.append(observation.firstElementChild, $('#manual-feedback'));
  observation.append(feedbackHeader);
  observation.append(feedback);
  plan.append(planning);
  for (const panel of [student, feedback, planning]) panel.hidden = false;
  const generate = $('#generate-report');
  generate.setAttribute('form', form.id);
  const draftToolbar = $('#new-view .form-toolbar');
  draftToolbar.append(generate);

  function stickyOffset(view) {
    const chrome = view.querySelector('.paper-chrome');
    const compactNav = view.querySelector('.paper-mobile-controls, .paper-rail');
    const headerHeight = getComputedStyle(chrome).position === 'sticky' ? chrome.offsetHeight : 0;
    return headerHeight + (matchMedia('(max-width:1050px)').matches ? compactNav.offsetHeight : 0);
  }

  let jumpSequence = 0;
  let jumpInProgress = false;
  function jump(target) {
    if (!target) return;
    const sequence = ++jumpSequence;
    jumpInProgress = true;
    requestAnimationFrame(() => {
      if (sequence !== jumpSequence) return;
      const view = target.closest('.view');
      if (!view) {
        jumpInProgress = false;
        return;
      }
      const top = scrollY + target.getBoundingClientRect().top - stickyOffset(view) - 14;
      window.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (sequence === jumpSequence) jumpInProgress = false;
      }));
    });
  }

  function workspace(view, host, options) {
    const wrapper = element('div', 'paper-workspace');
    const rail = element('nav', 'paper-rail');
    const draft = view.id === 'new-view';
    rail.setAttribute('aria-label', draft ? '填写导航' : '报告内目录');
    const select = element('select', 'paper-mobile-nav');
    select.setAttribute('aria-label', '报告内目录');
    if (!draft) host.before(select);
    host.before(wrapper);
    wrapper.append(rail, host);
    const buttons = new Map();
    rail.append(element('p', 'paper-nav-label', draft ? '填写导航' : '报告目录'));
    let selected = options[0][0];
    for (const [key, label] of options) {
      if (key === 'quality') rail.append(element('p', 'paper-nav-label paper-nav-divider', '内部工具'));
      select.add(new Option(label, key));
      // 填写导航带动态摘要，直接保留按钮内容，避免被通用按钮代理转为纯文本。
      const entry = button(label, () => activate(key), draft ? 'draft-step' : 'paper-nav-item');
      if (draft) {
        entry.setAttribute('aria-controls', 'draft-' + key);
        entry.append(element('small', 'step-detail'));
      }
      entry.dataset.paperChapter = key;
      buttons.set(key, entry);
      rail.append(entry);
    }
    function highlight(key) {
      selected = key;
      select.value = key;
      for (const [id, entry] of buttons) {
        if (id === key) entry.setAttribute('aria-current', 'location');
        else entry.removeAttribute('aria-current');
      }
      wrapper.dataset.chapter = key;
    }
    function activate(key) {
      const option = options.find(([id]) => id === key);
      if (!option) return;
      highlight(key);
      option[2]();
    }
    select.addEventListener('change', () => activate(select.value));
    view.classList.add('paper-view');
    const chrome = view.querySelector('.paper-chrome, .topbar');
    const toolbarObserver = new ResizeObserver(() => {
      view.style.setProperty('--paper-toolbar-height', `${chrome.getBoundingClientRect().height}px`);
      view.style.setProperty('--paper-scroll-offset', `${stickyOffset(view) + 14}px`);
    });
    toolbarObserver.observe(chrome);
    if (draft) toolbarObserver.observe(rail);
    highlight(selected);
    // 修改资料时，桌面目录与移动端下拉仅保留表单中可跳转的章节。
    function showFormChapters(editing) {
      for (const [index, [key, label]] of options.entries()) {
        const entry = buttons.get(key);
        const option = select.options[index];
        entry.hidden = option.hidden = editing ? !formLabels[key] : key === 'feedback';
        entry.textContent = option.text = editing ? formLabels[key] || label : label;
      }
      rail.firstElementChild.textContent = editing ? '填写导航' : '报告目录';
    }
    if (!draft) showFormChapters(false);
    return { highlight, activate, showFormChapters, current: () => selected };
  }

  const draftNav = workspace($('#new-view'), $('.workspace'), [
    ['summary', formLabels.summary, () => jump(summary)],
    ['feedback', formLabels.feedback, () => jump(observation)],
    ['plan', formLabels.plan, () => jump(plan)],
  ]);
  form.addEventListener('focusin', (event) => {
    const panel = event.target.closest('[data-form-panel]');
    if (panel && panel.dataset.formPanel !== 'review') {
      const chapter = panel === feedback ? 'feedback' : 'summary';
      (sourceSnapshot ? reportNav : draftNav).highlight(panel === planning ? 'plan' : chapter);
    }
  });
  $('#new-view .topbar').classList.add('paper-chrome');
  toolbar.classList.add('paper-chrome');
  $('.report-module-nav').hidden = true;
  const modeButton = button('家长版预览', () => {
    if (currentMode() === 'layout') setMode('preview');
    else setMode('layout');
    const chapter = ['quality', 'sales'].includes(reportNav.current()) ? 'summary' : reportNav.current();
    reportNav.activate(chapter);
  });
  modeButton.classList.add('paper-mode-button');
  $('#print-report').before(modeButton);
  const reportBody = element('div', 'paper-report-body');
  toolbar.after(reportBody);
  while (reportBody.nextElementSibling) {
    const next = reportBody.nextElementSibling;
    if (next.tagName === 'DIALOG') break;
    reportBody.append(next);
  }
  const originalFormHost = form.parentElement;
  const sourceHost = element('div', 'paper-source-host workspace');
  reportBody.prepend(sourceHost);

  function currentMode() {
    if (documentPages.classList.contains('layout-edit-mode')) return 'layout';
    if (documentPages.classList.contains('parent-preview-mode') && !documentPages.classList.contains('hidden')) return 'preview';
    return 'other';
  }

  function setMode(mode) {
    setReportDisplayMode(mode, { resetEditors: false });
  }

  function goToChapter(selector) {
    if (currentMode() === 'other') setMode('layout');
    jump($(selector));
  }

  const reportNav = workspace(reportView, reportBody, [
    ['summary', '试听总结', () => sourceSnapshot ? jump(summary) : goToChapter('.summary-page')],
    ['feedback', formLabels.feedback, () => jump(observation)],
    ['plan', '课程规划', () => sourceSnapshot ? jump(plan) : goToChapter('.reference-plan-page')],
    ['cover', '报告封面', () => goToChapter('.cover-page')],
    ['contents', '报告目录', () => goToChapter('.report-contents-page')],
    ['promotion', '机构介绍与高分案例', () => goToChapter('#report-promotion')],
    ['quality', '质量检查', () => {
      const quality = $('#report-quality-notice');
      quality.querySelector('details').open = true;
      jump(quality);
    }],
    ['sales', '销售跟进卡', () => originalTab('sales').click()],
  ]);

  const courseBar = element('div', 'paper-course-bar');
  courseBar.append(element('strong', '', '课程规划'));
  const courseActions = element('div', 'paper-course-actions');
  courseBar.append(courseActions);
  const stageJump = element('details', 'paper-stage-jump');
  const stageToggle = element('summary', '', '跳转阶段');
  const stageChoices = element('div', 'paper-stage-choices');
  stageJump.append(stageToggle, stageChoices);
  courseActions.append(stageJump);

  let selectedCourseStage = 0;
  function markCurrentCourseStage() {
    for (const choice of stageChoices.children) {
      if (Number(choice.dataset.stageIndex) === selectedCourseStage) choice.setAttribute('aria-current', 'true');
      else choice.removeAttribute('aria-current');
    }
  }

  function jumpToStage(stageIndex) {
    if (currentMode() === 'other') setMode('layout');
    const section = documentPages.querySelector(`.compact-plan-stage[data-stage-index="${stageIndex}"]`);
    if (section) {
      selectedCourseStage = Number(stageIndex);
      markCurrentCourseStage();
      reportNav.highlight('plan');
      jump(section);
    }
  }

  document.addEventListener('pointerdown', event => {
    if (stageJump.open && !stageJump.contains(event.target)) stageJump.open = false;
  });
  stageJump.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !stageJump.open) return;
    stageJump.open = false;
    stageToggle.focus();
  });
  documentPages.addEventListener('click', (event) => {
    const link = event.target.closest('a[href^="#report-"]');
    if (!link || link.hash.length < 2) return;
    const destination = document.getElementById(link.hash.slice(1));
    if (!destination) return;
    event.preventDefault();
    const stage = destination.querySelector('.compact-plan-stage') || destination.closest('.compact-plan-stage');
    if (stage) {
      selectedCourseStage = Number(stage.dataset.stageIndex);
      markCurrentCourseStage();
    }
    reportNav.highlight(chapterForPage(destination.closest('.report-page')));
    jump(stage && destination.matches('.report-page') ? stage : destination);
  });
  const openPlan = mountPlanEditor({ getCoursePlan, commitCoursePlan, onApply: () => reportNav.activate('plan') });
  const planTools = button('调整阶段规划', () => openPlan(selectedCourseStage), 'secondary-btn paper-course-edit');
  courseActions.append(planTools);
  const regenerate = $('#regenerate-report');
  // 编辑初始化会补齐原报告结论和规划模式。离开时用回填后的内容比较，取消时仍恢复进入前的表单。
  function currentSourceInput() {
    return JSON.stringify([collectFormDraft(), $('[name="regeneration-plan-mode"]:checked')?.value]);
  }

  regenerate.addEventListener('click', async () => {
    const snapshot = collectFormDraft();
    regenerate.disabled = true;
    try {
      if (!await prepareSourceEdit()) return;
      if (currentMode() === 'other') setMode('layout');
      sourceSnapshot = snapshot;
      sourceEditBaseline = currentSourceInput();
      reportNav.showFormChapters(true);
      reportView.classList.add('paper-source-editing');
      sourceHost.append(form);
      $('.report-actions').append(generate);
      generate.textContent = '更新报告';
      reportNav.activate(reportNav.current() === 'plan' ? 'plan' : 'summary');
    } catch (error) {
      reportError(error);
    } finally {
      regenerate.disabled = false;
    }
  });
  const cancelSource = button('取消修改', () => {
    if (form.getAttribute('aria-busy') === 'true') return;
    const chapter = reportNav.current() === 'plan' ? 'plan' : 'summary';
    leaveSource(true);
    setMode('layout');
    reportNav.activate(chapter);
  }, 'secondary-btn paper-source-cancel');
  $('.report-actions').prepend(cancelSource);
  $('#report-title').before(element('p', 'eyebrow paper-source-status', '正在修改生成资料'));

  function leaveSource(cancel) {
    const snapshot = sourceSnapshot;
    sourceSnapshot = null;
    sourceEditBaseline = '';
    reportNav.showFormChapters(false);
    reportView.classList.remove('paper-source-editing');
    originalFormHost.append(form);
    draftToolbar.append(generate);
    if (cancel) cancelSourceEdit(snapshot);
    generate.textContent = '生成报告';
  }

  const mobileNavigation = $('#report-view .paper-mobile-nav');

  function updateStageChoices() {
    const labels = new Map();
    for (const stage of documentPages.querySelectorAll('.compact-plan-stage[data-stage-index]')) {
      const index = stage.dataset.stageIndex;
      if (!labels.has(index)) labels.set(index, stage.dataset.stageName);
    }
    stageChoices.replaceChildren();
    for (const [index, name] of labels) {
      const choice = button('', () => {
        stageJump.open = false;
        stageToggle.focus({ preventScroll: true });
        jumpToStage(index);
      }, 'paper-stage-choice');
      choice.append(element('span', 'paper-stage-number', String(Number(index) + 1).padStart(2, '0')),
        element('span', 'paper-stage-choice-label', name || `阶段 ${Number(index) + 1}`));
      choice.dataset.stageIndex = index;
      stageChoices.append(choice);
    }
    markCurrentCourseStage();
    stageJump.hidden = labels.size === 0;
  }
  new MutationObserver(updateStageChoices).observe(documentPages, { childList: true });
  updateStageChoices();
  const mobileControls = element('div', 'paper-mobile-controls');
  mobileNavigation.before(mobileControls);
  mobileControls.append(mobileNavigation);
  const zoomControls = element('div', 'paper-zoom');
  zoomControls.setAttribute('role', 'group');
  zoomControls.setAttribute('aria-label', '报告缩放');

  let zoomSteps = 0;
  const fullPageWidth = 210 * 96 / 25.4;
  const zoomOut = button('−', () => changeZoom(zoomSteps - 1));
  const zoomIn = button('+', () => changeZoom(zoomSteps + 1));
  const fitWidth = button('适宽', () => changeZoom(0), 'secondary-btn paper-zoom-fit');
  zoomOut.setAttribute('aria-label', '缩小报告');
  zoomIn.setAttribute('aria-label', '放大报告');
  fitWidth.setAttribute('aria-label', '报告适配屏宽');
  zoomControls.append(zoomOut, fitWidth, zoomIn);
  mobileControls.append(zoomControls);
  const compactCourseBar = window.matchMedia('(max-width: 1050px)');
  function placeCourseBar() {
    (compactCourseBar.matches ? mobileControls : toolbar).append(courseBar);
  }
  compactCourseBar.addEventListener('change', placeCourseBar);
  placeCourseBar();

  function applyZoom() {
    const width = documentPages.clientWidth;
    if (!width) return;
    const scale = Math.min(1, width / fullPageWidth * 1.25 ** zoomSteps);
    documentPages.style.setProperty('--report-screen-zoom', String(scale));
    zoomOut.disabled = zoomSteps === 0;
    zoomIn.disabled = scale >= 1;
    fitWidth.textContent = zoomSteps === 0 ? '适宽' : `${Math.round(scale * 100)}%`;
    if (zoomSteps === 0) documentPages.scrollLeft = 0;
  }

  function changeZoom(steps) {
    const readingLine = Math.max(80, mobileControls.getBoundingClientRect().bottom + 16);
    const page = [...documentPages.querySelectorAll('.report-page')].find(sheet => {
      const bounds = sheet.getBoundingClientRect();
      return bounds.height > 0 && bounds.bottom > readingLine;
    });
    const before = page?.getBoundingClientRect();
    zoomSteps = steps;
    applyZoom();
    if (page && before.height) {
      const after = page.getBoundingClientRect();
      const offset = Math.max(0, readingLine - before.top) / before.height;
      window.scrollBy({ top: after.top + offset * after.height - before.top - offset * before.height, behavior: 'instant' });
    }
  }
  new ResizeObserver(applyZoom).observe(documentPages);

  let wasReport = false;
  function updateReport() {
    const active = reportView.classList.contains('active');
    if (sourceSnapshot && (!active || currentMode() === 'other')) {
      const chapter = reportNav.current() === 'plan' ? 'plan' : 'summary';
      leaveSource(!active);
      if (active) {
        setMode('layout');
        reportNav.activate(chapter);
      }
    }
    if (active && !wasReport) {
      wasReport = true;
      selectedCourseStage = 0;
      markCurrentCourseStage();
      if (!isQuickPreview()) {
        setMode('layout');
        // 首次进入时先按可用宽度缩放，否则手机目录会用未缩放的 A4 高度定位到后续页。
        applyZoom();
        reportNav.activate('summary');
      }
    }
    reportView.classList.toggle('paper-sample', active && isQuickPreview());
    if (!active && wasReport) {
      wasReport = false;
      zoomSteps = 0;
      applyZoom();
    }
    const mode = currentMode();
    zoomControls.hidden = mode === 'other';
    const label = mode === 'preview' ? '继续编辑' : mode === 'other' ? '返回报告' : '家长版预览';
    if (modeButton.textContent !== label) modeButton.textContent = label;
  }

  const observer = new MutationObserver(updateReport);
  observer.observe(reportView, { attributes: true, attributeFilter: ['class'] });
  observer.observe(documentPages, { attributes: true, attributeFilter: ['class'] });
  const generationState = new MutationObserver(() => {
    cancelSource.disabled = form.getAttribute('aria-busy') === 'true';
  });
  generationState.observe(form, { attributes: true, attributeFilter: ['aria-busy'] });
  $('.sidebar nav').addEventListener('click', (event) => {
    if (!sourceSnapshot || !event.target.closest('[data-view]')) return;
    if (form.getAttribute('aria-busy') === 'true' ||
        (currentSourceInput() !== sourceEditBaseline && !window.confirm('生成资料已修改，离开会放弃本次修改。确定离开吗？'))) {
      event.stopPropagation();
    }
  }, { capture: true });
  updateReport();

  function chapterForPage(page) {
    if (page?.matches('.report-contents-page')) return 'contents';
    if (page?.matches('.summary-page')) return 'summary';
    if (page?.matches('.reference-plan-page')) return 'plan';
    if (page?.matches('.report-promotion-page')) return 'promotion';
    return 'cover';
  }

  let scrollFrame = 0;
  function syncChapterOnScroll() {
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      if (jumpInProgress) return;
      const draftView = $('#new-view');
      const inDraft = draftView.classList.contains('active');
      const view = inDraft ? draftView : reportView;
      if (!view.classList.contains('active')) return;
      if (!inDraft && !sourceSnapshot && currentMode() === 'other') return;
      const nav = inDraft ? draftNav : reportNav;
      const marker = stickyOffset(view) + Math.min(innerHeight * 0.16, 115);
      const candidates = inDraft || sourceSnapshot
        ? [[summary, 'summary'], [observation, 'feedback'], [plan, 'plan']]
        : [...documentPages.querySelectorAll('.report-page')].map(page => [page, chapterForPage(page)]);
      const quality = $('#report-quality-notice');
      const qualityBounds = quality.getBoundingClientRect();
      if (!inDraft && !sourceSnapshot && quality.querySelector('details[open]') && qualityBounds.top <= marker && qualityBounds.bottom >= marker) {
        if (nav.current() !== 'quality') nav.highlight('quality');
        return;
      }
      let chapter = null;
      for (const [page, key] of candidates) {
        if (!page.getClientRects().length) continue;
        if (page.getBoundingClientRect().top > marker) break;
        chapter = key;
      }
      if (inDraft && !chapter) chapter = 'summary';
      if (chapter && chapter !== nav.current()) nav.highlight(chapter);
    });
  }
  window.addEventListener('scroll', syncChapterOnScroll, { passive: true });
  window.addEventListener('resize', syncChapterOnScroll);
}
