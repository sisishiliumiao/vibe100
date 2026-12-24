// Vibe Quest 本地服务：静态资源 + REST API + data.json 落盘 + 封面图上传
// 零依赖，只用 Node 内置模块。
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const UPLOAD_DIR = path.join(ROOT, 'uploads');
const DATA_FILE = path.join(ROOT, 'data', 'data.json');
const PORT = Number(process.env.PORT) || 7788;
const PASS_FILE = path.join(ROOT, 'data', 'admin.pass');

// 管理员口令绝不放代码里：优先环境变量，其次 data/admin.pass（已被 .gitignore 忽略）。
// 两者都没有时启动时随机生成一个写进 data/admin.pass。
function loadAdminPass() {
  if (process.env.ADMIN_PASS) return process.env.ADMIN_PASS;
  try {
    const saved = fs.readFileSync(PASS_FILE, 'utf8').trim();
    if (saved) return saved;
  } catch (e) { /* 首次运行，还没有口令文件 */ }
  const generated = crypto.randomBytes(9).toString('base64url');
  fs.mkdirSync(path.dirname(PASS_FILE), { recursive: true });
  fs.writeFileSync(PASS_FILE, generated + '\n', 'utf8');
  return generated;
}
const ADMIN_PASS = loadAdminPass();

const PALETTE = [
  '#33ff66', '#ffb000', '#00e5ff', '#ff4d6d', '#b388ff', '#ffe14d',
  '#ff8c42', '#5ce1e6', '#8dff8a', '#ff6fd8', '#7aa2ff', '#d0d0d0',
];

const STATUSES = ['dev', 'done', 'paused'];
const MAX_UPLOAD = 5 * 1024 * 1024; // 5MB
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

// ---------- 数据 ----------
function emptyData() {
  return { projects: [], logs: [], achievements: {} };
}

function loadData() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const d = JSON.parse(raw);
    return {
      projects: Array.isArray(d.projects) ? d.projects : [],
      logs: Array.isArray(d.logs) ? d.logs : [],
      achievements: d.achievements && typeof d.achievements === 'object' ? d.achievements : {},
    };
  } catch (e) {
    return emptyData();
  }
}

let data = loadData();

let writeChain = Promise.resolve();
function save() {
  writeChain = writeChain.then(() => {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, DATA_FILE);
  });
  return writeChain;
}

function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const uid = (p) => p + crypto.randomBytes(5).toString('hex');

// ---------- 统计与成就 ----------
function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

function diffDays(from, to) {
  const [y1, m1, d1] = from.split('-').map(Number);
  const [y2, m2, d2] = to.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

function computeStats(d) {
  const days = new Set(d.logs.map((l) => l.date));
  const sorted = [...days].sort();
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const day of sorted) {
    run = prev && addDays(prev, 1) === day ? run + 1 : 1;
    if (run > longest) longest = run;
    prev = day;
  }
  // 当前连续：从今天（或昨天）往回数
  let current = 0;
  let cursor = days.has(today()) ? today() : addDays(today(), -1);
  while (days.has(cursor)) {
    current += 1;
    cursor = addDays(cursor, -1);
  }

  const perDay = {};
  for (const l of d.logs) {
    (perDay[l.date] ||= new Set()).add(l.projectId);
  }
  const maxProjectsInDay = Object.values(perDay).reduce((m, s) => Math.max(m, s.size), 0);

  const count = (s) => d.projects.filter((p) => p.status === s).length;

  const perDayCount = {};
  const perProject = {};
  for (const l of d.logs) {
    perDayCount[l.date] = (perDayCount[l.date] || 0) + 1;
    perProject[l.projectId] = (perProject[l.projectId] || 0) + 1;
  }
  const maxLogsInDay = Math.max(0, ...Object.values(perDayCount));
  const maxLogsPerProject = Math.max(0, ...Object.values(perProject));

  const isWeekend = (date) => {
    const [y, m, dd] = date.split('-').map(Number);
    const w = new Date(Date.UTC(y, m - 1, dd)).getUTCDay();
    return w === 0 || w === 6;
  };
  const weekendLogs = d.logs.filter((l) => isWeekend(l.date)).length;
  // 记录登记时刻（本地时区）落在 0-4 点算深夜；老数据没有 at，按当天中午算
  const logHour = (l) => new Date(l.at || `${l.date}T12:00:00`).getHours();
  const nightLogs = d.logs.filter((l) => logHour(l) < 5).length;
  const earlyLogs = d.logs.filter((l) => logHour(l) >= 5 && logHour(l) < 9).length;

  // 某一周 / 某个月里最多有几天有记录
  const weekKey = (date) => {
    const [y, m, dd] = date.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, dd));
    const day = (dt.getUTCDay() + 6) % 7; // 周一 = 0
    dt.setUTCDate(dt.getUTCDate() - day + 3); // 该周周四
    const firstThu = new Date(Date.UTC(dt.getUTCFullYear(), 0, 4));
    const week = 1 + Math.round(((dt - firstThu) / 86400000 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
    return `${dt.getUTCFullYear()}-W${week}`;
  };
  const perWeek = {};
  const perMonth = {};
  for (const day of days) {
    (perWeek[weekKey(day)] ||= new Set()).add(day);
    (perMonth[day.slice(0, 7)] ||= new Set()).add(day);
  }
  const maxDaysInWeek = Object.values(perWeek).reduce((m, s) => Math.max(m, s.size), 0);
  const maxDaysInMonth = Object.values(perMonth).reduce((m, s) => Math.max(m, s.size), 0);

  const doneProjects = d.projects.filter((p) => p.status === 'done' && p.createdAt && p.completedAt);
  const fastestDone = doneProjects.length
    ? Math.min(...doneProjects.map((p) => diffDays(p.createdAt, p.completedAt)))
    : null;
  const slowestDone = doneProjects.length
    ? Math.max(...doneProjects.map((p) => diffDays(p.createdAt, p.completedAt)))
    : 0;
  const sameDayShip = doneProjects.some((p) => p.createdAt === p.completedAt);
  const revived = d.projects.filter((p) => p.revivedAt && p.pausedAt);
  const maxPauseDays = revived.length
    ? Math.max(...revived.map((p) => diffDays(p.pausedAt, p.revivedAt)))
    : 0;

  const repoCount = d.projects.filter((p) => p.repo).length;
  const coverCount = d.projects.filter((p) => p.cover).length;
  const pausedEver = d.projects.filter((p) => p.pausedAt).length;
  const loggedProjectIds = new Set(d.logs.map((l) => l.projectId));
  const staleBefore = addDays(today(), -30);

  return {
    projectCount: d.projects.length,
    devCount: count('dev'),
    doneCount: count('done'),
    pausedCount: count('paused'),
    logCount: d.logs.length,
    devDays: days.size,
    longestStreak: longest,
    currentStreak: current,
    maxProjectsInDay,
    maxLogsInDay,
    maxLogsPerProject,
    weekendLogs,
    nightLogs,
    earlyLogs,
    maxDaysInWeek,
    maxDaysInMonth,
    fastestDone,
    slowestDone,
    sameDayShip,
    maxPauseDays,
    allDone: d.projects.length >= 3 && d.projects.every((p) => p.status === 'done'),
    reviveCount: d.projects.filter((p) => p.revivedAt).length,
    coverCount,
    coverAll: d.projects.length >= 3 && coverCount === d.projects.length,
    repoCount,
    repoAll: d.projects.length >= 3 && repoCount === d.projects.length,
    pausedEver,
    maxProgress: d.projects.reduce((m, p) => Math.max(m, p.progress || 0), 0),
    nearDone: d.projects.some((p) => p.status !== 'done' && (p.progress || 0) >= 90),
    progressAll: d.projects.length >= 3 && d.projects.every((p) => (p.progress || 0) >= 100),
    longDescCount: d.projects.filter((p) => (p.desc || '').length >= 100).length,
    longLogCount: d.logs.filter((l) => l.content.length >= 200).length,
    shortLogCount: d.logs.filter((l) => l.content.length <= 10).length,
    colorCount: new Set(d.projects.map((p) => p.color)).size,
    allHaveLogs: d.projects.length >= 3 && d.projects.every((p) => loggedProjectIds.has(p.id)),
    ghostProject: d.projects.some((p) => p.createdAt && p.createdAt <= staleBefore && !loggedProjectIds.has(p.id)),
    sameDayPause: d.projects.some((p) => p.pausedAt && p.pausedAt === p.createdAt),
    noPausedDone10: count('done') >= 10 && pausedEver === 0,
  };
}

// ---------- 经验值与等级 ----------
// 经验值完全由数据推导（不存增量），删项目/删记录不会留下错账
const XP_RULES = [
  { key: 'project', label: '创建项目', each: 40, count: (d) => d.projects.length },
  { key: 'done', label: '完成项目', each: 150, count: (d) => d.projects.filter((p) => p.status === 'done').length },
  { key: 'log', label: '登记开发记录', each: 15, count: (d) => d.logs.length },
  { key: 'revive', label: '复活搁置项目', each: 60, count: (d) => d.projects.filter((p) => p.revivedAt).length },
];
const TIER_XP = { bronze: 10, silver: 25, gold: 60, legend: 150 };

// 称号每 10 级换一次，100 级满级另有称号
const MAX_LEVEL = 100;
const TITLES = [
  '新手开发者', '像素学徒', '像素工匠', '终端黑客', '终端巫师',
  '副本猎手', '百项猎手', '架构大师', 'VIBE 传奇', 'VIBE 神话',
];
const TITLE_AT_100 = 'VIBE 之神';
const titleOf = (level) => (level >= MAX_LEVEL ? TITLE_AT_100 : TITLES[Math.floor((level - 1) / 10)]);
const nextTitleOf = (level) => {
  if (level >= MAX_LEVEL) return null;
  const nextLevel = Math.floor((level - 1) / 10) * 10 + 11; // 下一个称号边界：11 / 21 / … / 91 / 100
  if (nextLevel > MAX_LEVEL) return { level: MAX_LEVEL, title: TITLE_AT_100 };
  return { level: nextLevel, title: TITLES[Math.floor((nextLevel - 1) / 10)] };
};

// 升到下一级所需经验：150 + 3×(当前级-1)
// 满级累计约 29400 XP ≈ 做完 100 个项目（每个约 265 XP）+ 全部徽章的经验
function levelFromXp(xp) {
  let level = 1;
  let need = 150;
  let rest = xp;
  while (rest >= need && level < MAX_LEVEL) {
    rest -= need;
    level += 1;
    need = 150 + 3 * (level - 1);
  }
  if (level >= MAX_LEVEL) return { level, cur: 0, need: 0, percent: 100 };
  return { level, cur: rest, need, percent: Math.round((rest / need) * 100) };
}

function playerView(d) {
  const parts = XP_RULES.map((r) => {
    const count = r.count(d);
    return { key: r.key, label: r.label, each: r.each, count, total: count * r.each };
  });
  let badgeXp = 0;
  let badgeCount = 0;
  for (const id of Object.keys(d.achievements)) {
    const def = ACHIEVEMENT_DEFS.find((a) => a.id === id);
    if (!def) continue;
    badgeXp += TIER_XP[def.tier] || 0;
    badgeCount += 1;
  }
  const xp = parts.reduce((s, p) => s + p.total, 0) + badgeXp;
  const lv = levelFromXp(xp);
  return {
    xp,
    level: lv.level,
    maxLevel: MAX_LEVEL,
    title: titleOf(lv.level),
    nextTitle: nextTitleOf(lv.level),
    cur: lv.cur,
    need: lv.need,
    percent: lv.percent,
    parts,
    badgeXp,
    badgeCount,
    badgeTotal: ACHIEVEMENT_DEFS.length,
  };
}

// icon: 前端 icons.js 里的键；tier 决定徽章配色与经验值；hidden 为隐藏成就
// value(stats, player) 返回当前进度值
const ACHIEVEMENT_DEFS = [
  // —— 项目规模 ——
  { id: 'first_project', name: '第一个项目诞生', desc: '创建第 1 个项目', icon: 'egg', tier: 'bronze', target: 1, value: (s) => s.projectCount },
  { id: 'project_5', name: '五个点子', desc: '累计创建 5 个项目', icon: 'bulb', tier: 'bronze', target: 5, value: (s) => s.projectCount },
  { id: 'project_10', name: '十个点子', desc: '累计创建 10 个项目', icon: 'bulb', tier: 'silver', target: 10, value: (s) => s.projectCount },
  { id: 'project_25', name: '点子喷泉', desc: '累计创建 25 个项目', icon: 'bulb', tier: 'silver', target: 25, value: (s) => s.projectCount },
  { id: 'project_50', name: '五十连发', desc: '累计创建 50 个项目', icon: 'bulb', tier: 'gold', target: 50, value: (s) => s.projectCount },
  { id: 'project_100', name: '百项达成', desc: '累计创建 100 个项目', icon: 'crown', tier: 'legend', target: 100, value: (s) => s.projectCount },

  // —— 完成 ——
  { id: 'done_1', name: '第一个成品', desc: '完成第 1 个项目', icon: 'trophy', tier: 'bronze', target: 1, value: (s) => s.doneCount },
  { id: 'done_5', name: '五件成品', desc: '累计完成 5 个项目', icon: 'trophy', tier: 'bronze', target: 5, value: (s) => s.doneCount },
  { id: 'done_10', name: '累计完成 10 个', desc: '累计完成 10 个项目', icon: 'trophy', tier: 'silver', target: 10, value: (s) => s.doneCount },
  { id: 'done_30', name: '累计完成 30 个', desc: '累计完成 30 个项目', icon: 'trophy', tier: 'gold', target: 30, value: (s) => s.doneCount },
  { id: 'done_50', name: '累计完成 50 个', desc: '累计完成 50 个项目', icon: 'trophy', tier: 'gold', target: 50, value: (s) => s.doneCount },
  { id: 'done_100', name: '累计完成 100 个', desc: '累计完成 100 个项目', icon: 'crown', tier: 'legend', target: 100, value: (s) => s.doneCount },

  // —— 开发记录 ——
  { id: 'first_log', name: '第一行日志', desc: '登记第 1 条开发记录', icon: 'cursor', tier: 'bronze', target: 1, value: (s) => s.logCount },
  { id: 'log_10', name: '日志起步', desc: '累计 10 条开发记录', icon: 'scroll', tier: 'bronze', target: 10, value: (s) => s.logCount },
  { id: 'log_50', name: '日志收集者', desc: '累计 50 条开发记录', icon: 'scroll', tier: 'silver', target: 50, value: (s) => s.logCount },
  { id: 'log_200', name: '日志考古学家', desc: '累计 200 条开发记录', icon: 'scroll', tier: 'gold', target: 200, value: (s) => s.logCount },
  { id: 'log_500', name: '日志史官', desc: '累计 500 条开发记录', icon: 'scroll', tier: 'legend', target: 500, value: (s) => s.logCount },

  // —— 连续开发 ——
  { id: 'streak_3', name: '三日连击', desc: '连续开发 3 天', icon: 'flame', tier: 'bronze', target: 3, value: (s) => s.longestStreak },
  { id: 'streak_7', name: '连续开发 7 天', desc: '连续开发 7 天不断档', icon: 'flame', tier: 'silver', target: 7, value: (s) => s.longestStreak },
  { id: 'streak_14', name: '两周不断更', desc: '连续开发 14 天', icon: 'flame', tier: 'silver', target: 14, value: (s) => s.longestStreak },
  { id: 'streak_30', name: '月度不断更', desc: '连续开发 30 天', icon: 'flame', tier: 'gold', target: 30, value: (s) => s.longestStreak },
  { id: 'streak_60', name: '双月不断更', desc: '连续开发 60 天', icon: 'flame', tier: 'gold', target: 60, value: (s) => s.longestStreak },
  { id: 'streak_100', name: '百日连击', desc: '连续开发 100 天', icon: 'flame', tier: 'legend', target: 100, value: (s) => s.longestStreak },

  // —— 累计开发天数 ——
  { id: 'days_7', name: '一周足迹', desc: '累计开发 7 天', icon: 'calendar', tier: 'bronze', target: 7, value: (s) => s.devDays },
  { id: 'days_30', name: '满月足迹', desc: '累计开发 30 天', icon: 'calendar', tier: 'silver', target: 30, value: (s) => s.devDays },
  { id: 'days_100', name: '百日开发', desc: '累计开发 100 天', icon: 'calendar', tier: 'gold', target: 100, value: (s) => s.devDays },
  { id: 'days_365', name: '年度开发者', desc: '累计开发 365 天', icon: 'calendar', tier: 'legend', target: 365, value: (s) => s.devDays },

  // —— 搁置与复活 ——
  { id: 'pause_1', name: '先放一放', desc: '搁置第 1 个项目', icon: 'pause', tier: 'bronze', target: 1, value: (s) => s.pausedEver },
  { id: 'pause_5', name: '搁置成瘾', desc: '累计搁置 5 个项目', icon: 'pause', tier: 'silver', target: 5, value: (s) => s.pausedEver },
  { id: 'revive_1', name: '搁置项目复活', desc: '把一个搁置的项目重新捡起来', icon: 'phoenix', tier: 'silver', target: 1, value: (s) => s.reviveCount },
  { id: 'revive_3', name: '三度复活', desc: '累计复活 3 个搁置项目', icon: 'phoenix', tier: 'gold', target: 3, value: (s) => s.reviveCount },
  { id: 'revive_5', name: '五度复活', desc: '累计复活 5 个搁置项目', icon: 'phoenix', tier: 'legend', target: 5, value: (s) => s.reviveCount },

  // —— 多线并行 ——
  { id: 'multi_2', name: '一天双线', desc: '同一天推进 2 个不同项目', icon: 'tri', tier: 'bronze', target: 2, value: (s) => s.maxProjectsInDay },
  { id: 'multi_3', name: '一天三线', desc: '同一天推进 3 个不同项目', icon: 'tri', tier: 'silver', target: 3, value: (s) => s.maxProjectsInDay },
  { id: 'dev_3', name: '三线并行', desc: '同时有 3 个项目在开发', icon: 'tri', tier: 'silver', target: 3, value: (s) => s.devCount },
  { id: 'dev_5', name: '五线并行', desc: '同时有 5 个项目在开发', icon: 'tri', tier: 'gold', target: 5, value: (s) => s.devCount },
  { id: 'dev_10', name: '十线并行', desc: '同时有 10 个项目在开发', icon: 'tri', tier: 'gold', target: 10, value: (s) => s.devCount },

  // —— 装备齐全 ——
  { id: 'first_cover', name: '有头有脸', desc: '给项目上传封面图', icon: 'image', tier: 'bronze', target: 1, value: (s) => s.coverCount },
  { id: 'cover_10', name: '封面收集者', desc: '10 个项目都有封面图', icon: 'image', tier: 'silver', target: 10, value: (s) => s.coverCount },
  { id: 'cover_all', name: '全员有图', desc: '3 个以上项目且全部有封面图', icon: 'image', tier: 'gold', target: 1, value: (s) => (s.coverAll ? 1 : 0) },
  { id: 'repo_1', name: '开源公民', desc: '给项目填上 GitHub 仓库链接', icon: 'branch', tier: 'bronze', target: 1, value: (s) => s.repoCount },
  { id: 'repo_10', name: '开源积极分子', desc: '10 个项目都填了仓库链接', icon: 'branch', tier: 'silver', target: 10, value: (s) => s.repoCount },
  { id: 'repo_all', name: '全员开源', desc: '3 个以上项目且全部填了仓库链接', icon: 'branch', tier: 'gold', target: 1, value: (s) => (s.repoAll ? 1 : 0) },

  // —— 进度 ——
  { id: 'progress_50', name: '半程', desc: '有项目进度推到 50%', icon: 'gauge', tier: 'bronze', target: 50, value: (s) => s.maxProgress },
  { id: 'progress_90', name: '临门一脚', desc: '有项目进度到 90% 但还没完成', icon: 'gauge', tier: 'silver', target: 1, value: (s) => (s.nearDone ? 1 : 0) },
  { id: 'progress_all', name: '进度拉满', desc: '3 个以上项目且进度全部 100%', icon: 'gauge', tier: 'gold', target: 1, value: (s) => (s.progressAll ? 1 : 0) },

  // —— 等级 ——
  { id: 'level_10', name: '十级开发者', desc: '等级达到 10 级', icon: 'star', tier: 'bronze', target: 10, value: (s, p) => p.level },
  { id: 'level_20', name: '二十级开发者', desc: '等级达到 20 级', icon: 'star', tier: 'silver', target: 20, value: (s, p) => p.level },
  { id: 'level_30', name: '三十级开发者', desc: '等级达到 30 级', icon: 'star', tier: 'silver', target: 30, value: (s, p) => p.level },
  { id: 'level_50', name: '五十级开发者', desc: '等级达到 50 级', icon: 'star', tier: 'gold', target: 50, value: (s, p) => p.level },
  { id: 'level_75', name: '七十五级开发者', desc: '等级达到 75 级', icon: 'star', tier: 'gold', target: 75, value: (s, p) => p.level },
  { id: 'level_100', name: '满级', desc: '等级达到 100 级', icon: 'crown', tier: 'legend', target: 100, value: (s, p) => p.level },

  // —— 时间习惯 ——
  { id: 'early_1', name: '早起鸟', desc: '在早上 5-9 点登记一条开发记录', icon: 'clock', tier: 'bronze', target: 1, value: (s) => s.earlyLogs },
  { id: 'early_10', name: '晨间常客', desc: '累计 10 条早上登记的记录', icon: 'clock', tier: 'silver', target: 10, value: (s) => s.earlyLogs },
  { id: 'night_10', name: '夜猫子', desc: '累计 10 条深夜登记的记录', icon: 'moon', tier: 'silver', target: 10, value: (s) => s.nightLogs },
  { id: 'week_full', name: '满勤一周', desc: '某一周 7 天都有开发记录', icon: 'calendar', tier: 'silver', target: 7, value: (s) => s.maxDaysInWeek },
  { id: 'month_20', name: '月度勤奋', desc: '某个月有 20 天开发记录', icon: 'calendar', tier: 'gold', target: 20, value: (s) => s.maxDaysInMonth },

  // —— 内容 ——
  { id: 'long_desc', name: '说明书', desc: '写一段 100 字以上的项目简介', icon: 'pen', tier: 'bronze', target: 1, value: (s) => s.longDescCount },
  { id: 'long_log', name: '长篇大论', desc: '写一条 200 字以上的开发记录', icon: 'pen', tier: 'silver', target: 1, value: (s) => s.longLogCount },
  { id: 'long_log_10', name: '长文爱好者', desc: '累计 10 条 200 字以上的记录', icon: 'pen', tier: 'gold', target: 10, value: (s) => s.longLogCount },
  { id: 'all_have_logs', name: '全员有记录', desc: '3 个以上项目且每个都有开发记录', icon: 'scroll', tier: 'silver', target: 1, value: (s) => (s.allHaveLogs ? 1 : 0) },

  // —— 配色 ——
  { id: 'color_5', name: '调色盘', desc: '项目用上 5 种不同颜色', icon: 'palette', tier: 'bronze', target: 5, value: (s) => s.colorCount },
  { id: 'color_12', name: '彩虹', desc: '项目用满全部 12 种颜色', icon: 'palette', tier: 'gold', target: 12, value: (s) => s.colorCount },

  // —— 隐藏成就：解锁前不显示名字和条件 ——
  { id: 'h_night', name: '深夜代码', desc: '在凌晨 0-5 点登记一条开发记录', icon: 'moon', tier: 'gold', target: 1, hidden: true, value: (s) => s.nightLogs },
  { id: 'h_weekend', name: '周末战士', desc: '在周末登记一条开发记录', icon: 'calendar', tier: 'silver', target: 1, hidden: true, value: (s) => s.weekendLogs },
  { id: 'h_multi5', name: '一天五线', desc: '同一天推进 5 个不同项目', icon: 'tri', tier: 'gold', target: 5, hidden: true, value: (s) => s.maxProjectsInDay },
  { id: 'h_marathon', name: '话痨', desc: '同一天登记 5 条开发记录', icon: 'scroll', tier: 'silver', target: 5, hidden: true, value: (s) => s.maxLogsInDay },
  { id: 'h_speedrun', name: '速通', desc: '一个项目从创建到完成不超过 7 天', icon: 'rocket', tier: 'gold', target: 1, hidden: true, value: (s) => (s.fastestDone !== null && s.fastestDone <= 7 ? 1 : 0) },
  { id: 'h_sameday', name: '当日立项当日完工', desc: '创建当天就把项目做完', icon: 'bolt', tier: 'legend', target: 1, hidden: true, value: (s) => (s.sameDayShip ? 1 : 0) },
  { id: 'h_comeback', name: '满血复活', desc: '把搁置 30 天以上的项目捡回来', icon: 'phoenix', tier: 'gold', target: 30, hidden: true, value: (s) => s.maxPauseDays },
  { id: 'h_allclear', name: '全线完工', desc: '3 个以上项目全部完成，没有一个在开发或搁置', icon: 'trophy', tier: 'gold', target: 1, hidden: true, value: (s) => (s.allDone ? 1 : 0) },
  { id: 'h_focus', name: '死磕到底', desc: '在同一个项目上累计 30 条开发记录', icon: 'gem', tier: 'gold', target: 30, hidden: true, value: (s) => s.maxLogsPerProject },
  { id: 'h_slow', name: '慢工出细活', desc: '一个项目从创建到完成超过 30 天', icon: 'clock', tier: 'gold', target: 1, hidden: true, value: (s) => (s.slowestDone > 30 ? 1 : 0) },
  { id: 'h_ghost', name: '幽灵项目', desc: '有项目建了 30 天却一条记录都没有', icon: 'ghost', tier: 'silver', target: 1, hidden: true, value: (s) => (s.ghostProject ? 1 : 0) },
  { id: 'h_samepause', name: '一日游', desc: '创建项目当天就把它搁置', icon: 'pause', tier: 'silver', target: 1, hidden: true, value: (s) => (s.sameDayPause ? 1 : 0) },
  { id: 'h_short', name: '敷衍了事', desc: '写一条不超过 10 个字的开发记录', icon: 'pen', tier: 'bronze', target: 1, hidden: true, value: (s) => s.shortLogCount },
  { id: 'h_nopaused', name: '自律', desc: '完成 10 个项目且从未搁置过任何项目', icon: 'trophy', tier: 'gold', target: 1, hidden: true, value: (s) => (s.noPausedDone10 ? 1 : 0) },
];

// 重新评估成就；返回本次新解锁的成就 id 列表（写入 data.achievements）
// 等级类成就依赖经验值、经验值又依赖已解锁徽章，所以循环到稳定为止
function evaluateAchievements(d) {
  const newly = [];
  const stats = computeStats(d);
  for (let pass = 0; pass < 5; pass += 1) {
    const player = playerView(d);
    let changed = false;
    for (const def of ACHIEVEMENT_DEFS) {
      if (d.achievements[def.id]) continue;
      if (def.value(stats, player) >= def.target) {
        d.achievements[def.id] = today();
        newly.push(def.id);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return newly;
}

function achievementsView(d) {
  const stats = computeStats(d);
  const player = playerView(d);
  return ACHIEVEMENT_DEFS.map((def) => {
    const unlockedAt = d.achievements[def.id] || null;
    const xp = TIER_XP[def.tier] || 0;
    if (def.hidden && !unlockedAt) {
      return {
        id: def.id,
        name: '？？？',
        desc: '隐藏成就 · 触发条件保密',
        icon: 'ghost',
        tier: def.tier,
        target: 1,
        progress: 0,
        hidden: true,
        xp,
        unlockedAt: null,
      };
    }
    return {
      id: def.id,
      name: def.name,
      desc: def.desc,
      icon: def.icon,
      tier: def.tier,
      target: def.target,
      progress: Math.min(def.target, def.value(stats, player)),
      hidden: Boolean(def.hidden),
      xp,
      unlockedAt,
    };
  });
}

function statePayload(newly) {
  return {
    projects: data.projects,
    logs: data.logs,
    stats: computeStats(data),
    player: playerView(data),
    achievements: achievementsView(data),
    palette: PALETTE,
    newlyUnlocked: newly || [],
  };
}

// 写操作前后对比，返回本次获得的经验与是否升级
function xpSnapshot() {
  const p = playerView(data);
  return { xp: p.xp, level: p.level };
}
function xpDelta(before) {
  const after = playerView(data);
  return { xpGain: after.xp - before.xp, levelUp: after.level > before.level };
}

// ---------- 鉴权 ----------
const sessions = new Set();
function isAdmin(req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  return token && sessions.has(token);
}

// ---------- HTTP 工具 ----------
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(Object.assign(new Error('请求体不是合法 JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function fail(msg, status) {
  return Object.assign(new Error(msg), { status: status || 400 });
}

// ---------- 字段校验 ----------
function cleanText(v, max, field, required) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (required && !s) throw fail(`${field}不能为空`);
  if (s.length > max) throw fail(`${field}最多 ${max} 个字符`);
  return s;
}

function cleanProject(body, existing) {
  const base = existing || {};
  const p = {
    id: base.id || uid('p'),
    name: cleanText(body.name ?? base.name, 40, '项目名称', true),
    desc: cleanText(body.desc ?? base.desc, 200, '项目简介'),
    cover: cleanText(body.cover ?? base.cover, 300, '封面'),
    progress: Math.round(Number(body.progress ?? base.progress ?? 0)),
    status: body.status ?? base.status ?? 'dev',
    repo: cleanText(body.repo ?? base.repo, 200, '仓库链接'),
    color: body.color ?? base.color,
    createdAt: base.createdAt || today(),
    pausedAt: base.pausedAt || null,
    revivedAt: base.revivedAt || null,
    completedAt: base.completedAt || null,
  };
  if (!Number.isFinite(p.progress) || p.progress < 0 || p.progress > 100) throw fail('进度必须是 0-100 的数字');
  if (!STATUSES.includes(p.status)) throw fail('状态不合法');
  if (p.repo && !/^https?:\/\//i.test(p.repo)) throw fail('仓库链接必须以 http:// 或 https:// 开头');
  if (p.cover && !/^(\/uploads\/|https?:\/\/)/i.test(p.cover)) throw fail('封面地址不合法');
  if (!/^#[0-9a-fA-F]{6}$/.test(p.color || '')) {
    p.color = PALETTE[data.projects.length % PALETTE.length];
  }

  // 状态流转：搁置 / 复活 / 完成时间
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
  return p;
}

function cleanLog(body, existing) {
  const date = cleanText(body.date, 10, '日期', true);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw fail('日期格式应为 YYYY-MM-DD');
  const projectId = cleanText(body.projectId, 40, '项目', true);
  if (!data.projects.some((p) => p.id === projectId)) throw fail('所选项目不存在');
  return {
    id: (existing && existing.id) || uid('l'),
    date,
    projectId,
    content: cleanText(body.content, 500, '开发记录', true),
    // 登记时刻：用于「深夜代码」这类隐藏成就；编辑记录时保持原值
    at: (existing && existing.at) || new Date().toISOString(),
  };
}

// ---------- 路由 ----------
async function handleApi(req, res, url) {
  const seg = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const method = req.method;
  const admin = isAdmin(req);

  if (method === 'GET' && seg[1] === 'state') {
    return sendJson(res, 200, { ...statePayload(), admin });
  }
  if (method === 'POST' && seg[1] === 'login') {
    const body = await readBody(req, 1024);
    if (typeof body.pass !== 'string' || body.pass !== ADMIN_PASS) return sendJson(res, 401, { error: '口令不对' });
    const token = crypto.randomBytes(24).toString('hex');
    sessions.add(token);
    return sendJson(res, 200, { token });
  }
  if (method === 'POST' && seg[1] === 'logout') {
    const auth = req.headers.authorization || '';
    sessions.delete(auth.startsWith('Bearer ') ? auth.slice(7) : '');
    return sendJson(res, 200, { ok: true });
  }

  if (!admin) return sendJson(res, 401, { error: '需要管理员口令' });

  if (seg[1] === 'projects') {
    if (method === 'POST' && seg.length === 2) {
      const before = xpSnapshot();
      const p = cleanProject(await readBody(req, 64 * 1024));
      data.projects.push(p);
      const newly = evaluateAchievements(data);
      await save();
      return sendJson(res, 201, { project: p, ...statePayload(newly), ...xpDelta(before) });
    }
    const idx = data.projects.findIndex((p) => p.id === seg[2]);
    if (seg.length === 3 && idx >= 0) {
      if (method === 'PUT') {
        const before = xpSnapshot();
        const p = cleanProject(await readBody(req, 64 * 1024), data.projects[idx]);
        data.projects[idx] = p;
        const newly = evaluateAchievements(data);
        await save();
        return sendJson(res, 200, { project: p, ...statePayload(newly), ...xpDelta(before) });
      }
      if (method === 'DELETE') {
        const [removed] = data.projects.splice(idx, 1);
        data.logs = data.logs.filter((l) => l.projectId !== removed.id);
        await save();
        return sendJson(res, 200, statePayload());
      }
    }
    return sendJson(res, 404, { error: '项目不存在' });
  }

  if (seg[1] === 'logs') {
    if (method === 'POST' && seg.length === 2) {
      const before = xpSnapshot();
      const log = cleanLog(await readBody(req, 64 * 1024));
      data.logs.push(log);
      const newly = evaluateAchievements(data);
      await save();
      return sendJson(res, 201, { log, ...statePayload(newly), ...xpDelta(before) });
    }
    if (seg.length === 3) {
      const idx = data.logs.findIndex((l) => l.id === seg[2]);
      if (idx < 0) return sendJson(res, 404, { error: '记录不存在' });
      if (method === 'PUT') {
        const before = xpSnapshot();
        const body = await readBody(req, 64 * 1024);
        data.logs[idx] = cleanLog({ ...data.logs[idx], ...body }, data.logs[idx]);
        const newly = evaluateAchievements(data);
        await save();
        return sendJson(res, 200, { log: data.logs[idx], ...statePayload(newly), ...xpDelta(before) });
      }
      if (method === 'DELETE') {
        data.logs.splice(idx, 1);
        await save();
        return sendJson(res, 200, statePayload());
      }
    }
    return sendJson(res, 404, { error: '记录不存在' });
  }

  if (method === 'POST' && seg[1] === 'upload') {
    const body = await readBody(req, MAX_UPLOAD * 1.4);
    const m = /^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(body.dataUrl || '');
    if (!m) return sendJson(res, 400, { error: '只支持 png / jpg / gif / webp 图片' });
    const buf = Buffer.from(m[2].replace(/\s/g, ''), 'base64');
    if (buf.length > MAX_UPLOAD) return sendJson(res, 413, { error: '图片不能超过 5MB' });
    const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
    const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
    return sendJson(res, 201, { url: `/uploads/${name}` });
  }

  return sendJson(res, 404, { error: '接口不存在' });
}

function serveStatic(req, res, url) {
  let rel;
  try {
    rel = decodeURIComponent(url.pathname);
  } catch (e) {
    res.writeHead(400);
    return res.end('Bad Request');
  }
  let baseDir = PUBLIC_DIR;
  if (rel.startsWith('/uploads/')) {
    baseDir = UPLOAD_DIR;
    rel = rel.slice('/uploads'.length);
  }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(baseDir, rel);
  if (file !== baseDir && !file.startsWith(baseDir + path.sep)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else serveStatic(req, res, url);
  } catch (e) {
    if (!res.headersSent) sendJson(res, e.status || 500, { error: e.message || '服务器错误' });
    else res.end();
  }
});

// 启动时清掉已不存在的成就 id，并补齐成就：手工改过 data.json 后保持一致
let startupDirty = false;
for (const id of Object.keys(data.achievements)) {
  if (!ACHIEVEMENT_DEFS.some((a) => a.id === id)) {
    delete data.achievements[id];
    startupDirty = true;
  }
}
if (evaluateAchievements(data).length) startupDirty = true;
if (startupDirty) save();

server.listen(PORT, '0.0.0.0', () => {
  console.log(`100 个 vibecoding 项目管理系统 已启动: http://localhost:${PORT}`);
  console.log(`管理员口令: ${ADMIN_PASS}`);
  console.log(process.env.ADMIN_PASS
    ? '  来源: 环境变量 ADMIN_PASS'
    : `  来源: ${PASS_FILE}（改这个文件或设 ADMIN_PASS 环境变量可换口令）`);
});
