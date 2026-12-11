import { z } from 'zod';
import { stageAssessmentSchema } from './stage-assessment.ts';
import { SUBJECT_CODES, SUBJECT_CATALOG, validateSubjectScores } from '../subjects/catalog.js';
import { PLANNING_FOCUS_AREA_CODES, PLANNING_SCENARIO_CODES, normalizePlanningFocusAreas } from './planning-context.js';
import { satEnglishAssessmentSchema, satMathHoursSchema } from './sat-context-validation.js';
import { generationSnapshotSchema } from './generation-snapshot-schema.js';
import { phaseStageStorageShape } from './phase-planning.ts';

const subjectNames = SUBJECT_CODES.map((code) => SUBJECT_CATALOG[code].displayName) as [string, ...string[]];
const subjectSchema = z.enum(subjectNames);

const lessonSchema = z.object({
  id: z.uuid().optional(),
  duration: z.union([z.literal(0.5), z.literal(1), z.literal(1.5), z.literal(2)]),
  theme: z.string().trim().min(1).max(120),
  content: z.string().trim().max(4000),
  difficulty: z.string().trim().max(180),
  goal: z.string().trim().max(180),
  unitCodes: z.array(z.string().trim().min(1).max(20)).max(10).optional(),
  sourceText: z.string().trim().max(5000).optional(),
}).strict();

const coursePlanSchema = z.object({
  totalHours: z.number().min(2).max(60).multipleOf(0.5),
  rationale: z.string().trim().min(1).max(180),
  stages: z.array(z.object({
    id: z.uuid().optional(),
    title: z.string().trim().min(1).max(100),
    description: z.string().trim().max(300),
    ...phaseStageStorageShape,
    assessment: stageAssessmentSchema.optional(),
    lessons: z.array(lessonSchema).min(1).max(60),
  }).strict()).min(1).max(20),
}).strict().superRefine((plan, context) => {
  const plannedHours = plan.stages.reduce(
    (total, stage) => total + stage.lessons.reduce((stageTotal, lesson) => stageTotal + lesson.duration, 0),
    0,
  );
  if (Math.abs(plannedHours - plan.totalHours) > 0.001) {
    context.addIssue({
      code: 'custom',
      path: ['totalHours'],
      message: `课程规划课时合计为 ${plannedHours}h，与总课时 ${plan.totalHours}h 不一致`,
    });
  }
});

const reportDataSchema = z.object({
  generationInput: generationSnapshotSchema.optional(),
  overview: z.string().trim().min(1).max(500),
  classroomStatus: z.string().trim().min(1).max(160),
  strength: z.string().trim().min(1).max(160),
  currentFocus: z.string().trim().min(1).max(180),
  lessonTitle: z.string().trim().min(1).max(80),
  lessonSummary: z.string().trim().min(1).max(400),
  performance: z.string().trim().min(1).max(300),
  outcomes: z.array(z.string().trim().min(1).max(120)).min(1).max(5),
  priorityAreas: z.array(z.string().trim().min(1).max(80)).min(1).max(6),
  planningContext: z.object({
    scenario: z.enum(PLANNING_SCENARIO_CODES as [string, ...string[]]),
    lessonCount: z.number().int().min(1).max(60),
    focusAreas: z.array(z.enum(PLANNING_FOCUS_AREA_CODES as [string, ...string[]])).max(3).optional(),
    includeExamTraining: z.boolean().optional(),
    satEnglishAssessment: satEnglishAssessmentSchema.optional(),
    satMathHours: satMathHoursSchema.optional(),
    source: z.enum(['ai', 'upload']).optional(),
  }).strict().optional(),
  teacherNotice: z.string().trim().max(500).optional(),
  qualityReview: z.object({
    reviewCompleted: z.boolean(),
    subjectScopePassed: z.boolean(),
    teacherVoicePassed: z.boolean(),
    criticalWarnings: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
    modelWarnings: z.array(z.string().trim().min(1).max(300)).max(20),
  }).strict().optional(),
  target: z.string().trim().max(50).optional(),
}).strict();

const salesFollowUpSchema = z.object({
  positive: z.string().trim().min(1).max(240),
  urgent: z.string().trim().min(1).max(320),
  angle: z.string().trim().min(1).max(260),
  script: z.string().trim().min(1).max(800),
}).strict();

const reportSaveShape = {
  studentName: z.string().trim().min(1).max(30),
  subject: subjectSchema,
  currentScore: z.string().trim().max(30),
  targetScore: z.string().trim().max(30),
  examDate: z.string().trim().max(50),
  teacherNotes: z.string().trim().min(20).max(8000),
  reportData: reportDataSchema,
  coursePlan: coursePlanSchema,
  salesFollowUp: salesFollowUpSchema,
};

type ReportValidationInput = {
  subject: string;
  currentScore: string;
  targetScore: string;
  reportData: { planningContext?: { lessonCount: number; focusAreas?: string[]; satEnglishAssessment?: unknown; satMathHours?: Record<string, number>; source?: string } };
  coursePlan: { totalHours: number; stages: Array<{ lessons: unknown[] }> };
};

function validateReport(data: ReportValidationInput, context: z.RefinementCtx) {
  const subjectCode = SUBJECT_CODES.find((code) => SUBJECT_CATALOG[code].displayName === data.subject);
  if (subjectCode) {
    const targetScore = data.targetScore || (subjectCode.startsWith('ap_') ? '5' : '');
    const validation = validateSubjectScores(subjectCode, data.currentScore, targetScore);
    validation.errors.forEach((error) => context.addIssue({
      code: 'custom',
      path: [error.path],
      message: error.message,
    }));
    const focusAreas = data.reportData?.planningContext?.focusAreas ?? [];
    if (normalizePlanningFocusAreas(focusAreas, subjectCode).length !== focusAreas.length) {
      context.addIssue({
        code: 'custom',
        path: ['reportData', 'planningContext', 'focusAreas'],
        message: '课程侧重点包含不适用于当前科目的选项',
      });
    }
  }
  const savedLessonCount = data.reportData?.planningContext?.lessonCount;
  if (savedLessonCount !== undefined) {
    const actualLessonCount = data.coursePlan.stages.reduce((total, stage) => total + stage.lessons.length, 0);
    if (savedLessonCount !== actualLessonCount) {
      context.addIssue({
        code: 'custom',
        path: ['reportData', 'planningContext', 'lessonCount'],
        message: `预计课次 ${savedLessonCount} 与课程规划 ${actualLessonCount} 节不一致`,
      });
    }
  }
  const planningContext = data.reportData?.planningContext;
  if (planningContext?.source !== 'upload' && data.subject === SUBJECT_CATALOG.sat_math.displayName && planningContext?.satMathHours) {
    const assigned = Object.values(planningContext.satMathHours).reduce((total, hours) => total + hours, 0);
    if (Math.abs(assigned - data.coursePlan.totalHours) > 0.001) context.addIssue({
      code: 'custom',
      path: ['reportData', 'planningContext', 'satMathHours'],
      message: `SAT 数学课时分配合计 ${assigned}h，与课程规划 ${data.coursePlan.totalHours}h 不一致`,
    });
  }
}

export const reportCreateSchema = z.object({
  ...reportSaveShape,
  id: z.null().optional(),
  saveToken: z.string().uuid().optional(),
}).strict().superRefine(validateReport);

export const reportUpdateSchema = z.object({
  ...reportSaveShape,
  id: z.string().uuid(),
}).strict().superRefine(validateReport);

export type ReportCreateInput = z.infer<typeof reportCreateSchema>;
export type ReportUpdateInput = z.infer<typeof reportUpdateSchema>;
