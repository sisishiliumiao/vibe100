// DOM 小工具：元素构造、进度条、弹窗、提示
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') {
        for (const [sk, sv] of Object.entries(v)) {
          if (sk.startsWith('--')) el.style.setProperty(sk, sv);
          else el.style[sk] = sv;
        }
      }
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'html') el.innerHTML = v;
      else if (k in el) el[k] = v;
      else el.setAttribute(k, v);
    }
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export const STATUS_TEXT = { dev: '开发中', done: '已完成', paused: '搁置' };

export function statusTag(status) {
  return h('span', { class: `tag tag-${status}` }, STATUS_TEXT[status] || status);
}

// 20 格像素进度条
export function progressBar(progress, color) {
  const cells = [];
  const on = Math.round((Math.max(0, Math.min(100, progress)) / 100) * 20);
  for (let i = 0; i < 20; i += 1) {
    cells.push(h('div', { class: `bar-cell${i < on ? ' on' : ''}` }));
  }
  return h('div', { class: 'bar', style: { '--bar-color': color || '#33ff66' } },
    h('div', { class: 'bar-cells' }, cells),
    h('span', { class: 'bar-pct' }, `${progress}%`));
}

export function toast(message, type = 'info') {
  const root = document.getElementById('toast-root');
  const el = h('div', { class: `toast ${type}` }, message);
  root.append(el);
  setTimeout(() => el.remove(), type === 'error' ? 4000 : 2600);
}

export function unlockToast(badge, iconHtml) {
  const root = document.getElementById('toast-root');
  const el = h('div', { class: 'toast unlock' },
    h('div', { class: `badge-icon tier-${badge.tier}`, html: iconHtml }),
    h('div', null,
      h('div', { class: 'unlock-title' }, badge.hidden ? '★ 隐藏成就解锁' : '★ 成就解锁'),
      h('div', null, badge.name),
      h('div', { class: 'hint' }, `${badge.desc} · +${badge.xp || 0} XP`)));
  root.append(el);
  setTimeout(() => el.remove(), 6000);
}

export function xpToast(gain) {
  const root = document.getElementById('toast-root');
  const el = h('div', { class: 'toast xp' }, `+${gain} XP`);
  root.append(el);
  setTimeout(() => el.remove(), 2600);
}

export function levelUpToast(player) {
  const root = document.getElementById('toast-root');
  const el = h('div', { class: 'toast unlock levelup' },
    h('div', { class: 'levelup-num' }, `LV.${player.level}`),
    h('div', null,
      h('div', { class: 'unlock-title' }, '▲ 升级'),
      h('div', null, player.title),
      h('div', { class: 'hint' }, `总经验 ${player.xp} XP`)));
  root.append(el);
  setTimeout(() => el.remove(), 6000);
}

export function openModal(title, content, onClose) {
  const root = document.getElementById('modal-root');
  const modal = h('div', { class: 'modal' }, h('h2', { class: 'modal-title' }, title), content);
  const backdrop = h('div', { class: 'modal-backdrop' }, modal);
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
    if (onClose) onClose();
  }
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
  document.addEventListener('keydown', onKey);
  root.append(backdrop);
  const first = modal.querySelector('input, textarea, select');
  if (first) first.focus();
  return { close, modal };
}

export function confirmDialog(title, message) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const { close } = openModal(title, h('div', null,
      h('p', null, message),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onclick: () => { finish(false); close(); } }, '取消'),
        h('button', { class: 'btn btn-danger', onclick: () => { finish(true); close(); } }, '确认删除'))),
    () => finish(false));
  });
}

export const pad2 = (n) => String(n).padStart(2, '0');
export function dateStr(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export const todayStr = () => dateStr(new Date());
