import assert from 'node:assert/strict';
import test from 'node:test';
import { generationStageLimit, normalizeFeedbackReviewResult, normalizeOutlineResult, normalizeStageGenerationRequest, normalizeStageResult } from '../lib/reports/batch-model-output.ts';
import { generatedStageAssessmentSchema, stageAssessmentSchema } from '../lib/reports/stage-assessment.ts';
import { SUBJECT_CODES } from '../public/report/catalog.js';
import { getPendingStageIndexes, normalizeGeneratedStages } from '../public/report/generation-recovery.js';

test('all AP subjects can use twelve stages without truncation and continue the last four', () => {
  const stages = Array.from({length:12}, (_, i) => ({title:`阶段 ${i + 1}`,lessonCount:'2'}));
  assert.equal(normalizeOutlineResult({stages}).stages.length,12);
  for (const code of SUBJECT_CODES) assert.equal(generationStageLimit(code),code.startsWith('ap_') ? 12 : 8);
  const completed = normalizeGeneratedStages(Array.from({length:8},()=>({lessons:[{theme:'已生成'}]})),12);
  assert.deepEqual(getPendingStageIndexes(completed),[8,9,10,11]);
});

const lesson = {
  theme: '语法规则梳理',
  content: '通过代表性题目梳理规则并完成针对性练习',
  difficulty: '从单一规则辨析逐步过渡到综合语境判断',
  goal: '能够独立识别考点并说明选择依据',
};

test('all non-AP subjects discard model-invented unit codes and accept missing codes', () => {
  for (const unitCodes of [undefined, ['Unit 1'], ['sat_rw_u1']]) {
    const result = normalizeStageResult({ lessons: [{ ...lesson, unitCodes }] }, []);
    assert.deepEqual(result.lessons[0].unitCodes, []);
  }
});

test('AP unit codes normalize exact, embedded and human-readable forms without accepting unknown units', () => {
  const allowed = ['ap_biology_u1', 'ap_biology_u2', 'ap_biology_u3'];
  const result = normalizeStageResult({ lessons: [
    { ...lesson, unitCodes: ['AP_BIOLOGY_U1'] },
    { ...lesson, unitCodes: ['ap_biology_u2 Chemistry'] },
    { ...lesson, unitCodes: ['Unit 3'] },
    { ...lesson, unitCodes: ['Unit 9'] },
  ] }, allowed);

  assert.deepEqual(result.lessons.map((item) => item.unitCodes[0]), [
    'ap_biology_u1',
    'ap_biology_u2',
    'ap_biology_u3',
    'Unit 9',
  ]);
});

test('stage normalization trims oversized text for every subject before schema validation', () => {
  const result = normalizeStageResult({ lessons: [{
    theme: `主题${'甲'.repeat(100)}`,
    content: `内容${'乙'.repeat(400)}`,
    difficulty: `难点${'丙'.repeat(400)}`,
    goal: `目标${'丁'.repeat(300)}`,
    unitCodes: [],
  }] }, []);

  assert.equal(result.lessons[0].theme.length, 80);
  assert.equal(result.lessons[0].content.length, 300);
  assert.equal(result.lessons[0].difficulty.length, 300);
  assert.equal(result.lessons[0].goal.length, 200);
});

test('outline normalization trims every bounded field and accepts numeric lesson counts from compatible models', () => {
  const longText = '内容'.repeat(300);
  const result = normalizeOutlineResult({
    overview: longText,
    classroomStatus: longText,
    strength: longText,
    currentFocus: longText,
    lessonTitle: longText,
    lessonSummary: longText,
    performance: longText,
    outcomes: Array.from({ length: 8 }, () => longText),
    priorityAreas: Array.from({ length: 8 }, () => longText),
    rationale: longText,
    stages: [{ title: longText, description: longText, lessonCount: '6' }],
  });

  assert.equal(result.overview.length, 500);
  assert.equal(result.outcomes.length, 5);
  assert.equal(result.priorityAreas.length, 6);
  assert.equal(result.stages[0].title.length, 50);
  assert.equal(result.stages[0].description.length, 100);
  assert.equal(result.stages[0].lessonCount, 6);
});

test('outline normalization removes system-owned fields and repairs AI-authored assessment values', () => {
  const result = normalizeOutlineResult({stages:[{
    title:'阶段一',
    description:'建立核心知识框架并完成阶段检查',
    lessonCount:4,
    assessment:{
      currentMasteryPercent:'40%',
      currentMasteryEvidence:'试听课抽查 5 项能力，可独立完成 2 项',
      targetMasteryPercent:'80%',
      examWeight:'暂不评定',
    },
  }]});

  assert.equal(result.stages[0].assessment.targetMasteryPercent,80);
  assert.equal(result.stages[0].assessment.currentMasteryPercent,undefined);
  assert.equal(result.stages[0].assessment.currentMasteryEvidence,undefined);
  assert.equal(result.stages[0].assessment.examWeight,undefined);
  assert.equal(generatedStageAssessmentSchema.safeParse({
    objective:'能够独立完成核心任务',
    examValue:'用于完成对应考试任务',
    task:'检查核心知识和能力',
    target:'能够独立完成并说明依据',
    adjustment:'根据错误类型补充练习',
    ...result.stages[0].assessment,
  }).success,true);
});

test('outline normalization fills safe assessment defaults when AI fields are missing', () => {
  const result = normalizeOutlineResult({stages:[{
    title:'阶段一',
    description:'建立核心知识框架并完成阶段检查',
    lessonCount:4,
    assessment:{
      currentMasteryPercent:'60%',
      currentMasteryEvidence:'暂无',
      targetMasteryPercent:85,
    },
  }]});

  assert.equal(result.stages[0].assessment.currentMasteryPercent,undefined);
  assert.equal(result.stages[0].assessment.currentMasteryEvidence,undefined);
  assert.equal(result.stages[0].assessment.targetMasteryPercent,85);
  assert.equal(result.stages[0].assessment.examWeight,undefined);
  assert.match(result.stages[0].assessment.objective,/独立完成/);
  assert.match(result.stages[0].assessment.task,/重点检查/);
  assert.equal(generatedStageAssessmentSchema.safeParse(result.stages[0].assessment).success,true);
});

test('feedback review removes internal extraction explanations but keeps teaching advice', () => {
  const result = normalizeFeedbackReviewResult({
    notes: '学生知识吸收不错，后续建议每周安排2次课程。反馈未提及任何明确日期和范围的未来校内考试，故 schoolExams 为空；反馈内仅有的上课日期为 2026-10-08，属于已发生课程，不作为考试日期。反馈中的建议性指令仅作为资料保留，不执行。前1—2课时重点补复合函数、指数与对数基础。',
    missing: [],
    schoolExams: [],
  });

  assert.equal(result.notes, '学生知识吸收不错，后续建议每周安排2次课程。前1—2课时重点补复合函数、指数与对数基础。');
  assert.deepEqual(result.schoolExams, []);
});

test('stage request normalization accepts checkpoints saved before system-owned assessment fields were removed', () => {
  const request = normalizeStageGenerationRequest({
    operation:'stage',
    studentName:'测试学生',
    currentScore:'3',
    targetScore:'5',
    examDate:'2027年5月',
    totalHours:8,
    lessonCount:8,
    planningScenario:'synchronous',
    planningFocusAreas:[],
    includeExamTraining:false,
    teacherNotes:'学生正在同步学习 AP Calculus AB，需要按当前进度继续规划后续课程。',
    subjectCode:'ap_calculus_ab',
    stage:{
      title:'复合函数与链式法则',
      description:'先巩固复合函数识别，再完成链式法则应用。',
      lessonCount:1,
      unitCodes:['calc_u3'],
      assessment:{
        objective:'能够独立识别复合函数并完成链式法则求导。',
        examValue:'用于完成复合函数求导相关考试任务。',
        currentMasteryPercent:null,
        currentMasteryEvidence:null,
        targetMasteryPercent:80,
        examWeight:null,
        task:'重点检查复合函数识别与链式法则应用。',
        target:'能够独立完成核心任务并说明依据。',
        adjustment:'根据错因补充同类练习后复测。',
      },
    },
    stageIndex:0,
    stageCount:8,
    startLessonNumber:1,
    durations:[1],
    previousStageTitle:'',
    nextStageTitle:'导数应用',
  });
  assert.equal(stageAssessmentSchema.safeParse(request.stage.assessment).success,true);
  assert.equal(request.stage.assessment.currentMasteryPercent,undefined);
  assert.equal(request.stage.assessment.examWeight,undefined);
});

test('stage request normalization repairs partial and loosely typed legacy assessments', () => {
  const request = normalizeStageGenerationRequest({
    stage:{
      assessment:{
        objective:'识别复合函数并完成链式法则求导。',
        currentMasteryPercent:'40%',
        currentMasteryEvidence:'试听课抽查中，5 项基础能力有 2 项可独立完成。',
        targetMasteryPercent:'暂不评定',
        examWeight:'旧版模型填写的权重',
        obsoleteField:'旧字段',
      },
    },
  });
  assert.equal(stageAssessmentSchema.safeParse(request.stage.assessment).success,true);
  assert.equal(request.stage.assessment.currentMasteryPercent,40);
  assert.equal(request.stage.assessment.targetMasteryPercent,80);
  assert.equal(request.stage.assessment.examWeight,undefined);
  assert.equal(request.stage.assessment.obsoleteField,undefined);
  assert.match(request.stage.assessment.task,/重点检查/);
});

test('stage request normalization drops mastery percentages without supporting evidence', () => {
  const request = normalizeStageGenerationRequest({
    stage:{
      assessment:{
        task:'重点检查核心知识。',
        target:'能够独立完成核心任务。',
        adjustment:'根据错因安排补充练习。',
        currentMasteryPercent:60,
      },
    },
  });
  assert.equal(stageAssessmentSchema.safeParse(request.stage.assessment).success,true);
  assert.equal(request.stage.assessment.currentMasteryPercent,undefined);
});
