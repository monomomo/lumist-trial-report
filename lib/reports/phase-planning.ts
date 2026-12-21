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
    if (!allowAdjustment || Math.abs(delta) > totalHours * 0.1 || !Number.isInteger(delta * 2)) return null;
    const step = Math.sign(delta) * 0.5;
    for (let remaining = Math.abs(delta); remaining > 0; remaining -= 0.5) {
      let best = -1;
      let priority = -Infinity;
      stages.forEach((stage, i) => {
        if (stage.trainingKind !== 'knowledge' || hours[i] + step < 0.5) return;
        const score = stage.hours / (Math.abs(hours[i] - stage.hours) + 0.5);
        if (score > priority) {
          best = i;
          priority = score;
        }
      });
      if (best < 0) return null;
      hours[best] += step;
    }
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
