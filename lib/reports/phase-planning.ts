import { z } from 'zod';

export const trainingKindSchema = z.enum(['knowledge', 'exam_practice', 'mock']);

export const phaseStageStorageShape = {
  parentDescription: z.string().trim().min(1).max(180).optional(),
  trainingKind: trainingKindSchema.optional(),
};

export function allocatePhaseSlots<T extends {
  title: string;
  description: string;
  unitCodes: string[];
  lessonCount: number;
  trainingKind: z.infer<typeof trainingKindSchema>;
}>(stages: readonly T[], durations: readonly number[]) {
  if (stages.some(stage => !Number.isInteger(stage.lessonCount) || stage.lessonCount < 1)
    || stages.reduce((sum, stage) => sum + stage.lessonCount, 0) !== durations.length) return null;
  let cursor = 0;
  return stages.map(({ lessonCount, unitCodes, ...stage }) => {
    const startIndex = cursor;
    cursor += lessonCount;
    const lessons = durations.slice(startIndex, cursor).map(duration => ({
      duration,
      theme: stage.title,
      unitCodes: [...unitCodes],
      content: '',
      goal: '',
      difficulty: '',
    }));
    return { stage: { ...stage, lessons }, startIndex, hours: lessons.reduce((sum, lesson) => sum + lesson.duration, 0) };
  });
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
