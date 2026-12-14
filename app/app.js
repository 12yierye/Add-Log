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
  const KIND_LABEL = { event: '事件', custom: '自定义', violation: '违纪' };

  const state = {
    view: 'logs',
    entries: [],
    trash: [],
    members: [],
    summary: { entries: 0, violations: 0, levels: { 轻微: 0, 一般: 0, 严重: 0 }, members: 0, trash: 0 },
    sites: [],
    activeDir: '',
    isRepo: false,
    git: {},
    paths: {},
    editingId: null,
    draftId: null,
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
      vioList: el('vioList'),
      vioEmpty: el('vioEmpty'),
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
    if (!sync) return { text: '仅写入文件', tone: '' };
    if (sync.errors && sync.errors.length) return { text: sync.errors[0], tone: 'bad' };
    if (sync.git && sync.git.pushed) {
      return { text: sync.git.tlsFallback ? '已提交并推送（跳过 TLS 校验）' : '已提交并推送', tone: 'ok' };
    }
    if (sync.git && sync.git.committed) return { text: '已提交，未推送', tone: 'warn' };
    if (sync.git && sync.git.message) return { text: sync.git.message, tone: 'ok' };
    if (sync.backup) return { text: '已同步（旧文件已备份）', tone: 'warn' };
    return { text: '已写入 log.html', tone: 'ok' };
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

  /* ---------------- 列表 ---------------- */

  function matchesFilter(entry) {
    if (state.filter === 'event' && entry.kind !== 'event') return false;
    if (state.filter === 'custom' && entry.kind !== 'custom') return false;
    if (state.filter === 'violation' && entry.kind !== 'violation') return false;
    if (state.filter === 'hasVio' && !(entry.violations && entry.violations.length)) return false;
    if (state.filter === 'hasImg' && !(entry.attachments && entry.attachments.length)) return false;

    const q = state.query.trim().toLowerCase();
    if (!q) return true;
    const hay = [
      entry.title,
      entry.content,
      entry.date,
      entry.status,
      (entry.tags || []).join(' '),
      ...(entry.violations || []).map(v => `${v.member} ${v.level} ${v.action} ${v.note}`)
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  }

  function renderList() {
    const visible = state.entries.filter(matchesFilter);
    dom.listCount.textContent =
      `${visible.length} 条` + (visible.length !== state.entries.length ? ` / 共 ${state.entries.length}` : '');

    if (!visible.length) {
      dom.list.innerHTML =
        '<div class="list-empty">' + (state.entries.length ? '没有匹配的记录' : '还没有记录，点右上角新建') + '</div>';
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
        const imgPill =
          entry.attachments && entry.attachments.length
            ? `<span class="pill gray">图 ${entry.attachments.length}</span>`
            : '';
        const kindPill = `<span class="pill gray">${KIND_LABEL[entry.kind] || '事件'}</span>`;
        const titleCls = entry.title ? 'entry-card-title' : 'entry-card-title muted';
        const titleText = entry.title || (entry.content || '').slice(0, 40) || '（无标题）';
        return `<div class="entry-card kind-${entry.kind}${entry.id === state.editingId ? ' is-active' : ''}" data-id="${esc(
          entry.id
        )}">
          <div class="entry-card-top">
            <span class="entry-card-date">${esc(entry.date)}</span>
            ${timeText ? `<span class="entry-card-time">${esc(timeText)}</span>` : ''}
          </div>
          <div class="${titleCls}">${esc(titleText)}</div>
          <div class="entry-card-foot">${kindPill}${statusPill}${vioPill}${imgPill}</div>
          <button type="button" class="entry-del" data-del="${esc(entry.id)}" title="移入回收站">×</button>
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
    dom.dur.textContent = state.timeMode === 'range' ? humanDuration(dom.start.value, dom.end.value) : '';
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

  function fillMemberDatalist() {
    el('memberNames').innerHTML = state.members
      .filter(m => m.active !== false)
      .map(m => `<option value="${esc(m.name)}"></option>`)
      .join('');
  }

  function addViolationRow(vio) {
    const row = document.createElement('div');
    row.className = 'vio-row';
    row.innerHTML = `
      <input type="text" class="vr-member" list="memberNames" maxlength="40" placeholder="成员姓名" value="${esc(
        vio.member || ''
      )}">
      <select class="vr-level">
        <option value="轻微">轻微</option>
        <option value="一般">一般</option>
        <option value="严重">严重</option>
      </select>
      <input type="text" class="vr-action" maxlength="40" placeholder="处理方式，如 口头警告" value="${esc(
        vio.action || ''
      )}">
      <button type="button" class="vr-del" title="移除">×</button>
      <textarea class="vr-note" rows="2" maxlength="400" placeholder="情况说明（可留空）">${esc(vio.note || '')}</textarea>
    `;
    row.querySelector('.vr-level').value = vio.level || '一般';
    row.dataset.memberId = vio.memberId || '';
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
      .map(row => {
        const name = row.querySelector('.vr-member').value.trim();
        const hit = state.members.find(m => m.name === name);
        return {
          memberId: hit ? hit.id : row.dataset.memberId || '',
          member: name,
          level: row.querySelector('.vr-level').value,
          action: row.querySelector('.vr-action').value.trim(),
          note: row.querySelector('.vr-note').value.trim()
        };
      })
      .filter(v => v.member || v.action || v.note);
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

  function resetForm() {
    state.editingId = null;
    state.draftId = null;
    state.attachments = [];
    dom.form.reset();
    dom.vioList.innerHTML = '';
    dom.vioEmpty.hidden = false;
    dom.date.value = todayStr();
    dom.start.value = nowHHMM();
    dom.end.value = '';
    dom.status.value = '';
    dom.tags.value = '';
    setKind('event');
    setTimeMode('point');
    updateDateHint();
    updateDuration();
    renderAttachments();
    dom.editorTitle.textContent = '新建日志';
    dom.editorSub.textContent = '默认日期为今天，可以随时调整';
    dom.editFlag.hidden = true;
    dom.btnDelete.hidden = true;
    renderList();
  }

  function loadEntry(entry) {
    state.editingId = entry.id;
    state.draftId = null;
    state.attachments = (entry.attachments || []).slice();
    dom.date.value = entry.date;
    dom.title.value = entry.title || '';
    dom.content.value = entry.content || '';
    dom.status.value = entry.status || '';
    dom.tags.value = (entry.tags || []).join(' ');
    dom.start.value = entry.start || '';
    dom.end.value = entry.end || '';
    setKind(entry.kind || 'event');
    setTimeMode(entry.timeMode || 'point');
    dom.vioList.innerHTML = '';
    (entry.violations || []).forEach(addViolationRow);
    syncVioEmpty();
    renderAttachments();
    updateDateHint();
    updateDuration();
    dom.editorTitle.textContent = entry.title || '（无标题日志）';
    dom.editorSub.textContent = `${entry.date}${weekdayOf(entry.date) ? ' · ' + weekdayOf(entry.date) : ''} · 最后修改 ${formatStamp(
      entry.updatedAt
    )}`;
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
    return {
      id: state.editingId || state.draftId || undefined,
      kind: state.kind,
      date: dom.date.value || todayStr(),
      timeMode: state.timeMode,
      start: state.timeMode === 'allday' ? '' : dom.start.value,
      end: state.timeMode === 'range' ? dom.end.value : '',
      title: dom.title.value.trim(),
      content: dom.content.value.trim(),
      status: dom.status.value,
      tags: parseTags(dom.tags.value),
      violations: readViolations(),
      attachments: state.attachments
    };
  }

  async function ensureEntryId() {
    if (state.editingId) return state.editingId;
    if (!state.draftId) {
      const res = await api.logs.newId();
      if (res.ok) state.draftId = res.data;
    }
    return state.draftId;
  }

  /* ---------------- 附件 ---------------- */

  async function addAttachmentFiles(files) {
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
    renderAttachments();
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
    state.trash = list.trash || [];
    state.members = list.members || [];
    state.summary = list.summary || state.summary;
    state.sites = list.sites || state.sites;
    state.activeDir = list.dir || state.activeDir;
    state.isRepo = !!list.isRepo;
    state.git = list.git || state.git;
    state.paths = list.paths || state.paths;

    fillMemberDatalist();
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
    setSyncState(`${info.text} · ${formatStamp(data.list.updatedAt)}`, info.tone === 'ok' ? 'ok' : info.tone === 'bad' ? 'bad' : 'warn');
    if (data.sync && data.sync.errors && data.sync.errors.length) {
      toast(data.sync.errors.join('；'), 'err', '文件已写入，但 git 出错');
    }
    return info;
  }

  async function save() {
    const payload = collectForm();
    if (!payload.title && !payload.content && !payload.violations.length && !payload.attachments.length) {
      toast('标题、详情、违纪记录、图片至少填一项', 'err', '内容为空');
      return;
    }

    const btn = el('btnSave');
    btn.disabled = true;
    btn.textContent = '正在同步…';
    try {
      const res = await api.logs.save(payload);
      if (!res.ok) {
        toast(res.error, 'err', '保存失败');
        return;
      }
      const data = res.data;
      state.editingId = data.entry.id;
      state.draftId = null;
      const info = afterWrite(data);
      loadEntry(data.entry);
      if (!(data.sync.errors && data.sync.errors.length)) {
        toast(`${data.isEdit ? '已更新' : '已添加'}「${data.entry.title || data.entry.date}」· ${info.text}`, 'ok');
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

  async function moveToTrash(id, label) {
    askConfirm(`把「${label}」移入回收站？`, '移入回收站', async () => {
      const res = await api.logs.remove(id);
      if (!res.ok) {
        toast(res.error, 'err', '删除失败');
        return;
      }
      afterWrite(res.data);
      if (state.editingId === id) resetForm();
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
            toast('改名完成，历史记录里的姓名已同步', 'ok');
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
      askConfirm(`删除成员「${member.name}」？日志里的违纪记录会保留姓名。`, '删除', async () => {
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

  function renderStats() {
    const entries = state.entries;
    const thisMonth = entries.filter(e => e.date.slice(0, 7) === todayStr().slice(0, 7)).length;
    const withImages = entries.reduce((sum, e) => sum + (e.attachments || []).length, 0);
    el('statsMeta').textContent = `最近更新 ${formatStamp(new Date().toISOString())}`;

    el('statCards').innerHTML = `
      <div class="stat-card"><span>总记录</span><b>${entries.length}</b><em>全部 ${new Set(entries.map(e => e.date.slice(0, 4))).size} 年</em></div>
      <div class="stat-card"><span>本月</span><b>${thisMonth}</b><em>${todayStr().slice(0, 7)}</em></div>
      <div class="stat-card"><span>违纪</span><b class="warn">${state.summary.violations}</b><em>涉及 ${state.summary.levels ? countPeopleWithViolation(entries) : 0} 人</em></div>
      <div class="stat-card"><span>图片</span><b>${withImages}</b><em>${state.members.length} 位成员</em></div>
    `;

    el('chartMonths').innerHTML = Charts.barChart(monthBuckets(entries, 12), { height: 200 });
    el('chartLevels').innerHTML = Charts.donutChart(state.summary.levels || {});
    el('chartMembers').innerHTML = Charts.memberBars(memberRanking(entries), 8);
    el('chartHeat').innerHTML = Charts.heatmap(entries, 18);
  }

  function countPeopleWithViolation(entries) {
    const set = new Set();
    for (const e of entries) for (const v of e.violations || []) set.add(v.member || '未记名');
    return set.size;
  }

  function memberRanking(entries) {
    const map = new Map();
    for (const e of entries) {
      for (const v of e.violations || []) {
        const name = v.member || '未记名';
        map.set(name, (map.get(name) || 0) + 1);
      }
    }
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hans-CN'));
  }

  /* ---------------- 回收站 ---------------- */

  function renderTrash() {
    if (!state.trash.length) {
      dom.trashList.innerHTML = '<div class="list-empty">回收站是空的</div>';
      return;
    }
    dom.trashList.innerHTML = state.trash
      .map(
        e => `<div class="trash-row" data-id="${esc(e.id)}">
          <div class="trash-main">
            <div class="trash-title">${esc(e.title || '（无标题）')}</div>
            <div class="trash-sub">${esc(e.date)} · 删除于 ${formatStamp(e.deletedAt)}${
          e.attachments && e.attachments.length ? ` · 含 ${e.attachments.length} 张图` : ''
        }</div>
          </div>
          <div class="trash-actions">
            <button type="button" class="mini" data-restore>恢复</button>
            <button type="button" class="mini danger" data-purge>彻底删除</button>
          </div>
        </div>`
      )
      .join('');
  }

  async function handleTrashClick(evt) {
    const row = evt.target.closest('.trash-row');
    if (!row) return;
    const id = row.dataset.id;
    const entry = state.trash.find(e => e.id === id);

    if (evt.target.matches('[data-restore]')) {
      const res = await api.logs.restore(id);
      if (!res.ok) {
        toast(res.error, 'err', '恢复失败');
        return;
      }
      afterWrite(res.data);
      toast('已恢复', 'ok');
      return;
    }

    if (evt.target.matches('[data-purge]')) {
      askConfirm(`彻底删除「${(entry && entry.title) || '这条记录'}」？附件图片会一起删掉。`, '彻底删除', async () => {
        const res = await api.logs.purge(id);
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
    el('gitCommit').checked = !!(state.git && state.git.commit);
    el('gitPush').checked = !!(state.git && state.git.push);
    el('gitInsecure').checked = !!(state.git && state.git.insecureSsl);
    el('repoHint').textContent = state.isRepo
      ? '已检测到 git 仓库，提交范围仅限 log.html / log.css / log-icon.png。'
      : '当前目录不是 git 仓库，仍然会写入文件，只是不会提交。';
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
    const git = {
      commit: el('gitCommit').checked,
      push: el('gitPush').checked,
      insecureSsl: el('gitInsecure').checked
    };

    if (dir && dir !== state.activeDir) {
      const res = await api.sites.add(dir, null);
      if (!res.ok) {
        toast(res.error, 'err', '切换目录失败');
        return;
      }
      applyList(res.data.list);
    }

    const res = await api.saveConfig({ git });
    if (!res.ok) {
      toast(res.error, 'err', '保存失败');
      return;
    }
    state.git = res.data.git;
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

    const sourceText = {
      local: '本地数据',
      embedded: '已从 log.html 恢复',
      legacy: '已导入原有手写日志',
      empty: '全新开始'
    }[list.source] || '本地数据';

    if (!list.isRepo) {
      setSyncState(`${list.entries.length} 条 · ${sourceText} · 非 git 目录`, 'warn');
    } else {
      setSyncState(`${list.entries.length} 条 · ${sourceText} · ${formatStamp(list.updatedAt)}`, list.source === 'empty' ? 'warn' : 'ok');
    }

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
        const entry = state.entries.find(e => e.id === id);
        moveToTrash(id, entry ? entry.title || entry.date : '这条记录');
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
      moveToTrash(entry.id, entry.title || entry.date);
    });

    /* 附件 */
    el('btnPickImages').addEventListener('click', async () => {
      const id = await ensureEntryId();
      if (!id) return;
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
      if (!id) return;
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
      resetForm();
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
        resetForm();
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
      toast('已从 log.html 恢复数据', 'ok', '恢复完成');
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
        resetForm();
        dom.title.focus();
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
    resetForm();
    const info = await api.info();
    if (info.ok) el('verText').textContent = `v${info.data.version} · 便携版`;
    await refresh();
    document.body.dataset.ready = '1';
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
