// 云端数据层：每人一份数据，按 owner_id 隔离（WorkBuddy 云数据库）
// - 已登录：读写自己的数据
// - 分享链接（?u=<分享码>）：只读看别人的公开主页
// - 未登录且没带分享码：落地页，看不到任何数据
import {
  PALETTE, today, diffDays, computeStats, playerView, evaluateAchievements, achievementsView,
} from './engine.js';

const PUBLIC_CONFIG = {
  endpoint: 'https://vibe100-projects.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_w3fScqIYTRV5h9sunhq0qN_sHp4CJ0RAd4eqF5cnMS560Xpjqjf8M7b',
};

const cloud = WorkBuddyCloud.createWorkBuddyCloud(PUBLIC_CONFIG);
const db = cloud.database;

export { cloud };

const fail = (msg) => new Error(msg);

// 登录凭证失效时数据库会返回英文的 RLS / 权限报错。界面以为自己登录着，写请求却没有身份。
// 统一换成中文，并标记 authLost，让外层把界面切回未登录。
const AUTH_LOST = /row-level security|permission denied|42501|invalid token|unauthorized|not authenticated/i;

function unwrap({ data, error }, what) {
  if (error) {
    const msg = error.message || `${what}失败`;
    if (ctx.mode === 'own' && (AUTH_LOST.test(msg) || AUTH_LOST.test(error.code || ''))) {
      const e = fail('登录状态已失效，请重新登录后再试');
      e.authLost = true;
      throw e;
    }
    throw fail(msg);
  }
  return data;
}

// 当前上下文：谁的数据、能不能改
const ctx = { mode: 'guest', ownerId: null, canEdit: false, profile: null, ownerName: '', user: null };
export const context = () => ({ ...ctx });

// 数据库行 → 前端用的字段名
const toProject = (r) => ({
  id: r.id,
  name: r.name,
  desc: r.descr || '',
  cover: r.cover || '',
  progress: r.progress || 0,
  status: r.status,
  repo: r.repo || '',
  color: r.color,
  createdAt: r.created_at,
  pausedAt: r.paused_at,
  revivedAt: r.revived_at,
  completedAt: r.completed_at,
});

const toLog = (r) => ({
  id: r.id,
  date: r.date,
  projectId: r.project_id,
  content: r.content,
  at: r.at,
});

const toProjectRow = (p) => ({
  id: p.id,
  name: p.name,
  descr: p.desc || null,
  cover: p.cover || null,
  progress: p.progress,
  status: p.status,
  repo: p.repo || null,
  color: p.color,
  created_at: p.createdAt,
  paused_at: p.pausedAt || null,
  revived_at: p.revivedAt || null,
  completed_at: p.completedAt || null,
});

const toLogRow = (l) => ({
  id: l.id,
  date: l.date,
  project_id: l.projectId,
  content: l.content,
  at: l.at,
});

const uid = (p) => p + crypto.randomUUID().replace(/-/g, '').slice(0, 10);
const newShareCode = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);

// 分享链接：保留当前地址里的平台参数（如 sharecode），只改 u
export function shareUrl(code) {
  const u = new URL(location.href);
  u.searchParams.set('u', code);
  return u.toString();
}

// ---------- 读取 ----------
async function loadAll(ownerId) {
  const [projects, logs, achievements] = await Promise.all([
    db.from('projects').select('*').eq('owner_id', ownerId).order('seq', { ascending: true }).then((r) => unwrap(r, '读取项目')),
    db.from('logs').select('*').eq('owner_id', ownerId).order('seq', { ascending: true }).then((r) => unwrap(r, '读取记录')),
    db.from('achievements').select('*').eq('owner_id', ownerId).then((r) => unwrap(r, '读取成就')),
  ]);
  return {
    projects: projects.map(toProject),
    logs: logs.map(toLog),
    achievements: Object.fromEntries(achievements.map((a) => [a.id, a.unlocked_at])),
  };
}

const EMPTY = { projects: [], logs: [], achievements: {} };

// 旧封面存的是本地路径 /uploads/xxx，换电脑或重新发布就会裂图。
// 登录后把它读回来内嵌进数据库，之后不再依赖任何本地文件。只做一次：迁移完就是 data URL。
async function inlineLocalCovers(d, ownerId) {
  for (const p of d.projects) {
    if (!p.cover || !p.cover.startsWith('/uploads/')) continue;
    try {
      const blob = await (await fetch(p.cover)).blob();
      if (!blob.type.startsWith('image/')) continue;
      const dataUrl = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = () => reject(new Error('读取失败'));
        r.readAsDataURL(blob);
      });
      const rows = unwrap(await db.from('projects').update({ cover: dataUrl })
        .eq('id', p.id).eq('owner_id', ownerId).select('id'), '迁移封面');
      if (rows.length) p.cover = dataUrl;
    } catch (e) { /* 读不到就保留原样，下次再试 */ }
  }
}

// 开发中的项目超过 7 天没有新记录 → 自动搁置（写回数据库）
// 起算点：该项目最后一条记录的日期；一条记录都没有就按开始日期。距今超过 7 天才算。
const STALE_DAYS = 7;

async function autoPauseStale(d, ownerId) {
  const lastLog = {};
  for (const l of d.logs) {
    if (!lastLog[l.projectId] || l.date > lastLog[l.projectId]) lastLog[l.projectId] = l.date;
  }
  const now = today();
  for (const p of d.projects) {
    if (p.status !== 'dev') continue;
    const last = lastLog[p.id] || p.createdAt;
    if (!last || diffDays(last, now) <= STALE_DAYS) continue;
    const rows = unwrap(await db.from('projects').update({ status: 'paused', paused_at: now })
      .eq('id', p.id).eq('owner_id', ownerId).select('id'), '自动搁置');
    if (rows.length) {
      p.status = 'paused';
      p.pausedAt = now;
    }
  }
}

// 登记记录时顺带同步项目：进度百分比、是否已完成；搁置的项目自动恢复开发中
// 不改传入的 before：经验差要用改动前的数据算
async function syncProjectFromLog(projectId, body, ownerId, projects) {
  const p = projects.find((x) => x.id === projectId);
  if (!p) return;
  const now = today();
  const patch = {};
  if (body.markDone) {
    patch.status = 'done';
    patch.progress = 100;
    patch.completed_at = p.createdAt && p.createdAt > now ? p.createdAt : now;
  } else {
    if (p.status !== 'done' && body.progress !== undefined && body.progress !== null && body.progress !== '') {
      const n = Math.round(Number(body.progress));
      if (!Number.isFinite(n) || n < 0 || n > 100) throw fail('进度必须是 0-100 的数字');
      if (n !== p.progress) patch.progress = n;
    }
    if (p.status === 'paused') {
      patch.status = 'dev';
      patch.revived_at = now;
    }
  }
  if (!Object.keys(patch).length) return;
  unwrap(await db.from('projects').update(patch)
    .eq('id', projectId).eq('owner_id', ownerId).select('id'), '更新项目进度');
}

// 成就解锁记录补写到云端；返回本次新解锁的 id
async function syncAchievements(d, ownerId) {
  const newly = evaluateAchievements(d);
  if (newly.length) {
    const rows = newly.map((id) => ({ id, unlocked_at: today(), owner_id: ownerId }));
    unwrap(await db.from('achievements').upsert(rows, { ignoreDuplicates: true }), '记录成就');
  }
  return newly;
}

function payload(d, newly) {
  return {
    projects: d.projects,
    logs: d.logs,
    stats: computeStats(d),
    player: playerView(d),
    achievements: achievementsView(d),
    palette: PALETTE,
    newlyUnlocked: newly || [],
    mode: ctx.mode,
    canEdit: ctx.canEdit,
    profile: ctx.profile,
    ownerName: ctx.ownerName,
    user: ctx.user,
  };
}

// ---------- 账号与分享 ----------
export async function session() {
  const { data, error } = await cloud.auth.getSession();
  if (error) return null;
  return data || null;
}

// 首次登录自动建主页记录
async function myProfile(user) {
  const rows = unwrap(await db.from('profiles').select('*').eq('uid', user.id), '读取账号');
  if (rows.length) return rows[0];
  const created = unwrap(await db.from('profiles').insert({
    uid: user.id, display_name: await defaultName(user), share_code: newShareCode(), share_enabled: false,
  }).select(), '创建账号');
  if (!created.length) throw fail('创建账号失败');
  return created[0];
}

// 昵称默认取邮箱前缀；会话里没有邮箱就再问一次用户信息
async function defaultName(user) {
  const pick = (u) => (u && (u.email || u.username || u.name)) || '';
  let raw = pick(user);
  if (!raw) {
    const me = await cloud.auth.getUser().catch(() => null);
    raw = pick(me && me.data) || pick(me && me.data && me.data.user);
  }
  return ((String(raw).split('@')[0]) || '玩家').slice(0, 40);
}

// 按分享码找主页；没公开的查不到（RLS 拦掉）
async function profileByShareCode(code) {
  const rows = unwrap(await db.from('profiles').select('uid,display_name,share_code,share_enabled').eq('share_code', code), '读取分享链接');
  return rows[0] || null;
}

function requireOwn() {
  if (!ctx.canEdit || !ctx.ownerId) throw fail('现在是只读视图，不能修改');
  return ctx.ownerId;
}

// 写操作前后的经验差，用于 +XP / 升级提示
const xpOf = (d) => playerView(d).xp;
const levelOf = (d) => playerView(d).level;

// ---------- 对外接口 ----------
export const api = {
  async state() {
    const s = await session();
    const user = s && s.user ? s.user : null;
    const code = new URLSearchParams(location.search).get('u');
    const shared = code ? await profileByShareCode(code) : null;

    // 带着别人的分享码：只读看他的主页（自己登录了也一样，除非那就是自己）
    if (shared && (!user || shared.uid !== user.id)) {
      ctx.user = user;
      ctx.profile = null;
      ctx.mode = 'shared';
      ctx.ownerId = shared.uid;
      ctx.canEdit = false;
      ctx.ownerName = shared.display_name;
      const d = await loadAll(shared.uid);
      // 只读：成就只展示，不写库
      return payload(d, evaluateAchievements(d));
    }

    if (user) {
      ctx.user = user;
      ctx.profile = await myProfile(user);
      ctx.mode = 'own';
      ctx.ownerId = user.id;
      ctx.canEdit = true;
      ctx.ownerName = ctx.profile.display_name;
      const d = await loadAll(ctx.ownerId);
      await inlineLocalCovers(d, ctx.ownerId);
      await autoPauseStale(d, ctx.ownerId);
      const out = payload(d, await syncAchievements(d, ctx.ownerId));
      if (code && !shared) out.shareError = '这个分享链接无效，或者对方已经关闭分享。';
      return out;
    }

    ctx.user = null;
    ctx.profile = null;
    ctx.mode = 'guest';
    ctx.ownerId = null;
    ctx.canEdit = false;
    ctx.ownerName = '';
    if (code) return { ...payload(EMPTY, []), shareError: '这个分享链接无效，或者对方已经关闭分享。' };
    return payload(EMPTY, []);
  },

  async logout() {
    await cloud.auth.signOut();
    return { ok: true };
  },

  async updateProfile(patch) {
    const owner = requireOwn();
    const body = {};
    if (typeof patch.displayName === 'string') body.display_name = text(patch.displayName, 40, '昵称', true);
    if (typeof patch.shareEnabled === 'boolean') body.share_enabled = patch.shareEnabled;
    if (patch.resetLink) body.share_code = newShareCode();
    const rows = unwrap(await db.from('profiles').update(body).eq('uid', owner).select(), '保存设置');
    if (!rows.length) throw fail('保存失败，确认已登录自己的账号');
    ctx.profile = rows[0];
    ctx.ownerName = rows[0].display_name;
    return rows[0];
  },

  async createProject(body) {
    const owner = requireOwn();
    const before = await loadAll(owner);
    const p = normalizeProject(body, null, before.projects.length);
    unwrap(await db.from('projects').insert({ ...toProjectRow(p), owner_id: owner }), '创建项目');
    return this.afterWrite(before);
  },

  async updateProject(id, body) {
    const owner = requireOwn();
    const before = await loadAll(owner);
    const existing = before.projects.find((x) => x.id === id);
    if (!existing) throw fail('项目不存在');
    const p = normalizeProject(body, existing, before.projects.length);
    const rows = unwrap(await db.from('projects').update(toProjectRow(p)).eq('id', id).eq('owner_id', owner).select(), '保存项目');
    if (!rows.length) throw fail('没有改动成功，确认已登录自己的账号');
    return this.afterWrite(before);
  },

  async deleteProject(id) {
    const owner = requireOwn();
    const before = await loadAll(owner);
    unwrap(await db.from('logs').delete().eq('project_id', id).eq('owner_id', owner), '删除记录');
    const rows = unwrap(await db.from('projects').delete().eq('id', id).eq('owner_id', owner).select(), '删除项目');
    if (!rows.length) throw fail('没有删除成功，确认已登录自己的账号');
    return this.afterWrite(before);
  },

  async createLog(body) {
    const owner = requireOwn();
    const before = await loadAll(owner);
    const l = normalizeLog(body, null, before.projects);
    unwrap(await db.from('logs').insert({ ...toLogRow(l), owner_id: owner }), '登记记录');
    await syncProjectFromLog(l.projectId, body, owner, before.projects);
    return this.afterWrite(before);
  },

  async updateLog(id, body) {
    const owner = requireOwn();
    const before = await loadAll(owner);
    const existing = before.logs.find((x) => x.id === id);
    if (!existing) throw fail('记录不存在');
    const l = normalizeLog(body, existing, before.projects);
    const rows = unwrap(await db.from('logs').update(toLogRow(l)).eq('id', id).eq('owner_id', owner).select(), '保存记录');
    if (!rows.length) throw fail('没有改动成功，确认已登录自己的账号');
    return this.afterWrite(before);
  },

  async deleteLog(id) {
    const owner = requireOwn();
    const before = await loadAll(owner);
    const rows = unwrap(await db.from('logs').delete().eq('id', id).eq('owner_id', owner).select(), '删除记录');
    if (!rows.length) throw fail('没有删除成功，确认已登录自己的账号');
    return this.afterWrite(before);
  },

  // 写完重新读一遍，评估成就与经验变化
  async afterWrite(before) {
    const d = await loadAll(ctx.ownerId);
    const newly = await syncAchievements(d, ctx.ownerId);
    const xpGain = xpOf(d) - xpOf(before);
    const levelUp = levelOf(d) > levelOf(before);
    return { ...payload(d, newly), xpGain, levelUp };
  },
};

// ---------- 字段校验 ----------
function normalizeProject(body, existing, projectCount) {
  const base = existing || {};
  const p = {
    id: base.id || uid('p'),
    name: text(body.name ?? base.name, 40, '项目名称', true),
    desc: text(body.desc ?? base.desc, 200, '项目简介'),
    cover: text(body.cover ?? base.cover, 400000, '封面'),
    progress: Math.round(Number(body.progress ?? base.progress ?? 0)),
    status: body.status ?? base.status ?? 'dev',
    repo: text(body.repo ?? base.repo, 200, '仓库链接'),
    color: body.color ?? base.color,
    createdAt: dateOr(body.createdAt, base.createdAt || today(), '开始日期'),
    pausedAt: base.pausedAt || null,
    revivedAt: base.revivedAt || null,
    completedAt: 'completedAt' in body ? dateOr(body.completedAt, null, '结束日期') : (base.completedAt || null),
  };
  if (!Number.isFinite(p.progress) || p.progress < 0 || p.progress > 100) throw fail('进度必须是 0-100 的数字');
  if (!['dev', 'done', 'paused'].includes(p.status)) throw fail('状态不合法');
  if (p.repo && !/^https?:\/\//i.test(p.repo)) throw fail('仓库链接必须以 http:// 或 https:// 开头');
  if (p.cover && !/^(data:image\/|\/uploads\/|https?:\/\/)/i.test(p.cover)) throw fail('封面地址不合法');
  if (!/^#[0-9a-fA-F]{6}$/.test(p.color || '')) p.color = PALETTE[projectCount % PALETTE.length];

  if (existing) {
    if (p.status === 'paused' && existing.status !== 'paused') p.pausedAt = today();
    if (p.status !== 'paused' && existing.status === 'paused') {
      p.revivedAt = today();
      p.pausedAt = existing.pausedAt || today();
    }
  } else if (p.status === 'paused') {
    p.pausedAt = today();
  }
  if (p.status === 'done') {
    p.completedAt = p.completedAt || today();
    p.progress = 100;
  } else {
    p.completedAt = null;
  }
  if (p.completedAt && p.completedAt < p.createdAt) throw fail('结束日期不能早于开始日期');
  return p;
}

function normalizeLog(body, existing, projects) {
  const base = existing || {};
  const date = text(body.date ?? base.date, 10, '日期', true);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw fail('日期格式应为 YYYY-MM-DD');
  const projectId = text(body.projectId ?? base.projectId, 40, '项目', true);
  if (!projects.some((p) => p.id === projectId)) throw fail('所选项目不存在');
  return {
    id: base.id || uid('l'),
    date,
    projectId,
    content: text(body.content ?? base.content, 500, '开发记录', true),
    at: base.at || new Date().toISOString(),
  };
}

function text(v, max, field, required) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (required && !s) throw fail(`${field}不能为空`);
  if (s.length > max) throw fail(`${field}最多 ${max} 字`);
  return s;
}

// 日期字段：必须是 YYYY-MM-DD；没传就用 fallback
function dateOr(v, fallback, field) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) return fallback;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw fail(`${field}格式应为 YYYY-MM-DD`);
  return s;
}
