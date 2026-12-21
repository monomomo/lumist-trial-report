import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { allocatePhaseHours } from '../lib/reports/phase-planning.ts';

for (const hours of [18, 22]) {
  const stages = [hours, 20, 10].map((value, index) => ({ title:'测试', hours:value, unitCodes:[], trainingKind:index === 2 ? 'mock' : 'knowledge' }));
  const adjusted = allocatePhaseHours(stages, 50, true);
  assert.equal(adjusted.reduce((sum, stage) => sum + stage.lessons[0].duration, 0), 50);
  assert.equal(adjusted[2].lessons[0].duration, 10);
  assert.equal(allocatePhaseHours(stages, 50, false), null);
}

const root = new URL('../', import.meta.url);
const fixtures = {
  '@/lib/auth/current-user': 'export const AUTH_STATUS={SUPABASE_NOT_CONFIGURED:"off",NOT_AUTHENTICATED:"no"}; export async function getAuthResult(){return {status:"yes",user:{id:"local-test",role:"teacher"}}}',
  'next/server': 'export const NextResponse=Response;',
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(fixtures, specifier)) return { url:`data:text/javascript,${encodeURIComponent(fixtures[specifier])}`, shortCircuit:true };
    if (specifier.startsWith('@/') || (specifier.startsWith('.') && context.parentURL?.startsWith(root.href) && !context.parentURL.includes('/node_modules/'))) {
      const candidate = specifier.startsWith('@/') ? new URL(specifier.slice(2), root) : new URL(specifier, context.parentURL);
      const localPath = fileURLToPath(candidate);
      for (const filename of [localPath, `${localPath}.ts`, `${localPath}.js`, localPath.replace(/\.js$/, '.ts')]) {
        if (existsSync(filename) && /\.(?:ts|js|mjs)$/.test(filename)) return next(pathToFileURL(filename).href, context);
      }
    }
    return next(specifier, context);
  },
});

const summary = {
  overview:'学生正在同步学习极限与连续性，本次聚焦图像判断。',
  classroomStatus:'课堂上通过图像讨论了左右极限的区别。',
  strength:'能够指出图像在连接点左右呈现的不同趋势。',
  currentFocus:'补充分段函数在连接点的连续性判断。',
  lessonTitle:'根据图像判断函数连续性',
  lessonSummary:'根据图像讨论左右极限、函数值和连续性三者的关系。',
  performance:'学生能解释图像特征，连接点的函数值判断需要练习。',
  outcomes:['认识到左右极限要分别从图像中读取。'],
  priorityAreas:['左右极限判断','分段函数连续性'],
};
const assessment = {
  objective:'能独立判断函数在连接点是否连续。',
  examValue:'用于解释分段函数在指定点的连续性。',
  targetMasteryPercent:null,
  task:'检查左右极限与函数值是否一致。',
  target:'能写出连续性判断依据。',
  adjustment:'复练连接处存在跳跃的图像。',
};
const lessonA = {sourceNumber:'1',duration:0.5,theme:'读取图像',content:'对照不同方向读取左右极限并描述变化趋势。',sourceText:'原表第1课：用图像分别读取左右极限。'};
const lessonB = {sourceNumber:'2',duration:1.5,theme:'连接点判断',content:'分别求左右极限与函数值，并说明不连续的原因。',sourceText:'原表第2课：求分段函数在连接处的极限及函数值。'};
const extraction = {title:'阶段测试 Excel',declaredLessonCount:2,declaredTotalHours:2,
  stages:[{title:'极限与连续性',description:'图像和分段函数',declaredLessonCount:2,declaredHours:2,lessons:[lessonA,lessonB]}],corrections:[],ambiguities:[]};
const calls = [];
let plannedHours = 2;
let unitCode = 'calc_u1';
let badUploadIndexes = false;
const server = createServer(async (request, response) => {
  let json;
  try {
    let body = '';
    for await (const chunk of request) body += chunk;
    json = JSON.parse(body);
    const name = json.text.format.name;
    calls.push(name);
    let output;
    if (name === 'teacher_feedback_review') {
      output = {notes:common.teacherNotes,missing:[],schoolExams:[],scenario:'synchronous',focus:['knowledge_foundation','experimental_inquiry','invalid'],totalHours:30,examTraining:null};
    } else if (name === 'trial_report_phase_plan') {
      assert.match(json.input[0].content, /不返回 lessons/);
      assert.ok(!Object.hasOwn(json.text.format.schema.properties.stages.items.properties, 'lessons'));
      assert.doesNotMatch(json.input[1].content,/lessonCount|lessonDurations/);
      output = { ...summary, rationale:'根据阶段测中对左右极限和函数值的判断表现调整复习重点。',
        stages:[{title:'极限与连续性',description:'根据图像与分段函数判断连接点的连续性。',hours:plannedHours,unitCodes:[JSON.parse(json.input[1].content).satAreas?.[0].code ?? unitCode],trainingKind:'knowledge',assessment}] };
    } else if (name === 'uploaded_course_plan') {
      assert.match(json.input[1].content, /\[工作表：.+\]/);
      output = extraction;
    } else if (name === 'uploaded_plan_trial_summary') {
      output = summary;
    } else if (name === 'uploaded_plan_phase_summaries') {
      const stages = JSON.parse(json.input[1].content);
      assert.ok([2,5].includes(stages[0].hours));
      assert.match(stages[0].topics[1], /分别求左右极限与函数值/);
      output = {phases:[{index:badUploadIndexes ? 1 : 0,description:'使用图像和分段函数判断连接点是否连续。',assessment}]};
    } else throw new Error(`Unexpected test schema: ${name}`);
    response.writeHead(200, {'Content-Type':'application/json'});
    response.end(JSON.stringify({object:'response',id:'resp_test_local',status:'completed',output:[{
      id:'msg_test_local',status:'completed',type:'message',role:'assistant',
      content:[{type:'output_text',text:JSON.stringify(output),annotations:[]}],
    }]}));
  } catch (error) {
    response.writeHead(500, {'Content-Type':'application/json'});
    response.end(JSON.stringify({error:{message:error.message}}));
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
process.env.OPENAI_API_KEY = 'local-placeholder';
process.env.OPENAI_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`;
process.env.OPENAI_MODEL = 'test-model';

const common = {subjectCode:'ap_calculus_ab',studentName:'流程测试',totalHours:2,currentScore:'',targetScore:'5',
  examDate:'2027年5月',planningScenario:'synchronous',teacherNotes:'试听课上根据图像讨论左右极限及函数值，学生能读出变化趋势，后续需要练习分段函数在连接点的判断。'};
const post = (payload) => new Request('http://localhost/test', {method:'POST',body:JSON.stringify(payload),headers:{'Content-Type':'application/json'}});
try {
  const [batch, generate, parse, {buildLockedPlan}, {reportCreateSchema}] = await Promise.all([
    import('../app/api/generate-report-batch/route.ts'),
    import('../app/api/generate-report/route.ts'),
    import('../app/api/parse-course-plan/route.ts'),
    import('../lib/course-plan-upload/schema.ts'),
    import('../lib/reports/schema.ts'),
  ]);
  const { reviewTeacherFeedback, confirmedTotalHours } = await import('../lib/reports/batch-generation.ts');
  assert.equal(confirmedTotalHours(['前期安排 4—6课时','本节课 1 小时'],6),null);
  assert.equal(confirmedTotalHours(['总计 20 小时','总课时30小时'],30),null);
  assert.equal(confirmedTotalHours(['总课时 25.5 小时'],25.5),25.5);
  assert.equal(confirmedTotalHours(['每周两次，每次2小时'],2),null);
  const reviewed = await reviewTeacherFeedback({subject:common.subjectCode, internal:'同步学习，总课时30小时，优先补齐基础。',family:common.teacherNotes});
  assert.equal(reviewed.totalHours,30);
  assert.deepEqual(reviewed.focus,['knowledge_foundation']);
  assert.equal(calls.pop(),'teacher_feedback_review');
  console.log('PASS: feedback extracts subject-specific planning and rejects ambiguous hours');
  for (const operation of ['outline', 'stage']) {
    assert.equal((await batch.POST(post({...common,operation,lessonCount:2}))).status,400);
  }
  assert.equal((await generate.POST(post({...common,lessonCount:2}))).status,400);
  assert.deepEqual(calls, []);
  let result = await batch.POST(post({...common,operation:'plan'}));
  assert.equal(result.status, 200, JSON.stringify(await result.clone().json()));
  const planned = await result.json();
  assert.deepEqual(calls, ['trial_report_phase_plan']);
  assert.deepEqual(planned.coursePlan.stages[0].lessons.map(lesson => lesson.duration), [2]);
  assert.ok(planned.coursePlan.stages[0].lessons.every(lesson => !lesson.content && !lesson.goal && !lesson.difficulty));
  assert.equal(planned.coursePlan.stages[0].assessment.targetMasteryPercent, undefined);
  assert.ok(planned.coursePlan.stages[0].assessment.examWeight);
  const save = reportCreateSchema.safeParse({studentName:common.studentName,subject:'AP Calculus AB',currentScore:'',targetScore:'5',
    examDate:common.examDate,teacherNotes:common.teacherNotes,reportData:planned.summary,coursePlan:planned.coursePlan,
    salesFollowUp:{positive:'测试',urgent:'测试',angle:'测试',script:'测试'}});
  assert.equal(save.success, true, JSON.stringify(save.error?.issues));
  plannedHours = 9.5;
  result = await batch.POST(post({...common,totalHours:10,operation:'plan'}));
  assert.equal((await result.json()).coursePlan.stages[0].lessons[0].duration,10);
  result = await batch.POST(post({...common,totalHours:5,subjectCode:'sat_math',targetScore:'750',satMathHours:{algebra:5,advanced_math:0,geometry_trigonometry:0,problem_solving_data_analysis:0,integrated_practice:0},operation:'plan'}));
  assert.equal(result.status,200,JSON.stringify(await result.clone().json()));
  assert.equal((await result.json()).coursePlan.stages[0].lessons[0].duration,5);
  plannedHours = undefined;
  result = await batch.POST(post({...common,operation:'plan'}));
  const incomplete = await result.json();
  assert.equal(incomplete.error,'MODEL_FIELDS_INVALID');
  assert.equal(incomplete.issues[0].path,'stages.0.hours');
  plannedHours = 1;
  result = await batch.POST(post({...common,operation:'plan'}));
  assert.equal((await result.json()).error, 'PHASE_HOURS_MISMATCH');
  plannedHours = 2;
  unitCode = 'chem_u1';
  result = await batch.POST(post({...common,operation:'plan'}));
  assert.equal((await result.json()).error, 'INVALID_UNIT_CODE');
  unitCode = 'calc_u1';
  result = await batch.POST(post({...common,operation:'plan',includeExamTraining:true}));
  assert.equal((await result.json()).error, 'EXAM_TRAINING_LESSON_COUNT_MISMATCH');
  console.log('PASS: AI endpoint uses a single phase response and rejects wrong hours, wrong syllabus and insufficient exam training');

  let lockedCoursePlan = buildLockedPlan(extraction);
  for (const teacherNotes of ['', '仅有考试安排', '【校内考试】{"name":"期末考试","scope":"函数与导数"}']) {
    const form = new FormData();
    form.append('file', new File(['sample'], 'test.xlsx'));
    form.append('subjectCode', common.subjectCode);
    if (teacherNotes) form.append('teacherNotes', teacherNotes);
    const blocked = await parse.POST(new Request('http://localhost/test', {method:'POST',body:form}));
    assert.equal(blocked.status, 400);
    assert.equal((await blocked.json()).error, 'UPLOAD_FEEDBACK_REQUIRED');
    const generated = await generate.POST(post({...common,teacherNotes,planningSource:'upload',lockedCoursePlan}));
    assert.equal(generated.status,400);
  }
  if (process.env.REPORT_TEST_XLSX) {
    const form = new FormData();
    form.append('teacherNotes', common.teacherNotes);
    form.append('file', new File([await readFile(process.env.REPORT_TEST_XLSX)], 'test.xlsx'));
    form.append('subjectCode', common.subjectCode);
    result = await parse.POST(new Request('http://localhost/test', {method:'POST',body:form}));
    assert.equal(result.status, 200);
    const parsed = await result.json();
    assert.deepEqual(parsed.lockedPlan, lockedCoursePlan);
    lockedCoursePlan = parsed.lockedPlan;
    console.log('PASS: actual XLSX bytes reached the upload extractor and produced a validated locked plan using the local model fixture');
  }
  const extended = structuredClone(lockedCoursePlan);
  extended.stages[0].lessons[1].duration = 4.5;
  extended.totalHours = 5;
  const longUpload = await generate.POST(post({...common,totalHours:5,planningSource:'upload',lockedCoursePlan:extended}));
  assert.equal(longUpload.status,200,JSON.stringify(await longUpload.clone().json()));
  const longStage = (await longUpload.json()).report.coursePlan.stages[0];
  assert.deepEqual(longStage.lessons,extended.stages[0].lessons);
  assert.ok(longStage.parentDescription);
  const uploaded = await generate.POST(post({...common,planningSource:'upload',lockedCoursePlan}));
  assert.equal(uploaded.status, 200, JSON.stringify(await uploaded.clone().json()));
  const report = (await uploaded.json()).report;
  assert.deepEqual(report.coursePlan.stages[0].lessons, lockedCoursePlan.stages[0].lessons);
  assert.match(report.coursePlan.stages[0].parentDescription, /判断连接点/);
  assert.equal(report.coursePlan.stages[0].assessment.targetMasteryPercent, undefined);
  assert.deepEqual(calls.slice(-2), ['uploaded_plan_trial_summary','uploaded_plan_phase_summaries']);
  badUploadIndexes = true;
  const fallback = await generate.POST(post({...common,planningSource:'upload',lockedCoursePlan}));
  assert.equal(fallback.status, 200);
  const fallbackReport = (await fallback.json()).report;
  assert.equal(fallbackReport.coursePlan.stages[0].parentDescription, undefined);
  assert.deepEqual(fallbackReport.coursePlan.stages[0].lessons, lockedCoursePlan.stages[0].lessons);
  assert.ok(fallbackReport.qualityReview.modelWarnings.some(warning => warning.includes('第 1 阶段')));
  console.log('PASS: uploaded phases use the Excel topics without altering lesson detail, even when the model returns a wrong index');
} finally {
  await new Promise(resolve => server.close(resolve));
}
