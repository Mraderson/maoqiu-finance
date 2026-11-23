/* =============================================================
 * 毛球财务系统 · 手机端视图
 * -------------------------------------------------------------
 * 入口：MQ.mobile.mount(root, tab)
 *   tab: home | new | mine | stats
 *
 * 设计原则：
 *   - 手机端以「报账」为核心：一屏尽量填完，必填只有 报销人/事由/金额
 *   - 只调用公共层（MQ.store / MQ.util / MQ.ui / MQ.api），不重复实现
 *   - 所有拼进 innerHTML 的数据一律 MQ.util.esc() 转义
 *   - 手机端专属样式在首次挂载时注入 <head>，class 统一 m- 前缀
 * ============================================================= */
(function () {
  'use strict';

  /* =========================================================
   * 0. 依赖与常量
   * ======================================================= */
  var MQ = window.MQ || {};
  var U = MQ.util || {};
  var store = MQ.store;
  var ui = MQ.ui;
  var API = MQ.api || {};

  var O = MQ.OPTIONS || {};
  var STATUS_TONE = MQ.STATUS_TONE || {};

  var LS_PERSON = 'mq_last_person';
  var LS_DEPT = 'mq_last_dept';

  // 底部导航高度（配合 style.css 的 .bottom-tabs：约 56px + 安全区）
  var NAV_H = 58;

  var TABS = ['home', 'new', 'mine', 'stats'];

  /* =========================================================
   * 1. 基础工具
   * ======================================================= */
  function esc(s) {
    if (typeof U.esc === 'function') return U.esc(s);
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtMoney(n) {
    if (typeof U.fmtMoney === 'function') return U.fmtMoney(n);
    return Number(n || 0).toFixed(2);
  }
  function fmtDate(s) {
    if (!s) return '';
    return String(s).slice(0, 10);
  }
  function money(n) { return '¥' + fmtMoney(n); }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function thisMonth() { return today().slice(0, 7); }
  function rowMonth(r) { return String((r && (r.apply_date || r.created_at)) || '').slice(0, 7); }
  function monthLabel() {
    var d = new Date();
    return d.getFullYear() + ' 年 ' + (d.getMonth() + 1) + ' 月';
  }
  function dayLabel() {
    var d = new Date();
    var wd = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
    return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日 · ' + wd;
  }
  function greeting() {
    var h = new Date().getHours();
    if (h < 6) return '凌晨好，注意休息 🌙';
    if (h < 9) return '早上好，新的一天 ☀️';
    if (h < 12) return '上午好，来记一笔吧 🐾';
    if (h < 14) return '中午好，记得吃饭 🍚';
    if (h < 18) return '下午好，账目理一理 🐾';
    return '晚上好，今天辛苦了 🌙';
  }

  function lsGet(k) {
    try { return localStorage.getItem(k) || ''; } catch (e) { return ''; }
  }
  function lsSet(k, v) {
    try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { /* ignore */ }
  }

  function opt(key) {
    var list = O[key];
    return Array.isArray(list) ? list : [];
  }
  function tone(status) { return STATUS_TONE[status] || 'gray'; }
  function statusOf(r) { return (r && r.status) || '待提交'; }
  function rowPerson(r) { return String((r && r.person) || '').trim(); }
  function sumAmount(list) {
    return (list || []).reduce(function (a, x) { return a + Number(x.amount || 0); }, 0);
  }
  function parseAmount(v) {
    var s = String(v == null ? '' : v).replace(/[\s,，¥￥]/g, '');
    if (!s) return null;
    if (!/^-?\d+(\.\d{1,2})?$/.test(s)) {
      var n = Number(s);
      return isFinite(n) ? Math.round(n * 100) / 100 : null;
    }
    var num = Number(s);
    return isFinite(num) ? Math.round(num * 100) / 100 : null;
  }

  /* =========================================================
   * 2. 模块状态
   * ======================================================= */
  var state = {
    root: null,
    tab: 'home',
    dirty: false,        // 报账表单是否已填写
    saving: false,
    uploading: false,
    form: null,          // 报账表单临时数据（凭证 URL 等）
    newMode: 'form',     // form | success
    lastSubmitted: null,
    mine: {
      person: null,      // null = 还没初始化；'全部' = 全部报销人
      status: '全部'
    }
  };

  /* =========================================================
   * 3. 数据读取辅助
   * ======================================================= */
  function data() {
    return (store && store.data) || { trips: [], incomes: [], expenses: [], reimbursements: [] };
  }
  function reimbs() { return (data().reimbursements || []).slice(); }
  function trips() { return (data().trips || []).slice(); }

  function hasData() {
    return !!(store && store.data && Array.isArray(store.data.reimbursements));
  }

  /** 现有报销人（按累计金额倒序） */
  function personList() {
    var map = {};
    reimbs().forEach(function (r) {
      var p = rowPerson(r);
      if (!p) return;
      map[p] = (map[p] || 0) + Number(r.amount || 0);
    });
    return Object.keys(map).sort(function (a, b) { return map[b] - map[a]; });
  }
  /** 输入推荐：已有报销人 + 上次填过的人 */
  function personSuggestions() {
    var list = personList();
    var last = lsGet(LS_PERSON);
    if (last && list.indexOf(last) < 0) list.unshift(last);
    return list;
  }
  /** 「我」= 上次填过的报销人，没有就取报销金额最高的人 */
  function me() {
    var last = lsGet(LS_PERSON);
    if (last) return last;
    var list = personList();
    return list.length ? list[0] : '';
  }
  /** 我的报销 / 统计页的筛选人，'全部' 表示不过滤 */
  function resolvePerson() {
    if (state.mine.person == null) state.mine.person = me() || '全部';
    return state.mine.person;
  }

  function sortReimb(list) {
    return list.slice().sort(function (a, b) {
      var ka = String(a.apply_date || a.created_at || '');
      var kb = String(b.apply_date || b.created_at || '');
      if (ka !== kb) return kb.localeCompare(ka);
      var ca = String(a.created_at || '');
      var cb = String(b.created_at || '');
      return cb.localeCompare(ca);
    });
  }

  function tripLabel(r) {
    if (!r || !r.trip_id) return '未关联团期';
    return (store && store.tripName) ? store.tripName(r.trip_id) : '团期';
  }

  /** 当前团期：优先进行中 → 最近未开始 → 最近已结束 */
  function currentTrip() {
    var list = trips().filter(function (t) { return !t.archived; });
    if (!list.length) return null;
    var now = today();
    var running = list.filter(function (t) {
      return t.start_date && t.end_date && fmtDate(t.start_date) <= now && now <= fmtDate(t.end_date);
    })[0];
    if (running) return running;
    var future = list.filter(function (t) { return t.start_date && fmtDate(t.start_date) > now; })
      .sort(function (a, b) { return String(a.start_date).localeCompare(String(b.start_date)); });
    if (future.length) return future[0];
    return list.slice().sort(function (a, b) {
      return String(b.start_date || '').localeCompare(String(a.start_date || ''));
    })[0];
  }

  function tripView() {
    var tr = currentTrip();
    if (!tr) return null;
    var now = today();
    var start = fmtDate(tr.start_date);
    var end = fmtDate(tr.end_date);
    var label = '最近团期';
    var t = 'gray';
    if (start && end && start <= now && now <= end) { label = '进行中'; t = 'green'; }
    else if (start && start > now) { label = '即将开始'; t = 'blue'; }
    var parts = [];
    if (start || end) parts.push(start + (end ? ' ~ ' + end : ''));
    if (tr.manager) parts.push('经办 ' + tr.manager);
    return {
      name: tr.name || '未命名团期',
      meta: parts.join(' · ') || '未填写日期和经办人',
      label: label,
      tone: t
    };
  }

  /** 我的/指定人的报销概况 */
  function personStats(person) {
    var all = reimbs().filter(function (r) {
      return person === '全部' || !person || rowPerson(r) === person;
    });
    var month = thisMonth();
    var monthList = all.filter(function (r) { return rowMonth(r) === month; });
    var paid = all.filter(function (r) { return statusOf(r) === '已报销'; });
    return {
      totalCount: all.length,
      monthList: monthList,
      monthCount: monthList.length,
      monthSum: sumAmount(monthList),
      pending: all.filter(function (r) { return statusOf(r) === '待审批'; }).length,
      approving: all.filter(function (r) { return statusOf(r) === '审批中'; }).length,
      paidCount: paid.length,
      paidSum: sumAmount(paid)
    };
  }

  /* =========================================================
   * 4. 通用片段
   * ======================================================= */
  function tagHTML(status) {
    var s = status || '待提交';
    return '<span class="tag ' + tone(s) + '">' + esc(s) + '</span>';
  }
  function dlRow(k, v) {
    if (v == null || v === '') return '';
    return '<div class="m-dl-row"><span class="m-dl-k">' + esc(k) + '</span><span class="m-dl-v">' + esc(v) + '</span></div>';
  }
  function optionsHTML(list, current, emptyLabel) {
    var arr = list || [];
    var out = '';
    if (emptyLabel != null) out += '<option value="">' + esc(emptyLabel) + '</option>';
    out += arr.map(function (v) {
      var selected = String(v) === String(current == null ? '' : current) ? ' selected' : '';
      return '<option value="' + esc(v) + '"' + selected + '>' + esc(v) + '</option>';
    }).join('');
    return out;
  }
  function tripOptionsHTML(selected) {
    var list = trips().slice().sort(function (a, b) {
      return String(b.start_date || '').localeCompare(String(a.start_date || ''));
    });
    var out = '<option value="">不关联团期</option>';
    out += list.map(function (t) {
      var label = (t.name || '未命名团期');
      if (t.start_date) label += '（' + fmtDate(t.start_date) + '）';
      if (t.archived) label += ' · 已归档';
      var sel = String(t.id) === String(selected || '') ? ' selected' : '';
      return '<option value="' + esc(t.id) + '"' + sel + '>' + esc(label) + '</option>';
    }).join('');
    return out;
  }
  function emptyHTML(icon, title, sub, actionHTML) {
    return '<div class="empty">' +
      '<div class="big">' + esc(icon) + '</div>' +
      '<div>' + esc(title) + '</div>' +
      (sub ? '<div class="muted" style="margin-top:4px">' + esc(sub) + '</div>' : '') +
      (actionHTML ? '<div style="margin-top:14px">' + actionHTML + '</div>' : '') +
      '</div>';
  }
  /**
   * 用「属性赋值」方式绑定 #viewRoot 上的事件（onclick/oninput/...）。
   * 每次渲染都会覆盖旧处理器，避免同一元素反复 render 时监听器叠加，
   * 导致一次点击触发多次（例如同时弹出两个详情弹窗）。
   */
  function setRootHandlers(root, handlers) {
    if (!root) return;
    var map = {
      click: 'onclick',
      input: 'oninput',
      change: 'onchange',
      focusout: 'onfocusout',
      keydown: 'onkeydown'
    };
    Object.keys(map).forEach(function (type) {
      var fn = (handlers && handlers[type]) || null;
      try { root[map[type]] = fn; } catch (e) { /* ignore */ }
    });
  }

  function skeletonHTML() {
    return '<div class="m-page">' +
      '<div class="m-skel m-skel-hero"></div>' +
      '<div class="card">' +
      '<div class="m-skel m-skel-line" style="width:55%"></div>' +
      '<div class="m-skel m-skel-line"></div>' +
      '<div class="m-skel m-skel-line" style="width:75%;margin-bottom:0"></div>' +
      '</div>' +
      '<p class="muted" style="text-align:center;margin:8px 0">正在加载数据…</p>' +
      '</div>';
  }
  function errorHTML(msg) {
    return '<div class="card" style="margin-top:8px">' +
      '<h3 style="margin-top:0">页面出了点问题</h3>' +
      '<p class="muted">' + esc(msg || '未知错误') + '</p>' +
      '</div>';
  }

  /* =========================================================
   * 5. 首页 home
   * ======================================================= */
  function homeRowHTML(r) {
    return '<button type="button" class="m-row" data-act="detail" data-id="' + esc(r.id) + '">' +
      '<div class="m-row-main">' +
      '<div class="m-row-title">' + esc(r.summary || '（未填事由）') + '</div>' +
      '<div class="m-row-meta">' + tagHTML(statusOf(r)) +
      '<span>' + esc(fmtDate(r.apply_date)) + '</span>' +
      '<span>·</span><span>' + esc(tripLabel(r)) + '</span>' +
      '</div></div>' +
      '<div class="m-row-right"><div class="m-row-amount">' + money(r.amount) + '</div></div>' +
      '</button>';
  }

  function renderHome(root) {
    var person = me();
    var st = personStats(person);
    var tv = tripView();
    var demo = !!(API && typeof API.isDemo === 'function' && API.isDemo());
    var recent = sortReimb(reimbs().filter(function (r) {
      return !person || rowPerson(r) === person;
    })).slice(0, 5);

    var tripHTML;
    if (tv) {
      tripHTML = '<div class="m-trip">' +
        '<span class="tag ' + tv.tone + '">' + esc(tv.label) + '</span>' +
        '<div class="m-trip-main">' +
        '<div class="m-trip-name">' + esc(tv.name) + '</div>' +
        '<div class="m-trip-meta">' + esc(tv.meta) + '</div>' +
        '</div></div>';
    } else {
      tripHTML = '<div class="m-trip">' +
        '<span class="tag gray">暂无团期</span>' +
        '<div class="m-trip-main">' +
        '<div class="m-trip-name">还没有团期数据</div>' +
        '<div class="m-trip-meta">电脑端建好团期后，报销可以归属到团期</div>' +
        '</div></div>';
    }

    root.innerHTML =
      '<div class="m-page">' +
      '  <section class="m-hero">' +
      '    <div class="m-greet">' + esc(greeting()) + '</div>' +
      '    <div class="m-subline">' + esc(monthLabel()) + ' · ' + esc(dayLabel()) + '</div>' +
      tripHTML +
      '    <button type="button" class="m-cta" data-act="go-new">＋ 我要报账</button>' +
      '    <div class="m-cta-sub">拍张凭证，30 秒提交</div>' +
      '  </section>' +

      '  <section class="card">' +
      '    <div class="card-head">' +
      '      <h3>我的报销</h3>' +
      '      <button type="button" class="btn sm ghost" data-act="go-mine">全部 ›</button>' +
      '    </div>' +
      '    <div class="m-mini-row">' +
      '      <div class="m-mini"><div class="m-mini-label">本月报销</div>' +
      '        <div class="m-mini-value">' + money(st.monthSum) + '</div>' +
      '        <div class="m-mini-sub">' + st.monthCount + ' 笔</div></div>' +
      '      <div class="m-mini"><div class="m-mini-label">待审批</div>' +
      '        <div class="m-mini-value">' + st.pending + ' 条</div>' +
      '        <div class="m-mini-sub">审批中 ' + st.approving + ' 条</div></div>' +
      '      <div class="m-mini"><div class="m-mini-label">已报销</div>' +
      '        <div class="m-mini-value">' + money(st.paidSum) + '</div>' +
      '        <div class="m-mini-sub">' + st.paidCount + ' 笔</div></div>' +
      '    </div>' +
      '    <p class="muted" style="margin:10px 0 0;text-align:right">' +
      (person ? '报销人：' + esc(person) : '还没填过报销人') + '</p>' +
      '  </section>' +

      '  <section class="card">' +
      '    <div class="card-head">' +
      '      <h3>最近的报销</h3>' +
      '      <span class="muted">近 5 条</span>' +
      '    </div>' +
      (recent.length
        ? '<div class="m-list">' + recent.map(homeRowHTML).join('') + '</div>'
        : emptyHTML('🐾', '还没有你的报销记录', '点上面的「我要报账」来一笔',
          '<button type="button" class="btn primary sm" data-act="go-new">我要报账</button>')) +
      '  </section>' +

      (demo
        ? '  <div class="m-demo-tip">💡<span>当前是<b>本地演示模式</b>，数据只保存在这台设备，换手机看不到。正式使用请在电脑端配置好 Supabase。</span></div>'
        : '') +
      '</div>';

    setRootHandlers(root, {
      click: function (e) {
        var el = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
        if (!el || !root.contains(el)) return;
        var act = el.getAttribute('data-act');
        if (act === 'go-new') nav('new');
        else if (act === 'go-mine') nav('mine');
        else if (act === 'detail') openDetail(el.getAttribute('data-id'));
      }
    });
  }

  /* =========================================================
   * 6. 报账 new
   * ======================================================= */
  function newFormDefaults() {
    var trip = currentTrip();
    var lastDept = lsGet(LS_DEPT);
    var deptList = opt('dept');
    return {
      person: lsGet(LS_PERSON),
      dept: (lastDept && deptList.indexOf(lastDept) >= 0) ? lastDept : '',
      expense_date: today(),
      category: '其他',
      summary: '',
      amount: '',
      pay_method: '个人垫付',
      invoice_type: '无票',
      invoice_no: '',
      approver: '',
      note: '',
      trip_id: trip ? (trip.id || '') : '',
      evidence_url: ''
    };
  }
  function resetNewForm() {
    state.form = newFormDefaults();
    state.newMode = 'form';
    state.dirty = false;
    state.saving = false;
    state.uploading = false;
    state.lastSubmitted = null;
  }

  function evidenceHTML(url) {
    if (!url) {
      return '<div class="m-evidence-empty" title="还没有上传凭证">📎</div>';
    }
    return '<div class="m-evidence-thumb">' +
      '<img src="' + esc(url) + '" alt="凭证" data-act="ev-zoom" style="cursor:zoom-in">' +
      '<button type="button" class="rm" data-act="ev-rm" title="移除凭证" aria-label="移除凭证">✕</button>' +
      '</div>';
  }

  function formHTML(f) {
    var quickNote = '点一下自动选好类别，也可以自己填';
    var submitLabel = '提交报销';
    return '<div class="m-page m-page-new">' +
      '  <div class="m-form-head">' +
      '    <div><div class="m-form-title">记一笔报销</div>' +
      '      <div class="muted">必填只有 3 项，其余可以留空</div></div>' +
      '    ' + tagHTML('待审批') +
      '  </div>' +

      '  <div class="card">' +
      '    <div class="m-quick">' +
      '      <button type="button" class="m-quick-tag" data-act="quick" data-cat="交通费" data-tpl="打车/油费/过路费">🚕 交通费</button>' +
      '      <button type="button" class="m-quick-tag" data-act="quick" data-cat="餐费" data-tpl="用餐">🍜 餐费</button>' +
      '      <button type="button" class="m-quick-tag" data-act="quick" data-cat="住宿费" data-tpl="住宿">🏨 住宿费</button>' +
      '      <button type="button" class="m-quick-tag" data-act="quick" data-cat="采购费" data-tpl="采购物资">🛒 采购</button>' +
      '    </div>' +
      '    <p class="m-quick-note" id="m-quick-note">' + esc(quickNote) + '</p>' +

      '    <div class="m-pair">' +
      '      <label class="field"><span>报销人 <span class="req">*</span></span>' +
      '        <input id="m-person" type="text" value="' + esc(f.person) + '" placeholder="你的名字" list="m-person-list" autocomplete="name">' +
      '      </label>' +
      '      <label class="field"><span>部门</span>' +
      '        <select id="m-dept">' + optionsHTML(opt('dept'), f.dept, '不填') + '</select>' +
      '      </label>' +
      '    </div>' +
      '    <datalist id="m-person-list">' + personSuggestions().map(function (p) {
        return '<option value="' + esc(p) + '"></option>';
      }).join('') + '</datalist>' +
      '    <p class="muted m-today-line">申请日期：今天（' + esc(today()) + '）</p>' +

      '    <label class="field"><span>事由摘要 <span class="req">*</span></span>' +
      '      <input id="m-summary" type="text" value="' + esc(f.summary) + '" placeholder="例如：眉山—喇叭河 过路费+油费" maxlength="80">' +
      '    </label>' +

      '    <div class="field">' +
      '      <span>金额 <span class="req">*</span></span>' +
      '      <div class="m-amount-box">' +
      '        <span class="cur">¥</span>' +
      '        <input id="m-amount" type="text" inputmode="decimal" value="' + esc(f.amount) + '" placeholder="0.00" autocomplete="off">' +
      '      </div>' +
      '    </div>' +

      '    <div class="field">' +
      '      <span>凭证（可选，拍照更快）</span>' +
      '      <div class="m-evidence">' +
      '        <div id="m-evidence">' + evidenceHTML(f.evidence_url) + '</div>' +
      '        <div class="m-evidence-side">' +
      '          <button type="button" class="btn sm" id="m-ev-btn" data-act="ev-pick">📷 拍照 / 选图</button>' +
      '          <div class="m-evidence-tip">票据、付款截图都可以，上传后自动保存</div>' +
      '        </div>' +
      '        <input type="file" id="m-ev-file" accept="image/*" hidden>' +
      '      </div>' +
      '    </div>' +

      '    <details class="m-more" id="m-more">' +
      '      <summary>更多信息（可选）</summary>' +
      '      <div class="m-more-body">' +
      '        <div class="m-pair">' +
      '          <label class="field"><span>费用日期</span><input id="m-exp-date" type="date" value="' + esc(f.expense_date) + '"></label>' +
      '          <label class="field"><span>费用类别</span><select id="m-category">' + optionsHTML(opt('reimbCategory'), f.category) + '</select></label>' +
      '        </div>' +
      '        <label class="field"><span>所属团期</span><select id="m-trip">' + tripOptionsHTML(f.trip_id) + '</select></label>' +
      '        <div class="m-pair">' +
      '          <label class="field"><span>票据类型</span><select id="m-inv-type">' + optionsHTML(opt('invoiceType'), f.invoice_type) + '</select></label>' +
      '          <label class="field"><span>发票 / 单据号</span><input id="m-inv-no" type="text" value="' + esc(f.invoice_no) + '" placeholder="选填，财务对账用"></label>' +
      '        </div>' +
      '        <div class="m-pair">' +
      '          <label class="field"><span>支付方式</span><select id="m-pay-method">' + optionsHTML(opt('payMethod'), f.pay_method) + '</select></label>' +
      '          <label class="field"><span>审批人</span><input id="m-approver" type="text" value="' + esc(f.approver) + '" placeholder="选填"></label>' +
      '        </div>' +
      '        <label class="field" style="margin-bottom:0"><span>备注</span><input id="m-note" type="text" value="' + esc(f.note) + '" placeholder="其他需要说明的"></label>' +
      '      </div>' +
      '    </details>' +
      '  </div>' +

      '  <p class="m-form-tip muted">提交后状态为「待审批」，可在「我的」里查看进度。</p>' +
      '  <div class="m-submitbar">' +
      '    <button type="button" class="btn primary block" id="m-submit" data-act="submit">' + esc(submitLabel) + ' <span id="m-submit-amt"></span></button>' +
      '  </div>' +
      '</div>';
  }

  function successHTML(s) {
    var cat = (s && s.category) || '其他';
    return '<div class="m-page">' +
      '  <section class="card m-success">' +
      '    <div class="m-success-icon">✅</div>' +
      '    <h2>提交成功</h2>' +
      '    <p class="muted" style="margin:0">已提交给审批人，可以在「我的」里看进度</p>' +
      '    <div class="m-success-amount">' + money(s ? s.amount : 0) + '</div>' +
      '    <div class="m-success-meta">' + esc(cat) + ' · ' + esc(fmtDate(s && s.apply_date)) +
      ' · ' + esc((s && s.person) || '') + ' · 待审批</div>' +
      '    <div class="m-success-actions">' +
      '      <button type="button" class="btn primary block" data-act="go-mine">查看我的报销</button>' +
      '      <button type="button" class="btn block" data-act="again">再报一笔</button>' +
      '      <button type="button" class="btn ghost block" data-act="go-home">回到首页</button>' +
      '    </div>' +
      '  </section>' +
      '</div>';
  }

  /** 更新底部提交按钮上的金额提示 */
  function updateSubmitAmount(root) {
    var input = root.querySelector('#m-amount');
    var label = root.querySelector('#m-submit-amt');
    if (!input || !label) return;
    var n = parseAmount(input.value);
    label.textContent = (n !== null && n > 0) ? '· ' + money(n) : '';
  }

  function focusField(root, sel) {
    var el = root.querySelector(sel);
    if (!el) return;
    try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) { /* ignore */ } }
    if (el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function readNewForm(root) {
    function v(id) {
      var el = root.querySelector('#' + id);
      return el ? String(el.value || '').trim() : '';
    }
    return {
      person: v('m-person'),
      dept: v('m-dept'),
      summary: v('m-summary'),
      amountRaw: v('m-amount'),
      expense_date: v('m-exp-date'),
      category: v('m-category'),
      trip_id: v('m-trip'),
      invoice_type: v('m-inv-type'),
      invoice_no: v('m-inv-no'),
      pay_method: v('m-pay-method'),
      approver: v('m-approver'),
      note: v('m-note')
    };
  }

  function updateEvidenceBox(root) {
    var box = root.querySelector('#m-evidence');
    if (box) box.innerHTML = evidenceHTML(state.form ? state.form.evidence_url : '');
  }

  async function uploadEvidence(root, file) {
    if (!file) return;
    if (!/^image\//.test(file.type || '')) {
      ui.toast('请选择图片文件', 'err');
      return;
    }
    if (!API || typeof API.uploadReceipt !== 'function') {
      ui.toast('当前环境不支持上传', 'err');
      return;
    }
    if (state.uploading) return;
    state.uploading = true;
    var btn = root.querySelector('#m-ev-btn');
    var oldText = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = '上传中…'; }
    try {
      var url = await API.uploadReceipt(file);
      if (!url) throw new Error('上传失败');
      if (!state.form) state.form = newFormDefaults();
      state.form.evidence_url = url;
      state.dirty = true;
      updateEvidenceBox(root);
      ui.toast('凭证已上传', 'ok');
    } catch (err) {
      ui.toast((err && err.message) || '上传失败，请重试', 'err');
    } finally {
      state.uploading = false;
      if (btn) { btn.disabled = false; btn.textContent = oldText || '📷 拍照 / 选图'; }
      var input = root.querySelector('#m-ev-file');
      if (input) input.value = '';
    }
  }

  async function submitNew(root) {
    if (state.saving || state.uploading) {
      if (state.uploading) ui.toast('凭证正在上传，请稍候', 'err');
      return;
    }
    var f = readNewForm(root);
    if (!f.person) { ui.toast('请填写报销人', 'err'); focusField(root, '#m-person'); return; }
    if (!f.summary) { ui.toast('请填写事由摘要', 'err'); focusField(root, '#m-summary'); return; }
    var amt = parseAmount(f.amountRaw);
    if (amt === null || !(amt > 0)) { ui.toast('请填写正确的金额', 'err'); focusField(root, '#m-amount'); return; }

    state.saving = true;
    var btn = root.querySelector('#m-submit');
    if (btn) { btn.disabled = true; btn.textContent = '提交中…'; }

    try {
      var row = {
        trip_id: f.trip_id || null,
        apply_date: today(),
        person: f.person,
        dept: f.dept || null,
        expense_date: f.expense_date || today(),
        category: f.category || '其他',
        summary: f.summary,
        amount: amt,
        pay_method: f.pay_method || '个人垫付',
        invoice_type: f.invoice_type || null,
        invoice_no: f.invoice_no || null,
        evidence_url: (state.form && state.form.evidence_url) || null,
        approver: f.approver || null,
        status: '待审批',
        pay_date: null,
        note: f.note || null
      };
      await store.upsert('reimbursements', row);

      lsSet(LS_PERSON, f.person);
      lsSet(LS_DEPT, f.dept || '');
      state.mine.person = f.person;
      state.dirty = false;
      state.newMode = 'success';
      state.lastSubmitted = {
        person: f.person,
        summary: f.summary,
        category: f.category || '其他',
        amount: amt,
        apply_date: row.apply_date,
        trip_id: row.trip_id
      };

      // 演示模式下新增行返回不带 id，重新拉一次保证内存数据完整
      if (API && typeof API.isDemo === 'function' && API.isDemo()) {
        try { await store.load(); } catch (e) { /* 忽略刷新失败 */ }
      }
      render();
      ui.toast('提交成功，等待审批', 'ok');
    } catch (err) {
      ui.toast((err && err.message) || '提交失败，请重试', 'err');
      var btn2 = root.querySelector('#m-submit');
      if (btn2) { btn2.disabled = false; btn2.textContent = '提交报销'; }
    } finally {
      state.saving = false;
    }
  }

  function renderNew(root) {
    if (state.newMode === 'success') {
      root.innerHTML = successHTML(state.lastSubmitted);
      setRootHandlers(root, {
        click: function (e) {
          var el = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
          if (!el || !root.contains(el)) return;
          var act = el.getAttribute('data-act');
          if (act === 'go-mine') nav('mine');
          else if (act === 'go-home') nav('home');
          else if (act === 'again') { resetNewForm(); render(); }
        }
      });
      return;
    }

    if (!state.form) state.form = newFormDefaults();
    root.innerHTML = formHTML(state.form);
    updateSubmitAmount(root);

    function onClick(e) {
      var el = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
      if (!el || !root.contains(el)) return;
      var act = el.getAttribute('data-act');

      if (act === 'quick') {
        e.preventDefault();
        var cat = el.getAttribute('data-cat');
        var tpl = el.getAttribute('data-tpl');
        var catSel = root.querySelector('#m-category');
        var summary = root.querySelector('#m-summary');
        if (catSel) catSel.value = cat;
        if (summary) summary.value = tpl;
        var note = root.querySelector('#m-quick-note');
        if (note) note.textContent = '已归类为「' + cat + '」，事由可以再改成具体的';
        root.querySelectorAll('.m-quick-tag').forEach(function (b) {
          b.classList.toggle('active', b === el);
        });
        state.dirty = true;
      } else if (act === 'ev-pick') {
        e.preventDefault();
        var file = root.querySelector('#m-ev-file');
        if (file) file.click();
      } else if (act === 'ev-rm') {
        e.preventDefault();
        if (state.form) state.form.evidence_url = '';
        updateEvidenceBox(root);
        state.dirty = true;
        ui.toast('已移除凭证');
      } else if (act === 'ev-zoom') {
        e.preventDefault();
        if (state.form && state.form.evidence_url) openImage(state.form.evidence_url);
      } else if (act === 'submit') {
        e.preventDefault();
        submitNew(root);
      }
    }

    function onInput(e) {
      state.dirty = true;
      if (e.target && e.target.id === 'm-amount') updateSubmitAmount(root);
    }

    function onChange(e) {
      if (!e.target) return;
      if (e.target.id === 'm-ev-file') {
        var f = e.target.files && e.target.files[0];
        uploadEvidence(root, f);
        return;
      }
      state.dirty = true;
      if (e.target.id === 'm-category') {
        var note = root.querySelector('#m-quick-note');
        if (note) note.textContent = '当前类别：' + (e.target.value || '未选');
      }
    }

    function onFocusOut(e) {
      if (e.target && e.target.id === 'm-amount') {
        var n = parseAmount(e.target.value);
        if (n !== null && n > 0) e.target.value = n.toFixed(2);
        updateSubmitAmount(root);
      }
    }

    setRootHandlers(root, {
      click: onClick,
      input: onInput,
      change: onChange,
      focusout: onFocusOut
    });
  }

  /* =========================================================
   * 7. 我的报销 mine
   * ======================================================= */
  function personOptionsHTML(current) {
    var list = personList();
    if (current && current !== '全部' && list.indexOf(current) < 0) list.unshift(current);
    var out = list.map(function (p) {
      return '<option value="' + esc(p) + '"' + (p === current ? ' selected' : '') + '>' + esc(p) + '</option>';
    }).join('');
    out += '<option value="全部"' + (current === '全部' ? ' selected' : '') + '>全部报销人</option>';
    return out;
  }

  function mineCardHTML(r, showPerson) {
    return '<article class="m-rcard" data-act="detail" data-id="' + esc(r.id) + '" role="button" tabindex="0">' +
      '<div class="m-rcard-top">' +
      '  <div class="m-rcard-summary">' + esc(r.summary || '（未填事由）') + '</div>' +
      '  <div class="m-rcard-amount">' + money(r.amount) + '</div>' +
      '</div>' +
      '<div class="m-rcard-meta">' + tagHTML(statusOf(r)) +
      '<span>' + esc(fmtDate(r.apply_date)) + '</span>' +
      '<span>·</span><span>' + esc(r.category || '其他') + '</span>' +
      '<span>·</span><span>' + esc(tripLabel(r)) + '</span>' +
      (showPerson && rowPerson(r) ? '<span>· ' + esc(rowPerson(r)) + '</span>' : '') +
      '</div>' +
      '</article>';
  }

  function renderMine(root) {
    var person = resolvePerson();
    var status = state.mine.status || '全部';
    var all = sortReimb(reimbs());
    var scoped = person === '全部' ? all : all.filter(function (r) { return rowPerson(r) === person; });
    var filtered = status === '全部' ? scoped : scoped.filter(function (r) { return statusOf(r) === status; });
    var monthSum = sumAmount(scoped.filter(function (r) { return rowMonth(r) === thisMonth(); }));
    var showPerson = person === '全部';
    var statuses = ['全部', '待审批', '审批中', '已报销'];
    var chips = statuses.map(function (s) {
      return '<button type="button" class="m-chip' + (s === status ? ' active' : '') +
        '" data-act="status" data-status="' + esc(s) + '">' + esc(s) + '</button>';
    }).join('');

    var listHTML;
    if (filtered.length) {
      listHTML = '<div class="m-cards">' + filtered.map(function (r) {
        return mineCardHTML(r, showPerson);
      }).join('') + '</div>' +
        '<p class="m-list-count">共 ' + filtered.length + ' 条' + (status !== '全部' ? ' · ' + esc(status) : '') + '</p>';
    } else {
      listHTML = emptyHTML(
        '📋',
        status === '全部' ? '还没有报销记录' : ('没有「' + status + '」的记录'),
        status === '全部' ? '提交后会出现在这里，随时看审批进度' : '切换筛选看看，或者再报一笔',
        '<button type="button" class="btn primary sm" data-act="go-new">我要报账</button>'
      );
    }

    root.innerHTML =
      '<div class="m-page">' +
      '  <section class="card">' +
      '    <div class="m-filter-row">' +
      '      <label class="m-select-inline"><span>报销人</span>' +
      '        <select id="m-person">' + personOptionsHTML(person) + '</select>' +
      '      </label>' +
      '      <div class="m-filter-total">本月 <b>' + money(monthSum) + '</b></div>' +
      '    </div>' +
      '    <div class="m-chips">' + chips + '</div>' +
      '  </section>' +
      '  <section>' + listHTML + '</section>' +
      '</div>';

    setRootHandlers(root, {
      click: function (e) {
        var el = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
        if (!el || !root.contains(el)) return;
        var act = el.getAttribute('data-act');
        if (act === 'status') {
          state.mine.status = el.getAttribute('data-status') || '全部';
          render();
        } else if (act === 'detail') {
          openDetail(el.getAttribute('data-id'));
        } else if (act === 'go-new') {
          nav('new');
        }
      },
      change: function (e) {
        if (e.target && e.target.id === 'm-person') {
          state.mine.person = e.target.value || '全部';
          render();
        }
      },
      // 卡片键盘可访问
      keydown: function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        var el = e.target && e.target.closest ? e.target.closest('.m-rcard[data-act="detail"]') : null;
        if (!el || !root.contains(el)) return;
        e.preventDefault();
        openDetail(el.getAttribute('data-id'));
      }
    });
  }

  /* ---------------- 详情 / 编辑 / 删除 ---------------- */
  function checkHTML(r) {
    if (!store || typeof store.reimbCheck !== 'function') {
      return '<p class="muted">核对功能不可用</p>';
    }
    var c = store.reimbCheck(r);
    if (!r.invoice_no) {
      return '<p class="muted" style="margin:0;line-height:1.7">没有填发票/单据号，暂时无法和支出明细自动核对。<br>下次想自动对上，可以在「更多信息」里填单据号。</p>';
    }
    if (!c.hasRef) {
      return '<div class="m-check info">' +
        '还没有在支出明细里找到票据号「' + esc(r.invoice_no) + '」的关联记录。<br>' +
        '财务在电脑端登记支出、并填入相同单据号后，这里会自动显示核对结果。</div>';
    }
    var diff = c.diff;
    var balanced = diff != null && Math.abs(diff) < 0.005;
    var cls;
    var title;
    if (c.refs.length > 1) {
      cls = 'info';
      title = '已关联 ' + c.refs.length + ' 笔支出明细';
    } else if (balanced) {
      cls = 'ok';
      title = '✅ 已关联 1 笔支出明细，金额对平';
    } else {
      cls = 'warn';
      title = '⚠ 已关联 1 笔支出明细，金额有差异';
    }
    var lines = [];
    lines.push('支出明细合计 <b>' + money(c.refAmount) + '</b> · 本单金额 <b>' + money(r.amount) + '</b>');
    if (diff != null && c.refs.length === 1) {
      lines.push('差额 <b>' + money(diff) + '</b>' + (balanced ? '（对平）' : '（请核对）'));
    }
    if (c.refs.length > 1) {
      lines.push('关联多笔，建议到电脑端逐笔对账。');
    }
    return '<div class="m-check ' + cls + '"><b>' + esc(title) + '</b><br>' + lines.join('<br>') + '</div>';
  }

  function detailHTML(r) {
    var evidence = r.evidence_url
      ? '<img class="m-evidence-img" src="' + esc(r.evidence_url) + '" alt="凭证" data-act="zoom">'
      : '<p class="muted" style="margin:0">未上传凭证</p>';

    return '<div class="modal-head"><h3>报销详情</h3>' +
      '<button type="button" class="icon-btn" data-close aria-label="关闭">✕</button></div>' +
      '<div class="modal-body">' +
      '  <div class="m-detail-top">' +
      '    <div>' +
      '      <div class="m-detail-amount">' + money(r.amount) + '</div>' +
      '      <div class="m-detail-summary">' + esc(r.summary || '（未填事由）') + '</div>' +
      '    </div>' + tagHTML(statusOf(r)) +
      '  </div>' +
      '  <div class="m-dl">' +
      dlRow('报销人', rowPerson(r)) +
      dlRow('部门', r.dept) +
      dlRow('团期', tripLabel(r)) +
      dlRow('费用类别', r.category) +
      dlRow('申请日期', fmtDate(r.apply_date)) +
      dlRow('费用日期', fmtDate(r.expense_date)) +
      dlRow('支付方式', r.pay_method) +
      dlRow('票据类型', r.invoice_type) +
      dlRow('发票/单据号', r.invoice_no) +
      dlRow('审批人', r.approver) +
      dlRow('付款日期', fmtDate(r.pay_date)) +
      dlRow('备注', r.note) +
      '  </div>' +
      '  <div class="m-detail-sec"><div class="m-sec-title">凭证</div>' + evidence + '</div>' +
      '  <div class="m-detail-sec"><div class="m-sec-title">支出明细核对</div>' + checkHTML(r) + '</div>' +
      '</div>' +
      '<div class="modal-foot">' +
      '  <button type="button" class="btn danger m-btn-lg" data-act="del">删除</button>' +
      '  <button type="button" class="btn primary m-btn-lg" data-act="edit">编辑</button>' +
      '</div>';
  }

  function openDetail(id) {
    var row = reimbs().filter(function (r) { return String(r.id) === String(id); })[0];
    if (!row) { ui.toast('记录不存在，可能已被删除', 'err'); return; }
    var m = ui.modal(detailHTML(row));
    m.el.addEventListener('click', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
      if (!el) return;
      var act = el.getAttribute('data-act');
      if (act === 'edit') {
        m.close();
        openEdit(row);
      } else if (act === 'del') {
        ui.confirm('确定删除这条报销吗？删除后不可恢复。', async function () {
          try {
            await store.remove('reimbursements', row.id);
            m.close();
            ui.toast('已删除', 'ok');
            render();
          } catch (err) {
            ui.toast((err && err.message) || '删除失败', 'err');
          }
        }, '删除');
      } else if (act === 'zoom') {
        openImage(row.evidence_url);
      }
    });
  }

  function openImage(url) {
    if (!url) return;
    ui.modal('<div class="modal-head"><h3>凭证图片</h3>' +
      '<button type="button" class="icon-btn" data-close aria-label="关闭">✕</button></div>' +
      '<div class="modal-body" style="text-align:center">' +
      '<img src="' + esc(url) + '" alt="凭证" style="max-width:100%;border-radius:10px">' +
      '</div>');
  }

  function editHTML(row) {
    return '<div class="modal-head"><h3>编辑报销</h3>' +
      '<button type="button" class="icon-btn" data-close aria-label="关闭">✕</button></div>' +
      '<div class="modal-body">' +
      '  <div class="m-grid2">' +
      '    <label class="field"><span>报销人 <span class="req">*</span></span>' +
      '      <input id="e-person" type="text" value="' + esc(row.person) + '"></label>' +
      '    <label class="field"><span>部门</span>' +
      '      <select id="e-dept">' + optionsHTML(opt('dept'), row.dept, '不填') + '</select></label>' +
      '    <label class="field"><span>申请日期</span>' +
      '      <input id="e-apply" type="date" value="' + esc(fmtDate(row.apply_date)) + '"></label>' +
      '    <label class="field"><span>费用日期</span>' +
      '      <input id="e-exp" type="date" value="' + esc(fmtDate(row.expense_date)) + '"></label>' +
      '    <label class="field"><span>费用类别</span>' +
      '      <select id="e-cat">' + optionsHTML(opt('reimbCategory'), row.category || '其他') + '</select></label>' +
      '    <label class="field"><span>金额 <span class="req">*</span></span>' +
      '      <input id="e-amount" type="text" inputmode="decimal" value="' + esc(row.amount) + '"></label>' +
      '    <label class="field"><span>支付方式</span>' +
      '      <select id="e-pay">' + optionsHTML(opt('payMethod'), row.pay_method, '不填') + '</select></label>' +
      '    <label class="field"><span>票据类型</span>' +
      '      <select id="e-invtype">' + optionsHTML(opt('invoiceType'), row.invoice_type, '不填') + '</select></label>' +
      '    <label class="field"><span>票据号</span>' +
      '      <input id="e-invno" type="text" value="' + esc(row.invoice_no) + '"></label>' +
      '    <label class="field"><span>审批人</span>' +
      '      <input id="e-approver" type="text" value="' + esc(row.approver) + '"></label>' +
      '    <label class="field"><span>报销进度</span>' +
      '      <select id="e-status">' + optionsHTML(opt('reimbStatus'), row.status || '待提交') + '</select></label>' +
      '    <label class="field"><span>付款日期</span>' +
      '      <input id="e-paydate" type="date" value="' + esc(fmtDate(row.pay_date)) + '"></label>' +
      '  </div>' +
      '  <label class="field"><span>事由摘要 <span class="req">*</span></span>' +
      '    <input id="e-summary" type="text" value="' + esc(row.summary) + '"></label>' +
      '  <label class="field"><span>团期</span>' +
      '    <select id="e-trip">' + tripOptionsHTML(row.trip_id) + '</select></label>' +
      '  <label class="field" style="margin-bottom:0"><span>备注</span>' +
      '    <textarea id="e-note">' + esc(row.note || '') + '</textarea></label>' +
      '</div>' +
      '<div class="modal-foot">' +
      '  <button type="button" class="btn ghost m-btn-lg" data-close>取消</button>' +
      '  <button type="button" class="btn primary m-btn-lg" id="e-save">保存</button>' +
      '</div>';
  }

  function openEdit(row) {
    var m = ui.modal(editHTML(row));
    var el = m.el;
    var saveBtn = el.querySelector('#e-save');
    saveBtn.addEventListener('click', async function () {
      function v(id) {
        var n = el.querySelector('#' + id);
        return n ? String(n.value || '').trim() : '';
      }
      var person = v('e-person');
      var summary = v('e-summary');
      var amt = parseAmount(v('e-amount'));
      if (!person) { ui.toast('请填写报销人', 'err'); return; }
      if (!summary) { ui.toast('请填写事由摘要', 'err'); return; }
      if (amt === null || !(amt > 0)) { ui.toast('请填写正确的金额', 'err'); return; }

      saveBtn.disabled = true;
      saveBtn.textContent = '保存中…';
      var updated = Object.assign({}, row, {
        person: person,
        summary: summary,
        amount: amt,
        dept: v('e-dept') || null,
        apply_date: v('e-apply') || today(),
        expense_date: v('e-exp') || null,
        category: v('e-cat') || '其他',
        pay_method: v('e-pay') || null,
        invoice_type: v('e-invtype') || null,
        invoice_no: v('e-invno') || null,
        approver: v('e-approver') || null,
        status: v('e-status') || row.status || '待提交',
        pay_date: v('e-paydate') || null,
        trip_id: v('e-trip') || null,
        note: v('e-note') || null
      });
      try {
        await store.upsert('reimbursements', updated);
        m.close();
        ui.toast('已保存', 'ok');
        render();
      } catch (err) {
        ui.toast((err && err.message) || '保存失败', 'err');
        saveBtn.disabled = false;
        saveBtn.textContent = '保存';
      }
    });
  }

  /* =========================================================
   * 8. 统计 stats
   * ======================================================= */
  function renderStats(root) {
    var person = resolvePerson();
    var st = personStats(person);
    var ov = (store && typeof store.overview === 'function') ? store.overview() : {
      income: 0, expense: 0, profit: 0, advance: 0, reimbTotal: 0, byStatus: {}
    };
    var allReimb = reimbs();
    var monthSum = st.monthSum;
    var avg = st.monthCount ? monthSum / st.monthCount : 0;

    // 状态分布（全部报销）
    var statusRows = opt('reimbStatus').map(function (s) {
      var b = (ov.byStatus && ov.byStatus[s]) || { count: 0, amount: 0 };
      return { status: s, count: b.count || 0, amount: b.amount || 0 };
    }).filter(function (x) { return x.count > 0; });
    var maxCount = 1;
    statusRows.forEach(function (x) { if (x.count > maxCount) maxCount = x.count; });

    var statusHTML;
    if (statusRows.length) {
      statusHTML = statusRows.map(function (x) {
        var width = Math.max(6, Math.round(x.count / maxCount * 100));
        return '<div class="m-bar-row">' +
          '<div class="m-bar-head">' + tagHTML(x.status) +
          '<span>' + x.count + ' 笔 · ' + money(x.amount) + '</span></div>' +
          '<div class="m-bar"><i class="tone-' + tone(x.status) + '" style="width:' + width + '%"></i></div>' +
          '</div>';
      }).join('');
    } else {
      statusHTML = emptyHTML('📊', '还没有报销数据', '有记录后这里会显示状态分布');
    }

    // 团队整体
    var tripCount = trips().length;
    var activeTrips = trips().filter(function (t) { return !t.archived; }).length;

    // 排行 TOP5
    var rankMap = {};
    allReimb.forEach(function (r) {
      var p = rowPerson(r) || '未填报销人';
      if (!rankMap[p]) rankMap[p] = { person: p, amount: 0, count: 0 };
      rankMap[p].amount += Number(r.amount || 0);
      rankMap[p].count++;
    });
    var ranks = Object.keys(rankMap).map(function (k) { return rankMap[k]; })
      .sort(function (a, b) { return b.amount - a.amount; }).slice(0, 5);
    var maxRank = ranks.length ? ranks[0].amount : 1;

    var rankHTML;
    if (ranks.length) {
      rankHTML = ranks.map(function (x, i) {
        var width = Math.max(6, Math.round(x.amount / maxRank * 100));
        return '<div class="m-rank">' +
          '<span class="m-rank-no">' + (i + 1) + '</span>' +
          '<span class="m-rank-name">' + esc(x.person) + '</span>' +
          '<span class="m-rank-bar"><i style="width:' + width + '%"></i></span>' +
          '<span class="m-rank-amt">' + money(x.amount) + '</span>' +
          '</div>';
      }).join('');
    } else {
      rankHTML = emptyHTML('🏆', '还没有排行数据', '有人报销后这里会出现排行');
    }

    var title = person === '全部' ? '本月全部报销' : '本月我的报销';

    root.innerHTML =
      '<div class="m-page">' +
      '  <section class="card">' +
      '    <div class="m-filter-row">' +
      '      <div class="m-card-title">' + esc(title) + '</div>' +
      '      <label class="m-select-inline"><span>报销人</span>' +
      '        <select id="m-stat-person">' + personOptionsHTML(person) + '</select>' +
      '      </label>' +
      '    </div>' +
      '    <div class="m-big-number">' + money(monthSum) + '</div>' +
      '    <p class="muted" style="margin:6px 0 0">本月 ' + st.monthCount + ' 笔 · 平均 ' + money(avg) + ' / 笔' +
      (person !== '全部' ? ' · ' + esc(person) : '') + '</p>' +
      '    <div class="m-statusline">' +
      '      <span>待审批<b>' + st.monthList.filter(function (r) { return statusOf(r) === '待审批'; }).length + '</b></span>' +
      '      <span>审批中<b>' + st.monthList.filter(function (r) { return statusOf(r) === '审批中'; }).length + '</b></span>' +
      '      <span>已报销<b>' + st.monthList.filter(function (r) { return statusOf(r) === '已报销'; }).length + '</b></span>' +
      '    </div>' +
      '  </section>' +

      '  <section class="card">' +
      '    <div class="card-head"><h3>全部报销 · 状态分布</h3>' +
      '      <span class="muted">共 ' + allReimb.length + ' 笔</span></div>' +
      statusHTML +
      '  </section>' +

      '  <section class="card">' +
      '    <div class="card-head"><h3>团队整体</h3>' +
      '      <span class="muted">电脑端维护</span></div>' +
      '    <div class="stat-grid">' +
      '      <div class="stat blue"><div class="stat-label">团期数量</div>' +
      '        <div class="stat-value">' + tripCount + '</div>' +
      '        <div class="stat-sub">进行/未归档 ' + activeTrips + ' 个</div></div>' +
      '      <div class="stat green"><div class="stat-label">总收款</div>' +
      '        <div class="stat-value">' + money(ov.income) + '</div>' +
      '        <div class="stat-sub">客户收款合计</div></div>' +
      '      <div class="stat amber"><div class="stat-label">总支出</div>' +
      '        <div class="stat-value">' + money(ov.expense) + '</div>' +
      '        <div class="stat-sub">含员工垫付 ' + money(ov.advance) + '</div></div>' +
      '      <div class="stat"><div class="stat-label">结余</div>' +
      '        <div class="stat-value">' + money(ov.profit) + '</div>' +
      '        <div class="stat-sub">' + (ov.profit >= 0 ? '收大于支' : '支大于收') + '</div></div>' +
      '    </div>' +
      '    <p class="muted m-team-note">报销单合计 ' + money(ov.reimbTotal) + ' · 员工垫付 ' + money(ov.advance) + ' 待核对</p>' +
      '  </section>' +

      '  <section class="card">' +
      '    <div class="card-head"><h3>报销排行 TOP 5</h3>' +
      '      <span class="muted">全部时间</span></div>' +
      rankHTML +
      '  </section>' +
      '</div>';

    setRootHandlers(root, {
      change: function (e) {
        if (e.target && e.target.id === 'm-stat-person') {
          state.mine.person = e.target.value || '全部';
          render();
        }
      }
    });
  }

  /* =========================================================
   * 9. 渲染调度 / 挂载 / 导航
   * ======================================================= */
  function normalizeTab(tab) {
    return TABS.indexOf(tab) >= 0 ? tab : 'home';
  }

  function render() {
    if (!state.root || !document.contains(state.root)) return;
    injectStyle();
    try {
      setRootHandlers(state.root, null);
      if (state.tab === 'home') renderHome(state.root);
      else if (state.tab === 'new') renderNew(state.root);
      else if (state.tab === 'mine') renderMine(state.root);
      else renderStats(state.root);
    } catch (e) {
      if (window.console && console.error) console.error('[mobile] 渲染失败', e);
      state.root.innerHTML = errorHTML((e && e.message) || '未知错误');
    }
  }

  function loadData(root) {
    if (!store || typeof store.load !== 'function') {
      root.innerHTML = errorHTML('数据层未加载');
      return;
    }
    store.load().then(function () {
      render();
    }).catch(function (err) {
      if (!state.root || !document.contains(state.root)) return;
      root.innerHTML = '<div class="card"><h3 style="margin-top:0">数据加载失败</h3>' +
        '<p class="muted">' + esc((err && err.message) || '请检查网络或口令') + '</p>' +
        '<button type="button" class="btn primary block" data-act="retry">重新加载</button></div>';
      var btn = root.querySelector('[data-act="retry"]');
      if (btn) {
        btn.addEventListener('click', function () {
          root.innerHTML = skeletonHTML();
          loadData(root);
        });
      }
    });
  }

  function mount(root, tab) {
    if (!root) return;
    injectStyle();
    state.root = root;
    state.tab = normalizeTab(tab);
    if (state.tab === 'new') resetNewForm();

    if (!hasData()) {
      root.innerHTML = skeletonHTML();
      loadData(root);
      return;
    }
    render();
  }

  /** 切换页签（优先走 app.js 的 switchMobileTab，保证底部导航高亮同步） */
  function nav(tab) {
    tab = normalizeTab(tab);
    if (state.tab === 'new' && state.newMode === 'form' && state.dirty && tab !== 'new') {
      ui.confirm('当前报账表单已经填写了内容，离开后内容会丢失。确定离开吗？', function () {
        state.dirty = false;
        nav(tab);
      }, '离开');
      return;
    }
    if (window.MQ && window.MQ.app && typeof window.MQ.app.switchMobileTab === 'function') {
      window.MQ.app.switchMobileTab(tab);
      return;
    }
    // 兜底（单独调试 mobile.js 时）
    state.tab = tab;
    document.querySelectorAll('#mobileTabs .mtab').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-tab') === tab);
    });
    if (tab === 'new') resetNewForm();
    render();
  }

  /* =========================================================
   * 10. 全局事件：底部导航拦截（表单未提交时提醒）
   * ======================================================= */
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('#mobileTabs .mtab') : null;
    if (!btn) return;
    var target = btn.getAttribute('data-tab');
    if (!target) return;
    if (state.tab !== 'new' || state.newMode !== 'form' || !state.dirty) return;

    // 表单有内容时：拦下导航点击
    e.preventDefault();
    if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
    e.stopPropagation();
    if (target === 'new') return; // 再点「报账」不重渲染，避免清空
    ui.confirm('当前报账表单已经填写了内容，离开后内容会丢失。确定离开吗？', function () {
      state.dirty = false;
      nav(target);
    }, '离开');
  }, true);

  // 表单填写中刷新/关闭页面提醒
  window.addEventListener('beforeunload', function (e) {
    if (state.tab === 'new' && state.newMode === 'form' && state.dirty) {
      e.preventDefault();
      e.returnValue = '';
      return '';
    }
  });

  /* =========================================================
   * 11. 数据变化订阅（只重绘当前页，保护正在填写的表单）
   * ======================================================= */
  if (store && typeof store.onChange === 'function') {
    store.onChange(function () {
      if (!state.root || !document.contains(state.root)) return;
      if (state.tab === 'new' && state.newMode === 'form') return; // 正在填，不能清空
      if (document.querySelector('.mq-mask')) return;            // 弹窗打开时不当场重绘
      render();
    });
  }

  /* =========================================================
   * 12. 样式注入（m- 前缀，只在手机宽度下生效）
   * ======================================================= */
  function injectStyle() {
    if (document.getElementById('mq-mobile-style')) return;
    var css = '' +
      '@media (max-width: 820px){' +
      '.m-page{display:flex;flex-direction:column;gap:12px;min-width:0;}' +
      '.m-page .card{margin:0;}' +
      '.m-page .card + .card{margin-top:0;}' +
      '.m-page .btn{min-height:42px;}' +
      '.m-page .btn.sm{min-height:38px;}' +
      /* 首页 hero */
      '.m-hero{position:relative;overflow:hidden;border-radius:18px;padding:18px 16px 16px;color:#fff;' +
      'background:linear-gradient(145deg,#0f766e 0%,#0b5d57 55%,#134e4a 100%);' +
      'box-shadow:0 10px 26px rgba(15,118,110,.24);}' +
      '.m-hero::after{content:"🐾";position:absolute;right:-8px;top:-18px;font-size:88px;opacity:.12;transform:rotate(12deg);pointer-events:none;}' +
      '.m-greet{font-size:19px;font-weight:800;letter-spacing:.2px;}' +
      '.m-subline{font-size:12px;opacity:.82;margin-top:4px;}' +
      '.m-trip{position:relative;z-index:1;margin-top:14px;display:flex;align-items:center;gap:10px;padding:10px 12px;' +
      'background:rgba(255,255,255,.13);border:1px solid rgba(255,255,255,.18);border-radius:12px;}' +
      '.m-trip-main{flex:1;min-width:0;}' +
      '.m-trip-name{font-size:14px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}' +
      '.m-trip-meta{font-size:11px;opacity:.8;margin-top:2px;}' +
      '.m-trip .tag{flex:none;}' +
      '.m-cta{position:relative;z-index:1;margin-top:16px;width:100%;height:54px;border:0;border-radius:14px;background:#fff;' +
      'color:var(--brand-dark);font-size:17px;font-weight:800;display:flex;align-items:center;justify-content:center;gap:8px;' +
      'cursor:pointer;box-shadow:0 8px 18px rgba(0,0,0,.18);}' +
      '.m-cta:active{transform:scale(.985);}' +
      '.m-cta-sub{position:relative;z-index:1;text-align:center;font-size:11px;opacity:.75;margin-top:8px;}' +
      /* 三宫格小统计 */
      '.m-mini-row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;}' +
      '.m-mini{background:#f8fafc;border:1px solid var(--line);border-radius:12px;padding:10px 8px;text-align:center;min-width:0;overflow:hidden;}' +
      '.m-mini-label{font-size:11px;color:var(--muted);}' +
      '.m-mini-value{font-size:16px;font-weight:800;margin:3px 0 1px;font-variant-numeric:tabular-nums;letter-spacing:-.3px;}' +
      '.m-mini-sub{font-size:10px;color:var(--muted);}' +
      /* 列表行 */
      '.m-list{margin:-4px 0;}' +
      '.m-row{width:100%;display:flex;align-items:center;gap:10px;padding:12px 2px;min-height:56px;background:none;' +
      'border:0;border-bottom:1px solid var(--line);text-align:left;cursor:pointer;}' +
      '.m-row:last-child{border-bottom:0;}' +
      '.m-row:active{background:#f8fafc;}' +
      '.m-row-main{flex:1;min-width:0;}' +
      '.m-row-title{font-size:14px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}' +
      '.m-row-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11px;color:var(--muted);margin-top:4px;}' +
      '.m-row-right{flex:none;text-align:right;}' +
      '.m-row-amount{font-size:14px;font-weight:700;font-variant-numeric:tabular-nums;}' +
      /* 演示提示 */
      '.m-demo-tip{display:flex;gap:8px;font-size:11px;line-height:1.7;color:#92400e;background:#fffbeb;' +
      'border:1px solid #fde68a;border-radius:12px;padding:10px 12px;}' +
      /* 筛选 */
      '.m-filter-row{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;row-gap:8px;gap:10px;margin-bottom:10px;}' +
      '.m-filter-total{font-size:12px;color:var(--muted);white-space:nowrap;}' +
      '.m-filter-total b{color:var(--ink);font-size:15px;}' +
      '.m-select-inline{display:flex;align-items:center;gap:6px;min-width:0;}' +
      '.m-select-inline>span{font-size:12px;color:var(--muted);white-space:nowrap;}' +
      '.m-select-inline select{height:38px;max-width:150px;padding:0 8px;border:1px solid var(--line);border-radius:9px;' +
      'background:#fff;font-size:13px;outline:none;}' +
      '.m-select-inline select:focus{border-color:var(--brand);}' +
      '.m-chips{display:flex;gap:8px;overflow-x:auto;-webkit-overflow-scrolling:touch;padding:2px 0;scrollbar-width:none;}' +
      '.m-chips::-webkit-scrollbar{display:none;}' +
      '.m-chip{flex:none;min-height:42px;padding:0 15px;border-radius:999px;border:1px solid var(--line);background:#fff;' +
      'color:var(--ink-2);font-size:13px;cursor:pointer;}' +
      '.m-chip.active{background:var(--brand);border-color:var(--brand);color:#fff;font-weight:600;}' +
      /* 报销卡片 */
      '.m-cards{display:flex;flex-direction:column;gap:10px;}' +
      '.m-rcard{background:#fff;border:1px solid var(--line);border-radius:12px;padding:13px 14px;box-shadow:var(--shadow);' +
      'cursor:pointer;min-height:64px;}' +
      '.m-rcard:active{transform:scale(.995);background:#fcfdff;}' +
      '.m-rcard-top{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;}' +
      '.m-rcard-summary{font-size:14px;font-weight:600;line-height:1.45;word-break:break-word;min-width:0;}' +
      '.m-rcard-amount{flex:none;font-size:16px;font-weight:800;font-variant-numeric:tabular-nums;}' +
      '.m-rcard-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:8px;font-size:11px;color:var(--muted);}' +
      '.m-list-count{text-align:center;margin:12px 0 2px;font-size:11px;color:var(--muted);}' +
      /* 报账表单 */
      '.m-form-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:2px 4px;}' +
      '.m-form-title{font-size:20px;font-weight:800;letter-spacing:.3px;}' +
      '.m-form-head .muted{margin-top:3px;}' +
      '.m-quick{display:flex;gap:8px;overflow-x:auto;padding:2px 0;scrollbar-width:none;}' +
      '.m-quick::-webkit-scrollbar{display:none;}' +
      '.m-quick-tag{flex:none;min-height:42px;padding:0 14px;border-radius:999px;border:1px dashed #cbd5e1;background:#f8fafc;' +
      'color:var(--ink-2);font-size:13px;cursor:pointer;}' +
      '.m-quick-tag.active{border-style:solid;border-color:var(--brand);background:var(--brand-light);color:var(--brand-dark);font-weight:600;}' +
      '.m-quick-note{font-size:11px;color:var(--muted);margin:8px 0 14px;min-height:16px;}' +
      '.m-pair{display:grid;grid-template-columns:1fr 1fr;gap:0 10px;}' +
      '.m-pair .field{margin-bottom:12px;min-width:0;}' +
      '.m-today-line{margin:-2px 0 12px;}' +
      '.m-amount-box{display:flex;align-items:center;gap:6px;height:60px;padding:0 14px;border:1px solid var(--line);' +
      'border-radius:12px;background:#fff;transition:.15s;}' +
      '.m-amount-box:focus-within{border-color:var(--brand);box-shadow:0 0 0 3px rgba(15,118,110,.12);}' +
      '.m-amount-box .cur{font-size:22px;font-weight:700;color:var(--muted);}' +
      '.m-amount-box input{flex:1;min-width:0;height:100%;border:0;outline:none;background:transparent;font-size:30px;' +
      'font-weight:800;font-variant-numeric:tabular-nums;letter-spacing:-.5px;}' +
      '.m-amount-box input::placeholder{font-size:22px;font-weight:600;color:#cbd5e1;}' +
      '.m-evidence{display:flex;gap:10px;align-items:flex-start;}' +
      '.m-evidence-thumb{position:relative;width:78px;height:78px;flex:none;border-radius:10px;overflow:hidden;' +
      'border:1px solid var(--line);background:#f8fafc;}' +
      '.m-evidence-thumb img{width:100%;height:100%;object-fit:cover;display:block;}' +
      '.m-evidence-thumb .rm{position:absolute;top:3px;right:3px;width:26px;height:26px;border-radius:999px;border:0;' +
      'background:rgba(15,23,42,.62);color:#fff;font-size:13px;line-height:1;cursor:pointer;display:flex;' +
      'align-items:center;justify-content:center;}' +
      '.m-evidence-empty{width:78px;height:78px;flex:none;display:flex;align-items:center;justify-content:center;font-size:26px;' +
      'color:#cbd5e1;border:1px dashed #cbd5e1;border-radius:10px;background:#fafcff;}' +
      '.m-evidence-side{flex:1;min-width:0;}' +
      '.m-evidence-tip{font-size:11px;color:var(--muted);line-height:1.6;margin-top:8px;}' +
      '.m-more{margin-top:4px;border-top:1px dashed var(--line);padding-top:10px;}' +
      '.m-more summary{display:flex;align-items:center;gap:6px;min-height:42px;list-style:none;cursor:pointer;' +
      'font-size:13px;font-weight:600;color:var(--brand);}' +
      '.m-more summary::-webkit-details-marker{display:none;}' +
      '.m-more summary::after{content:"▾";margin-left:auto;font-size:12px;transition:transform .15s;}' +
      '.m-more[open] summary::after{transform:rotate(180deg);}' +
      '.m-more-body{padding-top:10px;}' +
      '.m-form-tip{font-size:11px;line-height:1.7;text-align:center;margin:0 8px;}' +
      '.m-submitbar{position:fixed;left:0;right:0;bottom:calc(' + NAV_H + 'px + env(safe-area-inset-bottom,0px));z-index:35;' +
      'padding:10px 12px 4px;background:linear-gradient(to top,rgba(246,248,250,.98) 55%,rgba(246,248,250,0));}' +
      '.m-submitbar .btn{min-height:50px;font-size:16px;box-shadow:0 8px 20px rgba(15,118,110,.28);}' +
      '.m-page-new{padding-bottom:78px;}' +
      /* 成功卡片 */
      '.m-success{text-align:center;padding:30px 18px 22px;}' +
      '.m-success-icon{font-size:46px;line-height:1;}' +
      '.m-success h2{margin:10px 0 4px;font-size:20px;}' +
      '.m-success-amount{font-size:30px;font-weight:800;letter-spacing:-.8px;font-variant-numeric:tabular-nums;margin:14px 0 2px;}' +
      '.m-success-meta{font-size:12px;color:var(--muted);margin-bottom:22px;}' +
      '.m-success-actions{display:flex;flex-direction:column;gap:10px;}' +
      /* 详情弹窗 */
      '.m-detail-top{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding-bottom:14px;' +
      'border-bottom:1px dashed var(--line);}' +
      '.m-detail-amount{font-size:27px;font-weight:800;letter-spacing:-.6px;font-variant-numeric:tabular-nums;}' +
      '.m-detail-summary{font-size:13px;color:var(--ink-2);margin-top:4px;word-break:break-word;}' +
      '.m-dl{display:flex;flex-direction:column;gap:9px;margin-top:14px;}' +
      '.m-dl-row{display:flex;gap:12px;font-size:13px;line-height:1.5;}' +
      '.m-dl-k{flex:none;width:78px;color:var(--muted);font-size:12px;}' +
      '.m-dl-v{flex:1;min-width:0;word-break:break-word;}' +
      '.m-detail-sec{margin-top:16px;padding-top:14px;border-top:1px dashed var(--line);}' +
      '.m-sec-title{font-size:13px;font-weight:700;margin-bottom:8px;}' +
      '.m-evidence-img{display:block;max-width:100%;max-height:180px;border-radius:10px;border:1px solid var(--line);cursor:zoom-in;}' +
      '.m-check{border-radius:10px;padding:10px 12px;font-size:12px;line-height:1.7;}' +
      '.m-check.ok{background:#f0fdf4;border:1px solid #bbf7d0;color:#166534;}' +
      '.m-check.warn{background:#fffbeb;border:1px solid #fde68a;color:#92400e;}' +
      '.m-check.info{background:#eff6ff;border:1px solid #bfdbfe;color:#1e40af;}' +
      '.m-check b{font-weight:700;}' +
      /* 编辑弹窗 */
      '.m-grid2{display:grid;grid-template-columns:1fr 1fr;gap:0 10px;}' +
      '.m-grid2 .field{margin-bottom:10px;min-width:0;}' +
      '.m-grid2 input,.m-grid2 select{padding:0 8px;}' +
      '.mq-modal .m-btn-lg{min-height:44px;}' +
      /* 统计 */
      '.m-card-title{font-size:15px;font-weight:700;}' +
      '.m-big-number{font-size:34px;font-weight:800;letter-spacing:-1px;font-variant-numeric:tabular-nums;margin-top:6px;}' +
      '.m-statusline{display:flex;gap:16px;margin-top:12px;padding-top:12px;border-top:1px dashed var(--line);' +
      'font-size:12px;color:var(--muted);}' +
      '.m-statusline b{color:var(--ink);font-size:14px;margin-left:3px;}' +
      '.m-bar-row{margin-bottom:12px;}' +
      '.m-bar-row:last-child{margin-bottom:0;}' +
      '.m-bar-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;' +
      'color:var(--muted);margin-bottom:5px;}' +
      '.m-bar-head .tag{height:20px;}' +
      '.m-bar{height:8px;border-radius:999px;background:var(--gray-bg);overflow:hidden;}' +
      '.m-bar>i{display:block;height:100%;border-radius:999px;background:var(--brand);}' +
      '.m-bar>i.tone-green{background:#16a34a;}' +
      '.m-bar>i.tone-amber{background:#f59e0b;}' +
      '.m-bar>i.tone-blue{background:#2563eb;}' +
      '.m-bar>i.tone-red{background:#dc2626;}' +
      '.m-bar>i.tone-gray{background:#94a3b8;}' +
      '.m-team-note{margin:12px 0 0;line-height:1.7;}' +
      '.m-rank{display:flex;align-items:center;gap:9px;padding:9px 0;border-bottom:1px dashed var(--line);}' +
      '.m-rank:last-child{border-bottom:0;}' +
      '.m-rank-no{flex:none;width:24px;height:24px;border-radius:999px;background:var(--gray-bg);color:var(--muted);' +
      'font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;}' +
      '.m-rank:nth-child(1) .m-rank-no{background:#fef3c7;color:#b45309;}' +
      '.m-rank:nth-child(2) .m-rank-no{background:#e2e8f0;color:#475569;}' +
      '.m-rank:nth-child(3) .m-rank-no{background:#ffedd5;color:#c2410c;}' +
      '.m-rank-name{flex:none;width:82px;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}' +
      '.m-rank-bar{flex:1;min-width:30px;height:7px;border-radius:999px;background:var(--gray-bg);overflow:hidden;}' +
      '.m-rank-bar>i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#14b8a6,#0f766e);}' +
      '.m-rank-amt{flex:none;min-width:80px;text-align:right;font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;}' +
      /* 骨架 */
      '.m-skel{background:linear-gradient(90deg,#e8eef5 25%,#f3f7fb 37%,#e8eef5 63%);background-size:400% 100%;' +
      'animation:m-shimmer 1.3s ease infinite;border-radius:10px;}' +
      '@keyframes m-shimmer{0%{background-position:100% 50%;}100%{background-position:0 50%;}}' +
      '.m-skel-hero{height:190px;border-radius:18px;}' +
      '.m-skel-line{height:16px;margin-bottom:12px;}' +
      '@media (max-width:360px){.m-grid2{grid-template-columns:1fr;}.m-pair{grid-template-columns:1fr;}.m-mini-value{font-size:14px;}}' +
      '}';
    var style = document.createElement('style');
    style.id = 'mq-mobile-style';
    style.textContent = css;
    document.head.appendChild(style);
  }

  /* =========================================================
   * 13. 对外暴露
   * ======================================================= */
  window.MQ = window.MQ || {};
  window.MQ.mobile = {
    mount: mount
  };
})();
