/* 竞价 PriceLens · 演示网页交互逻辑 */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // 常量
  // ---------------------------------------------------------------------------

  const PLATFORM = {
    jd: { label: '京东', color: '#E5484D', soft: '#FDECEC' },
    taobao: { label: '淘宝', color: '#E8872C', soft: '#FDF1E4' },
    pdd: { label: '拼多多', color: '#D6336C', soft: '#FBE9F0' },
    douyin: { label: '抖音', color: '#2B3445', soft: '#ECEFF4' },
  };

  const THUMB = {
    jd: ['#FFE7E5', '#FFF3EE', '#D84545'],
    taobao: ['#FFEFD9', '#FFF8EE', '#D47C1F'],
    pdd: ['#FCE4EE', '#FFF2F7', '#C9366D'],
    douyin: ['#E8ECF3', '#F5F7FA', '#2B3445'],
  };

  const ROLE_STYLE = {
    best_value: { label: '性价比首选', color: '#0B8F6D', soft: '#E5F6EF', icon: 'sparkles' },
    low_price: { label: '低价优选', color: '#2F6FED', soft: '#EAF1FE', icon: 'tag' },
    top_rated: { label: '口碑之选', color: '#6D55E8', soft: '#EFECFF', icon: 'star' },
    best_seller: { label: '销量爆款', color: '#C2700A', soft: '#FEF2E0', icon: 'flame' },
  };

  const TREND_PALETTE = ['#0B9B78', '#3B82F6', '#E8872C', '#8B5CF6'];
  const TREND_REF_COLOR = '#9AA1AA';
  const CATEGORY_ICON = {
    headphones: 'headphones',
    keyboard: 'keyboard',
    sun: 'sun',
    coffee: 'coffee',
    toothbrush: 'toothbrush',
    bottle: 'bottle',
    box: 'box',
  };

  const STATUS_INFO = {
    live_ok: { text: '实时成功', cls: 'is-ok' },
    fallback: { text: '已回退演示', cls: 'is-warn' },
    blocked: { text: '被拦截', cls: 'is-bad' },
    error: { text: '采集异常', cls: 'is-bad' },
    demo: { text: '演示数据', cls: 'is-demo' },
  };

  const EFFECTIVE_LABELS = { demo: '演示数据', live: '实时数据', mixed: '混合数据', empty: '无有效数据' };
  const MODE_LABELS = { auto: '智能模式（实时优先，失败回退演示）', demo: '演示模式（不发起网络请求）', live: '仅实时模式（不回退）' };
  const MODE_SHORT = { auto: '智能模式', demo: '演示模式', live: '仅实时模式' };
  const QUICK_FALLBACK = ['无线耳机', '机械键盘', '防晒霜', '咖啡豆', '电动牙刷'];
  const RUN_STEPS = ['采集数据', '清洗去重', '评分推荐', '生成图表'];
  const CSV_HEADERS = ['排名', '平台', '商品名称', '店铺', '到手价(元)', '原价(元)', '折扣(%)', '销量', '销量口径', '店铺评分', '性价比分', '推荐标签', '商品标签', '近30天最低价(元)', '30天最高价(元)', '数据来源', '商品链接'];
  const COOKIE_STORE_KEY = 'pricelens.cookies.v1';
  const LOGIN_URLS = {
    jd: 'https://plogin.m.jd.com/login/login',
    taobao: 'https://login.taobao.com/member/login.jhtml',
    pdd: 'https://mobile.yangkeduo.com/login.html',
    douyin: 'https://www.douyin.com/',
  };

  const ICON_PATHS = {
    lens: '<circle cx="12" cy="12" r="5.2"/><path d="M12 2.8v2.1M12 19.1v2.1M2.8 12h2.1M19.1 12h2.1"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.4-3.4"/>',
    arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    chevronDown: '<path d="M6 9l6 6 6-6"/>',
    download: '<path d="M12 3v12M7.5 10.5L12 15l4.5-4.5M5 20h14"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9M10 6H5.5A1.5 1.5 0 004 7.5v11A1.5 1.5 0 005.5 20h11a1.5 1.5 0 001.5-1.5V14"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6v.2"/>',
    sparkles: '<path d="M12 3l1.7 5.1L18.8 9.8l-5.1 1.7L12 16.6l-1.7-5.1L5.2 9.8l5.1-1.7L12 3z"/><path d="M18.5 15.5l.7 2.1 2.1.7-2.1.7-.7 2.1-.7-2.1-2.1-.7 2.1-.7.7-2.1z"/>',
    star: '<path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8L12 3.6z" fill="currentColor" stroke="none"/>',
    starLine: '<path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8L12 3.6z"/>',
    tag: '<path d="M20.2 13.3l-6.9 6.9a2 2 0 01-2.8 0L4 13.7V4h9.7l6.5 6.5a2 2 0 010 2.8z"/><circle cx="8.4" cy="8.4" r="1.3"/>',
    flame: '<path d="M12.2 3.2c.4 3.2-1.4 4.8-2.4 6.1-1.1 1.4-1.8 2.8-1.8 4.6a4 4 0 008 0c0-2.6-1.6-4.5-3.8-6.1.2 1.5-.4 2.4-1 2.9.2-2.4-.6-5.1 1-7.5z"/><path d="M12 21a5 5 0 005-5c0-1.4-.5-2.7-1.4-3.8"/>',
    scale: '<path d="M12 3v18M5 21h14M7 7l5-2 5 2M7 7L4.2 14a3 3 0 005.6 0L7 7zM17 7l-2.8 7a3 3 0 005.6 0L17 7z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.5 2"/>',
    shield: '<path d="M12 3l7 2.8v5.4c0 4.4-2.9 7.4-7 9-4.1-1.6-7-4.6-7-9V5.8L12 3z"/><path d="M9 12l2.2 2.2L15.4 10"/>',
    layers: '<path d="M12 3.5l8.5 4.6L12 12.7 3.5 8.1 12 3.5z"/><path d="M4.5 12.2L12 16.3l7.5-4.1M4.5 16.1L12 20.2l7.5-4.1"/>',
    sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    chart: '<path d="M4 20V4M4 20h16"/><path d="M8 16v-5M12.5 16V7M17 16v-3"/>',
    terminal: '<path d="M4 6.5A2.5 2.5 0 016.5 4h11A2.5 2.5 0 0120 6.5v11a2.5 2.5 0 01-2.5 2.5h-11A2.5 2.5 0 014 17.5v-11z"/><path d="M8 9.5l3 2.5-3 2.5M13 14.5h3.5"/>',
    plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 01-12 0V8zM12 17v4"/>',
    database: '<ellipse cx="12" cy="6" rx="7.5" ry="3"/><path d="M4.5 6v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6M4.5 12v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-6"/>',
    compare: '<path d="M8 4v16M16 4v16M4 8h8M12 16h8"/><circle cx="8" cy="8" r="2" fill="currentColor" stroke="none"/><circle cx="16" cy="16" r="2" fill="currentColor" stroke="none"/>',
    alert: '<path d="M12 4l9 15.5H3L12 4z"/><path d="M12 10v4.2M12 17.2v.2"/>',
    refresh: '<path d="M20 11a8 8 0 10-2.3 6.1M20 5v6h-6"/>',
    headphones: '<path d="M4 14v-2a8 8 0 0116 0v2"/><rect x="3" y="14" width="4.5" height="7" rx="2"/><rect x="16.5" y="14" width="4.5" height="7" rx="2"/>',
    keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="3"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M8 14h8"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M4.2 4.2l1.6 1.6M18.2 18.2l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.2 19.8l1.6-1.6M18.2 5.8l1.6-1.6"/>',
    coffee: '<path d="M4 9h13v5.5A4.5 4.5 0 0112.5 19h-4A4.5 4.5 0 014 14.5V9zM17 10.5h1.5a2.5 2.5 0 010 5H17M8 3.5c0 1.3-1 1.8-1 3M12 3.5c0 1.3-1 1.8-1 3"/>',
    toothbrush: '<path d="M5 4.5h9v6H5zM6.5 10.5v9M9.5 10.5v9M12.5 10.5v9M18 4l1.5 2.2L16 10"/>',
    bottle: '<path d="M9 3h6v3h-6zM8 6h8l1 3v10a2 2 0 01-2 2H9a2 2 0 01-2-2V9l1-3zM8 12h8"/>',
    box: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3zM4 7.5l8 4.5 8-4.5M12 12v9"/>',
  };

  // ---------------------------------------------------------------------------
  // 状态与 DOM 引用
  // ---------------------------------------------------------------------------

  const state = {
    bootstrap: null,
    options: null,
    quickKeywords: QUICK_FALLBACK,
    keyword: '无线耳机',
    selectedPlatforms: new Set(['jd', 'taobao', 'pdd', 'douyin']),
    mode: 'auto',
    result: null,
    seriesMap: new Map(),
    isInitialExample: true,
    view: 'workspace',
    tableSort: 'price',
    tablePlatform: 'all',
    tableExpanded: false,
    compareIds: [],
    trendMode: 'picks',
    trendSelected: [],
    exportOpen: false,
    running: false,
    job: null,
    modalKind: null,
    modalTab: null,
    modalContent: null,
    cookies: {},
  };

  let lastFocused = null;
  let toastTimer = null;

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));

  let inputEl, formEl, clearBtn, runBtn, runLabel, runSpinner, searchErrorEl;
  let quickEl, platformEl, modeEl;
  let resultsEl, runPanel, runTitle, runSub, runEta, runBarFill, runSteps, runLog, panelSpinner;
  let dockEl, modalRoot, modalEl, modalTitle, modalSubtitle, modalBody, modalClose, toastEl;

  // ---------------------------------------------------------------------------
  // 基础工具
  // ---------------------------------------------------------------------------

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function icon(name, cls) {
    const inner = ICON_PATHS[name] || ICON_PATHS.box;
    return '<svg class="icon ' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + '</svg>';
  }

  function hydrateIcons(root) {
    $$('[data-icon]', root || document).forEach((el) => {
      if (el.dataset.iconDone) return;
      el.innerHTML = icon(el.dataset.icon);
      el.dataset.iconDone = '1';
    });
  }

  function platformLabel(id) {
    return (PLATFORM[id] && PLATFORM[id].label) || id || '未知平台';
  }

  function fmtPriceNum(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return '—';
    return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtPrice(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return '—';
    return '¥' + fmtPriceNum(num);
  }

  function fmtSales(value) {
    const num = Number(value || 0);
    if (!Number.isFinite(num) || num <= 0) return '0';
    if (num >= 1e8) return (num / 1e8).toFixed(1).replace(/\.0$/, '') + '亿';
    if (num >= 1e4) return (num / 1e4).toFixed(1).replace(/\.0$/, '') + '万';
    return Math.round(num).toLocaleString('en-US');
  }

  function fmtRating(value) {
    if (value == null || !Number.isFinite(Number(value))) return '—';
    return Number(value).toFixed(1);
  }

  function fmtDateShort(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    return m ? m[2] + '/' + m[3] : String(iso || '');
  }

  function fmtDateFull(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    return m ? m[1] + '年' + Number(m[2]) + '月' + Number(m[3]) + '日' : String(iso || '');
  }

  function fmtAxis(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return '';
    if (Math.abs(num - Math.round(num)) < 1e-6) return '¥' + Math.round(num).toLocaleString('en-US');
    return '¥' + num.toFixed(1);
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function scoreColor(score) {
    if (score >= 75) return '#0E9F6E';
    if (score >= 55) return '#E8872C';
    return '#98A2B3';
  }

  function originLong(origin) {
    return origin === 'demo' ? '演示数据' : origin === 'live' ? '实时采集' : (origin || '—');
  }

  function statusChipInfo(status) {
    return STATUS_INFO[status && status.status] || { text: status && status.status ? status.status : '未知', cls: 'is-demo' };
  }

  function productById(id) {
    if (!state.result || !state.result.products) return null;
    return state.result.products.find((p) => p.id === id) || null;
  }

  function seriesValues(id) {
    const series = state.seriesMap.get(id);
    return (series && series.values) || [];
  }

  function showToast(message, tone) {
    if (!toastEl) return;
    toastEl.classList.remove('is-warn');
    if (tone === 'warn') toastEl.classList.add('is-warn');
    toastEl.innerHTML = icon(tone === 'warn' ? 'alert' : 'check') + '<span></span>';
    toastEl.querySelector('span').textContent = message;
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 2800);
  }

  // ---------------------------------------------------------------------------
  // 初始化
  // ---------------------------------------------------------------------------

  function defaultOptions() {
    return {
      platforms: [
        { id: 'jd', label: '京东', color: '#E5484D' },
        { id: 'taobao', label: '淘宝', color: '#E8872C' },
        { id: 'pdd', label: '拼多多', color: '#D6336C' },
        { id: 'douyin', label: '抖音', color: '#2B3445' },
      ],
      modes: [
        { id: 'auto', label: '智能', hint: '实时优先，被平台拦截时自动回退演示数据' },
        { id: 'demo', label: '演示', hint: '直接使用内置样本，不发起网络请求' },
        { id: 'live', label: '实时', hint: '仅请求平台搜索页，被拦截时返回诊断，不回退' },
      ],
      default_mode: 'auto',
      default_limit: 12,
      max_keyword_len: 40,
    };
  }

  async function init() {
    inputEl = $('#keyword-input');
    formEl = $('#search-form');
    clearBtn = $('#clear-input');
    runBtn = $('#run-btn');
    runLabel = $('#run-label');
    runSpinner = $('#run-spinner');
    searchErrorEl = $('#search-error');
    quickEl = $('#quick-keywords');
    platformEl = $('#platform-toggles');
    modeEl = $('#mode-switch');
    resultsEl = $('#results');
    runPanel = $('#run-panel');
    runTitle = $('#run-title');
    runSub = $('#run-sub');
    runEta = $('#run-eta');
    runBarFill = $('#run-bar-fill');
    runSteps = $('#run-steps');
    runLog = $('#run-log');
    panelSpinner = $('#panel-spinner');
    dockEl = $('#compare-dock');
    modalRoot = $('#modal-root');
    modalEl = $('.modal', modalRoot);
    modalTitle = $('#modal-title');
    modalSubtitle = $('#modal-subtitle');
    modalBody = $('#modal-body');
    modalClose = $('#modal-close');
    toastEl = $('#toast');

    hydrateIcons();
    state.cookies = loadCookieStore();
    bindStaticEvents();
    switchView('workspace', false);

    try {
      const resp = await fetch('/api/bootstrap', { cache: 'no-store' });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error((data && data.error) || 'HTTP ' + resp.status);
      state.bootstrap = data;
      state.options = data.options || defaultOptions();
      state.quickKeywords = data.quick_keywords && data.quick_keywords.length ? data.quick_keywords : QUICK_FALLBACK;
      state.selectedPlatforms = new Set((state.options.platforms || []).map((p) => p.id));
      state.mode = state.options.default_mode || 'auto';
      state.keyword = (data.example && data.example.keyword) || '无线耳机';
      if (inputEl) inputEl.value = state.keyword;
      renderControls();
      updateClearButton();
      updateLoginBadge();
      if (data.example && data.example.result) {
        applyResult(data.example.result, { initial: true });
      } else {
        renderBootstrapError(new Error('初始化示例为空'));
      }
    } catch (err) {
      state.options = defaultOptions();
      state.quickKeywords = QUICK_FALLBACK;
      state.selectedPlatforms = new Set(['jd', 'taobao', 'pdd', 'douyin']);
      state.mode = 'auto';
      state.keyword = '无线耳机';
      if (inputEl) inputEl.value = state.keyword;
      renderControls();
      updateClearButton();
      updateLoginBadge();
      renderBootstrapError(err);
    }
  }

  // ---------------------------------------------------------------------------
  // 平台登录（Cookie 保存在本机浏览器 localStorage）
  // ---------------------------------------------------------------------------

  function loadCookieStore() {
    try {
      const raw = JSON.parse(window.localStorage.getItem(COOKIE_STORE_KEY) || '{}');
      const out = {};
      if (!raw || typeof raw !== 'object') return out;
      Object.keys(PLATFORM).forEach((id) => {
        const item = raw[id];
        if (item && typeof item.cookie === 'string' && item.cookie.trim()) {
          out[id] = {
            cookie: item.cookie.trim(),
            valid: typeof item.valid === 'boolean' ? item.valid : null,
            status: typeof item.status === 'string' ? item.status : '',
            message: typeof item.message === 'string' ? item.message : '',
            updated_at: typeof item.updated_at === 'string' ? item.updated_at : '',
          };
        }
      });
      return out;
    } catch (e) {
      return {};
    }
  }

  function persistCookies() {
    try {
      window.localStorage.setItem(COOKIE_STORE_KEY, JSON.stringify(state.cookies || {}));
    } catch (e) { /* 隐私模式等场景下忽略 */ }
  }

  function savedCookieCount() {
    return Object.keys(PLATFORM).filter((id) => state.cookies[id] && state.cookies[id].cookie).length;
  }

  function updateLoginBadge() {
    const count = savedCookieCount();
    const badge = $('#login-count');
    if (badge) badge.textContent = count + '/' + Object.keys(PLATFORM).length;
    const btn = $('#login-open');
    if (btn) btn.classList.toggle('has-login', count > 0);
  }

  function loginTimeLabel() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function normalizeCookieText(text) {
    let value = String(text == null ? '' : text).trim();
    value = value.replace(/^cookie\s*:\s*/i, '');
    return value.replace(/\r?\n+/g, ' ').replace(/\s{2,}/g, ' ').replace(/;\s*/g, '; ').replace(/;\s*$/, '').trim();
  }

  function renderLoginContent() {
    const platforms = (state.options && state.options.platforms) || defaultOptions().platforms;
    const cards = platforms.map((p) => {
      const entry = state.cookies[p.id];
      const saved = !!(entry && entry.cookie);
      let stateHtml = '<span class="login-state">未登录</span>';
      if (saved) {
        if (entry.valid === true) stateHtml = '<span class="login-state is-ok">已登录 · 验证有效</span>';
        else if (entry.valid === false) stateHtml = '<span class="login-state is-warn">已保存 · 校验未通过</span>';
        else stateHtml = '<span class="login-state">已保存 · 待验证</span>';
      }
      let msgHtml = '';
      if (saved && entry.message) {
        const cls = entry.valid === true ? ' is-ok' : entry.valid === false ? ' is-warn' : '';
        const prefix = entry.valid === true ? '验证通过：' : entry.valid === false ? '验证未通过：' : '';
        msgHtml = '<div class="login-msg' + cls + '">' + prefix + esc(entry.message) + '</div>';
      }
      const meta = saved
        ? '<div class="login-meta">Cookie 长度 ' + entry.cookie.length + (entry.updated_at ? ' · ' + esc(entry.updated_at) : '') + '</div>' + msgHtml
        : '';
      return '<section class="login-card" data-platform="' + esc(p.id) + '" style="--p-color:' + esc(p.color) + '">' +
        '<div class="login-card-head">' +
          '<div class="login-name"><i class="pdot"></i>' + esc(p.label) + '</div>' +
          stateHtml +
        '</div>' +
        '<div class="login-actions">' +
          '<a class="btn btn-ghost btn-sm" href="' + esc(LOGIN_URLS[p.id] || '#') + '" target="_blank" rel="noopener noreferrer">' + icon('external') + '打开官方登录页</a>' +
          (saved ? '<button type="button" class="btn btn-ghost btn-sm" data-action="login-clear" data-platform="' + esc(p.id) + '">退出登录</button>' : '') +
        '</div>' +
        '<textarea class="cookie-input" rows="2" placeholder="粘贴 Cookie（支持带 Cookie: 前缀或换行）" aria-label="' + esc(p.label) + ' Cookie" spellcheck="false" autocomplete="off"></textarea>' +
        '<div class="login-actions">' +
          '<button type="button" class="btn btn-dark btn-sm" data-action="login-save" data-platform="' + esc(p.id) + '">保存并验证</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="login-paste" data-platform="' + esc(p.id) + '">从剪贴板粘贴</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="login-validate" data-platform="' + esc(p.id) + '">仅验证</button>' +
        '</div>' +
        meta +
      '</section>';
    }).join('');
    return {
      title: '平台登录',
      subtitle: '官方页面登录 → 复制 Cookie → 粘贴并保存',
      body: '<ol class="login-steps">' +
          '<li><b>打开登录页</b><span>在官方页面完成登录</span></li>' +
          '<li><b>复制 Cookie</b><span>请求头 cookie 值，可带 Cookie: 前缀</span></li>' +
          '<li><b>粘贴并验证</b><span>支持一键读取剪贴板，保存后自动用于实时采集</span></li>' +
        '</ol>' +
        '<div class="login-list">' + cards + '</div>' +
        '<p class="login-note">Cookie 仅保存在本机浏览器，采集与验证时随请求发送给本服务使用，服务端不会保存。</p>',
      size: 'wide',
    };
  }

  function openLoginModal() {
    state.modalKind = 'login';
    showModalContent(renderLoginContent());
  }

  function setLoginCardBusy(card, busy, text) {
    if (!card) return;
    card.classList.toggle('is-busy', !!busy);
    $$('button, textarea', card).forEach((el) => { el.disabled = !!busy; });
    if (busy && text) {
      const st = $('.login-state', card);
      if (st) {
        st.className = 'login-state is-busy';
        st.textContent = text;
      }
    }
  }

  async function validatePlatformCookie(platform, cookie) {
    const resp = await fetch('/api/auth/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform, cookie }),
    });
    let data = null;
    try { data = await resp.json(); } catch (e) { data = null; }
    if (!resp.ok || !data || !data.ok) throw new Error((data && data.error) || ('验证接口异常（HTTP ' + resp.status + '）'));
    return data;
  }

  async function handleLoginAction(btn, action) {
    const platform = btn.dataset.platform;
    const card = btn.closest('.login-card');
    const textarea = card ? $('.cookie-input', card) : null;
    if (action === 'login-paste') {
      const clipboard = navigator.clipboard;
      if (!clipboard || typeof clipboard.readText !== 'function') {
        showToast('当前浏览器不支持读取剪贴板，请长按输入框手动粘贴', 'warn');
        if (textarea) textarea.focus();
        return;
      }
      try {
        const text = normalizeCookieText(await clipboard.readText());
        if (!text) {
          showToast('剪贴板为空或不是 Cookie 文本', 'warn');
          if (textarea) textarea.focus();
          return;
        }
        if (textarea) {
          textarea.value = text;
          textarea.focus();
          textarea.setSelectionRange(text.length, text.length);
        }
        showToast('已粘贴 Cookie，点击「保存并验证」', 'ok');
      } catch (err) {
        showToast('无法读取剪贴板，请长按输入框手动粘贴', 'warn');
        if (textarea) textarea.focus();
      }
      return;
    }
    if (action === 'login-clear') {
      delete state.cookies[platform];
      persistCookies();
      updateLoginBadge();
      refreshModal();
      showToast('已退出' + platformLabel(platform), 'ok');
      return;
    }
    const stored = state.cookies[platform] && state.cookies[platform].cookie ? state.cookies[platform].cookie : '';
    const typed = normalizeCookieText(textarea ? textarea.value : '');
    const cookie = typed || stored;
    if (!cookie) {
      showToast('请先粘贴 ' + platformLabel(platform) + ' Cookie', 'warn');
      if (textarea) textarea.focus();
      return;
    }
    const shouldSave = action === 'login-save';
    setLoginCardBusy(card, true, '正在验证登录态…');
    try {
      const data = await validatePlatformCookie(platform, cookie);
      if (shouldSave || !stored) {
        state.cookies[platform] = {
          cookie,
          valid: !!data.valid,
          status: data.status || '',
          message: data.message || '',
          updated_at: loginTimeLabel(),
        };
      } else {
        state.cookies[platform].valid = !!data.valid;
        state.cookies[platform].status = data.status || '';
        state.cookies[platform].message = data.message || '';
        state.cookies[platform].updated_at = loginTimeLabel();
      }
      persistCookies();
      updateLoginBadge();
      refreshModal();
      showToast(data.valid ? (platformLabel(platform) + ' 登录态有效') : (platformLabel(platform) + '：' + (data.message || '校验未通过')), data.valid ? 'ok' : 'warn');
    } catch (err) {
      setLoginCardBusy(card, false);
      showToast('验证失败：' + (err && err.message ? err.message : '网络错误'), 'warn');
    }
  }

  function renderBootstrapError(err) {
    if (!resultsEl) return;
    resultsEl.innerHTML = '<div class="card empty-state">' +
      '<span class="empty-icon">' + icon('alert') + '</span>' +
      '<h3>暂时无法加载初始化示例</h3>' +
      '<p>本地服务可能尚未就绪：' + esc(err && err.message ? err.message : '未知错误') + '。请确认通过 <code>python -m pricelens web</code> 启动后重试。</p>' +
      '<div class="empty-actions"><button type="button" class="btn btn-dark" data-action="reload-page">' + icon('refresh') + '重新加载</button></div>' +
      '</div>';
  }

  // ---------------------------------------------------------------------------
  // 搜索控制区
  // ---------------------------------------------------------------------------

  function renderControls() {
    const options = state.options || defaultOptions();
    quickEl.innerHTML = '<span class="quick-label">试试</span>' + state.quickKeywords.map((kw) =>
      '<button type="button" class="quick-chip" data-keyword="' + esc(kw) + '">' + esc(kw) + '</button>'
    ).join('');

    platformEl.innerHTML = (options.platforms || []).map((p) =>
      '<button type="button" class="platform-toggle" data-platform="' + esc(p.id) + '" style="--p-color:' + esc(p.color) + '" aria-pressed="false">' +
        '<span class="p-dot"></span><span class="p-name">' + esc(p.label) + '</span><span class="p-check">' + icon('check') + '</span>' +
      '</button>'
    ).join('');

    modeEl.innerHTML = (options.modes || []).map((m) =>
      '<button type="button" class="mode-btn" role="radio" data-mode="' + esc(m.id) + '" title="' + esc(m.hint || '') + '" aria-checked="false">' + esc(m.label) + '</button>'
    ).join('');

    syncControlStates();
  }

  function syncControlStates() {
    $$('.platform-toggle', platformEl).forEach((btn) => {
      const active = state.selectedPlatforms.has(btn.dataset.platform);
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.disabled = !!state.running;
    });
    $$('.mode-btn', modeEl).forEach((btn) => {
      const active = state.mode === btn.dataset.mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
      btn.disabled = !!state.running;
    });
    $$('.quick-chip', quickEl).forEach((btn) => { btn.disabled = !!state.running; });
  }

  function updateClearButton() {
    if (!clearBtn || !inputEl) return;
    clearBtn.hidden = inputEl.value.length === 0;
  }

  function showSearchError(message) {
    if (!searchErrorEl) return;
    searchErrorEl.textContent = message;
    searchErrorEl.hidden = false;
    if (formEl) {
      formEl.classList.remove('is-shaking');
      void formEl.offsetWidth;
      formEl.classList.add('is-shaking');
    }
  }

  function hideSearchError() {
    if (!searchErrorEl) return;
    searchErrorEl.hidden = true;
    searchErrorEl.textContent = '';
  }

  function updateRunningUI(running) {
    state.running = !!running;
    if (runBtn) runBtn.disabled = !!running;
    if (runLabel) runLabel.textContent = running ? '正在运行…' : '开始采集';
    if (runSpinner) runSpinner.hidden = !running;
    syncControlStates();
  }

  // ---------------------------------------------------------------------------
  // 应用结果 / 工作台渲染
  // ---------------------------------------------------------------------------

  function applyResult(result, opts) {
    const initial = !!(opts && opts.initial);
    state.result = result;
    state.isInitialExample = initial;
    state.keyword = result.meta.keyword;
    state.tableSort = result.meta.sort || 'price';
    state.tablePlatform = 'all';
    state.tableExpanded = false;
    state.compareIds = [];
    state.trendMode = 'picks';
    const trend = result.price_trend || {};
    state.seriesMap = new Map((trend.series || []).map((s) => [s.id, s]));
    const defaultIds = (trend.default_series_ids || []).filter((id) => state.seriesMap.has(id));
    if (defaultIds.length) {
      state.trendSelected = defaultIds.slice(0, 3);
    } else {
      state.trendSelected = (trend.series || []).slice(0, 3).map((s) => s.id);
    }
    state.exportOpen = false;
    if (inputEl) inputEl.value = result.meta.keyword;
    updateClearButton();
    renderWorkspace();
  }

  function renderWorkspace() {
    if (!state.result) return;
    const result = state.result;
    const hasData = !!result.meta.has_data;
    let html = renderResultHeader(result) + renderNotice(result);
    if (!hasData) {
      html += renderEmpty(result);
      resultsEl.innerHTML = html;
      renderDock();
      return;
    }
    html += renderKpis(result);
    html += renderRecommendations(result);
    html += renderInsights(result);
    html += renderCharts(result);
    html += renderTableSection(result);
    resultsEl.innerHTML = html;
    renderTrendLegend();
    paintTrendChart();
    updateCompareSelectionUI();
  }

  function renderResultHeader(result) {
    const meta = result.meta;
    const fallback = (meta.fallback_platforms || []).length > 0;
    let pillClass = 'is-demo';
    let pillText = '演示数据';
    let pillIcon = 'database';
    if (meta.mode_effective === 'live') {
      pillClass = 'is-live'; pillText = '实时采集'; pillIcon = 'shield';
    } else if (meta.mode_effective === 'mixed') {
      pillClass = 'is-mixed'; pillText = '混合数据'; pillIcon = 'layers';
    } else if (meta.mode_effective === 'empty') {
      pillClass = 'is-empty'; pillText = '无有效数据'; pillIcon = 'alert';
    } else if (fallback) {
      pillClass = 'is-fallback'; pillText = '演示数据 · 自动回退'; pillIcon = 'shield';
    }
    const hasData = !!meta.has_data;
    const platformsText = (meta.platforms || []).map(platformLabel).join(' / ');
    return '<div class="result-head">' +
      '<div class="result-head-main">' +
        '<div class="result-eyebrow">' +
          '<span class="source-pill ' + pillClass + '">' + icon(pillIcon) + esc(pillText) + '</span>' +
          (state.isInitialExample ? '<span class="example-pill">初始化示例</span>' : '') +
          '<span class="sep"></span><span>' + esc(meta.generated_at_label) + ' 生成</span>' +
          '<span class="sep"></span><span>' + esc(platformsText) + '</span>' +
        '</div>' +
        '<h2 class="result-title">「' + esc(meta.keyword) + '」比价结果</h2>' +
        '<p class="result-meta">原始 ' + meta.total_raw + ' 条 → 清洗去重后 ' + meta.total_clean + ' 款 · 剔除无效 ' + meta.invalid_removed + ' 条 · 去重 ' + meta.duplicates_removed + ' 条 · 耗时 ' + (meta.elapsed_ms / 1000).toFixed(2) + 's</p>' +
      '</div>' +
      '<div class="result-actions">' +
        '<button type="button" class="btn btn-ghost" data-action="open-sample">' + icon('database') + '数据样本与诊断</button>' +
        '<div class="export-wrap">' +
          '<button type="button" class="btn btn-ghost" data-action="toggle-export" aria-haspopup="true" aria-expanded="' + (state.exportOpen ? 'true' : 'false') + '"' + (hasData ? '' : ' disabled') + '>' + icon('download') + '导出' + icon('chevronDown') + '</button>' +
          '<div class="export-menu" id="export-menu"' + (state.exportOpen && hasData ? '' : ' hidden') + '>' +
            '<button type="button" data-action="export-csv">' + icon('download') + '导出 CSV 表格</button>' +
            '<button type="button" data-action="export-json">' + icon('download') + '导出 JSON 结果</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderNotice(result) {
    const meta = result.meta;
    const statuses = result.adapter_status || [];
    const fallback = (meta.fallback_platforms || []).length > 0;
    let tone = 'info';
    let ico = 'info';
    if (meta.mode_effective === 'live') { tone = 'ok'; ico = 'shield'; }
    else if (meta.mode_effective === 'mixed') { tone = 'warn'; ico = 'shield'; }
    else if (meta.mode_effective === 'empty') { tone = 'danger'; ico = 'alert'; }
    else if (fallback) { tone = 'warn'; ico = 'shield'; }
    const chips = statuses.map((s) => {
      const info = statusChipInfo(s);
      return '<span class="status-chip ' + info.cls + '"><i class="dot"></i>' + esc(s.label) + ' · ' + esc(info.text) + '</span>';
    }).join('');
    return '<div class="notice tone-' + tone + '">' +
      '<span class="notice-ico">' + icon(ico) + '</span>' +
      '<div class="notice-main">' +
        '<div class="notice-text">' + esc(meta.data_notice) + '</div>' +
        '<div class="notice-platforms">' + chips + '</div>' +
      '</div>' +
      '<button type="button" class="notice-action" data-action="open-diagnostics">' + icon('shield') + '采集诊断</button>' +
    '</div>';
  }

  function renderKpis(result) {
    const stats = result.stats;
    const recs = result.recommendations || [];
    const top = recs[0];
    const products = result.products || [];
    const lowest = products.find((p) => p.id === stats.lowest_product_id) || products[0];
    const avgGap = stats.avg_price ? Math.max(0, Math.round((1 - stats.min_price / stats.avg_price) * 100)) : 0;
    const platSub = (result.platform_comparison || []).map((p) => p.label + ' ' + p.count).join(' · ');
    const cards = [];

    cards.push({
      label: '最低到手价', ico: 'tag', color: '#0B9B78', soft: '#E6F6F0',
      value: '<span class="sym">¥</span>' + fmtPriceNum(stats.min_price),
      sub: lowest ? lowest.short_title + ' · ' + platformLabel(lowest.platform) : '—',
      foot: '较同组均价低 <b>' + avgGap + '%</b>',
    });
    cards.push({
      label: '同组均价', ico: 'scale', color: '#2F6FED', soft: '#EAF1FE',
      value: '<span class="sym">¥</span>' + fmtPriceNum(stats.avg_price),
      sub: stats.item_count + ' 款有效商品',
      foot: '中位数 ' + fmtPrice(stats.median_price) + ' · 最高 ' + fmtPrice(stats.max_price),
    });
    if (top) {
      cards.push({
        label: '性价比首选', ico: 'sparkles', color: '#C0720A', soft: '#FEF3E2',
        value: Number(top.value_score).toFixed(1) + '<span class="unit">分</span>',
        sub: top.short_title + ' · ' + top.platform_label,
        foot: (top.near_low ? '<b>近 30 天低价</b> · ' : '') + '到手 ' + fmtPrice(top.price),
      });
    } else {
      cards.push({
        label: '性价比首选', ico: 'sparkles', color: '#C0720A', soft: '#FEF3E2',
        value: '—', sub: '暂无推荐', foot: '—',
      });
    }
    cards.push({
      label: '覆盖平台', ico: 'layers', color: '#6D55E8', soft: '#EFECFF',
      value: stats.platform_count + '<span class="unit">个平台</span>',
      sub: platSub || '—',
      foot: '近 30 天低价 <b>' + stats.near_low_count + '</b> 款',
    });

    return '<div class="kpi-grid">' + cards.map((c) =>
      '<article class="kpi-card" style="--kpi-color:' + c.color + ';--kpi-soft:' + c.soft + '">' +
        '<div class="kpi-head"><span class="kpi-label">' + esc(c.label) + '</span><span class="kpi-icon">' + icon(c.ico) + '</span></div>' +
        '<div class="kpi-value">' + c.value + '</div>' +
        '<div class="kpi-sub" title="' + esc(c.sub) + '">' + esc(c.sub) + '</div>' +
        '<div class="kpi-foot">' + c.foot + '</div>' +
      '</article>'
    ).join('') + '</div>';
  }

  function scoreRing(score) {
    const radius = 22;
    const circumference = 2 * Math.PI * radius;
    const ratio = clamp(Number(score) || 0, 0, 100) / 100;
    const offset = circumference * (1 - ratio);
    return '<svg class="ring-svg" viewBox="0 0 52 52" aria-hidden="true">' +
      '<circle class="ring-bg" cx="26" cy="26" r="' + radius + '"></circle>' +
      '<circle class="ring-fg" cx="26" cy="26" r="' + radius + '" stroke-dasharray="' + circumference.toFixed(2) + '" stroke-dashoffset="' + offset.toFixed(2) + '"></circle>' +
    '</svg>';
  }

  function renderRecommendations(result) {
    const recs = result.recommendations || [];
    if (!recs.length) return '';
    const primary = recs[0];
    const ps = ROLE_STYLE[primary.role] || ROLE_STYLE.best_value;
    const pcolor = (PLATFORM[primary.platform] && PLATFORM[primary.platform].color) || '#888';
    const tags = (primary.tags || []).map((t) => '<span class="rec-tag ' + (t.type === 'low' ? 'is-low' : '') + '">' + esc(t.label) + '</span>').join('');
    const discount = primary.discount_pct > 0 ? '<span class="rec-discount">直降 ' + primary.discount_pct + '%</span>' : '';
    const orig = primary.original_price ? '<span class="rec-orig">' + fmtPrice(primary.original_price) + '</span>' : '';
    const sourceNote = primary.origin === 'demo' ? '演示条目 · 链接跳转平台搜索' : '实时条目 · 以平台页面为准';

    const hero = '<article class="rec-hero">' +
      '<div class="rec-hero-top">' +
        '<span class="rec-role-pill">' + icon('sparkles') + esc(primary.label) + '</span>' +
        '<div class="rec-score">' + scoreRing(primary.value_score) +
          '<div class="ring-text"><span class="ring-num">' + Number(primary.value_score).toFixed(1) + '</span><span class="ring-label">性价比分</span></div>' +
        '</div>' +
      '</div>' +
      '<h3>' + esc(primary.title) + '</h3>' +
      '<div class="rec-shop"><i class="pdot" style="--p-color:' + pcolor + '"></i><span>' + esc(primary.platform_label) + '</span><span class="divider"></span><span>' + esc(primary.shop) + '</span></div>' +
      '<div class="rec-price-row"><span class="rec-price"><span class="sym">¥</span>' + fmtPriceNum(primary.price) + '</span>' + orig + discount + '</div>' +
      '<p class="rec-reason">' + esc(primary.reason) + '</p>' +
      '<div class="rec-tags">' + tags + '</div>' +
      '<div class="rec-hero-foot">' +
        '<a class="rec-cta" href="' + esc(primary.url) + '" target="_blank" rel="noopener noreferrer">' + icon('external') + '前往' + esc(primary.platform_label) + '查看</a>' +
        '<span class="rec-source">' + esc(sourceNote) + '</span>' +
      '</div>' +
    '</article>';

    const side = recs.slice(1).map((rec) => {
      const rs = ROLE_STYLE[rec.role] || ROLE_STYLE.best_value;
      const color = (PLATFORM[rec.platform] && PLATFORM[rec.platform].color) || '#888';
      const ratingBit = rec.rating != null ? '评分 ' + Number(rec.rating).toFixed(1) : '';
      return '<a class="rec-mini" href="' + esc(rec.url) + '" target="_blank" rel="noopener noreferrer" style="--role-color:' + rs.color + ';--role-soft:' + rs.soft + '" title="' + esc(rec.reason) + '">' +
        '<div class="rec-mini-top">' +
          '<span class="rec-mini-role"><span class="role-ico">' + icon(rs.icon) + '</span>' + esc(rec.label) + '</span>' +
          '<span class="rec-mini-score">性价比 ' + Number(rec.value_score).toFixed(1) + '</span>' +
        '</div>' +
        '<div class="rec-mini-title"><span class="name">' + esc(rec.short_title) + '</span><span class="price">' + fmtPrice(rec.price) + (ratingBit ? '<small>' + ratingBit + '</small>' : '') + '</span></div>' +
        '<p class="rec-mini-reason">' + esc(rec.reason) + '</p>' +
        '<div class="rec-mini-foot">' +
          '<span class="rec-mini-platform" style="--p-color:' + color + '"><i class="pdot"></i>' + esc(rec.platform_label) + ' · ' + esc(rec.shop) + '</span>' +
          '<span class="rec-mini-more">查看 ' + icon('external') + '</span>' +
        '</div>' +
      '</a>';
    }).join('');

    return '<section class="section-block recs-section">' +
      '<div class="section-head">' +
        '<div><h2 class="section-title">性价比推荐</h2><p class="section-sub">综合价格竞争力、销量、评分、优惠力度与近 30 天低位，同型号只保留一个推荐位</p></div>' +
        '<div class="section-tools"><button type="button" class="link-btn" data-action="open-model">' + icon('info') + '评分模型</button></div>' +
      '</div>' +
      '<div class="rec-grid' + (recs.length === 1 ? ' is-single' : '') + '">' + hero + (side ? '<div class="rec-side">' + side + '</div>' : '') + '</div>' +
    '</section>';
  }

  function renderInsights(result) {
    const insights = result.insights || [];
    if (!insights.length) return '';
    const marks = [
      ['scale', '#EAF1FE', '#2F6FED'],
      ['compare', '#E6F6F0', '#0B8F6D'],
      ['clock', '#FEF2E0', '#C2700A'],
    ];
    return '<div class="insights-grid">' + insights.map((text, idx) => {
      const m = marks[idx % marks.length];
      return '<div class="insight-card">' +
        '<span class="insight-mark" style="--insight-color:' + m[2] + ';--insight-soft:' + m[1] + '">' + icon(m[0]) + '</span>' +
        '<span>' + esc(text) + '</span>' +
      '</div>';
    }).join('') + '</div>';
  }

  function renderCharts(result) {
    const trend = result.price_trend || {};
    const dates = trend.dates || [];
    const rangeText = dates.length ? fmtDateShort(dates[0]) + ' – ' + fmtDateShort(dates[dates.length - 1]) : '';
    const subText = (state.trendMode === 'platform' ? '各平台在售商品的日均价走势' : '同关键词下推荐商品的每日到手价对比') + (rangeText ? ' · ' + rangeText : '');
    const trendCard = '<article class="card chart-card trend-card">' +
      '<div class="card-head">' +
        '<div><h3 class="card-title">30 天价格趋势</h3><p class="card-sub" id="trend-subtitle">' + esc(subText) + '</p></div>' +
        '<div class="segmented" role="group" aria-label="趋势图模式">' +
          '<button type="button" data-action="trend-mode" data-mode="picks" class="' + (state.trendMode === 'picks' ? 'is-active' : '') + '" aria-pressed="' + (state.trendMode === 'picks') + '">推荐商品</button>' +
          '<button type="button" data-action="trend-mode" data-mode="platform" class="' + (state.trendMode === 'platform' ? 'is-active' : '') + '" aria-pressed="' + (state.trendMode === 'platform') + '">平台均价</button>' +
        '</div>' +
      '</div>' +
      '<div class="trend-legend" id="trend-legend"></div>' +
      '<div class="chart-wrap" id="trend-chart"></div>' +
      '<div class="chart-foot"><span class="trend-note">' + esc(trend.trend_note || '') + '</span><span class="chart-hint">悬停查看每日价格 · 单位：人民币元</span></div>' +
    '</article>';
    return '<div class="charts-grid">' + trendCard + renderPlatformBars(result) + '</div>';
  }

  function renderPlatformBars(result) {
    const rows = result.platform_comparison || [];
    const stats = result.stats || {};
    if (!rows.length) return '';
    const maxVal = Math.max(Number(stats.avg_price) || 0, ...rows.map((r) => Number(r.avg_price) || 0), 1);
    const scaleMax = maxVal * 1.06;
    const bars = rows.map((r) => {
      const color = (PLATFORM[r.platform] && PLATFORM[r.platform].color) || r.color || '#888';
      const avgPct = clamp((r.avg_price / scaleMax) * 100, 4, 100);
      const minPct = clamp((r.min_price / scaleMax) * 100, 0, 100);
      return '<div class="platform-row" style="--p-color:' + color + '">' +
        '<div class="pr-top"><span class="pr-name"><i class="pdot"></i>' + esc(r.label) + '</span><span class="pr-avg"><small>均价</small>' + fmtPrice(r.avg_price) + '</span></div>' +
        '<div class="p-track"><div class="p-bar" style="--w:' + avgPct.toFixed(1) + '%"></div><span class="p-min-marker" style="--m:' + minPct.toFixed(1) + '%" title="平台最低价 ' + fmtPrice(r.min_price) + '"></span></div>' +
        '<div class="pr-meta"><span>最低 <b>' + fmtPrice(r.min_price) + '</b> · ' + esc(r.min_product_short) + '</span><span>' + r.count + ' 款 · 评分 <b>' + (r.avg_rating != null ? Number(r.avg_rating).toFixed(2) : '—') + '</b></span></div>' +
      '</div>';
    }).join('');

    const cheapest = rows.reduce((a, b) => (a.avg_price <= b.avg_price ? a : b));
    const gap = stats.avg_price ? Math.max(0, Math.round((1 - cheapest.avg_price / stats.avg_price) * 100)) : 0;
    const rated = rows.filter((r) => r.avg_rating != null).slice().sort((a, b) => b.avg_rating - a.avg_rating)[0];
    let summary = '<div>' + icon('tag') + '<span><b>' + esc(cheapest.label) + '</b> 均价最低（' + fmtPrice(cheapest.avg_price) + '），较全组均价低 ' + gap + '%</span></div>';
    if (rated && rows.length > 1) {
      summary += '<div>' + icon('starLine') + '<span><b>' + esc(rated.label) + '</b> 平均评分最高（' + Number(rated.avg_rating).toFixed(2) + '），' + rated.count + ' 款在售</span></div>';
    } else if (rated) {
      summary += '<div>' + icon('starLine') + '<span>平均评分 <b>' + Number(rated.avg_rating).toFixed(2) + '</b> · 平均性价比 <b>' + Number(stats.avg_score).toFixed(1) + '</b></span></div>';
    }

    return '<article class="card chart-card compare-card">' +
      '<div class="card-head"><div><h3 class="card-title">平台横向对比</h3><p class="card-sub">均价条与最低价刻度，一眼看出各平台价格带</p></div></div>' +
      '<div class="platform-bars">' + bars + '</div>' +
      '<div class="platform-summary">' + summary + '</div>' +
      '<div class="compare-footnote"><span class="legend-inline"><i class="bar-key"></i>条长 = 平台均价</span><span class="legend-inline"><i class="line-key"></i>刻度 = 平台最低价</span></div>' +
    '</article>';
  }

  // ---------------------------------------------------------------------------
  // 趋势图
  // ---------------------------------------------------------------------------

  function trendData() {
    const trend = (state.result && state.result.price_trend) || {};
    const dates = trend.dates || [];
    if (state.trendMode === 'platform') {
      const lines = (trend.platform_series || []).map((ps) => ({
        id: 'platform:' + ps.platform,
        name: ps.label,
        platformLabel: '平台均价',
        values: ps.values || [],
        color: (PLATFORM[ps.platform] && PLATFORM[ps.platform].color) || '#888888',
        isRef: false,
      }));
      return {
        dates,
        lines,
        ref: { name: '全组均价', values: trend.group_avg || [], color: TREND_REF_COLOR },
      };
    }
    const all = trend.series || [];
    const byId = new Map(all.map((s) => [s.id, s]));
    const active = state.trendSelected.map((id) => byId.get(id)).filter(Boolean).slice(0, 4);
    const lines = active.map((s, idx) => ({
      id: s.id,
      name: s.short_title,
      platformLabel: (PLATFORM[s.platform] && PLATFORM[s.platform].label) || s.platform_label || '',
      values: s.values || [],
      color: TREND_PALETTE[idx % TREND_PALETTE.length],
      isRef: false,
    }));
    return {
      dates,
      lines,
      ref: { name: '同组均价', values: trend.group_avg || [], color: TREND_REF_COLOR },
    };
  }

  function niceNum(range, round) {
    if (!(range > 0)) return 1;
    const exp = Math.floor(Math.log10(range));
    const frac = range / Math.pow(10, exp);
    let nice;
    if (round) nice = frac < 1.5 ? 1 : frac < 3 ? 2 : frac < 7 ? 5 : 10;
    else nice = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10;
    return nice * Math.pow(10, exp);
  }

  function niceScale(min, max, target) {
    let lo = min;
    let hi = max;
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = 0; hi = 100; }
    if (Math.abs(hi - lo) < 1e-9) {
      const pad = Math.max(1, Math.abs(lo) * 0.1);
      lo -= pad; hi += pad;
    }
    const range = niceNum(hi - lo, false);
    const step = niceNum(range / Math.max(1, (target || 5) - 1), true);
    const niceMin = Math.floor(lo / step) * step;
    const niceMax = Math.ceil(hi / step) * step;
    const ticks = [];
    for (let v = niceMin; v <= niceMax + step * 1e-6; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
    return { min: niceMin, max: niceMax, step, ticks };
  }

  function smoothPath(points) {
    if (!points.length) return '';
    if (points.length === 1) return 'M' + points[0].x.toFixed(2) + ',' + points[0].y.toFixed(2);
    const tension = 0.85 / 6;
    let d = 'M' + points[0].x.toFixed(2) + ',' + points[0].y.toFixed(2);
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i - 1] || points[i];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[i + 2] || p2;
      const c1x = p1.x + (p2.x - p0.x) * tension;
      const c1y = p1.y + (p2.y - p0.y) * tension;
      const c2x = p2.x - (p3.x - p1.x) * tension;
      const c2y = p2.y - (p3.y - p1.y) * tension;
      d += ' C' + c1x.toFixed(2) + ',' + c1y.toFixed(2) + ' ' + c2x.toFixed(2) + ',' + c2y.toFixed(2) + ' ' + p2.x.toFixed(2) + ',' + p2.y.toFixed(2);
    }
    return d;
  }

  function updateTrendSubtitle() {
    const el = document.getElementById('trend-subtitle');
    if (!el || !state.result) return;
    const dates = (state.result.price_trend && state.result.price_trend.dates) || [];
    const rangeText = dates.length ? fmtDateShort(dates[0]) + ' – ' + fmtDateShort(dates[dates.length - 1]) : '';
    const text = (state.trendMode === 'platform' ? '各平台在售商品的日均价走势' : '同关键词下推荐商品的每日到手价对比') + (rangeText ? ' · ' + rangeText : '');
    el.textContent = text;
  }

  function updateTrendModeButtons() {
    $$('#results [data-action="trend-mode"]').forEach((btn) => {
      const active = btn.dataset.mode === state.trendMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function setTrendMode(mode) {
    if (mode !== 'picks' && mode !== 'platform') return;
    if (state.trendMode === mode) return;
    state.trendMode = mode;
    updateTrendModeButtons();
    updateTrendSubtitle();
    renderTrendLegend();
    paintTrendChart();
  }

  function addTrendSeries(id) {
    if (!id) return;
    if (state.trendSelected.includes(id)) return;
    if (state.trendSelected.length >= 4) {
      showToast('最多同时对比 4 款商品', 'warn');
      return;
    }
    state.trendSelected.push(id);
    renderTrendLegend();
    paintTrendChart();
  }

  function removeTrendSeries(id) {
    if (state.trendSelected.length <= 1) {
      showToast('至少保留 1 款商品用于趋势对比', 'warn');
      return;
    }
    state.trendSelected = state.trendSelected.filter((x) => x !== id);
    renderTrendLegend();
    paintTrendChart();
  }

  function renderTrendLegend() {
    const el = document.getElementById('trend-legend');
    if (!el || !state.result) return;
    const trend = state.result.price_trend || {};
    if (state.trendMode === 'platform') {
      const chips = (trend.platform_series || []).map((ps) => {
        const color = (PLATFORM[ps.platform] && PLATFORM[ps.platform].color) || '#888';
        return '<span class="legend-chip static" style="--l-color:' + color + '"><i class="l-dot"></i><span class="l-name">' + esc(ps.label) + '</span></span>';
      }).join('');
      const ref = (trend.platform_series || []).length > 1 ? '<span class="legend-chip legend-ref"><i class="l-dot"></i>全组均价</span>' : '';
      el.innerHTML = chips + ref;
      return;
    }
    const all = trend.series || [];
    const byId = new Map(all.map((s) => [s.id, s]));
    const active = state.trendSelected.map((id) => byId.get(id)).filter(Boolean);
    let html = active.map((s, idx) => {
      const color = TREND_PALETTE[idx % TREND_PALETTE.length];
      return '<span class="legend-chip" style="--l-color:' + color + '" title="' + esc(s.title) + '">' +
        '<i class="l-dot"></i><span class="l-name">' + esc(s.short_title) + '</span>' +
        '<span class="l-plat">' + esc(platformLabel(s.platform)) + '</span>' +
        '<button type="button" class="l-x" data-action="trend-remove" data-id="' + esc(s.id) + '" aria-label="移除 ' + esc(s.short_title) + '">' + icon('close') + '</button>' +
      '</span>';
    }).join('');
    html += '<span class="legend-chip legend-ref"><i class="l-dot"></i>同组均价</span>';
    const inactive = all.filter((s) => !state.trendSelected.includes(s.id));
    if (active.length >= 4) {
      html += '<span class="trend-add"><select disabled aria-label="最多同时对比 4 款商品"><option>已达 4 款上限</option></select></span>';
    } else if (inactive.length) {
      html += '<span class="trend-add"><select id="trend-add-select" aria-label="添加趋势对比商品"><option value="">＋ 添加对比商品</option>' +
        inactive.map((s) => '<option value="' + esc(s.id) + '">' + esc(s.short_title) + ' · ' + esc(platformLabel(s.platform)) + ' · ' + fmtPrice(s.current) + '</option>').join('') +
      '</select></span>';
    }
    el.innerHTML = html;
  }

  function paintTrendChart() {
    const container = document.getElementById('trend-chart');
    if (!container || !state.result) return;
    const data = trendData();
    const dates = data.dates || [];
    const lines = (data.lines || []).filter((l) => l.values && l.values.length > 1);
    if (!lines.length || !dates.length) {
      container.innerHTML = '<div style="padding:48px 12px;text-align:center;color:var(--ink-3);font-size:13px">当前没有可展示的趋势数据。</div>';
      return;
    }
    const n = Math.min(dates.length, ...lines.map((l) => l.values.length));
    const ref = data.ref && data.ref.values && data.ref.values.length >= n ? data.ref : null;

    const allValues = [];
    lines.forEach((l) => { for (let i = 0; i < n; i++) allValues.push(l.values[i]); });
    if (ref) for (let i = 0; i < n; i++) allValues.push(ref.values[i]);
    const rawMin = Math.min.apply(null, allValues);
    const rawMax = Math.max.apply(null, allValues);
    const pad = Math.max(0.5, (rawMax - rawMin) * 0.08);
    const scale = niceScale(rawMin - pad, rawMax + pad, 5);

    // 让 viewBox 宽度贴近容器实际像素宽度（约 1:1 映射），避免小屏上 SVG 文字被等比缩小到不可读
    const cw = container.clientWidth || 760;
    const W = Math.max(300, Math.min(900, Math.round(cw)));
    const compact = W < 520;
    const H = compact ? 252 : 318;
    const m = compact ? { top: 14, right: 12, bottom: 28, left: 42 } : { top: 16, right: 18, bottom: 30, left: 50 };
    const innerW = W - m.left - m.right;
    const innerH = H - m.top - m.bottom;
    const stepX = innerW / (n - 1);
    const x = (i) => m.left + stepX * i;
    const y = (v) => m.top + innerH * (1 - (v - scale.min) / (scale.max - scale.min || 1));

    const parts = [];
    parts.push('<svg class="trend-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="30 天价格趋势折线图">');
    parts.push('<defs><linearGradient id="trendAreaGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="' + lines[0].color + '" stop-opacity="0.16"/><stop offset="100%" stop-color="' + lines[0].color + '" stop-opacity="0"/></linearGradient></defs>');

    scale.ticks.forEach((tick) => {
      const yy = y(tick);
      const baseCls = Math.abs(tick - scale.min) < 1e-6 ? ' is-base' : '';
      parts.push('<line class="grid-line' + baseCls + '" x1="' + m.left + '" y1="' + yy.toFixed(2) + '" x2="' + (W - m.right) + '" y2="' + yy.toFixed(2) + '"/>');
      parts.push('<text class="axis-label" x="' + (m.left - 9) + '" y="' + (yy + 3.6).toFixed(2) + '" text-anchor="end">' + fmtAxis(tick, scale.step) + '</text>');
    });

    const xIdx = Array.from(new Set([0, Math.round((n - 1) * 0.25), Math.round((n - 1) * 0.5), Math.round((n - 1) * 0.75), n - 1])).filter((i) => i >= 0 && i < n);
    xIdx.forEach((i) => {
      let anchor = 'middle';
      if (i === 0) anchor = 'start';
      if (i === n - 1) anchor = 'end';
      parts.push('<text class="axis-label" x="' + x(i).toFixed(2) + '" y="' + (H - 8) + '" text-anchor="' + anchor + '">' + esc(fmtDateShort(dates[i])) + '</text>');
    });

    const linePoints = lines.map((line) => {
      const pts = [];
      for (let i = 0; i < n; i++) pts.push({ x: x(i), y: y(line.values[i]) });
      return pts;
    });

    if (state.trendMode === 'picks') {
      const firstPts = linePoints[0];
      const baseY = m.top + innerH;
      const areaD = smoothPath(firstPts) + ' L' + firstPts[firstPts.length - 1].x.toFixed(2) + ',' + baseY + ' L' + firstPts[0].x.toFixed(2) + ',' + baseY + ' Z';
      parts.push('<path class="chart-area" d="' + areaD + '" fill="url(#trendAreaGrad)"/>');
    }

    if (ref) {
      const refPts = [];
      for (let i = 0; i < n; i++) refPts.push({ x: x(i), y: y(ref.values[i]) });
      parts.push('<path class="chart-line is-ref" d="' + smoothPath(refPts) + '" stroke="' + ref.color + '"/>');
    }

    lines.forEach((line, idx) => {
      const pts = linePoints[idx];
      parts.push('<path class="chart-line" pathLength="1" d="' + smoothPath(pts) + '" stroke="' + line.color + '" style="animation-delay:' + (idx * 0.08).toFixed(2) + 's"/>');
      const last = pts[pts.length - 1];
      parts.push('<circle class="chart-end-dot" cx="' + last.x.toFixed(2) + '" cy="' + last.y.toFixed(2) + '" r="4" fill="' + line.color + '" style="animation-delay:' + (0.55 + idx * 0.08).toFixed(2) + 's"/>');
    });

    parts.push('<g id="trend-hover-layer"></g>');
    parts.push('<rect id="trend-hover-capture" x="' + m.left + '" y="' + m.top + '" width="' + innerW + '" height="' + innerH + '" fill="transparent" style="cursor:crosshair"/>');
    parts.push('</svg>');
    parts.push('<div class="chart-tooltip" id="trend-tooltip"></div>');
    container.innerHTML = parts.join('');

    const svg = $('svg.trend-svg', container);
    const capture = $('#trend-hover-capture', container);
    const hoverLayer = $('#trend-hover-layer', container);
    const tooltip = $('#trend-tooltip', container);
    if (!svg || !capture || !hoverLayer || !tooltip) return;

    const showAt = (idx) => {
      const i = clamp(idx, 0, n - 1);
      const xx = x(i);
      let hover = '<line class="hover-line" x1="' + xx.toFixed(2) + '" y1="' + m.top + '" x2="' + xx.toFixed(2) + '" y2="' + (m.top + innerH) + '"/>';
      lines.forEach((line, lineIdx) => {
        const yy = y(line.values[i]);
        hover += '<circle class="hover-dot" cx="' + xx.toFixed(2) + '" cy="' + yy.toFixed(2) + '" r="4.4" fill="' + line.color + '"/>';
        const pts = linePoints[lineIdx];
        if (pts && pts[i]) {
          hover += '<circle cx="' + xx.toFixed(2) + '" cy="' + pts[i].y.toFixed(2) + '" r="9" fill="' + line.color + '" opacity="0.12"/>';
        }
      });
      if (ref) {
        hover += '<circle class="hover-dot" cx="' + xx.toFixed(2) + '" cy="' + y(ref.values[i]).toFixed(2) + '" r="3" fill="' + ref.color + '"/>';
      }
      hoverLayer.innerHTML = hover;

      const rows = lines.map((line) => {
        const plat = line.platformLabel ? '<span style="opacity:.55;font-weight:500"> · ' + esc(line.platformLabel) + '</span>' : '';
        return '<div class="tt-row"><span class="tt-name"><i class="tt-dot" style="background:' + line.color + '"></i>' + esc(line.name) + plat + '</span><span class="tt-val">' + fmtPrice(line.values[i]) + '</span></div>';
      }).join('');
      const refRow = ref ? '<div class="tt-row is-ref"><span class="tt-name">' + esc(ref.name) + '</span><span class="tt-val">' + fmtPrice(ref.values[i]) + '</span></div>' : '';
      tooltip.innerHTML = '<div class="tt-date">' + esc(fmtDateFull(dates[i])) + '</div>' + rows + refRow;
      tooltip.classList.add('is-visible');

      const svgRect = svg.getBoundingClientRect();
      const wrapRect = container.getBoundingClientRect();
      const px = (xx / W) * svgRect.width;
      const tw = tooltip.offsetWidth || 180;
      let left = px + 14;
      if (left + tw > wrapRect.width - 4) left = px - tw - 14;
      left = clamp(left, 4, Math.max(4, wrapRect.width - tw - 4));
      tooltip.style.left = left.toFixed(1) + 'px';
    };

    capture.addEventListener('pointermove', (evt) => {
      const rect = svg.getBoundingClientRect();
      if (!rect.width) return;
      const svgX = ((evt.clientX - rect.left) / rect.width) * W;
      const idx = Math.round((svgX - m.left) / stepX);
      showAt(idx);
    });
    capture.addEventListener('pointerleave', () => {
      tooltip.classList.remove('is-visible');
      hoverLayer.innerHTML = '';
    });
  }

  // ---------------------------------------------------------------------------
  // 商品表格与对比
  // ---------------------------------------------------------------------------

  function getFilteredProducts() {
    const all = (state.result && state.result.products) || [];
    const list = all.filter((p) => state.tablePlatform === 'all' || p.platform === state.tablePlatform);
    const sort = state.tableSort;
    list.sort((a, b) => {
      if (sort === 'value') return (b.value_score - a.value_score) || (a.price - b.price);
      if (sort === 'sales') return (b.sales - a.sales) || (a.price - b.price);
      if (sort === 'rating') return ((b.rating == null ? -1 : b.rating) - (a.rating == null ? -1 : a.rating)) || (a.price - b.price);
      return (a.price - b.price) || (b.value_score - a.value_score);
    });
    return list;
  }

  function sparklineSvg(values, color, nearLow, width, height) {
    if (!values || values.length < 2) return '';
    const w = width || 64;
    const h = height || 24;
    const padX = 3;
    const padY = 4.5;
    const min = Math.min.apply(null, values);
    const max = Math.max.apply(null, values);
    const span = max - min || 1;
    const pts = values.map((v, i) => ({
      x: padX + ((w - padX * 2) * i) / (values.length - 1),
      y: padY + (h - padY * 2) * (1 - (v - min) / span),
    }));
    const line = pts.map((p, i) => (i ? 'L' : 'M') + p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ');
    const end = pts[pts.length - 1];
    const area = line + ' L' + end.x.toFixed(1) + ',' + (h - 1) + ' L' + pts[0].x.toFixed(1) + ',' + (h - 1) + ' Z';
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '" aria-hidden="true">' +
      '<path d="' + area + '" fill="' + color + '" opacity="0.10"/>' +
      '<path d="' + line + '" fill="none" stroke="' + color + '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="' + end.x.toFixed(1) + '" cy="' + end.y.toFixed(1) + '" r="2.4" fill="' + (nearLow ? '#0E9F6E' : color) + '" stroke="#fff" stroke-width="1.2"/>' +
    '</svg>';
  }

  function renderTableSection() {
    const result = state.result;
    if (!result || !result.products || !result.products.length) return '';
    const all = result.products;
    const present = Array.from(new Set(all.map((p) => p.platform)));
    if (state.tablePlatform !== 'all' && !present.includes(state.tablePlatform)) state.tablePlatform = 'all';
    const list = getFilteredProducts();
    const visible = state.tableExpanded ? list : list.slice(0, 8);
    const catIcon = CATEGORY_ICON[result.meta.icon] || 'box';
    const sortOptions = [['price', '价格从低到高'], ['value', '性价比从高到低'], ['sales', '销量从高到低'], ['rating', '店铺评分从高到低']];

    const rows = visible.map((p, idx) => {
      const plat = PLATFORM[p.platform] || { label: platformLabel(p.platform), color: '#888888' };
      const thumb = THUMB[p.platform] || THUMB.jd;
      const rec = p.recommendation;
      const rs = rec ? (ROLE_STYLE[rec.role] || ROLE_STYLE.best_value) : null;
      const selected = state.compareIds.includes(p.id);
      const ratingCell = p.rating != null
        ? '<span class="star">' + icon('star') + '</span>' + Number(p.rating).toFixed(1)
        : '<span class="none">—</span>';
      const basis = p.sales_basis && p.sales_basis !== '销量' ? '<span class="basis">' + esc(p.sales_basis) + '</span>' : '';
      const trendCap = p.near_low ? '近30天低价' : '30天低 ' + fmtPrice(p.low_30d);
      return '<tr data-id="' + esc(p.id) + '" class="' + (selected ? 'is-selected' : '') + '">' +
        '<td><button type="button" class="compare-check" role="checkbox" aria-checked="' + selected + '" aria-label="选择 ' + esc(p.short_title) + ' 加入对比" data-action="toggle-compare" data-id="' + esc(p.id) + '">' + icon('check') + '</button></td>' +
        '<td><div class="prod-cell">' +
          '<span class="thumb" style="--thumb-a:' + thumb[0] + ';--thumb-b:' + thumb[1] + ';--thumb-ink:' + thumb[2] + '">' + icon(catIcon) + '</span>' +
          '<div class="prod-info"><div class="prod-title" title="' + esc(p.title) + '">' + esc(p.title) + '</div><div class="prod-shop" title="' + esc(p.shop) + '">' + esc(p.shop) + '</div></div>' +
        '</div></td>' +
        '<td><span class="plat-badge"><i class="plat-dot" style="background:' + plat.color + '"></i>' + esc(plat.label) + '</span></td>' +
        '<td class="num price-cell"><span class="now">' + fmtPrice(p.price) + '</span>' + (p.original_price ? '<span class="was">' + fmtPrice(p.original_price) + '</span>' : '') + '</td>' +
        '<td class="num sales-cell">' + fmtSales(p.sales) + basis + '</td>' +
        '<td class="num rating-cell">' + ratingCell + '</td>' +
        '<td><div class="spark-wrap">' + sparklineSvg(seriesValues(p.id), plat.color, p.near_low, 64, 24) + '<span class="trend-cap ' + (p.near_low ? 'is-low' : '') + '">' + esc(trendCap) + '</span></div></td>' +
        '<td class="num value-cell"><div class="score-row"><span class="score-num">' + Number(p.value_score).toFixed(1) + '</span><span class="score-meter" style="--s:' + clamp(p.value_score, 0, 100) + '%;--score-color:' + scoreColor(p.value_score) + '"><i></i></span></div>' +
          (rec && rs ? '<span class="role-chip" style="--role-color:' + rs.color + ';--role-soft:' + rs.soft + '">' + icon(rs.icon) + esc(rec.label) + '</span>' : '') +
        '</td>' +
        '<td><a class="row-link" href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer" aria-label="打开 ' + esc(p.short_title) + ' 的商品链接" title="' + (p.origin === 'demo' ? '演示条目：跳转平台搜索页' : '打开商品链接') + '">' + icon('external') + '</a></td>' +
      '</tr>';
    }).join('');

    const filterHtml = ['all'].concat(present).map((pid) => {
      const label = pid === 'all' ? '全部' : platformLabel(pid);
      return '<button type="button" class="filter-chip ' + (state.tablePlatform === pid ? 'is-active' : '') + '" data-action="filter-platform" data-platform="' + esc(pid) + '">' + esc(label) + '</button>';
    }).join('');
    const sortHtml = sortOptions.map(([value, label]) => '<option value="' + value + '"' + (state.tableSort === value ? ' selected' : '') + '>' + label + '</option>').join('');
    const sub = list.length + ' 款商品 · ' + (state.tablePlatform === 'all' ? '全部平台' : platformLabel(state.tablePlatform)) + ' · 勾选 2–3 款可并排对比';
    const foot = list.length > 8
      ? '<div class="table-foot"><button type="button" class="expand-btn ' + (state.tableExpanded ? 'is-expanded' : '') + '" data-action="toggle-expand">' + (state.tableExpanded ? '收起，仅看前 8 款' : '展开全部 ' + list.length + ' 款商品') + icon('chevronDown') + '</button></div>'
      : '';

    return '<section id="table-section" class="section-block">' +
      '<div class="card table-card">' +
        '<div class="table-head">' +
          '<div><h2 class="section-title">商品横向对比</h2><p class="section-sub">' + esc(sub) + '</p></div>' +
          '<div class="table-controls">' +
            '<div class="filter-chips" role="group" aria-label="按平台筛选">' + filterHtml + '</div>' +
            '<label class="select-pill"><span class="sr-only">排序方式</span><select id="table-sort" aria-label="排序方式">' + sortHtml + '</select></label>' +
          '</div>' +
        '</div>' +
        '<div class="table-scroll"><table class="product-table">' +
          '<thead><tr>' +
            '<th class="col-check"><span class="sr-only">加入对比</span></th>' +
            '<th>商品</th><th>平台</th><th class="num">到手价</th><th class="num">销量</th><th class="num">店铺评分</th><th>近 30 天</th><th class="num">性价比</th><th><span class="sr-only">链接</span></th>' +
          '</tr></thead>' +
          '<tbody>' + rows + '</tbody>' +
        '</table></div>' +
        foot +
      '</div>' +
    '</section>';
  }

  function rerenderTableSection() {
    const el = document.getElementById('table-section');
    if (!el) return;
    el.outerHTML = renderTableSection();
    updateCompareSelectionUI();
  }

  function renderDock() {
    if (!dockEl) return;
    const hasData = state.result && state.result.meta && state.result.meta.has_data;
    const selected = state.compareIds.map(productById).filter(Boolean);
    if (!hasData || !selected.length) {
      dockEl.hidden = true;
      dockEl.innerHTML = '';
      document.body.classList.remove('has-dock');
      return;
    }
    const items = selected.map((p) => {
      const color = (PLATFORM[p.platform] && PLATFORM[p.platform].color) || '#888';
      return '<span class="dock-item" style="--p-color:' + color + '">' +
        '<i class="pdot"></i><span class="name">' + esc(p.short_title) + '</span>' +
        '<button type="button" data-action="remove-compare" data-id="' + esc(p.id) + '" aria-label="移除 ' + esc(p.short_title) + '">' + icon('close') + '</button>' +
      '</span>';
    }).join('');
    const hint = selected.length < 2 ? '<span class="dock-hint">再选 1 款即可对比</span>' : '';
    dockEl.innerHTML = '<div class="dock-items">' + items + '</div>' +
      '<span class="dock-count">已选 <b>' + selected.length + '</b>/3</span>' +
      '<div class="dock-actions">' + hint +
        '<button type="button" class="btn btn-dark btn-sm" data-action="open-compare"' + (selected.length < 2 ? ' disabled' : '') + '>' + icon('compare') + '开始对比</button>' +
      '</div>';
    dockEl.hidden = false;
    document.body.classList.add('has-dock');
  }

  function updateCompareSelectionUI() {
    const section = document.getElementById('table-section');
    if (section) {
      $$('tbody tr[data-id]', section).forEach((tr) => {
        const on = state.compareIds.includes(tr.dataset.id);
        tr.classList.toggle('is-selected', on);
        const btn = $('.compare-check', tr);
        if (btn) btn.setAttribute('aria-checked', String(on));
      });
    }
    renderDock();
  }

  function toggleCompare(id) {
    if (!productById(id)) return;
    if (state.compareIds.includes(id)) {
      state.compareIds = state.compareIds.filter((x) => x !== id);
    } else if (state.compareIds.length >= 3) {
      showToast('最多同时对比 3 款商品', 'warn');
      return;
    } else {
      state.compareIds.push(id);
    }
    updateCompareSelectionUI();
  }

  function renderEmpty(result) {
    return '<div class="card empty-state">' +
      '<span class="empty-icon">' + icon('alert') + '</span>' +
      '<h3>本次实时采集没有拿到有效商品</h3>' +
      '<p>' + esc(result.meta.data_notice) + '</p>' +
      '<div class="empty-actions">' +
        '<button type="button" class="btn btn-dark" data-action="run-demo-current">' + icon('database') + '用演示模式查看示例结果</button>' +
        '<button type="button" class="btn btn-ghost" data-action="open-diagnostics">' + icon('shield') + '查看采集诊断</button>' +
      '</div>' +
    '</div>';
  }

  // ---------------------------------------------------------------------------
  // 弹窗内容
  // ---------------------------------------------------------------------------

  function showModalContent(content) {
    if (!content) return;
    state.modalContent = content;
    modalEl.classList.toggle('is-wide', content.size === 'wide');
    modalEl.classList.toggle('is-narrow', content.size === 'narrow');
    modalTitle.textContent = content.title || '';
    modalSubtitle.textContent = content.subtitle || '';
    modalSubtitle.hidden = !content.subtitle;
    modalBody.innerHTML = content.body || '';
    if (modalRoot.hidden) {
      lastFocused = document.activeElement;
      modalRoot.hidden = false;
      document.body.classList.add('modal-open');
      requestAnimationFrame(() => {
        if (modalClose) {
          try { modalClose.focus({ preventScroll: true }); } catch (e) { modalClose.focus(); }
        }
      });
    } else {
      modalBody.scrollTop = 0;
    }
  }

  function closeModal() {
    if (!modalRoot || modalRoot.hidden) return;
    modalRoot.hidden = true;
    document.body.classList.remove('modal-open');
    state.modalKind = null;
    state.modalTab = null;
    state.modalContent = null;
    if (lastFocused && typeof lastFocused.focus === 'function') {
      try { lastFocused.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  }

  function refreshModal() {
    if (state.modalKind === 'sample') showModalContent(renderSampleContent());
    else if (state.modalKind === 'compare') showModalContent(renderCompareContent());
    else if (state.modalKind === 'model') showModalContent(renderModelContent());
    else if (state.modalKind === 'login') showModalContent(renderLoginContent());
  }

  function openSampleModal(tab) {
    if (!state.result) return;
    state.modalKind = 'sample';
    state.modalTab = tab || 'raw';
    showModalContent(renderSampleContent());
  }

  function openCompareModal() {
    if (state.compareIds.length < 2) {
      showToast('请至少选择 2 款商品', 'warn');
      return;
    }
    state.modalKind = 'compare';
    showModalContent(renderCompareContent());
  }

  function openModelModal() {
    state.modalKind = 'model';
    showModalContent(renderModelContent());
  }

  function renderRawTab(result) {
    const meta = result.meta;
    const raw = result.raw_sample || [];
    const rows = raw.map((r) => {
      const titleCell = r.title ? esc(r.title) : '<span class="raw-val is-missing">（空标题）</span>';
      return '<tr>' +
        '<td>' + esc(r.platform || '—') + '</td>' +
        '<td>' + titleCell + '</td>' +
        '<td><span class="raw-val">' + esc(r.price == null || r.price === '' ? '—' : String(r.price)) + '</span></td>' +
        '<td><span class="raw-val">' + esc(r.sales == null || r.sales === '' ? '—' : String(r.sales)) + '</span></td>' +
        '<td><span class="raw-val">' + esc(r.rating == null || r.rating === '' ? '—' : String(r.rating)) + '</span></td>' +
        '<td>' + esc(r.shop || '—') + '</td>' +
        '<td>' + esc(originLong(r.origin)) + '</td>' +
      '</tr>';
    }).join('');
    return '<p class="sample-explain">清洗前原始记录（每平台 4 条，共 ' + raw.length + ' 条样本；本次原始记录共 ' + meta.total_raw + ' 条）。</p>' +
      '<div class="summary-chips">' +
        '<span class="stat-chip">原始记录 <b>' + meta.total_raw + '</b></span>' +
        '<span class="stat-chip">有效商品 <b>' + meta.total_clean + '</b></span>' +
        '<span class="stat-chip is-warn">剔除无效 <b>' + meta.invalid_removed + '</b></span>' +
        '<span class="stat-chip">去重 <b>' + meta.duplicates_removed + '</b></span>' +
      '</div>' +
      '<div class="mini-table-wrap"><table class="mini-table">' +
        '<thead><tr><th>平台（原始值）</th><th>商品标题</th><th>原始价格</th><th>原始销量</th><th>原始评分</th><th>店铺</th><th>来源</th></tr></thead>' +
        '<tbody>' + (rows || '<tr><td colspan="7">暂无原始样本</td></tr>') + '</tbody>' +
      '</table></div>';
  }

  function renderCleanTab(result) {
    const report = result.clean_report || {};
    const changes = report.changes || {};
    const invalid = report.invalid_records || [];
    const dups = report.duplicates || [];
    const changeLabels = [['price', '价格规范化'], ['sales', '销量换算'], ['rating', '评分统一'], ['title', '标题清洗'], ['url', '链接净化'], ['platform', '平台归一']];
    const chips = changeLabels.filter(([k]) => (changes[k] || 0) > 0).map(([k, label]) => '<span class="stat-chip">' + label + ' <b>' + changes[k] + '</b></span>').join('');
    const invalidHtml = invalid.length ? invalid.map((item) =>
      '<div class="report-item"><span class="r-tag tag-warn">剔除</span><div class="r-main">' +
      '<div class="r-title">' + esc(platformLabel(item.platform)) + ' · ' + esc(item.title || '（空标题）') + '</div>' +
      '<div class="r-meta">' + esc(item.reason) + ' · 原始价格：' + esc(String(item.price_raw == null ? '—' : item.price_raw)) + '</div>' +
      '</div></div>'
    ).join('') : '<div class="report-item"><span class="r-tag tag-warn">通过</span><div class="r-main">本次没有需要剔除的无效记录。</div></div>';
    const dupHtml = dups.length ? dups.map((item) =>
      '<div class="report-item"><span class="r-tag tag-dup">去重</span><div class="r-main">' +
      '<div class="r-title">' + esc(platformLabel(item.platform)) + ' · ' + esc(item.title) + '</div>' +
      '<div class="r-meta">' + esc(item.reason) + ' · 重复记录 ' + fmtPrice(item.price) + ' · 保留价 ' + fmtPrice(item.kept_price) + '</div>' +
      '</div></div>'
    ).join('') : '<div class="report-item"><span class="r-tag tag-dup">通过</span><div class="r-main">本次没有发现重复记录。</div></div>';
    const products = (result.products || []).slice(0, 10);
    const cleanRows = products.map((p) => {
      const rec = p.recommendation;
      return '<tr>' +
        '<td>' + esc(platformLabel(p.platform)) + '</td>' +
        '<td>' + esc(p.title) + '</td>' +
        '<td class="num"><span class="clean-val">' + fmtPrice(p.price) + '</span></td>' +
        '<td class="num">' + fmtSales(p.sales) + '</td>' +
        '<td class="num">' + fmtRating(p.rating) + '</td>' +
        '<td class="num"><span class="clean-val">' + Number(p.value_score).toFixed(1) + '</span></td>' +
        '<td>' + (rec ? esc(rec.label) : '—') + '</td>' +
        '<td>' + esc(originLong(p.origin)) + '</td>' +
      '</tr>';
    }).join('');
    return '<p class="sample-explain">字段规范化、有效性校验与去重后的结果。</p>' +
      '<div class="summary-chips">' +
        '<span class="stat-chip">原始 <b>' + report.raw_count + '</b></span>' +
        '<span class="stat-chip">有效记录 <b>' + report.valid_count + '</b></span>' +
        '<span class="stat-chip">最终商品 <b>' + report.final_count + '</b></span>' +
        '<span class="stat-chip is-warn">剔除 <b>' + invalid.length + '</b></span>' +
        '<span class="stat-chip">去重 <b>' + dups.length + '</b></span>' +
      '</div>' +
      (chips ? '<div class="summary-chips">' + chips + '</div>' : '') +
      '<div class="subhead">剔除的无效记录 <span class="count">' + invalid.length + ' 条</span></div>' +
      '<div class="report-list">' + invalidHtml + '</div>' +
      '<div class="subhead">去重明细 <span class="count">' + dups.length + ' 条</span></div>' +
      '<div class="report-list">' + dupHtml + '</div>' +
      '<div class="subhead">清洗后结果示例 <span class="count">前 ' + products.length + ' 款 / 共 ' + (result.products || []).length + ' 款</span></div>' +
      '<div class="mini-table-wrap"><table class="mini-table">' +
        '<thead><tr><th>平台</th><th>商品</th><th class="num">到手价</th><th class="num">销量</th><th class="num">评分</th><th class="num">性价比</th><th>推荐标签</th><th>来源</th></tr></thead>' +
        '<tbody>' + cleanRows + '</tbody>' +
      '</table></div>';
  }

  function renderDiagnoseTab(result) {
    const meta = result.meta;
    const statuses = result.adapter_status || [];
    const modeText = { auto: '智能（实时优先，失败回退演示）', live: '仅实时（不回退）', demo: '演示数据（不发起网络请求）' }[meta.mode_requested] || meta.mode_requested;
    const effText = EFFECTIVE_LABELS[meta.mode_effective] || meta.mode_effective;
    const cards = statuses.map((s) => {
      const info = statusChipInfo(s);
      const color = (PLATFORM[s.platform] && PLATFORM[s.platform].color) || '#888';
      const url = s.final_url ? '<dt>最终地址</dt><dd><code>' + esc(s.final_url) + '</code></dd>' : '';
      const errorReason = s.live_error && s.live_error.reason && s.live_error.reason !== s.message
        ? '<dt>失败原因</dt><dd>' + esc(s.live_error.reason) + '</dd>'
        : '';
      let suggestion = '';
      if (s.status === 'demo') {
        suggestion = '<div class="diag-suggestion"><b>说明：</b>演示模式合成样本，不代表真实报价。</div>';
      } else if (s.suggestion) {
        suggestion = '<div class="diag-suggestion"><b>合规建议：</b>' + esc(s.suggestion) + '</div>';
      }
      return '<div class="diag-card">' +
        '<div class="diag-top"><span class="diag-name"><i class="plat-dot" style="background:' + color + '"></i>' + esc(s.label) + '</span><span class="status-chip ' + info.cls + '"><i class="dot"></i>' + esc(info.text) + '</span></div>' +
        '<dl class="diag-grid">' +
          '<dt>采集结果</dt><dd>' + esc(s.message) + '</dd>' +
          '<dt>记录数量</dt><dd>原始 ' + s.raw_count + ' 条 → 清洗后 ' + s.clean_count + ' 款</dd>' +
          '<dt>请求耗时</dt><dd>' + s.elapsed_ms + ' ms' + (s.http_status ? ' · HTTP ' + s.http_status : '') + '</dd>' +
          url + errorReason +
        '</dl>' + suggestion +
      '</div>';
    }).join('');
    return '<p class="sample-explain"><b>' + esc(meta.data_notice) + '</b></p>' +
      '<div class="summary-chips">' +
        '<span class="stat-chip">请求模式 <b>' + esc(modeText) + '</b></span>' +
        '<span class="stat-chip">实际来源 <b>' + esc(effText) + '</b></span>' +
        '<span class="stat-chip">总耗时 <b>' + (meta.elapsed_ms / 1000).toFixed(2) + 's</b></span>' +
        '<span class="stat-chip">脚本版本 <b>v' + esc(meta.version || '1.0.0') + '</b></span>' +
      '</div>' +
      '<div class="diag-list">' + (cards || '<div class="report-item"><span class="r-tag tag-warn">提示</span><div class="r-main">暂无采集诊断信息。</div></div>') + '</div>' +
      '<p class="sample-explain" style="margin-top:12px">实时采集需先在「平台登录」完成登录；被拦截时会记录原因并按模式回退或跳过。</p>';
  }

  function renderSampleContent(result) {
    const res = state.result;
    const meta = res.meta;
    const tabs = [
      ['raw', '原始数据', (res.raw_sample || []).length],
      ['clean', '清洗结果', meta.total_clean],
      ['diagnose', '采集诊断', (res.adapter_status || []).length],
    ];
    const tabsHtml = '<div class="modal-tabs" role="tablist" aria-label="数据样本与诊断">' + tabs.map(([id, label, count]) =>
      '<button type="button" class="modal-tab ' + (state.modalTab === id ? 'is-active' : '') + '" role="tab" aria-selected="' + (state.modalTab === id) + '" data-action="modal-tab" data-tab="' + id + '">' + label + ' <span style="opacity:.55">· ' + count + '</span></button>'
    ).join('') + '</div>';
    let body = '';
    if (state.modalTab === 'clean') body = renderCleanTab(res);
    else if (state.modalTab === 'diagnose') body = renderDiagnoseTab(res);
    else body = renderRawTab(res);
    return {
      title: '数据样本与采集诊断',
      subtitle: '「' + meta.keyword + '」· 原始 ' + meta.total_raw + ' 条 → 有效 ' + meta.total_clean + ' 款 · ' + (EFFECTIVE_LABELS[meta.mode_effective] || meta.mode_effective),
      body: tabsHtml + body,
      size: 'wide',
    };
  }

  function renderCompareContent() {
    const products = state.compareIds.map(productById).filter(Boolean);
    if (products.length < 2) {
      return { title: '商品并排对比', subtitle: '请选择 2–3 款商品', body: '<p class="sample-explain">至少勾选 2 款商品后才能并排对比。</p>', size: 'wide' };
    }
    const cols = products.length;
    const colorOf = (p) => (PLATFORM[p.platform] && PLATFORM[p.platform].color) || '#888888';
    const findBest = (getter, mode) => {
      let bestId = null;
      let bestVal = -Infinity;
      products.forEach((p) => {
        const v = getter(p);
        if (v == null || !Number.isFinite(Number(v))) return;
        const scored = mode === 'min' ? -Number(v) : Number(v);
        if (scored > bestVal) { bestVal = scored; bestId = p.id; }
      });
      return bestId;
    };
    const bestPrice = findBest((p) => p.price, 'min');
    const bestDiscount = findBest((p) => p.discount_pct || 0, 'max');
    const bestSales = findBest((p) => p.sales, 'max');
    const bestRating = findBest((p) => p.rating, 'max');
    const bestValue = findBest((p) => p.value_score, 'max');

    const cell = (p, html, isBest, badge) =>
      '<div class="cmp-cell ' + (isBest ? 'is-best' : '') + '">' +
        (isBest && badge ? '<span class="best-tag">' + icon('check') + esc(badge) + '</span>' : '') + html +
      '</div>';
    const row = (label, cells) => '<div class="cmp-row"><div class="cmp-label">' + esc(label) + '</div>' + cells + '</div>';

    const headCells = products.map((p) =>
      '<div class="cmp-head-cell">' +
        '<div class="cmp-prod-platform" style="--p-color:' + colorOf(p) + '"><i class="pdot"></i>' + esc(platformLabel(p.platform)) + ' · ' + esc(p.shop) + '</div>' +
        '<div class="cmp-prod-title">' + esc(p.short_title) + '</div>' +
        '<div class="cmp-prod-full">' + esc(p.title) + '</div>' +
      '</div>'
    ).join('');

    let rows = '';
    rows += row('到手价', products.map((p) => cell(p,
      '<span class="cmp-price">' + fmtPrice(p.price) + '</span>' + (p.original_price ? '<span class="cmp-sub">原价 ' + fmtPrice(p.original_price) + '</span>' : ''),
      p.id === bestPrice, '最低价'
    )).join(''));
    rows += row('优惠力度', products.map((p) => cell(p,
      p.discount_pct > 0 ? '<span>直降 ' + p.discount_pct + '%</span>' : '<span class="cmp-sub">暂无折扣信息</span>',
      p.id === bestDiscount && p.discount_pct > 0, '折扣最大'
    )).join(''));
    rows += row('销量', products.map((p) => cell(p,
      '<span>' + fmtSales(p.sales) + '</span><span class="cmp-sub">' + esc(p.sales_basis || '销量') + '</span>',
      p.id === bestSales, '销量最高'
    )).join(''));
    rows += row('店铺评分', products.map((p) => cell(p,
      p.rating != null ? '<span>★ ' + Number(p.rating).toFixed(1) + '</span><span class="cmp-sub">5 分制</span>' : '<span class="cmp-sub">暂无评分</span>',
      p.id === bestRating, '评分最高'
    )).join(''));
    rows += row('性价比分', products.map((p) => cell(p,
      '<span class="cmp-score-line">' + Number(p.value_score).toFixed(1) + '<small>分 / 100</small></span><span class="cmp-sub">' + (p.near_low ? '当前处于近 30 天低位' : '30 天低点 ' + fmtPrice(p.low_30d)) + '</span>',
      p.id === bestValue, '性价比最高'
    )).join(''));
    rows += row('30 天区间', products.map((p) => {
      const values = seriesValues(p.id);
      const low = p.low_30d != null ? p.low_30d : (values.length ? Math.min.apply(null, values) : p.price);
      const high = p.high_30d != null ? p.high_30d : (values.length ? Math.max.apply(null, values) : p.price);
      const gap = low > 0 ? Math.max(0, (p.price / low - 1) * 100) : 0;
      const sub = p.near_low ? '当前即 30 天低点' : '高于 30 天低点 ' + gap.toFixed(1) + '%';
      return cell(p, '<span>' + fmtPrice(low) + ' – ' + fmtPrice(high) + '</span><span class="cmp-sub">' + sub + '</span>');
    }).join(''));
    rows += row('价格走势', products.map((p) => cell(p,
      '<div class="cmp-spark">' + sparklineSvg(seriesValues(p.id), colorOf(p), p.near_low, 148, 36) + '</div><span class="cmp-sub">30 天，末点为当前价</span>'
    )).join(''));
    rows += row('推荐标注', products.map((p) => {
      const rec = p.recommendation;
      const rs = rec ? (ROLE_STYLE[rec.role] || ROLE_STYLE.best_value) : null;
      const tags = (p.tags || []).map((t) => '<span class="cmp-tag">' + esc(t.label) + '</span>').join('');
      const roleTag = rec && rs ? '<span class="cmp-tag role" style="--role-color:' + rs.color + ';--role-soft:' + rs.soft + '">' + esc(rec.label) + '</span>' : '';
      return cell(p, '<div class="cmp-tags">' + (roleTag + tags || (rec ? '' : '<span class="cmp-tag">综合评分</span>')) + '</div>');
    }).join(''));
    rows += row('推荐理由', products.map((p) => cell(p,
      p.recommendation && p.recommendation.reason
        ? '<span class="cmp-reason">' + esc(p.recommendation.reason) + '</span>'
        : '<span class="cmp-sub">未进入推荐位，可结合上方评分、价格与口碑综合判断。</span>'
    )).join(''));
    rows += row('商品链接', products.map((p) => cell(p,
      '<a class="cmp-link" href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer">' + icon('external') + (p.origin === 'demo' ? '打开平台搜索' : '查看商品') + '</a>'
    )).join(''));

    const body = '<div class="cmp-scroll"><div class="cmp-table" style="--cmp-cols:' + cols + '">' +
      '<div class="cmp-row"><div class="cmp-label cmp-head-label">对比项</div>' + headCells + '</div>' +
      rows +
    '</div></div>' +
    '<p class="cmp-foot-note">绿色高亮为当前对比项最优值。</p>';
    return { title: '商品并排对比', subtitle: '已选 ' + cols + ' 款 · 绿色高亮为该项最优', body, size: 'wide' };
  }

  function renderModelContent() {
    const weights = [
      ['价格竞争力', 34, '#0B9B78', '同组最低价 ÷ 到手价；最低价商品记 1.00'],
      ['销量表现', 22, '#2F6FED', 'ln(1 + 销量) ÷ ln(1 + 同组最高销量)'],
      ['店铺评分', 26, '#7C5CFC', '(评分 − 4.2) ÷ 0.8，截断到 0–1；评分缺失按 0.55 计'],
      ['优惠力度', 10, '#E8872C', '(原价 − 到手价) ÷ 原价 ÷ 30%，截断到 0–1'],
      ['近 30 天低位', 8, '#D6336C', '(30 天最高价 − 当前价) ÷ (最高价 − 最低价)'],
    ];
    const wHtml = weights.map(([name, pct, color, desc]) =>
      '<div class="mw-row" style="--w:' + pct + '%;--wc:' + color + '"><span class="mw-name">' + name + '</span><span class="mw-track"><i></i></span><span class="mw-val">' + pct + '%</span><span class="mw-desc">' + esc(desc) + '</span></div>'
    ).join('');
    const roles = [
      ['best_value', '综合分最高。'],
      ['low_price', '评分 ≥ 4.5 且销量不低于中位数的商品中，到手价最低。'],
      ['top_rated', '评分最高一档中，综合分最高。'],
      ['best_seller', '同组销量最高。'],
    ];
    const roleHtml = roles.map(([role, desc]) => {
      const rs = ROLE_STYLE[role];
      return '<div class="model-role"><span class="role-ico" style="--role-color:' + rs.color + ';--role-soft:' + rs.soft + '">' + icon(rs.icon) + '</span><div><b>' + esc(rs.label) + '</b>' + esc(desc) + '</div></div>';
    }).join('');
    const body = '<p class="model-intro">性价比分仅用于同一关键词、同一批结果内部的相对比较。</p>' +
      '<div class="model-formula">value_score = 100 × (0.34 × price + 0.22 × sales + 0.26 × rating + 0.10 × deal + 0.08 × low)</div>' +
      '<div class="model-weights">' + wHtml + '</div>' +
      '<div class="subhead">推荐角色规则 <span class="count">同型号去重</span></div>' +
      '<div class="model-roles">' + roleHtml + '</div>' +
      '<p class="cmp-foot-note">推荐位顺序：性价比首选 → 低价优选 → 口碑之选 → 销量爆款；已入选型号不再参与后续角色。</p>';
    return { title: '性价比评分模型', subtitle: '五维加权 · 角色互斥 · 同型号只占一个推荐位', body, size: 'narrow' };
  }

  // ---------------------------------------------------------------------------
  // 导出
  // ---------------------------------------------------------------------------

  function updateExportMenu() {
    const menu = document.getElementById('export-menu');
    const btn = document.querySelector('#results [data-action="toggle-export"]');
    if (menu) menu.hidden = !state.exportOpen;
    if (btn) btn.setAttribute('aria-expanded', String(!!state.exportOpen));
  }

  function closeExportMenu() {
    if (!state.exportOpen) return;
    state.exportOpen = false;
    updateExportMenu();
  }

  function csvCell(value) {
    const text = String(value == null ? '' : value);
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  function buildCsv(result) {
    const rows = [CSV_HEADERS];
    (result.products || []).forEach((p) => {
      rows.push([
        p.rank,
        platformLabel(p.platform),
        p.title,
        p.shop,
        Number(p.price).toFixed(2),
        p.original_price ? Number(p.original_price).toFixed(2) : '',
        p.discount_pct != null ? p.discount_pct : 0,
        p.sales != null ? p.sales : 0,
        p.sales_basis || '销量',
        p.rating != null ? Number(p.rating).toFixed(1) : '',
        Number(p.value_score).toFixed(1),
        (p.recommendation && p.recommendation.label) || '',
        (p.tags || []).map((t) => t.label).join(' / '),
        p.low_30d != null ? Number(p.low_30d).toFixed(2) : '',
        p.high_30d != null ? Number(p.high_30d).toFixed(2) : '',
        originLong(p.origin),
        p.url,
      ]);
    });
    return rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  }

  function safeName(text) {
    return String(text || 'result').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 32) || 'result';
  }

  function timestamp() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '_' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
  }

  function downloadBlob(content, mime, filename) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function exportResult(format) {
    const result = state.result;
    if (!result || !result.meta.has_data || !(result.products || []).length) {
      showToast('暂无可导出的商品数据', 'warn');
      closeExportMenu();
      return;
    }
    const base = 'pricelens_' + safeName(result.meta.keyword) + '_' + timestamp();
    if (format === 'csv') {
      downloadBlob('\uFEFF' + buildCsv(result), 'text/csv;charset=utf-8', base + '.csv');
      showToast('已导出 CSV 表格');
    } else {
      downloadBlob(JSON.stringify(result, null, 2), 'application/json;charset=utf-8', base + '.json');
      showToast('已导出 JSON 结果');
    }
    state.exportOpen = false;
    updateExportMenu();
  }

  // ---------------------------------------------------------------------------
  // 运行任务（子进程执行 CLI）
  // ---------------------------------------------------------------------------

  function estimateRunMs(platformCount, mode) {
    if (mode === 'demo') return 1800;
    return Math.max(3000, 1400 + platformCount * 1100);
  }

  function estimateMinVisibleMs(mode) {
    return mode === 'demo' ? 900 : 1100;
  }

  function buildRunSteps(progress) {
    const active = progress >= 100 ? 4 : progress >= 94 ? 3 : progress >= 78 ? 2 : progress >= 55 ? 1 : 0;
    runSteps.innerHTML = RUN_STEPS.map((label, idx) => {
      const cls = idx < active ? 'is-done' : idx === active ? 'is-active' : '';
      return '<span class="run-step ' + cls + '"><span class="step-dot">' + icon('check') + '</span>' + label + '</span>';
    }).join('');
  }

  function openRunPanel(keyword, platforms, mode) {
    const job = state.job;
    runPanel.hidden = false;
    runPanel.classList.remove('is-error');
    panelSpinner.hidden = false;
    runTitle.textContent = '正在运行采集脚本…';
    runSub.textContent = '关键词「' + keyword + '」 · ' + platforms.map(platformLabel).join(' / ') + ' · ' + (MODE_SHORT[mode] || mode);
    runEta.textContent = '预计剩余 ' + Math.ceil((job ? job.estimateMs : estimateRunMs(platforms.length, mode)) / 1000) + 's';
    runBarFill.style.width = '2%';
    buildRunSteps(2);
    runLog.innerHTML = '<div class="run-log-line"><span class="log-pct">准备</span>正在启动子进程 python -m pricelens collect …</div>';
  }

  function updateRunPanelUI() {
    const job = state.job;
    if (!job) return;
    const progress = clamp(job.progress || 1, 2, 100);
    runBarFill.style.width = progress + '%';
    buildRunSteps(progress);
    const logs = job.logs.slice(-3);
    if (logs.length) {
      runLog.innerHTML = logs.map((l) => {
        const warn = /未成功|失败|跳过|未获得|拦截/.test(l.message || '');
        return '<div class="run-log-line ' + (warn ? 'is-warn' : '') + '"><span class="log-pct">' + String(l.percent).padStart(3, ' ') + '%</span>' + esc(l.message || '') + '</div>';
      }).join('');
    }
  }

  function tickRunPanel() {
    const job = state.job;
    if (!job || !runEta) return;
    const elapsed = performance.now() - job.startedAt;
    const remaining = Math.max(0, Math.ceil((job.estimateMs - elapsed) / 1000));
    if (job.status === 'finishing') {
      runEta.textContent = '正在整理结果…';
    } else if (remaining > 0) {
      runEta.textContent = '预计剩余 ' + remaining + 's';
    } else {
      runEta.textContent = '即将完成…';
    }
  }

  function startJobTimers() {
    stopJobTimers();
    const job = state.job;
    if (!job) return;
    job.tickTimer = setInterval(tickRunPanel, 150);
    job.pollTimer = setInterval(pollJob, 280);
  }

  function stopJobTimers() {
    const job = state.job;
    if (!job) return;
    if (job.tickTimer) { clearInterval(job.tickTimer); job.tickTimer = null; }
    if (job.pollTimer) { clearInterval(job.pollTimer); job.pollTimer = null; }
  }

  async function pollJob() {
    const job = state.job;
    if (!job || job.status !== 'running' || job.polling) return;
    job.polling = true;
    try {
      const resp = await fetch('/api/jobs/' + encodeURIComponent(job.id) + '?since=' + job.since, { cache: 'no-store' });
      let data = null;
      try { data = await resp.json(); } catch (e) { data = null; }
      if (!resp.ok || !data || !data.ok) {
        throw new Error((data && data.error) || ('HTTP ' + resp.status));
      }
      if (state.job !== job) return;
      job.failures = 0;
      if (Array.isArray(data.logs) && data.logs.length) {
        data.logs.forEach((l) => job.logs.push(l));
        job.since = data.log_count != null ? data.log_count : job.since + data.logs.length;
        job.progress = Math.max(job.progress || 0, Number(data.progress) || 0);
        updateRunPanelUI();
      }
      if (data.status === 'done') {
        job.status = 'finishing';
        stopJobTimers();
        if (runEta) runEta.textContent = '正在整理结果…';
        const elapsed = performance.now() - job.startedAt;
        const wait = Math.max(0, (job.minVisibleMs || 0) - elapsed);
        setTimeout(() => completeRun(data.result), wait);
        return;
      }
      if (data.status === 'error') {
        job.status = 'error';
        stopJobTimers();
        failRun(data.error || '采集任务执行失败');
        return;
      }
    } catch (err) {
      if (state.job !== job) return;
      job.failures = (job.failures || 0) + 1;
      if (job.failures >= 5) {
        job.status = 'error';
        stopJobTimers();
        failRun('与本地服务的连接中断：' + (err && err.message ? err.message : '网络错误'));
      }
    } finally {
      job.polling = false;
    }
  }

  function completeRun(result) {
    const job = state.job;
    const keyword = job ? job.keyword : state.keyword;
    state.job = null;
    updateRunningUI(false);
    if (!result || !result.meta) {
      failRun('采集脚本返回了空结果', true);
      return;
    }
    applyResult(result, { initial: false });
    setTimeout(() => { if (!state.running) runPanel.hidden = true; }, 220);
    const meta = result.meta;
    let label = '采集完成';
    if (meta.mode_effective === 'live') label = '实时采集完成';
    else if (meta.mode_effective === 'mixed') label = '采集完成（含演示回退）';
    else if (meta.mode_effective === 'empty') label = '实时采集未获得有效商品';
    else if ((meta.fallback_platforms || []).length) label = '实时未成功，已回退演示数据';
    if (meta.has_data) showToast(label + ' · ' + meta.total_clean + ' 款商品已更新');
    else showToast('实时采集未获得有效商品，请查看采集诊断', 'warn');
    setTimeout(() => {
      const target = document.getElementById('results');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
    return keyword;
  }

  function failRun(message, force) {
    if (!force) state.job = null;
    updateRunningUI(false);
    runPanel.hidden = false;
    runPanel.classList.add('is-error');
    panelSpinner.hidden = true;
    runTitle.textContent = '采集任务未完成';
    runEta.textContent = '请重试';
    runSteps.innerHTML = '';
    runBarFill.style.width = '100%';
    runLog.innerHTML = '<div class="run-log-line is-warn" style="opacity:1;white-space:normal"><span class="log-pct">失败</span>' + esc(message || '采集任务执行失败') + '，可调整参数后重新点击「开始采集」。</div>';
  }

  async function startRun(keywordValue, opts) {
    if (state.running) return;
    const raw = String(keywordValue == null ? (inputEl ? inputEl.value : '') : keywordValue).trim().replace(/\s+/g, ' ');
    const maxLen = (state.options && state.options.max_keyword_len) || 40;
    if (!raw) {
      showSearchError('请输入商品关键词，例如：无线耳机');
      if (inputEl) inputEl.focus();
      return;
    }
    if (raw.length > maxLen) {
      showSearchError('关键词不能超过 ' + maxLen + ' 个字符');
      return;
    }
    const platforms = Array.from(state.selectedPlatforms);
    if (!platforms.length) {
      showSearchError('请至少选择一个采集平台');
      return;
    }
    if (opts && opts.modeOverride) {
      state.mode = opts.modeOverride;
      syncControlStates();
    }
    const mode = state.mode;
    if (mode !== 'demo' && !platforms.some((p) => state.cookies[p] && state.cookies[p].cookie)) {
      showSearchError('请先点击右上角「平台登录」，完成至少一个平台的登录后再使用实时采集');
      openLoginModal();
      return;
    }
    hideSearchError();
    if (inputEl) inputEl.value = raw;
    updateClearButton();
    updateRunningUI(true);
    const estimateMs = estimateRunMs(platforms.length, mode);
    state.job = {
      id: null,
      keyword: raw,
      platforms,
      mode,
      logs: [],
      since: 0,
      progress: 1,
      status: 'starting',
      polling: false,
      failures: 0,
      startedAt: performance.now(),
      estimateMs,
      minVisibleMs: estimateMinVisibleMs(mode),
      tickTimer: null,
      pollTimer: null,
    };
    openRunPanel(raw, platforms, mode);
    tickRunPanel();
    try {
      const cookies = {};
      if (mode !== 'demo') {
        platforms.forEach((p) => {
          if (state.cookies[p] && state.cookies[p].cookie) cookies[p] = state.cookies[p].cookie;
        });
      }
      const resp = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keyword: raw, platforms, mode, limit: (state.options && state.options.default_limit) || 12, sort: 'price', cookies }),
      });
      let data = null;
      try { data = await resp.json(); } catch (e) { data = null; }
      if (state.job) {
        state.job.polling = false;
      }
      if (!resp.ok || !data || !data.ok) {
        failRun((data && data.error) || ('启动采集任务失败（HTTP ' + resp.status + '）'));
        return;
      }
      if (!state.job) return;
      state.job.id = data.job_id;
      state.job.status = 'running';
      state.job.startedAt = performance.now();
      startJobTimers();
      tickRunPanel();
      pollJob();
    } catch (err) {
      failRun('无法连接本地服务：' + (err && err.message ? err.message : '网络错误'));
    }
  }

  // ---------------------------------------------------------------------------
  // 视图切换
  // ---------------------------------------------------------------------------

  function switchView(view, scroll) {
    state.view = view;
    $$('.nav-tab').forEach((tab) => {
      const active = tab.dataset.view === view;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    $$('.view').forEach((el) => el.classList.toggle('is-active', el.id === 'view-' + view));
    closeExportMenu();
    if (scroll) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---------------------------------------------------------------------------
  // 事件绑定
  // ---------------------------------------------------------------------------

  function bindStaticEvents() {
    formEl.addEventListener('submit', (e) => {
      e.preventDefault();
      startRun(inputEl.value);
    });

    inputEl.addEventListener('input', () => {
      updateClearButton();
      hideSearchError();
    });

    clearBtn.addEventListener('click', () => {
      inputEl.value = '';
      updateClearButton();
      hideSearchError();
      inputEl.focus();
    });

    quickEl.addEventListener('click', (e) => {
      const chip = e.target.closest('.quick-chip');
      if (!chip || state.running) return;
      const kw = chip.dataset.keyword || '';
      inputEl.value = kw;
      updateClearButton();
      hideSearchError();
      startRun(kw);
    });

    platformEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.platform-toggle');
      if (!btn || state.running) return;
      const id = btn.dataset.platform;
      if (state.selectedPlatforms.has(id)) {
        if (state.selectedPlatforms.size <= 1) {
          showToast('至少保留一个采集平台', 'warn');
          return;
        }
        state.selectedPlatforms.delete(id);
      } else {
        state.selectedPlatforms.add(id);
      }
      syncControlStates();
    });

    modeEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.mode-btn');
      if (!btn || state.running) return;
      state.mode = btn.dataset.mode;
      syncControlStates();
    });

    $$('.nav-tab').forEach((tab) => {
      tab.addEventListener('click', () => switchView(tab.dataset.view, true));
    });

    const brandHome = $('#brand-home');
    if (brandHome) {
      brandHome.addEventListener('click', (e) => {
        e.preventDefault();
        switchView('workspace', true);
      });
    }

    const loginBtn = $('#login-open');
    if (loginBtn) {
      loginBtn.addEventListener('click', () => openLoginModal());
    }

    resultsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'open-sample') { hideExportAnd(() => openSampleModal('raw')); }
      else if (action === 'open-diagnostics') { hideExportAnd(() => openSampleModal('diagnose')); }
      else if (action === 'toggle-export') {
        if (!state.result || !state.result.meta.has_data) return;
        state.exportOpen = !state.exportOpen;
        updateExportMenu();
      }
      else if (action === 'export-csv') exportResult('csv');
      else if (action === 'export-json') exportResult('json');
      else if (action === 'open-model') { hideExportAnd(() => openModelModal()); }
      else if (action === 'trend-mode') setTrendMode(btn.dataset.mode);
      else if (action === 'trend-remove') removeTrendSeries(btn.dataset.id);
      else if (action === 'toggle-compare') toggleCompare(btn.dataset.id);
      else if (action === 'filter-platform') {
        state.tablePlatform = btn.dataset.platform || 'all';
        state.tableExpanded = false;
        rerenderTableSection();
      }
      else if (action === 'toggle-expand') {
        state.tableExpanded = !state.tableExpanded;
        rerenderTableSection();
      }
      else if (action === 'open-compare') { hideExportAnd(() => openCompareModal()); }
      else if (action === 'run-demo-current') startRun(state.keyword, { modeOverride: 'demo' });
      else if (action === 'reload-page') window.location.reload();
    });

    resultsEl.addEventListener('change', (e) => {
      const target = e.target;
      if (!target || !target.id) return;
      if (target.id === 'trend-add-select') {
        const value = target.value;
        target.value = '';
        addTrendSeries(value);
      } else if (target.id === 'table-sort') {
        state.tableSort = target.value;
        state.tableExpanded = false;
        rerenderTableSection();
      }
    });

    dockEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      if (btn.dataset.action === 'remove-compare') {
        state.compareIds = state.compareIds.filter((id) => id !== btn.dataset.id);
        updateCompareSelectionUI();
      } else if (btn.dataset.action === 'open-compare') {
        openCompareModal();
      }
    });

    modalRoot.addEventListener('click', (e) => {
      if (e.target.closest('[data-close-modal]')) {
        closeModal();
        return;
      }
      const tabBtn = e.target.closest('[data-action="modal-tab"]');
      if (tabBtn) {
        state.modalTab = tabBtn.dataset.tab || 'raw';
        refreshModal();
        return;
      }
      const actionBtn = e.target.closest('[data-action]');
      if (actionBtn) {
        const action = actionBtn.dataset.action;
        if (action === 'login-save' || action === 'login-validate' || action === 'login-clear' || action === 'login-paste') {
          e.preventDefault();
          handleLoginAction(actionBtn, action);
        }
      }
    });

    document.addEventListener('click', (e) => {
      if (state.exportOpen && !e.target.closest('.export-wrap')) {
        closeExportMenu();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (modalRoot && !modalRoot.hidden) {
          closeModal();
          return;
        }
        if (state.exportOpen) closeExportMenu();
        return;
      }
      if (e.key === 'Tab' && modalRoot && !modalRoot.hidden) {
        const focusables = $$('button, [href], select, input, [tabindex]:not([tabindex="-1"])', modalEl).filter((el) => !el.disabled && el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      const tip = document.getElementById('trend-tooltip');
      if (tip) tip.classList.remove('is-visible');
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (state.result && state.result.meta && state.result.meta.has_data && document.getElementById('trend-chart')) {
          paintTrendChart();
        }
      }, 180);
    });
  }

  function hideExportAnd(fn) {
    closeExportMenu();
    if (typeof fn === 'function') fn();
  }

  // 启动
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
