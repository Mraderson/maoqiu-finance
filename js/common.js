/* =============================================================
 * 毛球财务系统 · 公共层
 *   - 字段/选项定义（与 supabase/schema.sql 一一对应）
 *   - 数据仓库 MQ.store（内存数据 + 增删改 + 订阅）
 *   - 通用工具：金额/日期格式化、汇总计算、弹窗、toast
 * ============================================================= */
(function () {
  'use strict';

  /* ---------------- 1. 字段与选项定义 ---------------- */
  const OPTIONS = {
    incomeKind: ['客户收款', '内部转入', '内部转出'],
    expenseCategory: ['旅行社结算', '交通', '住宿', '餐饮', '保险', '摄影', '物资', '补贴', '其他'],
    paySource: ['公司支付', '员工垫付'],
    reimbCategory: ['差旅费', '交通费', '餐费', '住宿费', '办公费', '招待费', '通讯费', '采购费', '其他'],
    dept: ['行政', '财务', '销售', '运营', '技术', '其他'],
    payMethod: ['个人垫付', '公司支付', '现金', '银行卡', '微信', '支付宝', '其他'],
    invoiceType: ['增值税专票', '增值税普票', '电子发票', '收据', '无票', '其他'],
    reimbStatus: ['待提交', '待审批', '审批中', '已批准', '已报销', '已驳回'],
    payStatus: ['未付款', '已付款']
  };

  // 报销进度配色
  const STATUS_TONE = {
    '待提交': 'gray', '待审批': 'amber', '审批中': 'blue',
    '已批准': 'blue', '已报销': 'green', '已驳回': 'red'
  };

  /* ---------------- 2. 工具函数 ---------------- */
  const util = {
    fmtMoney(n) {
      const v = Number(n || 0);
      return v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    },
    fmtDate(s) {
      if (!s) return '';
      return String(s).slice(0, 10);
    },
    today() {
      return new Date().toISOString().slice(0, 10);
    },
    esc(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },
    uid() {
      if (window.MQ.util && window.MQ.util._uid) return window.MQ.util._uid();
      return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    },
    sum(arr, key) { return arr.reduce((a, x) => a + Number(x[key] || 0), 0); },
    groupBy(arr, key) {
      const m = {};
      arr.forEach(x => { const k = x[key] || ''; (m[k] = m[k] || []).push(x); });
      return m;
    }
  };

  /* ---------------- 3. Toast / 确认框 ---------------- */
  let toastTimer = null;
  function toast(msg, type) {
    let el = document.getElementById('mq-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mq-toast';
      document.body.appendChild(el);
    }
    el.className = 'mq-toast show ' + (type || 'ok');
    el.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'mq-toast'; }, 2600);
  }

  function confirmBox(msg, onOk, okText) {
    const mask = document.createElement('div');
    mask.className = 'mq-mask';
    mask.innerHTML = `
      <div class="mq-dialog" role="dialog">
        <div class="mq-dialog-body">${util.esc(msg)}</div>
        <div class="mq-dialog-foot">
          <button class="btn ghost" data-act="cancel">取消</button>
          <button class="btn danger" data-act="ok">${util.esc(okText || '确定')}</button>
        </div>
      </div>`;
    document.body.appendChild(mask);
    mask.addEventListener('click', (e) => {
      const act = e.target && e.target.getAttribute('data-act');
      if (act === 'ok') { mask.remove(); onOk && onOk(); }
      else if (act === 'cancel' || e.target === mask) { mask.remove(); }
    });
  }

  /** 通用弹窗：传入 HTML，返回 {el, close} */
  function modal(html, opts) {
    const mask = document.createElement('div');
    mask.className = 'mq-mask';
    mask.innerHTML = `<div class="mq-modal ${(opts && opts.wide) ? 'wide' : ''}" role="dialog">${html}</div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    mask.addEventListener('click', (e) => { if (e.target === mask && !(opts && opts.sticky)) close(); });
    mask.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
    return { el: mask, close };
  }

  /* ---------------- 4. 数据仓库 ---------------- */
  const store = {
    data: { trips: [], incomes: [], expenses: [], reimbursements: [] },
    listeners: [],

    onChange(fn) { this.listeners.push(fn); },
    emit() { this.listeners.forEach(fn => { try { fn(this.data); } catch (e) { console.error(e); } }); },

    async load() {
      this.data = await window.MQ.api.load();
      this.emit();
      return this.data;
    },

    async upsert(table, row) {
      const saved = await window.MQ.api.upsert(table, row);
      const list = this.data[table];
      const idx = row.id ? list.findIndex(x => x.id === row.id) : -1;
      if (idx >= 0) list[idx] = Object.assign({}, list[idx], saved);
      else list.push(saved);
      this.emit();
      return saved;
    },

    async remove(table, id) {
      await window.MQ.api.remove(table, id);
      this.data[table] = this.data[table].filter(x => x.id !== id);
      this.emit();
    },

    tripName(id) {
      const t = this.data.trips.find(x => x.id === id);
      return t ? t.name : '（未归属团期）';
    },

    /* ---- 业务计算 ---- */

    /** 单个团期的汇总 */
    tripSummary(tripId) {
      const inc = this.data.incomes.filter(x => x.trip_id === tripId);
      const exp = this.data.expenses.filter(x => x.trip_id === tripId);
      const income = inc.filter(x => x.kind === '客户收款').reduce((a, x) => a + Number(x.amount || 0), 0);
      const expense = exp.reduce((a, x) => a + Number(x.amount || 0), 0);
      return { income, expense, profit: income - expense, incomeCount: inc.length, expenseCount: exp.length };
    },

    /** 报销单被支出明细引用后的核对信息：返回 {refs, refAmount, diff, hasRef} */
    reimbCheck(reimb) {
      // 支出明细里 reimb_no 等于本报销单据号的记录
      const refs = this.data.expenses.filter(e =>
        e.reimb_no && reimb.invoice_no && String(e.reimb_no).trim() === String(reimb.invoice_no).trim()
      );
      const refAmount = refs.reduce((a, e) => a + Number(e.amount || 0), 0);
      const diff = refs.length ? +((Number(refs[0].amount || 0)) - Number(reimb.amount || 0)).toFixed(2) : null;
      return { refs, refAmount, diff, hasRef: refs.length > 0 };
    },

    /** 支出明细行：关联报销单信息 */
    expenseReimbInfo(exp) {
      if (!exp.reimb_no) return null;
      const r = this.data.reimbursements.find(x =>
        x.invoice_no && String(x.invoice_no).trim() === String(exp.reimb_no).trim()
      );
      return r || null;
    },

    /** 全局统计 */
    overview() {
      const d = this.data;
      const income = d.incomes.filter(x => x.kind === '客户收款').reduce((a, x) => a + Number(x.amount || 0), 0);
      const expense = d.expenses.reduce((a, x) => a + Number(x.amount || 0), 0);
      const advance = d.expenses.filter(x => x.pay_source === '员工垫付').reduce((a, x) => a + Number(x.amount || 0), 0);
      const reimbTotal = d.reimbursements.reduce((a, x) => a + Number(x.amount || 0), 0);
      const byStatus = {};
      OPTIONS.reimbStatus.forEach(s => { byStatus[s] = { count: 0, amount: 0 }; });
      d.reimbursements.forEach(r => {
        const s = r.status || '待提交';
        if (!byStatus[s]) byStatus[s] = { count: 0, amount: 0 };
        byStatus[s].count++;
        byStatus[s].amount += Number(r.amount || 0);
      });
      return { income, expense, profit: income - expense, advance, reimbTotal, byStatus };
    }
  };

  /* ---------------- 5. 导出 ---------------- */
  const exporter = {
    csv(rows, headers, filename) {
      const esc = (v) => {
        const s = v == null ? '' : String(v);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      };
      const lines = [headers.map(h => esc(h.label)).join(',')];
      rows.forEach(r => lines.push(headers.map(h => esc(typeof h.get === 'function' ? h.get(r) : r[h.key])).join(',')));
      const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      this.download(blob, filename || ('导出-' + util.today() + '.csv'));
    },
    download(blob, filename) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    }
  };

  /* ---------------- 6. 导出到全局 ---------------- */
  window.MQ = window.MQ || {};
  window.MQ.OPTIONS = OPTIONS;
  window.MQ.STATUS_TONE = STATUS_TONE;
  window.MQ.util = Object.assign(window.MQ.util || {}, util);
  window.MQ.store = store;
  window.MQ.ui = { toast, confirm: confirmBox, modal };
  window.MQ.exporter = exporter;
})();
