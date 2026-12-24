// 入口：导航、渲染调度、登录注册、分享
import {
  store, init, subscribe, go, playerStatus, sendLoginCode, verifyLoginCode, logout, saveProfile,
} from './store.js';
import { shareUrl } from './api.js';
import { h, openModal, toast, confirmDialog } from './ui.js';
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
const shareBtn = document.getElementById('share-btn');
const lvChip = document.getElementById('lv-chip');
const footerInfo = document.getElementById('footer-info');

// 出错要看得见：静默失败最难查
window.addEventListener('error', (e) => {
  toast(`出错了：${e.message}`, 'error');
});
window.addEventListener('unhandledrejection', (e) => {
  const r = e.reason;
  toast(`出错了：${(r && r.message) || r}`, 'error');
});

// ---------- 视图 ----------
function renderLanding() {
  return h('section', null,
    h('div', { class: 'panel' },
      h('h2', { class: 'panel-title' }, 'WELCOME // 100 个 vibecoding 项目'),
      h('p', null, store.shareError || '登录后你有一本自己的项目册：自己的项目、开发记录、成就和等级。'),
      h('p', { class: 'hint' }, '用邮箱验证码登录，不用记密码。数据只属于你自己，别人看不到；想给人看就开「分享」。'),
      h('div', { class: 'actions' },
        h('button', { class: 'btn btn-primary', onclick: openAuth }, '登录 / 注册'))));
}

function sharedBanner() {
  return h('div', { class: 'panel banner' },
    h('span', null, `正在看 ${store.ownerName} 的主页 · 只读`),
    h('span', { class: 'hint' }, '别人的项目册，只能看，不能改。'),
    store.user
      ? h('button', { class: 'btn btn-small', onclick: backToMine }, '回到我的主页')
      : h('button', { class: 'btn btn-small', onclick: openAuth }, '我也要做一本'));
}

function render() {
  const ps = playerStatus();
  lvChip.textContent = `LV.${ps.level}`;

  if (store.mode === 'own') {
    authBtn.textContent = '退出登录';
    shareBtn.style.display = '';
  } else if (store.mode === 'shared') {
    authBtn.textContent = store.user ? '回到我的主页' : '登录 / 注册';
    shareBtn.style.display = 'none';
  } else {
    authBtn.textContent = '登录 / 注册';
    shareBtn.style.display = 'none';
  }

  const who = store.mode === 'own'
    ? `我的主页 · ${store.ownerName}`
    : store.mode === 'shared'
      ? `${store.ownerName} 的主页（只读）`
      : '未登录';
  footerInfo.textContent = `${who} · 项目 ${store.data.projects.length}/100 · 徽章 ${ps.unlocked}/${ps.total}`;

  if (store.mode === 'guest') {
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    app.replaceChildren(renderLanding());
    return;
  }

  const view = VIEWS[store.view] || renderHome;
  app.replaceChildren(...(store.mode === 'shared' ? [sharedBanner(), view()] : [view()]));
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === store.view);
  });
}

// ---------- 登录 / 注册 ----------
function openAuth() {
  const err = h('div', { class: 'err' });
  const email = h('input', { class: 'input', type: 'email', placeholder: '你的邮箱' });
  const code = h('input', { class: 'input', inputMode: 'numeric', maxLength: 8, placeholder: '邮箱收到的验证码' });
  const sendBtn = h('button', { class: 'btn', type: 'button' }, '获取验证码');
  const submitBtn = h('button', { class: 'btn btn-primary', type: 'button' }, '登录');
  let cooldown = 0;

  const send = async () => {
    const addr = email.value.trim();
    if (!addr) {
      err.textContent = '先填邮箱';
      return;
    }
    sendBtn.disabled = true;
    err.textContent = '';
    try {
      await sendLoginCode(addr);
      toast('验证码已发送');
      cooldown = 60;
      sendBtn.textContent = `${cooldown}s 后重发`;
      const timer = setInterval(() => {
        cooldown -= 1;
        if (cooldown <= 0) {
          clearInterval(timer);
          sendBtn.disabled = false;
          sendBtn.textContent = '重新获取';
        } else {
          sendBtn.textContent = `${cooldown}s 后重发`;
        }
      }, 1000);
      code.focus();
    } catch (e) {
      err.textContent = e.message;
      sendBtn.disabled = false;
    }
  };

  const submit = async () => {
    submitBtn.disabled = true;
    err.textContent = '';
    try {
      await verifyLoginCode(code.value.trim());
      toast(store.user && store.user.email ? `已登录 ${store.user.email}` : '已登录');
      close();
    } catch (e) {
      err.textContent = e.message;
    } finally {
      submitBtn.disabled = false;
    }
  };

  sendBtn.addEventListener('click', send);
  submitBtn.addEventListener('click', submit);
  code.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  email.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });

  const { close } = openModal('登录 / 注册', h('div', null,
    h('div', { class: 'field' }, h('label', null, '邮箱'), email),
    h('div', { class: 'field' },
      h('label', null, '验证码'),
      h('div', { class: 'row' }, code, sendBtn)),
    h('div', { class: 'hint' }, '第一次登录会自动创建你的账号和项目册，数据只属于你自己。'),
    err,
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: () => close() }, '取消'),
      submitBtn)));
}

function backToMine() {
  const u = new URL(location.href);
  u.searchParams.delete('u');
  history.replaceState(null, '', u.toString());
  init().then(render).catch((e) => toast(e.message, 'error'));
}

authBtn.addEventListener('click', async () => {
  if (store.mode === 'own') {
    try {
      await logout();
      toast('已退出登录');
    } catch (e) {
      toast(e.message, 'error');
    }
    return;
  }
  if (store.mode === 'shared' && store.user) return backToMine();
  openAuth();
});

// ---------- 分享 ----------
async function copyText(textToCopy) {
  try {
    await navigator.clipboard.writeText(textToCopy);
    return true;
  } catch (e) {
    const ta = h('textarea', { value: textToCopy, style: { position: 'fixed', opacity: '0' } });
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

function openShare() {
  const p = store.profile;
  if (!p) return;
  const err = h('div', { class: 'err' });
  const name = h('input', { class: 'input', value: p.display_name, maxLength: 40 });
  const toggle = h('input', { type: 'checkbox', checked: p.share_enabled });
  const link = h('div', { class: 'share-link' }, p.share_enabled ? shareUrl(p.share_code) : '（打开「公开分享」后才有链接）');
  const copyBtn = h('button', { class: 'btn btn-small', disabled: !p.share_enabled }, '复制链接');

  const act = async (patch, okMsg) => {
    err.textContent = '';
    try {
      await saveProfile(patch);
      toast(okMsg);
      close();
      openShare();
    } catch (e) {
      err.textContent = e.message;
    }
  };

  toggle.addEventListener('change', () => act(
    { shareEnabled: toggle.checked },
    toggle.checked ? '已公开分享' : '已关闭分享，链接立即失效',
  ));
  copyBtn.addEventListener('click', async () => {
    const ok = await copyText(shareUrl(store.profile.share_code));
    toast(ok ? '链接已复制' : '复制失败，手动选中链接复制', ok ? 'info' : 'error');
  });

  const { close } = openModal('分享我的主页', h('div', null,
    h('div', { class: 'field' },
      h('label', null, '昵称（别人在你的主页上看到的名字）'),
      h('div', { class: 'row' }, name,
        h('button', {
          class: 'btn',
          type: 'button',
          style: { flex: '0 0 auto' },
          onclick: () => act({ displayName: name.value.trim() }, '昵称已保存'),
        }, '保存'))),
    h('div', { class: 'field' },
      h('label', { class: 'switch' }, toggle, '公开分享（拿到链接的人只能看，不能改）')),
    h('div', { class: 'field' },
      h('label', null, '分享链接'),
      h('div', { class: 'row' }, link, copyBtn)),
    h('div', { class: 'hint' }, '关掉开关，旧链接立刻失效。「重置链接」会换一个分享码，之前发出去的链接全部作废。'),
    err,
    h('div', { class: 'actions' },
      h('button', {
        class: 'btn btn-danger',
        onclick: async () => {
          if (!await confirmDialog('重置链接', '重置后，之前发出去的分享链接全部作废。')) return;
          act({ resetLink: true }, '链接已重置');
        },
      }, '重置链接'),
      h('button', { class: 'btn', onclick: () => close() }, '关闭'))));
}

shareBtn.addEventListener('click', openShare);

// ---------- 全局 ----------
document.getElementById('nav').addEventListener('click', (e) => {
  const btn = e.target.closest('.nav-btn');
  if (btn && store.mode !== 'guest') go(btn.dataset.view);
});

document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea, select') || document.querySelector('.modal-backdrop')) return;
  const map = { 1: 'home', 2: 'calendar', 3: 'heatmap', 4: 'achievements' };
  if (map[e.key] && store.mode !== 'guest') go(map[e.key]);
});

subscribe(render);

init()
  .then(() => {
    render();
    if (store.shareError && store.mode !== 'guest') toast(store.shareError, 'error');
  })
  .catch((e) => {
    app.replaceChildren(h('div', { class: 'panel' },
      h('h2', { class: 'panel-title' }, '启动失败'),
      h('p', { style: { color: 'var(--red)' } }, e.message)));
  });
