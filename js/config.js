/* =============================================================
 * 毛球财务系统 · 连接配置
 * -------------------------------------------------------------
 * 部署前只需要改这个文件里的两个值：
 *   1. SUPABASE_URL      —— Supabase 项目地址
 *   2. SUPABASE_ANON_KEY —— Supabase 项目的 anon public key
 *
 * 找不到的话：Supabase 控制台 → Project Settings → API
 *   - Project URL 就是 SUPABASE_URL
 *   - Project API keys 里的 anon / public 就是 ANON_KEY
 *
 * 两个值都留空时，系统会自动进入「本地演示模式」（数据存在浏览器里，
 * 方便你先看效果，不会连你真实的云端数据）。
 * ============================================================= */
window.MQ_CONFIG = {
  SUPABASE_URL: 'https://yymphsncljmqeayrhnnu.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable__1LLHJifFs42NmCloCoXOA_jwOkwuun',

  // 访问口令：留空则由用户在登录页输入；也可以写死方便团队直接进
  // ⚠️ 写在前端等于公开，建议留空，让员工输入
  DEFAULT_PASSCODE: '',

  // 系统名称（显示在左上角）
  APP_NAME: '毛球财务台账',

  // 是否允许在浏览器里记住口令（免登录体验）
  REMEMBER_PASSCODE: true
};
