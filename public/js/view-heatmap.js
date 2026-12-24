// 开发热力图：按天统计开发记录数
import { h, dateStr, todayStr } from './ui.js';
import { store, go, projectById, emit } from './store.js';

const WEEKS = 52;
const DOW = ['一', '', '三', '', '五', '', '日'];

function addDays(d, n) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

function streaks(dates) {
  const sorted = [...dates].sort();
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const ds of sorted) {
    run = prev && dateStr(addDays(new Date(prev), 1)) === ds ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = ds;
  }
  let current = 0;
  let cursor = dates.has(todayStr()) ? new Date() : addDays(new Date(), -1);
  while (dates.has(dateStr(cursor))) {
    current += 1;
    cursor = addDays(cursor, -1);
  }
  return { longest, current };
}

function level(n) {
  if (!n) return '';
  if (n === 1) return ' l1';
  if (n === 2) return ' l2';
  if (n <= 4) return ' l3';
  return ' l4';
}

function statBox(label, value) {
  return h('div', { class: 'stat' },
    h('div', { class: 'stat-label' }, label),
    h('div', { class: 'stat-value cyan' }, String(value)));
}

export function renderHeatmap() {
  const { logs, projects } = store.data;
  const filterId = store.heatProject;
  const list = filterId === 'all' ? logs : logs.filter((l) => l.projectId === filterId);

  const byDate = {};
  for (const l of list) (byDate[l.date] ||= []).push(l);

  const now = new Date();
  const monday = addDays(now, -((now.getDay() + 6) % 7));
  const start = addDays(monday, -(WEEKS - 1) * 7);

  const detail = h('div', { class: 'heat-detail hint' }, '把鼠标移到格子上看当天做了什么；点击格子跳到日历。');

  const cells = [];
  const monthLabels = [];
  let lastMonth = -1;
  for (let w = 0; w < WEEKS; w += 1) {
    const weekMonday = addDays(start, w * 7);
    const m = weekMonday.getMonth();
    if (m !== lastMonth) {
      monthLabels.push(h('span', { style: { left: `${w * 16}px` } }, `${m + 1}月`));
      lastMonth = m;
    }
    for (let d = 0; d < 7; d += 1) {
      const date = addDays(weekMonday, d);
      const ds = dateStr(date);
      const future = ds > todayStr();
      const dayLogs = byDate[ds] || [];
      const cell = h('div', {
        class: `heat-cell${level(dayLogs.length)}${ds === todayStr() ? ' today' : ''}`,
        style: future ? { visibility: 'hidden' } : null,
      });
      if (!future) {
        cell.addEventListener('mouseenter', () => {
          detail.replaceChildren(
            h('div', { style: { color: 'var(--amber)' } }, `${ds} · ${dayLogs.length} 条记录`),
            ...dayLogs.map((l) => {
              const p = projectById(l.projectId);
              return h('div', null,
                h('span', { style: { color: p ? p.color : 'var(--dim)' } }, p ? `[${p.name}] ` : ''),
                l.content);
            }));
        });
        cell.addEventListener('click', () => {
          store.calMonth = new Date(date.getFullYear(), date.getMonth(), 1);
          go('calendar', { calDate: ds });
        });
      }
      cells.push(cell);
    }
  }

  const dates = new Set(Object.keys(byDate));
  const { longest, current } = streaks(dates);

  return h('section', null,
    h('div', { class: 'panel' },
      h('h2', { class: 'panel-title' }, 'HEATMAP // 最近 52 周'),
      h('div', { class: 'toolbar', style: { margin: '0 0 12px' } },
        h('button', {
          class: `chip${filterId === 'all' ? ' active' : ''}`,
          onclick: () => { store.heatProject = 'all'; emit(); },
        }, `全部项目 ${logs.length}`),
        projects.map((p) => h('button', {
          class: `chip${filterId === p.id ? ' active' : ''}`,
          onclick: () => { store.heatProject = p.id; emit(); },
        }, p.name))),
      h('div', { class: 'heat-scroll' },
        h('div', { class: 'heat' },
          h('div', { class: 'heat-months', style: { width: `${WEEKS * 16}px`, marginLeft: '28px' } }, monthLabels),
          h('div', { class: 'heat-body' },
            h('div', { class: 'heat-days' }, DOW.map((d) => h('div', null, d))),
            h('div', { class: 'heat-grid' }, cells)))),
      h('div', { class: 'heat-legend' },
        '少',
        h('div', { class: 'heat-cell' }),
        h('div', { class: 'heat-cell l1' }),
        h('div', { class: 'heat-cell l2' }),
        h('div', { class: 'heat-cell l3' }),
        h('div', { class: 'heat-cell l4' }),
        '多'),
      detail),

    h('div', { class: 'heat-stats' },
      statBox('有记录的天数', dates.size),
      statBox('最长连续', `${longest} 天`),
      statBox('当前连续', `${current} 天`),
      statBox('记录总数', list.length)));
}
