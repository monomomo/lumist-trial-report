import { z } from 'zod';

export const trainingKindSchema = z.enum(['knowledge', 'exam_practice', 'mock']);

export const phaseStageStorageShape = {
  parentDescription: z.string().trim().min(1).max(180).optional(),
  trainingKind: trainingKindSchema.optional(),
};

export function allocatePhaseHours<T extends {
  title: string;
  unitCodes: string[];
  hours: number;
  trainingKind: z.infer<typeof trainingKindSchema>;
}>(stages: readonly T[], totalHours: number, allowAdjustment: boolean) {
  const hours = stages.map(stage => stage.hours);
  const delta = totalHours - hours.reduce((sum, value) => sum + value, 0);
  if (delta) {
    if (!allowAdjustment || Math.abs(delta) > Math.min(1, totalHours * 0.05)) return null;
    const candidates = stages.map((stage, index) => ({ stage, index }))
      .filter(({ stage }) => stage.trainingKind === 'knowledge' && stage.hours + delta >= 0.5)
      .sort((a, b) => b.stage.hours - a.stage.hours);
    if (!candidates.length) return null;
    hours[candidates[0].index] += delta;
  }
  return stages.map(({ hours: requested, unitCodes, ...stage }, index) => ({
    ...stage,
    lessons: [{ duration: hours[index], theme: stage.title, unitCodes, content: '', goal: '', difficulty: '' }],
  }));
}

export function buildUploadedPhaseEvidence(stage: {
  title: string;
  description: string;
  lessons: readonly { theme: string; content: string; duration: number; sourceText?: string }[];
}) {
  return {
    title: stage.title,
    description: stage.description,
    hours: stage.lessons.reduce((sum, lesson) => sum + lesson.duration, 0),
    topics: stage.lessons.map(lesson => {
      const detail = lesson.content || lesson.sourceText || '';
      return [lesson.theme, detail === lesson.theme ? '' : detail.slice(0, 360)].filter(Boolean).join('：');
    }),
  };
}
