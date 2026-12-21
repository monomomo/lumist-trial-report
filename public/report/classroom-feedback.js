export const LEGACY_UPLOAD_REPORT_NOTE = '老师已上传并确认完整课程规划，本报告仅对老师提供的原规划进行结构化整理与排版。';

export function hasClassroomFeedback(value) {
  if (typeof value !== 'string') return false;
  const notes = value.split(/\r?\n/).filter(line => !line.trimStart().startsWith('【校内考试】')).join('\n').trim();
  return notes !== LEGACY_UPLOAD_REPORT_NOTE && notes.length >= 20 && notes.length <= 6000 && /[\p{L}\p{N}]/u.test(notes);
}
