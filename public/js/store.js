// 全局状态：数据 + 当前视图
import { api, cloud } from './api.js';
import { toast, unlockToast, xpToast, levelUpToast, todayStr } from './ui.js';
import { iconSvg } from './icons.js';

export const store = {
  data: { projects: [], logs: [], stats: {}, player: null, achievements: [], palette: [] },
  mode: 'guest', // own = 自己的数据 | shared = 看别人的公开主页 | guest = 未登录
  canEdit: false,
  user: null,
  profile: null,
  ownerName: '',
  shareError: '',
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
  const {
    newlyUnlocked, xpGain, levelUp, mode, canEdit, profile, ownerName, user, shareError, ...rest
  } = payload;
  store.data = {
    projects: rest.projects || [],
    logs: rest.logs || [],
    stats: rest.stats || {},
    player: rest.player || null,
    achievements: rest.achievements || [],
    palette: rest.palette || [],
  };
  if (mode !== undefined) store.mode = mode;
  if (canEdit !== undefined) store.canEdit = canEdit;
  if (profile !== undefined) store.profile = profile;
  if (ownerName !== undefined) store.ownerName = ownerName;
  if (user !== undefined) store.user = user;
  store.shareError = shareError || '';
  // 只读视图不弹解锁提示（那是主人自己的进度）
  if (store.canEdit) {
    (newlyUnlocked || []).forEach((id) => {
      const badge = store.data.achievements.find((a) => a.id === id);
      if (badge) unlockToast(badge, iconSvg(badge.icon, badge.tier));
    });
  }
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
    // 登录凭证失效：重新读一次状态，界面会切回未登录，再提示重新登录
    if (e.authLost) {
      try { apply(await api.state()); } catch (err) { /* 读不到就保持原样 */ }
    }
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

// RPG 等级：经验值由数据推导（建项目/完成项目/登记记录/复活/解锁徽章）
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

// ---------- 登录 / 注册：邮箱验证码 ----------
let pendingOtp = null;

export async function sendLoginCode(email) {
  const sent = await cloud.auth.sendOtp({ email });
  if (sent.error) throw new Error(sent.error.message || '验证码发送失败');
  pendingOtp = { email, verificationId: sent.data.verificationId, isExistingUser: sent.data.isExistingUser };
  return pendingOtp;
}

// 登录成功后把地址栏里的分享码去掉，回到自己的主页
function dropShareParam() {
  const u = new URL(location.href);
  if (!u.searchParams.has('u')) return;
  u.searchParams.delete('u');
  history.replaceState(null, '', u.toString());
}

export async function verifyLoginCode(code) {
  const pending = pendingOtp;
  if (!pending) throw new Error('先获取验证码');
  const done = await cloud.auth.verifyOtp({
    email: pending.email,
    verificationId: pending.verificationId,
    isExistingUser: pending.isExistingUser,
    token: code,
  });
  if (done.error) throw new Error(done.error.message || '验证码不对');
  pendingOtp = null;
  dropShareParam();
  apply(await api.state());
  return store.canEdit;
}

export async function logout() {
  await api.logout();
  apply(await api.state());
}

export async function saveProfile(patch) {
  await api.updateProfile(patch);
  apply(await api.state());
}
