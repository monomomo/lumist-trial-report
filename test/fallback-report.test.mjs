import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFallbackReport, resolveTargetScore } from '../public/report/report-domain.js';
import { SUBJECT_CODES } from '../public/report/catalog.js';

const baseForm = {
  studentName: '小王',
  currentScore: '',
  targetScore: '',
  examDate: '',
  teacherNotes: '学生课堂互动积极，能够完成部分中等难度题目，需要继续确认各模块掌握情况。',
};

test('historical report uses saved lessons without validating old duration rules', () => {
  const savedPlan = {totalHours:6,rationale:'历史规划',stages:[{title:'旧阶段',lessons:[{duration:3},{duration:3}]}]};
  const report = buildFallbackReport('ap_chemistry',{...baseForm,totalHours:6,lessonCount:2},savedPlan);
  assert.equal(report.coursePlan,savedPlan);
  assert.equal(report.planningContext.lessonCount,2);
});

test('AP previews distinguish numbered units, history periods, and school-specific numbering', () => {
  const stages = (subject,teacherNotes) => buildFallbackReport(subject,{...baseForm,teacherNotes,totalHours:30,lessonCount:30}).coursePlan.stages;
  assert.equal(stages('ap_chemistry','Unit 3，近期 Quiz').length,7);
  assert.equal(stages('ap_csa','Unit 3，只补这次 Quiz').length,1);
  assert.equal(stages('ap_us_history','目前 Period 5').length,5);
  assert.equal(stages('ap_csp','学校 Unit 3').length,5);
  assert.equal(stages('ap_english_language','学校 Unit 3').length,8);
  assert.match(stages('ap_physics_2','Unit 11')[0].title,/Circuits/);
  assert.equal(stages('ap_precalculus','Unit 2').length,2);
});

test('equal budgets can prioritize different syllabus modules without changing the lesson budget', () => {
  const preview = teacherNotes => buildFallbackReport('ap_calculus_ab', { ...baseForm, totalHours:30, lessonCount:30, teacherNotes }).coursePlan;
  const a = preview('近期 Unit 3 Quiz，需要同步复习。');
  const b = preview('近期 Unit 6 Quiz，需要同步复习。');
  assert.match(a.stages[0].title,/链式法则/);
  assert.match(b.stages[0].title,/积分/);
  assert.equal(a.stages.length,6);
  assert.equal(b.stages.length,3);
  assert.match(a.stages.at(-1).title,/积分应用/);
  assert.ok(a.stages[0].lessons.length < 10);
  assert.equal(preview('Unit 3，只上到这次 Quiz').stages.length,1);
  assert.ok(a.stages.every(stage => stage.assessment.target));
});

test('fallback plans honor the requested total hours for every subject', () => {
  for (const subjectCode of SUBJECT_CODES) {
    for (const totalHours of [2, 2.5, 30, 50, 60]) {
      const report = buildFallbackReport(subjectCode, { ...baseForm, totalHours: String(totalHours) });
      const lessons = report.coursePlan.stages.flatMap((stage) => stage.lessons);
      const plannedHours = lessons.reduce((sum, lesson) => sum + lesson.duration, 0);

      assert.equal(report.coursePlan.totalHours, totalHours);
      assert.equal(plannedHours, totalHours);
      assert.equal(lessons.length, Math.ceil(totalHours / 2));
      assert.equal(lessons.every((lesson) => [0.5, 1, 1.5, 2].includes(lesson.duration)), true);
    }
  }
});

test('fallback parent-facing copy uses the teacher voice', () => {
  const report = buildFallbackReport('ap_calculus_bc', { ...baseForm, totalHours: '20' });
  const parentFacingText = [
    report.overview,
    report.classroomStatus,
    report.strength,
    report.currentFocus,
    report.lessonSummary,
    report.performance,
    ...report.outcomes,
  ].join('\n');

  assert.match(report.overview, /我/);
  assert.match(report.currentFocus, /我/);
  assert.doesNotMatch(parentFacingText, /本报告|原始记录|任课老师|教师/);
});

test('fallback uses the selected scenario and editable lesson count', () => {
  const report = buildFallbackReport('ap_calculus_bc', {
    ...baseForm,
    totalHours: '30',
    lessonCount: '20',
    planningScenario: 'intensive',
  });
  const lessons = report.coursePlan.stages.flatMap((stage) => stage.lessons);
  assert.deepEqual(report.planningContext, { scenario: 'intensive', lessonCount: 20, focusAreas: [] });
  assert.equal(lessons.length, 20);
  assert.equal(lessons.reduce((sum, lesson) => sum + lesson.duration, 0), 30);
});

test('fallback preserves valid planning focus areas without inventing others', () => {
  const report = buildFallbackReport('ap_biology', {
    ...baseForm,
    totalHours: '20',
    planningFocusAreas: ['experimental_inquiry', 'data_analysis'],
  });
  assert.deepEqual(report.planningContext.focusAreas, ['experimental_inquiry', 'data_analysis']);
  assert.match(report.coursePlan.rationale, /实验探究、数据分析/);
  const planText = report.coursePlan.stages.flatMap((stage) => stage.lessons).map((lesson) => lesson.content).join('\n');
  assert.match(planText, /实验设计、变量控制/);
  assert.match(planText, /图表、数据、变量关系/);
});

test('fallback uses 30 hours only when the submitted value is invalid', () => {
  for (const totalHours of ['', '1', '60.5', 'abc']) {
    const report = buildFallbackReport('sat_math', { ...baseForm, totalHours });
    assert.equal(report.coursePlan.totalHours, 30);
  }
});

test('AP subjects leave unconfirmed target scores blank', () => {
  for (const subjectCode of SUBJECT_CODES.filter((code) => code.startsWith('ap_'))) {
    assert.equal(resolveTargetScore(subjectCode, ''), '');
    assert.equal(buildFallbackReport(subjectCode, { ...baseForm, totalHours: '20' }).target, '待老师确认');
  }

  assert.equal(resolveTargetScore('sat_math', ''), '');
  assert.equal(buildFallbackReport('sat_math', { ...baseForm, totalHours: '20' }).target, '待老师确认');
  assert.equal(resolveTargetScore('ap_calculus_bc', '4'), '4');
});
