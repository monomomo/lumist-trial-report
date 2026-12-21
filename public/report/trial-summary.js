import { calculateTotalHours } from './course-plan-utils.js?v=teacher-desk-3';

function normalize(value) {
  return String(value || '').replace(/[\s，。；、：,.!！:;]/g, '');
}

export function trialSummary(plan, notes, overview, classroom) {
  const first = plan.stages[0];
  const total = calculateTotalHours(plan);
  const hours = calculateTotalHours({ stages: [first] });
  const single = plan.stages.length === 1;
  const stats = [['规划总课时', total + ' 小时']];
  if (!single) stats.push(['首阶段', hours + ' 小时']);
  const schedule = String(notes || '').split('\n').filter(line => !line.startsWith('【校内考试】')).join('\n');
  const scheduleLines = schedule.split(/[。；\n]/).filter(line => !/以前|原来|之前|过去|取消|不再|无法|暂不|待定|尚未/.test(line));
  const frequency = scheduleLines.map(line => line.match(/(?:建议|计划|安排|后续|^)[^，,]{0,10}?(每周\s*(?:上课\s*)?[一二三四五六七两1-7]\s*(?:次|节))/)?.[1]).find(Boolean);
  const duration = scheduleLines.map(line => line.match(/(?:每次|每节课?|单次)\s*([0-9]+(?:\.\d+)?(?:\s*[-–至]\s*\d+(?:\.\d+)?)?\s*(?:小时|分钟))/)?.[1]).find(Boolean);
  if (frequency) stats.push(['建议频率', frequency]);
  if (duration) stats.push(['单次时长', duration]);
  const check = first.assessment || {};
  const steps = [];
  const seen = new Set();
  function add(label, text) {
    const key = normalize(text);
    if (!key || seen.has(key)) return;
    seen.add(key);
    steps.push([label, text.trim()]);
  }
  add(single ? '训练重点' : '首阶段重点', check.objective || first.parentDescription || first.description || first.title);
  add(single ? '完成后检验' : '首阶段结束时', check.task || '选取本阶段的代表题，请学生独立作答并说明解题依据。');
  add('达标表现', check.target);
  add('后续调整', check.adjustment || '根据独立作答情况梳理错因，针对仍有困难的知识点安排同类题复练。');
  const detail = normalize(classroom).replace(/^课堂上/, '');
  return { stats, steps, showClassroom: Boolean(detail && !normalize(overview).includes(detail)) };
}
