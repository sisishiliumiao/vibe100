// 成就系统：RPG 徽章墙 + 经验值/等级
import { h, progressBar } from './ui.js';
import { store, playerStatus } from './store.js';
import { iconSvg } from './icons.js';

function xpRow(label, count, each, total) {
  return h('div', { class: 'xp-row' },
    h('span', { class: 'xp-label' }, label),
    h('span', { class: 'xp-count' }, `×${count}`),
    h('span', { class: 'xp-each' }, each ? `+${each}` : ''),
    h('span', { class: 'xp-total' }, `= ${total} XP`));
}

export function renderAchievements() {
  const ps = playerStatus();
  const list = store.data.achievements;
  const hiddenTotal = list.filter((a) => a.hidden).length;
  const hiddenUnlocked = list.filter((a) => a.hidden && a.unlockedAt).length;

  const badges = list.map((a) => {
    const unlocked = Boolean(a.unlockedAt);
    const masked = a.hidden && !unlocked;
    return h('div', { class: `badge tier-${a.tier}${unlocked ? '' : ' locked'}${masked ? ' masked' : ''}` },
      h('div', { class: 'badge-icon', html: iconSvg(a.icon, a.tier) }),
      h('div', { class: 'badge-info' },
        h('div', { class: 'badge-name' },
          a.name,
          a.hidden && unlocked ? h('span', { class: 'tag tag-hidden' }, '隐藏') : null),
        h('div', { class: 'badge-desc' }, a.desc),
        h('div', { class: 'badge-meta' },
          masked
            ? null
            : h('div', { style: { flex: 1 } }, progressBar(Math.round((a.progress / a.target) * 100), 'var(--tier)')),
          unlocked
            ? h('span', { class: 'unlocked-at' }, `★ ${a.unlockedAt}`)
            : masked
              ? h('span', { class: 'xp-chip' }, `解锁可得 +${a.xp} XP`)
              : h('span', { class: 'hint' }, `${a.progress}/${a.target} · +${a.xp} XP`))));
  });

  return h('section', null,
    h('div', { class: 'panel' },
      h('h2', { class: 'panel-title' }, 'PLAYER // 开发者档案'),
      h('div', { class: 'player' },
        h('div', null,
          h('div', { class: 'player-name' }, `LV.${ps.level} ${ps.title}`),
          h('div', { class: 'player-title' },
            ps.need
              ? `总经验 ${ps.xp} XP · 距离下一级还差 ${ps.need - ps.cur} XP`
              : `总经验 ${ps.xp} XP · 已满级`)),
        h('div', { class: 'player-exp' }, progressBar(ps.exp, '#ffd23f'))),
      h('div', { class: 'player-title', style: { marginTop: '8px' } },
        ps.nextTitle
          ? `下一称号：${ps.nextTitle.title}（${ps.nextTitle.level} 级解锁）`
          : `已解锁最高称号 · 等级上限 ${ps.maxLevel}`),
      h('div', { class: 'player-title', style: { marginTop: '4px' } },
        `已点亮徽章 ${ps.unlocked} / ${ps.total} · 隐藏成就 ${hiddenUnlocked} / ${hiddenTotal}`),
      h('div', { class: 'xp-table' },
        (ps.parts || []).map((p) => xpRow(p.label, p.count, p.each, p.total)),
        xpRow('解锁徽章', ps.unlocked, 0, ps.badgeXp || 0))),
    h('div', { class: 'badges' }, badges));
}
