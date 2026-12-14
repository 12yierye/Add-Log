'use strict';

(function () {
  const api = window.addlog;

  const state = {
    entries: [],
    config: null,
    editingId: null,
    kind: 'event',
    timeMode: 'point',
    filter: 'all',
    query: '',
    meta: null
  };

  const STATUS_TONE = {
    进行中: 'orange',
    筹备中: 'gray',
    已完成: 'green',
    待定: 'gray',
    已取消: 'gray'
  };

  const KIND_LABEL = { event: '事件', custom: '自定义', violation: '违纪' };

  const el = id => document.getElementById(id);

  const dom = {
    list: el('entryList'),
    listCount: el('listCount'),
    search: el('search'),
    filters: el('filters'),
    syncState: el('syncState'),
    editorTitle: el('editorTitle'),
    editorSub: el('editorSub'),
    editFlag: el('editFlag'),
    form: el('form'),
    date: el('date'),
    dateHint: el('dateHint'),
    start: el('start'),
    end: el('end'),
    timeDash: el('timeDash'),
    dur: el('dur'),
    title: el('title'),
    content: el('content'),
    status: el('status'),
    vioList: el('vioList'),
    vioEmpty: el('vioEmpty'),
    btnDelete: el('btnDelete'),
    modal: el('settingsModal'),
    toastWrap: el('toastWrap')
  };

  /* ---------------- 工具 ---------------- */

  function esc(text) {
    return String(text === null || text === undefined ? '' : text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function todayStr(offsetDays) {
    const d = new Date();
    if (offsetDays) d.setDate(d.getDate() - offsetDays);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function nowHHMM() {
    const d = new Date();
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function weekdayOf(dateStr) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return '';
    const [y, m, d] = dateStr.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    return '周' + '日一二三四五六'[date.getDay()];
  }

  function addMinutes(hhmm, minutes) {
    if (!/^\d{2}:\d{2}$/.test(hhmm || '')) return '';
    const [h, m] = hhmm.split(':').map(Number);
    let total = h * 60 + m + minutes;
    total = ((total % 1440) + 1440) % 1440;
    return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
  }

  function humanDuration(start, end) {
    if (!start || !end) return '';
    const [h1, m1] = start.split(':').map(Number);
    const [h2, m2] = end.split(':').map(Number);
    const diff = h2 * 60 + m2 - (h1 * 60 + m1);
    if (diff <= 0) return '';
    const h = Math.floor(diff / 60);
    const m = diff % 60;
    if (h && m) return `${h} 小时 ${m} 分`;
    if (h) return `${h} 小时`;
    return `${m} 分钟`;
  }

  function relativeDay(dateStr) {
    if (!dateStr) return '';
    const target = new Date(dateStr + 'T00:00:00');
    const today = new Date(todayStr() + 'T00:00:00');
    const diff = Math.round((today - target) / 86400000);
    if (diff === 0) return '今天';
    if (diff === 1) return '昨天';
    if (diff === 2) return '前天';
    if (diff === -1) return '明天';
    return diff > 0 ? `${diff} 天前` : `${-diff} 天后`;
  }

  function toast(message, type, title) {
    const box = document.createElement('div');
    box.className = 'toast' + (type ? ' ' + type : '');
    if (title) {
      const strong = document.createElement('strong');
      strong.textContent = title;
      box.appendChild(strong);
    }
    const span = document.createElement('span');
    span.textContent = message;
    box.appendChild(span);
    dom.toastWrap.appendChild(box);
    const ttl = type === 'err' ? 6500 : 3600;
    setTimeout(() => {
      box.style.transition = 'opacity .25s, transform .25s';
      box.style.opacity = '0';
      box.style.transform = 'translateY(6px)';
      setTimeout(() => box.remove(), 260);
    }, ttl);
  }

  function setSyncState(text, tone) {
    dom.syncState.textContent = text;
    dom.syncState.className = 'sync-state' + (tone ? ' is-' + tone : '');
    dom.syncState.title = text;
  }

  /* ---------------- 列表 ---------------- */

  function matchesFilter(entry) {
    if (state.filter === 'event' && entry.kind !== 'event') return false;
    if (state.filter === 'custom' && entry.kind !== 'custom') return false;
    if (state.filter === 'violation' && entry.kind !== 'violation') return false;
    if (state.filter === 'hasVio' && !(entry.violations && entry.violations.length)) return false;

    const q = state.query.trim().toLowerCase();
    if (!q) return true;
    const hay = [
      entry.title,
      entry.content,
      entry.date,
      entry.status,
      ...(entry.violations || []).map(v => `${v.member} ${v.level} ${v.action} ${v.note}`)
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  }

  function renderList() {
    const visible = state.entries.filter(matchesFilter);
    dom.listCount.textContent = `${visible.length} 条记录` + (visible.length !== state.entries.length ? ` / 共 ${state.entries.length}` : '');

    if (!visible.length) {
      dom.list.innerHTML = '';
      const empty = document.createElement('div');
      empty.className = 'list-empty';
      empty.textContent = state.entries.length ? '没有匹配的记录' : '还没有记录，点右上角新建';
      dom.list.appendChild(empty);
      return;
    }

    dom.list.innerHTML = visible
      .map(entry => {
        const timeText =
          entry.timeMode === 'allday' || !entry.start
            ? ''
            : entry.timeMode === 'range' && entry.end && entry.end !== entry.start
            ? `${entry.start}–${entry.end}`
            : entry.start;
        const statusPill = entry.status
          ? `<span class="pill ${STATUS_TONE[entry.status] || 'gray'}">${esc(entry.status)}</span>`
          : '';
        const vioPill =
          entry.violations && entry.violations.length
            ? `<span class="pill red">违纪 ${entry.violations.length}</span>`
            : '';
        const kindPill = `<span class="pill gray">${KIND_LABEL[entry.kind] || '事件'}</span>`;
        const titleCls = entry.title ? 'entry-card-title' : 'entry-card-title muted';
        const titleText = entry.title || entry.content.slice(0, 40) || '（无标题）';
        return `<div class="entry-card kind-${entry.kind}${entry.id === state.editingId ? ' is-active' : ''}" data-id="${esc(
          entry.id
        )}">
          <div class="entry-card-top">
            <span class="entry-card-date">${esc(entry.date)}</span>
            ${timeText ? `<span class="entry-card-time">${esc(timeText)}</span>` : ''}
          </div>
          <div class="${titleCls}">${esc(titleText)}</div>
          <div class="entry-card-foot">${kindPill}${statusPill}${vioPill}</div>
          <button type="button" class="entry-del" data-del="${esc(entry.id)}" title="删除">×</button>
        </div>`;
      })
      .join('');
  }

  /* ---------------- 表单 ---------------- */

  function setKind(kind) {
    state.kind = kind;
    document.querySelectorAll('#kindGroup .seg').forEach(b => {
      b.classList.toggle('is-active', b.dataset.kind === kind);
    });
    dom.title.placeholder =
      kind === 'violation' ? '例如：例会迟到' : kind === 'custom' ? '例如：临时加练' : '例如：迎新宣传准备';
    if (kind === 'violation' && !readViolations().length) addViolationRow({});
  }

  function setTimeMode(mode) {
    state.timeMode = mode;
    document.querySelectorAll('#timeModeGroup .seg').forEach(b => {
      b.classList.toggle('is-active', b.dataset.mode === mode);
    });
    const isAllday = mode === 'allday';
    dom.start.hidden = isAllday;
    dom.end.hidden = isAllday || mode !== 'range';
    dom.timeDash.hidden = isAllday || mode !== 'range';
    if (mode === 'range' && dom.start.value && !dom.end.value) {
      dom.end.value = addMinutes(dom.start.value, 60);
    }
    updateDuration();
  }

  function updateDuration() {
    if (state.timeMode === 'range') {
      dom.dur.textContent = humanDuration(dom.start.value, dom.end.value);
    } else {
      dom.dur.textContent = '';
    }
  }

  function updateDateHint() {
    const value = dom.date.value;
    if (!value) {
      dom.dateHint.textContent = '未填日期时按今天计算';
      return;
    }
    const rel = relativeDay(value);
    dom.dateHint.textContent = `${weekdayOf(value)}${rel ? ' · ' + rel : ''}`;
  }

  function addViolationRow(vio) {
    const row = document.createElement('div');
    row.className = 'vio-row';
    row.innerHTML = `
      <input type="text" class="vr-member" maxlength="40" placeholder="成员姓名" value="${esc(vio.member || '')}">
      <select class="vr-level">
        <option value="轻微">轻微</option>
        <option value="一般">一般</option>
        <option value="严重">严重</option>
      </select>
      <input type="text" class="vr-action" maxlength="40" placeholder="处理方式，如 口头警告" value="${esc(vio.action || '')}">
      <button type="button" class="vr-del" title="移除">×</button>
      <textarea class="vr-note" rows="2" maxlength="400" placeholder="情况说明（可留空）">${esc(vio.note || '')}</textarea>
    `;
    row.querySelector('.vr-level').value = vio.level || '一般';
    row.querySelector('.vr-del').addEventListener('click', () => {
      row.remove();
      syncVioEmpty();
    });
    dom.vioList.appendChild(row);
    syncVioEmpty();
  }

  function syncVioEmpty() {
    dom.vioEmpty.hidden = !!dom.vioList.querySelector('.vio-row');
  }

  function readViolations() {
    return Array.from(dom.vioList.querySelectorAll('.vio-row'))
      .map(row => ({
        member: row.querySelector('.vr-member').value.trim(),
        level: row.querySelector('.vr-level').value,
        action: row.querySelector('.vr-action').value.trim(),
        note: row.querySelector('.vr-note').value.trim()
      }))
      .filter(v => v.member || v.action || v.note);
  }

  function resetForm() {
    state.editingId = null;
    dom.form.reset();
    dom.vioList.innerHTML = '';
    dom.vioEmpty.hidden = false;
    dom.date.value = todayStr();
    dom.start.value = nowHHMM();
    dom.end.value = '';
    dom.status.value = '';
    setKind('event');
    setTimeMode('point');
    updateDateHint();
    updateDuration();
    dom.editorTitle.textContent = '新建日志';
    dom.editorSub.textContent = '默认日期为今天，可以随时调整';
    dom.editFlag.hidden = true;
    dom.btnDelete.hidden = true;
    renderList();
  }

  function loadEntry(entry) {
    state.editingId = entry.id;
    dom.date.value = entry.date;
    dom.title.value = entry.title || '';
    dom.content.value = entry.content || '';
    dom.status.value = entry.status || '';
    dom.start.value = entry.start || '';
    dom.end.value = entry.end || '';
    setKind(entry.kind || 'event');
    setTimeMode(entry.timeMode || 'point');
    dom.vioList.innerHTML = '';
    (entry.violations || []).forEach(addViolationRow);
    syncVioEmpty();
    updateDateHint();
    updateDuration();
    dom.editorTitle.textContent = entry.title || '（无标题日志）';
    dom.editorSub.textContent = `${entry.date}${weekdayOf(entry.date) ? ' · ' + weekdayOf(entry.date) : ''} · 最后修改 ${formatStamp(entry.updatedAt)}`;
    dom.editFlag.hidden = false;
    dom.btnDelete.hidden = false;
    renderList();
  }

  function formatStamp(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function collectForm() {
    const violations = readViolations();
    return {
      id: state.editingId || undefined,
      kind: state.kind,
      date: dom.date.value || todayStr(),
      timeMode: state.timeMode,
      start: state.timeMode === 'allday' ? '' : dom.start.value,
      end: state.timeMode === 'range' ? dom.end.value : '',
      title: dom.title.value.trim(),
      content: dom.content.value.trim(),
      status: dom.status.value,
      violations
    };
  }

  /* ---------------- 保存 / 删除 ---------------- */

  function describeSync(sync) {
    if (!sync) return { text: '仅写入文件', tone: '' };
    if (sync.errors && sync.errors.length) {
      return { text: sync.errors[0], tone: 'bad' };
    }
    if (sync.backup) {
      return { text: '已同步（旧文件已备份）', tone: 'warn' };
    }
    if (sync.git && sync.git.pushed) {
      return { text: sync.git.tlsFallback ? '已提交并推送（跳过 TLS 校验）' : '已提交并推送', tone: 'ok' };
    }
    if (sync.git && sync.git.committed) return { text: '已提交，未推送', tone: 'warn' };
    if (sync.git && sync.git.message) return { text: sync.git.message, tone: 'ok' };
    return { text: '已写入 log.html', tone: 'ok' };
  }

  async function save() {
    const payload = collectForm();
    if (!payload.title && !payload.content && !payload.violations.length) {
      toast('标题、详情、违纪记录至少填一项再保存', 'err', '内容为空');
      return;
    }
    if (payload.date && payload.date.length !== 10) {
      toast('日期格式不对', 'err');
      return;
    }

    const btn = el('btnSave');
    btn.disabled = true;
    btn.textContent = '正在同步…';
    try {
      const res = await api.save(payload);
      if (!res.ok) {
        toast(res.error, 'err', '保存失败');
        return;
      }
      const data = res.data;
      state.entries = data.entries;
      state.editingId = data.entry.id;
      renderList();
      const info = describeSync(data.sync);
      setSyncState(`${info.text} · ${formatStamp(data.updatedAt)}`, info.tone === 'ok' ? 'ok' : info.tone === 'bad' ? 'bad' : 'warn');
      loadEntry(data.entry);

      if (data.sync && data.sync.errors && data.sync.errors.length) {
        toast(data.sync.errors.join('；'), 'err', '文件已写入，但 git 出错');
      } else {
        toast(`${data.isEdit ? '已更新' : '已添加'}「${data.entry.title || data.entry.date}」· ${info.text}`, 'ok');
      }
    } catch (err) {
      toast(err && err.message ? err.message : String(err), 'err', '保存失败');
    } finally {
      btn.disabled = false;
      btn.textContent = '保存并同步';
    }
  }

  function askConfirm(text, onConfirm) {
    const box = document.createElement('div');
    box.className = 'toast err';
    const strong = document.createElement('strong');
    strong.textContent = text;
    box.appendChild(strong);
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;margin-top:8px;';
    const yes = document.createElement('button');
    yes.className = 'primary small';
    yes.textContent = '删除';
    const no = document.createElement('button');
    no.className = 'ghost small';
    no.textContent = '取消';
    row.append(yes, no);
    box.appendChild(row);
    dom.toastWrap.appendChild(box);
    const close = () => box.remove();
    no.addEventListener('click', close);
    yes.addEventListener('click', async () => {
      close();
      await onConfirm();
    });
  }

  async function removeEntry(id, label) {
    askConfirm(`删除「${label}」？此操作会同时更新 log.html。`, async () => {
      const res = await api.remove(id);
      if (!res.ok) {
        toast(res.error, 'err', '删除失败');
        return;
      }
      state.entries = res.data.entries;
      if (state.editingId === id) resetForm();
      renderList();
      const info = describeSync(res.data.sync);
      setSyncState(`${info.text} · ${formatStamp(res.data.updatedAt)}`, info.tone === 'ok' ? 'ok' : info.tone === 'bad' ? 'bad' : 'warn');
      if (res.data.sync.errors.length) {
        toast(info.text, 'err', '文件已写入，但 git 出错');
      } else {
        toast(`已删除「${label}」并同步`, 'ok');
      }
    });
  }

  /* ---------------- 设置 ---------------- */

  function openSettings() {
    const cfg = state.config || {};
    el('htmlDir').value = cfg.htmlDir || '';
    el('gitCommit').checked = !!(cfg.git && cfg.git.commit);
    el('gitPush').checked = !!(cfg.git && cfg.git.push);
    el('gitInsecure').checked = !!(cfg.git && cfg.git.insecureSsl);
    el('repoHint').textContent = state.meta && state.meta.isRepo ? '已检测到 git 仓库，提交范围仅限 log.html 与 log.css。' : '当前目录不是 git 仓库，或尚未保存设置。';
    el('dataPath').textContent = state.meta ? state.meta.dataDir || '' : '';
    dom.modal.hidden = false;
  }

  async function saveSettings() {
    const patch = {
      htmlDir: el('htmlDir').value.trim(),
      git: {
        commit: el('gitCommit').checked,
        push: el('gitPush').checked,
        insecureSsl: el('gitInsecure').checked
      }
    };
    const res = await api.saveConfig(patch);
    if (!res.ok) {
      toast(res.error, 'err', '保存失败');
      return;
    }
    state.config = res.data;
    dom.modal.hidden = true;
    toast('设置已保存', 'ok');
    await refresh();
  }

  /* ---------------- 数据刷新 ---------------- */

  async function refresh() {
    const res = await api.list();
    if (!res.ok) {
      setSyncState('读取失败：' + res.error, 'bad');
      return;
    }
    const data = res.data;
    state.entries = data.entries;
    state.config = { htmlDir: data.htmlDir, git: data.git };
    state.meta = data;
    renderList();

    const sourceText = {
      local: '本地数据',
      embedded: '已从 log.html 恢复',
      legacy: '已导入原有手写日志',
      empty: '全新开始'
    }[data.source];

    if (!data.isRepo) {
      setSyncState(`${data.entries.length} 条 · ${sourceText} · 非 git 目录`, 'warn');
    } else {
      setSyncState(`${data.entries.length} 条 · ${sourceText} · 已连接`, data.source === 'empty' ? 'warn' : 'ok');
    }

    if (data.source === 'legacy') {
      toast('检测到原来的手写 log.html，已把其中的条目导入，并备份了原文件。', 'ok', '首次接管');
    }
  }

  /* ---------------- 事件绑定 ---------------- */

  function bind() {
    if (!api) {
      document.body.innerHTML = '<p style="padding:40px;color:#ccc">请通过 Add-Log 桌面程序打开本页面。</p>';
      return;
    }

    dom.list.addEventListener('click', evt => {
      const delBtn = evt.target.closest('[data-del]');
      if (delBtn) {
        const id = delBtn.dataset.del;
        const entry = state.entries.find(e => e.id === id);
        removeEntry(id, entry ? entry.title || entry.date : '这条记录');
        return;
      }
      const card = evt.target.closest('.entry-card');
      if (!card) return;
      const entry = state.entries.find(e => e.id === card.dataset.id);
      if (entry) loadEntry(entry);
    });

    dom.search.addEventListener('input', () => {
      state.query = dom.search.value;
      renderList();
    });

    dom.filters.addEventListener('click', evt => {
      const chip = evt.target.closest('.chip');
      if (!chip) return;
      state.filter = chip.dataset.filter;
      dom.filters.querySelectorAll('.chip').forEach(c => c.classList.toggle('is-active', c === chip));
      renderList();
    });

    document.querySelectorAll('#kindGroup .seg').forEach(btn => {
      btn.addEventListener('click', () => setKind(btn.dataset.kind));
    });

    document.querySelectorAll('#timeModeGroup .seg').forEach(btn => {
      btn.addEventListener('click', () => setTimeMode(btn.dataset.mode));
    });

    document.querySelectorAll('[data-quick]').forEach(btn => {
      btn.addEventListener('click', () => {
        dom.date.value = todayStr(Number(btn.dataset.quick));
        updateDateHint();
      });
    });

    dom.date.addEventListener('change', updateDateHint);
    dom.start.addEventListener('input', updateDuration);
    dom.end.addEventListener('input', updateDuration);

    el('btnAddVio').addEventListener('click', () => {
      addViolationRow({});
      const rows = dom.vioList.querySelectorAll('.vio-row');
      const last = rows[rows.length - 1];
      if (last) last.querySelector('.vr-member').focus();
    });

    dom.form.addEventListener('submit', evt => {
      evt.preventDefault();
      save();
    });

    el('btnReset').addEventListener('click', resetForm);
    el('btnNew').addEventListener('click', () => {
      resetForm();
      dom.title.focus();
    });
    dom.btnDelete.addEventListener('click', () => {
      const entry = state.entries.find(e => e.id === state.editingId);
      if (!entry) return;
      removeEntry(entry.id, entry.title || entry.date);
    });

    el('btnSync').addEventListener('click', async () => {
      const res = await api.syncNow();
      if (!res.ok) {
        toast(res.error, 'err', '生成失败');
        return;
      }
      state.entries = res.data.entries;
      renderList();
      const info = describeSync(res.data.sync);
      setSyncState(`${info.text} · ${formatStamp(res.data.updatedAt)}`, info.tone === 'ok' ? 'ok' : 'warn');
      toast(info.text, res.data.sync.errors.length ? 'err' : 'ok', '重新生成完成');
    });

    el('btnOpenSite').addEventListener('click', async () => {
      const res = await api.openSite();
      if (!res.ok) toast(res.error, 'err');
    });

    el('btnSettings').addEventListener('click', openSettings);
    el('btnCloseSettings').addEventListener('click', () => (dom.modal.hidden = true));
    dom.modal.addEventListener('click', evt => {
      if (evt.target === dom.modal) dom.modal.hidden = true;
    });

    el('btnPickDir').addEventListener('click', async () => {
      const res = await api.pickDir();
      if (res.ok && res.data) el('htmlDir').value = res.data;
    });

    el('btnSaveSettings').addEventListener('click', saveSettings);

    el('btnRecover').addEventListener('click', async () => {
      const res = await api.recover();
      if (!res.ok) {
        toast(res.error, 'err', '恢复失败');
        return;
      }
      state.entries = res.data.entries;
      renderList();
      toast(`已从 log.html 恢复 ${res.data.entries.length} 条记录（尚未写入文件）`, 'ok', '恢复完成');
    });

    el('btnReveal').addEventListener('click', () => api.revealSite());

    document.addEventListener('keydown', evt => {
      const mod = evt.ctrlKey || evt.metaKey;
      if (mod && evt.key.toLowerCase() === 's') {
        evt.preventDefault();
        save();
      } else if (mod && evt.key.toLowerCase() === 'n') {
        evt.preventDefault();
        resetForm();
        dom.title.focus();
      } else if (evt.key === 'Escape' && !dom.modal.hidden) {
        dom.modal.hidden = true;
      }
    });
  }

  async function boot() {
    bind();
    if (!api) return;
    // 先把表单初始化好，再去异步读数据：避免读取返回时把用户已经敲进去的内容清掉
    resetForm();
    const info = await api.info();
    if (info.ok) el('verText').textContent = `v${info.data.version} · 便携版`;
    await refresh();
    document.body.dataset.ready = '1';
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
