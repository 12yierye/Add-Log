'use strict';

(function () {
  const api = window.addlog;
  const Charts = window.Charts;

  const STATUS_TONE = {
    进行中: 'orange',
    筹备中: 'gray',
    已完成: 'green',
    待定: 'gray',
    已取消: 'gray'
  };
  const KIND_LABEL = { event: '事件', custom: '自定义' };

  const state = {
    view: 'logs',
    entries: [],
    violations: [],
    trash: [],
    members: [],
    summary: { entries: 0, violations: 0, levels: { 轻微: 0, 一般: 0, 严重: 0 }, members: 0, trash: 0 },
    sites: [],
    activeDir: '',
    paths: {},
    editingId: null,
    editingType: null,
    draftId: null,
    recordType: 'entry',
    kind: 'event',
    timeMode: 'point',
    attachments: [],
    filter: 'all',
    query: ''
  };

  const el = id => document.getElementById(id);
  const dom = {};

  function cacheDom() {
    Object.assign(dom, {
      list: el('entryList'),
      listCount: el('listCount'),
      search: el('search'),
      filters: el('filters'),
      syncState: el('syncState'),
      editorTitle: el('editorTitle'),
      editorSub: el('editorSub'),
      editFlag: el('editFlag'),
      form: el('form'),
      entryFields: el('entryFields'),
      violationFields: el('violationFields'),
      author: el('author'),
      date: el('date'),
      dateHint: el('dateHint'),
      start: el('start'),
      end: el('end'),
      timeDash: el('timeDash'),
      dur: el('dur'),
      title: el('title'),
      content: el('content'),
      status: el('status'),
      tags: el('tags'),
      vioAuthor: el('vioAuthor'),
      vioDate: el('vioDate'),
      vioStart: el('vioStart'),
      vioDateHint: el('vioDateHint'),
      vioMember: el('vioMember'),
      vioLevel: el('vioLevel'),
      vioAction: el('vioAction'),
      vioNote: el('vioNote'),
      btnDelete: el('btnDelete'),
      attachGrid: el('attachGrid'),
      attachDrop: el('attachDrop'),
      trashList: el('trashList'),
      memberList: el('memberList'),
      toastWrap: el('toastWrap'),
      siteLabel: el('siteLabel'),
      siteMenu: el('siteMenu'),
      trashBadge: el('trashBadge')
    });
  }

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
    return '周' + '日一二三四五六'[new Date(y, m - 1, d).getDay()];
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

  function formatStamp(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function fileUrl(relFile) {
    if (!relFile) return '';
    const base = String(state.activeDir || '').replace(/\\/g, '/');
    const rel = String(relFile).replace(/\\/g, '/');
    return encodeURI('file:///' + base.replace(/\/$/, '') + '/' + rel);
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
    setTimeout(() => {
      box.style.transition = 'opacity .25s, transform .25s';
      box.style.opacity = '0';
      box.style.transform = 'translateY(6px)';
      setTimeout(() => box.remove(), 260);
    }, type === 'err' ? 6500 : 3400);
  }

  function setSyncState(text, tone) {
    dom.syncState.textContent = text;
    dom.syncState.className = 'sync-state' + (tone ? ' is-' + tone : '');
    dom.syncState.title = text;
  }

  function describeSync(sync) {
    if (!sync) return { text: '已写入 log.html / log-data.json', tone: 'ok' };
    if (sync.errors && sync.errors.length) return { text: sync.errors[0], tone: 'bad' };
    if (sync.backup) return { text: '已写入（旧文件已备份）', tone: 'warn' };
    return { text: '已写入 log.html / log-data.json', tone: 'ok' };
  }

  /* ---------------- 视图切换 ---------------- */

  function switchView(name) {
    state.view = name;
    document.querySelectorAll('.rail-btn[data-view]').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.view === name);
    });
    ['logs', 'members', 'stats', 'trash'].forEach(v => {
      el('view-' + v).classList.toggle('is-active', v === name);
    });
    if (name === 'members') renderMembers();
    if (name === 'stats') renderStats();
    if (name === 'trash') renderTrash();
  }

  /* ---------------- 列表（事件与违纪独立数据，统一按时间浏览） ---------------- */

  function matchesEntry(entry) {
    if (state.filter === 'event' && entry.kind !== 'event') return false;
    if (state.filter === 'custom' && entry.kind !== 'custom') return false;
    if (state.filter === 'hasImg' && !(entry.attachments && entry.attachments.length)) return false;
    const q = state.query.trim().toLowerCase();
    if (!q) return true;
    const hay = [
      entry.title,
      entry.content,
      entry.date,
      entry.status,
      entry.author,
      (entry.tags || []).join(' '),
      ...(entry.attachments || []).map(a => a.name)
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  }

  function matchesViolation(v) {
    const q = state.query.trim().toLowerCase();
    if (!q) return true;
    return [v.date, v.member, v.level, v.action, v.note, v.author]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(q);
  }

  function timeTextOf(record) {
    if (record.timeMode === 'allday' || !record.start) return '';
    if (record.timeMode === 'range' && record.end && record.end !== record.start) {
      return `${record.start}–${record.end}`;
    }
    return record.start;
  }

  function renderList() {
    const entries = state.filter === 'violation' ? [] : state.entries.filter(matchesEntry);
    const violations =
      state.filter === 'all' || state.filter === 'violation' ? state.violations.filter(matchesViolation) : [];
    const visible = [
      ...entries.map(item => ({ type: 'entry', item })),
      ...violations.map(item => ({ type: 'violation', item }))
    ].sort((a, b) => {
      const ad = a.item.date || '';
      const bd = b.item.date || '';
      if (ad !== bd) return ad < bd ? 1 : -1;
      const at = a.item.start || '';
      const bt = b.item.start || '';
      if (at !== bt) return at < bt ? 1 : -1;
      return String(b.item.createdAt || '').localeCompare(String(a.item.createdAt || ''));
    });

    const total = state.entries.length + state.violations.length;
    dom.listCount.textContent =
      `${visible.length} 条` + (visible.length !== total ? ` / 共 ${total}` : '');

    if (!visible.length) {
      dom.list.innerHTML =
        '<div class="list-empty">' + (total ? '没有匹配的记录' : '还没有记录，点上方按钮新建') + '</div>';
      return;
    }

    dom.list.innerHTML = visible
      .map(({ type, item }) => {
        const active = state.editingId === item.id && state.editingType === type ? ' is-active' : '';
        if (type === 'violation') {
          const title = item.member || '未记名';
          return `<div class="entry-card kind-violation${active}" data-id="${esc(item.id)}" data-type="violation">
            <div class="entry-card-top">
              <span class="entry-card-date">${esc(item.date)}</span>
              ${item.start ? `<span class="entry-card-time">${esc(item.start)}</span>` : ''}
              <span class="pill red">${esc(item.level || '一般')}</span>
            </div>
            <div class="entry-card-title">${esc(title)}${item.action ? ' · ' + esc(item.action) : ''}</div>
            <div class="entry-card-foot">
              <span class="pill gray">违纪记录</span>
              <span class="entry-card-author">记录人 ${esc(item.author || '未标注')}</span>
            </div>
            <button type="button" class="entry-del" data-del="${esc(item.id)}" data-del-type="violation" title="移入回收站">×</button>
          </div>`;
        }
        const timeText = timeTextOf(item);
        const statusPill = item.status
          ? `<span class="pill ${STATUS_TONE[item.status] || 'gray'}">${esc(item.status)}</span>`
          : '';
        const imgPill =
          item.attachments && item.attachments.length
            ? `<span class="pill gray">图 ${item.attachments.length}</span>`
            : '';
        const kindPill = `<span class="pill gray">${KIND_LABEL[item.kind] || '事件'}</span>`;
        const titleCls = item.title ? 'entry-card-title' : 'entry-card-title muted';
        const titleText = item.title || (item.content || '').slice(0, 40) || '（无标题）';
        return `<div class="entry-card kind-${item.kind}${active}" data-id="${esc(item.id)}" data-type="entry">
          <div class="entry-card-top">
            <span class="entry-card-date">${esc(item.date)}</span>
            ${timeText ? `<span class="entry-card-time">${esc(timeText)}</span>` : ''}
          </div>
          <div class="${titleCls}">${esc(titleText)}</div>
          <div class="entry-card-foot">${kindPill}${statusPill}${imgPill}<span class="entry-card-author">作者 ${esc(item.author || '未标注')}</span></div>
          <button type="button" class="entry-del" data-del="${esc(item.id)}" data-del-type="entry" title="移入回收站">×</button>
        </div>`;
      })
      .join('');
  }

  /* ---------------- 表单 ---------------- */

  function setRecordType(type, shouldReset) {
    state.recordType = type === 'violation' ? 'violation' : 'entry';
    document.querySelectorAll('#recordTypeGroup .seg').forEach(b => {
      b.classList.toggle('is-active', b.dataset.recordType === state.recordType);
    });
    const isV = state.recordType === 'violation';
    dom.entryFields.hidden = isV;
    dom.violationFields.hidden = !isV;
    dom.author.required = !isV;
    dom.date.required = !isV;
    dom.vioAuthor.required = isV;
    dom.vioDate.required = isV;
    if (shouldReset) resetForm(state.recordType);
  }

  function setKind(kind) {
    state.kind = kind === 'custom' ? 'custom' : 'event';
    document.querySelectorAll('#kindGroup .seg').forEach(b => {
      b.classList.toggle('is-active', b.dataset.kind === state.kind);
    });
    dom.title.placeholder = state.kind === 'custom' ? '例如：临时加练' : '例如：迎新宣传准备';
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
    dom.dur.textContent = state.timeMode === 'range' ? humanDuration(dom.start.value, dom.end.value) : '';
  }

  function dateHintText(value) {
    if (!value) return '未填日期时按今天计算';
    const rel = relativeDay(value);
    return `${weekdayOf(value)}${rel ? ' · ' + rel : ''}`;
  }

  function updateDateHint() {
    dom.dateHint.textContent = dateHintText(dom.date.value);
  }

  function updateVioDateHint() {
    dom.vioDateHint.textContent = dateHintText(dom.vioDate.value);
  }

  function fillMemberDatalist() {
    el('memberNames').innerHTML = state.members
      .filter(m => m.active !== false)
      .map(m => `<option value="${esc(m.name)}"></option>`)
      .join('');
  }

  function fillAuthorDatalist() {
    const names = new Set();
    for (const e of state.entries) if (e.author) names.add(e.author);
    for (const v of state.violations) if (v.author) names.add(v.author);
    el('authorNames').innerHTML = [...names]
      .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
      .map(name => `<option value="${esc(name)}"></option>`)
      .join('');
  }

  function renderAttachments() {
    if (!state.attachments.length) {
      dom.attachGrid.innerHTML = '';
      return;
    }
    dom.attachGrid.innerHTML = state.attachments
      .map(
        (a, i) => `<div class="attach-item" data-file="${esc(a.file)}">
          <img src="${fileUrl(a.file)}" alt="${esc(a.name)}">
          <span class="attach-name" title="${esc(a.name)}">${esc(a.name)}</span>
          <button type="button" class="attach-del" data-attach-del="${esc(a.file)}" title="移除">×</button>
        </div>`
      )
      .join('');
  }

  function resetEntryFields() {
    dom.author.value = '';
    dom.date.value = todayStr();
    dom.start.value = nowHHMM();
    dom.end.value = '';
    dom.title.value = '';
    dom.content.value = '';
    dom.status.value = '';
    dom.tags.value = '';
    setKind('event');
    setTimeMode('point');
    updateDateHint();
    updateDuration();
  }

  function resetViolationFields() {
    dom.vioAuthor.value = '';
    dom.vioDate.value = todayStr();
    dom.vioStart.value = '';
    dom.vioMember.value = '';
    dom.vioLevel.value = '一般';
    dom.vioAction.value = '';
    dom.vioNote.value = '';
    updateVioDateHint();
  }

  function resetForm(mode) {
    const type = mode === 'violation' ? 'violation' : 'entry';
    state.editingId = null;
    state.editingType = null;
    state.draftId = null;
    state.attachments = [];
    dom.form.reset();
    resetEntryFields();
    resetViolationFields();
    setRecordType(type, false);
    renderAttachments();
    dom.editorTitle.textContent = type === 'violation' ? '新建违纪记录' : '新建日志';
    dom.editorSub.textContent =
      type === 'violation'
        ? '违纪记录独立保存，不会附加到事件日志下方'
        : '日期默认今天；作者需要手动填写';
    dom.editFlag.hidden = true;
    dom.btnDelete.hidden = true;
    renderList();
  }

  function loadEntry(entry) {
    state.editingId = entry.id;
    state.editingType = 'entry';
    state.draftId = null;
    state.attachments = (entry.attachments || []).slice();
    setRecordType('entry', false);
    dom.author.value = entry.author || '';
    dom.date.value = entry.date;
    dom.title.value = entry.title || '';
    dom.content.value = entry.content || '';
    dom.status.value = entry.status || '';
    dom.tags.value = (entry.tags || []).join(' ');
    dom.start.value = entry.start || '';
    dom.end.value = entry.end || '';
    setKind(entry.kind || 'event');
    setTimeMode(entry.timeMode || 'point');
    renderAttachments();
    updateDateHint();
    updateDuration();
    dom.editorTitle.textContent = entry.title || '（无标题日志）';
    dom.editorSub.textContent = `${entry.date}${weekdayOf(entry.date) ? ' · ' + weekdayOf(entry.date) : ''} · 作者 ${
      entry.author || '未标注'
    } · 最后修改 ${formatStamp(entry.updatedAt)}`;
    dom.editFlag.hidden = false;
    dom.btnDelete.hidden = false;
    renderList();
  }

  function loadViolation(v) {
    state.editingId = v.id;
    state.editingType = 'violation';
    state.draftId = null;
    state.attachments = [];
    setRecordType('violation', false);
    dom.vioAuthor.value = v.author || '';
    dom.vioDate.value = v.date;
    dom.vioStart.value = v.start || '';
    dom.vioMember.value = v.member || '';
    dom.vioLevel.value = v.level || '一般';
    dom.vioAction.value = v.action || '';
    dom.vioNote.value = v.note || '';
    renderAttachments();
    updateVioDateHint();
    dom.editorTitle.textContent = `违纪记录 · ${v.member || '未记名'}`;
    dom.editorSub.textContent = `${v.date}${weekdayOf(v.date) ? ' · ' + weekdayOf(v.date) : ''} · 记录人 ${
      v.author || '未标注'
    } · 最后修改 ${formatStamp(v.updatedAt)}`;
    dom.editFlag.hidden = false;
    dom.btnDelete.hidden = false;
    renderList();
  }

  function parseTags(value) {
    return String(value || '')
      .split(/[,，、\s]+/)
      .map(t => t.replace(/^#/, '').trim())
      .filter(Boolean)
      .slice(0, 5);
  }

  function collectForm() {
    if (state.recordType === 'violation') {
      return {
        id: state.editingType === 'violation' && state.editingId ? state.editingId : undefined,
        author: dom.vioAuthor.value.trim(),
        date: dom.vioDate.value || todayStr(),
        start: dom.vioStart.value || '',
        member: dom.vioMember.value.trim(),
        level: dom.vioLevel.value,
        action: dom.vioAction.value.trim(),
        note: dom.vioNote.value.trim()
      };
    }
    return {
      id: state.editingType === 'entry' && state.editingId ? state.editingId : state.draftId || undefined,
      kind: state.kind,
      author: dom.author.value.trim(),
      date: dom.date.value || todayStr(),
      timeMode: state.timeMode,
      start: state.timeMode === 'allday' ? '' : dom.start.value,
      end: state.timeMode === 'range' ? dom.end.value : '',
      title: dom.title.value.trim(),
      content: dom.content.value.trim(),
      status: dom.status.value,
      tags: parseTags(dom.tags.value),
      attachments: state.attachments
    };
  }

  async function ensureEntryId() {
    if (state.recordType !== 'entry') return null;
    if (state.editingType === 'entry' && state.editingId) return state.editingId;
    if (!state.draftId) {
      const res = await api.logs.newId();
      if (res.ok) state.draftId = res.data;
    }
    return state.draftId;
  }

  /* ---------------- 附件 ---------------- */

  async function addAttachmentFiles(files) {
    if (state.recordType !== 'entry') {
      toast('图片附件只属于事件日志，请先切换到事件日志', 'err');
      return;
    }
    const list = Array.from(files || []).filter(f => f && f.type && f.type.startsWith('image/'));
    if (!list.length) return;
    const id = await ensureEntryId();
    if (!id) {
      toast('无法准备记录 id，请稍后重试', 'err');
      return;
    }
    let added = 0;
    const failed = [];
    for (const file of list) {
      try {
        const buffer = await file.arrayBuffer();
        const res = await api.attach.buffer(id, file.name, new Uint8Array(buffer));
        if (res.ok && res.data.added.length) {
          state.attachments.push(...res.data.added);
          added += 1;
        } else {
          failed.push(file.name);
        }
      } catch (_) {
        failed.push(file.name);
      }
    }
    if (state.recordType === 'entry' && state.draftId === id) renderAttachments();
    if (added) toast(`已添加 ${added} 张图片`, 'ok');
    if (failed.length) toast('这些文件没能导入：' + failed.join('、'), 'err');
  }

  async function removeAttachment(file) {
    const res = await api.attach.remove(file);
    state.attachments = state.attachments.filter(a => a.file !== file);
    renderAttachments();
    if (!res.ok) toast(res.error, 'err');
  }

  /* ---------------- 保存 / 删除 ---------------- */

  function applyList(list) {
    if (!list) return;
    state.entries = list.entries || [];
    state.violations = list.violations || [];
    state.trash = list.trash || [];
    state.members = list.members || [];
    state.summary = list.summary || state.summary;
    state.sites = list.sites || state.sites;
    state.activeDir = list.dir || state.activeDir;
    state.paths = list.paths || state.paths;

    fillMemberDatalist();
    fillAuthorDatalist();
    renderList();
    renderSiteLabel();
    const badge = dom.trashBadge;
    badge.hidden = !state.summary.trash;
    badge.textContent = String(state.summary.trash || 0);

    if (state.view === 'members') renderMembers();
    if (state.view === 'stats') renderStats();
    if (state.view === 'trash') renderTrash();
  }

  function afterWrite(data) {
    applyList(data.list);
    const info = describeSync(data.sync);
    setSyncState(
      `${info.text} · ${formatStamp(data.list.updatedAt)}`,
      info.tone === 'ok' ? 'ok' : info.tone === 'bad' ? 'bad' : 'warn'
    );
    if (data.sync && data.sync.errors && data.sync.errors.length) {
      toast(data.sync.errors.join('；'), 'err', '文件写入有问题');
    }
    return info;
  }

  async function save() {
    const payload = collectForm();
    if (state.recordType === 'entry') {
      if (!payload.author) {
        toast('请手动填写作者姓名后再保存', 'err', '缺少作者');
        dom.author.focus();
        return;
      }
      if (!payload.title && !payload.content && !payload.attachments.length) {
        toast('标题、详情、图片至少填一项', 'err', '内容为空');
        return;
      }
    } else {
      if (!payload.author) {
        toast('请手动填写记录人姓名后再保存', 'err', '缺少作者');
        dom.vioAuthor.focus();
        return;
      }
      if (!payload.member && !payload.action && !payload.note) {
        toast('请填写违纪成员、处理方式或情况说明', 'err', '内容为空');
        dom.vioMember.focus();
        return;
      }
    }

    const btn = el('btnSave');
    btn.disabled = true;
    btn.textContent = '正在同步…';
    try {
      const isViolation = state.recordType === 'violation';
      const res = isViolation ? await api.violations.save(payload) : await api.logs.save(payload);
      if (!res.ok) {
        toast(res.error, 'err', '保存失败');
        return;
      }
      const data = res.data;
      state.draftId = null;
      const info = afterWrite(data);
      if (isViolation) {
        state.editingType = 'violation';
        state.editingId = data.violation.id;
        loadViolation(data.violation);
        if (!(data.sync.errors && data.sync.errors.length)) {
          toast(
            `${data.isEdit ? '已更新' : '已添加'}违纪记录「${data.violation.member || '未记名'}」· ${info.text}`,
            'ok'
          );
        }
      } else {
        state.editingType = 'entry';
        state.editingId = data.entry.id;
        loadEntry(data.entry);
        if (!(data.sync.errors && data.sync.errors.length)) {
          toast(`${data.isEdit ? '已更新' : '已添加'}「${data.entry.title || data.entry.date}」· ${info.text}`, 'ok');
        }
      }
    } catch (err) {
      toast(err && err.message ? err.message : String(err), 'err', '保存失败');
    } finally {
      btn.disabled = false;
      btn.textContent = '保存并同步';
    }
  }

  function askConfirm(text, confirmLabel, onConfirm) {
    const box = document.createElement('div');
    box.className = 'toast err';
    const strong = document.createElement('strong');
    strong.textContent = text;
    box.appendChild(strong);
    const row = document.createElement('div');
    row.className = 'confirm-row';
    const yes = document.createElement('button');
    yes.className = 'primary small';
    yes.textContent = confirmLabel || '确定';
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

  async function moveToTrash(type, id, label) {
    askConfirm(`把「${label}」移入回收站？`, '移入回收站', async () => {
      const res = type === 'violation' ? await api.violations.remove(id) : await api.logs.remove(id);
      if (!res.ok) {
        toast(res.error, 'err', '删除失败');
        return;
      }
      afterWrite(res.data);
      if (state.editingId === id && state.editingType === type) resetForm(state.recordType);
      toast(`「${label}」已移入回收站，可随时恢复`, 'ok');
    });
  }

  /* ---------------- 成员页 ---------------- */

  function renderMembers() {
    el('memberMeta').textContent = `${state.members.length} 位成员 · ${state.summary.violations} 条违纪`;
    if (!state.members.length) {
      dom.memberList.innerHTML = '<div class="list-empty">还没有成员，先在上面添加吧</div>';
      return;
    }
    dom.memberList.innerHTML = state.members
      .slice()
      .sort((a, b) => b.violations - a.violations || a.name.localeCompare(b.name, 'zh-Hans-CN'))
      .map(
        m => `<div class="member-row${m.active === false ? ' is-off' : ''}" data-id="${esc(m.id)}">
          <div class="member-main">
            <span class="member-name" data-name>${esc(m.name)}</span>
            <span class="member-note">${esc(m.note || '')}</span>
          </div>
          <span class="member-count${m.violations ? ' has' : ''}">${m.violations} 条违纪</span>
          <span class="member-last">${m.last ? '最近 ' + esc(m.last) : '—'}</span>
          <div class="member-actions">
            <button type="button" class="mini" data-rename>改名</button>
            <button type="button" class="mini" data-toggle>${m.active === false ? '启用' : '停用'}</button>
            <button type="button" class="mini danger" data-remove>删除</button>
          </div>
        </div>`
      )
      .join('');
  }

  async function addMember() {
    const name = el('memberName').value.trim();
    if (!name) {
      el('memberName').focus();
      return;
    }
    const res = await api.members.save({ name, note: el('memberNote').value.trim() });
    if (!res.ok) {
      toast(res.error, 'err', '添加失败');
      return;
    }
    el('memberName').value = '';
    el('memberNote').value = '';
    applyList(res.data.list);
    toast(`已添加成员「${res.data.member.name}」`, 'ok');
  }

  async function handleMemberListClick(evt) {
    const row = evt.target.closest('.member-row');
    if (!row) return;
    const id = row.dataset.id;
    const member = state.members.find(m => m.id === id);
    if (!member) return;

    if (evt.target.matches('[data-toggle]')) {
      const res = await api.members.save({ id, name: member.name, note: member.note, active: member.active === false });
      if (res.ok) applyList(res.data.list);
      return;
    }

    if (evt.target.matches('[data-rename]')) {
      const nameEl = row.querySelector('[data-name]');
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'member-rename';
      input.value = member.name;
      nameEl.replaceWith(input);
      input.focus();
      input.select();
      const commit = async () => {
        const value = input.value.trim();
        if (value && value !== member.name) {
          const res = await api.members.save({ id, name: value, note: member.note });
          if (!res.ok) {
            toast(res.error, 'err', '改名失败');
          } else {
            applyList(res.data.list);
            toast('改名完成，违纪记录里的姓名已同步', 'ok');
            return;
          }
        }
        renderMembers();
      };
      input.addEventListener('blur', commit);
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          input.blur();
        } else if (e.key === 'Escape') {
          input.value = member.name;
          input.blur();
        }
      });
      return;
    }

    if (evt.target.matches('[data-remove]')) {
      askConfirm(`删除成员「${member.name}」？违纪记录会保留姓名。`, '删除', async () => {
        const res = await api.members.remove(id);
        if (!res.ok) {
          toast(res.error, 'err', '删除失败');
          return;
        }
        applyList(res.data.list);
        toast('成员已删除', 'ok');
      });
    }
  }

  /* ---------------- 统计页 ---------------- */

  function monthBuckets(entries, months) {
    const map = new Map();
    for (const e of entries) map.set(e.date.slice(0, 7), (map.get(e.date.slice(0, 7)) || 0) + 1);
    const out = [];
    const now = new Date();
    for (let i = months - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
      out.push({ key, label: `${d.getMonth() + 1}月`, count: map.get(key) || 0, highlight: i === 0 });
    }
    return out;
  }

  function countPeopleWithViolation(violations) {
    return new Set(violations.map(v => v.member || '未记名')).size;
  }

  function memberRanking(violations) {
    const map = new Map();
    for (const v of violations) {
      const name = v.member || '未记名';
      map.set(name, (map.get(name) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hans-CN'));
  }

  function renderStats() {
    const entries = state.entries;
    const violations = state.violations;
    const thisMonth = entries.filter(e => e.date.slice(0, 7) === todayStr().slice(0, 7)).length;
    const withImages = entries.reduce((sum, e) => sum + (e.attachments || []).length, 0);
    el('statsMeta').textContent = `最近更新 ${formatStamp(new Date().toISOString())}`;

    el('statCards').innerHTML = `
      <div class="stat-card"><span>事件日志</span><b>${entries.length}</b><em>全部 ${new Set(entries.map(e => e.date.slice(0, 4))).size} 年</em></div>
      <div class="stat-card"><span>本月事件</span><b>${thisMonth}</b><em>${todayStr().slice(0, 7)}</em></div>
      <div class="stat-card"><span>违纪记录</span><b class="warn">${state.summary.violations}</b><em>涉及 ${countPeopleWithViolation(violations)} 人</em></div>
      <div class="stat-card"><span>图片</span><b>${withImages}</b><em>${state.members.length} 位成员</em></div>
    `;

    el('chartMonths').innerHTML = Charts.barChart(monthBuckets(entries, 12), { height: 200 });
    el('chartLevels').innerHTML = Charts.donutChart(state.summary.levels || {});
    el('chartMembers').innerHTML = Charts.memberBars(memberRanking(violations), 8);
    el('chartHeat').innerHTML = Charts.heatmap(entries, 18);
  }

  /* ---------------- 回收站 ---------------- */

  function renderTrash() {
    if (!state.trash.length) {
      dom.trashList.innerHTML = '<div class="list-empty">回收站是空的</div>';
      return;
    }
    dom.trashList.innerHTML = state.trash
      .map(e => {
        const isV = e.recordType === 'violation';
        const title = isV ? `${e.member || '未记名'} · 违纪记录` : e.title || '（无标题）';
        const extra = isV ? `记录人 ${esc(e.author || '未标注')}` : e.attachments && e.attachments.length ? `含 ${e.attachments.length} 张图` : '';
        return `<div class="trash-row" data-id="${esc(e.id)}" data-trash-type="${e.recordType || 'entry'}">
          <div class="trash-main">
            <div class="trash-title">${esc(title)}</div>
            <div class="trash-sub">${esc(e.date)} · 删除于 ${formatStamp(e.deletedAt)}${extra ? ' · ' + extra : ''}</div>
          </div>
          <div class="trash-actions">
            <button type="button" class="mini" data-restore>恢复</button>
            <button type="button" class="mini danger" data-purge>彻底删除</button>
          </div>
        </div>`;
      })
      .join('');
  }

  async function handleTrashClick(evt) {
    const row = evt.target.closest('.trash-row');
    if (!row) return;
    const id = row.dataset.id;
    const type = row.dataset.trashType || 'entry';
    const item = state.trash.find(e => e.id === id);

    if (evt.target.matches('[data-restore]')) {
      const res = type === 'violation' ? await api.violations.restore(id) : await api.logs.restore(id);
      if (!res.ok) {
        toast(res.error, 'err', '恢复失败');
        return;
      }
      afterWrite(res.data);
      toast('已恢复', 'ok');
      return;
    }

    if (evt.target.matches('[data-purge]')) {
      askConfirm(`彻底删除「${(item && (item.member || item.title)) || '这条记录'}」？附件图片会一起删掉。`, '彻底删除', async () => {
        const res = type === 'violation' ? await api.violations.purge(id) : await api.logs.purge(id);
        if (!res.ok) {
          toast(res.error, 'err', '删除失败');
          return;
        }
        afterWrite(res.data);
        toast('已彻底删除', 'ok');
      });
    }
  }

  /* ---------------- 站点 ---------------- */

  function renderSiteLabel() {
    const site = state.sites.find(s => s.dir === state.activeDir);
    dom.siteLabel.textContent = site ? site.name : '选择站点';
    dom.siteLabel.title = state.activeDir || '';
  }

  function renderSiteMenu() {
    const items = state.sites
      .map(
        s => `<button type="button" class="site-item${s.dir === state.activeDir ? ' is-active' : ''}" data-dir="${esc(
          s.dir
        )}">
          <span class="site-item-name">${esc(s.name)}</span>
          <span class="site-item-dir">${esc(s.dir)}</span>
        </button>`
      )
      .join('');
    dom.siteMenu.innerHTML =
      items + '<div class="site-sep"></div><button type="button" class="site-item" data-add="1">+ 添加站点目录…</button>';
  }

  async function addSiteFlow() {
    const picked = await api.pickDir();
    if (!picked.ok || !picked.data) return;
    const res = await api.sites.add(picked.data, null);
    if (!res.ok) {
      toast(res.error, 'err', '添加失败');
      return;
    }
    applyList(res.data.list);
    renderSiteMenu();
    toast('已切换到新站点', 'ok');
  }

  /* ---------------- 设置 ---------------- */

  function openSettings() {
    el('siteDir').value = state.activeDir;
    el('dataPath').textContent = state.paths.data || '';
    renderSettingsSites();
    el('settingsModal').hidden = false;
  }

  function renderSettingsSites() {
    el('siteList').innerHTML = state.sites
      .map(
        s => `<div class="site-line${s.dir === state.activeDir ? ' is-active' : ''}">
          <span class="site-line-name">${esc(s.name)}</span>
          <span class="site-line-dir" title="${esc(s.dir)}">${esc(s.dir)}</span>
          ${
            s.dir === state.activeDir
              ? '<span class="site-line-tag">当前</span>'
              : `<button type="button" class="mini" data-switch="${esc(s.dir)}">切换</button>
                 <button type="button" class="mini danger" data-remove-site="${esc(s.dir)}">移除</button>`
          }
        </div>`
      )
      .join('');
  }

  async function saveSettings() {
    const dir = el('siteDir').value.trim();
    if (!dir) {
      toast('站点目录不能为空', 'err');
      return;
    }
    if (dir !== state.activeDir) {
      const res = await api.sites.add(dir, null);
      if (!res.ok) {
        toast(res.error, 'err', '切换目录失败');
        return;
      }
      applyList(res.data.list);
    }
    el('settingsModal').hidden = true;
    toast('设置已保存', 'ok');
  }

  /* ---------------- 数据刷新 ---------------- */

  async function refresh() {
    const res = await api.logs.list();
    if (!res.ok) {
      setSyncState('读取失败：' + res.error, 'bad');
      return;
    }
    const list = res.data;
    applyList(list);

    const sourceText =
      {
        local: '本地数据',
        data: '已从 log-data.json 恢复',
        embedded: '已从 log.html 恢复',
        legacy: '已导入原有手写日志',
        empty: '全新开始'
      }[list.source] || '本地数据';

    setSyncState(
      `${list.entries.length} 条日志 · ${list.violations.length} 条违纪 · ${sourceText} · ${formatStamp(list.updatedAt)}`,
      list.source === 'empty' ? 'warn' : 'ok'
    );

    if (list.source === 'legacy') {
      toast('检测到原来的手写 log.html，已把条目导入并备份原文件。', 'ok', '首次接管');
    }
  }

  /* ---------------- 事件绑定 ---------------- */

  function bind() {
    if (!api) {
      document.body.innerHTML = '<p style="padding:40px;color:#ccc">请通过 Add-Log 桌面程序打开本页面。</p>';
      return;
    }

    document.querySelectorAll('.rail-btn[data-view]').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    dom.list.addEventListener('click', evt => {
      const delBtn = evt.target.closest('[data-del]');
      if (delBtn) {
        const id = delBtn.dataset.del;
        const type = delBtn.dataset.delType || 'entry';
        const entry =
          type === 'violation'
            ? state.violations.find(v => v.id === id)
            : state.entries.find(e => e.id === id);
        const label =
          type === 'violation'
            ? `${(entry && entry.member) || '违纪记录'}`
            : (entry && (entry.title || entry.date)) || '这条记录';
        moveToTrash(type, id, label);
        return;
      }
      const card = evt.target.closest('.entry-card');
      if (!card) return;
      const type = card.dataset.type || 'entry';
      if (type === 'violation') {
        const violation = state.violations.find(v => v.id === card.dataset.id);
        if (violation) loadViolation(violation);
      } else {
        const entry = state.entries.find(e => e.id === card.dataset.id);
        if (entry) loadEntry(entry);
      }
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

    document.querySelectorAll('#recordTypeGroup .seg').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.recordType === state.recordType) return;
        setRecordType(btn.dataset.recordType, true);
      });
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

    document.querySelectorAll('[data-vio-quick]').forEach(btn => {
      btn.addEventListener('click', () => {
        dom.vioDate.value = todayStr(Number(btn.dataset.vioQuick));
        updateVioDateHint();
      });
    });

    dom.date.addEventListener('change', updateDateHint);
    dom.start.addEventListener('input', updateDuration);
    dom.end.addEventListener('input', updateDuration);
    dom.vioDate.addEventListener('change', updateVioDateHint);

    dom.form.addEventListener('submit', evt => {
      evt.preventDefault();
      save();
    });

    el('btnReset').addEventListener('click', () => resetForm(state.recordType));
    el('btnNew').addEventListener('click', () => {
      resetForm('entry');
      dom.author.focus();
    });
    el('btnNewVio').addEventListener('click', () => {
      resetForm('violation');
      dom.vioAuthor.focus();
    });
    dom.btnDelete.addEventListener('click', () => {
      if (!state.editingId || !state.editingType) return;
      if (state.editingType === 'violation') {
        const v = state.violations.find(item => item.id === state.editingId);
        moveToTrash('violation', state.editingId, (v && v.member) || '违纪记录');
      } else {
        const e = state.entries.find(item => item.id === state.editingId);
        moveToTrash('entry', state.editingId, (e && (e.title || e.date)) || '日志');
      }
    });

    /* 附件 */
    el('btnPickImages').addEventListener('click', async () => {
      const id = await ensureEntryId();
      if (!id) {
        toast('请先切换到事件日志', 'err');
        return;
      }
      const res = await api.attach.pick(id);
      if (!res.ok) {
        toast(res.error, 'err', '导入失败');
        return;
      }
      if (res.data.added.length) {
        state.attachments.push(...res.data.added);
        renderAttachments();
        toast(`已添加 ${res.data.added.length} 张图片`, 'ok');
      }
      if (res.data.failed.length) toast('没能导入：' + res.data.failed.join('、'), 'err');
    });

    el('btnPasteImage').addEventListener('click', async () => {
      const id = await ensureEntryId();
      if (!id) {
        toast('请先切换到事件日志', 'err');
        return;
      }
      const res = await api.attach.clipboard(id);
      if (!res.ok || !res.data.added.length) {
        toast('剪贴板里没有图片', 'err');
        return;
      }
      state.attachments.push(...res.data.added);
      renderAttachments();
    });

    dom.attachGrid.addEventListener('click', evt => {
      const btn = evt.target.closest('[data-attach-del]');
      if (btn) removeAttachment(btn.dataset.attachDel);
    });

    const dropZone = dom.attachDrop;
    ['dragenter', 'dragover'].forEach(name => {
      dropZone.addEventListener(name, evt => {
        evt.preventDefault();
        dropZone.classList.add('is-over');
      });
    });
    ['dragleave', 'drop'].forEach(name => {
      dropZone.addEventListener(name, evt => {
        evt.preventDefault();
        if (name === 'dragleave' && dropZone.contains(evt.relatedTarget)) return;
        dropZone.classList.remove('is-over');
      });
    });
    dropZone.addEventListener('drop', evt => {
      const files = evt.dataTransfer && evt.dataTransfer.files;
      if (files && files.length) addAttachmentFiles(files);
    });

    document.addEventListener('paste', evt => {
      const files = evt.clipboardData && evt.clipboardData.files;
      if (files && files.length) {
        evt.preventDefault();
        addAttachmentFiles(files);
      }
    });

    /* 成员 */
    el('btnAddMember').addEventListener('click', addMember);
    el('memberName').addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addMember();
      }
    });
    dom.memberList.addEventListener('click', handleMemberListClick);

    /* 回收站 */
    dom.trashList.addEventListener('click', handleTrashClick);
    el('btnEmptyTrash').addEventListener('click', () => {
      if (!state.trash.length) {
        toast('回收站已经是空的', 'warn');
        return;
      }
      askConfirm(`清空回收站？${state.trash.length} 条记录和它们的图片都会被删除。`, '清空', async () => {
        const res = await api.logs.emptyTrash();
        if (!res.ok) {
          toast(res.error, 'err', '清空失败');
          return;
        }
        afterWrite(res.data);
        toast('回收站已清空', 'ok');
      });
    });

    /* 站点切换 */
    el('btnSite').addEventListener('click', evt => {
      evt.stopPropagation();
      renderSiteMenu();
      dom.siteMenu.hidden = !dom.siteMenu.hidden;
    });
    dom.siteMenu.addEventListener('click', async evt => {
      const add = evt.target.closest('[data-add]');
      if (add) {
        dom.siteMenu.hidden = true;
        addSiteFlow();
        return;
      }
      const item = evt.target.closest('[data-dir]');
      if (!item) return;
      dom.siteMenu.hidden = true;
      const res = await api.sites.switch(item.dataset.dir);
      if (!res.ok) {
        toast(res.error, 'err', '切换失败');
        return;
      }
      applyList(res.data);
      resetForm('entry');
      toast('已切换站点', 'ok');
    });
    document.addEventListener('click', evt => {
      if (!dom.siteMenu.hidden && !evt.target.closest('.site-switch')) dom.siteMenu.hidden = true;
    });

    /* 顶部动作 */
    el('btnSync').addEventListener('click', async () => {
      const res = await api.syncNow();
      if (!res.ok) {
        toast(res.error, 'err', '生成失败');
        return;
      }
      const info = afterWrite(res.data);
      toast(info.text, res.data.sync.errors.length ? 'err' : 'ok', '重新生成完成');
    });

    el('btnOpenSite').addEventListener('click', async () => {
      const res = await api.openSite();
      if (!res.ok) toast(res.error, 'err');
    });

    el('btnSettings').addEventListener('click', openSettings);
    el('btnCloseSettings').addEventListener('click', () => (el('settingsModal').hidden = true));
    el('settingsModal').addEventListener('click', evt => {
      if (evt.target === el('settingsModal')) el('settingsModal').hidden = true;
    });

    el('btnPickDir').addEventListener('click', async () => {
      const res = await api.pickDir();
      if (res.ok && res.data) el('siteDir').value = res.data;
    });

    el('siteList').addEventListener('click', async evt => {
      const sw = evt.target.closest('[data-switch]');
      if (sw) {
        const res = await api.sites.switch(sw.dataset.switch);
        if (!res.ok) {
          toast(res.error, 'err', '切换失败');
          return;
        }
        applyList(res.data);
        resetForm('entry');
        openSettings();
        return;
      }
      const rm = evt.target.closest('[data-remove-site]');
      if (rm) {
        const res = await api.sites.remove(rm.dataset.removeSite);
        if (!res.ok) {
          toast(res.error, 'err', '移除失败');
          return;
        }
        applyList(res.data.list);
        renderSettingsSites();
      }
    });

    el('btnSaveSettings').addEventListener('click', saveSettings);

    el('btnRecover').addEventListener('click', async () => {
      const res = await api.logs.recover();
      if (!res.ok) {
        toast(res.error, 'err', '恢复失败');
        return;
      }
      applyList(res.data);
      toast('已从站点数据文件恢复', 'ok', '恢复完成');
    });

    el('btnRevealData').addEventListener('click', () => api.revealData());
    el('btnReveal').addEventListener('click', () => api.revealSite());

    /* 导出 */
    el('btnExport').addEventListener('click', () => (el('exportModal').hidden = false));
    el('btnCloseExport').addEventListener('click', () => (el('exportModal').hidden = true));
    el('exportModal').addEventListener('click', evt => {
      if (evt.target === el('exportModal')) el('exportModal').hidden = true;
      const card = evt.target.closest('[data-format]');
      if (card) {
        const format = card.dataset.format;
        el('exportModal').hidden = true;
        api.exportAs(format).then(res => {
          if (!res.ok) {
            toast(res.error, 'err', '导出失败');
            return;
          }
          if (res.data.saved) toast('已导出到 ' + res.data.path, 'ok', '导出完成');
        });
      }
    });

    /* 快捷键 */
    document.addEventListener('keydown', evt => {
      const mod = evt.ctrlKey || evt.metaKey;
      if (mod && evt.key.toLowerCase() === 's') {
        evt.preventDefault();
        save();
      } else if (mod && evt.key.toLowerCase() === 'n') {
        evt.preventDefault();
        resetForm('entry');
        dom.author.focus();
      } else if (evt.key === 'Escape') {
        el('settingsModal').hidden = true;
        el('exportModal').hidden = true;
        dom.siteMenu.hidden = true;
      }
    });
  }

  async function boot() {
    cacheDom();
    bind();
    if (!api) return;
    resetForm('entry');
    const info = await api.info();
    if (info.ok) el('verText').textContent = `v${info.data.version} · 便携版`;
    await refresh();
    document.body.dataset.ready = '1';
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
