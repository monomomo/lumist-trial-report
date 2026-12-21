export function firstApYear(now = new Date()) {
  const [year, month] = now.toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }).split('-').map(Number);
  return month <= 5 ? year : year + 1;
}

export function profileGoal({ score, goal, date, exams, today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }) }) {
  const exam = exams.filter(item => (item.name || item.date) && (!item.date || item.date >= today))
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'))[0];
  const school = !score && !date && exam;
  const label = score ? '备考目标' : school ? '校内考试' : goal ? '学习目标' : '考试时间';
  const examDate = date || (school?.date || '').replace(/^(\d{4})-0?(\d+)-0?(\d+)$/, '$1年$2月$3日');
  const name = school?.name || '';
  return {
    label, name, examDate, task: !school && exam ? [exam.name, exam.date].filter(Boolean).join(' · ') : '',
    wide: goal.length > 9 || name.length > 9 || examDate.length > 15 || Boolean(goal && score),
  };
}
