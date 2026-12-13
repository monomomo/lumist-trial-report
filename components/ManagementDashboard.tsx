'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChangePasswordDialog } from '@/components/ChangePasswordDialog';
import { teacherProfileSchema, formatTeacherValidationErrors, type TeacherFieldError } from '@/lib/teachers/profile-validation';

function managementMessage(status: number, message: unknown, fallback: string) {
  if (status === 401) return '登录已过期。请保留当前页面，在新窗口重新登录后再试。';
  if (status === 403) return '当前账号没有师资管理权限，请切换至管理账号。';
  if (status === 429) return '操作较频繁，请等待 1 分钟后再试。';
  if (status === 503) return '师资管理服务暂不可用，请保留资料并联系管理员检查服务配置。';
  if (status === 413) return '上传内容过大，请压缩图片后重新上传。';
  return typeof message === 'string' && /[\u4e00-\u9fff]/.test(message) ? message : fallback;
}

type Teacher = {
  id: string;
  username: string;
  displayName: string;
  active: boolean;
  publicName: string;
  title: string;
  summary: string;
  bio: string[];
  subjects: string[];
  employmentType: 'full_time' | 'part_time' | null;
  photoPath: string;
  qrPath: string;
  photoUrl: string;
  qrUrl: string;
};

type StatusFilter = 'all' | 'active' | 'inactive';
type SortOption = 'name' | 'username' | 'status';
type EmploymentFilter = 'all' | 'full_time' | 'part_time' | 'unset';

const PAGE_SIZE = 12;
const PHOTO_MAX_BYTES = 4 * 1024 * 1024;
const QR_MAX_BYTES = 3 * 1024 * 1024;
const ASSET_UPLOAD_TIMEOUT_MS = 60_000;
const ALLOWED_ASSET_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const emptyForm = { username: '', password: '', displayName: '', publicName: '', title: '', summary: '', bio: '', subjects: '', employmentType: '' };

function chineseName(value: string) {
  return value.match(/[\u3400-\u9fff]+/g)?.join('') || '';
}

export function ManagementDashboard({ username }: { username: string }) {
  const router = useRouter();
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [selected, setSelected] = useState<Teacher | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<TeacherFieldError[]>([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [employmentFilter, setEmploymentFilter] = useState<EmploymentFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('name');
  const [page, setPage] = useState(1);
  const [uploading, setUploading] = useState<'photo' | 'qr' | null>(null);

  async function loadTeachers() {
    setLoading(true);
    try {
      const response = await fetch('/api/management/teachers', { signal: AbortSignal.timeout(20000) });
      const result = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(result?.teachers)) setError(managementMessage(response.status, result?.error, '未能读取老师列表，请稍后刷新页面。'));
      else setTeachers(result.teachers);
    } catch {
      setError('未能连接师资管理服务，请检查网络后刷新页面。');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadTeachers(); }, []);
  useEffect(() => { setPage(1); }, [query, statusFilter, subjectFilter, employmentFilter, sortBy]);

  const subjectOptions = useMemo(() => Array.from(new Set(teachers.flatMap((teacher) => teacher.subjects).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'zh-CN')), [teachers]);

  const filteredTeachers = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase();
    return teachers.filter((teacher) => {
      const matchesQuery = !keyword || [teacher.publicName, teacher.displayName, teacher.username, teacher.title, ...teacher.subjects].some((value) => value.toLocaleLowerCase().includes(keyword));
      const matchesStatus = statusFilter === 'all' || (statusFilter === 'active' ? teacher.active : !teacher.active);
      const matchesSubject = subjectFilter === 'all' || teacher.subjects.includes(subjectFilter);
      const matchesEmployment = employmentFilter === 'all' || (employmentFilter === 'unset' ? !teacher.employmentType : teacher.employmentType === employmentFilter);
      return matchesQuery && matchesStatus && matchesSubject && matchesEmployment;
    }).sort((a, b) => {
      if (sortBy === 'username') return a.username.localeCompare(b.username, 'zh-CN');
      if (sortBy === 'status') return Number(b.active) - Number(a.active) || a.publicName.localeCompare(b.publicName, 'zh-CN');
      return a.publicName.localeCompare(b.publicName, 'zh-CN');
    });
  }, [teachers, query, statusFilter, subjectFilter, employmentFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredTeachers.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visibleTeachers = filteredTeachers.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const hasFilters = Boolean(query || statusFilter !== 'all' || subjectFilter !== 'all' || employmentFilter !== 'all' || sortBy !== 'name');
  const editorOpen = creating || Boolean(selected);

  useEffect(() => {
    if (!editorOpen) return;
    const previousOverflow = document.body.style.overflow;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeEditor();
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [editorOpen]);

  function startCreate() {
    setFieldErrors([]);
    setSelected(null);
    setCreating(true);
    setForm(emptyForm);
    setMessage('');
    setError('');
  }

  function startEdit(teacher: Teacher) {
    setFieldErrors([]);
    setSelected(teacher);
    setCreating(false);
    setForm({ username: teacher.username, password: '', displayName: chineseName(teacher.displayName), publicName: teacher.publicName, title: teacher.title, summary: teacher.summary, bio: teacher.bio.join('\n'), subjects: teacher.subjects.join('\n'), employmentType: teacher.employmentType || '' });
    setMessage('');
    setError('');
  }

  function updateField(field: keyof typeof emptyForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => current.filter((item) => item.field !== field));
    setError('');
  }

  function showFieldErrors(errors: TeacherFieldError[]) {
    setFieldErrors(errors);
    setError(errors.map((item) => item.message).join(' '));
    window.setTimeout(() => {
      const control = document.getElementsByName(errors[0]?.field || '')[0];
      control?.focus();
      control?.closest('label')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 0);
  }

  function validationProps(field: string) {
    return { name: field, 'aria-invalid': fieldErrors.some((item) => item.field === field), 'aria-describedby': fieldErrors.some((item) => item.field === field) ? `teacher-field-error-${field}` : undefined };
  }

  function fieldError(field: string) {
    const errors = fieldErrors.filter((item) => item.field === field);
    return errors.length ? <span className="teacher-field-error" id={`teacher-field-error-${field}`}>{errors.map((item) => item.message).join(' ')}</span> : null;
  }

  function closeEditor() {
    setCreating(false);
    setSelected(null);
    setForm(emptyForm);
  }

  function resetFilters() {
    setQuery('');
    setStatusFilter('all');
    setSubjectFilter('all');
    setEmploymentFilter('all');
    setSortBy('name');
  }

  async function uploadAsset(kind: 'photo' | 'qr', file: File | undefined) {
    if (!selected || !file) return;
    if (!ALLOWED_ASSET_TYPES.has(file.type)) {
      setError('只支持 JPG、PNG 或 WebP 图片。');
      return;
    }
    const maxBytes = kind === 'photo' ? PHOTO_MAX_BYTES : QR_MAX_BYTES;
    if (file.size === 0 || file.size > maxBytes) {
      setError(kind === 'photo' ? '职业照不能超过 4MB，请压缩后重试。' : '二维码图片不能超过 3MB，请压缩后重试。');
      return;
    }
    setUploading(kind);
    setError('');
    setMessage('');
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), ASSET_UPLOAD_TIMEOUT_MS);
    try {
      const body = new FormData();
      body.set('teacherId', selected.id);
      body.set('kind', kind);
      body.set('file', file);
      const response = await fetch('/api/management/teachers/assets', { method: 'POST', body, signal: controller.signal });
      const responseText = await response.text();
      let result: { error?: string; path?: string; url?: string } = {};
      try {
        result = responseText ? JSON.parse(responseText) : {};
      } catch {
        result = { error: response.status === 413 ? '图片体积超过上传服务限制，请压缩后重试。' : '图片上传服务未响应，请稍后重新选择图片。' };
      }
      if (!response.ok || !result.path) throw new Error(managementMessage(response.status, result.error, '图片未能上传，请稍后重新选择图片。'));
      const nextTeacher = { ...selected, [kind === 'photo' ? 'photoPath' : 'qrPath']: result.path, [kind === 'photo' ? 'photoUrl' : 'qrUrl']: result.url };
      setSelected(nextTeacher);
      setTeachers((current) => current.map((teacher) => teacher.id === selected.id ? nextTeacher : teacher));
      setMessage(kind === 'photo' ? '老师职业照已上传。' : '授课视频二维码已上传。');
    } catch (uploadError) {
      setError(uploadError instanceof DOMException && uploadError.name === 'AbortError'
        ? '图片上传超时，请检查网络后重试。'
        : uploadError instanceof Error ? managementMessage(0, uploadError.message, '未收到上传结果，请检查网络并核对图片后重试。') : '请检查网络后重新上传图片。');
    } finally {
      window.clearTimeout(timeoutId);
      setUploading(null);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    const payload = { displayName: form.displayName, publicName: form.publicName, title: form.title, summary: form.summary, bio: form.bio.split(/\r?\n/).map((item) => item.trim()).filter(Boolean), subjects: form.subjects.split(/[,\n]/).map((item) => item.trim()).filter(Boolean), employmentType: form.employmentType || null };
    const validation = teacherProfileSchema.safeParse(payload);
    if (!validation.success) {
      showFieldErrors(formatTeacherValidationErrors(validation.error.issues, payload));
      return;
    }
    setFieldErrors([]);
    let response;
    let result;
    try {
      response = await fetch('/api/management/teachers', { signal: AbortSignal.timeout(30000), method: creating ? 'POST' : 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(creating ? { ...payload, username: form.username, password: form.password } : { ...payload, teacherId: selected?.id, active: selected?.active ?? true }) });
      result = await response.json().catch(() => ({}));
      if (response.ok && !Object.keys(result).length) throw new Error();
    } catch {
      setError('没有收到保存结果。请保留当前页面，在新窗口核对老师列表，确认未保存后再提交。');
      return;
    }
    if (!response.ok) {
      if (Array.isArray(result.fieldErrors) && result.fieldErrors.length) {
        showFieldErrors(result.fieldErrors);
        return;
      }
      setError(managementMessage(response.status, result.error, '请保留资料，核对老师列表后再提交。'));
      return;
    }
    setMessage(creating ? `老师账号已创建。${form.password ? '' : '初始密码为 123456。'}` : '老师资料已更新。');
    closeEditor();
    await loadTeachers();
  }

  async function signOut() {
    const { createClient } = await import('@/lib/supabase/client');
    try {
      const { error } = await createClient().auth.signOut();
      if (error) throw error;
      router.refresh();
    } catch {
      setError('未能确认退出登录，请检查网络后再次退出。');
    }
  }

  return (
    <main className="management-shell">
      <header className="workspace-topbar management-topbar">
        <div className="management-brand"><span className="management-logo-wrap"><img src="/report/assets/lumist-report-header-black.png" alt="Lumi 路觅教育" /></span><span className="management-brand-copy"><strong>师资管理工作台</strong><small>Teacher Management</small></span><span className="management-account">账号：{username}</span></div>
        <div className="workspace-actions"><ChangePasswordDialog username={username} /><button type="button" onClick={signOut}>退出登录</button></div>
      </header>
      <section className="management-content">
        <div className="management-header">
          <div><span className="management-eyebrow">TEACHER MANAGEMENT</span><h1>老师信息管理</h1><p>快速查找老师，维护报告展示资料和账号状态。</p></div>
          <button type="button" className="management-primary" onClick={startCreate}>创建老师账号</button>
        </div>
        {message ? <div className="management-success">{message}</div> : null}
        {error && !editorOpen ? <div className="management-error">{error}</div> : null}
        <div className="management-grid directory-only">
          <section className="management-card teacher-directory">
            <div className="teacher-directory-heading"><div><h2>老师目录</h2><p>共 {teachers.length} 位老师，当前找到 {filteredTeachers.length} 位</p></div></div>
            <div className="teacher-directory-toolbar">
              <label className="teacher-search"><span>搜索</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="姓名、账号、职位或科目" /></label>
              <label><span>账号状态</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}><option value="all">全部状态</option><option value="active">正常</option><option value="inactive">已停用</option></select></label>
              <label><span>擅长科目</span><select value={subjectFilter} onChange={(event) => setSubjectFilter(event.target.value)}><option value="all">全部科目</option>{subjectOptions.map((subject) => <option value={subject} key={subject}>{subject}</option>)}</select></label>
              <label><span>任职类型</span><select value={employmentFilter} onChange={(event) => setEmploymentFilter(event.target.value as EmploymentFilter)}><option value="all">全部类型</option><option value="full_time">全职</option><option value="part_time">兼职</option><option value="unset">待补充</option></select></label>
              <label><span>排序</span><select value={sortBy} onChange={(event) => setSortBy(event.target.value as SortOption)}><option value="name">按展示名</option><option value="username">按账号</option><option value="status">启用优先</option></select></label>
              {hasFilters ? <button type="button" className="teacher-filter-reset" onClick={resetFilters}>清除筛选</button> : null}
            </div>
            {loading ? <p>正在读取老师列表…</p> : visibleTeachers.length ? (
              <div className="teacher-list">
                {visibleTeachers.map((teacher) => (
                  <button type="button" className={`teacher-list-item${selected?.id === teacher.id ? ' selected' : ''}`} key={teacher.id} onClick={() => startEdit(teacher)}>
                    <span className="teacher-list-avatar">{chineseName(teacher.displayName).slice(0, 1) || '?'}</span>
                    <span className="teacher-list-content">
                      <span className="teacher-list-title"><strong>{chineseName(teacher.displayName) || '中文姓名待补充'}</strong><em className={`teacher-status ${teacher.active ? 'active' : 'inactive'}`}>{teacher.active ? '正常' : '已停用'}</em></span>
                      <small>英文名：{teacher.publicName || '未填写'} · 账号：{teacher.username}</small>
                      <span className="teacher-card-meta"><span>{teacher.employmentType === 'full_time' ? '全职' : teacher.employmentType === 'part_time' ? '兼职' : '任职类型待补充'}</span>{teacher.title ? <span>{teacher.title}</span> : null}</span>
                      <span className="teacher-subjects">{teacher.subjects.slice(0, 3).map((subject) => <span key={subject}>{subject}</span>)}{teacher.subjects.length > 3 ? <span>+{teacher.subjects.length - 3}</span> : null}{teacher.subjects.length === 0 ? <span>未填写科目</span> : null}</span>
                    </span>
                  </button>
                ))}
              </div>
            ) : <div className="teacher-no-results"><strong>没有找到符合条件的老师</strong><p>可以调整搜索词或清除筛选条件。</p>{hasFilters ? <button type="button" onClick={resetFilters}>清除筛选</button> : null}</div>}
            {!loading && filteredTeachers.length > PAGE_SIZE ? <div className="teacher-pagination"><button type="button" disabled={currentPage === 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>上一页</button><span>第 {currentPage} / {totalPages} 页</span><button type="button" disabled={currentPage === totalPages} onClick={() => setPage((value) => Math.min(totalPages, value + 1))}>下一页</button></div> : null}
          </section>
        </div>
        {editorOpen ? (
          <div className="teacher-editor-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeEditor(); }}>
            <section className="management-card teacher-editor" role="dialog" aria-modal="true" aria-labelledby="teacher-editor-title">
              <div className="teacher-editor-heading"><div><h2 id="teacher-editor-title">{creating ? '创建老师账号' : '编辑老师资料'}</h2>{selected ? <p>{selected.publicName} · {selected.username}</p> : null}</div><button type="button" onClick={closeEditor}>关闭</button></div>
              <form className="management-form" onSubmit={submit}>
                {error ? <div className="management-error" role="alert">{error}</div> : null}
                <label>登录账号<input {...validationProps('username')} value={form.username} onChange={(event) => updateField('username', event.target.value)} disabled={!creating} required />{fieldError('username')}</label>
                {creating ? <label>初始密码（选填）<input {...validationProps('password')} type="password" value={form.password} onChange={(event) => updateField('password', event.target.value)} minLength={6} placeholder="留空时使用 123456" />{fieldError('password')}</label> : null}
                <label>中文姓名<input {...validationProps('displayName')} value={form.displayName} onChange={(event) => updateField('displayName', event.target.value)} required />{fieldError('displayName')}</label>
                <label>报告展示名（选填）<input {...validationProps('publicName')} value={form.publicName} onChange={(event) => updateField('publicName', event.target.value)} placeholder="留空时使用老师姓名" />{fieldError('publicName')}</label>
                <label>任职类型<select {...validationProps('employmentType')} value={form.employmentType} onChange={(event) => updateField('employmentType', event.target.value)} required><option value="">请选择</option><option value="full_time">全职</option><option value="part_time">兼职</option></select>{fieldError('employmentType')}</label>
                <label>展示职位<input {...validationProps('title')} value={form.title} onChange={(event) => updateField('title', event.target.value)} />{fieldError('title')}</label>
                <label>简介摘要<textarea {...validationProps('summary')} value={form.summary} onChange={(event) => updateField('summary', event.target.value)} rows={3} /><small>{form.summary.trim().length}/500 字</small>{fieldError('summary')}</label>
                <label>老师简介（每行一条）<textarea {...validationProps('bio')} value={form.bio} onChange={(event) => updateField('bio', event.target.value)} rows={6} /><small>{form.bio.split(/\r?\n/).filter((item) => item.trim()).length}/20 条，每条最多 600 字；空行不计入</small>{fieldError('bio')}</label>
                <label>擅长科目（每行或逗号分隔）<textarea {...validationProps('subjects')} value={form.subjects} onChange={(event) => updateField('subjects', event.target.value)} rows={3} /><small>{form.subjects.split(/[,\n]/).filter((item) => item.trim()).length}/20 条，每条最多 80 字</small>{fieldError('subjects')}</label>
                {!creating ? <label className="management-checkbox"><input type="checkbox" checked={selected?.active ?? false} onChange={(event) => setSelected((current) => current ? { ...current, active: event.target.checked } : current)} /> 账号启用</label> : null}
                {!creating && selected ? <div className="teacher-assets"><div className="teacher-asset"><div className="teacher-asset-preview">{selected.photoUrl ? <img src={selected.photoUrl} alt={`${selected.displayName}职业照`} /> : <span>暂无职业照</span>}</div><label>老师职业照<input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading !== null} onChange={(event) => void uploadAsset('photo', event.target.files?.[0])} /></label><small>支持 JPG、PNG、WebP，最大 4MB</small>{uploading === 'photo' ? <em>上传中…</em> : null}</div><div className="teacher-asset"><div className="teacher-asset-preview qr">{selected.qrUrl ? <img src={selected.qrUrl} alt={`${selected.displayName}授课视频二维码`} /> : <span>暂无二维码</span>}</div><label>授课视频二维码<input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading !== null} onChange={(event) => void uploadAsset('qr', event.target.files?.[0])} /></label><small>支持 JPG、PNG、WebP，最大 3MB</small>{uploading === 'qr' ? <em>上传中…</em> : null}</div></div> : creating ? <p className="teacher-asset-note">创建账号后即可上传职业照和授课视频二维码。</p> : null}
                <div className="management-actions"><button type="submit" className="management-primary">保存</button><button type="button" onClick={closeEditor}>取消</button></div>
              </form>
            </section>
          </div>
        ) : null}
      </section>
    </main>
  );
}
