/* =============================================================
 * 毛球财务系统 · 电脑端管理视图（MQ.desktop）
 * -------------------------------------------------------------
 * 入口：MQ.desktop.mount(root, tab)
 *    tab = overview | reimb | expense | income | trips
 *
 * 负责：总览看板、报销登记（类 Excel 表格）、支出明细、
 *      收款转款、团期管理，以及对应的新增/编辑/详情弹窗与 CSV 导出。
 *
 * 依赖公共层（common.js / api.js / app.js）：
 *   MQ.store / MQ.util / MQ.ui / MQ.OPTIONS / MQ.STATUS_TONE /
 *   MQ.exporter / MQ.api / MQ.app.refresh()
 * ============================================================= */
(function () {
  'use strict';

  const MQ = window.MQ || {};
  const store = MQ.store;
  const util = MQ.util;
  const ui = MQ.ui;
  const OPTIONS = MQ.OPTIONS || {};
  const STATUS_TONE = MQ.STATUS_TONE || {};
  const esc = util && util.esc;

  /* 公共层缺失时给出兜底，避免整个应用白屏 */
  if (!store || !util || !ui || typeof esc !== 'function') {
    window.MQ = MQ;
    window.MQ.desktop = {
      mount(root) {
        root.innerHTML = '<div class="card"><div class="empty">公共层未加载，无法渲染电脑端视图</div></div>';
      }
    };
    return;
  }

  /* =============================================================
   * 1. 页面状态（切页签 / 刷新后仍保留筛选条件）
   * ============================================================= */
  const state = {
    reimb: { q: '', status: '', person: '', trip: '', sortKey: 'apply_date', sortDir: 'desc' },
    expense: { q: '', category: '', paySource: '', trip: '', link: '', sortKey: 'date', sortDir: 'desc' },
    income: { q: '', kind: '', trip: '', sortKey: 'date', sortDir: 'desc' },
    trips: { q: '', showArchived: false }
  };

  let currentTab = 'overview';
  let curMenu = null;        // 当前打开的状态快捷菜单
  let searchTimer = null;
  let styleInjected = false;
  let docBound = false;

  /* =============================================================
   * 2. 电脑端样式（class 统一 d- 前缀，注入 <head>）
   * ============================================================= */
  const CSS = `
/* ================= 毛球财务 · 电脑端 ================= */
.d-page { min-width: 0; }

/* ---- 页头 ---- */
.d-page-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; margin: 2px 0 14px; flex-wrap: wrap; }
.d-page-title { margin: 0; font-size: 19px; letter-spacing: .2px; }
.d-page-sub { margin-top: 3px; font-size: 12px; color: var(--muted); }
.d-head-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

/* ---- 工具栏 ---- */
.d-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
.d-toolbar .d-search {
  width: 240px; height: 34px; padding: 0 11px; border: 1px solid var(--line);
  border-radius: 8px; background: #fff; outline: none; font-size: 13px;
}
.d-toolbar .d-search:focus { border-color: var(--brand); box-shadow: 0 0 0 3px rgba(15,118,110,.12); }
.d-toolbar select {
  height: 34px; padding: 0 28px 0 10px; border: 1px solid var(--line); border-radius: 8px;
  background: #fff; font-size: 13px; color: var(--ink-2); max-width: 200px; outline: none;
}
.d-toolbar select:focus { border-color: var(--brand); }
.d-toolbar .btn { height: 34px; }
.d-toolbar .check-row { margin: 0; font-size: 13px; }
.d-spacer { flex: 1 1 auto; }

/* ---- 表格区 ---- */
.d-table-meta { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; margin-bottom: 9px; font-size: 12px; color: var(--muted); }
.d-table-meta b { color: var(--ink); font-size: 13px; font-variant-numeric: tabular-nums; }
.d-row-click { cursor: pointer; }
.d-row-actions { display: flex; align-items: center; gap: 10px; }
.d-link { border: 0; background: none; padding: 0; color: var(--brand); font-size: 12px; cursor: pointer; }
.d-link:hover { text-decoration: underline; }
.d-link.danger { color: var(--red); }
.d-status-tag { border: 0; cursor: pointer; font-family: inherit; line-height: 1; }
.d-status-tag:hover { box-shadow: 0 0 0 2px rgba(15,118,110,.2); }
.d-cell-stack { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; }
.d-diff { color: var(--red); font-size: 11px; font-weight: 600; }
.data th[data-act="sort"] { cursor: pointer; user-select: none; }
.data th[data-act="sort"]:hover { background: #eef2f7; }
.d-th-sort.on { color: var(--brand); }
.d-summary-cell { max-width: 300px; white-space: normal; }
.d-truncate { display: inline-block; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; vertical-align: middle; }

/* ---- 总览：两栏 ---- */
.d-cards-two { display: grid; grid-template-columns: minmax(0, 1.65fr) minmax(0, 1fr); gap: 14px; align-items: start; }
.d-cards-two > .card + .card { margin-top: 0; }
.d-ov-trip { display: flex; align-items: center; gap: 14px; padding: 11px 2px; border-bottom: 1px dashed var(--line); flex-wrap: wrap; }
.d-ov-trip:last-child { border-bottom: 0; }
.d-ov-main { flex: 1 1 230px; min-width: 0; }
.d-ov-name { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-weight: 700; font-size: 14px; }
.d-ov-meta { font-size: 12px; color: var(--muted); margin-top: 2px; }
.d-ov-nums { display: flex; gap: 20px; flex: none; }
.d-ov-num span { display: block; font-size: 11px; color: var(--muted); }
.d-ov-num b { font-size: 13.5px; font-variant-numeric: tabular-nums; }
.d-ov-prog { width: 160px; flex: none; }
.d-progress { height: 6px; border-radius: 999px; background: #e8eef5; overflow: hidden; }
.d-progress > i { display: block; height: 100%; border-radius: 999px; background: var(--brand); transition: width .3s; }
.d-progress > i.done { background: var(--green); }
.d-prog-label { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; color: var(--muted); margin-top: 4px; }
.d-status-list { margin-top: 14px; padding-top: 2px; border-top: 1px dashed var(--line); }
.d-status-row {
  display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px 2px;
  border: 0; border-bottom: 1px dashed var(--line); background: none; border-radius: 0;
  font: inherit; font-size: 13px; text-align: left; cursor: pointer;
}
.d-status-row:last-child { border-bottom: 0; }
.d-status-row:hover { background: #f8fafc; }
.d-status-row .d-count { color: var(--muted); font-size: 12px; }
.d-status-row .d-amt { margin-left: auto; font-weight: 600; font-variant-numeric: tabular-nums; }

/* ---- 异常提示 ---- */
.d-alert {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap;
  border: 1px solid #fde68a; border-radius: var(--radius); padding: 13px 16px; margin-bottom: 14px;
  background: linear-gradient(180deg, #fffbeb, #fef9e7);
}
.d-alert.danger { border-color: #fecaca; background: linear-gradient(180deg, #fef2f2, #fff5f5); }
.d-alert-title { font-weight: 700; font-size: 13.5px; color: #92400e; }
.d-alert.danger .d-alert-title { color: #991b1b; }
.d-alert-list { margin-top: 8px; display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: #78350f; }
.d-alert-item { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.d-alert-item b { font-variant-numeric: tabular-nums; }
.d-alert-item code { background: rgba(180,83,9,.12); }

/* ---- 状态快捷菜单 ---- */
.d-menu {
  position: fixed; z-index: 300; min-width: 136px; padding: 5px;
  background: #fff; border: 1px solid var(--line); border-radius: 10px;
  box-shadow: 0 14px 38px rgba(15,23,42,.2);
}
.d-menu-head { padding: 4px 10px 6px; font-size: 11px; color: var(--muted); }
.d-menu button {
  display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 10px;
  border: 0; border-radius: 7px; background: none; font: inherit; font-size: 13px;
  color: var(--ink-2); text-align: left; cursor: pointer;
}
.d-menu button:hover { background: var(--gray-bg); }
.d-menu button.on { color: var(--brand); font-weight: 700; }
.d-menu .d-dot { width: 7px; height: 7px; border-radius: 50%; background: #cbd5e1; flex: none; }
.d-menu button.on .d-dot { background: var(--brand); }

/* ---- 团期卡片 ---- */
.d-trip-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 12px; align-items: start; }
.d-trip-card {
  display: flex; flex-direction: column; gap: 10px; padding: 14px 16px;
  background: #fff; border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow);
}
.d-trip-card.archived { opacity: .72; }
.d-trip-card.archived:hover { opacity: 1; }
.d-trip-name { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-weight: 700; font-size: 15px; }
.d-trip-meta { display: flex; gap: 12px; flex-wrap: wrap; font-size: 12px; color: var(--muted); }
.d-trip-nums { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.d-trip-num { background: #f8fafc; border-radius: 8px; padding: 7px 9px; min-width: 0; }
.d-trip-num span { display: block; font-size: 11px; color: var(--muted); }
.d-trip-num b { font-size: 13px; font-variant-numeric: tabular-nums; }
.d-trip-num b.neg { color: var(--red); }
.d-trip-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: auto; }
.d-trip-actions .btn.danger { background: #fff; color: var(--red); border-color: #fecaca; }
.d-trip-actions .btn.danger:hover { background: #fef2f2; border-color: var(--red); }

/* ---- 表单 / 弹窗 ---- */
.d-form .field { margin-bottom: 10px; }
.d-form .field[hidden] { display: none !important; }
.d-form .form-grid { gap: 0 16px; }
.d-form .field > span { font-size: 12px; }
.d-form .field > span .req { color: var(--red); font-style: normal; }
.d-upload-row { display: flex; align-items: center; gap: 8px; }
.d-upload-row input { flex: 1 1 auto; min-width: 0; width: auto; }
.d-upload-btn { position: relative; flex: none; cursor: pointer; overflow: hidden; }
.d-upload-btn input[type="file"] { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.d-preview { margin-top: 8px; }
.d-preview img { display: block; max-height: 180px; max-width: 100%; border-radius: 8px; border: 1px solid var(--line); }
.d-field-hint { margin-top: 5px; font-size: 11.5px; line-height: 1.55; }
.d-hint-ok { color: var(--green); }
.d-hint-warn { color: var(--amber); }
.d-hint { font-size: 12px; color: var(--muted); }
.d-check { margin: 0; }
.d-check-field { margin-top: 2px; }

/* ---- 详情弹窗 ---- */
.d-detail-title { margin-bottom: 8px; font-size: 17px; font-weight: 700; }
.d-detail-tags { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 14px; }
.d-detail-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px 16px; margin-bottom: 14px; }
.d-detail-item { min-width: 0; }
.d-detail-item > span { display: block; margin-bottom: 2px; font-size: 11px; color: var(--muted); }
.d-detail-item > div { font-size: 13px; word-break: break-word; }
.d-detail-item.full { grid-column: 1 / -1; }
.d-check-box { margin-bottom: 12px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; background: #f8fafc; font-size: 13px; }
.d-check-box.ok { background: #f0fdf4; border-color: #bbf7d0; }
.d-check-box.bad { background: #fef2f2; border-color: #fecaca; }
.d-check-box .muted { margin-top: 4px; }
.d-check-ref { display: flex; align-items: center; gap: 10px; margin-top: 6px; padding-top: 6px; border-top: 1px dashed rgba(100,116,139,.28); font-size: 12px; }
.d-check-ref-sum { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.d-check-cta { margin-top: 10px; }
.d-receipt { margin-bottom: 12px; font-size: 13px; }
.d-receipt img { display: block; max-width: 100%; max-height: 340px; margin-top: 6px; border: 1px solid var(--line); border-radius: 10px; }

/* ---- 空 / 加载 ---- */
.d-empty-actions { display: flex; align-items: center; justify-content: center; gap: 8px; flex-wrap: wrap; }
.d-loading { padding: 60px 20px; text-align: center; color: var(--muted); font-size: 13px; }
.d-spinner { width: 26px; height: 26px; margin: 0 auto 12px; border: 3px solid #dbe4ee; border-top-color: var(--brand); border-radius: 50%; animation: d-spin .8s linear infinite; }
@keyframes d-spin { to { transform: rotate(360deg); } }

/* ---- 小工具 ---- */
.d-num-neg { color: var(--red); }
.d-num-pos { color: var(--green); }
.d-nowrap { white-space: nowrap; }

/* ---- 窄屏适配（电脑端窗口拖窄时） ---- */
@media (max-width: 1180px) {
  .d-cards-two { grid-template-columns: 1fr; }
}
@media (max-width: 900px) {
  .d-toolbar .d-search { width: 100%; }
  .d-ov-nums { gap: 14px; }
  .d-detail-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
`;

  function injectStyle() {
    if (styleInjected && document.getElementById('mq-desktop-style')) return;
    if (document.getElementById('mq-desktop-style')) { styleInjected = true; return; }
    const el = document.createElement('style');
    el.id = 'mq-desktop-style';
    el.textContent = CSS;
    document.head.appendChild(el);
    styleInjected = true;
  }

  /* =============================================================
   * 3. 基础工具
   * ============================================================= */
  const fmtMoney = (n) => util.fmtMoney(n);
  const fmtDate = (s) => util.fmtDate(s);
  const today = () => util.today();
  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const amountOf = (rows, key) => (rows || []).reduce((a, x) => a + num(x && x[key || 'amount']), 0);
  const pct = (a, b) => (b > 0 ? Math.max(0, Math.min(100, Math.round((a / b) * 100))) : 0);
  const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim();
  const dfmt = (s) => fmtDate(s) || '—';
  const yuan = (n) => {
    const v = num(n);
    return (v < 0 ? '-¥' : '¥') + fmtMoney(Math.abs(v));
  };
  const uniq = (arr) => {
    const seen = new Set();
    const out = [];
    (arr || []).forEach((v) => {
      if (v && !seen.has(v)) { seen.add(v); out.push(v); }
    });
    return out;
  };
  const statusTone = (s) => STATUS_TONE[s || '待提交'] || 'gray';

  function safeImageUrl(u) {
    const s = String(u == null ? '' : u).trim();
    if (!s) return '';
    if (/^data:image\//i.test(s)) return s;
    if (/^https?:\/\//i.test(s)) return s;
    if (/^blob:/i.test(s)) return s;
    return '';
  }

  function sortRows(rows, key, dir) {
    const sign = dir === 'asc' ? 1 : -1;
    return (rows || []).slice().sort((a, b) => {
      let x = a ? a[key] : '';
      let y = b ? b[key] : '';
      if (key === 'amount') { x = num(x); y = num(y); }
      else { x = String(x == null ? '' : x); y = String(y == null ? '' : y); }
      if (x < y) return -1 * sign;
      if (x > y) return 1 * sign;
      return 0;
    });
  }

  const rowsOf = (table) => (store.data && store.data[table]) || [];

  /* =============================================================
   * 4. 数据选择与筛选
   * ============================================================= */
  function tripsSorted() {
    return rowsOf('trips').slice().sort((a, b) => {
      const aa = a.archived ? 1 : 0;
      const bb = b.archived ? 1 : 0;
      if (aa !== bb) return aa - bb;
      return String(b.start_date || b.created_at || '').localeCompare(String(a.start_date || a.created_at || ''));
    });
  }

  function tripFilterList() {
    const list = rowsOf('trips').map((t) => ({ value: t.id, label: t.name }));
    list.push({ value: '__none__', label: '（未归属团期）' });
    return list;
  }

  function filterByTrip(rows, trip) {
    if (!trip) return rows;
    if (trip === '__none__') return rows.filter((r) => !r.trip_id);
    return rows.filter((r) => r.trip_id === trip);
  }

  function personList() {
    return uniq(rowsOf('reimbursements').map((r) => (r.person || '').trim()))
      .sort((a, b) => String(a).localeCompare(String(b), 'zh-Hans-CN'));
  }

  function accountList() {
    return uniq(rowsOf('incomes').map((i) => (i.account || '').trim()).concat(['微信', '支付宝', '银行卡', '现金']));
  }

  function tripReimbStats(tripId) {
    const list = rowsOf('reimbursements').filter((r) => r.trip_id === tripId);
    const total = amountOf(list);
    const done = amountOf(list.filter((r) => (r.status || '待提交') === '已报销'));
    return { list, total, done, count: list.length };
  }

  /** 支出明细行 → 关联报销单状态 */
  function expenseLinkState(exp) {
    const no = String((exp && exp.reimb_no) || '').trim();
    if (!no) return { key: 'none', info: null, diff: 0 };
    const info = store.expenseReimbInfo(exp);
    if (!info) return { key: 'missing', info: null, diff: 0 };
    const diff = num(exp.amount) - num(info.amount);
    return { key: Math.abs(diff) < 0.005 ? 'linked' : 'diff', info, diff };
  }

  /** 支出单据号对不上报销登记的异常列表 */
  function anomalies() {
    return rowsOf('expenses').filter((e) => {
      const no = String(e.reimb_no || '').trim();
      return !!no && !store.expenseReimbInfo(e);
    });
  }

  function hasReimbFilter() {
    const s = state.reimb;
    return !!(s.q || s.status || s.person || s.trip);
  }
  function filteredReimb() {
    const s = state.reimb;
    let rows = rowsOf('reimbursements').slice();
    if (s.status) rows = rows.filter((r) => (r.status || '待提交') === s.status);
    if (s.person) rows = rows.filter((r) => String(r.person || '').trim() === s.person);
    rows = filterByTrip(rows, s.trip);
    const q = norm(s.q);
    if (q) {
      rows = rows.filter((r) => [r.summary, r.person, r.invoice_no, r.approver, r.category, r.dept]
        .some((v) => norm(v).indexOf(q) >= 0));
    }
    return sortRows(rows, s.sortKey, s.sortDir);
  }

  function hasExpenseFilter() {
    const s = state.expense;
    return !!(s.q || s.category || s.paySource || s.trip || s.link);
  }
  function filteredExpense() {
    const s = state.expense;
    let rows = rowsOf('expenses').slice();
    if (s.category) rows = rows.filter((e) => e.category === s.category);
    if (s.paySource) rows = rows.filter((e) => e.pay_source === s.paySource);
    rows = filterByTrip(rows, s.trip);
    if (s.link) {
      rows = rows.filter((e) => {
        const lk = expenseLinkState(e);
        if (s.link === 'linked') return lk.key === 'linked';
        if (s.link === 'missing') return lk.key === 'missing';
        if (s.link === 'diff') return lk.key === 'diff';
        return true;
      });
    }
    const q = norm(s.q);
    if (q) {
      rows = rows.filter((e) => [e.summary, e.payee, e.advance_by, e.reimb_no, e.category, e.evidence]
        .some((v) => norm(v).indexOf(q) >= 0));
    }
    return sortRows(rows, s.sortKey, s.sortDir);
  }

  function hasIncomeFilter() {
    const s = state.income;
    return !!(s.q || s.kind || s.trip);
  }
  function filteredIncome() {
    const s = state.income;
    let rows = rowsOf('incomes').slice();
    if (s.kind) rows = rows.filter((i) => i.kind === s.kind);
    rows = filterByTrip(rows, s.trip);
    const q = norm(s.q);
    if (q) {
      rows = rows.filter((i) => [i.counterparty, i.voucher_no, i.note, i.account, i.kind]
        .some((v) => norm(v).indexOf(q) >= 0));
    }
    return sortRows(rows, s.sortKey, s.sortDir);
  }

  /* =============================================================
   * 5. 通用渲染片段
   * ============================================================= */
  function emptyBlock(opts) {
    opts = opts || {};
    return `<div class="empty">
      <div class="big">${esc(opts.icon || '🐾')}</div>
      <b>${esc(opts.title || '暂无数据')}</b>
      ${opts.sub ? `<p class="muted" style="margin:6px 0 14px">${esc(opts.sub)}</p>` : ''}
      ${opts.actions ? `<div class="d-empty-actions">${opts.actions}</div>` : ''}
    </div>`;
  }

  function loadingHtml(text) {
    return `<div class="card"><div class="d-loading"><div class="d-spinner"></div><div>${esc(text || '正在加载数据…')}</div></div></div>`;
  }

  function pageHead(title, sub, actions) {
    return `<div class="d-page-head">
      <div>
        <h2 class="d-page-title">${title}</h2>
        <div class="d-page-sub">${sub}</div>
      </div>
      <div class="d-head-actions">${actions || ''}</div>
    </div>`;
  }

  function thSort(page, key, label, cls) {
    const s = state[page];
    const on = s && s.sortKey === key;
    const arrow = on ? (s.sortDir === 'asc' ? ' ▲' : ' ▼') : '';
    return `<th class="${cls || ''} d-th-sort${on ? ' on' : ''}" data-act="sort" data-page="${page}" data-key="${key}" title="按${label}排序">${label}${arrow}</th>`;
  }

  function selectOptions(list, selected, placeholder) {
    let h = `<option value="">${esc(placeholder || '全部')}</option>`;
    (list || []).forEach((o) => {
      const v = typeof o === 'string' ? o : o.value;
      const l = typeof o === 'string' ? o : o.label;
      h += `<option value="${esc(v)}"${String(v) === String(selected == null ? '' : selected) ? ' selected' : ''}>${esc(l)}</option>`;
    });
    return h;
  }

  function tag(status) {
    return `<span class="tag ${statusTone(status)}">${esc(status || '待提交')}</span>`;
  }

  function previewHtml(url) {
    const u = safeImageUrl(url);
    if (!u) return '<span class="muted">未上传凭证图片</span>';
    return `<a href="${esc(u)}" target="_blank" rel="noopener" title="点击查看原图"><img src="${esc(u)}" alt="凭证图片"></a>`;
  }

  /* ---- 表单控件 ---- */
  function field(label, inner, opts) {
    opts = opts || {};
    const cls = 'field' + (opts.full ? ' full' : '') + (opts.cls ? ' ' + opts.cls : '');
    return `<label class="${cls}"${opts.hidden ? ' hidden' : ''}><span>${label}${
      opts.req ? ' <i class="req">*</i>' : ''
    }</span>${inner}${opts.hint || ''}</label>`;
  }

  function inputHtml(name, value, opts) {
    opts = opts || {};
    let a = `name="${name}" type="${opts.type || 'text'}" value="${esc(value == null ? '' : value)}"`;
    if (opts.placeholder) a += ` placeholder="${esc(opts.placeholder)}"`;
    if (opts.list) a += ` list="${esc(opts.list)}"`;
    if (opts.step) a += ` step="${opts.step}"`;
    if (opts.min !== undefined) a += ` min="${opts.min}"`;
    if (opts.max !== undefined) a += ` max="${opts.max}"`;
    if (opts.inputmode) a += ` inputmode="${esc(opts.inputmode)}"`;
    return `<input ${a}>`;
  }

  function selectHtml(name, list, value, placeholder) {
    let h = `<select name="${name}">`;
    if (placeholder != null) h += `<option value="">${esc(placeholder)}</option>`;
    (list || []).forEach((o) => {
      const v = typeof o === 'string' ? o : o.value;
      const l = typeof o === 'string' ? o : o.label;
      h += `<option value="${esc(v)}"${String(v) === String(value == null ? '' : value) ? ' selected' : ''}>${esc(l)}</option>`;
    });
    return h + '</select>';
  }

  function textareaHtml(name, value, placeholder) {
    return `<textarea name="${name}" placeholder="${esc(placeholder || '')}">${esc(value == null ? '' : value)}</textarea>`;
  }

  function tripFormOptions(selected) {
    return selectHtml('trip_id', rowsOf('trips').map((t) => ({ value: t.id, label: t.name })), selected, '（未归属团期）');
  }

  function detailItem(label, text) {
    const v = (text == null || text === '') ? '<span class="muted">—</span>' : esc(text);
    return `<div class="d-detail-item"><span>${label}</span><div>${v}</div></div>`;
  }

  /* ---- 弹窗外壳 ---- */
  function formModal(opts) {
    const m = ui.modal(
      `<div class="modal-head"><h3>${esc(opts.title)}</h3><button type="button" class="icon-btn" data-close title="关闭">✕</button></div>` +
      `<div class="modal-body"><div class="d-form">${opts.body}</div></div>` +
      `<div class="modal-foot"><button type="button" class="btn ghost" data-close>取消</button>` +
      `<button type="button" class="btn primary" data-save>${esc(opts.saveText || '保存')}</button></div>`,
      { wide: true }
    );
    m.saveBtn = m.el.querySelector('[data-save]');
    return m;
  }

  /** 保存：统一处理按钮 loading / 关闭 / 刷新 */
  async function saveRow(m, btn, table, row, okMsg) {
    if (btn && btn.disabled) return;
    const label = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
    try {
      await persistTable(table, row);
      ui.toast(okMsg || '已保存');
      m.close();
      refreshView();
    } catch (e) {
      if (btn) { btn.disabled = false; btn.textContent = label; }
      ui.toast((e && e.message) || '保存失败，请重试', 'err');
    }
  }

  /**
   * 保存兜底：演示模式下公共层新增行时返回的对象没有 id，
   * store 会留下一条无 id 的行，这里重新 load 一次拿到真实数据。
   */
  async function persistTable(table, row) {
    const saved = await store.upsert(table, row);
    const list = rowsOf(table);
    if (!saved || !saved.id || list.some((x) => !x || !x.id)) {
      try { await store.load(); } catch (e) { console.warn('[desktop] 保存后重新加载失败', e); }
    }
    return saved;
  }

  function refreshView() {
    if (MQ.app && typeof MQ.app.refresh === 'function') { MQ.app.refresh(); return; }
    const root = document.getElementById('viewRoot');
    if (root) mount(root, currentTab);
  }

  function switchTab(tab) {
    if (MQ.app && typeof MQ.app.switchDesktopTab === 'function') { MQ.app.switchDesktopTab(tab); return; }
    const root = document.getElementById('viewRoot');
    if (root) mount(root, tab);
  }

  function goTab(tab, patch) {
    if (patch) Object.assign(state[tab], patch);
    switchTab(tab);
  }

  function reRenderTable(root, page) {
    if (!root) root = document.getElementById('viewRoot');
    if (!root || currentTab !== page) return;
    const box = root.querySelector('[data-table="' + page + '"]');
    if (!box) return;
    if (page === 'reimb') box.innerHTML = reimbTableHtml();
    else if (page === 'expense') box.innerHTML = expenseTableHtml();
    else if (page === 'income') box.innerHTML = incomeTableHtml();
  }

  function resetFilters(page) {
    if (page === 'reimb') Object.assign(state.reimb, { q: '', status: '', person: '', trip: '' });
    if (page === 'expense') Object.assign(state.expense, { q: '', category: '', paySource: '', trip: '', link: '' });
    if (page === 'income') Object.assign(state.income, { q: '', kind: '', trip: '' });
    refreshView();
  }

  /* =============================================================
   * 6. 总览页
   * ============================================================= */
  function pageOverview() {
    const ov = store.overview();
    const incRows = rowsOf('incomes');
    const expRows = rowsOf('expenses');
    const reimbRows = rowsOf('reimbursements');
    const tripRows = rowsOf('trips');

    const incCount = incRows.filter((i) => i.kind === '客户收款').length;
    const internalIn = amountOf(incRows.filter((i) => i.kind === '内部转入'));

    const advAll = amountOf(expRows.filter((e) => e.pay_source === '员工垫付'));
    const advDoneRows = expRows.filter((e) => {
      if (e.pay_source !== '员工垫付') return false;
      const r = store.expenseReimbInfo(e);
      return !!(r && (r.status || '待提交') === '已报销');
    });
    const advDone = amountOf(advDoneRows);
    const advPending = Math.max(0, advAll - advDone);
    const pendCount = expRows.filter((e) => {
      if (e.pay_source !== '员工垫付') return false;
      const r = store.expenseReimbInfo(e);
      return !(r && (r.status || '待提交') === '已报销');
    }).length;

    const reimbDone = amountOf(reimbRows.filter((r) => (r.status || '待提交') === '已报销'));
    const profit = num(ov.profit);
    const profitRate = ov.income > 0 ? Math.round((profit / ov.income) * 100) : 0;

    /* ---- 5 个统计卡 ---- */
    const stats = `<div class="stat-grid">
      <div class="stat green">
        <div class="stat-label">客户收款合计</div>
        <div class="stat-value"><span class="cur">¥</span>${fmtMoney(ov.income)}</div>
        <div class="stat-sub">${incCount} 笔客户收款 · 内部转入 ${yuan(internalIn)}</div>
      </div>
      <div class="stat red">
        <div class="stat-label">团期支出合计</div>
        <div class="stat-value"><span class="cur">¥</span>${fmtMoney(ov.expense)}</div>
        <div class="stat-sub">${expRows.length} 笔支出 · 其中员工垫付 ${yuan(advAll)}</div>
      </div>
      <div class="stat ${profit >= 0 ? 'green' : 'red'}">
        <div class="stat-label">团期利润</div>
        <div class="stat-value"><span class="cur">${profit < 0 ? '-¥' : '¥'}</span>${fmtMoney(Math.abs(profit))}</div>
        <div class="stat-sub">${ov.income > 0 ? '利润率 ' + profitRate + '%' : '暂无客户收款'}</div>
      </div>
      <div class="stat amber">
        <div class="stat-label">员工垫付待报销</div>
        <div class="stat-value"><span class="cur">¥</span>${fmtMoney(advPending)}</div>
        <div class="stat-sub">${pendCount} 笔待报销 · 已报销 ${yuan(advDone)}</div>
      </div>
      <div class="stat blue">
        <div class="stat-label">报销单总额</div>
        <div class="stat-value"><span class="cur">¥</span>${fmtMoney(ov.reimbTotal)}</div>
        <div class="stat-sub">${reimbRows.length} 张报销单 · 已报销 ${yuan(reimbDone)}</div>
      </div>
    </div>`;

    /* ---- 异常提示 ---- */
    const bads = anomalies();
    const badAmount = amountOf(bads);
    const alertHtml = bads.length
      ? `<div class="d-alert">
          <div style="min-width:240px;flex:1 1 420px">
            <div class="d-alert-title">⚠️ 支出明细有 ${bads.length} 笔报销单据号对不上报销登记</div>
            <div class="muted">合计 ${yuan(badAmount)}，可能是单据号填错，或这张报销单还没登记。</div>
            <div class="d-alert-list">
              ${bads.slice(0, 4).map((e) => `<div class="d-alert-item">
                <span>${esc(fmtDate(e.date) || '—')}</span>
                <span>${esc(store.tripName(e.trip_id))}</span>
                <span>${esc(e.summary || e.category || '')}</span>
                <b>${yuan(e.amount)}</b>
                <code>${esc(e.reimb_no)}</code>
              </div>`).join('')}
            </div>
            ${bads.length > 4 ? `<div class="muted" style="margin-top:6px">…另有 ${bads.length - 4} 笔，可在支出明细里核对。</div>` : ''}
          </div>
          <button type="button" class="btn sm" data-act="ov-anomaly">去核对 →</button>
        </div>`
      : '';

    /* ---- 团期账目 ---- */
    const tripList = tripsSorted().map(ovTripRow).join('');
    const orphanInc = incRows.filter((i) => !i.trip_id);
    const orphanExp = expRows.filter((e) => !e.trip_id);
    const orphanReimb = reimbRows.filter((r) => !r.trip_id);
    const hasOrphan = orphanInc.length + orphanExp.length + orphanReimb.length > 0;
    const tripBody = tripList || hasOrphan
      ? tripList + (hasOrphan ? ovOrphanRow() : '')
      : emptyBlock({
          icon: '🐾',
          title: '还没有团期',
          sub: '先建一个团期，再往里登记客户收款和支出。',
          actions: '<button type="button" class="btn sm primary" data-act="ov-new-trip">+ 新建团期</button>'
        });

    /* ---- 报销进度 ---- */
    const byStatus = ov.byStatus || {};
    const statusRows = (OPTIONS.reimbStatus || []).map((s) => {
      const v = byStatus[s] || { count: 0, amount: 0 };
      return `<button type="button" class="d-status-row" data-act="ov-reimb-status" data-status="${esc(s)}">
        ${tag(s)}
        <span class="d-count">${v.count} 张</span>
        <span class="d-amt">${yuan(v.amount)}</span>
      </button>`;
    }).join('');
    const reimbP = pct(reimbDone, ov.reimbTotal);
    const reimbCard = reimbRows.length
      ? `<div class="d-prog-label"><span>已报销金额占比</span><span>${reimbP}%</span></div>
         <div class="d-progress"><i class="${reimbP >= 100 ? 'done' : ''}" style="width:${reimbP}%"></i></div>
         <div class="d-prog-label"><span>已报销 ${yuan(reimbDone)}</span><span>共 ${reimbRows.length} 张 · ${yuan(ov.reimbTotal)}</span></div>
         <div class="d-status-list">${statusRows}</div>`
      : emptyBlock({
          icon: '🧾',
          title: '还没有报销单',
          sub: '员工垫付的费用，记得在报销登记里登记一张单子。',
          actions: '<button type="button" class="btn sm primary" data-act="reimb-new">+ 新增报销</button>'
        });

    const sub = `数据截至 ${today()} · ${tripRows.length} 个团期（未归档 ${tripRows.filter((t) => !t.archived).length} 个）· ${reimbRows.length} 张报销单`;

    return `<div class="d-page">
      ${pageHead('总览', sub,
        `<button type="button" class="btn sm" data-act="ov-expense">支出明细</button>` +
        `<button type="button" class="btn sm" data-act="ov-reimb">报销登记</button>` +
        `<button type="button" class="btn sm primary" data-act="ov-new-trip">+ 新建团期</button>`)}
      ${stats}
      <div style="height:14px"></div>
      ${alertHtml}
      <div class="d-cards-two">
        <div class="card">
          <div class="card-head">
            <h3>团期账目</h3>
            <button type="button" class="btn sm ghost" data-act="ov-trips">团期管理 →</button>
          </div>
          ${tripBody}
        </div>
        <div class="card">
          <div class="card-head">
            <h3>报销进度</h3>
            <button type="button" class="btn sm ghost" data-act="ov-reimb">全部报销 →</button>
          </div>
          ${reimbCard}
        </div>
      </div>
    </div>`;
  }

  function ovTripRow(t) {
    const sum = store.tripSummary(t.id);
    const rs = tripReimbStats(t.id);
    const p = pct(rs.done, rs.total);
    return `<div class="d-ov-trip">
      <div class="d-ov-main">
        <div class="d-ov-name">${esc(t.name || '未命名团期')}${t.archived ? '<span class="tag gray">已归档</span>' : ''}</div>
        <div class="d-ov-meta">${dfmt(t.start_date)}${t.end_date ? ' ~ ' + dfmt(t.end_date) : ''} · 经办人 ${esc(t.manager || '未填')}</div>
      </div>
      <div class="d-ov-nums">
        <div class="d-ov-num"><span>收款</span><b>${yuan(sum.income)}</b></div>
        <div class="d-ov-num"><span>支出</span><b>${yuan(sum.expense)}</b></div>
        <div class="d-ov-num"><span>利润</span><b class="${sum.profit < 0 ? 'd-num-neg' : ''}">${yuan(sum.profit)}</b></div>
      </div>
      <div class="d-ov-prog">
        <div class="d-prog-label"><span>报销完成</span><span>${rs.total > 0 ? p + '%' : '—'}</span></div>
        <div class="d-progress"><i class="${p >= 100 ? 'done' : ''}" style="width:${p}%"></i></div>
      </div>
      <button type="button" class="d-link" data-act="ov-trip-open" data-id="${esc(t.id)}">明细 →</button>
    </div>`;
  }

  function ovOrphanRow() {
    const inc = amountOf(rowsOf('incomes').filter((i) => !i.trip_id && i.kind === '客户收款'));
    const exp = amountOf(rowsOf('expenses').filter((e) => !e.trip_id));
    const list = rowsOf('reimbursements').filter((r) => !r.trip_id);
    const total = amountOf(list);
    const done = amountOf(list.filter((r) => (r.status || '待提交') === '已报销'));
    const p = pct(done, total);
    return `<div class="d-ov-trip">
      <div class="d-ov-main">
        <div class="d-ov-name">（未归属团期）<span class="tag gray">待整理</span></div>
        <div class="d-ov-meta">这些记录还没有选择团期</div>
      </div>
      <div class="d-ov-nums">
        <div class="d-ov-num"><span>收款</span><b>${yuan(inc)}</b></div>
        <div class="d-ov-num"><span>支出</span><b>${yuan(exp)}</b></div>
        <div class="d-ov-num"><span>利润</span><b class="${inc - exp < 0 ? 'd-num-neg' : ''}">${yuan(inc - exp)}</b></div>
      </div>
      <div class="d-ov-prog">
        <div class="d-prog-label"><span>报销完成</span><span>${total > 0 ? p + '%' : '—'}</span></div>
        <div class="d-progress"><i class="${p >= 100 ? 'done' : ''}" style="width:${p}%"></i></div>
      </div>
      <button type="button" class="d-link" data-act="ov-trip-open" data-id="__none__">查看 →</button>
    </div>`;
  }

  /* =============================================================
   * 7. 报销登记页
   * ============================================================= */
  function pageReimb() {
    const all = rowsOf('reimbursements');
    const rows = filteredReimb();
    const filtersOpen = hasReimbFilter();
    const persons = uniq(personList().concat(state.reimb.person ? [state.reimb.person] : []));
    return `<div class="d-page">
      ${pageHead('报销登记',
        `共 ${all.length} 张报销单 · 合计 ${yuan(amountOf(all))}`,
        `<button type="button" class="btn" data-act="reimb-export">⬇ 导出 CSV</button>` +
        `<button type="button" class="btn primary" data-act="reimb-new">+ 新增报销</button>`)}
      <div class="card">
        <div class="d-toolbar">
          <input class="d-search" type="search" data-search="reimb" data-page="reimb"
                 placeholder="搜索事由 / 报销人 / 单据号…" value="${esc(state.reimb.q)}">
          <select data-filter="status" data-page="reimb">${selectOptions(OPTIONS.reimbStatus, state.reimb.status, '全部状态')}</select>
          <select data-filter="person" data-page="reimb">${selectOptions(persons, state.reimb.person, '全部报销人')}</select>
          <select data-filter="trip" data-page="reimb">${selectOptions(tripFilterList(), state.reimb.trip, '全部团期')}</select>
          ${filtersOpen ? '<button type="button" class="btn sm ghost" data-act="reset" data-page="reimb">重置筛选</button>' : ''}
        </div>
        <div data-table="reimb">${reimbTableHtml(rows)}</div>
      </div>
    </div>`;
  }

  function reimbTableHtml(preRows) {
    const rows = preRows || filteredReimb();
    if (!rows.length) {
      const filtersOpen = hasReimbFilter();
      return emptyBlock({
        icon: '🧾',
        title: filtersOpen ? '没有符合条件的报销单' : '还没有报销单',
        sub: filtersOpen ? '换个关键词或重置筛选条件再试试。' : '点击右上角「+ 新增报销」登记第一张报销单。',
        actions: filtersOpen
          ? '<button type="button" class="btn sm" data-act="reset" data-page="reimb">重置筛选</button>'
          : '<button type="button" class="btn sm primary" data-act="reimb-new">+ 新增报销</button>'
      });
    }
    const total = amountOf(rows);
    const done = amountOf(rows.filter((r) => (r.status || '待提交') === '已报销'));
    return `<div class="d-table-meta">
        <span>筛选结果 <b>${rows.length}</b> 张</span>
        <span>合计金额 <b>${yuan(total)}</b></span>
        <span>已报销 <b>${yuan(done)}</b></span>
        <span class="d-spacer"></span>
        <span>点击行查看详情与凭证 · 点状态标签可快速改状态</span>
      </div>
      <div class="table-wrap">
        <table class="data">
          <thead><tr>
            ${thSort('reimb', 'apply_date', '申请日期')}
            ${thSort('reimb', 'person', '报销人')}
            <th>部门</th>
            <th>团期</th>
            <th>事由</th>
            ${thSort('reimb', 'amount', '金额', 'num')}
            <th>票据类型</th>
            <th>单据号</th>
            <th>审批人</th>
            <th>状态</th>
            <th>操作</th>
          </tr></thead>
          <tbody>${rows.map(reimbRow).join('')}</tbody>
          <tfoot><tr>
            <td colspan="5">合计（${rows.length} 条）</td>
            <td class="num">${yuan(total)}</td>
            <td colspan="5">已报销 ${yuan(done)} · 待报销 ${yuan(total - done)}</td>
          </tr></tfoot>
        </table>
      </div>`;
  }

  function reimbRow(r) {
    const st = r.status || '待提交';
    return `<tr data-row="${esc(r.id)}" data-open="reimb" class="d-row-click">
      <td>${dfmt(r.apply_date)}</td>
      <td><b>${esc(r.person || '—')}</b></td>
      <td>${esc(r.dept || '—')}</td>
      <td>${r.trip_id ? esc(store.tripName(r.trip_id)) : '<span class="muted">未归属</span>'}</td>
      <td class="d-summary-cell">${esc(r.summary || '—')}</td>
      <td class="num"><b>${yuan(r.amount)}</b></td>
      <td>${esc(r.invoice_type || '—')}</td>
      <td>${esc(r.invoice_no || '—')}</td>
      <td>${esc(r.approver || '—')}</td>
      <td><button type="button" class="tag ${statusTone(st)} d-status-tag" data-act="reimb-status" data-id="${esc(r.id)}" title="点击修改审批状态">${esc(st)}</button></td>
      <td><div class="d-row-actions">
        <button type="button" class="d-link" data-act="reimb-edit" data-id="${esc(r.id)}">编辑</button>
        <button type="button" class="d-link danger" data-act="reimb-del" data-id="${esc(r.id)}">删除</button>
      </div></td>
    </tr>`;
  }

  /* =============================================================
   * 8. 支出明细页
   * ============================================================= */
  function pageExpense() {
    const all = rowsOf('expenses');
    const filtersOpen = hasExpenseFilter();
    return `<div class="d-page">
      ${pageHead('支出明细',
        `共 ${all.length} 笔支出 · 合计 ${yuan(amountOf(all))}`,
        `<button type="button" class="btn" data-act="expense-export">⬇ 导出 CSV</button>` +
        `<button type="button" class="btn primary" data-act="expense-new">+ 新增支出</button>`)}
      <div class="card">
        <div class="d-toolbar">
          <input class="d-search" type="search" data-search="expense" data-page="expense"
                 placeholder="搜索摘要 / 收款方 / 垫付人 / 单据号…" value="${esc(state.expense.q)}">
          <select data-filter="category" data-page="expense">${selectOptions(OPTIONS.expenseCategory, state.expense.category, '全部类别')}</select>
          <select data-filter="paySource" data-page="expense">${selectOptions(OPTIONS.paySource, state.expense.paySource, '全部支付来源')}</select>
          <select data-filter="trip" data-page="expense">${selectOptions(tripFilterList(), state.expense.trip, '全部团期')}</select>
          <select data-filter="link" data-page="expense">${selectOptions([
            { value: 'linked', label: '关联正常' },
            { value: 'missing', label: '单据号未匹配' },
            { value: 'diff', label: '金额不一致' }
          ], state.expense.link, '全部关联状态')}</select>
          ${filtersOpen ? '<button type="button" class="btn sm ghost" data-act="reset" data-page="expense">重置筛选</button>' : ''}
        </div>
        <div data-table="expense">${expenseTableHtml()}</div>
      </div>
    </div>`;
  }

  function expenseTableHtml() {
    const rows = filteredExpense();
    if (!rows.length) {
      const filtersOpen = hasExpenseFilter();
      return emptyBlock({
        icon: '💸',
        title: filtersOpen ? '没有符合条件的支出' : '还没有支出明细',
        sub: filtersOpen ? '换个关键词或重置筛选条件再试试。' : '点击右上角「+ 新增支出」登记第一笔团期支出。',
        actions: filtersOpen
          ? '<button type="button" class="btn sm" data-act="reset" data-page="expense">重置筛选</button>'
          : '<button type="button" class="btn sm primary" data-act="expense-new">+ 新增支出</button>'
      });
    }
    const total = amountOf(rows);
    const adv = amountOf(rows.filter((e) => e.pay_source === '员工垫付'));
    return `<div class="d-table-meta">
        <span>筛选结果 <b>${rows.length}</b> 笔</span>
        <span>合计 <b>${yuan(total)}</b></span>
        <span>员工垫付 <b>${yuan(adv)}</b></span>
        <span class="d-spacer"></span>
        <span>点击行查看详情与关联报销单</span>
      </div>
      <div class="table-wrap">
        <table class="data">
          <thead><tr>
            ${thSort('expense', 'date', '费用日期')}
            <th>团期</th>
            <th>费用类别</th>
            <th>事项摘要</th>
            <th>收款方</th>
            ${thSort('expense', 'amount', '金额', 'num')}
            <th>支付来源</th>
            <th>垫付人</th>
            <th>报销单据号</th>
            <th>关联报销单状态</th>
            <th>凭证备注</th>
            <th>操作</th>
          </tr></thead>
          <tbody>${rows.map(expenseRow).join('')}</tbody>
          <tfoot><tr>
            <td colspan="5">合计（${rows.length} 条）</td>
            <td class="num">${yuan(total)}</td>
            <td colspan="6">其中员工垫付 ${yuan(adv)} · 公司支付 ${yuan(total - adv)}</td>
          </tr></tfoot>
        </table>
      </div>`;
  }

  function expenseLinkCell(e) {
    const lk = expenseLinkState(e);
    if (lk.key === 'none') return '<span class="muted">—</span>';
    if (lk.key === 'missing') {
      return '<div class="d-cell-stack"><span class="tag amber">未关联</span><span class="d-diff">报销登记中找不到</span></div>';
    }
    if (lk.key === 'diff') {
      return `<div class="d-cell-stack">${tag(lk.info.status)}<span class="d-diff">金额差 ${yuan(lk.diff)}</span></div>`;
    }
    return tag(lk.info.status);
  }

  function expenseRow(e) {
    const advTag = e.pay_source === '员工垫付'
      ? '<span class="tag amber">员工垫付</span>'
      : '<span class="tag gray">公司支付</span>';
    return `<tr data-row="${esc(e.id)}" data-open="expense" class="d-row-click">
      <td>${dfmt(e.date)}</td>
      <td>${e.trip_id ? esc(store.tripName(e.trip_id)) : '<span class="muted">未归属</span>'}</td>
      <td>${esc(e.category || '—')}</td>
      <td class="d-summary-cell">${esc(e.summary || '—')}</td>
      <td>${esc(e.payee || '—')}</td>
      <td class="num"><b>${yuan(e.amount)}</b></td>
      <td>${advTag}</td>
      <td>${esc(e.advance_by || '—')}</td>
      <td>${esc(e.reimb_no || '—')}</td>
      <td>${expenseLinkCell(e)}</td>
      <td>${e.evidence ? `<span class="d-truncate" title="${esc(e.evidence)}">${esc(e.evidence)}</span>` : '<span class="muted">—</span>'}</td>
      <td><div class="d-row-actions">
        <button type="button" class="d-link" data-act="expense-edit" data-id="${esc(e.id)}">编辑</button>
        <button type="button" class="d-link danger" data-act="expense-del" data-id="${esc(e.id)}">删除</button>
      </div></td>
    </tr>`;
  }

  /* =============================================================
   * 9. 收款转款页
   * ============================================================= */
  function pageIncome() {
    const all = rowsOf('incomes');
    const filtersOpen = hasIncomeFilter();
    return `<div class="d-page">
      ${pageHead('收款转款',
        `共 ${all.length} 笔流水 · 客户收款 ${yuan(amountOf(all.filter((i) => i.kind === '客户收款')))}`,
        `<button type="button" class="btn" data-act="income-export">⬇ 导出 CSV</button>` +
        `<button type="button" class="btn primary" data-act="income-new">+ 新增流水</button>`)}
      <div class="card">
        <div class="d-toolbar">
          <input class="d-search" type="search" data-search="income" data-page="income"
                 placeholder="搜索客户 / 转款方 / 凭证号 / 备注…" value="${esc(state.income.q)}">
          <select data-filter="kind" data-page="income">${selectOptions(OPTIONS.incomeKind, state.income.kind, '全部款项类型')}</select>
          <select data-filter="trip" data-page="income">${selectOptions(tripFilterList(), state.income.trip, '全部团期')}</select>
          ${filtersOpen ? '<button type="button" class="btn sm ghost" data-act="reset" data-page="income">重置筛选</button>' : ''}
        </div>
        <div data-table="income">${incomeTableHtml()}</div>
      </div>
    </div>`;
  }

  function incomeTableHtml() {
    const rows = filteredIncome();
    if (!rows.length) {
      const filtersOpen = hasIncomeFilter();
      return emptyBlock({
        icon: '💰',
        title: filtersOpen ? '没有符合条件的流水' : '还没有收款流水',
        sub: filtersOpen ? '换个关键词或重置筛选条件再试试。' : '点击右上角「+ 新增流水」登记客户收款或内部转款。',
        actions: filtersOpen
          ? '<button type="button" class="btn sm" data-act="reset" data-page="income">重置筛选</button>'
          : '<button type="button" class="btn sm primary" data-act="income-new">+ 新增流水</button>'
      });
    }
    const total = amountOf(rows);
    const k1 = amountOf(rows.filter((i) => i.kind === '客户收款'));
    const k2 = amountOf(rows.filter((i) => i.kind === '内部转入'));
    const k3 = amountOf(rows.filter((i) => i.kind === '内部转出'));
    return `<div class="d-table-meta">
        <span>筛选结果 <b>${rows.length}</b> 笔</span>
        <span>净额 <b>${yuan(k1 + k2 - Math.abs(k3))}</b></span>
        <span class="d-spacer"></span>
        <span class="muted">退款 / 转出请填负数金额</span>
      </div>
      <div class="table-wrap">
        <table class="data">
          <thead><tr>
            ${thSort('income', 'date', '日期')}
            <th>团期</th>
            <th>款项类型</th>
            <th>客户 / 转款方</th>
            ${thSort('income', 'amount', '金额', 'num')}
            <th>账户</th>
            <th>凭证号</th>
            <th>备注</th>
            <th>操作</th>
          </tr></thead>
          <tbody>${rows.map(incomeRow).join('')}</tbody>
          <tfoot>
            <tr><td colspan="4">客户收款合计（${rows.filter((i) => i.kind === '客户收款').length} 笔）</td><td class="num">${yuan(k1)}</td><td colspan="4"></td></tr>
            <tr><td colspan="4">内部转入合计（${rows.filter((i) => i.kind === '内部转入').length} 笔）</td><td class="num">${yuan(k2)}</td><td colspan="4"></td></tr>
            <tr><td colspan="4">内部转出合计（${rows.filter((i) => i.kind === '内部转出').length} 笔）</td><td class="num">${yuan(k3)}</td><td colspan="4"></td></tr>
            <tr><td colspan="4"><b>款项净额（客户收款 + 内部转入 − 内部转出）</b></td><td class="num"><b>${yuan(k1 + k2 - Math.abs(k3))}</b></td><td colspan="4">合计 ${rows.length} 笔</td></tr>
          </tfoot>
        </table>
      </div>`;
  }

  function incomeRow(i) {
    const tone = i.kind === '客户收款' ? 'green' : (i.kind === '内部转入' ? 'blue' : 'gray');
    return `<tr data-row="${esc(i.id)}">
      <td>${dfmt(i.date)}</td>
      <td>${i.trip_id ? esc(store.tripName(i.trip_id)) : '<span class="muted">未归属</span>'}</td>
      <td><span class="tag ${tone}">${esc(i.kind || '—')}</span></td>
      <td>${esc(i.counterparty || '—')}</td>
      <td class="num"><b class="${num(i.amount) < 0 ? 'd-num-neg' : ''}">${yuan(i.amount)}</b></td>
      <td>${esc(i.account || '—')}</td>
      <td>${esc(i.voucher_no || '—')}</td>
      <td class="d-summary-cell">${esc(i.note || '—')}</td>
      <td><div class="d-row-actions">
        <button type="button" class="d-link" data-act="income-edit" data-id="${esc(i.id)}">编辑</button>
        <button type="button" class="d-link danger" data-act="income-del" data-id="${esc(i.id)}">删除</button>
      </div></td>
    </tr>`;
  }

  /* =============================================================
   * 10. 团期管理页
   * ============================================================= */
  function pageTrips() {
    const all = rowsOf('trips');
    const archivedCount = all.filter((t) => t.archived).length;
    const q = norm(state.trips.q);
    let list = all.slice();
    if (!state.trips.showArchived) list = list.filter((t) => !t.archived);
    if (q) list = list.filter((t) => norm(t.name + ' ' + (t.manager || '')).indexOf(q) >= 0);
    list.sort((a, b) => {
      const aa = a.archived ? 1 : 0;
      const bb = b.archived ? 1 : 0;
      if (aa !== bb) return aa - bb;
      return String(b.start_date || b.created_at || '').localeCompare(String(a.start_date || a.created_at || ''));
    });

    const grid = list.length
      ? `<div class="d-trip-grid">${list.map(tripCard).join('')}</div>`
      : emptyBlock({
          icon: '🗺️',
          title: state.trips.showArchived ? '还没有团期' : '没有进行中的团期',
          sub: q
            ? '换个关键词试试。'
            : (archivedCount > 0 ? `有 ${archivedCount} 个团期已归档，勾选「显示已归档」可以看到。` : '新建一个团期，开始记录这次旅行的收支。'),
          actions: `<button type="button" class="btn sm primary" data-act="trip-new">+ 新建团期</button>` +
            (archivedCount > 0 && !state.trips.showArchived
              ? ' <button type="button" class="btn sm ghost" data-act="trips-show-archived">显示已归档</button>'
              : '')
        });

    return `<div class="d-page">
      ${pageHead('团期管理',
        `共 ${all.length} 个团期 · 已归档 ${archivedCount} 个`,
        '<button type="button" class="btn primary" data-act="trip-new">+ 新建团期</button>')}
      <div class="d-toolbar">
        <input class="d-search" type="search" data-search="trips" data-page="trips"
               placeholder="搜索团期名称 / 经办人…" value="${esc(state.trips.q)}">
        <label class="check-row d-check">
          <input type="checkbox" data-toggle="showArchived" data-page="trips" ${state.trips.showArchived ? 'checked' : ''}>
          <span>显示已归档</span>
        </label>
        <span class="d-spacer"></span>
        <span class="muted">当前显示 ${list.length} 个团期</span>
      </div>
      ${grid}
    </div>`;
  }

  function tripCard(t) {
    const sum = store.tripSummary(t.id);
    const rs = tripReimbStats(t.id);
    const p = pct(rs.done, rs.total);
    return `<div class="d-trip-card${t.archived ? ' archived' : ''}">
      <div class="d-trip-name">${esc(t.name || '未命名团期')}${t.archived ? '<span class="tag gray">已归档</span>' : ''}</div>
      <div class="d-trip-meta">
        <span>📅 ${dfmt(t.start_date)}${t.end_date ? ' ~ ' + dfmt(t.end_date) : ''}</span>
        <span>👤 经办人：${esc(t.manager || '未填')}</span>
      </div>
      <div class="d-trip-nums">
        <div class="d-trip-num"><span>客户收款</span><b>${yuan(sum.income)}</b></div>
        <div class="d-trip-num"><span>团期支出</span><b>${yuan(sum.expense)}</b></div>
        <div class="d-trip-num"><span>团期利润</span><b class="${sum.profit < 0 ? 'neg' : ''}">${yuan(sum.profit)}</b></div>
      </div>
      <div>
        <div class="d-prog-label"><span>报销完成度</span><span>${rs.total > 0 ? p + '%' : '暂无报销'}</span></div>
        <div class="d-progress"><i class="${p >= 100 ? 'done' : ''}" style="width:${p}%"></i></div>
        <div class="d-prog-label"><span>已报销 ${yuan(rs.done)}</span><span>共 ${rs.count} 张 · ${yuan(rs.total)}</span></div>
      </div>
      ${t.note ? `<div class="d-hint">备注：${esc(t.note)}</div>` : ''}
      <div class="d-trip-actions">
        <button type="button" class="btn sm" data-act="trip-expense" data-id="${esc(t.id)}">支出明细</button>
        <button type="button" class="btn sm ghost" data-act="trip-income" data-id="${esc(t.id)}">收款流水</button>
        <button type="button" class="btn sm ghost" data-act="trip-edit" data-id="${esc(t.id)}">编辑</button>
        <button type="button" class="btn sm ghost" data-act="trip-archive" data-id="${esc(t.id)}">${t.archived ? '取消归档' : '归档'}</button>
        <button type="button" class="btn sm danger" data-act="trip-del" data-id="${esc(t.id)}">删除</button>
      </div>
    </div>`;
  }

  /* =============================================================
   * 11. 报销：新增 / 编辑 / 详情
   * ============================================================= */
  function findReimb(id) {
    return rowsOf('reimbursements').find((r) => r.id === id) || null;
  }

  function openReimbForm(row) {
    const r = row || {};
    const isEdit = !!r.id;
    const defTrip = isEdit
      ? (r.trip_id || '')
      : (state.reimb.trip && state.reimb.trip !== '__none__' ? state.reimb.trip : '');
    const body = `<div class="form-grid">
      ${field('申请日期', inputHtml('apply_date', fmtDate(r.apply_date) || today(), { type: 'date' }), { req: true })}
      ${field('报销人', inputHtml('person', r.person || '', { placeholder: '如：张佳燕' }), { req: true })}
      ${field('部门', selectHtml('dept', OPTIONS.dept, r.dept || '', '请选择部门'))}
      ${field('所属团期', tripFormOptions(defTrip))}
      ${field('费用日期', inputHtml('expense_date', fmtDate(r.expense_date), { type: 'date' }))}
      ${field('费用类别', selectHtml('category', OPTIONS.reimbCategory, r.category || '其他'), { req: true })}
      ${field('事由 / 摘要', inputHtml('summary', r.summary || '', { placeholder: '这笔钱花在哪儿了' }), { req: true, full: true })}
      ${field('金额（元）', inputHtml('amount', r.amount == null ? '' : r.amount, { type: 'number', step: '0.01', min: 0, placeholder: '0.00' }), { req: true })}
      ${field('支付方式', selectHtml('pay_method', OPTIONS.payMethod, r.pay_method || '个人垫付', '请选择支付方式'))}
      ${field('票据类型', selectHtml('invoice_type', OPTIONS.invoiceType, r.invoice_type || '无票', '请选择票据类型'))}
      ${field('单据号', inputHtml('invoice_no', r.invoice_no || '', { placeholder: '如：BX-001' }) +
        '<div class="d-field-hint" data-ref-hint></div>')}
      ${field('审批人', inputHtml('approver', r.approver || '', { placeholder: '如：吴沛憶 Wendy' }))}
      ${field('审批状态', selectHtml('status', OPTIONS.reimbStatus, r.status || '待提交'), { req: true })}
      ${field('付款日期', inputHtml('pay_date', fmtDate(r.pay_date), { type: 'date' }))}
      <div class="field full"><span>凭证图片</span>
        <div class="d-upload-row">
          ${inputHtml('evidence_url', r.evidence_url || '', { placeholder: '图片地址（上传后自动填入）' })}
          <label class="btn sm d-upload-btn"><span>上传图片</span><input type="file" accept="image/*"></label>
        </div>
        <div class="d-preview" data-preview>${previewHtml(r.evidence_url)}</div>
      </div>
      ${field('备注', textareaHtml('note', r.note || '', '补充说明，比如对方账号、报销背景…'), { full: true })}
    </div>`;

    const m = formModal({ title: isEdit ? '编辑报销单' : '新增报销', body, saveText: isEdit ? '保存修改' : '保存' });
    const q = (name) => m.el.querySelector('[name="' + name + '"]');

    /* 单据号与支出明细的联动提示 */
    const refHint = m.el.querySelector('[data-ref-hint]');
    const invEl = q('invoice_no');
    const updateRefHint = () => {
      if (!refHint) return;
      const no = String(invEl.value || '').trim();
      if (!no) { refHint.innerHTML = ''; return; }
      const refs = rowsOf('expenses').filter((e) => e.reimb_no && String(e.reimb_no).trim() === no);
      if (!refs.length) {
        refHint.innerHTML = '<span class="d-hint-warn">⚠ 支出明细里还没有使用这个单据号的记录</span>';
        return;
      }
      refHint.innerHTML = `<span class="d-hint-ok">✓ 已关联 ${refs.length} 笔支出，合计 ${yuan(amountOf(refs))}</span>`;
    };
    invEl.addEventListener('input', updateRefHint);
    updateRefHint();

    /* 凭证上传 */
    const fileEl = m.el.querySelector('input[type="file"]');
    const urlEl = q('evidence_url');
    const previewEl = m.el.querySelector('[data-preview]');
    const upLabel = m.el.querySelector('.d-upload-btn span');
    if (fileEl) {
      fileEl.addEventListener('change', async () => {
        const f = fileEl.files && fileEl.files[0];
        if (!f) return;
        if (upLabel) upLabel.textContent = '上传中…';
        try {
          const url = await MQ.api.uploadReceipt(f);
          urlEl.value = url;
          previewEl.innerHTML = previewHtml(url);
          ui.toast('凭证已上传');
        } catch (e) {
          ui.toast((e && e.message) || '上传失败', 'err');
        } finally {
          if (upLabel) upLabel.textContent = '上传图片';
          fileEl.value = '';
        }
      });
    }
    if (urlEl) {
      urlEl.addEventListener('change', () => { previewEl.innerHTML = previewHtml(urlEl.value); });
    }

    /* 保存 */
    m.saveBtn.addEventListener('click', async () => {
      const val = (name) => {
        const el = q(name);
        return el ? String(el.value == null ? '' : el.value).trim() : '';
      };
      const person = val('person');
      const summary = val('summary');
      const amountRaw = val('amount');
      if (!person) return ui.toast('请填写报销人', 'err');
      if (!summary) return ui.toast('请填写事由 / 摘要', 'err');
      if (amountRaw === '' || !Number.isFinite(Number(amountRaw))) return ui.toast('请填写正确的金额', 'err');
      const rowOut = {
        apply_date: val('apply_date') || today(),
        person,
        dept: val('dept') || null,
        trip_id: val('trip_id') || null,
        expense_date: val('expense_date') || null,
        category: val('category') || '其他',
        summary,
        amount: Number(amountRaw),
        pay_method: val('pay_method') || null,
        invoice_type: val('invoice_type') || null,
        invoice_no: val('invoice_no'),
        evidence_url: val('evidence_url'),
        approver: val('approver') || null,
        status: val('status') || '待提交',
        pay_date: val('pay_date') || null,
        note: val('note')
      };
      if (isEdit) {
        rowOut.id = r.id;
        if (r.created_by != null) rowOut.created_by = r.created_by;
      }
      await saveRow(m, m.saveBtn, 'reimbursements', rowOut, isEdit ? '报销单已更新' : '报销单已新增');
    });

    return m;
  }

  function openReimbDetail(id) {
    const r = findReimb(id);
    if (!r) { ui.toast('记录不存在，可能已被删除', 'err'); return; }
    const st = r.status || '待提交';
    const chk = store.reimbCheck(r);
    const diff = chk.hasRef ? chk.refAmount - num(r.amount) : 0;
    const ok = chk.hasRef && Math.abs(diff) < 0.005;

    let checkHtml;
    if (!chk.hasRef) {
      checkHtml = `<div class="d-check-box">
        <b>支出明细关联核对</b>
        <div>支出明细已关联 ¥0.00（0 笔） / 差额 ${yuan(-num(r.amount))}</div>
        <div class="muted">还没有支出明细引用单据号 <code>${esc(r.invoice_no || '（未填写）')}</code>。员工垫付的支出，需要到「支出明细」里填写同一个报销单据号，两边才能对上账。</div>
        ${r.invoice_no ? '<button type="button" class="btn sm d-check-cta" data-mact="to-expense">去支出明细查看</button>' : ''}
      </div>`;
    } else {
      const refLines = chk.refs.map((e) => `<div class="d-check-ref">
        <span>${esc(fmtDate(e.date) || '—')}</span>
        <span>${esc(e.category || '')}</span>
        <span class="d-check-ref-sum" title="${esc(e.summary || '')}">${esc(e.summary || '')}</span>
        <b>${yuan(e.amount)}</b>
      </div>`).join('');
      checkHtml = `<div class="d-check-box ${ok ? 'ok' : 'bad'}">
        <b>支出明细已关联 ${yuan(chk.refAmount)}（${chk.refs.length} 笔） / 差额 ${yuan(diff)}</b>
        <div class="muted">${ok ? '✓ 金额一致，报销单与支出明细已对上。' : '⚠ 关联总额与本报销单金额不一致，请核对单据号或金额。'}</div>
        ${refLines}
        <button type="button" class="btn sm d-check-cta" data-mact="to-expense">在支出明细中查看</button>
      </div>`;
    }

    const receiptUrl = safeImageUrl(r.evidence_url);
    const receiptHtml = receiptUrl
      ? `<div class="d-receipt"><b>凭证图片</b><a href="${esc(receiptUrl)}" target="_blank" rel="noopener"><img src="${esc(receiptUrl)}" alt="报销凭证"></a></div>`
      : '';

    const body = `
      <div class="d-detail-title">${esc(r.summary || '（未填写事由）')}</div>
      <div class="d-detail-tags">
        ${tag(st)}
        <span class="tag gray">${esc(r.category || '其他')}</span>
        <span class="tag blue">${esc(yuan(r.amount))}</span>
        ${r.trip_id ? `<span class="tag gray">${esc(store.tripName(r.trip_id))}</span>` : ''}
      </div>
      <div class="d-detail-grid">
        ${detailItem('申请日期', fmtDate(r.apply_date))}
        ${detailItem('报销人', r.person)}
        ${detailItem('部门', r.dept)}
        ${detailItem('所属团期', r.trip_id ? store.tripName(r.trip_id) : '（未归属团期）')}
        ${detailItem('费用日期', fmtDate(r.expense_date))}
        ${detailItem('费用类别', r.category)}
        ${detailItem('金额', yuan(r.amount))}
        ${detailItem('支付方式', r.pay_method)}
        ${detailItem('票据类型', r.invoice_type)}
        ${detailItem('单据号', r.invoice_no)}
        ${detailItem('审批人', r.approver)}
        ${detailItem('付款日期', fmtDate(r.pay_date))}
      </div>
      ${checkHtml}
      ${receiptHtml}
      ${r.note ? `<div class="d-detail-item full"><span>备注</span><div>${esc(r.note)}</div></div>` : ''}
    `;

    const m = ui.modal(
      `<div class="modal-head"><h3>报销详情</h3><button type="button" class="icon-btn" data-close title="关闭">✕</button></div>` +
      `<div class="modal-body">${body}</div>` +
      `<div class="modal-foot">` +
      `<button type="button" class="btn ghost" data-mact="del">删除</button>` +
      `<button type="button" class="btn ghost" data-close>关闭</button>` +
      `<button type="button" class="btn" data-mact="status">改状态</button>` +
      `<button type="button" class="btn primary" data-mact="edit">编辑</button>` +
      `</div>`,
      { wide: true }
    );

    m.el.querySelector('[data-mact="edit"]').addEventListener('click', () => { m.close(); openReimbForm(r); });
    m.el.querySelector('[data-mact="status"]').addEventListener('click', (ev) => {
      openStatusMenu(ev.currentTarget, r.id, () => m.close());
    });
    m.el.querySelector('[data-mact="del"]').addEventListener('click', () => { m.close(); deleteReimb(r.id); });
    const toExp = m.el.querySelector('[data-mact="to-expense"]');
    if (toExp) {
      toExp.addEventListener('click', () => {
        m.close();
        goTab('expense', { q: r.invoice_no || '', link: '', category: '', paySource: '', trip: '' });
      });
    }
  }

  /* =============================================================
   * 12. 支出：新增 / 编辑 / 详情
   * ============================================================= */
  function findExpense(id) {
    return rowsOf('expenses').find((e) => e.id === id) || null;
  }

  /** 支出类别 → 报销类别（从支出一键登记报销时用） */
  function mapExpenseCategoryToReimb(cat) {
    const map = { 交通: '交通费', 住宿: '住宿费', 餐饮: '餐费', 物资: '采购费' };
    return map[cat] || '其他';
  }

  function openExpenseForm(row) {
    const e = row || {};
    const isEdit = !!e.id;
    const defTrip = isEdit
      ? (e.trip_id || '')
      : (state.expense.trip && state.expense.trip !== '__none__' ? state.expense.trip : '');
    const paySource = e.pay_source || '公司支付';
    const isAdv = paySource === '员工垫付';
    const datalist = `<datalist id="d-reimb-nos">${rowsOf('reimbursements')
      .filter((r) => r.invoice_no)
      .map((r) => `<option value="${esc(r.invoice_no)}">${esc(r.person || '')} · ${esc(r.status || '待提交')}</option>`)
      .join('')}</datalist>`;

    const body = `<div class="form-grid">
      ${field('所属团期', tripFormOptions(defTrip))}
      ${field('费用日期', inputHtml('date', fmtDate(e.date) || today(), { type: 'date' }), { req: true })}
      ${field('费用类别', selectHtml('category', OPTIONS.expenseCategory, e.category || '其他'), { req: true })}
      ${field('事项摘要', inputHtml('summary', e.summary || '', { placeholder: '如：眉山—喇叭河 过路费+油费' }), { req: true, full: true })}
      ${field('收款方', inputHtml('payee', e.payee || '', { placeholder: '钱付给了谁' }))}
      ${field('金额（元）', inputHtml('amount', e.amount == null ? '' : e.amount, { type: 'number', step: '0.01', min: 0, placeholder: '0.00' }), { req: true })}
      ${field('支付来源', selectHtml('pay_source', OPTIONS.paySource, paySource), { req: true })}
      ${field('垫付人', inputHtml('advance_by', e.advance_by || '', { placeholder: '谁先垫的钱' }), { hidden: !isAdv })}
      ${field('报销单据号', inputHtml('reimb_no', e.reimb_no || '', { placeholder: '如：BX-001', list: 'd-reimb-nos' }) +
        '<div class="d-field-hint" data-exp-ref-hint></div>', { hidden: !isAdv })}
      ${field('凭证备注', textareaHtml('evidence', e.evidence || '', '如：ETC截图 / 转账截图 / 发票号…'), { full: true })}
    </div>${datalist}`;

    const m = formModal({ title: isEdit ? '编辑支出' : '新增支出', body, saveText: isEdit ? '保存修改' : '保存' });
    const q = (name) => m.el.querySelector('[name="' + name + '"]');

    /* 员工垫付 → 显示垫付人 / 报销单据号 */
    const paySel = q('pay_source');
    const toggleAdv = () => {
      const show = paySel.value === '员工垫付';
      m.el.querySelectorAll('[name="advance_by"], [name="reimb_no"]').forEach((el) => {
        const f = el.closest('.field');
        if (f) f.hidden = !show;
      });
    };
    paySel.addEventListener('change', toggleAdv);
    toggleAdv();

    /* 单据号联动提示 */
    const hint = m.el.querySelector('[data-exp-ref-hint]');
    const noEl = q('reimb_no');
    const amountEl = q('amount');
    const updateExpHint = () => {
      if (!hint) return;
      const no = String(noEl.value || '').trim();
      if (!no) { hint.innerHTML = ''; return; }
      const rr = rowsOf('reimbursements').find((x) => x.invoice_no && String(x.invoice_no).trim() === no);
      if (!rr) {
        hint.innerHTML = '<span class="d-hint-warn">⚠ 报销登记里找不到这个单据号</span>';
        return;
      }
      const curRaw = String(amountEl.value == null ? '' : amountEl.value).trim();
      const cur = curRaw === '' ? null : num(curRaw);
      const d = cur === null ? 0 : cur - num(rr.amount);
      hint.innerHTML = `<span class="d-hint-ok">✓ ${esc(rr.person || '')} · ${esc(rr.status || '待提交')} · ${yuan(rr.amount)}</span>` +
        (cur !== null && Math.abs(d) > 0.005 ? ` <span class="d-hint-warn">（金额差 ${yuan(d)}）</span>` : '');
    };
    noEl.addEventListener('input', updateExpHint);
    amountEl.addEventListener('input', updateExpHint);
    updateExpHint();

    m.saveBtn.addEventListener('click', async () => {
      const val = (name) => {
        const el = q(name);
        return el ? String(el.value == null ? '' : el.value).trim() : '';
      };
      const summary = val('summary');
      const amountRaw = val('amount');
      const paySrc = val('pay_source') || '公司支付';
      if (!val('date')) return ui.toast('请选择费用日期', 'err');
      if (!summary) return ui.toast('请填写事项摘要', 'err');
      if (amountRaw === '' || !Number.isFinite(Number(amountRaw))) return ui.toast('请填写正确的金额', 'err');
      const isAdvance = paySrc === '员工垫付';
      const rowOut = {
        trip_id: val('trip_id') || null,
        date: val('date'),
        category: val('category') || '其他',
        summary,
        payee: val('payee') || null,
        amount: Number(amountRaw),
        pay_source: paySrc,
        advance_by: isAdvance ? val('advance_by') : '',
        reimb_no: isAdvance ? val('reimb_no') : '',
        evidence: val('evidence')
      };
      if (isEdit) {
        rowOut.id = e.id;
        if (e.created_by != null) rowOut.created_by = e.created_by;
      }
      await saveRow(m, m.saveBtn, 'expenses', rowOut, isEdit ? '支出已更新' : '支出已新增');
    });

    return m;
  }

  function openExpenseDetail(id) {
    const e = findExpense(id);
    if (!e) { ui.toast('记录不存在，可能已被删除', 'err'); return; }
    const lk = expenseLinkState(e);

    let linkHtml;
    if (lk.key === 'none') {
      linkHtml = `<div class="d-check-box"><b>报销单关联</b><div class="muted">这笔支出未填写报销单据号。${e.pay_source === '员工垫付' ? '员工垫付的支出建议补上单据号，方便对账。' : ''}</div></div>`;
    } else if (lk.key === 'missing') {
      linkHtml = `<div class="d-check-box bad">
        <b>报销单据号 ${esc(e.reimb_no)} 在报销登记里找不到</b>
        <div class="muted">可能是单据号填错，或这张报销单还没登记。</div>
        <button type="button" class="btn sm d-check-cta" data-mact="new-reimb">去登记这笔报销</button>
      </div>`;
    } else {
      const info = lk.info;
      const okk = lk.key === 'linked';
      linkHtml = `<div class="d-check-box ${okk ? 'ok' : 'bad'}">
        <b>关联报销单：${esc(info.person || '')} · ${esc(info.status || '待提交')} · ${yuan(info.amount)}</b>
        <div class="muted">${okk
          ? '✓ 金额与支出记录一致。'
          : '⚠ 与本支出金额 ' + yuan(e.amount) + ' 相差 ' + yuan(lk.diff) + '，请核对。'}</div>
        <div class="muted">报销单据号：${esc(e.reimb_no)}</div>
      </div>`;
    }

    const body = `
      <div class="d-detail-title">${esc(e.summary || '（未填写摘要）')}</div>
      <div class="d-detail-tags">
        <span class="tag ${e.pay_source === '员工垫付' ? 'amber' : 'gray'}">${esc(e.pay_source || '公司支付')}</span>
        <span class="tag gray">${esc(e.category || '其他')}</span>
        <span class="tag blue">${esc(yuan(e.amount))}</span>
        ${e.trip_id ? `<span class="tag gray">${esc(store.tripName(e.trip_id))}</span>` : ''}
      </div>
      <div class="d-detail-grid">
        ${detailItem('费用日期', fmtDate(e.date))}
        ${detailItem('所属团期', e.trip_id ? store.tripName(e.trip_id) : '（未归属团期）')}
        ${detailItem('费用类别', e.category)}
        ${detailItem('事项摘要', e.summary)}
        ${detailItem('收款方', e.payee)}
        ${detailItem('金额', yuan(e.amount))}
        ${detailItem('支付来源', e.pay_source)}
        ${detailItem('垫付人', e.advance_by)}
        ${detailItem('报销单据号', e.reimb_no)}
      </div>
      ${linkHtml}
      ${e.evidence ? `<div class="d-detail-item full"><span>凭证备注</span><div>${esc(e.evidence)}</div></div>` : ''}
    `;

    const m = ui.modal(
      `<div class="modal-head"><h3>支出详情</h3><button type="button" class="icon-btn" data-close title="关闭">✕</button></div>` +
      `<div class="modal-body">${body}</div>` +
      `<div class="modal-foot">` +
      `<button type="button" class="btn ghost" data-mact="del">删除</button>` +
      `<button type="button" class="btn ghost" data-close>关闭</button>` +
      `<button type="button" class="btn primary" data-mact="edit">编辑</button>` +
      `</div>`,
      { wide: true }
    );

    m.el.querySelector('[data-mact="edit"]').addEventListener('click', () => { m.close(); openExpenseForm(e); });
    m.el.querySelector('[data-mact="del"]').addEventListener('click', () => { m.close(); deleteExpense(e.id); });
    const nr = m.el.querySelector('[data-mact="new-reimb"]');
    if (nr) {
      nr.addEventListener('click', () => {
        m.close();
        newReimbFromExpense(e);
      });
    }
  }

  function newReimbFromExpense(e) {
    openReimbForm({
      apply_date: today(),
      person: e.advance_by || '',
      dept: '',
      trip_id: e.trip_id || '',
      expense_date: e.date,
      category: mapExpenseCategoryToReimb(e.category),
      summary: e.summary || '',
      amount: e.amount,
      pay_method: '个人垫付',
      invoice_type: '',
      invoice_no: e.reimb_no || '',
      approver: '',
      status: '待提交',
      pay_date: '',
      evidence_url: '',
      note: e.evidence || ''
    });
  }

  /* =============================================================
   * 13. 收款转款：新增 / 编辑
   * ============================================================= */
  function findIncome(id) {
    return rowsOf('incomes').find((i) => i.id === id) || null;
  }

  function openIncomeForm(row) {
    const it = row || {};
    const isEdit = !!it.id;
    const defTrip = isEdit
      ? (it.trip_id || '')
      : (state.income.trip && state.income.trip !== '__none__' ? state.income.trip : '');
    const acctList = `<datalist id="d-accounts">${accountList().map((a) => `<option value="${esc(a)}"></option>`).join('')}</datalist>`;

    const body = `<div class="form-grid">
      ${field('日期', inputHtml('date', fmtDate(it.date) || today(), { type: 'date' }), { req: true })}
      ${field('款项类型', selectHtml('kind', OPTIONS.incomeKind, it.kind || '客户收款'), { req: true })}
      ${field('所属团期', tripFormOptions(defTrip))}
      ${field('账户', inputHtml('account', it.account || '', { placeholder: '微信 / 银行卡 / 现金…', list: 'd-accounts' }))}
      ${field('客户 / 转款方', inputHtml('counterparty', it.counterparty || '', { placeholder: '如：张女士（2人）' }), { full: false })}
      ${field('金额（元）', inputHtml('amount', it.amount == null ? '' : it.amount, { type: 'number', step: '0.01', placeholder: '转出 / 退款填负数' }), { req: true })}
      ${field('凭证号', inputHtml('voucher_no', it.voucher_no || '', { placeholder: '如：微信转账单号' }))}
      ${field('备注', textareaHtml('note', it.note || '', '补充说明…'), { full: true })}
    </div>${acctList}`;

    const m = formModal({ title: isEdit ? '编辑收款流水' : '新增收款流水', body, saveText: isEdit ? '保存修改' : '保存' });
    const q = (name) => m.el.querySelector('[name="' + name + '"]');

    m.saveBtn.addEventListener('click', async () => {
      const val = (name) => {
        const el = q(name);
        return el ? String(el.value == null ? '' : el.value).trim() : '';
      };
      const amountRaw = val('amount');
      if (!val('date')) return ui.toast('请选择日期', 'err');
      if (amountRaw === '' || !Number.isFinite(Number(amountRaw))) return ui.toast('请填写正确的金额', 'err');
      const rowOut = {
        trip_id: val('trip_id') || null,
        date: val('date'),
        kind: val('kind') || '客户收款',
        counterparty: val('counterparty') || null,
        amount: Number(amountRaw),
        account: val('account') || null,
        voucher_no: val('voucher_no') || null,
        note: val('note')
      };
      if (isEdit) {
        rowOut.id = it.id;
        if (it.created_by != null) rowOut.created_by = it.created_by;
      }
      await saveRow(m, m.saveBtn, 'incomes', rowOut, isEdit ? '流水已更新' : '流水已新增');
    });

    return m;
  }

  /* =============================================================
   * 14. 团期：新增 / 编辑
   * ============================================================= */
  function findTrip(id) {
    return rowsOf('trips').find((t) => t.id === id) || null;
  }

  function openTripForm(row) {
    const t = row || {};
    const isEdit = !!t.id;
    const body = `<div class="form-grid">
      ${field('团期名称', inputHtml('name', t.name || '', { placeholder: '如：喇叭河一日游 11.21' }), { req: true, full: true })}
      ${field('开始日期', inputHtml('start_date', fmtDate(t.start_date), { type: 'date' }))}
      ${field('结束日期', inputHtml('end_date', fmtDate(t.end_date), { type: 'date' }))}
      ${field('经办人', inputHtml('manager', t.manager || '', { placeholder: '如：吴沛憶 Wendy' }))}
      ${field('备注', textareaHtml('note', t.note || '', '团期说明、集合地点、人数等…'), { full: true })}
      <div class="field full d-check-field"><span>状态</span>
        <label class="check-row d-check">
          <input type="checkbox" name="archived" ${t.archived ? 'checked' : ''}>
          <span>已归档（归档后默认不在团期列表显示）</span>
        </label>
      </div>
    </div>`;

    const m = formModal({ title: isEdit ? '编辑团期' : '新建团期', body, saveText: isEdit ? '保存修改' : '创建团期' });
    const q = (name) => m.el.querySelector('[name="' + name + '"]');

    m.saveBtn.addEventListener('click', async () => {
      const val = (name) => {
        const el = q(name);
        return el ? String(el.value == null ? '' : el.value).trim() : '';
      };
      const name = val('name');
      if (!name) return ui.toast('请填写团期名称', 'err');
      const start = val('start_date');
      const end = val('end_date');
      if (start && end && end < start) return ui.toast('结束日期不能早于开始日期', 'err');
      const archEl = q('archived');
      const rowOut = {
        name,
        start_date: start || null,
        end_date: end || null,
        manager: val('manager') || null,
        note: val('note'),
        archived: !!(archEl && archEl.checked)
      };
      if (isEdit) {
        rowOut.id = t.id;
        if (t.created_by != null) rowOut.created_by = t.created_by;
      }
      await saveRow(m, m.saveBtn, 'trips', rowOut, isEdit ? '团期已更新' : '团期已创建');
    });

    return m;
  }

  /* =============================================================
   * 15. 删除 / 状态流转 / 归档
   * ============================================================= */
  function closeMenu() {
    if (curMenu) {
      curMenu.remove();
      curMenu = null;
    }
  }

  function openStatusMenu(anchor, id, afterChange) {
    closeMenu();
    const r = findReimb(id);
    if (!r) { ui.toast('记录不存在，可能已被删除', 'err'); return; }
    const cur = r.status || '待提交';
    const menu = document.createElement('div');
    menu.className = 'd-menu';
    menu.style.visibility = 'hidden';
    menu.innerHTML = '<div class="d-menu-head">修改审批状态</div>' +
      (OPTIONS.reimbStatus || []).map((s) =>
        `<button type="button" data-status="${esc(s)}" class="${s === cur ? 'on' : ''}"><span class="d-dot"></span>${esc(s)}</button>`
      ).join('');
    document.body.appendChild(menu);

    const rect = anchor && anchor.getBoundingClientRect
      ? anchor.getBoundingClientRect()
      : { left: 24, top: 120, bottom: 150 };
    const mw = menu.offsetWidth;
    const mh = menu.offsetHeight;
    let left = Math.min(rect.left, window.innerWidth - mw - 12);
    let top = rect.bottom + 6;
    if (top + mh > window.innerHeight - 12) top = Math.max(12, rect.top - mh - 6);
    menu.style.left = Math.max(12, left) + 'px';
    menu.style.top = Math.max(12, top) + 'px';
    menu.style.visibility = '';
    curMenu = menu;

    menu.addEventListener('click', async (ev) => {
      const btn = ev.target.closest('button[data-status]');
      if (!btn) return;
      const next = btn.getAttribute('data-status');
      closeMenu();
      if (next === cur) return;
      try {
        const updated = Object.assign({}, r, { status: next });
        if (next === '已报销' && !updated.pay_date) updated.pay_date = today();
        await persistTable('reimbursements', updated);
        ui.toast('状态已改为「' + next + '」');
        if (afterChange) afterChange();
        refreshView();
      } catch (e) {
        ui.toast((e && e.message) || '状态修改失败', 'err');
      }
    });
  }

  function deleteReimb(id) {
    const r = findReimb(id);
    if (!r) return;
    const label = r.summary || r.person || '这张报销单';
    ui.confirm(`确定删除报销单「${label}」吗？删除后不可恢复。`, async () => {
      try {
        await store.remove('reimbursements', id);
        ui.toast('报销单已删除');
        refreshView();
      } catch (e) {
        ui.toast((e && e.message) || '删除失败', 'err');
      }
    }, '删除');
  }

  function deleteExpense(id) {
    const e = findExpense(id);
    if (!e) return;
    ui.confirm(`确定删除支出「${e.summary || e.category || ''}」（${yuan(e.amount)}）吗？`, async () => {
      try {
        await store.remove('expenses', id);
        ui.toast('支出已删除');
        refreshView();
      } catch (err) {
        ui.toast((err && err.message) || '删除失败', 'err');
      }
    }, '删除');
  }

  function deleteIncome(id) {
    const it = findIncome(id);
    if (!it) return;
    ui.confirm(`确定删除这笔「${it.kind || '收款'}」流水（${yuan(it.amount)}）吗？`, async () => {
      try {
        await store.remove('incomes', id);
        ui.toast('流水已删除');
        refreshView();
      } catch (err) {
        ui.toast((err && err.message) || '删除失败', 'err');
      }
    }, '删除');
  }

  function deleteTrip(id) {
    const t = findTrip(id);
    if (!t) return;
    const incN = rowsOf('incomes').filter((x) => x.trip_id === id).length;
    const expN = rowsOf('expenses').filter((x) => x.trip_id === id).length;
    const reN = rowsOf('reimbursements').filter((x) => x.trip_id === id).length;
    const used = incN + expN + reN;
    const msg = used > 0
      ? `团期「${t.name || '未命名'}」下还有 ${incN} 笔收款、${expN} 笔支出、${reN} 张报销单，确定删除吗？删除后这些记录会失去团期归属（云端模式下收款/支出会一并删除），建议先处理或归档。`
      : `确定删除团期「${t.name || '未命名'}」吗？删除后不可恢复。`;
    ui.confirm(msg, async () => {
      try {
        await store.remove('trips', id);
        ui.toast('团期已删除');
        refreshView();
      } catch (e) {
        ui.toast((e && e.message) || '删除失败', 'err');
      }
    }, '删除');
  }

  async function toggleArchive(id) {
    const t = findTrip(id);
    if (!t) return;
    try {
      await persistTable('trips', Object.assign({}, t, { archived: !t.archived }));
      ui.toast(t.archived ? '已取消归档' : '团期已归档');
      refreshView();
    } catch (e) {
      ui.toast((e && e.message) || '操作失败', 'err');
    }
  }

  /* =============================================================
   * 16. CSV 导出（导出当前筛选结果）
   * ============================================================= */
  function exportReimb() {
    const rows = filteredReimb();
    if (!rows.length) { ui.toast('当前筛选没有数据可导出', 'err'); return; }
    const headers = [
      { label: '申请日期', key: 'apply_date' },
      { label: '报销人', key: 'person' },
      { label: '部门', key: 'dept' },
      { label: '团期', get: (r) => (r.trip_id ? store.tripName(r.trip_id) : '未归属') },
      { label: '费用日期', key: 'expense_date' },
      { label: '费用类别', key: 'category' },
      { label: '事由', key: 'summary' },
      { label: '金额', key: 'amount' },
      { label: '支付方式', key: 'pay_method' },
      { label: '票据类型', key: 'invoice_type' },
      { label: '单据号', key: 'invoice_no' },
      { label: '审批人', key: 'approver' },
      { label: '状态', get: (r) => r.status || '待提交' },
      { label: '付款日期', key: 'pay_date' },
      { label: '备注', key: 'note' }
    ];
    MQ.exporter.csv(rows, headers, '报销登记-' + today() + '.csv');
    ui.toast('已导出 ' + rows.length + ' 条');
  }

  function exportExpense() {
    const rows = filteredExpense();
    if (!rows.length) { ui.toast('当前筛选没有数据可导出', 'err'); return; }
    const headers = [
      { label: '费用日期', key: 'date' },
      { label: '团期', get: (e) => (e.trip_id ? store.tripName(e.trip_id) : '未归属') },
      { label: '费用类别', key: 'category' },
      { label: '事项摘要', key: 'summary' },
      { label: '收款方', key: 'payee' },
      { label: '金额', key: 'amount' },
      { label: '支付来源', key: 'pay_source' },
      { label: '垫付人', key: 'advance_by' },
      { label: '报销单据号', key: 'reimb_no' },
      {
        label: '关联报销单状态',
        get: (e) => {
          const lk = expenseLinkState(e);
          if (lk.key === 'none') return '';
          if (lk.key === 'missing') return '未关联';
          if (lk.key === 'diff') return (lk.info.status || '待提交') + '（金额差 ' + yuan(lk.diff) + '）';
          return lk.info.status || '待提交';
        }
      },
      { label: '凭证备注', key: 'evidence' }
    ];
    MQ.exporter.csv(rows, headers, '支出明细-' + today() + '.csv');
    ui.toast('已导出 ' + rows.length + ' 条');
  }

  function exportIncome() {
    const rows = filteredIncome();
    if (!rows.length) { ui.toast('当前筛选没有数据可导出', 'err'); return; }
    const headers = [
      { label: '日期', key: 'date' },
      { label: '团期', get: (i) => (i.trip_id ? store.tripName(i.trip_id) : '未归属') },
      { label: '款项类型', key: 'kind' },
      { label: '客户/转款方', key: 'counterparty' },
      { label: '金额', key: 'amount' },
      { label: '账户', key: 'account' },
      { label: '凭证号', key: 'voucher_no' },
      { label: '备注', key: 'note' }
    ];
    MQ.exporter.csv(rows, headers, '收款转款-' + today() + '.csv');
    ui.toast('已导出 ' + rows.length + ' 条');
  }

  /* =============================================================
   * 17. 事件处理（事件委托在 #viewRoot 上，只绑定一次）
   * ============================================================= */
  function handleAction(root, act, el) {
    const id = el.getAttribute('data-id');
    switch (act) {
      /* 通用 */
      case 'sort': {
        const page = el.getAttribute('data-page');
        const key = el.getAttribute('data-key');
        const s = state[page];
        if (!s || !key) return;
        if (s.sortKey === key) s.sortDir = s.sortDir === 'asc' ? 'desc' : 'asc';
        else { s.sortKey = key; s.sortDir = 'desc'; }
        reRenderTable(root, page);
        return;
      }
      case 'reset':
        resetFilters(el.getAttribute('data-page'));
        return;

      /* 总览 */
      case 'ov-new-trip': openTripForm(null); return;
      case 'ov-trips': switchTab('trips'); return;
      case 'ov-reimb': switchTab('reimb'); return;
      case 'ov-expense': switchTab('expense'); return;
      case 'ov-anomaly': goTab('expense', { link: 'missing' }); return;
      case 'ov-reimb-status': goTab('reimb', { status: el.getAttribute('data-status') || '' }); return;
      case 'ov-trip-open':
        goTab('expense', { trip: id || '', link: '', q: '' });
        return;

      /* 报销 */
      case 'reimb-new': openReimbForm(null); return;
      case 'reimb-export': exportReimb(); return;
      case 'reimb-edit': {
        const r = findReimb(id);
        if (r) openReimbForm(r); else ui.toast('记录不存在，可能已被删除', 'err');
        return;
      }
      case 'reimb-del': deleteReimb(id); return;
      case 'reimb-status': openStatusMenu(el, id); return;

      /* 支出 */
      case 'expense-new': openExpenseForm(null); return;
      case 'expense-export': exportExpense(); return;
      case 'expense-edit': {
        const e = findExpense(id);
        if (e) openExpenseForm(e); else ui.toast('记录不存在，可能已被删除', 'err');
        return;
      }
      case 'expense-del': deleteExpense(id); return;

      /* 收款 */
      case 'income-new': openIncomeForm(null); return;
      case 'income-export': exportIncome(); return;
      case 'income-edit': {
        const it = findIncome(id);
        if (it) openIncomeForm(it); else ui.toast('记录不存在，可能已被删除', 'err');
        return;
      }
      case 'income-del': deleteIncome(id); return;

      /* 团期 */
      case 'trip-new': openTripForm(null); return;
      case 'trip-edit': {
        const t = findTrip(id);
        if (t) openTripForm(t); else ui.toast('记录不存在，可能已被删除', 'err');
        return;
      }
      case 'trip-del': deleteTrip(id); return;
      case 'trip-archive': toggleArchive(id); return;
      case 'trip-expense': goTab('expense', { trip: id || '', link: '', q: '' }); return;
      case 'trip-income': goTab('income', { trip: id || '', q: '' }); return;
      case 'trips-show-archived': state.trips.showArchived = true; refreshView(); return;

      default:
        return;
    }
  }

  function onClick(root, ev) {
    const target = ev.target;
    if (!target || !target.closest) return;

    /* 1) 所有带 data-act 的按钮 / 表头 */
    const actEl = target.closest('[data-act]');
    if (actEl && root.contains(actEl)) {
      handleAction(root, actEl.getAttribute('data-act'), actEl);
      return;
    }

    /* 2) 行点击 → 详情弹窗 */
    const tr = target.closest('tr[data-row]');
    if (tr && root.contains(tr)) {
      const open = tr.getAttribute('data-open');
      if (open === 'reimb') openReimbDetail(tr.getAttribute('data-row'));
      else if (open === 'expense') openExpenseDetail(tr.getAttribute('data-row'));
    }
  }

  function onChange(root, ev) {
    const target = ev.target;
    if (!target || !target.matches) return;

    /* 团期页：显示已归档 */
    if (target.matches('input[data-toggle]')) {
      const key = target.getAttribute('data-toggle');
      if (key === 'showArchived') state.trips.showArchived = !!target.checked;
      refreshView();
      return;
    }

    /* 工具栏筛选下拉 */
    if (target.matches('select[data-filter]')) {
      const page = target.getAttribute('data-page');
      const field = target.getAttribute('data-filter');
      if (state[page] && Object.prototype.hasOwnProperty.call(state[page], field)) {
        state[page][field] = target.value;
        refreshView();
      }
    }
  }

  function onInput(root, ev) {
    const target = ev.target;
    if (!target || !target.matches || !target.matches('input[data-search]')) return;
    const page = target.getAttribute('data-page');
    if (!state[page]) return;
    state[page].q = target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      if (currentTab !== page) return;
      if (page === 'trips') {
        /* 团期页是卡片列表，整体重绘后恢复输入焦点 */
        refreshView();
        const box = document.getElementById('viewRoot');
        const inp = box && box.querySelector('input[data-search="trips"]');
        if (inp) {
          inp.focus();
          try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) { /* ignore */ }
        }
      } else {
        reRenderTable(document.getElementById('viewRoot'), page);
      }
    }, 170);
  }

  function bindRoot(root) {
    root.onclick = (ev) => onClick(root, ev);
    root.onchange = (ev) => onChange(root, ev);
    root.oninput = (ev) => onInput(root, ev);
  }

  function ensureDocListeners() {
    if (docBound) return;
    docBound = true;
    /* 点击空白处关闭状态菜单（capture：先关旧菜单，再让按钮打开新菜单） */
    document.addEventListener('click', (ev) => {
      if (!curMenu) return;
      if (curMenu.contains(ev.target)) return;
      closeMenu();
    }, true);
    window.addEventListener('resize', closeMenu);
    window.addEventListener('scroll', closeMenu, true);
  }

  /* =============================================================
   * 18. 挂载入口
   * ============================================================= */
  function mount(root, tab) {
    injectStyle();
    ensureDocListeners();
    currentTab = (tab && ['overview', 'reimb', 'expense', 'income', 'trips'].indexOf(tab) >= 0) ? tab : 'overview';

    /* 数据尚未就绪 → 加载态 */
    if (!store.data || !Array.isArray(store.data.trips)) {
      root.innerHTML = loadingHtml('正在加载数据…');
      bindRoot(root);
      return;
    }

    let html;
    try {
      switch (currentTab) {
        case 'reimb': html = pageReimb(); break;
        case 'expense': html = pageExpense(); break;
        case 'income': html = pageIncome(); break;
        case 'trips': html = pageTrips(); break;
        default: html = pageOverview();
      }
    } catch (e) {
      console.error('[desktop] 渲染失败', e);
      html = `<div class="card"><div class="empty"><div class="big">⚠️</div><b>页面渲染出错</b>
        <p class="muted">${esc(e && e.message)}</p>
        <button type="button" class="btn sm" onclick="location.reload()">刷新页面</button></div></div>`;
    }

    root.innerHTML = html;
    bindRoot(root);
    closeMenu();
  }

  /* =============================================================
   * 19. 对外暴露
   * ============================================================= */
  window.MQ = window.MQ || {};
  window.MQ.desktop = { mount };
})();
