// 项目日历：按天登记开发记录，不同项目不同颜色
import { h, dateStr, todayStr, confirmDialog, toast } from './ui.js';
import { store, go, run, projectById, emit } from './store.js';
import { api } from './api.js';
import { openLogForm } from './log-form.js';

const DOW = ['一', '二', '三', '四', '五', '六', '日'];

function monthCells(month) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7; // 周一为首列
  const start = new Date(month.getFullYear(), month.getMonth(), 1 - offset);
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const total = Math.ceil((offset + last.getDate()) / 7) * 7;
  const cells = [];
  for (let i = 0; i < total; i += 1) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    cells.push({ date: dateStr(d), inMonth: d.getMonth() === month.getMonth(), day: d.getDate() });
  }
  return cells;
}

function shiftMonth(delta) {
  store.calMonth = new Date(store.calMonth.getFullYear(), store.calMonth.getMonth() + delta, 1);
  emit();
}

function dayPanel(byDate) {
  const logs = byDate[store.calDate] || [];
  const isToday = store.calDate === todayStr();
  return h('div', { class: 'panel day-panel' },
    h('h2', { class: 'panel-title' }, 'DAY.LOG // 当天记录'),
    h('div', { class: 'day-date' }, store.calDate, isToday ? ' · 今天' : ''),
    h('div', { class: 'hint', style: { marginBottom: '12px' } }, `${logs.length} 条记录`),
    logs.length
      ? logs.map((l) => {
        const p = projectById(l.projectId);
        return h('div', { class: 'log-item', style: { borderLeftColor: p ? p.color : '#2b3f2d' } },
          h('div', { class: 'log-item-head' },
            h('span', { class: 'log-item-project', onclick: () => p && go('project', { projectId: p.id }) },
              p ? p.name : '（已删除的项目）'),
            store.canEdit
              ? h('div', { class: 'log-actions' },
                h('button', { class: 'btn btn-small', onclick: () => openLogForm({ log: l }) }, '改'),
                h('button', {
                  class: 'btn btn-small btn-danger',
                  onclick: async () => {
                    if (!await confirmDialog('删除记录', `${l.date} 的这条记录删掉就找不回来了。`)) return;
                    await run(() => api.deleteLog(l.id));
                    toast('记录已删除');
                  },
                }, '删'))
              : null),
          h('div', { class: 'log-item-content' }, l.content));
      })
      : h('div', { class: 'empty' }, '这天还没有记录'),
    store.canEdit
      ? h('div', { class: 'actions' },
        h('button', { class: 'btn btn-primary', onclick: () => openLogForm({ date: store.calDate }) }, '+ 登记开发记录'))
      : h('div', { class: 'hint' }, '只读视图，不能登记记录'));
}

export function renderCalendar() {
  const byDate = {};
  for (const l of store.data.logs) (byDate[l.date] ||= []).push(l);
  const today = todayStr();
  const monthLabel = `${store.calMonth.getFullYear()} 年 ${store.calMonth.getMonth() + 1} 月`;

  const head = h('div', { class: 'cal-grid' }, DOW.map((d) => h('div', { class: 'cal-dow' }, d)));
  const body = h('div', { class: 'cal-grid' }, monthCells(store.calMonth).map((c) => {
    const logs = byDate[c.date] || [];
    const chips = logs.slice(0, 3).map((l) => {
      const p = projectById(l.projectId);
      return h('div', {
        class: 'cal-chip',
        style: { background: p ? p.color : '#555' },
        title: `${p ? p.name : ''}：${l.content}`,
      }, p ? p.name : '?');
    });
    if (logs.length > 3) chips.push(h('div', { class: 'cal-more' }, `+${logs.length - 3}`));
    return h('div', {
      class: `cal-day${c.inMonth ? '' : ' out'}${c.date === store.calDate ? ' selected' : ''}${c.date === today ? ' today' : ''}`,
      onclick: () => { store.calDate = c.date; emit(); },
    },
    h('div', { class: 'cal-num' },
      h('span', null, String(c.day)),
      c.date === today ? h('span', { class: 'today-flag' }, '今') : null),
    chips);
  }));

  return h('section', { class: 'cal-layout' },
    h('div', { class: 'panel' },
      h('div', { class: 'cal-head' },
        h('button', { class: 'btn', onclick: () => shiftMonth(-1) }, '◀'),
        h('div', { class: 'cal-title' }, monthLabel),
        h('button', { class: 'btn', onclick: () => shiftMonth(1) }, '▶'),
        h('button', {
          class: 'btn btn-small',
          onclick: () => {
            const now = new Date();
            store.calMonth = new Date(now.getFullYear(), now.getMonth(), 1);
            store.calDate = today;
            emit();
          },
        }, '今天')),
      head,
      body),
    dayPanel(byDate));
}
