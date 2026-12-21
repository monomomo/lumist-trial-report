import test from 'node:test';
import assert from 'node:assert/strict';
import { firstApYear, profileGoal } from '../public/report/profile-goal.js';
import { normalizeGenerationInput, getGenerationAction } from '../public/report/generation-policy.js';
import { generationSnapshotSchema } from '../lib/reports/generation-snapshot-schema.js';

test('AP date options include the current May until June in Shanghai', () => {
  assert.equal(firstApYear(new Date('2027-01-02T00:00:00Z')), 2027);
  assert.equal(firstApYear(new Date('2027-05-31T15:59:59Z')), 2027);
  assert.equal(firstApYear(new Date('2027-05-31T16:00:00Z')), 2028);
});

test('a school exam never replaces a standard test date or gets paired with its score', () => {
  const input = {score:'', goal:'', date:'', today:'2026-12-18', exams:[
    {name:'期末考', date:'2027-01-15'}, {name:'期中考', date:'2026-11-15'}, {name:'单元考', date:'2026-12-30'},
  ]};
  assert.equal(profileGoal(input).name, '单元考');
  assert.equal(profileGoal({...input, score:'5'}).examDate, '');
  const mixed = profileGoal({...input, score:'780', date:'2027年10月'});
  assert.equal(mixed.examDate, '2027年10月');
  assert.match(mixed.task, /单元考/);
  assert.equal(profileGoal({...input, goal:'期末能够独立完成导数综合题'}).wide, true);
});

test('text goals survive storage and changes prevent reuse of stale reports', () => {
  const snapshot = normalizeGenerationInput({studentName:'陈同学',subjectCode:'ap_calculus_bc',totalHours:20,teacherNotes:'学生可以独立完成基础求导，后续需练习导数应用题。',learningGoal:'练'.repeat(100)});
  assert.equal(generationSnapshotSchema.parse(snapshot).learningGoal.length, 100);
  assert.equal(getGenerationAction(snapshot,{...snapshot,learningGoal:''}), 'new-plan');
  assert.equal(generationSnapshotSchema.safeParse({...snapshot,learningGoal:'练'.repeat(101)}).success, false);
});
