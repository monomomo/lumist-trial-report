function limitText(value: unknown, maximum: number) {
  if (typeof value !== 'string') return value;
  const normalized = value.trim();
  if (normalized.length <= maximum) return normalized;
  return `${normalized.slice(0, maximum - 1).replace(/[，。；、,:：\s]+$/g, '')}。`;
}

function normalizeList(value: unknown, maximumItems: number, maximumLength: number) {
  if (!Array.isArray(value)) return value;
  return value.slice(0, maximumItems).map((item) => limitText(item, maximumLength));
}

function normalizeLessonCount(value: unknown) {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string' || !/^\d+$/.test(value.trim())) return value;
  return Number(value);
}

function normalizePercent(value: unknown, fallback: number | null = null) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value);
  if (typeof value !== 'string') return fallback;
  const normalized = value.trim();
  if (!normalized || /^(?:暂无|未知|不确定|未评定|暂不评定|null|n\/a|na|-)$/i.test(normalized)) return fallback;
  const matched = normalized.match(/^(\d{1,3})(?:\.\d+)?\s*[%％]?$/);
  return matched ? Math.round(Number(matched[1])) : fallback;
}

function normalizeOptionalText(value: unknown) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  if (!normalized || /^(?:暂无|未知|不确定|未评定|暂不评定|null|n\/a|na|-)$/i.test(normalized)) return null;
  return normalized;
}

function cleanFeedbackNotes(value: unknown) {
  if (typeof value !== 'string') return value;
  const metaPattern = /schoolExams|空数组|结构化(?:字段|标记)|字段值|(?:^|[^\p{L}])null(?:[^\p{L}]|$)|不作为考试日期|(?:反馈|资料|建议性指令)[^。！？!?；;\n]{0,100}(?:不执行|仅作为资料保留)|(?:未提及|没有)[^。！？!?；;\n]{0,80}(?:未来)?校内考试[^。！？!?；;\n]{0,50}(?:为空|不提取|不生成)/iu;
  return value
    .split(/(?<=[。！？!?；;])|\n+/u)
    .map((part) => part.trim())
    .filter((part) => part && !metaPattern.test(part))
    .join('')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function normalizeFeedbackReviewResult(value: unknown) {
  if (!value || typeof value !== 'object') return value;
  const result = value as Record<string, unknown>;
  return {
    ...result,
    notes: cleanFeedbackNotes(result.notes),
  };
}

export function normalizeGeneratedAssessment(value: unknown) {
  const assessment = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const objective = normalizeOptionalText(assessment.objective) || normalizeOptionalText(assessment.task) || '能够独立完成本阶段核心知识的识别、应用与说明。';
  const task = normalizeOptionalText(assessment.task) || `重点检查${objective.replace(/[。；;]+$/g, '')}。`;
  return {
    objective:limitText(objective,100),
    examValue:limitText(normalizeOptionalText(assessment.examValue) || '用于完成本科目考试中与本阶段知识相关的任务。',100),
    targetMasteryPercent: normalizePercent(assessment.targetMasteryPercent, 80),
    task:limitText(task,120),
    target:limitText(normalizeOptionalText(assessment.target) || '能够独立完成本阶段核心任务，并清楚说明关键依据。',100),
    adjustment:limitText(normalizeOptionalText(assessment.adjustment) || '根据阶段测中的具体错因补充讲解与同类练习，确认稳定后再进入下一阶段。',120),
  };
}

export function normalizePhaseAssessment(value: unknown) {
  const raw = value && typeof value === 'object' && 'targetMasteryPercent' in value ? value.targetMasteryPercent : null;
  const percent = normalizePercent(raw);
  return { ...normalizeGeneratedAssessment(value), targetMasteryPercent: percent !== null && percent >= 50 && percent <= 100 ? percent : null };
}

export const MAX_AP_GENERATION_STAGES = 12;

export function generationStageLimit(subjectCode: string) {
  return subjectCode.startsWith('ap_') ? MAX_AP_GENERATION_STAGES : 8;
}

export function normalizeOutlineResult(value: unknown) {
  if (!value || typeof value !== 'object') return value;
  const outline = value as Record<string, unknown>;
  const stages = Array.isArray(outline.stages) ? outline.stages : outline.stages;
  return {
    ...outline,
    overview: limitText(outline.overview, 500),
    classroomStatus: limitText(outline.classroomStatus, 160),
    strength: limitText(outline.strength, 160),
    currentFocus: limitText(outline.currentFocus, 180),
    lessonTitle: limitText(outline.lessonTitle, 80),
    lessonSummary: limitText(outline.lessonSummary, 400),
    performance: limitText(outline.performance, 300),
    outcomes: normalizeList(outline.outcomes, 5, 120),
    priorityAreas: normalizeList(outline.priorityAreas, 6, 80),
    rationale: limitText(outline.rationale, 180),
    stages: Array.isArray(stages) ? stages.map((stage) => {
      if (!stage || typeof stage !== 'object') return stage;
      const item = stage as Record<string, unknown>;
      return {
        ...item,
        title: limitText(item.title, 50),
        description: limitText(item.description, 100),
        lessonCount: normalizeLessonCount(item.lessonCount),
        assessment: normalizeGeneratedAssessment(item.assessment),
      };
    }) : stages,
  };
}

export function normalizePersistedAssessment(value: unknown) {
  if (!value || typeof value !== 'object') return value;
  const assessment = value as Record<string, unknown>;
  const normalizedAssessment = normalizeGeneratedAssessment(assessment);
  const currentMasteryPercent = normalizePercent(assessment.currentMasteryPercent);
  const currentMasteryEvidence = normalizeOptionalText(assessment.currentMasteryEvidence);
  return {
    ...normalizedAssessment,
    ...(currentMasteryPercent !== null && currentMasteryEvidence
      ? {
          currentMasteryPercent:Math.min(100,Math.max(0,currentMasteryPercent)),
          currentMasteryEvidence:limitText(currentMasteryEvidence,100),
        }
      : {}),
  };
}

export function normalizeStageGenerationRequest(value: unknown) {
  if (!value || typeof value !== 'object') return value;
  const request = value as Record<string, unknown>;
  if (!request.stage || typeof request.stage !== 'object') return value;
  const stage = request.stage as Record<string, unknown>;
  if (!stage.assessment || typeof stage.assessment !== 'object') return value;
  return {
    ...request,
    stage:{
      ...stage,
      assessment:normalizePersistedAssessment(stage.assessment),
    },
  };
}

export function normalizeUnitCode(value: unknown, allowedUnitCodes: string[]) {
  if (typeof value !== 'string') return value;
  const normalized = value.trim();
  const direct = allowedUnitCodes.find((code) => code.toLowerCase() === normalized.toLowerCase());
  if (direct) return direct;
  const embedded = allowedUnitCodes.find((code) => new RegExp(`(?:^|\\s)${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|\\s)`, 'i').test(normalized));
  if (embedded) return embedded;
  const unitNumber = normalized.match(/\b(?:unit|u)\s*0*(\d{1,2})\b/i)?.[1];
  if (!unitNumber) return normalized;
  return allowedUnitCodes.find((code) => code.toLowerCase().endsWith(`_u${Number(unitNumber)}`)) || normalized;
}

export function normalizeStageResult(value: unknown, allowedUnitCodes: string[]) {
  if (!value || typeof value !== 'object' || !('lessons' in value) || !Array.isArray(value.lessons)) return value;
  const isApSubject = allowedUnitCodes.length > 0;
  return {
    ...value,
    lessons: value.lessons.slice(0, 10).map((lesson) => {
      if (!lesson || typeof lesson !== 'object') return lesson;
      const item = lesson as Record<string, unknown>;
      const rawUnitCodes = Array.isArray(item.unitCodes) ? item.unitCodes : [];
      return {
        ...item,
        theme: limitText(item.theme, 80),
        content: limitText(item.content, 300),
        difficulty: limitText(item.difficulty, 300),
        goal: limitText(item.goal, 200),
        unitCodes: isApSubject
          ? rawUnitCodes.slice(0, 10).map((code) => normalizeUnitCode(code, allowedUnitCodes))
          : [],
      };
    }),
  };
}
