// 新建 / 编辑项目的弹窗表单
import { h, openModal, toast, STATUS_TEXT } from './ui.js';
import { api } from './api.js';
import { store, run } from './store.js';

export function openProjectForm(project) {
  const isEdit = Boolean(project);
  const p = project || { name: '', desc: '', status: 'dev', progress: 0, repo: '', cover: '', color: '' };
  const palette = store.data.palette;
  let color = p.color || palette[store.data.projects.length % palette.length];

  const err = h('div', { class: 'err' });
  const name = h('input', { class: 'input', maxLength: 40, value: p.name, placeholder: '例如：像素番茄钟' });
  const desc = h('textarea', { class: 'textarea', maxLength: 200, placeholder: '一句话说清它是什么' }, p.desc);
  const status = h('select', { class: 'select' },
    Object.entries(STATUS_TEXT).map(([k, v]) => h('option', { value: k, selected: p.status === k }, v)));
  const progress = h('input', { class: 'input', type: 'number', min: 0, max: 100, value: p.progress });
  const repo = h('input', { class: 'input', value: p.repo, placeholder: 'https://github.com/...' });
  const cover = h('input', { class: 'input', value: p.cover, placeholder: '上传图片后自动填入，也可直接贴链接' });
  const preview = h('div', { class: 'detail-cover', style: { maxWidth: '200px', marginTop: '8px' } });
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', style: { display: 'none' } });

  const renderPreview = () => {
    preview.replaceChildren(cover.value ? h('img', { src: cover.value, alt: '' }) : h('span', { class: 'hint' }, '暂无封面'));
  };
  cover.addEventListener('input', renderPreview);
  renderPreview();

  file.addEventListener('change', async () => {
    const f = file.files[0];
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) {
      err.textContent = '图片不能超过 5MB';
      return;
    }
    err.textContent = '';
    const dataUrl = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(new Error('读取图片失败'));
      r.readAsDataURL(f);
    });
    try {
      const { url } = await api.upload(dataUrl);
      cover.value = url;
      renderPreview();
    } catch (e) {
      err.textContent = e.message;
    }
    file.value = '';
  });

  const swatches = palette.map((c) => h('button', {
    type: 'button',
    class: `color-swatch${c === color ? ' active' : ''}`,
    style: { background: c },
    title: c,
    onclick: (e) => {
      color = c;
      swatches.forEach((s) => s.classList.remove('active'));
      e.currentTarget.classList.add('active');
    },
  }));

  const submit = async () => {
    const body = {
      name: name.value,
      desc: desc.value,
      status: status.value,
      progress: Number(progress.value) || 0,
      repo: repo.value,
      cover: cover.value,
      color,
    };
    try {
      await run(() => (isEdit ? api.updateProject(p.id, body) : api.createProject(body)));
      toast(isEdit ? '已保存' : '项目已创建');
      close();
    } catch (e) {
      err.textContent = e.message;
    }
  };

  const { close } = openModal(isEdit ? '编辑项目' : '新建项目', h('div', null,
    h('div', { class: 'field' }, h('label', null, '项目名称 *'), name),
    h('div', { class: 'field' }, h('label', null, '简介'), desc),
    h('div', { class: 'row' },
      h('div', { class: 'field' }, h('label', null, '状态'), status),
      h('div', { class: 'field' }, h('label', null, '进度 %（选“已完成”会自动拉满）'), progress)),
    h('div', { class: 'field' }, h('label', null, 'GitHub 仓库链接'), repo),
    h('div', { class: 'field' },
      h('label', null, '封面'),
      h('div', { class: 'row' },
        cover,
        h('button', { class: 'btn', type: 'button', style: { flex: '0 0 auto' }, onclick: () => file.click() }, '上传图片')),
      file,
      preview),
    h('div', { class: 'field' }, h('label', null, '项目颜色（日历 / 进度条用）'), h('div', { class: 'color-picker' }, swatches)),
    err,
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: () => close() }, '取消'),
      h('button', { class: 'btn btn-primary', onclick: submit }, isEdit ? '保存' : '创建'))));
}
