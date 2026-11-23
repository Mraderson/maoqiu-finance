/* =============================================================
 * 毛球财务系统 · 应用主控
 *   - 登录 / 登出
 *   - 桌面页签、手机底部导航 的切换
 *   - 设置弹窗（改口令、导出、关于）
 * ============================================================= */
(function () {
  'use strict';

  const CFG = window.MQ_CONFIG || {};
  const api = window.MQ.api;
  const util = window.MQ.util;
  const store = window.MQ.store;
  const ui = window.MQ.ui;

  const $ = (id) => document.getElementById(id);
  // 支持 URL 直接指定页签：?tab=reimb / ?tab=expense / ?tab=income / ?tab=trips
  // 手机端：?mtab=new / mine / stats
  const _qs = new URLSearchParams(location.search);
  const _urlDeskTab = _qs.get('tab');
  const _urlMobileTab = _qs.get('mtab');
  let currentDesktopTab = (['overview','reimb','expense','income','trips'].indexOf(_urlDeskTab) >= 0) ? _urlDeskTab : 'overview';
  let currentMobileTab = (['home','new','mine','stats'].indexOf(_urlMobileTab) >= 0) ? _urlMobileTab : 'home';

  /* ---------------- 响应式 ---------------- */
  function isMobile() {
    return window.matchMedia('(max-width: 820px)').matches;
  }

  /* ---------------- 登录 ---------------- */
  async function doLogin() {
    const input = $('passInput');
    const errEl = $('loginError');
    const btn = $('loginBtn');
    const pass = (input.value || '').trim();
    if (!pass) { showErr('请输入访问口令'); return; }

    btn.disabled = true;
    btn.textContent = '验证中…';
    errEl.hidden = true;
    try {
      if ($('rememberPass') && !$('rememberPass').checked) {
        // 不记住：验证后立刻清掉本地缓存
        const tmp = window.MQ_CONFIG.REMEMBER_PASSCODE;
        window.MQ_CONFIG.REMEMBER_PASSCODE = false;
        await api.verify(pass);
        window.MQ_CONFIG.REMEMBER_PASSCODE = tmp;
      } else {
        await api.verify(pass);
      }
      await enterApp();
    } catch (e) {
      showErr(e.message || '登录失败');
    } finally {
      btn.disabled = false;
      btn.textContent = '进入系统';
    }
  }

  function showErr(msg) {
    const errEl = $('loginError');
    errEl.textContent = msg;
    errEl.hidden = false;
  }

  async function enterApp() {
    $('loginView').hidden = true;
    $('appView').hidden = false;
    $('brandName').textContent = CFG.APP_NAME || '毛球财务台账';
    const badge = $('cloudBadge');
    if (api.isDemo()) {
      badge.textContent = '演示模式';
      badge.className = 'badge-mode demo';
      badge.title = '数据只保存在本机浏览器，未连接云端';
    } else {
      badge.textContent = '云端同步';
      badge.className = 'badge-mode cloud';
      badge.title = '数据实时保存到云端';
    }
    await store.load();
    renderCurrent();
  }

  function logout() {
    api.forgetPasscode();
    $('appView').hidden = true;
    $('loginView').hidden = false;
    $('passInput').value = '';
    $('passInput').focus();
  }

  /* ---------------- 视图渲染 ---------------- */
  function renderCurrent() {
    const root = $('viewRoot');
    root.innerHTML = '';
    if (isMobile()) {
      if (window.MQ.mobile && window.MQ.mobile.mount) {
        window.MQ.mobile.mount(root, currentMobileTab);
      } else {
        root.innerHTML = '<p style="padding:24px">手机端模块未加载</p>';
      }
    } else {
      if (window.MQ.desktop && window.MQ.desktop.mount) {
        window.MQ.desktop.mount(root, currentDesktopTab);
      } else {
        root.innerHTML = '<p style="padding:24px">电脑端模块未加载</p>';
      }
    }
  }

  function switchDesktopTab(tab) {
    currentDesktopTab = tab;
    document.querySelectorAll('#desktopTabs .tab').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-tab') === tab);
    });
    renderCurrent();
  }

  function switchMobileTab(tab) {
    currentMobileTab = tab;
    document.querySelectorAll('#mobileTabs .mtab').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-tab') === tab);
    });
    renderCurrent();
  }

  /* ---------------- 设置弹窗 ---------------- */
  function openSettings() {
    const demo = api.isDemo();
    const html = `
      <div class="modal-head">
        <h3>设置</h3>
        <button class="icon-btn" data-close>✕</button>
      </div>
      <div class="modal-body">
        <div class="set-row">
          <div>
            <b>数据存储</b>
            <p class="muted">${demo
              ? '本地演示模式：数据存在这台设备的浏览器里，换设备看不到。配置 Supabase 后即可多人共享。'
              : '云端模式：数据实时保存在 Supabase，团队成员共享同一份数据。'}</p>
          </div>
        </div>

        <div class="set-row">
          <div>
            <b>导出数据</b>
            <p class="muted">把当前全部数据导出成 CSV，可发到 Excel / WPS 里查看或备份。</p>
          </div>
          <button class="btn" id="setExport">导出 CSV</button>
        </div>

        ${demo ? '' : `
        <div class="set-row col">
          <b>修改访问口令</b>
          <div class="inline-form">
            <input type="password" id="oldPass" placeholder="当前口令">
            <input type="password" id="newPass" placeholder="新口令（≥4位）">
            <button class="btn primary" id="setPassBtn">修改</button>
          </div>
        </div>`}

        <div class="set-row">
          <div>
            <b>刷新数据</b>
            <p class="muted">别人刚改的内容，点一下同步过来。</p>
          </div>
          <button class="btn" id="setReload">重新加载</button>
        </div>

        <div class="set-row col">
          <b>关于</b>
          <p class="muted" style="line-height:1.7">
            毛球财务台账 · 团队内部使用<br>
            数据表：团期 / 收款转款 / 支出明细 / 报销登记<br>
            手机端用于报账，电脑端用于管理与对账。
          </p>
        </div>
      </div>`;
    const m = ui.modal(html, { sticky: false });

    m.el.querySelector('#setExport').addEventListener('click', exportAll);
    m.el.querySelector('#setReload').addEventListener('click', async () => {
      await store.load();
      renderCurrent();
      ui.toast('已刷新');
      m.close();
    });
    const pb = m.el.querySelector('#setPassBtn');
    if (pb) {
      pb.addEventListener('click', async () => {
        const o = m.el.querySelector('#oldPass').value.trim();
        const n = m.el.querySelector('#newPass').value.trim();
        if (!o || !n) { ui.toast('请填写旧口令和新口令', 'err'); return; }
        try {
          await api.changePasscode(o, n);
          ui.toast('口令已修改');
          m.close();
        } catch (e) { ui.toast(e.message, 'err'); }
      });
    }
  }

  function exportAll() {
    const d = store.data;
    const rows = [];
    (d.reimbursements || []).forEach(r => rows.push({
      类型: '报销登记', 日期: r.apply_date, 报销人: r.person, 部门: r.dept,
      团期: store.tripName(r.trip_id), 事由: r.summary, 金额: r.amount,
      状态: r.status, 单据号: r.invoice_no, 备注: r.note
    }));
    (d.expenses || []).forEach(e => rows.push({
      类型: '支出明细', 日期: e.date, 报销人: e.advance_by, 部门: '',
      团期: store.tripName(e.trip_id), 事由: e.summary, 金额: e.amount,
      状态: e.pay_source, 单据号: e.reimb_no, 备注: e.evidence
    }));
    (d.incomes || []).forEach(i => rows.push({
      类型: '收款转款', 日期: i.date, 报销人: i.counterparty, 部门: '',
      团期: store.tripName(i.trip_id), 事由: i.kind, 金额: i.amount,
      状态: '', 单据号: i.voucher_no, 备注: i.note
    }));
    const headers = ['类型', '日期', '报销人', '部门', '团期', '事由', '金额', '状态', '单据号', '备注']
      .map(k => ({ label: k, key: k }));
    window.MQ.exporter.csv(rows, headers, '毛球财务数据-' + util.today() + '.csv');
    ui.toast('已导出');
  }

  /* ---------------- 绑定 ---------------- */
  function bind() {
    $('loginBtn').addEventListener('click', doLogin);
    $('passInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });

    $('logoutBtn').addEventListener('click', logout);
    $('settingsBtn').addEventListener('click', openSettings);
    $('syncBtn').addEventListener('click', async () => {
      $('syncBtn').classList.add('spinning');
      try { await store.load(); renderCurrent(); ui.toast('已同步'); }
      catch (e) { ui.toast(e.message, 'err'); }
      finally { $('syncBtn').classList.remove('spinning'); }
    });

    document.querySelectorAll('#desktopTabs .tab').forEach(b => {
      b.addEventListener('click', () => switchDesktopTab(b.getAttribute('data-tab')));
    });
    document.querySelectorAll('#mobileTabs .mtab').forEach(b => {
      b.addEventListener('click', () => switchMobileTab(b.getAttribute('data-tab')));
    });

    // 窗口尺寸变化：自动切视图
    let lastMobile = isMobile();
    window.addEventListener('resize', () => {
      const now = isMobile();
      if (now !== lastMobile) { lastMobile = now; renderCurrent(); }
    });
  }

  /* ---------------- 启动 ---------------- */
  async function boot() {
    bind();
    $('brandName').textContent = CFG.APP_NAME || '毛球财务台账';
    $('loginTitle').textContent = CFG.APP_NAME || '毛球财务台账';

    if (api.isDemo()) {
      $('demoHint').hidden = false;
      // 本地演示模式：直接进入（方便预览效果，不用输口令）
      try {
        await api.verify('maoqiu2026');
        await enterApp();
        return;
      } catch (e) {
        console.error('[boot] 演示模式自动登录失败：', e);
        var el = document.getElementById('loginError');
        if (el) { el.textContent = '自动登录失败：' + (e && e.message ? e.message : e); el.hidden = false; }
      }
    } else {
      // 云端模式：尝试用已记住的口令直接进入
      const saved = api.loadRememberedPasscode();
      if (saved) {
        try {
          await api.verify(saved);
          await enterApp();
          return;
        } catch (e) {
          api.forgetPasscode();
        }
      }
    }
    $('passInput').focus();
  }

  // 暴露给其他模块
  window.MQ.app = {
    isMobile,
    refresh: renderCurrent,
    openSettings,
    exportAll,
    switchDesktopTab,
    switchMobileTab
  };

  document.addEventListener('DOMContentLoaded', boot);
})();
