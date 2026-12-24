// 项目详情：信息 + 开发记录时间线
import { h, progressBar, statusTag, confirmDialog, toast, STATUS_TEXT } from './ui.js';
import { store, go, run, projectById, logsOf } from './store.js';
import { api } from './api.js';
import { openProjectForm } from './project-form.js';
import { openLogForm } from './log-form.js';

function logRow(l, project) {
  return h('div', { class: 'log-item', style: { borderLeftColor: project.color } },
    h('div', { class: 'log-item-head' },
      h('span', null, l.date),
      store.canEdit
        ? h('div', { class: 'log-actions' },
          h('button', { class: 'btn btn-small', onclick: () => openLogForm({ log: l }) }, '改'),
          h('button', {
            class: 'btn btn-small btn-danger',
            onclick: async () => {
              if (!await confirmDialog('删除记录', `${l.date} 的这条记录删掉就找不回来了。`)) return;
              await run(() => api.deleteLog(l.id));
              toast('记录已删除');
            },
          }, '删'))
        : null),
    h('div', { class: 'log-item-content' }, l.content));
}

export function renderProject() {
  const p = projectById(store.projectId);
  if (!p) {
    return h('section', null, h('div', { class: 'panel empty' },
      '这个项目不存在了。',
      h('div', { style: { marginTop: '12px' } },
        h('button', { class: 'btn', onclick: () => go('home') }, '返回概览'))));
  }
  const logs = logsOf(p.id).sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1));
  const meta = [
    ['创建于', p.createdAt],
    ['状态', STATUS_TEXT[p.status]],
    ['开发记录', `${logs.length} 条`],
    ['有记录的天数', `${new Set(logs.map((l) => l.date)).size} 天`],
  ];
  if (p.completedAt) meta.push(['完成于', p.completedAt]);
  if (p.pausedAt) meta.push(['搁置于', p.pausedAt]);
  if (p.revivedAt) meta.push(['复活于', p.revivedAt]);

  return h('section', null,
    h('div', { class: 'toolbar', style: { marginTop: 0 } },
      h('button', { class: 'btn', onclick: () => go('home') }, '← 返回概览'),
      h('span', { class: 'spacer' }),
      store.canEdit ? h('button', { class: 'btn', onclick: () => openLogForm({ projectId: p.id }) }, '+ 登记记录') : null,
      store.canEdit ? h('button', { class: 'btn', onclick: () => openProjectForm(p) }, '编辑') : null,
      store.canEdit
        ? h('button', {
          class: 'btn btn-danger',
          onclick: async () => {
            if (!await confirmDialog('删除项目', `「${p.name}」和它的 ${logs.length} 条开发记录会一起删除，无法恢复。`)) return;
            await run(() => api.deleteProject(p.id));
            toast('项目已删除');
            go('home');
          },
        }, '删除')
        : null),

    h('div', { class: 'panel' },
      h('div', { class: 'detail-head' },
        h('div', { class: 'detail-cover' },
          p.cover ? h('img', { src: p.cover, alt: '' }) : h('span', { class: 'cover-placeholder' }, '▚▚▚')),
        h('div', null,
          h('div', { class: 'detail-name' }, p.name),
          h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', margin: '8px 0' } },
            statusTag(p.status),
            h('span', { class: 'dot', style: { width: '10px', height: '10px', background: p.color } }),
            p.repo
              ? h('a', { href: p.repo, target: '_blank', rel: 'noopener noreferrer' }, 'GitHub 仓库 ↗')
              : h('span', { class: 'hint' }, '没填仓库链接')),
          progressBar(p.progress, p.color),
          h('div', { class: 'detail-desc' }, p.desc || '（还没有简介）'),
          h('div', { class: 'detail-meta' },
            meta.map(([k, v]) => h('div', null, `${k}: `, h('b', null, v))))))),

    h('div', { class: 'panel' },
      h('h2', { class: 'panel-title' }, `DEV.LOG // 开发记录 (${logs.length})`),
      logs.length
        ? h('div', { class: 'timeline' }, logs.map((l) => logRow(l, p)))
        : h('div', { class: 'empty' }, store.canEdit ? '还没有记录，点右上角「+ 登记记录」。' : '还没有开发记录。')));
}
