/* =============================================================
 * 毛球财务系统 · 数据访问层
 * -------------------------------------------------------------
 * 统一出口：
 *   MQ.api.verify(pass)             校验口令
 *   MQ.api.load()                   全量拉取 {trips,incomes,expenses,reimbursements}
 *   MQ.api.upsert(table, row)       新增/更新（row.id 存在即更新）
 *   MQ.api.remove(table, id)        删除
 *   MQ.api.uploadReceipt(file)      上传凭证，返回公开 URL
 *
 * 未配置 Supabase 时自动降级为「本地演示模式」，数据存 localStorage。
 * ============================================================= */
(function () {
  'use strict';

  const CFG = window.MQ_CONFIG || {};
  const REAL_MODE = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY);
  const LS = {
    PASS: 'mq_fin_passcode',
    DEMO: 'mq_fin_demo_data',
    IS_DEMO: 'mq_fin_is_demo'
  };

  let passcode = CFG.DEFAULT_PASSCODE || '';

  /* ---------------- 本地演示模式的数据 ---------------- */
  function demoEmpty() {
    return { trips: [], incomes: [], expenses: [], reimbursements: [] };
  }
  function demoRead() {
    try {
      const raw = localStorage.getItem(LS.DEMO);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* ignore */ }
    const d = demoEmpty();
    // 内置一点示例，方便第一次打开就能看到东西
    const now = new Date().toISOString();
    const tripId = 'demo-trip-1';
    d.trips.push({
      id: tripId, name: '喇叭河一日游（示例）', start_date: todayStr(-7), end_date: todayStr(-6),
      manager: '吴沛憶 Wendy', note: '演示数据，可删除', archived: false,
      created_at: now, updated_at: now
    });
    const mk = (extra) => Object.assign({ id: uid(), trip_id: tripId, created_at: now, updated_at: now }, extra);
    d.incomes.push(mk({ date: todayStr(-7), kind: '客户收款', counterparty: '张女士（2人）', amount: 1560, account: '微信', voucher_no: '', note: '' }));
    d.expenses.push(mk({ date: todayStr(-7), category: '交通', summary: '眉山—喇叭河 过路费+油费', payee: '张佳燕', amount: 378.57, pay_source: '员工垫付', advance_by: '张佳燕', reimb_no: 'BX-001', evidence: 'ETC截图' }));
    d.expenses.push(mk({ date: todayStr(-7), category: '摄影', summary: '摄影师一日工资', payee: '不想取名字', amount: 300, pay_source: '公司支付', advance_by: '', reimb_no: '', evidence: '转账截图' }));
    d.reimbursements.push(mk({
      apply_date: todayStr(-6), person: '张佳燕', dept: '运营', expense_date: todayStr(-7),
      category: '交通费', summary: '眉山—喇叭河 过路费+油费', amount: 378.57,
      pay_method: '个人垫付', invoice_type: '无票', invoice_no: 'BX-001',
      evidence_url: '', approver: '吴沛憶 Wendy', status: '审批中', pay_date: '', note: ''
    }));
    demoWrite(d);
    return d;
  }
  function demoWrite(d) {
    try { localStorage.setItem(LS.DEMO, JSON.stringify(d)); } catch (e) { /* ignore */ }
  }
  function uid() {
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }
  function todayStr(offsetDays) {
    const d = new Date();
    if (offsetDays) d.setDate(d.getDate() + offsetDays);
    return d.toISOString().slice(0, 10);
  }

  /* ---------------- 真实的 Supabase 调用 ---------------- */
  async function rpc(name, args) {
    const url = CFG.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/rpc/' + name;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'apikey': CFG.SUPABASE_ANON_KEY,
        'Authorization': 'Bearer ' + CFG.SUPABASE_ANON_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(args || {})
    });
    if (!res.ok) {
      const text = await res.text();
      let msg = text;
      try {
        const j = JSON.parse(text);
        msg = j.message || j.hint || j.error_description || text;
      } catch (e) { /* ignore */ }
      if (/PASSCODE_INVALID/.test(msg)) throw new Error('访问口令不正确');
      if (/PASSCODE_TOO_SHORT/.test(msg)) throw new Error('新口令太短（至少 4 位）');
      if (/TABLE_NOT_ALLOWED/.test(msg)) throw new Error('不支持的数据表');
      throw new Error(msg || ('请求失败 ' + res.status));
    }
    return res.json();
  }

  /* ---------------- 对外 API ---------------- */
  const api = {
    mode: REAL_MODE ? 'cloud' : 'demo',
    isDemo: () => !REAL_MODE,

    getPasscode() {
      return passcode || '';
    },
    _setPass(p) {
      passcode = p || '';
      if (CFG.REMEMBER_PASSCODE && passcode) {
        try { localStorage.setItem(LS.PASS, passcode); } catch (e) { /* ignore */ }
      }
    },
    loadRememberedPasscode() {
      if (CFG.DEFAULT_PASSCODE) return CFG.DEFAULT_PASSCODE;
      if (!CFG.REMEMBER_PASSCODE) return '';
      try { return localStorage.getItem(LS.PASS) || ''; } catch (e) { return ''; }
    },
    forgetPasscode() {
      passcode = '';
      try { localStorage.removeItem(LS.PASS); } catch (e) { /* ignore */ }
    },

    async verify(p) {
      if (!REAL_MODE) {
        // 演示模式：默认口令 maoqiu2026
        if (p === 'maoqiu2026') { this._setPass(p); return true; }
        throw new Error('演示模式口令是 maoqiu2026');
      }
      await rpc('api_verify', { p_passcode: p });
      this._setPass(p);
      return true;
    },

    async load() {
      if (!REAL_MODE) {
        // 演示模式要求先过口令
        if (!passcode) throw new Error('请先输入访问口令');
        return demoRead();
      }
      return rpc('api_load', { p_passcode: passcode });
    },

    async upsert(table, row) {
      if (!REAL_MODE) {
        const d = demoRead();
        if (!d[table]) throw new Error('未知数据表：' + table);
        const now = new Date().toISOString();
        let saved;
        if (row.id) {
          const i = d[table].findIndex(x => x.id === row.id);
          if (i >= 0) {
            saved = Object.assign({}, d[table][i], row, { updated_at: now });
            d[table][i] = saved;
          } else {
            saved = Object.assign({ created_at: now, updated_at: now }, row);
            d[table].push(saved);
          }
        } else {
          saved = Object.assign({ id: uid(), created_at: now, updated_at: now }, row);
          d[table].push(saved);
        }
        demoWrite(d);
        return saved;   // 返回带 id 的完整行（之前误返回入参）
      }
      return rpc('api_upsert', { p_passcode: passcode, p_table: table, p_row: row });
    },

    async remove(table, id) {
      if (!REAL_MODE) {
        const d = demoRead();
        d[table] = (d[table] || []).filter(x => x.id !== id);
        demoWrite(d);
        return { ok: true };
      }
      return rpc('api_delete', { p_passcode: passcode, p_table: table, p_id: id });
    },

    async changePasscode(oldPass, newPass) {
      if (!REAL_MODE) throw new Error('演示模式不支持改口令');
      const r = await rpc('api_set_passcode', { p_old: oldPass, p_new: newPass });
      this._setPass(newPass);
      return r;
    },

    /** 上传凭证图片，返回可访问 URL */
    async uploadReceipt(file) {
      if (!REAL_MODE) {
        // 演示模式：转 base64 直接塞进 localStorage（限制 1MB 内）
        if (file.size > 1024 * 1024) throw new Error('演示模式图片请小于 1MB');
        return await new Promise((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(fr.result);
          fr.onerror = reject;
          fr.readAsDataURL(file);
        });
      }
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
      const path = new Date().toISOString().slice(0, 10) + '/' + uid() + '.' + ext;
      const url = CFG.SUPABASE_URL.replace(/\/$/, '') + '/storage/v1/object/receipts/' + path;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'apikey': CFG.SUPABASE_ANON_KEY,
          'Authorization': 'Bearer ' + CFG.SUPABASE_ANON_KEY,
          'Content-Type': file.type || 'application/octet-stream',
          'x-upsert': 'true'
        },
        body: file
      });
      if (!res.ok) {
        const t = await res.text();
        throw new Error('上传失败：' + t.slice(0, 120));
      }
      return CFG.SUPABASE_URL.replace(/\/$/, '') + '/storage/v1/object/public/receipts/' + path;
    }
  };

  window.MQ = window.MQ || {};
  window.MQ.api = api;
  window.MQ.util = { uid, todayStr };
})();
