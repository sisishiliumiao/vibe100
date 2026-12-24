// 登记 / 编辑开发记录
import { h, openModal, toast, todayStr } from './ui.js';
import { api } from './api.js';
import { store, run } from './store.js';

export function openLogForm({ date = todayStr(), projectId = '', log = null } = {}) {
  const isEdit = Boolean(log);
  const projects = store.data.projects;
  if (!projects.length) {
    toast('先建一个项目，再登记开发记录', 'error');
    return;
  }
  const current = log ? log.projectId : (projectId || projects[0].id);
  const err = h('div', { class: 'err' });
  const dateInput = h('input', { class: 'input', type: 'date', value: log ? log.date : date });
  const select = h('select', { class: 'select' },
    projects.map((p) => h('option', { value: p.id, selected: p.id === current }, p.name)));
  const content = h('textarea', {
    class: 'textarea',
    maxLength: 500,
    placeholder: '今天做了什么？',
  }, log ? log.content : '');

  const submit = async () => {
    const body = { date: dateInput.value, projectId: select.value, content: content.value };
    try {
      await run(() => (isEdit ? api.updateLog(log.id, body) : api.createLog(body)));
      toast(isEdit ? '记录已更新' : '记录已登记');
      close();
    } catch (e) {
      err.textContent = e.message;
    }
  };

  const { close } = openModal(isEdit ? '编辑开发记录' : '登记开发记录', h('div', null,
    h('div', { class: 'row' },
      h('div', { class: 'field' }, h('label', null, '日期'), dateInput),
      h('div', { class: 'field' }, h('label', null, '项目'), select)),
    h('div', { class: 'field' }, h('label', null, '做了什么 *'), content),
    err,
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: () => close() }, '取消'),
      h('button', { class: 'btn btn-primary', onclick: submit }, isEdit ? '保存' : '登记'))));
}
