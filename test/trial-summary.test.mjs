import test from 'node:test';
import assert from 'node:assert/strict';
import { trialSummary } from '../public/report/trial-summary.js';

const plan = { stages: [
  { title: '导数', lessons: [{ duration: 0.5 }, { duration: 2 }], assessment: {objective:'独立求导', task:'练习复合函数', target:'说明每一步依据', adjustment:'查漏补缺'} },
  { title: '积分', lessons: [{ duration: 10 }] },
] };

test('summary reflects reordered and fractional stages without guessing weeks', () => {
  const before = trialSummary(plan, '');
  assert.deepEqual(before.stats, [['规划总课时','12.5 小时'],['首阶段','2.5 小时']]);
  assert.equal(before.steps.length,4);
  const after = trialSummary({stages:[...plan.stages].reverse()}, '');
  assert.equal(after.stats[1][1], '10 小时');
  assert.equal(after.steps[0][1], '积分');
  assert.doesNotMatch(JSON.stringify(after), /第.*周/);
});

test('only confirmed schedule details are used and duplicate classroom text is suppressed', () => {
  const single = { stages: [plan.stages[0]] };
  const result = trialSummary(single, '建议每周 2 次，每次 1.5–2 小时。', '学生能独立求导。','课堂上，学生能独立求导');
  assert.equal(result.showClassroom,false);
  assert.deepEqual(result.stats,[['规划总课时','2.5 小时'],['建议频率','每周 2 次'],['单次时长','1.5–2 小时']]);
  assert.equal(trialSummary(single,'以前每周上课2次，每次1小时。').stats.length,1);
});
