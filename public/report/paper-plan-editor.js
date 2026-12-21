import { calculateTotalHours, moveItem } from './course-plan-utils.js';

export function mountPlanEditor({ getCoursePlan, commitCoursePlan, onApply }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'paper-plan-dialog';
  dialog.setAttribute('aria-labelledby', 'paper-plan-heading');
  dialog.innerHTML = `
    <header><div><h2 id="paper-plan-heading">调整阶段规划</h2><p class="paper-plan-total"></p></div></header>
    <div class="paper-plan-body">
      <nav class="paper-plan-stage-list" aria-label="选择和排序阶段"></nav>
      <div class="paper-plan-scroll"></div>
    </div>
    <footer><button type="button" class="secondary-btn paper-plan-restore" data-restore-plan>恢复原始规划</button><p class="paper-plan-error" role="alert" hidden></p>
      <button type="button" class="secondary-btn" data-cancel-plan>取消</button>
      <button type="button" class="secondary-btn paper-plan-apply" data-apply-plan>应用到报告</button>
    </footer>`;
  document.body.append(dialog);
  const list = dialog.querySelector('.paper-plan-scroll');
  const stageList = dialog.querySelector('.paper-plan-stage-list');
  const total = dialog.querySelector('.paper-plan-total');
  const message = dialog.querySelector('.paper-plan-error');
  let plan, original;
  let activeStage = 0;


  function updateTotals() {
    plan.totalHours = calculateTotalHours(plan);
    total.textContent = `${plan.totalHours} 小时 · ${plan.stages.length} 个阶段`;
  }

  function input(value, label, update, multiline = false) {
    const field = document.createElement(multiline ? 'textarea' : 'input');
    field.setAttribute('aria-label', label);
    field.value = value ?? '';
    if (multiline) field.rows = 2;
    field.addEventListener('input', () => update(field.value));
    return field;
  }

  function action(text, label, handler, disabled = false) {
    const control = document.createElement('button');
    control.type = 'button';
    control.textContent = text;
    control.className = 'secondary-btn';
    control.setAttribute('aria-label', label);
    control.title = label;
    control.disabled = disabled;
    control.addEventListener('click', handler);
    return control;
  }

  function refresh(focusSelector) {
    const scrollTop = list.scrollTop;
    render();
    list.scrollTop = scrollTop;
    if (focusSelector) list.querySelector(focusSelector)?.focus();
  }

  function reorderStage(from, to, focusGrip = false) {
    if (from === to || to < 0 || to >= plan.stages.length) return;
    const selected = plan.stages[activeStage];
    plan.stages = moveItem(plan.stages, from, to);
    activeStage = plan.stages.indexOf(selected);
    const stageScroll = stageList.scrollTop;
    const stageScrollLeft = stageList.scrollLeft;
    refresh();
    stageList.scrollTop = stageScroll;
    stageList.scrollLeft = stageScrollLeft;
    if (focusGrip) stageList.querySelector(`[data-stage-grip="${to}"]`)?.focus({ preventScroll: true });
  }

  let drag = null;

  function closestStage(x, y) {
    const bounds = stageList.getBoundingClientRect();
    if (x < bounds.left - 16 || x > bounds.right + 16 || y < bounds.top - 16 || y > bounds.bottom + 16) return null;
    const horizontal = matchMedia('(max-width: 720px)').matches;
    const cursor = horizontal ? x : y;
    let nearest = null;
    let distance = Infinity;
    for (const row of stageList.children) {
      const rect = row.getBoundingClientRect();
      const gap = Math.abs(cursor - (horizontal ? rect.left + rect.width / 2 : rect.top + rect.height / 2));
      if (gap < distance) {
        nearest = row;
        distance = gap;
      }
    }
    return nearest;
  }

  function updateDropTarget() {
    if (!drag?.started) return;
    const bounds = stageList.getBoundingClientRect();
    const { x, y } = drag;
    const inside = x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
    if (inside) {
      if (stageList.scrollHeight > stageList.clientHeight + 1) {
        if (y - bounds.top < 30) stageList.scrollTop -= 8;
        if (bounds.bottom - y < 30) stageList.scrollTop += 8;
      }
      if (stageList.scrollWidth > stageList.clientWidth + 1) {
        if (x - bounds.left < 30) stageList.scrollLeft -= 8;
        if (bounds.right - x < 30) stageList.scrollLeft += 8;
      }
    }
    const target = inside ? closestStage(x, y) : null;
    if (drag.target !== target) {
      drag.target?.removeAttribute('data-drop');
      drag.target = target;
      if (target) {
        const index = Number(target.dataset.stageItem);
        if (index !== drag.from) target.dataset.drop = index < drag.from ? 'before' : 'after';
      }
    }
    drag.frame = requestAnimationFrame(updateDropTarget);
  }

  stageList.addEventListener('pointerdown', event => {
    const grip = event.target.closest('[data-stage-grip]');
    if (!grip || event.button !== 0 || drag || plan.stages.length < 2) return;
    drag = { grip, from: Number(grip.dataset.stageGrip), pointer: event.pointerId,
      originX: event.clientX, originY: event.clientY, started: false, target: null, frame: 0 };
    grip.setPointerCapture(event.pointerId);
  });

  stageList.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.pointer) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (drag.started || Math.hypot(drag.x - drag.originX, drag.y - drag.originY) < 5) return;
    drag.started = true;
    drag.grip.closest('.paper-plan-stage-item').classList.add('paper-plan-dragging');
    updateDropTarget();
  });

  function finishStageDrag(event) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const { grip, from, started, target, frame } = drag;
    drag = null;
    cancelAnimationFrame(frame);
    grip.closest('.paper-plan-stage-item')?.classList.remove('paper-plan-dragging');
    target?.removeAttribute('data-drop');
    if (event.type !== 'pointerup' || !started) return;
    const destination = closestStage(event.clientX, event.clientY);
    const suppressClick = (event) => {
      if (event.detail === 0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    stageList.addEventListener('click', suppressClick, true);
    setTimeout(() => stageList.removeEventListener('click', suppressClick, true), 0);
    if (destination && stageList.contains(destination)) reorderStage(from, Number(destination.dataset.stageItem), true);
  }

  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    stageList.addEventListener(type, finishStageDrag);
  }

  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const openMenu = dialog.querySelector('.ant-dropdown-trigger[aria-expanded="true"], .ant-select [role="combobox"][aria-expanded="true"]');
    if (openMenu) event.preventDefault();
  }, true);

  dialog.addEventListener('close', () => {
    if (drag) finishStageDrag({ type: 'pointercancel', pointerId: drag.pointer });
  });

  stageList.addEventListener('keydown', event => {
    const grip = event.target.closest('[data-stage-grip]');
    const delta = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
    if (!grip || !delta) return;
    event.preventDefault();
    const from = Number(grip.dataset.stageGrip);
    reorderStage(from, from + delta, true);
  });

  function render() {
    updateTotals();
    message.hidden = true;
    list.replaceChildren();
    activeStage = Math.min(activeStage, plan.stages.length - 1);
    stageList.replaceChildren();
    for (const [index, stage] of plan.stages.entries()) {
      const stageControl = action('', `编辑阶段 ${index + 1}`, () => {
        activeStage = index;
        render();
        list.scrollTop = 0;
        stageList.querySelector('[aria-current]')?.focus({ preventScroll: true });
      });
      stageControl.className = 'paper-plan-stage-choice';
      stageControl.dataset.stageGrip = index;
      stageControl.setAttribute('aria-description', '可拖动整行，也可用方向键排序');
      stageControl.title = stage.title;
      if (index === activeStage) stageControl.setAttribute('aria-current', 'true');
      const number = document.createElement('span');
      number.className = 'paper-stage-number';
      number.textContent = String(index + 1).padStart(2, '0');
      const label = document.createElement('span');
      label.className = 'paper-stage-choice-label';
      label.textContent = stage.title || `阶段 ${index + 1}`;
      stageControl.append(number, label);
      const item = document.createElement('div');
      item.className = 'paper-plan-stage-item';
      item.dataset.stageItem = index;
      const arrows = document.createElement('div');
      arrows.className = 'paper-plan-arrows';
      for (const [delta, label] of [[-1, '上移'], [1, '下移']]) {
        const next = index + delta;
        arrows.append(action(delta < 0 ? '↑' : '↓', `${label}阶段 ${index + 1}`,
          () => reorderStage(index, next, true), next < 0 || next >= plan.stages.length));
      }
      item.append(arrows, stageControl);
      stageList.append(item);
    }
    const stageIndex = activeStage;
    const stage = plan.stages[stageIndex];
    const group = document.createElement('section');
    group.dataset.planStage = stageIndex;
    const title = document.createElement('header');
    title.className = 'paper-plan-stage';
    const badge = document.createElement('strong');
    badge.textContent = `阶段 ${stageIndex + 1}`;
    const stageName = input(stage.title, `阶段 ${stageIndex + 1} 名称`, (value) => { stage.title = value; });
    stageName.dataset.stageName = '';
    stageName.maxLength = 100;
    stageName.addEventListener('input', () => {
      stageList.querySelector('[aria-current] .paper-stage-choice-label').textContent = stageName.value || `阶段 ${stageIndex + 1}`;
    });
    const hours = document.createElement('strong');
    hours.textContent = `${calculateTotalHours({ stages: [stage] })} 小时`;
    title.append(badge, stageName, hours);
    group.append(title);
    const fields = document.createElement('div');
    fields.className = 'paper-plan-new-fields paper-stage-edit-fields';
    function addField(value, label, limit, update) {
      const control = input(value, label, update, true);
      control.maxLength = limit;
      const field = document.createElement('label');
      const caption = document.createElement('span');
      caption.textContent = label;
      field.append(caption, control);
      fields.append(field);
    }
    const descriptionField = stage.parentDescription ? 'parentDescription' : 'description';
    addField(stage[descriptionField], '阶段重点', 180, value => {
      if (descriptionField === 'parentDescription' && !value.trim()) delete stage.parentDescription;
      else stage[descriptionField] = value;
    });
    if (stage.assessment) {
      addField(stage.assessment.objective, '阶段目标', 100, value => { stage.assessment.objective = value; });
      addField(stage.assessment.task, '阶段测重点', 120, value => { stage.assessment.task = value; });
    }
    group.append(fields);
    list.append(group);
  }

  const restore = dialog.querySelector('[data-restore-plan]');
  restore.addEventListener('click', () => {
    if (!window.confirm('用原始规划替换这张清单里的内容？')) return;
    plan = structuredClone(original);
    refresh();
  });
  dialog.querySelector('[data-cancel-plan]').addEventListener('click', () => dialog.close());
  dialog.querySelector('[data-apply-plan]').addEventListener('click', () => {
    const invalidStage = plan.stages.findIndex(stage => !stage.title.trim() || (stage.assessment && !String(stage.assessment.task || '').trim()));
    if (invalidStage !== -1) {
      activeStage = invalidStage;
      render();
      message.textContent = !plan.stages[invalidStage].title.trim() ? '请填写阶段名称。' : '请填写阶段测重点。';
      message.hidden = false;
      return;
    }
    commitCoursePlan(plan);
    dialog.close();
    onApply();
  });

  return (stageIndex = 0) => {
    ({ plan, original } = getCoursePlan());
    activeStage = stageIndex;
    restore.hidden = !original;
    render();
    dialog.showModal();
    list.scrollTop = 0;
  };
}
