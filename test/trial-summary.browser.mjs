import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { buildFallbackReport } from '../public/report/report-domain.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ channel: process.env.REPORT_TEST_BROWSER_CHANNEL || 'chrome' });
const page = await browser.newPage({viewport:{width:1440,height:1000}});
page.setDefaultTimeout(6000);
const input = {
  source:'ai', subjectCode:'ap_calculus_bc', studentName:'陈同学', targetScore:'5', examDate:'2027年5月',
  currentScore:'3', totalHours:50, planningScenario:'synchronous', planningFocusAreas:[], includeExamTraining:true,
  teacherNotes:'学生能独立完成多项式求导。建议每周 2 次，每次 1.5–2 小时。'
};
const report = buildFallbackReport(input.subjectCode,input);
Object.assign(report,{
  generationInput:input,
  overview:'陈同学能独立完成多项式求导，也能解释导数与切线斜率的关系。遇到含有两个变量的方程时，他起初漏写了一个求导步骤。',
  classroomStatus:'老师请他先圈出含有 y 的项后，他能自行找出漏项，并在下一道同类题中独立写出完整步骤。',
  currentFocus:'隐函数求导时容易漏用链式法则。对 y² 求导时，陈同学写出了 2y，却漏乘了 dy/dx。这一步会影响后面求出的切线斜率。\n英文题干中的两种变化率容易混淆。题目问的是第 3 分钟时的水位上升速度，他算成了前 3 分钟的平均速度。'
});
const assessment = {
  objective:'先标出随 x 变化的量，再逐项求导。读英文应用题时，先判断问题指向某个时刻还是一段时间，再选择计算方法。',
  task:'用两道隐函数求导题和两道英文情境题复测。学生先独立作答，再口头解释每道题的解题依据。',
  target:'独立做对至少 3 道题，能说明何时需要乘以 dy/dx，并能区分瞬时变化率和平均变化率。',
  adjustment:'如果仍有漏项，下一次课先用同类题练习自查。若问题集中在英文读题，下一步改用成对题干练习辨认时间条件。'
};
const first = report.coursePlan.stages[0];
const record = {id:'d9428888-122b-4e5f-a3d6-5270e4fd5f3e',subject:'AP Calculus BC',student_name:input.studentName,target_score:'5',current_score:'3',exam_date_text:input.examDate,report_data:report,course_plan:report.coursePlan,teacher_snapshot:{displayName:'林老师'},sales_follow_up:report.salesFollowUp,status:'completed',updated_at:new Date().toISOString()};
await page.route('**/api/**', route=>{
  const url=new URL(route.request().url());
  const json=url.pathname==='/api/me'?{accountId:'sample',displayName:'林老师'}:url.searchParams.has('id')?{report:record}:{reports:[record]};
  return route.fulfill({json});
});
try {
  for(const hours of [[8,14,18,10],[2],[0.5,4,5.5],Array(20).fill(3)]) {
    report.coursePlan.stages=hours.map((duration,i)=>({...first,title:['导数应用','积分与微分方程','级数与参数方程','综合模拟'][i]||'练习',assessment,lessons:[{...first.lessons[0],duration}]}));
    report.coursePlan.totalHours=input.totalHours=hours.reduce((a,b)=>a+b,0);
    if(hours.length===20){
      for(const [key,max] of Object.entries({overview:500,classroomStatus:160,currentFocus:180})) report[key]=report[key].repeat(10).slice(0,max);
      input.learningGoal='掌握导数综合题和级数判别'.repeat(8);
      for(const [key,max] of Object.entries({objective:100,task:120,target:100,adjustment:120})) assessment[key]=assessment[key].repeat(5).slice(0,max);
    }
    await page.goto(process.env.REPORT_TEST_URL+'/report/index.html');
    await page.getByRole('button',{name:'历史报告',exact:true}).click();
    await page.locator('[data-history-id]').click();
    await page.locator('#parent-report.layout-edit-mode').waitFor();
    await page.getByRole('button',{name:'家长版预览'}).click();
    await page.emulateMedia({media:'print'});
    const sheet=page.locator('#parent-report .summary-page');
    assert.equal(await sheet.count(),1);
    assert.match(await sheet.locator('.trial-row h3').last().textContent(), /近期学习重点与建议/);
    assert.equal(await page.locator('#parent-report a[href="#report-plan-overview"] b').textContent(), '整体课程规划');
    const headings = await page.locator('#parent-report .reference-plan-page h2').allTextContents();
    assert.equal(headings[0], '整体课程规划');
    assert.ok(headings.slice(1).every(title => title === '整体课程规划（续）'));
    const metrics=await sheet.evaluate(el=>({
      gap:el.querySelector('footer').getBoundingClientRect().top-el.querySelector('.trial-row:last-child').getBoundingClientRect().bottom,
      mode:el.className, scale:el.style.getPropertyValue('--trial-scale'),
      overflow:el.scrollWidth>el.clientWidth+1
    }));
    console.log(hours.length,metrics);
    assert.ok(metrics.gap>=0 && !metrics.overflow);
    assert.equal(await sheet.locator('#overview-text').textContent(),report.overview);
    assert.ok((await sheet.locator('.trial-stats').textContent()).includes(hours[0]+' 小时'));
    if(process.env.TRIAL_SAMPLE && hours.length===4) await page.pdf({path:process.env.TRIAL_SAMPLE,preferCSSPageSize:true,printBackground:true,pageRanges:'3'});
    await page.emulateMedia({media:'screen'});
  }
} finally {await browser.close();}
