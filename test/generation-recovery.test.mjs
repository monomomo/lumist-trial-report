import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FORM_DRAFT_TTL_MS,
  GENERATION_CHECKPOINT_TTL_MS,
  createExpiringRecord,
  readFreshRecord,
  createGenerationFingerprint,
  normalizeGeneratedStages,
  getPendingStageIndexes,
  countCompletedStages,
  isUsableCheckpointOutline,
} from '../public/report/generation-recovery.js';

test('recovery records expire at their configured deadline', () => {
  const now = 1_000;
  const record = createExpiringRecord({ studentName: 'Chloe' }, now, FORM_DRAFT_TTL_MS);
  assert.deepEqual(readFreshRecord(JSON.stringify(record), now + FORM_DRAFT_TTL_MS - 1)?.payload, { studentName: 'Chloe' });
  assert.equal(readFreshRecord(JSON.stringify(record), now + FORM_DRAFT_TTL_MS), null);
  assert.equal(GENERATION_CHECKPOINT_TTL_MS, 24 * 60 * 60 * 1000);
});

test('invalid recovery records are ignored', () => {
  assert.equal(readFreshRecord('<html>', Date.now()), null);
  assert.equal(readFreshRecord(JSON.stringify({ version: 99, expiresAt: Date.now() + 10, payload: {} }), Date.now()), null);
  assert.equal(readFreshRecord(JSON.stringify({ version: 1, expiresAt: Date.now() + 10 }), Date.now()), null);
});

test('generation fingerprints are stable across object key order and change with input', () => {
  const first = createGenerationFingerprint({ studentName: 'Chloe', nested: { hours: 32, focus: ['foundation'] } });
  const reordered = createGenerationFingerprint({ nested: { focus: ['foundation'], hours: 32 }, studentName: 'Chloe' });
  const changed = createGenerationFingerprint({ studentName: 'Chloe', nested: { hours: 33, focus: ['foundation'] } });
  assert.equal(first, reordered);
  assert.notEqual(first, changed);
});

test('only valid completed stages are resumed', () => {
  const generatedStages = normalizeGeneratedStages([
    { title: '阶段一', lessons: [{ theme: '基础' }] },
    null,
    { title: '阶段三', lessons: [] },
    { title: '阶段四', lessons: [{ theme: '模考' }] },
  ], 4);
  assert.equal(countCompletedStages(generatedStages), 2);
  assert.deepEqual(getPendingStageIndexes(generatedStages), [1, 2]);
});

test('new sparse stage arrays treat every slot as pending', () => {
  assert.deepEqual(getPendingStageIndexes(new Array(5)), [0, 1, 2, 3, 4]);
});

test('checkpoint resumes only stages whose lesson count and lesson fields are complete', () => {
  const outlineStages = [
    { lessonCount: 2 },
    { lessonCount: 1 },
    { lessonCount: 1 },
  ];
  const lesson = { theme: '链式法则', content: '复合函数求导', difficulty: '辨认函数层级', goal: '独立完成求导', duration: 1 };
  const generatedStages = normalizeGeneratedStages([
    { lessons: [lesson] },
    { lessons: [{ ...lesson, theme: '' }] },
    { lessons: [lesson] },
  ], 3, outlineStages);
  assert.deepEqual(getPendingStageIndexes(generatedStages), [0, 1]);
  assert.equal(countCompletedStages(generatedStages), 1);
});

test('checkpoint outline must contain complete scheduling metadata', () => {
  const outlineResult = {
    outline: {
      stages: [{
        title: '基础衔接',
        description: '补齐复合函数基础',
        lessonCount: 2,
        startLessonNumber: 1,
        durations: [1, 1],
      }],
    },
  };
  assert.equal(isUsableCheckpointOutline(outlineResult), true);
  assert.equal(isUsableCheckpointOutline({ outline: { stages: [{ ...outlineResult.outline.stages[0], durations: [2] }] } }), false);
  assert.equal(isUsableCheckpointOutline({ outline: { stages: [{ ...outlineResult.outline.stages[0], startLessonNumber: null }] } }), false);
});
