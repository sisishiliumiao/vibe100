// 首页概览：统计 + 项目卡片
import { h, progressBar, statusTag, STATUS_TEXT } from './ui.js';
import { store, go } from './store.js';
import { openProjectForm } from './project-form.js';

function stat(label, value, cls) {
  return h('div', { class: 'stat' },
    h('div', { class: 'stat-label' }, label),
    h('div', { class: `stat-value ${cls || ''}` }, String(value)));
}

function card(p) {
  return h('article', { class: 'card', onclick: () => go('project', { projectId: p.id }) },
    h('div', { class: 'card-cover' },
      p.cover ? h('img', { src: p.cover, alt: '', loading: 'lazy' }) : h('span', { class: 'cover-placeholder' }, '▚▚▚')),
    h('div', { class: 'card-body' },
      h('div', { class: 'card-name' },
        h('span', { class: 'dot', style: { background: p.color } }),
        p.name),
      h('div', { class: 'card-desc' }, p.desc || '（还没有简介）'),
      progressBar(p.progress, p.color),
      h('div', { class: 'card-foot' },
        statusTag(p.status),
        p.repo
          ? h('a', {
            class: 'card-repo',
            href: p.repo,
            target: '_blank',
            rel: 'noopener noreferrer',
            onclick: (e) => e.stopPropagation(),
          }, 'REPO ↗')
          : null)));
}

export function renderHome() {
  const { stats, projects } = store.data;
  const list = store.filter === 'all' ? projects : projects.filter((p) => p.status === store.filter);

  const filters = [['all', `全部 ${projects.length}`]].concat(
    Object.entries(STATUS_TEXT).map(([k, v]) => [k, `${v} ${projects.filter((p) => p.status === k).length}`]));

  return h('section', null,
    h('div', { class: 'panel' },
      h('h2', { class: 'panel-title' }, 'SYSTEM.STATUS // 概览'),
      h('div', { class: 'stats' },
        stat('项目总数', stats.projectCount ?? 0),
        stat('正在开发', stats.devCount ?? 0),
        stat('已完成', stats.doneCount ?? 0, 'gold'),
        stat('暂停搁置', stats.pausedCount ?? 0, 'red'),
        stat('累计开发天数', stats.devDays ?? 0, 'cyan'))),

    h('div', { class: 'toolbar' },
      filters.map(([k, label]) => h('button', {
        class: `chip${store.filter === k ? ' active' : ''}`,
        onclick: () => { store.filter = k; go('home'); },
      }, label)),
      h('span', { class: 'spacer' }),
      store.canEdit ? h('button', { class: 'btn btn-primary', onclick: () => openProjectForm() }, '+ 新建项目') : null),

    list.length
      ? h('div', { class: 'cards' }, list.map(card))
      : h('div', { class: 'panel empty' },
        projects.length ? '这个状态下还没有项目' : store.canEdit ? '还没有项目，点右上角「+ 新建项目」开张。' : '还没有项目。'));
}
