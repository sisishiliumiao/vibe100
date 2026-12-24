// 全局状态：数据 + 当前视图
import { api } from './api.js';
import { toast, unlockToast, xpToast, levelUpToast, todayStr } from './ui.js';
import { iconSvg } from './icons.js';

export const store = {
  data: { projects: [], logs: [], stats: {}, player: null, achievements: [], palette: [] },
  admin: false,
  view: 'home',
  projectId: null,
  filter: 'all',
  calMonth: firstOfMonth(new Date()),
  calDate: todayStr(),
  heatProject: 'all',
};

function firstOfMonth(d) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

const subs = new Set();
export function subscribe(fn) {
  subs.add(fn);
}
export function emit() {
  subs.forEach((fn) => fn());
}

function apply(payload) {
  const { admin, newlyUnlocked, project, log, xpGain, levelUp, ...rest } = payload;
  store.data = {
    projects: rest.projects || [],
    logs: rest.logs || [],
    stats: rest.stats || {},
    player: rest.player || null,
    achievements: rest.achievements || [],
    palette: rest.palette || [],
  };
  if (admin !== undefined) store.admin = admin;
  (newlyUnlocked || []).forEach((id) => {
    const badge = store.data.achievements.find((a) => a.id === id);
    if (badge) unlockToast(badge, iconSvg(badge.icon, badge.tier));
  });
  if (xpGain > 0) xpToast(xpGain);
  if (levelUp && store.data.player) levelUpToast(store.data.player);
  emit();
}

export async function init() {
  apply(await api.state());
}

// 执行一次写操作；成功后用返回的最新数据刷新界面
export async function run(fn) {
  try {
    const payload = await fn();
    apply(payload);
    return payload;
  } catch (e) {
    toast(e.message, 'error');
    throw e;
  }
}

export function go(view, opts = {}) {
  store.view = view;
  if (opts.projectId !== undefined) store.projectId = opts.projectId;
  if (opts.calDate) store.calDate = opts.calDate;
  window.scrollTo({ top: 0 });
  emit();
}

export const projectById = (id) => store.data.projects.find((p) => p.id === id);
export const logsOf = (projectId) => store.data.logs.filter((l) => l.projectId === projectId);

// RPG 等级：经验值由服务端按数据推导（建项目/完成项目/登记记录/复活/解锁徽章）
export function playerStatus() {
  const p = store.data.player;
  const list = store.data.achievements;
  const total = list.length;
  const unlocked = list.filter((a) => a.unlockedAt).length;
  if (!p) return { unlocked, total, level: 1, maxLevel: 100, exp: 0, title: '新手开发者', nextTitle: null, xp: 0, cur: 0, need: 150 };
  return {
    unlocked,
    total,
    level: p.level,
    maxLevel: p.maxLevel || 100,
    exp: p.percent,
    title: p.title,
    nextTitle: p.nextTitle || null,
    xp: p.xp,
    cur: p.cur,
    need: p.need,
    parts: p.parts,
    badgeXp: p.badgeXp,
  };
}
