// 入口：导航、渲染调度、管理员登录
import { store, init, subscribe, go, playerStatus } from './store.js';
import { api, setToken } from './api.js';
import { h, openModal, toast } from './ui.js';
import { renderHome } from './view-home.js';
import { renderCalendar } from './view-calendar.js';
import { renderHeatmap } from './view-heatmap.js';
import { renderAchievements } from './view-achievements.js';
import { renderProject } from './view-project.js';

const VIEWS = {
  home: renderHome,
  calendar: renderCalendar,
  heatmap: renderHeatmap,
  achievements: renderAchievements,
  project: renderProject,
};

const app = document.getElementById('app');
const authBtn = document.getElementById('auth-btn');
const lvChip = document.getElementById('lv-chip');
const footerInfo = document.getElementById('footer-info');

function render() {
  const view = VIEWS[store.view] || renderHome;
  app.replaceChildren(view());
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === store.view);
  });
  const ps = playerStatus();
  lvChip.textContent = `LV.${ps.level}`;
  authBtn.textContent = store.admin ? '退出管理' : '管理员登录';
  footerInfo.textContent = `${store.admin ? '管理员模式' : '访客模式（只读）'} · 项目 ${store.data.projects.length}/100 · 徽章 ${ps.unlocked}/${ps.total}`;
}

function openLogin() {
  const err = h('div', { class: 'err' });
  const pass = h('input', { class: 'input', type: 'password', placeholder: '管理员口令' });
  const submit = async () => {
    try {
      const { token } = await api.login(pass.value);
      setToken(token);
      await init();
      toast('已进入管理员模式');
      close();
    } catch (e) {
      err.textContent = e.message;
    }
  };
  pass.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  const { close } = openModal('管理员登录', h('div', null,
    h('div', { class: 'field' }, h('label', null, '口令'), pass),
    h('div', { class: 'hint' }, '登录后可以新建/编辑项目、登记开发记录。访客只能看。'),
    err,
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: () => close() }, '取消'),
      h('button', { class: 'btn btn-primary', onclick: submit }, '登录'))));
}

authBtn.addEventListener('click', async () => {
  if (!store.admin) return openLogin();
  try {
    await api.logout();
  } catch (e) { /* 会话已失效，忽略 */ }
  setToken('');
  await init();
  toast('已退出管理员模式');
});

document.getElementById('nav').addEventListener('click', (e) => {
  const btn = e.target.closest('.nav-btn');
  if (btn) go(btn.dataset.view);
});

document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea, select') || document.querySelector('.modal-backdrop')) return;
  const map = { 1: 'home', 2: 'calendar', 3: 'heatmap', 4: 'achievements' };
  if (map[e.key]) go(map[e.key]);
});

subscribe(render);

init()
  .then(render)
  .catch((e) => {
    app.replaceChildren(h('div', { class: 'panel' },
      h('h2', { class: 'panel-title' }, '启动失败'),
      h('p', { style: { color: 'var(--red)' } }, e.message)));
  });
