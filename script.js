/* SNOWMODE — front-end interactions (no backend yet)
 * Booking data lives in one plain object (see `booking` / buildPayload()).
 * To wire a backend later, replace SNOWMODE.submitBooking() with a real fetch().
 */
(function () {
  'use strict';
  const $ = (q, c = document) => c.querySelector(q);
  const $$ = (q, c = document) => [...c.querySelectorAll(q)];
  const body = document.body;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // GA4 event (gtag is defined in <head>); silently does nothing if it's missing or blocked
  const track = (name, params) => { try { if (typeof window.gtag === 'function') window.gtag('event', name, params || {}); } catch (_) {} };

  /* ---------- config / placeholders ---------- */
  const CONFIG = {
    currency: 'TWD',
    maxDays: 14,
    monthsAhead: 12,
    slots: ['半日（上午）', '半日（下午）', '全日'],
    // display text for each slot option; the option VALUE stays the slot above (backend / sheet / calendar parse these)
    slotLabels: { '半日（上午）': '上午（9:00–12:00）', '半日（下午）': '下午（13:00–16:00）', '全日': '全天（6小時，含1小時用餐）', '上午＋下午': '上午＋下午' },
    // display text for durations (payload durationLabel keeps the 半日／全日 wording the backend stores)
    durationsDisplay: { half: '半天（3小時）', full: '全天（6小時，含1小時用餐）' },
    // 2026–27 課程費用 — PRICE_TABLE[half|full][totalPeople - 1] = group total in TWD (not per person).
    // half = 半日 3 小時, full = 全日 6 小時（含午休 1 小時）. Last entry = 5–6 人.
    priceLabel: '2026–27 課程費用',
    PRICE_TABLE: {
      half: [9000, 10000, 11000, 12000, 13000],
      full: [13000, 14000, 15000, 16000, 17000]
    },
    maxPricedPeople: 6, // 5–6 人 use the last PRICE_TABLE entry
    durations: { half: '半日（3 小時）', full: '全日（6 小時，含午休 1 小時）' },
    // Google Apps Script web app → Sheet「SNOWMODE 預約」+ email notification
    endpoint: 'https://script.google.com/macros/s/AKfycbyX7NthGOMOO0p3lh9YbrCJ37tdIx_CVK5tn4EBSbrvdMSMNbGzemTmV90QBG8O-5pyRw/exec',
    // 學員回饋版面：'marquee' 跑馬燈｜'carousel' 自動輪播｜'grid' 原本的格子／左右滑
    reviewLayout: 'carousel'
  };

  /* ---------- the booking data object ---------- */
  const booking = {
    name: '',
    contact: { method: 'LINE', id: '', email: '' },
    phone: '',            // '+886 912345678' (required; country code + national number)
    phoneWhatsApp: false, // checkbox removed; kept false for the sheet schema
    dates: [],            // [{ date: 'YYYY-MM-DD', slot: '全日' }]
    discipline: '',       // no default: the visitor must pick 單板 or 雙板
    level: '',
    language: '中文',
    adults: 1,
    children: 0,
    childAges: [],
    adultAge: '',
    adultAges: [],
    source: '',
    totalPeople: 1,
    resort: '',
    notes: '',
    price: { currency: CONFIG.currency, amount: null, display: '—' },
    duration: null,       // 'half' | 'full' | 'mixed' (per-day slot lives in dates[].slot)
    durationLabel: '',
    depositRate: 0.3,
    deposit: null,
    balance: null,
    balanceDue: '於上課前結清'
  };

  const ntd = v => 'NT$' + Math.round(v).toLocaleString('en-US');
  // 夜滑 is priced as 半日 when that slot is present. Anything other than 全日 is half.
  const slotKey = slot => (slot === '全日' || slot === 'full' || slot === '全日＋夜場') ? 'full' : 'half';
  // 岩原／神立 夜場：夜場 = 半天價；全日＋夜場 = 全天價＋半天價（淡季每堂各折 NT$1,000）
  const NIGHT_RESORTS = ['岩原', '神立'];
  const NIGHT_SLOTS = ['夜場', '全日＋夜場', '上午＋夜場', '下午＋夜場', '上午＋下午＋夜場'];
  const NIGHT_LABELS = { '全日': '全天（9:00–15:00）', '半日（上午）': '上午（9:00–12:00）', '半日（下午）': '下午（13:00–16:00）', '夜場': '夜場 3 小時（時數可彈性調整）', '全日＋夜場': '全天＋夜場', '上午＋夜場': '上午＋夜場', '下午＋夜場': '下午＋夜場', '上午＋下午＋夜場': '上午＋下午＋夜場' };
  const isNightResort = r => NIGHT_RESORTS.includes(String(r || '').trim());
  // 全日 = 1 堂全天；上午／下午／夜場 各 1 堂半天
  const SLOT_UNITS = { '全日': ['full'], '全日＋夜場': ['full', 'half'], '半日（上午）': ['half'], '半日（下午）': ['half'], '夜場': ['half'], '上午＋下午': ['half', 'half'], '上午＋夜場': ['half', 'half'], '下午＋夜場': ['half', 'half'], '上午＋下午＋夜場': ['half', 'half', 'half'] };
  const slotUnits = slot => SLOT_UNITS[slot] || [slotKey(slot)];
  // 複選時段：全天 與 上午／下午 互斥；夜場（岩原、神立）可與任一組合
  const CHIP_ICONS = {
    full: '<svg viewBox="0 0 24 24"><path d="M2 20 9 8l4 6 3-4 6 10z" fill="currentColor" opacity=".9"/><path d="M9 8l1.8 3H7.2z" fill="#fff" opacity=".85"/></svg>',
    am: '<svg viewBox="0 0 24 24"><path d="M3 18h18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M6.5 18a5.5 5.5 0 0 1 11 0z" fill="currentColor"/><path d="M12 6v2.5M5.6 9.6l1.6 1.6M18.4 9.6l-1.6 1.6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    pm: '<svg viewBox="0 0 24 24"><path d="M3 15h18M6 19h12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M7 15a5 5 0 0 1 10 0z" fill="currentColor"/><path d="M12 10.5v-2" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0"/></svg>',
    night: '<svg viewBox="0 0 24 24"><path d="M15.5 3.5a8.5 8.5 0 1 0 5 15A9 9 0 0 1 15.5 3.5z" fill="currentColor"/><circle cx="19" cy="6" r="1" fill="currentColor"/></svg>'
  };
  const PARTS = [['full', '全天', '9:00–15:00<span class="nw">（中間休息 1 小時）</span>'], ['am', '上午', '9:00–12:00'], ['pm', '下午', '13:00–16:00'], ['night', '夜場 3 小時', '時數可彈性調整']];
  const SLOT_PARTS = { '全日': ['full'], '全日＋夜場': ['full', 'night'], '半日（上午）': ['am'], '半日（下午）': ['pm'], '上午＋下午': ['am', 'pm'], '夜場': ['night'], '上午＋夜場': ['am', 'night'], '下午＋夜場': ['pm', 'night'], '上午＋下午＋夜場': ['am', 'pm', 'night'] };
  const partsFromSlot = s => SLOT_PARTS[s] || ['full'];
  const slotFromParts = p => Object.keys(SLOT_PARTS).find(k => { const q = SLOT_PARTS[k]; return q.length === p.length && q.every(x => p.includes(x)); }) || '全日';
  const slotLabel = s => (isNightResort(booking.resort) && NIGHT_LABELS[s]) || CONFIG.slotLabels[s] || s;

  /* ---------- 北海道課程費用 ----------
   * 以日圓計：每天 (淡季底價 + 季節加價)，加總後（HOKKAIDO_DISCOUNT_ON 時）打北海道折扣，
   * 再以固定匯率 1 TWD = 5.06 JPY 換成 NT$，四捨五入到百位（<NT$50 則無條件進位）。
   * 11/30 前（HK85_ON）為 85 折並百位進位；之後回到 9 折、Math.round。
   * 訂金 = ceil(30% × 日圓總額) 再換算；尾款 = 總額 NT$ − 訂金 NT$。 */
  const HOKKAIDO_BASE = { // JPY，整組總價（每位教練）
    '手稻':     { full: [65000, 70000, 75000, 80000],  half: [35000, 40000, 45000, 50000] },
    '札幌國際': { full: [75000, 80000, 85000, 90000],  half: [45000, 50000, 55000, 60000] },
    '富良野':   { full: [70000, 75000, 80000, 85000],  half: [50000, 55000, 60000, 65000] },
    '二世古':   { full: [75000, 77000, 79000, 81000],  half: [45000, 47000, 49000, 51000] },
    '留壽都':   { full: [75000, 80000, 85000, 90000],  half: [45000, 50000, 55000, 60000] },
    '星野':     { full: [71500, 86900, 102300, 117700], half: [49500, 64900, 80300, 95700] }
  };
  const NO_SURCHARGE = new Set(['星野']); // 全季同價，不加季節加價
  const SEASON_SURCHARGE = { // JPY，每位教練每天
    low:  { full: 0, half: 0 },
    peak: { full: 15000, half: 10000 }, // 旺季 1/3–3/2
    super: { full: 25000, half: 20000 } // 超旺季 12/15–1/2
  };
  const JPY_PER_TWD = 5.06;
  function jpyToTwd(jpy) {
    const t = jpy / JPY_PER_TWD;
    return t > 0 && t < 50 ? Math.ceil(t) : 100 * Math.round(t / 100);
  }
  /* 北海道折扣開關：true = 價表顯示划線原價＋折扣、預估費用打折；false = 全部回原價（價表改顯示原價、隱藏折扣字樣）。
   * 85 折與 9 折都已結束，維持 false：只收原價，旺季／超旺季加價照舊。 */
  const HOKKAIDO_DISCOUNT_ON = false;
  /* 早鳥延長：2026/11/20 23:59（台北時間）前預約 → 整季早鳥價（湯澤早鳥價、北海道 85 折〔星野除外〕、札幌國際搶先開滑早鳥價）。
   * 時間一過自動回到一般價＋湯澤淡季折抵＋北海道折扣（11/30 前 85 折，之後 9 折）。測試用：網址加 ?eb=1 / ?eb=0 強制開關。 */
  const EB_EXT_END = Date.parse('2026-11-20T23:59:59.999+08:00');
  const EB_EXT_ON = (() => { const q = (location.search.match(/[?&]eb=([01])/) || [])[1]; return q ? q === '1' : Date.now() <= EB_EXT_END; })();
  const EB_EXT = { rate: 0.85, label: '早鳥限時優惠第二彈', until: '2026/11/20',
    yuzawa: { half: [8000, 9000, 10000, 11000, 12000], full: [12000, 13000, 14000, 15000, 16000] } }; // 第二彈：一般價 −NT$1,000，5–6 人用最後一格
  const EB_EXCLUDE = new Set(['星野']); // 星野 維持現價（一般北海道折扣），不適用早鳥第二彈
  /* 早鳥第三彈：2026/11/30 23:59（台北時間）前預約 → 越後湯澤全天整季現折 NT$1,000
   *（1–4 人 12,000–15,000，5–6 人 16,000）。半天、北海道、札幌國際、星野不變。
   * 淡季不與全天早鳥疊加（比照第二彈）；半天淡季現折照常。時間一過自動回到一般價＋淡季折抵。
   * 測試用：網址加 ?eb3=1 / ?eb3=0 強制開關。 */
  const EB3_END = Date.parse('2026-11-30T23:59:59.999+08:00');
  const EB3_ON = (() => { const q = (location.search.match(/[?&]eb3=([01])/) || [])[1]; return q ? q === '1' : Date.now() <= EB3_END; })();
  const EB3 = { label: '早鳥限時優惠第三彈', until: '2026/11/30',
    yuzawaFull: [12000, 13000, 14000, 15000, 16000] }; // 一般全天價 −NT$1,000，5–6 人用最後一格
  /* 北海道 85 折：2026/11/30 23:59（台北時間）前預約 → 85 折（百位進位，同早鳥第二彈）。
   * 時間一過自動回到 9 折（Math.round）。測試用：網址加 ?hk85=1 / ?hk85=0 強制開關。 */
  const HK85_END = Date.parse('2026-11-30T23:59:59.999+08:00');
  const HK85_ON = (() => { const q = (location.search.match(/[?&]hk85=([01])/) || [])[1]; return q ? q === '1' : Date.now() <= HK85_END; })();
  (function applyEbDom() {
    const on = EB_EXT_ON;
    document.querySelectorAll('[data-eb-on]').forEach(el => { el.hidden = !on; });
    document.querySelectorAll('[data-eb-off]').forEach(el => { el.hidden = on; });
    document.querySelectorAll('#prices-hokkaido .now').forEach(el => {
      const name = el.closest('.px-rcard')?.querySelector('.px-rcard-name')?.textContent.trim();
      const use85 = (on && name !== '星野') || HK85_ON;
      const text = use85 ? el.dataset.hk85Text : el.dataset.offText;
      if (text) el.textContent = text;
    });
    const on3 = EB3_ON && !on; // 第二彈測試（?eb=1）時仍走第二彈畫面
    document.querySelectorAll('[data-eb3-on]').forEach(el => { el.hidden = !on3; });
    document.querySelectorAll('[data-eb3-off]').forEach(el => { el.hidden = on3; });
    if (!on) {
      document.querySelectorAll('[data-hk85-on]').forEach(el => { el.hidden = !HK85_ON; });
      document.querySelectorAll('[data-hk85-off]').forEach(el => { el.hidden = HK85_ON; });
    }
  })();
  const EARLY_BIRD = HK85_ON ? { rate: 0.85, label: '85 折優惠' } : { rate: 0.9, label: '9 折優惠' };
  const SEASON_LABEL = { low: '淡季', peak: '旺季', super: '超旺季' };
  const YUZAWA_BASIS = '2026–27 課程費用，整組總價；實際費用以我們的回覆為準';

  function parseISODate(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    return { y: +m[1], m: +m[2], d: +m[3], iso: `${m[1]}-${m[2]}-${m[3]}` };
  }
  function hkTodayISO() {
    const n = new Date();
    const p = x => String(x).padStart(2, '0');
    return `${n.getFullYear()}-${p(n.getMonth() + 1)}-${p(n.getDate())}`;
  }
  /** 'low' | 'peak' | 'super' | null (outside the published season). Year is ignored. */
  function seasonOf(iso) {
    const p = parseISODate(iso);
    if (!p) return null;
    const md = p.m * 100 + p.d;
    if (md >= 1215 || md <= 102) return 'super'; // 12/15–1/2
    if (md >= 1201 && md <= 1214) return 'low';  // 12/1–12/14
    if (md >= 103 && md <= 302) return 'peak';   // 1/3–3/2
    if (md >= 303 && md <= 415) return 'low';    // 3/3–4/15
    return null;
  }
  function resortKey(resort) {
    const s = String(resort || '');
    if (!s.startsWith('北海道・')) return null;
    const key = s.slice('北海道・'.length);
    return HOKKAIDO_BASE[key] ? key : null;
  }
  function isEarlyBirdOn() { return HOKKAIDO_DISCOUNT_ON; }
  if (!HOKKAIDO_DISCOUNT_ON) {
    document.querySelectorAll('.hk-disc-only').forEach(el => { el.hidden = true; el.style.display = 'none'; });
    document.querySelectorAll('#prices-hokkaido .price-cell').forEach(c => {
      const was = c.querySelector('s.was'), now = c.querySelector('.now');
      if (was && now) { now.textContent = was.textContent; was.remove(); }
    });
  }
  function applyEarlyBird(raw) {
    return HK85_ON
      ? 100 * Math.round(raw * EARLY_BIRD.rate / 100) // 85 折百位進位，同早鳥第二彈
      : Math.round(raw * EARLY_BIRD.rate);            // 9 折，同 97d085e
  }
  // 第二彈的北海道 85 折只在百分比折扣開啟時生效；關閉後不打折、也不標成早鳥價
  const ebExt = key => HOKKAIDO_DISCOUNT_ON && EB_EXT_ON && !EB_EXCLUDE.has(key);
  // NT$ list price × rate; HK85 / 早鳥第二彈 85 折 rounds to NT$100，9 折用 Math.round
  const hkDiscTwd = (twd, key) => ebExt(key) ? 100 * Math.round(twd * EB_EXT.rate / 100) : applyEarlyBird(twd);
  const hkDiscJpy = (jpy, key) => Math.round(jpy * (ebExt(key) ? EB_EXT.rate : EARLY_BIRD.rate));
  function basisText(early, seasons) {
    const bits = [];
    if (early) bits.push(HK85_ON ? '含 85 折' : '含 9 折');
    if (seasons && seasons.length) bits.push('季節：' + seasons.join('・'));
    bits.push('實際以確認為準');
    return bits.join('；');
  }
  function basisTextEb(seasons) {
    const bits = [`含早鳥限時優惠第二彈（${EB_EXT.until} 截止，整季適用）`];
    if (seasons && seasons.length) bits.push('季節：' + seasons.join('・'));
    bits.push('實際以確認為準');
    return bits.join('；');
  }
  function quoteResult(reason, display, extra) {
    const later = reason === 'over_max' ? '私訊報價' : '另行報價';
    const basis = reason === 'out_of_season'
      ? '所選日期不在公布季節內，請私訊報價'
      : reason === 'over_max'
        ? '5 人以上請私訊報價'
        : '北海道課程費用依雪場與日期另行報價，歡迎私訊詢問';
    return Object.assign({
      ok: false,
      quoteRequired: true,
      hokkaido: true,
      reason,
      amount: null,
      display,
      deposit: null,
      balance: null,
      depositDisplay: later,
      balanceDisplay: later,
      basis,
      days: [],
      breakdown: null
    }, extra || {});
  }
  function dayFee({ resort, people, slot, date, asOf }) {
    const key = resortKey(resort) || (HOKKAIDO_BASE[resort] ? resort : null);
    if (!key) return { ok: false, reason: 'unknown_resort' };
    const n = Number(people);
    if (!Number.isInteger(n) || n < 1) return { ok: false, reason: 'people' };
    if (n > 4) return { ok: false, reason: 'over_max' };
    const sk = slotKey(slot);
    const season = seasonOf(date);
    if (!season) return { ok: false, reason: 'out_of_season', date };
    const base = HOKKAIDO_BASE[key][sk][n - 1];
    const surcharge = NO_SURCHARGE.has(key) ? 0 : SEASON_SURCHARGE[season][sk];
    const raw = base + surcharge;
    const early = isEarlyBirdOn(asOf);
    return {
      ok: true,
      date: parseISODate(date)?.iso || date,
      resort: key,
      people: n,
      slot: sk,
      season,
      seasonLabel: SEASON_LABEL[season],
      base,
      surcharge,
      raw,              // JPY
      earlyBird: early,
      amountJpy: early ? hkDiscJpy(raw, key) : raw,
      amount: early ? hkDiscTwd(jpyToTwd(raw), key) : jpyToTwd(raw) // per-day NT$ reference only (discount on the NT$ list price, same as 價表)
    };
  }
  /**
   * JPY: sum of per-day (base + surcharge), then Hokkaido discount while HOKKAIDO_DISCOUNT_ON,
   * then jpyToTwd. 5+ people, unknown resort, or a date outside
   * the published season stays a private quote.
   */
  /* 札幌國際・手稻 搶先開滑 11/20–12/16：NT$ 整組總價，1–4 人、5–6 人共用最後一格。
   * 札幌國際：廣告價（一般價 −NT$1,000；5–6 人為 4 人價 +1,000）。
   * 手稻：Freeride 日圓價 ÷5.06（1–4 人），5–6 人依 +¥5,000／人取 5 人價再換算（半天 10,900、全天 16,800）。 */
  const SAPPORO_EARLY = {
    from: 1120, to: 1216,
    maxPeople: 6,
    resorts: {
      '札幌國際': {
        label: '札幌國際 搶先開滑價',
        table: { half: [8000, 9000, 10000, 11000, 12000], full: [12000, 13000, 14000, 15000, 16000] }
      },
      '手稻': {
        label: '手稻 搶先開滑價',
        table: { half: [6900, 7900, 8900, 9900, 10900], full: [12800, 13800, 14800, 15800, 16800] }
      }
    }
  };
  const inSapporoWindow = iso => { const p = parseISODate(iso); if (!p) return false; const md = p.m * 100 + p.d; return md >= SAPPORO_EARLY.from && md <= SAPPORO_EARLY.to; };
  const sapporoEarlyOf = resort => SAPPORO_EARLY.resorts[resortKey(resort)];
  function estimateHokkaido(args) {
    const { resort, people, dates, asOf, depositRate = 0.3 } = args;
    const list0 = Array.isArray(dates) ? dates : [];
    const n0 = Number(people) || 0;
    const earlyCfg = sapporoEarlyOf(resort);
    const earlyKey = resortKey(resort);
    if (earlyCfg && list0.length && list0.some(d => inSapporoWindow(d.date))) {
      if (!list0.every(d => inSapporoWindow(d.date))) {
        return quoteResult('out_of_season', earlyKey + ' 11/20–12/16 以外的日期，請私訊報價', { resort: earlyKey, people: n0 });
      }
      if (n0 > SAPPORO_EARLY.maxPeople) return quoteResult('over_max', '請私訊報價', { resort: earlyKey, people: n0 });
      if (n0 >= 1) {
        const amount = list0.reduce((s, d) => s + slotUnits(d.slot).reduce((u, k) => { const t = earlyCfg.table[k]; return u + t[Math.min(n0, t.length) - 1]; }, 0), 0);
        const deposit = Math.round(amount * depositRate);
        const halfDays = list0.filter(d => slotKey(d.slot) === 'half').length;
        return {
          ok: true, quoteRequired: false, hokkaido: true, sapporoEarly: true, label: earlyCfg.label,
          amount, display: ntd(amount), deposit, balance: amount - deposit,
          depositDisplay: ntd(deposit), balanceDisplay: ntd(amount - deposit),
          basis: earlyCfg.label + '，整組總價；實際以確認為準',
          earlyBird: false, resort: earlyKey, people: n0, days: [],
          breakdown: { halfDays, fullDays: list0.length - halfDays, totalPeople: n0, seasons: ['搶先開滑'] }
        };
      }
    }
    return estimateHokkaidoPartner(args);
  }
  function estimateHokkaidoPartner({ resort, people, dates, asOf, depositRate = 0.3 }) {
    const n = Number(people) || 0;
    const list = Array.isArray(dates) ? dates : [];
    const key = resortKey(resort);
    const early = isEarlyBirdOn(asOf);
    if (!key) return quoteResult('unknown_resort', '北海道課程將由學校另行報價', { earlyBird: early });
    if (n > 4) return quoteResult('over_max', '5 人以上請私訊報價', { earlyBird: early, resort: key, people: n });
    if (n < 1 || !list.length) {
      return {
        ok: true,
        quoteRequired: false,
        hokkaido: true,
        amount: null,
        display: '—',
        deposit: null,
        balance: null,
        depositDisplay: '—',
        balanceDisplay: '—',
        basis: basisText(early),
        earlyBird: early,
        resort: key,
        people: n,
        days: [],
        breakdown: null
      };
    }
    const days = [];
    for (const d of list.flatMap(x => slotUnits(x.slot).map(k => ({ date: x.date, slot: k === 'full' ? '全日' : '半日' })))) {
      const one = dayFee({ resort: key, people: n, slot: d.slot, date: d.date, asOf });
      if (!one.ok) {
        if (one.reason === 'out_of_season') {
          return quoteResult('out_of_season', '所選日期不在公布季節內，請私訊報價', {
            earlyBird: early, resort: key, people: n, badDate: one.date
          });
        }
        return quoteResult(one.reason, '北海道課程將由學校另行報價', { earlyBird: early, resort: key, people: n });
      }
      days.push(one);
    }
    const rawJpy = days.reduce((s, d) => s + d.raw, 0);
    const totalJpy = early ? hkDiscJpy(rawJpy, key) : rawJpy;
    const depositJpy = Math.ceil(depositRate * Math.max(0, totalJpy));
    const amount = early ? hkDiscTwd(jpyToTwd(rawJpy), key) : jpyToTwd(rawJpy); // discount on NT$ list price → matches 價表
    const deposit = jpyToTwd(depositJpy);
    const balance = amount - deposit;
    const halfDays = days.filter(d => d.slot === 'half').length;
    const fullDays = days.filter(d => d.slot === 'full').length;
    const seasonsUsed = [...new Set(days.map(d => d.seasonLabel))];
    return {
      ok: true,
      quoteRequired: false,
      hokkaido: true,
      amount,
      display: ntd(amount),
      deposit,
      balance,
      depositDisplay: ntd(deposit),
      balanceDisplay: ntd(balance),
      basis: ebExt(key) ? basisTextEb(NO_SURCHARGE.has(key) ? null : seasonsUsed) : basisText(early, NO_SURCHARGE.has(key) ? null : seasonsUsed),
      ebExt: ebExt(key),
      earlyBird: early,
      earlyBirdRate: early ? (ebExt(key) ? EB_EXT.rate : EARLY_BIRD.rate) : 1,
      jpy: { raw: rawJpy, total: totalJpy, deposit: depositJpy, balance: totalJpy - depositJpy },
      resort: key,
      people: n,
      days,
      breakdown: { halfDays, fullDays, totalPeople: n, seasons: seasonsUsed }
    };
  }
  function priceNote(price) {
    if (price && price.sapporoEarly) return (price.resort || '札幌國際') + '搶先開滑價；實際以確認為準';
    if (price && price.hokkaido && price.amount != null && !price.quoteRequired) {
      if (price.ebExt) return '含早鳥限時優惠第二彈；實際以確認為準';
      return price.earlyBird ? (HK85_ON ? '含 85 折；實際以確認為準' : '含 9 折；實際以確認為準') : '實際以確認為準';
    }
    return '以我們的回覆為準';
  }

  // 預估費用 only after a real 雪場 is chosen; '由教練建議' / empty shows a placeholder and submits no amount
  // 越後湯澤 resorts with an extra fee: + NT$ per lesson day per group (half or full day)
  const YUZAWA_SURCHARGE = { '神立': 2000, '石打丸山': 2000, '神樂': 2000 };
  // 越後湯澤 淡季優惠：每堂（半天／全天）現折 NT$1,000；12/24–3/2 一般價格
  const YUZAWA_OFFSEASON = { off: 1000, ranges: [['2026-12-18', '2026-12-23'], ['2027-03-03', '2027-04-15']] };
  const isYuzawaOffseason = iso => YUZAWA_OFFSEASON.ranges.some(([a, z]) => iso >= a && iso <= z);
  const NO_RESORT_TEXT = '選擇雪場後顯示';
  const hasResort = b => { const r = String(b.resort || '').trim(); return !!r && !/由教練建議/.test(r); };
  /* ---------- 折扣碼 ----------
   * 這裡只存代碼的 SHA-256（先 trim 再轉小寫後再雜湊），不要把明文寫進這個檔案。
   * 新增代碼時，在瀏覽器 Console 執行：
   *   const t = 'YOURCODE'.trim().toLowerCase();
   *   crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)).then(buf => {
   *     console.log([...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join(''));
   *   });
   * 然後把結果加進 DISCOUNT_CODES，例如：
   *   { hash: '<64 位 hex>', type: 'percent', value: 10 }
   *   { hash: '<64 位 hex>', type: 'fixed', value: 1000, expires: '2026-12-31', min: 8000 }
   * type percent = 依目前顯示的預估費用（已含早鳥）打 value%；fixed = 現折 NT$ value。
   * expires 可省略，台北時間該日 23:59:59 前有效；min 可省略，預估費用需達此 NT$ 門檻。
   * 比對不分大小寫。星野同樣以畫面上的 NT$ 預估為準（日圓已換算）。
   */
  const DISCOUNT_CODES = [
    { hash: '62edca691b3f86ccec256ccce6f3428d2ad94980a9bb6089cddbf686ab8c86ca', type: 'percent', value: 10 }
  ];
  const promoState = { applied: null, status: '', open: false };
  async function sha256hex(str) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  const taipeiEndMs = iso => Date.parse(iso + 'T23:59:59.999+08:00');
  function promoOffAmount(amount, rule) {
    if (amount == null || !isFinite(amount) || amount <= 0) return 0;
    if (rule.min && amount < Number(rule.min)) return null;
    const off = rule.type === 'percent' ? Math.round(amount * Number(rule.value) / 100) : Math.round(Number(rule.value));
    if (!isFinite(off) || off < 0) return 0;
    return Math.min(off, amount);
  }
  function applyPromoToPrice(price) {
    const out = { ...price, amountOriginal: price.amount, displayOriginal: price.display, discount: 0, code: '' };
    const rule = promoState.applied;
    if (!rule || price.quoteRequired || price.needsResort || price.amount == null) return out;
    if (rule.expires && Date.now() > taipeiEndMs(rule.expires)) {
      promoState.applied = null; promoState.status = 'expired';
      return out;
    }
    const off = promoOffAmount(price.amount, rule);
    if (off == null) {
      promoState.applied = null; promoState.status = 'min';
      return out;
    }
    if (off <= 0) return out;
    const amount = price.amount - off;
    const rate = (booking.depositRate != null) ? booking.depositRate : 0.3;
    const deposit = Math.round(amount * rate);
    const balance = amount - deposit;
    booking.deposit = deposit; booking.balance = balance;
    return { ...out, amount, discount: off, code: rule.code, display: ntd(amount), deposit, balance,
      depositDisplay: ntd(deposit), balanceDisplay: ntd(balance) };
  }
  function promoStatusText() {
    return promoState.status === 'invalid' ? '折扣碼無效'
      : promoState.status === 'expired' ? '折扣碼已過期'
      : promoState.status === 'min' ? '尚未達到此折扣碼的使用門檻'
      : promoState.status === 'empty' ? '請輸入折扣碼'
      : promoState.status === 'unavailable' ? '目前無法驗證折扣碼'
      : '';
  }
  function syncPromoUI() {
    const applied = !!promoState.applied;
    const msg = applied ? '' : promoStatusText();
    const open = !applied && !!promoState.open;
    document.querySelectorAll('[data-promo]').forEach(box => {
      box.classList.toggle('is-applied', applied);
      box.classList.toggle('is-open', open);
      box.classList.toggle('is-error', open && !!msg);
      const ok = box.querySelector('.promo-ok');
      if (ok) ok.hidden = !applied;
      const st = box.querySelector('.promo-status');
      if (st) st.textContent = open ? msg : '';
      const tog = box.querySelector('[data-promo-toggle]');
      if (tog) tog.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (applied) {
        const input = box.querySelector('.promo-input');
        if (input) input.value = promoState.applied.code || '';
      }
    });
  }
  function syncPriceDisplay() {
    const p = booking.price || {};
    const hasOff = p.discount > 0 && p.amount != null && !p.quoteRequired && !p.needsResort;
    document.querySelectorAll('.price-was').forEach(el => {
      el.textContent = hasOff ? (p.displayOriginal || (p.amountOriginal != null ? ntd(p.amountOriginal) : '')) : '';
      el.hidden = !hasOff;
    });
    document.querySelectorAll('.price-disc').forEach(el => {
      el.textContent = hasOff ? ('折扣 −' + ntd(p.discount)) : '';
      el.hidden = !hasOff;
    });
    syncPromoUI();
  }
  async function applyPromo(raw) {
    const code = String(raw || '').trim();
    const fail = st => { promoState.applied = null; promoState.status = st; promoState.open = true; if (typeof updateLive === 'function') updateLive(); else syncPromoUI(); return false; };
    if (!code) return fail('empty');
    if (!crypto.subtle) return fail('unavailable');
    const hex = await sha256hex(code.toLowerCase());
    const rule = DISCOUNT_CODES.find(c => c.hash === hex);
    if (!rule) return fail('invalid');
    if (rule.expires && Date.now() > taipeiEndMs(rule.expires)) return fail('expired');
    promoState.applied = { ...rule, code };
    promoState.status = 'ok';
    promoState.open = false;
    if (typeof updateLive === 'function') updateLive(); else { booking.price = computePrice(booking); syncPriceDisplay(); }
    return promoState.status === 'ok' && !!promoState.applied;
  }
  function clearPromo() {
    promoState.applied = null;
    promoState.status = '';
    promoState.open = false;
    document.querySelectorAll('.promo-input').forEach(el => { el.value = ''; });
    if (typeof updateLive === 'function') updateLive(); else { booking.price = computePrice(booking); syncPriceDisplay(); }
  }
  function computePrice(b) {
    const full = computePriceRaw(b);
    if (!hasResort(b)) {
      b.deposit = null; b.balance = null;
      return applyPromoToPrice({ ...full, amount: null, display: NO_RESORT_TEXT, deposit: null, balance: null,
        depositDisplay: '—', balanceDisplay: '—', quoteRequired: false, hokkaido: false, earlyBird: false,
        note: '以我們的回覆為準', needsResort: true });
    }
    return applyPromoToPrice(full);
  }
  function computePriceRaw(b) {
    const people = Number(b.totalPeople) || 0;
    const halfDays = b.dates.filter(d => slotKey(d.slot) === 'half').length;
    const fullDays = b.dates.filter(d => slotKey(d.slot) === 'full').length;
    const duration = !b.dates.length ? null : (halfDays && fullDays ? 'mixed' : (fullDays ? 'full' : 'half'));
    b.duration = duration;
    b.durationLabel = duration === 'mixed' ? `半日 ${halfDays} 天・全日 ${fullDays} 天` : (duration ? `${CONFIG.durations[duration]} × ${b.dates.length} 天` : '');
    const nightDays = isNightResort(b.resort) ? b.dates.filter(d => NIGHT_SLOTS.includes(d.slot)) : [];
    const amPmDays = b.dates.filter(d => d.slot === '上午＋下午');
    if (amPmDays.length) b.durationLabel += `（含上午＋下午：${amPmDays.map(d => d.date).join('、')}）`;
    if (nightDays.length) b.durationLabel += `（含夜場：${nightDays.map(d => d.date + ' ' + d.slot).join('、')}）`;
    const hokkaido = String(b.resort || '').startsWith('北海道・');
    if (hokkaido) {
      const hk = estimateHokkaido({
        resort: b.resort,
        people,
        dates: b.dates,
        asOf: hkTodayISO(),
        depositRate: b.depositRate != null ? b.depositRate : 0.3
      });
      b.deposit = hk.deposit;
      b.balance = hk.balance;
      return {
        currency: CONFIG.currency,
        label: hk.quoteRequired ? CONFIG.priceLabel : hk.label ? hk.label : hk.ebExt ? EB_EXT.label : (hk.earlyBird ? EARLY_BIRD.label : '北海道課程費用'),
        amount: hk.amount,
        display: hk.display,
        deposit: hk.deposit,
        balance: hk.balance,
        depositDisplay: hk.depositDisplay,
        balanceDisplay: hk.balanceDisplay,
        quoteRequired: !!hk.quoteRequired,
        hokkaido: true,
        earlyBird: !!hk.earlyBird,
        basis: hk.basis,
        note: priceNote(hk),
        duration,
        durationLabel: b.durationLabel,
        breakdown: hk.breakdown || { halfDays, fullDays, totalPeople: people }
      };
    }
    const overMax = people > CONFIG.maxPricedPeople;
    let amount = null, offDays = 0;
    if (!overMax && people >= 1 && b.dates.length) {
      const extra = YUZAWA_SURCHARGE[String(b.resort || '').trim()] || 0; // per lesson day per group
      const units = d => slotUnits(d.slot);
      const yzPrice = (k, n) => {
        const i = Math.min(n, CONFIG.PRICE_TABLE[k].length) - 1;
        if (EB_EXT_ON) return EB_EXT.yuzawa[k][i];
        if (EB3_ON && k === 'full') return EB3.yuzawaFull[i];
        return CONFIG.PRICE_TABLE[k][i];
      };
      // 第二彈：淡季完全關閉（整季早鳥價）。第三彈：全天已含現折，淡季不再另折；半天淡季照常。
      offDays = b.dates.reduce((s, d) => {
        if (!isYuzawaOffseason(d.date)) return s;
        const u = units(d);
        if (EB_EXT_ON) return s;
        if (EB3_ON) return s + u.filter(k => k === 'half').length;
        return s + u.length;
      }, 0); // 淡季 per lesson (全日＋夜場 = 2)
      amount = b.dates.reduce((sum, d) => sum + units(d).reduce((s, k) => s + yzPrice(k, people), 0) + extra, 0) - offDays * YUZAWA_OFFSEASON.off;
    }
    const offNote = offDays ? `淡季優惠 −${ntd(offDays * YUZAWA_OFFSEASON.off)}${offDays > 1 ? `（NT$1,000 × ${offDays} 堂）` : ''}` : '';
    const deposit = amount == null ? null : Math.round(amount * b.depositRate);
    const balance = amount == null ? null : amount - deposit;
    b.deposit = deposit;
    b.balance = balance;
    const quote = overMax ? '5 人以上請私訊報價' : '—';
    const show = value => value == null ? quote : ntd(value);
    const later = overMax ? '私訊報價' : null;
    return {
      currency: CONFIG.currency,
      label: EB_EXT_ON ? EB_EXT.label : EB3_ON ? EB3.label : CONFIG.priceLabel,
      amount,
      display: show(amount),
      deposit,
      balance,
      depositDisplay: later || show(deposit),
      balanceDisplay: later || show(balance),
      quoteRequired: overMax,
      hokkaido: false,
      earlyBird: false,
      offseasonDays: offDays,
      offseasonNote: offNote,
      basis: EB_EXT_ON ? `早鳥限時優惠第二彈（${EB_EXT.until} 截止，整季適用），整組總價；實際費用以我們的回覆為準`
        : EB3_ON ? `早鳥限時優惠第三彈（${EB3.until} 截止，全天整季適用），整組總價；實際費用以我們的回覆為準` : YUZAWA_BASIS,
      note: offNote || '以我們的回覆為準',
      duration,
      durationLabel: b.durationLabel,
      breakdown: { halfDays, fullDays, totalPeople: people }
    };
  }
  function captureUtm() {
    let q;
    try { q = new URLSearchParams(location.search); } catch (_) { return null; }
    const out = {};
    const src = q.get('utm_source');
    const camp = q.get('utm_campaign');
    if (src) out.utm_source = src;
    if (camp) out.utm_campaign = camp;
    return Object.keys(out).length ? out : null;
  }
  const capturedUtm = captureUtm();
  function buildPayload() {
    booking.price = computePrice(booking);
    const payload = JSON.parse(JSON.stringify({ ...booking, submittedAt: new Date().toISOString(), source: booking.source || '' }));
    if (booking.price && booking.price.discount > 0) {
      payload.code = booking.price.code;
      payload.discount = booking.price.discount;
    } else {
      delete payload.code; delete payload.discount;
    }
    if (!payload.adultAge) { delete payload.adultAge; delete payload.adultAges; }
    if (capturedUtm) payload.utm = { ...capturedUtm };
    return payload;
  }

  window.SNOWMODE = {
    booking, CONFIG, computePrice, buildPayload, estimateHokkaido, seasonOf, jpyToTwd,
    DISCOUNT_CODES, hashCode: sha256hex, applyPromo, clearPromo, bookingRef,
    async submitBooking(payload) {
      // text/plain avoids a CORS preflight, which Apps Script doesn't support
      const r = await fetch(CONFIG.endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload) });
      const text = await r.text();
      let data = null;
      try { data = JSON.parse(text); } catch (_) {}
      if (!data || data.ok !== true || !data.ref) {
        const err = new Error((data && data.error) || 'submit failed');
        if (data && data.ref) err.ref = data.ref;
        throw err;
      }
      return data;
    }
  };

  /* One booking number per submission: SM-MMDD-XXXX, date in Asia/Taipei (same as the Apps Script). */
  function bookingRef(now) {
    const d = now || new Date();
    let mm, dd;
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit' }).formatToParts(d);
      mm = parts.find(p => p.type === 'month').value;
      dd = parts.find(p => p.type === 'day').value;
    } catch (_) {
      const t = new Date(d.getTime() + 8 * 3600000);
      mm = String(t.getUTCMonth() + 1).padStart(2, '0');
      dd = String(t.getUTCDate()).padStart(2, '0');
    }
    let chars = '';
    while (chars.length < 4) chars += Math.random().toString(36).slice(2);
    return 'SM-' + mm + dd + '-' + chars.slice(0, 4).toUpperCase();
  }

  /* ---------- backup: email the booking (FormSubmit) when the Apps Script backend fails ---------- */
  const BACKUP_EMAIL = 'a930021521@gmail.com';
  async function emailBooking(p) {
    const ref = p.ref || bookingRef();
    p.ref = ref;
    const r = await fetch('https://formsubmit.co/ajax/' + BACKUP_EMAIL, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ _subject: '【SNOWMODE 網站預約】' + (p.name || '') + ' ' + ref, _template: 'box', _captcha: 'false', 預約編號: ref, 內容: bookingText(p) })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || String(d.success) !== 'true') throw new Error('email backup failed');
    return { ok: true, ref };
  }

  /* ---------- fallback: send the booking via LINE when the form backend fails ---------- */
  const LINE_OA = '@dqi1670m';
  function bookingText(p) {
    const c = p.contact || {};
    const days = (p.dates || []).map(d => d.date + ' ' + (d.slot || '')).join('、');
    const kids = p.children ? '，小孩 ' + p.children + ' 位（' + (p.childAges || []).join('、') + ' 歲）' : '';
    return ['【SNOWMODE 預約需求】',
      p.ref ? '預約編號：' + p.ref : '',
      '姓名：' + (p.name || ''),
      '電話：' + (p.phone || '') + (p.phoneWhatsApp ? '（可 WhatsApp）' : ''),
      '聯絡方式：' + (c.method || '') + ' ' + (c.id || c.email || ''),
      '日期：' + days,
      '雪場：' + (p.resort || ''),
      '板類：' + (p.discipline || '') + '　程度：' + (p.level || ''),
      '人數：大人 ' + (p.adults || 0) + ' 位' + kids,
      '預估費用：' + ((p.price && p.price.display) || '—'),
      (p.discount || (p.price && p.price.discount)) ? ('折扣：−' + ntd(p.discount || p.price.discount) + (p.code || (p.price && p.price.code) ? '（已套用折扣碼）' : '')) : '',
      p.adultAge ? '大人大約年齡：' + p.adultAge : '',
      p.notes ? '備註：' + p.notes : ''].filter(Boolean).join('\n');
  }
  function showLineFallback(p) {
    const text = bookingText(p);
    let box = $('#line-fallback');
    if (!box) { box = document.createElement('div'); box.id = 'line-fallback'; msgEl.after(box); }
    box.innerHTML = '<p>您填寫的內容已整理好，按下方按鈕會開啟 LINE 並帶入內容，送出即可。</p>' +
      '<a class="lf-btn" target="_blank" rel="noopener" href="https://line.me/R/oaMessage/' + LINE_OA + '/?' + encodeURIComponent(text) + '">用 LINE 傳送預約內容</a>' +
      '<button type="button" class="lf-copy">複製內容</button><pre>' + esc(text) + '</pre>';
    box.querySelector('.lf-copy').onclick = () => { navigator.clipboard?.writeText(text).then(() => toast('已複製'), () => {}); };
    track('booking_line_fallback', { resort: p.resort || '' });
  }

  /* ---------- toast ---------- */
  const toastEl = $('#toast'); let tt;
  const toast = m => { toastEl.textContent = m; toastEl.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => toastEl.classList.remove('show'), 2400); };

  /* ---------- header ---------- */
  const nav = $('#nav');
  const onScroll = () => nav.classList.toggle('solid', scrollY > 40);
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
  const menuBtn = $('.menu-btn');
  const setMenu = open => {
    body.classList.toggle('menu-open', open);
    menuBtn.setAttribute('aria-expanded', open);
    menuBtn.setAttribute('aria-label', open ? '關閉選單' : '開啟選單');
    body.style.overflow = open ? 'hidden' : '';
  };
  menuBtn.addEventListener('click', () => setMenu(!body.classList.contains('menu-open')));
  $$('#menu a').forEach(a => a.addEventListener('click', () => setMenu(false)));
  addEventListener('keydown', e => { if (e.key === 'Escape' && body.classList.contains('menu-open')) { setMenu(false); menuBtn.focus(); } });
  addEventListener('resize', () => { if (innerWidth > 860) setMenu(false); });

  /* placeholder links */
  $$('[data-todo]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); toast(a.dataset.todo); }));

  /* ---------- form refs ---------- */
  const form = $('#book-form');
  const setRadio = (name, val) => { const r = form.querySelector(`input[name="${name}"][value="${val}"]`); if (r) r.checked = true; };

  /* ---------- skill levels (descriptions depend on 單板 / 雙板; submitted value = "Lv.N 描述") ---------- */
  const LEVELS = {
    '單板': ['從來沒學過', '學過但忘光光', '能用後刃、前刃推坡與落葉飄', '能在初級道連續轉彎，能自己搭纜車', '能在中級道穩定轉彎、控制速度', '能刻滑，開始挑戰陡坡、公園或粉雪'],
    '雙板': ['從來沒學過', '學過但忘光光', '能用八字停下、轉彎', '能在初級道連續八字轉彎，開始平行式', '能在中級道平行式轉彎', '能刻滑，開始挑戰陡坡、蘑菇或粉雪']
  };
  function renderLevels(disc) {
    const list = LEVELS[disc] || LEVELS['雙板'];
    $$('#level-field input[name="level"]').forEach(r => {
      const n = +r.dataset.lv, d = list[n];
      if (!d) return;
      r.value = `Lv.${n} ${d}`;
      r.nextElementSibling.nextElementSibling.textContent = d;
    });
    const sel = form.querySelector('input[name="level"]:checked');   // keeps the same Lv number
    booking.level = sel ? sel.value : '';
  }

  /* ---------- discipline (ski / board) sync ---------- */
  function setDiscipline(v) {
    v = v === '單板' || v === '雙板' ? v : '';
    booking.discipline = v;
    renderLevels(v);
    const box = $('.disc-switch');
    if (box) {
      box.dataset.state = v;
      $$('.disc-switch .ds-label').forEach((l, i) => {
        const on = l.dataset.disc === v;
        l.classList.toggle('on', on);
        l.setAttribute('aria-checked', String(on));
        l.tabIndex = (v ? on : i === 0) ? 0 : -1;   // roving tabindex; first option focusable when nothing is picked
      });
    }
    const hv = $('#disc-val'); if (hv) hv.value = v;
    $$('.disc-name').forEach(s => s.textContent = v || '所選板類');
    $$('#quick input[name="q-discipline"]').forEach(q => { q.checked = q.value === v; });
    if (v) { setErr('discipline', ''); setErr('q-discipline', ''); }
    updateLive();
  }
  /* booking step-1 板類: radiogroup of two labels (單板 left, 雙板 right) with the track in between.
     No default. Track click: picks the clicked side when nothing is chosen yet, otherwise toggles.
     Keyboard: Tab to the group, Space/Enter picks the focused option, ←/→/Home/End move + pick. */
  const discSwitch = $('#disc-switch');
  const discLabels = $$('.disc-switch .ds-label');
  const focusDisc = v => { const l = discLabels.find(x => x.dataset.disc === v); if (l) l.focus({ preventScroll: true }); };
  if (discSwitch) {
    discSwitch.addEventListener('click', e => {
      let v;
      if (!booking.discipline) { const r = discSwitch.getBoundingClientRect(); v = (e.clientX && e.clientX < r.left + r.width / 2) ? '單板' : '雙板'; }
      else v = booking.discipline === '單板' ? '雙板' : '單板';
      setDiscipline(v); focusDisc(v);
    });
  }
  discLabels.forEach(l => {
    l.addEventListener('click', () => { setDiscipline(l.dataset.disc); focusDisc(l.dataset.disc); });
    l.addEventListener('keydown', e => {
      let v = { ArrowLeft: '單板', ArrowUp: '單板', ArrowRight: '雙板', ArrowDown: '雙板', Home: '單板', End: '雙板' }[e.key];
      if (!v && (e.key === ' ' || e.key === 'Enter')) v = l.dataset.disc;
      if (v) { e.preventDefault(); setDiscipline(v); focusDisc(v); }
    });
  });

  /* ---------- calendar (multi, non-consecutive) ---------- */
  const pad2 = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const now = new Date(); const todayISO = iso(now);
  const minMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const maxMonth = new Date(now.getFullYear(), now.getMonth() + CONFIG.monthsAhead, 1);
  // open on the first month (from today) that contains a non-past in-season date
  const firstSeasonMonth = (() => {
    for (let d = new Date(now.getFullYear(), now.getMonth(), now.getDate()); d < new Date(maxMonth.getFullYear(), maxMonth.getMonth() + 1, 1); d.setDate(d.getDate() + 1)) {
      if (seasonOf(iso(d))) return new Date(d.getFullYear(), d.getMonth(), 1);
    }
    return minMonth;
  })();
  let view = new Date(firstSeasonMonth);
  const DOW = '日一二三四五六';
  const fmtDate = s => { const d = new Date(s + 'T00:00:00'); return `${d.getMonth() + 1}/${d.getDate()}（${DOW[d.getDay()]}）`; };
  const calGrid = $('#cal-grid'), calMonth = $('#cal-month');

  function renderCal() {
    const y = view.getFullYear(), m = view.getMonth();
    calMonth.textContent = `${y} 年 ${m + 1} 月`;
    const first = new Date(y, m, 1).getDay(), n = new Date(y, m + 1, 0).getDate();
    let html = '';
    for (let i = 0; i < first; i++) html += '<span aria-hidden="true"></span>';
    for (let d = 1; d <= n; d++) {
      const s = `${y}-${pad2(m + 1)}-${pad2(d)}`;
      const sel = booking.dates.some(x => x.date === s);
      const past = s < todayISO;
      html += `<button type="button" data-date="${s}" aria-pressed="${sel}" aria-label="${m + 1} 月 ${d} 日（${DOW[new Date(y, m, d).getDay()]}）${sel ? '，已選' : ''}"${past ? ' disabled' : ''}${s === todayISO ? ' class="today"' : ''}>${d}</button>`;
    }
    calGrid.innerHTML = html;
    $('[data-cal="-1"]').disabled = view <= minMonth;
    $('[data-cal="1"]').disabled = view >= maxMonth;
  }
  $$('[data-cal]').forEach(b => b.addEventListener('click', () => { view = new Date(view.getFullYear(), view.getMonth() + +b.dataset.cal, 1); renderCal(); }));
  function toggleDate(s, force) {
    const i = booking.dates.findIndex(x => x.date === s);
    if (i > -1 && force !== true) booking.dates.splice(i, 1);
    else if (i === -1 && force !== false) {
      if (booking.dates.length >= CONFIG.maxDays) { toast(`最多可選 ${CONFIG.maxDays} 天，更多天數請在備註說明`); return; }
      booking.dates.push({ date: s, slot: '全日' });
    }
    booking.dates.sort((a, b) => a.date.localeCompare(b.date));
    renderCal(); renderDays(); setErr('dates', ''); setParty(booking.adults, booking.children);
  }
  calGrid.addEventListener('click', e => { const b = e.target.closest('[data-date]'); if (b && !b.disabled) toggleDate(b.dataset.date); });

  const daysEl = $('#days'), daysEmpty = $('#days-empty');
  function renderDays() {
    daysEl.innerHTML = booking.dates.map((d, i) => `<li><span class="d-date">${fmtDate(d.date)}</span>
      <span class="d-slots" role="group" aria-label="${fmtDate(d.date)} 的時段（可複選）">${PARTS.filter(([k]) => k !== 'night' || isNightResort(booking.resort)).map(([k, t, sub]) => `<button type="button" class="d-chip d-chip-${k}${k === 'night' ? ' d-chip-night' : ''}" data-day="${i}" data-part="${k}" aria-pressed="${partsFromSlot(d.slot).includes(k)}"><b><i class="d-ico" aria-hidden="true">${CHIP_ICONS[k]}</i>${t}</b><small>${sub}</small></button>`).join('')}</span>
      <button type="button" class="d-del" data-del="${d.date}" aria-label="移除 ${fmtDate(d.date)}">✕</button></li>`).join('');
    daysEmpty.textContent = booking.dates.length ? `已選 ${booking.dates.length} 天` : '還沒有選日期。';
    const nn = $('#night-note'); if (nn) nn.hidden = !isNightResort(booking.resort);
  }
  // leaving 岩原／神立: 夜場 options disappear → 夜場 → 下午 / 全日＋夜場 → 全日
  function syncNightSlots() {
    if (!isNightResort(booking.resort)) booking.dates.forEach(d => { if (NIGHT_SLOTS.includes(d.slot)) { const p = partsFromSlot(d.slot).filter(k => k !== 'night'); d.slot = slotFromParts(p.length ? p : ['pm']); } });
    renderDays();
  }
  daysEl.addEventListener('click', e => { const c = e.target.closest('[data-part]'); if (!c) return;
    const d = booking.dates[+c.dataset.day], k = c.dataset.part; let p = partsFromSlot(d.slot);
    p = p.includes(k) ? p.filter(x => x !== k) : p.filter(x => !(k === 'full' ? ['am', 'pm'] : k === 'night' ? [] : ['full']).includes(x)).concat(k);
    if (!p.length) { toast('每天至少選一個時段'); return; }
    d.slot = slotFromParts(p); renderDays(); updateLive(); });
  daysEl.addEventListener('click', e => { const b = e.target.closest('[data-del]'); if (b) toggleDate(b.dataset.del, false); });

  /* ---------- adults, children, and child ages ---------- */
  const count = v => Math.max(0, parseInt(v, 10) || 0);
  const ageOptions = selected => ['<option value="">請選擇</option>', ...Array.from({ length: 13 }, (_, i) => {
    const age = i + 3; return `<option value="${age}"${String(selected) === String(age) ? ' selected' : ''}>${age} 歲</option>`;
  })].join('');
  function renderChildAges(container, n, prefix) {
    if (!container) return;
    container.innerHTML = Array.from({ length: n }, (_, i) => {
      const value = booking.childAges[i] ?? '';
      return `<label class="age-field">小孩 ${i + 1} 年齡<select name="${prefix}-${i}" data-child-age="${i}" required aria-label="小孩 ${i + 1} 年齡">${ageOptions(value)}</select></label>`;
    }).join('');
  }
  // 越後湯澤 groups max 6 (大人+小孩); 北海道 keeps its own rule
  const partyCap = () => {
    const r = String(booking.resort || '').trim();
    if (r === '北海道・札幌國際' || r === '北海道・手稻') return booking.dates.length && booking.dates.every(d => inSapporoWindow(d.date)) ? SAPPORO_EARLY.maxPeople : Infinity; // 搶先開滑 only
    return r && !r.startsWith('北海道・') ? CONFIG.maxPricedPeople : Infinity;
  };
  function setParty(adults, children) {
    const cap = partyCap();
    booking.adults = Math.min(count(adults), cap);
    booking.children = Math.min(count(children), cap - booking.adults);
    booking.childAges = booking.childAges.slice(0, booking.children);
    booking.totalPeople = booking.adults + booking.children;
    ['#adults', '#q-adults'].forEach(q => { const el = $(q); if (el) el.value = booking.adults; });
    ['#children', '#q-children'].forEach(q => { const el = $(q); if (el) el.value = booking.children; });
    renderChildAges($('#child-ages'), booking.children, 'child-age');
    renderChildAges($('#q-child-ages'), booking.children, 'q-child-age');
    setErr('people', ''); setErr('childAges', ''); setErr('q-party', '');
    $$('[data-person][data-n="1"]').forEach(btn => { btn.disabled = booking.adults + booking.children >= cap; });
    updateLive();
  }
  function syncQuickParty() {
    booking.adults = count($('#q-adults')?.value);
    booking.children = count($('#q-children')?.value);
    booking.childAges = [...document.querySelectorAll('#q-child-ages [data-child-age]')].map(el => el.value ? Number(el.value) : null);
    booking.totalPeople = booking.adults + booking.children;
  }
  $$('[data-person]').forEach(b => b.addEventListener('click', () => {
    const key = b.dataset.person;
    setParty(key === 'adults' ? booking.adults + +b.dataset.n : booking.adults, key === 'children' ? booking.children + +b.dataset.n : booking.children);
  }));
  $$('[data-person-input]').forEach(input => input.addEventListener('input', () => {
    const quickInput = input.id.startsWith('q-');
    setParty($(quickInput ? '#q-adults' : '#adults')?.value, $(quickInput ? '#q-children' : '#children')?.value);
  }));

  /* ---------- contact method label ---------- */
  const cid = form.elements.contactId, cidL = $('#cid-l');
  const CID = { LINE: ['LINE ID', '您的 LINE ID'], WeChat: ['WeChat ID', '您的 WeChat ID'], WhatsApp: ['WhatsApp 號碼', '+886 912 345 678'], Email: ['Email', 'name@example.com'], '電話': ['電話號碼', '+886 912 345 678'] };
  // 電話 reuses the required 手機號碼 field, so the separate ID box is hidden for it
  const PHONE_METHODS = ['電話']; // WhatsApp now has its own number box (contactId)
  function syncMethod() {
    const m = form.elements.contactMethod.value; booking.contact.method = m; cidL.textContent = CID[m][0]; cid.placeholder = CID[m][1]; cid.type = m === 'Email' ? 'email' : 'text'; form.elements.email.closest('label').hidden = m === 'Email';
    $('#cid-field').hidden = PHONE_METHODS.includes(m);
    const wa = m === 'WhatsApp', same = $('#wa-same');
    $('#wa-same-wrap').hidden = !wa;
    if (wa && !waTouched) { same.checked = true; waTouched = true; }
    if (!wa && (same.checked || prevMethod === 'WhatsApp')) { same.checked = false; cid.value = ''; } // a phone number must not stay in the LINE / WeChat ID box
    prevMethod = m;
    syncWaSame();
    setErr('contactId', '');
    syncLineNote();
  }
  // WhatsApp「同手機號碼」: checked = mirror the phone field (read-only), unchecked = manual entry
  let waTouched = false, prevMethod = '';
  function syncWaSame() {
    const on = form.elements.contactMethod.value === 'WhatsApp' && $('#wa-same').checked;
    cid.readOnly = on; cid.classList.toggle('is-synced', on);
    if (on) { const ph = parsePhone(); cid.value = ph.phone || ''; }
  }
  $('#wa-same').addEventListener('change', () => { if (!$('#wa-same').checked) cid.value = ''; syncWaSame(); if (!$('#wa-same').checked) cid.focus(); setErr('contactId', ''); });
  ['input', 'change'].forEach(ev => ['#phone', '#phone-cc', '#phone-cc-other'].forEach(q => { const el = $(q); if (el) el.addEventListener(ev, syncWaSame); }));
  form.elements.contactMethod.addEventListener('change', syncMethod);

  /* ---------- 手機號碼: country code + number ---------- */
  const PHONE_CC = {
    886: { name: '台灣', ph: '0912 345 678' }, 852: { name: '香港', ph: '5123 4567', len: 8 }, 65: { name: '新加坡', ph: '8123 4567', len: 8 },
    60: { name: '馬來西亞', ph: '012 345 6789' }, 86: { name: '中國', ph: '138 0013 8000' }, 81: { name: '日本', ph: '090 1234 5678' },
    853: { name: '澳門', ph: '6123 4567', len: 8 }, other: { name: '', ph: '電話號碼' }
  };
  const phoneCc = form.elements.phoneCc, phoneCcOther = form.elements.phoneCcOther, phoneIn = form.elements.phone;
  function syncPhoneCc() {
    const other = phoneCc.value === 'other';
    phoneCcOther.hidden = !other; phoneCc.closest('.phone-row').classList.toggle('has-other', other);
    phoneIn.placeholder = PHONE_CC[phoneCc.value].ph;
    if (!other) phoneCcOther.setAttribute('aria-invalid', 'false');
  }
  phoneCc.addEventListener('change', () => { syncPhoneCc(); if (phoneIn.value.trim()) checkPhone(); else setErr('phone', ''); if (phoneCc.value === 'other') phoneCcOther.focus(); });
  /* returns { phone: '+886 912345678' } or { error: '…' } */
  function parsePhone() {
    let cc = phoneCc.value === 'other' ? phoneCcOther.value.replace(/[^\d]/g, '') : phoneCc.value;
    if (phoneCc.value === 'other' && !/^\d{1,4}$/.test(cc)) return { error: '請在「+國碼」欄填寫國碼（1–4 位數字，例如英國填 44）', field: 'cc' };
    let raw = phoneIn.value.trim();
    if (!raw) return { error: '請填寫手機號碼，LINE 聯絡不到您時我們會用它聯繫' };
    let d = raw.replace(/[\s\-().．－]/g, '');
    if (/^(\+|00)/.test(d)) { // typed the country code again: accept it if it matches the selected one
      d = d.replace(/^(\+|00)/, '');
      if (!d.startsWith(cc)) return { error: `號碼開頭的國碼和左邊選的不一樣，請在左邊選國碼，號碼欄只要填本地號碼` };
      d = d.slice(cc.length);
    }
    if (!/^\d+$/.test(d)) return { error: '號碼只能填數字（可以有空格或 -）' };
    const n = d.length, info = PHONE_CC[phoneCc.value];
    if (cc === '886') {
      if (!/^0?9\d{8}$/.test(d)) return { error: (n === 10 || n === 9) ? '請填 09 開頭的台灣手機號碼（例如 0912 345 678），市話無法用來傳訊息' : `台灣手機請填 09 開頭的 10 碼（例如 0912 345 678），您目前填了 ${n} 碼` };
    } else if (info.len) {
      if (n !== info.len) return { error: `${info.name}號碼是 ${info.len} 碼，您目前填了 ${n} 碼` };
    } else if (n < 6 || n > 15) {
      return { error: `號碼長度看起來不對（需要 6–15 碼），您目前填了 ${n} 碼` };
    }
    d = d.replace(/^0/, ''); // E.164 drops the national trunk 0 (TW 09…, JP 090…, MY 012…, UK 07…)
    return { phone: `+${cc} ${d}` };
  }
  function checkPhone() {
    const r = parsePhone();
    setErr('phone', r.error || '');
    phoneCcOther.setAttribute('aria-invalid', r.field === 'cc' ? 'true' : 'false');
    if (r.field === 'cc') phoneIn.setAttribute('aria-invalid', 'false');
    return r;
  }
  phoneIn.addEventListener('blur', () => { if (phoneIn.value.trim()) checkPhone(); });
  phoneIn.addEventListener('input', () => { if (phoneIn.getAttribute('aria-invalid') === 'true' && !parsePhone().error) setErr('phone', ''); });
  phoneCcOther.addEventListener('blur', () => { if (phoneIn.value.trim() || phoneCcOther.value.trim()) checkPhone(); });
  syncPhoneCc();

  /* ---------- read form → booking ---------- */
  form.addEventListener('input', e => {
    if (e.target.matches('[data-person-input]')) setParty($('#adults').value, $('#children').value);
    else readForm();
  });
  form.addEventListener('change', e => {
    if (e.target.name === 'level') setErr('level', '');
    if (e.target.matches('[data-person-input]')) setParty($('#adults').value, $('#children').value);
    readForm();
    if (e.target.name === 'resort') { syncNightSlots(); setParty(booking.adults, booking.children); }
  });
  $('#q-child-ages').addEventListener('change', syncQuickParty);
  function readForm() {
    const f = form.elements;
    booking.level = f.level.value;
    booking.language = f.language.value;
    booking.resort = f.resort.value;
    booking.adults = count(f.adults.value);
    booking.children = count(f.children.value);
    booking.childAges = [...form.querySelectorAll('[data-child-age]')].map(el => el.value ? Number(el.value) : null);
    booking.totalPeople = booking.adults + booking.children;
    booking.name = f.name.value.trim();
    booking.contact.method = f.contactMethod.value;
    const ph = parsePhone();
    booking.phone = ph.phone || '';
    booking.phoneWhatsApp = false; // checkbox removed; the WhatsApp number (if chosen) is sent as contact.id
    syncWaSame();
    booking.contact.id = PHONE_METHODS.includes(f.contactMethod.value) ? booking.phone : f.contactId.value.trim();
    booking.contact.email = f.email.value.trim() || (f.contactMethod.value === 'Email' ? booking.contact.id : '');
    booking.notes = f.notes.value.trim();
    booking.source = (f.source && f.source.value || '').trim();
    booking.adultAges = selectedAdultAges();
    booking.adultAge = booking.adultAges.join('、');
    updateLive();
  }
  const ADULT_AGE_OPTIONS = ['20 多歲', '30 多歲', '40 多歲', '50 多歲', '60 歲以上'];
  function selectedAdultAges() {
    const on = new Set($$('#adult-age input[type=checkbox]:checked').map(el => el.value));
    return ADULT_AGE_OPTIONS.filter(v => on.has(v));
  }

  /* ---------- live summary ---------- */
  // customer-facing duration text (booking.durationLabel is left as-is for the payload)
  function durationText(b) {
    const days = b.dates || [], n = days.length; if (!n) return '';
    const NAMES = { full: '全天', am: '半天', pm: '半天', night: '夜場' };
    const PART = { full: '全天', am: '上午', pm: '下午', night: '夜場' };
    const names = days.map(d => { const ps = SLOT_PARTS[d.slot] || [slotKey(d.slot)]; return ps.length === 1 ? (NAMES[ps[0]] || '半天') : ps.map(p => PART[p] || '半天').join('＋'); });
    return names.every(x => x === names[0]) ? `${names[0]} × ${n} 天` : `共 ${n} 天`;
  }
  function datesText(short) {
    if (!booking.dates.length) return '尚未選擇';
    const t = booking.dates.map(d => `${fmtDate(d.date)} ${slotLabel(d.slot)}`);
    return short && t.length > 3 ? t.slice(0, 3).join('、') + ` 等 ${t.length} 天` : t.join('\n');
  }
  // same dates as markup: one row per day; date and time label are kept whole so a long label wraps as a unit
  function datesHTML(short) {
    if (!booking.dates.length) return esc('尚未選擇');
    const rows = booking.dates.map(d => `<span class="dt-row"><span class="dt-d">${esc(fmtDate(d.date))}</span> <span class="dt-s">${esc(slotLabel(d.slot))}</span></span>`);
    return short && rows.length > 3 ? rows.slice(0, 3).join('') + `<span class="dt-row dt-more">等 ${rows.length} 天</span>` : rows.join('');
  }
  function updateLive() {
    booking.price = computePrice(booking);
    const rsel = form.elements.resort, ropt = rsel && rsel.selectedOptions && rsel.selectedOptions[0];
    const map = { discipline: booking.discipline || '尚未選擇', level: booking.level || '—', resort: (ropt && rsel.value ? ropt.textContent.trim() : '') || '尚未選擇', dates: datesText(true), people: `大人 ${booking.adults}・小孩 ${booking.children}（共 ${booking.totalPeople} 人）`, adultAge: booking.adultAge || '', price: booking.price.display };
    $$('[data-live]').forEach(el => { el.textContent = map[el.dataset.live]; });
    $$('[data-live="dates"]').forEach(el => { el.innerHTML = datesHTML(true); });
    $$('[data-live="price"]').forEach(el => { el.classList.toggle('is-quote', !!booking.price.quoteRequired); el.classList.toggle('is-pending', !!booking.price.needsResort); });
    const liveNote = $('#live-price-note');
    if (liveNote) liveNote.textContent = booking.price.note || '以我們的回覆為準';
    $$('.wiz-est-off').forEach(el => { el.textContent = booking.price.offseasonNote || ''; el.hidden = !booking.price.offseasonNote || booking.price.amount == null; });
    $$('[data-adult-age-row]').forEach(el => { el.hidden = !booking.adultAge; });
    syncPriceDisplay();
    syncEst();
    updateMsum();
  }
  function syncEst() {
    const price = booking.price || {};
    const el = $('#est-price');
    if (!el) return;
    el.textContent = price.display;
    el.classList.toggle('is-quote', !!price.quoteRequired);
    el.classList.toggle('is-pending', !!price.needsResort);
    const dep = $('#est-deposit');
    if (dep) dep.textContent = price.depositDisplay || '—';
    const bal = $('#est-balance');
    if (bal) bal.textContent = price.balanceDisplay || '—';
    const estNote = $('#est-note');
    if (estNote) {
      const showNote = !!((price.hokkaido || price.offseasonDays) && price.amount != null && !price.quoteRequired);
      estNote.hidden = !showNote;
      estNote.textContent = showNote ? (price.note || '') : '';
    }
    const basis = $('#est-basis');
    if (basis) basis.textContent = price.basis || YUZAWA_BASIS;
  }
  // mobile: sticky bottom bar + expandable sheet with the same details as the desktop panel
  function updateMsum() {
    const dl = $('#msum-dl'); if (!dl) return;
    const p = booking.price, sel = form.elements.resort, opt = sel && sel.selectedOptions && sel.selectedOptions[0];
    const resort = opt && sel.value ? opt.textContent.trim() : '';
    const rows = [
      ['板類', esc(booking.discipline || '尚未選擇')],
      ['程度', esc(booking.level || '—')],
      ['雪場', esc(resort || '尚未選擇')],
      ['日期', datesHTML(false)],
      ['人數', esc(`大人 ${booking.adults}・小孩 ${booking.children}（共 ${booking.totalPeople} 人）`)],
    ];
    const dur = durationText(booking); if (dur) rows.push(['課程', esc(dur)]);
    if (booking.adultAge) rows.push(['大人年齡', esc(booking.adultAge)]);
    if (p.offseasonNote && p.amount != null) rows.push(['優惠', esc(p.offseasonNote)]);
    const stack = [];
    if (p.discount > 0 && p.amount != null && p.displayOriginal) stack.push(`<s class="price-was">${esc(p.displayOriginal)}</s>`);
    if (p.discount > 0 && p.amount != null) stack.push(`<span class="price-disc">${esc('折扣 −' + ntd(p.discount))}</span>`);
    stack.push(`<strong class="msum-total${p.quoteRequired || p.needsResort ? ' is-text' : ''}">${esc(p.display)}</strong>`);
    stack.push(`<small class="msum-note">${esc(p.note && p.note !== p.offseasonNote ? p.note : '以我們的回覆為準')}</small>`);
    rows.push(['預估費用', `<span class="price-block">${stack.join('')}</span>`]);
    dl.innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    const v = $('#msum-v'); v.textContent = p.display; v.classList.toggle('is-text', !!(p.quoteRequired || p.needsResort));
    const n = booking.dates.length;
    $('#msum-sub').textContent = [resort.replace(/（.*?）/g, ''), n ? `${n} 天` : '', `${booking.totalPeople} 人`].filter(Boolean).join('・');
  }
  (() => {
    const box = $('#msum'), bar = $('#msum-bar'), sheet = $('#msum-sheet'), sec = $('#booking');
    if (!box || !sec) return;
    const mq = matchMedia('(max-width:1000px)');
    let inView = false;
    const setOpen = o => { bar.setAttribute('aria-expanded', String(o)); sheet.hidden = !o; box.classList.toggle('is-open', o); };
    const sync = () => { const on = mq.matches && inView; box.hidden = !on; document.body.classList.toggle('msum-on', on); if (!on) setOpen(false); };
    bar.addEventListener('click', () => setOpen(sheet.hidden));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !sheet.hidden) setOpen(false); });
    document.addEventListener('click', e => { if (!sheet.hidden && !box.contains(e.target)) setOpen(false); });
    new IntersectionObserver(es => { inView = es[0].isIntersecting; sync(); }, { rootMargin: '0px 0px -40% 0px' }).observe(sec);
    (mq.addEventListener ? mq.addEventListener('change', sync) : mq.addListener(sync));
    document.body.classList.add('msum-ready');
  })();

  /* ---------- 折扣碼 UI ---------- */
  function promoInputValue(btn) {
    const box = btn && btn.closest('[data-promo]');
    const input = box && box.querySelector('.promo-input');
    return input ? input.value : (document.querySelector('.promo-input') || {}).value || '';
  }
  function syncPromoInputs(val) {
    $$('.promo-input').forEach(el => { el.value = val; });
  }
  document.addEventListener('click', e => {
    const tog = e.target.closest('[data-promo-toggle]');
    if (tog) {
      e.preventDefault();
      if (promoState.applied) return;
      promoState.open = !promoState.open;
      if (!promoState.open) promoState.status = '';
      syncPromoUI();
      if (promoState.open) {
        const input = tog.closest('[data-promo]').querySelector('.promo-input');
        if (input) setTimeout(() => input.focus(), 60);
      }
      return;
    }
    const applyBtn = e.target.closest('[data-promo-apply]');
    if (applyBtn) { e.preventDefault(); const v = promoInputValue(applyBtn); syncPromoInputs(v); applyPromo(v); return; }
    if (e.target.closest('[data-promo-remove]')) { e.preventDefault(); clearPromo(); }
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.classList || !e.target.classList.contains('promo-input')) return;
    e.preventDefault();
    syncPromoInputs(e.target.value);
    applyPromo(e.target.value);
  });

  /* ---------- validation ---------- */
  const setErr = (k, t) => {
    const e = $(`[data-err="${k}"]`); if (e) e.textContent = t;
    const el = k === 'level' ? $('#level-field') : k === 'discipline' ? $('.disc-switch') : k === 'q-discipline' ? $('#quick .chips') : form.elements[k];
    if (el && el.setAttribute) el.setAttribute('aria-invalid', t ? 'true' : 'false');
  };
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  function validate(n) {
    readForm();
    const errs = [];
    if (n === 1) {
      if (!booking.discipline) { setErr('discipline', '請選擇板類'); errs.push('discipline'); } else setErr('discipline', '');
      if (!booking.level) { setErr('level', '請選擇程度'); errs.push('level'); } else setErr('level', '');
      // 人數 lives in step 1 (same as the hero quick card), so it is always reachable right after the quick-card slide
      if (booking.totalPeople < 1) { setErr('people', '至少需要 1 位大人或小孩'); errs.push('people'); } else setErr('people', '');
      const agesValid = booking.children === booking.childAges.length && booking.childAges.every(age => Number.isInteger(age) && age >= 3 && age <= 15);
      if (!agesValid) { setErr('childAges', '請填寫每位小孩的年齡（3–15 歲）'); errs.push('childAges'); } else setErr('childAges', '');
    }
    if (n === 2) {
      if (!booking.dates.length) { setErr('dates', '請至少選擇一天上課日期'); errs.push('dates'); }
      if (booking.dates.some(d => d.date < todayISO)) { setErr('dates', '有日期已經過去，請重新選擇'); errs.push('dates'); }
      if (!String(form.elements.resort.value || '').trim()) { setErr('resort', '請選擇雪場'); errs.push('resort'); } else setErr('resort', '');
    }
    if (n === 3) {
      if (!booking.name) { setErr('name', '請填寫聯絡人姓名'); errs.push('name'); } else setErr('name', '');
      const ph = checkPhone();
      if (ph.error) errs.push(ph.field === 'cc' ? 'phoneCcOther' : 'phone');
      const m = booking.contact.method, v = booking.contact.id;
      if (PHONE_METHODS.includes(m)) setErr('contactId', ''); // uses 手機號碼 above
      else if (!v) { setErr('contactId', `請填寫${CID[m][0]}`); errs.push('contactId'); }
      else if (m === 'Email' && !EMAIL.test(v)) { setErr('contactId', 'Email 格式不正確'); errs.push('contactId'); }
      else setErr('contactId', '');
      if (booking.contact.method !== 'Email') {
        if (!booking.contact.email) { setErr('email', '請填寫 Email（用來寄確認信）'); errs.push('email'); }
        else if (!EMAIL.test(booking.contact.email)) { setErr('email', 'Email 格式不正確'); errs.push('email'); } else setErr('email', '');
      } else setErr('email', '');
    }
    if (n === 4) { if (!form.elements.agree.checked) { setErr('agree', '請勾選同意後再送出'); errs.push('agree'); } else setErr('agree', ''); }
    if (errs.length) {
      msg('請檢查標示的欄位。');
      const el = form.elements[errs[0]];
      if (errs[0] === 'discipline') focusDisc(discLabels[0].dataset.disc);
      else if (el && el.focus) el.focus(); else if (errs[0] === 'dates') calGrid.querySelector('button:not(:disabled)')?.focus();
      return false;
    }
    msg(''); return true;
  }
  form.elements.agree.addEventListener('change', () => setErr('agree', ''));

  /* ---------- last-step LINE / contact reminder ---------- */
  function syncLineNote() {
    const el = $('#wiz-line-note');
    if (!el) return;
    const m = form.elements.contactMethod && form.elements.contactMethod.value;
    el.textContent = m === 'WhatsApp'
      ? '送出後，請記得透過 WhatsApp 傳送預約編號給我們，預約才算成立。'
      : m === 'WeChat'
      ? '送出後，請記得透過微信傳送預約編號給我們，預約才算成立。'
      : m === 'LINE'
      ? '送出後，請記得加入官方 LINE 傳送預約編號，預約才算成立。'
      : '送出後，請記得透過您選的聯絡方式傳送預約編號給我們，預約才算成立。';
  }

  /* ---------- wizard nav ---------- */
  const steps = $$('.step', form), prog = $$('.prog li'), back = $('#wiz-back'), next = $('#wiz-next'), send = $('#wiz-send'), msgEl = $('#wiz-msg');
  let cur = 1;
  function msg(t, type) { msgEl.textContent = t; msgEl.className = 'wiz-msg' + (type ? ' ' + type : ''); }
  function go(n, focus = true) {
    cur = n;
    steps.forEach(s => s.classList.toggle('on', +s.dataset.step === n));
    prog.forEach(p => {
      const k = +p.dataset.p; p.classList.toggle('on', k === n); p.classList.toggle('done', k < n);
      const b = $('button', p); b.tabIndex = k < n ? 0 : -1; if (k === n) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });
    back.hidden = n === 1; next.hidden = n === 4; send.hidden = n !== 4;
    const lineNote = $('#wiz-line-note');
    if (lineNote) { lineNote.hidden = n !== 4; if (n === 4) syncLineNote(); }
    if (n === 4) buildSummary();
    msg('');
    if (focus) { const t = $('.step.on .step-title', form); if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); } if ($('#wizard').getBoundingClientRect().top < 102) $('#wizard').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  }
  function buildSummary() {
    const price = computePrice(booking);
    const c = booking.contact;
    const agesText = booking.children ? booking.childAges.map((age, i) => `小孩 ${i + 1}：${age ? age + ' 歲' : '未填'}`).join('、') : '—';
    const rows = [['板類', booking.discipline], ['程度', booking.level], ['語言', booking.language],
      ['日期', datesText(false)], ['時數', durationText(booking) || '—'], ['大人', booking.adults + ' 人'], ['小孩', booking.children + ' 人'], ['小孩年齡', agesText], ['總人數', booking.totalPeople + ' 人'], ['雪場', booking.resort],
      ['聯絡人', booking.name], ['手機', booking.phone + (booking.phoneWhatsApp ? '（可用 WhatsApp）' : '')]];
    if (!PHONE_METHODS.includes(c.method)) rows.push([c.method, c.id]);
    else rows.push(['偏好的聯絡方式', c.method]);
    if (c.method !== 'Email') rows.push(['Email', c.email || '（未填）']);
    if (booking.adultAge) rows.push(['大人年齡', booking.adultAge]);
    rows.push(['備註', booking.notes || '（無）']);
    $('#summary').innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${k === '日期' ? datesHTML(false) : esc(v || '—')}</dd>`).join('');
    booking.price = price;
    syncPriceDisplay();
    syncEst();
  }
  next.addEventListener('click', () => { if (validate(cur)) go(cur + 1); });
  back.addEventListener('click', () => go(cur - 1));
  prog.forEach(p => $('button', p).addEventListener('click', () => { const k = +p.dataset.p; if (k < cur) go(k); }));

  const done = $('#done');
  // success screen: booking ref (from the backend response) + how to reach us for the contact method the customer picked
  function showDoneContact(ref, contact) {
    const r = String(ref || '').trim();
    $('#done-ref').textContent = r;
    $$('[data-done-ref-copy]', done).forEach(el => { el.textContent = r; });
    $$('[data-done-send-ref]', done).forEach(el => { el.hidden = !r; });
    $('#done-ref-box').hidden = !r;
    $('#done-ref-missing').hidden = !!r;
    const m = ['LINE', 'WhatsApp', 'WeChat'].includes(contact.method) ? contact.method : 'other';
    $$('[data-done-method]', done).forEach(el => { el.hidden = el.dataset.doneMethod !== m; });
    $('#done-mail').hidden = !contact.email;
  }
  function showDoneOrForm(showDone) { done.hidden = !showDone; form.hidden = showDone; $('.prog').hidden = showDone; }
  form.addEventListener('submit', async e => {
    e.preventDefault();
    for (let n = 1; n <= 4; n++) if (!validate(n)) { if (n !== cur) go(n); validate(n); return; }
    send.disabled = true; send.textContent = '送出中…';
    const payload = buildPayload();
    payload.ref = bookingRef();
    try {
      let res;
      try { res = await window.SNOWMODE.submitBooking(payload); }
      catch (e1) {
        // Keep the number already sent to Google (or the one we chose) — never mint a second one.
        if (e1 && e1.ref) payload.ref = e1.ref;
        res = await emailBooking(payload);
      }
      window.SNOWMODE.lastSubmission = res;
      showDoneContact((res && res.ref) || payload.ref, booking.contact);
      showDoneOrForm(true); done.focus();
      toast('預約需求已送出');
      // GA4 conversion: lesson details only — never name, contact ID, email or notes
      const resort = payload.resort || '';
      const lead = {
        form: 'booking',
        resort,
        area: resort.startsWith('北海道・') ? '北海道' : (resort ? '越後湯澤' : '未指定'),
        discipline: payload.discipline || '',
        lesson_duration: payload.duration || '',
        lesson_days: (payload.dates || []).length,
        party_size: Number(payload.totalPeople) || 0
      };
      const amount = payload.price && payload.price.amount;
      if (typeof amount === 'number' && isFinite(amount)) { lead.currency = CONFIG.currency; lead.value = amount; }
      track('generate_lead', lead);
    } catch (err) {
      msg('網站預約系統暫時無法送出，請改用 LINE 傳送預約內容給我們。', 'err');
      showLineFallback(payload);
    } finally { send.disabled = false; send.textContent = '送出預約需求'; }
  });
  $('#done-again').addEventListener('click', () => {
    form.reset(); booking.dates = []; booking.childAges = []; booking.adultAge = ''; booking.adultAges = []; booking.source = ''; clearPromo(); setParty(1, 0); waTouched = false; syncMethod(); syncPhoneCc(); setErr('phone', ''); setDiscipline('');
    renderCal(); renderDays(); readForm(); showDoneOrForm(false); go(1);
  });

  /* ---------- hero quick card → full flow ---------- */
  const quick = $('#quick');
  quick.addEventListener('change', e => {
    if (e.target.name === 'q-discipline') setDiscipline(e.target.value);
    if (e.target.matches('[data-person-input]')) setParty($('#q-adults').value, $('#q-children').value);
    if (e.target.matches('[data-child-age]')) syncQuickParty();
  });
  const qDate = $('#q-date'); qDate.min = todayISO;
  /* returns true when the visitor was sent on to the full booking flow */
  function quickGo() {
    syncQuickParty();
    if (!booking.discipline) {
      setErr('q-discipline', '請選擇板類'); toast('請選擇板類');
      const first = $('#quick input[name="q-discipline"]'); if (first) first.focus({ preventScroll: true });
      $('#quick .chips')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return false;
    }
    const partyError = booking.totalPeople < 1 ? '至少需要 1 位大人或小孩' : (booking.childAges.length !== booking.children || booking.childAges.some(age => !Number.isInteger(age) || age < 3 || age > 15) ? '請填寫每位小孩的年齡（3–15 歲）' : '');
    setErr('q-party', partyError);
    if (partyError) { toast(partyError); $('[data-err="q-party"]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return false; }
    setParty(booking.adults, booking.children);
    const d = qDate.value;
    if (d) {
      if (d < todayISO) { toast('請選擇今天之後的日期'); qDate.focus(); return false; }
      toggleDate(d, true);
      const dd = new Date(d + 'T00:00:00'); view = new Date(dd.getFullYear(), dd.getMonth(), 1); renderCal();
    }
    showDoneOrForm(false);
    go(booking.level ? 2 : 1, false);
    const toBooking = () => $('#booking').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    // hero-snow.js: SWITCH ON light-up + full-screen snow, scroll after ~800ms (falls back to a plain scroll)
    window.SMHeroSnow ? window.SMHeroSnow.run(toBooking) : toBooking();
    if (!booking.level) msg('確認人數、選擇程度後，再到下一步挑日期。');
    return true;
  }
  quick.addEventListener('submit', e => { e.preventDefault(); quickGo(); });

  /* hero quick card: slide-to-book switch (tap / Enter / Space / drag right).
     Knob slides, track lights up, then ~400ms later runs exactly what the old submit button did. */
  const goSw = $('#quick-go');
  if (goSw) {
    let goBusy = false, goTimer = 0, goLeft = false, drag = null, lastDrag = 0;
    const goReset = () => {
      clearTimeout(goTimer); goBusy = false; goLeft = false; drag = null;
      goSw.classList.remove('is-on', 'dragging');
      goSw.style.removeProperty('--x'); goSw.style.removeProperty('--p');
    };
    const goFire = () => {
      if (goBusy) return;
      goBusy = true; drag = null;
      goSw.classList.remove('dragging'); goSw.style.removeProperty('--x'); goSw.style.removeProperty('--p');
      goSw.classList.add('is-on');
      goTimer = setTimeout(() => {
        if (!quickGo()) { goTimer = setTimeout(goReset, 450); return; }   // validation failed → snap back
        // still looking at the card a moment later (nothing scrolled)? reset so it can be used again
        goTimer = setTimeout(() => { if (!goLeft && isInView(quick)) goReset(); }, 3500);
      }, 0);   // validate + prefill at once; hero-snow.js holds the scroll ~800ms while the hero lights up
    };
    const isInView = el => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; };
    // implicit form submission (Enter in a field) also arrives here as a click on the default button
    goSw.addEventListener('click', e => {
      e.preventDefault();
      if (Date.now() - lastDrag < 450) return;   // the click that ends a drag
      goFire();
    });
    goSw.addEventListener('pointerdown', e => {
      if (goBusy || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const knob = goSw.querySelector('.go-knob'), r = goSw.getBoundingClientRect(), k = knob.getBoundingClientRect();
      drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, max: r.width - k.width - 2 * (k.left - r.left), dx: 0, moved: false };
    });
    goSw.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      const raw = e.clientX - drag.x0;
      if (!drag.moved) {
        if (Math.abs(raw) < 6 || Math.abs(raw) < Math.abs(e.clientY - drag.y0)) return;
        drag.moved = true; goSw.classList.add('dragging');
        try { goSw.setPointerCapture(e.pointerId); } catch (_) {}
      }
      drag.dx = Math.max(0, Math.min(drag.max, raw));
      goSw.style.setProperty('--x', drag.dx + 'px');
      goSw.style.setProperty('--p', (drag.dx / drag.max).toFixed(3));
    });
    const endDrag = (e, cancelled) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag; drag = null;
      if (!d.moved) return;          // plain tap → click handler
      lastDrag = Date.now();
      if (!cancelled && d.dx > d.max * 0.6) goFire();
      else { goSw.classList.remove('dragging'); goSw.style.removeProperty('--x'); goSw.style.removeProperty('--p'); }
    };
    goSw.addEventListener('pointerup', e => endDrag(e, false));
    goSw.addEventListener('pointercancel', e => endDrag(e, true));
    goSw.addEventListener('dragstart', e => e.preventDefault());
    // reset to OFF when the visitor comes back to the card (scrolled away and back, or back/forward cache)
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(es => {
        if (!goBusy) return;
        if (!es[0].isIntersecting) goLeft = true;
        else if (goLeft) goReset();
      }).observe(quick);
    }
    addEventListener('pageshow', e => { if (e.persisted) goReset(); });
  }

  /* ---------- GA4: contact clicks (LINE / WhatsApp / WeChat / Instagram / Email) ---------- */
  document.addEventListener('click', e => {
    const el = e.target.closest && e.target.closest('a[href], [data-wechat-toggle], [data-copy="#wechat-id"]');
    if (!el) return;
    const href = el.getAttribute('href') || '';
    let method = '';
    if (/(line\.me|lin\.ee)\//.test(href)) method = 'LINE';
    else if (/wa\.me\//.test(href)) method = 'WhatsApp';
    else if (/instagram\.com\//.test(href)) method = 'Instagram';
    else if (href.startsWith('mailto:')) method = 'Email';
    else if (el.hasAttribute('data-copy')) method = 'WeChat';
    else if (el.hasAttribute('data-wechat-toggle') && el.getAttribute('aria-expanded') === 'true') method = 'WeChat';
    if (method) track('contact_click', { method });
  });

  /* ---------- GA4: section reach (once per page load, ~40% visible or fills 40% of the screen) ---------- */
  if ('IntersectionObserver' in window) {
    const seen = new Set();
    const secIO = new IntersectionObserver(entries => entries.forEach(en => {
      const id = en.target.id;
      if (seen.has(id) || !en.isIntersecting) return;
      const vh = window.innerHeight || 1;
      if (en.intersectionRatio >= 0.4 || en.intersectionRect.height >= vh * 0.4) {
        seen.add(id); secIO.unobserve(en.target); track('section_view', { section: id });
      }
    }), { threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.6, 0.8, 1] });
    ['lessons', 'prices', 'prices-hokkaido', 'booking', 'method', 'contact'].forEach(id => { const el = document.getElementById(id); if (el) secIO.observe(el); });
  }

  /* ---------- WeChat copy + floating contact dock ---------- */
  $$('[data-copy]').forEach(b => b.addEventListener('click', async () => {
    const target = $(b.dataset.copy);
    if (!target) return;
    const txt = target.textContent.trim();
    const label = b.dataset.copyLabel || 'WeChat ID';
    try { await navigator.clipboard.writeText(txt); toast(`已複製${label}：${txt}`); }
    catch (_) {
      const r = document.createRange(); r.selectNodeContents(target); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      toast(`已選取${label}，請按複製`);
    }
  }));

  $$('[data-qr-toggle]').forEach(btn => btn.addEventListener('click', () => {
    const panel = document.getElementById(btn.getAttribute('aria-controls'));
    if (!panel) return;
    const open = panel.hidden;
    panel.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.textContent = open ? '隱藏 QR' : '顯示 QR';
  }));

  (() => {
    const dock = $('.social-float');
    if (!dock) return;
    const wechatToggle = $('[data-wechat-toggle]', dock);
    const wechatPopover = $('#wechat-popover');
    const whatsappToggle = $('[data-whatsapp-toggle]', dock);
    const whatsappPopover = $('#whatsapp-popover');
    const dockToggle = $('.social-toggle', dock);
    const mobile = matchMedia('(max-width:768px)');
    const desktopWhatsApp = matchMedia('(min-width:769px) and (hover:hover)');
    const setPopover = open => {
      if (!wechatToggle || !wechatPopover) return;
      wechatPopover.hidden = !open;
      wechatToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    const setWhatsAppPopover = open => {
      if (!whatsappToggle || !whatsappPopover) return;
      whatsappPopover.hidden = !open;
      whatsappToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    const setDockOpen = open => {
      const active = Boolean(open && mobile.matches);
      dock.classList.toggle('is-open', active);
      dockToggle?.setAttribute('aria-expanded', active ? 'true' : 'false');
      dockToggle?.setAttribute('aria-label', active ? '關閉快速聯絡' : '開啟快速聯絡');
      if (!active) { setPopover(false); setWhatsAppPopover(false); }
    };
    wechatToggle?.addEventListener('click', () => { setWhatsAppPopover(false); setPopover(wechatPopover.hidden); });
    whatsappToggle?.addEventListener('click', e => {
      if (!desktopWhatsApp.matches) return;
      e.preventDefault();
      setPopover(false);
      setWhatsAppPopover(whatsappPopover.hidden);
    });
    dockToggle?.addEventListener('click', () => setDockOpen(!dock.classList.contains('is-open')));
    mobile.addEventListener?.('change', () => setDockOpen(false));
    desktopWhatsApp.addEventListener?.('change', () => setWhatsAppPopover(false));
    addEventListener('keydown', e => { if (e.key === 'Escape') setDockOpen(false); });
    addEventListener('click', e => { if (!dock.contains(e.target)) setDockOpen(false); });
    addEventListener('scroll', () => setDockOpen(false), { passive: true });

    const targets = ['#top', '#booking', '#contact'].map(sel => $(sel)).filter(Boolean);
    const inView = new Map(targets.map(el => [el, false]));
    const sync = () => {
      const hidden = [...inView.values()].some(Boolean);
      dock.classList.toggle('is-hidden', hidden);
      if (hidden) setDockOpen(false);
    };
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(entries => {
        entries.forEach(entry => inView.set(entry.target, entry.isIntersecting));
        sync();
      }, { threshold: .05 });
      targets.forEach(el => io.observe(el));
    } else {
      const syncFallback = () => targets.forEach(el => {
        const r = el.getBoundingClientRect();
        inView.set(el, r.bottom > 0 && r.top < innerHeight);
      });
      addEventListener('scroll', () => { syncFallback(); sync(); }, { passive: true });
      syncFallback(); sync();
    }
  })();

  /* ---------- reveal on scroll ---------- */
  if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const els = $$('.pkg,.principles li,.coach,.coach-note,.yz-facts li,.yz-access,.voice,.qa details,.timeline li,.ct-list li,.line-card,.method-photo');
    els.forEach(el => el.classList.add('rv'));
    const io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }), { threshold: .08, rootMargin: '0px 0px -40px 0px' });
    els.forEach(el => io.observe(el));
  }

  /* ---------- coach note: "繼續閱讀" collapse on small screens ---------- */
  (() => {
    const note = $('.coach-note'); if (!note) return;
    const btn = $('.cn-more', note); const mq = matchMedia('all');
    const txt = $('.cn-text', note);
    const repaint = () => { if (!txt) return; txt.style.transform = 'translateZ(0)'; void txt.offsetHeight; requestAnimationFrame(() => { txt.style.transform = ''; }); };
    const set = open => { note.classList.toggle('is-collapsed', !open); btn.setAttribute('aria-expanded', open ? 'true' : 'false'); btn.textContent = open ? '收合' : '繼續閱讀'; repaint(); };
    const sync = () => { btn.hidden = !mq.matches; set(!mq.matches); };
    btn.addEventListener('click', () => {
      const open = btn.getAttribute('aria-expanded') !== 'true'; set(open);
      if (!open) note.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    mq.addEventListener ? mq.addEventListener('change', sync) : mq.addListener(sync);
    sync();
  })();

  /* ---------- reviews: 顯示更多評價 (desktop) ---------- */
  (() => {
    const btn = $('.rv-all'), row = $('.rv-row'); if (!btn || !row) return;
    const n = $$('.rv-extra', row).length; if (!n) { btn.parentElement.remove(); return; }
    btn.addEventListener('click', () => {
      const open = row.classList.toggle('show-all');
      btn.setAttribute('aria-expanded', open);
      btn.firstChild.textContent = open ? '收合評價' : '顯示更多評價';
      $('.rv-all-n', btn).hidden = open;
      window.dispatchEvent(new Event('resize'));
      if (!open) $('#voices').scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  })();

  /* ---------- reviews: 展開 / 收合 long texts ---------- */
  (() => {
    const items = $$('.rv-body');
    const check = () => items.forEach(b => {
      const t = $('.rv-text', b), btn = $('.rv-more', b);
      if (b.classList.contains('open')) return;
      btn.hidden = t.scrollHeight <= t.clientHeight + 2;
    });
    items.forEach(b => $('.rv-more', b).addEventListener('click', e => {
      const open = b.classList.toggle('open');
      e.currentTarget.textContent = open ? '收合' : '展開';
      e.currentTarget.setAttribute('aria-expanded', open);
      if (!open) b.closest('.rv-card').scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    }));
    check(); window.addEventListener('resize', check);
    if (document.fonts) document.fonts.ready.then(check);
  })();

  /* ---------- reviews: 星等摘要＋版面（CONFIG.reviewLayout = marquee | carousel | grid） ---------- */
  const reviewMotionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reviewLayout = () => {
    const v = CONFIG.reviewLayout;
    return (v === 'marquee' || v === 'carousel' || v === 'grid') ? v : 'grid';
  };
  function reviewStarsOf(card) {
    const el = $('.rv-stars', card);
    if (!el) return 0;
    const m = /(\d(?:\.\d)?)\s*顆星/.exec(el.getAttribute('aria-label') || '');
    const n = m ? Number(m[1]) : 0;
    return (n >= 1 && n <= 5) ? n : 0;
  }
  function updateReviewSummary() {
    const el = $('.rv-sum'), row = $('.rv-row');
    if (!el || !row) return;
    let sum = 0, n = 0;
    $$(':scope > .rv-card', row).forEach(c => { const s = reviewStarsOf(c); if (s) { sum += s; n++; } });
    if (!n) { el.hidden = true; el.textContent = ''; return; }
    el.textContent = '★ ' + (Math.round(sum / n * 10) / 10).toFixed(1) + '・共 ' + n + ' 則評價';
    el.hidden = false;
  }
  function checkReviewExpand(root) {
    $$('.rv-body', root).forEach(body => {
      const t = $('.rv-text', body), btn = $('.rv-more', body);
      if (!t || !btn || body.classList.contains('open')) return;
      btn.hidden = t.scrollHeight <= t.clientHeight + 2;
    });
  }
  function bindReviewExpand(root, onToggle) {
    $$('.rv-body', root).forEach(body => {
      const t = $('.rv-text', body);
      if (!t) return;
      let btn = $('.rv-more', body);
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'rv-more';
        btn.setAttribute('aria-expanded', 'false');
        btn.textContent = '展開';
        body.appendChild(btn);
      }
      body.classList.remove('open');
      btn.textContent = '展開';
      btn.setAttribute('aria-expanded', 'false');
      btn.hidden = t.scrollHeight <= t.clientHeight + 2;
      btn.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        const open = body.classList.toggle('open');
        btn.textContent = open ? '收合' : '展開';
        btn.setAttribute('aria-expanded', open);
        if (!open) btn.hidden = t.scrollHeight <= t.clientHeight + 2;
        if (onToggle) onToggle($$('.rv-body.open', root).length > 0);
      });
    });
  }

  function syncReviewLayout() {
    const sec = $('#voices'), row = sec && $('.rv-row', sec);
    if (!sec || !row) return;
    const mode = reviewLayout();
    const useMq = mode === 'marquee' && !reviewMotionMq.matches;
    const useCar = mode === 'carousel';
    const allWrap = $('.rv-all-wrap', sec);
    const mq = $('.rv-mq', sec), car = $('.rv-car', sec);
    sec.classList.toggle('rv-is-mq', useMq);
    sec.classList.toggle('rv-is-car', useCar);
    if (allWrap) allWrap.hidden = useMq || useCar;
    row.hidden = useMq || useCar;
    if (!useMq && mq) { mq.hidden = true; mq.innerHTML = ''; mq.onpointerdown = mq.onpointerup = mq.onpointercancel = mq.onpointerleave = null; }
    if (!useCar) destroyReviewCarousel();
    if (useMq) buildReviewMarquee();
    if (useCar) buildReviewCarousel();
  }

  function buildReviewMarquee() {
    const sec = $('#voices'), host = sec && $('.rv-mq', sec), row = sec && $('.rv-row', sec);
    if (!sec || !host || !row) return;
    const cards = $$(':scope > .rv-card', row);
    if (cards.length < 2) {
      sec.classList.remove('rv-is-mq');
      const allWrap = $('.rv-all-wrap', sec);
      if (allWrap) allWrap.hidden = false;
      row.hidden = false;
      host.hidden = true; host.innerHTML = '';
      return;
    }
    host.innerHTML = '';
    host.hidden = false;
    host.setAttribute('aria-label', '學員評價，自動緩慢捲動，滑鼠移上或按住可暫停');
    const a = cards.filter((_, i) => i % 2 === 0);
    const b = cards.filter((_, i) => i % 2 === 1);
    const minW = Math.max(host.clientWidth || 0, 360) + 40;
    const trackOf = (list, reverse) => {
      const track = document.createElement('div');
      track.className = 'rv-mq-track' + (reverse ? ' reverse' : '');
      const set = document.createElement('div');
      set.className = 'rv-mq-set';
      const addAll = () => list.forEach(c => set.appendChild(c.cloneNode(true)));
      addAll();
      host.appendChild(track);
      track.appendChild(set);
      let n = 1;
      while (set.offsetWidth < minW && n < 8) { addAll(); n++; }
      const clone = set.cloneNode(true);
      clone.setAttribute('aria-hidden', 'true');
      track.appendChild(clone);
      const w = set.offsetWidth;
      const px = reverse ? 34 : 40;
      track.style.setProperty('--rv-mq-t', Math.max(18, w / px) + 's');
      return track;
    };
    trackOf(a, false);
    trackOf(b.length ? b : a, true);
    bindReviewExpand(host, open => host.classList.toggle('is-open', open));
    const hold = on => host.classList.toggle('is-held', on);
    host.onpointerdown = e => { if (e.pointerType !== 'mouse') hold(true); };
    host.onpointerup = host.onpointercancel = host.onpointerleave = () => hold(false);
  }

  /* ---- 自動輪播 ---- */
  const RV_CAR_INTERVAL = 4000, RV_CAR_RESUME = 5000, RV_CAR_EASE = .62;
  let rvCar = null;
  function destroyReviewCarousel() {
    if (!rvCar) return;
    rvCar.stop();
    if (rvCar.host) { rvCar.host.hidden = true; rvCar.host.innerHTML = ''; rvCar.host.className = 'rv-car'; }
    rvCar = null;
  }
  function buildReviewCarousel() {
    const sec = $('#voices'), host = sec && $('.rv-car', sec), row = sec && $('.rv-row', sec);
    if (!sec || !host || !row) return;
    const src = $$(':scope > .rv-card', row);
    if (src.length < 2) {
      destroyReviewCarousel();
      sec.classList.remove('rv-is-car');
      const allWrap = $('.rv-all-wrap', sec);
      if (allWrap) allWrap.hidden = false;
      row.hidden = false;
      return;
    }
    destroyReviewCarousel();
    host.hidden = false;
    host.className = 'rv-car';
    host.setAttribute('aria-roledescription', 'carousel');
    host.setAttribute('aria-label', '學員評價輪播');
    const viewport = document.createElement('div');
    viewport.className = 'rv-car-viewport';
    const track = document.createElement('div');
    track.className = 'rv-car-track';
    viewport.appendChild(track);
    const prevBtn = document.createElement('button');
    prevBtn.type = 'button'; prevBtn.className = 'rv-car-btn prev'; prevBtn.setAttribute('aria-label', '上一則');
    prevBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5.5L8 12l6.5 6.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const nextBtn = document.createElement('button');
    nextBtn.type = 'button'; nextBtn.className = 'rv-car-btn next'; nextBtn.setAttribute('aria-label', '下一則');
    nextBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 5.5L16 12l-6.5 6.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const nav = document.createElement('div');
    nav.className = 'rv-car-nav';
    const dots = document.createElement('div');
    dots.className = 'rv-car-dots';
    dots.setAttribute('role', 'tablist');
    dots.setAttribute('aria-label', '選擇評價');
    const prog = document.createElement('div');
    prog.className = 'rv-car-progress';
    prog.innerHTML = '<i></i>';
    nav.appendChild(dots);
    host.appendChild(prevBtn);
    host.appendChild(viewport);
    host.appendChild(nextBtn);
    host.appendChild(nav);
    host.appendChild(prog);

    const n = src.length;
    const pad = 3; // clones on each side so 3-up and peek both loop smoothly
    const originals = src.map(c => c.cloneNode(true));
    const all = originals.slice(-pad).map(c => { const x = c.cloneNode(true); x.setAttribute('aria-hidden', 'true'); return x; })
      .concat(originals)
      .concat(originals.slice(0, pad).map(c => { const x = c.cloneNode(true); x.setAttribute('aria-hidden', 'true'); return x; }));
    all.forEach(c => { c.classList.add('rv-card'); track.appendChild(c); });
    originals.forEach((_, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rv-car-dot';
      b.setAttribute('aria-label', '第 ' + (i + 1) + ' 則，共 ' + n + ' 則');
      b.addEventListener('click', () => { goTo(i, true); userAct(); });
      dots.appendChild(b);
    });
    bindReviewExpand(host, open => { host.classList.toggle('is-open', open); if (open) pause(); else userAct(); });

    let idx = 0, step = 0, animating = false, hovered = false, timer = 0, resumeTimer = 0, progTick = 0;
    const reduced = () => reviewMotionMq.matches;
    const isMobile = () => window.matchMedia('(max-width:640px)').matches;
    const interval = () => (window.RV_CAR_MS > 0 ? window.RV_CAR_MS : RV_CAR_INTERVAL);

    const xOf = i => -((pad + i) * step);
    const apply = (i, animate) => {
      const ease = reduced() ? '.25s ease' : (RV_CAR_EASE + 's cubic-bezier(.22,.75,.25,1)');
      track.style.transition = animate ? 'transform ' + ease : 'none';
      track.style.transform = 'translate3d(' + xOf(i) + 'px,0,0)';
    };
    const syncDots = () => {
      const cur = ((idx % n) + n) % n;
      $$('.rv-car-dot', dots).forEach((b, i) => {
        b.classList.toggle('on', i === cur);
        if (i === cur) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      });
    };
    const restartProg = () => {
      prog.hidden = reduced();
      const bar = $('i', prog);
      if (!bar || prog.hidden) return;
      bar.style.animation = 'none';
      void bar.offsetWidth;
      bar.style.animation = 'rvCarProg ' + interval() + 'ms linear forwards';
      bar.style.animationPlayState = (hovered || host.classList.contains('is-open')) ? 'paused' : 'running';
    };
    function stopAuto() { clearTimeout(timer); timer = 0; }
    function pause() {
      stopAuto();
      clearTimeout(resumeTimer);
      const bar = $('i', prog);
      if (bar) bar.style.animationPlayState = 'paused';
    }
    function scheduleAuto() {
      stopAuto();
      if (reduced() || hovered || host.classList.contains('is-open') || document.hidden) {
        if (reduced()) prog.hidden = true;
        return;
      }
      restartProg();
      timer = setTimeout(() => { goTo(idx + 1, true); scheduleAuto(); }, interval());
    }
    function userAct() {
      pause();
      resumeTimer = setTimeout(scheduleAuto, RV_CAR_RESUME);
    }
    function goTo(target, animate) {
      if (animating && animate) return;
      idx = target;
      apply(idx, animate);
      if (!animate) { idx = ((idx % n) + n) % n; apply(idx, false); syncDots(); return; }
      animating = true;
      let finished = false;
      const done = ev => {
        if (finished || (ev && ev.target !== track)) return;
        finished = true;
        track.removeEventListener('transitionend', done);
        if (idx >= n) { idx -= n; apply(idx, false); }
        else if (idx < 0) { idx += n; apply(idx, false); }
        animating = false;
        syncDots();
      };
      track.addEventListener('transitionend', done);
      setTimeout(done, (reduced() ? 280 : RV_CAR_EASE * 1000) + 80);
    }
    function layout() {
      const vw = viewport.clientWidth;
      const gap = parseFloat(getComputedStyle(track).gap) || (isMobile() ? 12 : 18);
      const cardW = isMobile() ? Math.round(vw * 0.82) : Math.floor((vw - gap * 2) / 3);
      step = cardW + gap;
      $$(':scope > .rv-card', track).forEach(c => {
        c.style.width = cardW + 'px';
        c.style.flex = '0 0 ' + cardW + 'px';
      });
      apply(idx, false);
      syncDots();
      checkReviewExpand(host);
    }

    /* swipe */
    let ptr = 0, x0 = 0, y0 = 0, dx = 0, dragging = false, locked = '';
    const onDown = e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target.closest && e.target.closest('.rv-more, .rv-car-btn, .rv-car-dot')) return;
      ptr = e.pointerId; x0 = e.clientX; y0 = e.clientY; dx = 0; dragging = true; locked = '';
      try { viewport.setPointerCapture(ptr); } catch (_) {}
      pause();
    };
    const onMove = e => {
      if (!dragging || e.pointerId !== ptr) return;
      const mx = e.clientX - x0, my = e.clientY - y0;
      if (!locked) {
        if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
        locked = Math.abs(mx) > Math.abs(my) ? 'x' : 'y';
        if (locked === 'y') { dragging = false; return; }
      }
      if (locked !== 'x') return;
      e.preventDefault();
      dx = mx;
      track.style.transition = 'none';
      track.style.transform = 'translate3d(' + (xOf(idx) + dx) + 'px,0,0)';
    };
    const onUp = e => {
      if (!dragging || (e && e.pointerId !== ptr)) return;
      dragging = false;
      const go = (locked === 'x' && Math.abs(dx) > 40) ? (dx < 0 ? 1 : -1) : 0;
      goTo(idx + go, true);
      userAct();
    };
    viewport.addEventListener('pointerdown', onDown);
    viewport.addEventListener('pointermove', onMove);
    viewport.addEventListener('pointerup', onUp);
    viewport.addEventListener('pointercancel', onUp);

    prevBtn.addEventListener('click', () => { goTo(idx - 1, true); userAct(); });
    nextBtn.addEventListener('click', () => { goTo(idx + 1, true); userAct(); });
    host.addEventListener('mouseenter', () => { hovered = true; pause(); });
    host.addEventListener('mouseleave', () => { hovered = false; userAct(); });
    host.addEventListener('focusin', () => pause());
    host.addEventListener('focusout', e => { if (!host.contains(e.relatedTarget)) userAct(); });

    const stop = () => { pause(); clearTimeout(resumeTimer); viewport.removeEventListener('pointerdown', onDown); viewport.removeEventListener('pointermove', onMove); viewport.removeEventListener('pointerup', onUp); viewport.removeEventListener('pointercancel', onUp); };
    rvCar = { host, layout, stop, goTo, scheduleAuto, pause, userAct, get idx() { return ((idx % n) + n) % n; }, get n() { return n; } };
    layout();
    scheduleAuto();
  }

  if (window.SNOWMODE) window.SNOWMODE.syncReviewLayout = syncReviewLayout;

  if (reviewMotionMq.addEventListener) reviewMotionMq.addEventListener('change', syncReviewLayout);
  else if (reviewMotionMq.addListener) reviewMotionMq.addListener(syncReviewLayout);
  let rvLayResize;
  window.addEventListener('resize', () => {
    clearTimeout(rvLayResize);
    rvLayResize = setTimeout(() => {
      if (reviewLayout() === 'carousel' && rvCar) rvCar.layout();
      else syncReviewLayout();
    }, 200);
  });

  /* ---------- reviews: 留下評價（表單 → Apps Script type:"review"）＋ 顯示已上架的評價 ---------- */
  (() => {
    const box = $('#review'); if (!box) return;
    const form = $('#rv-form', box), panel = $('#rv-panel', box), openBtn = $('.rv-open', box), thanks = $('.rv-thanks', box);
    const picks = $$('.rv-pick', box), picksWrap = $('.rv-picks', box), word = $('.rv-pick-word', box);
    const chips = $('.rv-chips', box), msgEl = $('.rv-msg', box), sendBtn = $('.rv-send', box);
    const nameIn = form.elements.rvName, resortIn = form.elements.rvResort, textIn = form.elements.rvText, fileIn = form.elements.rvPhoto;
    const prev = $('.rv-photo-prev', box), prevImg = $('img', prev);
    const WORDS = ['', '待改進', '普通', '不錯', '很讚', '超讚'];
    const LINE_URL = 'https://line.me/R/ti/p/@dqi1670m';
    const LS = { log: 'smRvLog', cid: 'smRvCid' };
    let stars = 0, photo = null, openedAt = 0;
    const ls = { get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} } };
    let cid = ls.get(LS.cid);
    if (!cid) { cid = Math.random().toString(36).slice(2, 12) + Date.now().toString(36); ls.set(LS.cid, cid); }

    const showMsg = (html) => { msgEl.innerHTML = html || ''; msgEl.hidden = !html; };
    const lineHint = '請稍後再試，或直接<a href="' + LINE_URL + '" target="_blank" rel="noopener">用 LINE 傳給我們</a>。';
    const setStars = n => {
      stars = n; picksWrap.classList.remove('invalid');
      picks.forEach(b => { const v = +b.dataset.v; b.classList.toggle('on', v <= n); b.setAttribute('aria-checked', v === n); b.tabIndex = (n ? v === n : v === 1) ? 0 : -1; });
      word.textContent = WORDS[n] || '';
    };
    picks.forEach(b => {
      b.addEventListener('click', () => setStars(+b.dataset.v));
      b.addEventListener('keydown', e => {
        const k = e.key; if (!['ArrowRight', 'ArrowUp', 'ArrowLeft', 'ArrowDown'].includes(k)) return;
        e.preventDefault(); const n = Math.min(5, Math.max(1, (stars || 0) + (k === 'ArrowRight' || k === 'ArrowUp' ? 1 : -1)));
        setStars(n); picks[n - 1].focus();
      });
    });
    setStars(0);
    textIn.addEventListener('input', () => { $('.rv-count b', box).textContent = textIn.value.length; textIn.classList.remove('invalid'); });
    nameIn.addEventListener('input', () => nameIn.classList.remove('invalid'));
    resortIn.addEventListener('change', () => resortIn.classList.remove('invalid'));
    form.addEventListener('change', e => { if (e.target.name === 'rvBoard') chips.classList.remove('invalid'); });

    /* open / close / direct link #review */
    const open = (scroll) => {
      if (panel.hidden) { panel.hidden = false; openedAt = Date.now(); }
      openBtn.setAttribute('aria-expanded', 'true');
      if (thanks.hidden === false) return;
      if (scroll) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    const close = () => {
      panel.hidden = true; openBtn.setAttribute('aria-expanded', 'false');
      thanks.hidden = true; form.hidden = false; showMsg('');
    };
    openBtn.addEventListener('click', () => { open(false); nameIn.focus({ preventScroll: true }); track('review_open'); });
    $('.rv-cancel', box).addEventListener('click', () => { close(); openBtn.focus({ preventScroll: true }); });
    $('.rv-close', box).addEventListener('click', () => { close(); openBtn.focus({ preventScroll: true }); });
    const fromHash = () => { if (location.hash === '#review') { open(true); } };
    window.addEventListener('hashchange', fromHash);
    if (location.hash === '#review') { // opened from a shared link: images above still load, so re-aim a few times until the reader moves
      open(false);
      let moved = false; const stop = () => { moved = true; };
      ['wheel', 'touchstart', 'keydown'].forEach(ev => window.addEventListener(ev, stop, { once: true, passive: true }));
      const aim = () => { if (!moved) box.scrollIntoView({ behavior: 'auto', block: 'start' }); };
      aim(); window.addEventListener('load', aim); setTimeout(aim, 500); setTimeout(aim, 1500);
    }

    /* photo: resize in the browser (long side 1280 px, JPEG) before upload; also drops phone location data */
    const readPhoto = file => new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        try {
          const enc = (max, q) => {
            const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
            const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
            const c = document.createElement('canvas'); c.width = w; c.height = h;
            const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
            return c.toDataURL('image/jpeg', q);
          };
          let d = enc(1280, 0.82); if (d.length > 1.6e6) d = enc(960, 0.7);
          URL.revokeObjectURL(url);
          if (d.length > 3.6e6) reject(new Error('big')); else resolve(d);
        } catch (e) { reject(e); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
    const clearPhoto = () => { photo = null; fileIn.value = ''; prev.hidden = true; prevImg.removeAttribute('src'); };
    fileIn.addEventListener('change', async () => {
      const f = fileIn.files && fileIn.files[0]; showMsg('');
      if (!f) return clearPhoto();
      if (!/^image\//.test(f.type) && f.type) { clearPhoto(); return showMsg('請選擇照片檔案。'); }
      try { const d = await readPhoto(f); photo = d; prevImg.src = d; prev.hidden = false; }
      catch (_) { clearPhoto(); showMsg('這張照片無法使用，請換一張，或不附照片。'); }
    });
    $('.rv-photo-x', box).addEventListener('click', clearPhoto);

    /* repeat-submit limit (this browser): 30 s apart, 2 per 24 h. The Apps Script also limits per visitor and per hour. */
    const recent = () => { let a = []; try { a = JSON.parse(ls.get(LS.log) || '[]'); } catch (_) {} const t = Date.now(); return a.filter(x => t - x < 864e5); };
    const limited = () => { const a = recent(); return a.length >= 2 || (a.length && Date.now() - a[a.length - 1] < 3e4); };

    form.addEventListener('submit', async e => {
      e.preventDefault(); showMsg('');
      if (form.elements.website.value) { form.hidden = true; thanks.hidden = false; return; } // honeypot filled: look done, send nothing
      if (limited()) return showMsg('您剛剛已送出過評價，謝謝！如要補充，請<a href="' + LINE_URL + '" target="_blank" rel="noopener">用 LINE 告訴我們</a>。');
      const name = nameIn.value.trim(), text = textIn.value.trim(), board = (form.elements.rvBoard.value || '');
      let bad = null;
      if (!stars) { picksWrap.classList.add('invalid'); bad = bad || picks[0]; }
      if (!name) { nameIn.classList.add('invalid'); bad = bad || nameIn; }
      if (!resortIn.value) { resortIn.classList.add('invalid'); bad = bad || resortIn; }
      if (!board) { chips.classList.add('invalid'); bad = bad || $('input', chips); }
      if (text.length < 2) { textIn.classList.add('invalid'); bad = bad || textIn; }
      if (bad) { showMsg('請把標示 * 的欄位填好。'); try { bad.focus({ preventScroll: false }); } catch (_) {} return; }
      if (/https?:\/\/|www\./i.test(name + ' ' + text)) return showMsg('心得裡請不要放網址。');
      sendBtn.disabled = true; sendBtn.textContent = '送出中…'; form.classList.add('is-busy');
      const payload = { type: 'review', stars, name, resort: resortIn.value, board, text, cid, ms: Date.now() - openedAt, website: '' };
      if (photo) payload.photo = { mime: 'image/jpeg', data: photo.replace(/^data:[^,]*,/, '') };
      try {
        const ctl = typeof AbortController === 'function' ? new AbortController() : null, to = setTimeout(() => ctl && ctl.abort(), 30000);
        const r = await fetch(CONFIG.endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload), signal: ctl ? ctl.signal : undefined });
        clearTimeout(to);
        let data = null; try { data = JSON.parse(await r.text()); } catch (_) {}
        if (!data || data.ok !== true) {
          if (data && data.error === 'limit') throw Object.assign(new Error('limit'), { limit: true });
          throw new Error((data && data.error) || 'fail');
        }
        const log = recent(); log.push(Date.now()); ls.set(LS.log, JSON.stringify(log));
        form.hidden = true; thanks.hidden = false; thanks.focus({ preventScroll: true });
        track('submit_review', { stars, resort: payload.resort, board, has_photo: !!photo });
        form.reset(); setStars(0); clearPhoto(); $('.rv-count b', box).textContent = '0';
        box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (err) {
        showMsg(err && err.limit ? '您已送出過幾則評價了，謝謝！如要補充，請<a href="' + LINE_URL + '" target="_blank" rel="noopener">用 LINE 告訴我們</a>。' : '暫時無法送出。' + lineHint);
      } finally { sendBtn.disabled = false; sendBtn.textContent = '送出評價'; form.classList.remove('is-busy'); }
    });

    /* ---- approved reviews (Apps Script doGet ?type=reviews) → cards like the hand-made ones; failure leaves the page as is ---- */
    const STAR_SVG = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1.6l2.47 5.3 5.8.68-4.3 3.96 1.15 5.73L10 14.4l-5.12 2.87 1.15-5.73-4.3-3.96 5.8-.68z"/></svg>';
    const okPhoto = u => /^https:\/\/(drive\.google\.com\/thumbnail\?|lh3\.googleusercontent\.com\/)/.test(String(u || ''));
    const cardHtml = (v, extra) => {
      const n = Math.max(1, Math.min(5, Math.round(+v.stars) || 5));
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v.date || ''));
      const name = String(v.name || '學員').slice(0, 20);
      const tag = [v.resort, v.board].filter(Boolean).join('｜');
      const y0 = m && +m[2] >= 1 && +m[2] <= 12 ? (+m[2] >= 7 ? +m[1] : +m[1] - 1) : 0;
      const season = y0 ? (y0 + '–' + String((y0 + 1) % 100).padStart(2, '0') + ' 雪季') : '';
      return '<li class="rv-card rv-site' + (extra ? ' rv-extra' : '') + '">' +
        '<div class="rv-top"><span class="rv-ava" aria-hidden="true">' + esc(Array.from(name)[0].toUpperCase()) + '</span>' +
        '<div class="rv-who"><b class="rv-name">' + esc(name) + '</b>' + (m ? '<time class="rv-date">' + (+m[2]) + '月' + (+m[3]) + '日</time>' : '') + '</div>' +
        '<div class="rv-meta"><span class="rv-src">官網評價</span>' + (season ? '<time class="rv-season" datetime="' + esc(m[1] + '-' + m[2] + '-' + m[3]) + '">' + season + '</time>' : '') + '</div></div>' +
        '<div class="rv-rate"><span class="rv-stars" role="img" aria-label="' + n + ' 顆星（滿分 5 顆星）">' + [1, 2, 3, 4, 5].map(i => STAR_SVG.replace('<svg ', '<svg ' + (i > n ? 'class="off" ' : '')) ).join('') + '</span><span class="rv-word">' + WORDS[n] + '</span></div>' +
        (tag ? '<p class="rv-tag">' + esc(tag) + '</p>' : '') +
        '<div class="rv-body"><p class="rv-text">' + esc(String(v.text || '').slice(0, 300)) + '</p><button type="button" class="rv-more" aria-expanded="false" hidden>展開</button></div>' +
        (okPhoto(v.photo) ? '<div class="rv-pics"><img src="' + esc(v.photo) + '" alt="學員上課照片" width="192" height="192" loading="lazy" decoding="async" referrerpolicy="no-referrer"></div>' : '') +
        '</li>';
    };
    const loadApproved = async () => {
      const row = $('.rv-row'); if (!row) return;
      let list;
      try {
        const ctl = typeof AbortController === 'function' ? new AbortController() : null, to = setTimeout(() => ctl && ctl.abort(), 8000);
        const r = await fetch(CONFIG.endpoint + '?type=reviews', { signal: ctl ? ctl.signal : undefined });
        clearTimeout(to);
        const data = JSON.parse(await r.text());
        list = data && data.ok === true && Array.isArray(data.reviews) ? data.reviews.slice(0, 30) : null;
      } catch (_) { list = null; }
      if (!list || !list.length) return;
      const x0 = row.scrollLeft;
      row.insertAdjacentHTML('afterbegin', list.map((v, i) => cardHtml(v, i >= 3)).join(''));
      if (x0 < 8) { row.style.scrollSnapType = 'none'; row.scrollLeft = 0; requestAnimationFrame(() => { row.scrollLeft = 0; row.style.scrollSnapType = ''; }); }
      const note = $('.rv-note'); if (note) note.textContent = '評價來自 Klook 過往學員與官網留言的學員';
      const n = $$('.rv-extra', row).length, nEl = $('.rv-all-n');
      if (nEl) nEl.textContent = '（+' + n + '）';
      $$('img', row).forEach(im => im.addEventListener('error', () => { const p = im.closest('.rv-pics'); if (p) p.remove(); }, { once: true }));
    };
    const refreshReviewsView = () => { updateReviewSummary(); syncReviewLayout(); };
    loadApproved().then(refreshReviewsView);
    refreshReviewsView();
  })();

  /* ---------- init ---------- */
  syncMethod(); renderCal(); renderDays(); setParty(1, 0); updateLive(); go(1, false);
  const y = $('#year'); if (y) y.textContent = new Date().getFullYear();
})();

/* SNOWMODE hero snow switch — off: calm hero; on: colour + snowfall + booking CTA */
(function () {
  'use strict';
  var hero = document.querySelector('.hero');
  var sw = document.getElementById('snow-switch');
  var onBox = document.getElementById('snow-on');
  var live = document.getElementById('snow-live');
  var canvas = document.getElementById('snow-canvas');
  if (!hero || !sw || !onBox) return;

  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  hero.classList.add('ss');

  /* ---------- snowfall v2: 3 parallax layers of soft pre-rendered sprites ---------- */
  var ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
  var flakes = [], W = 0, H = 0, dpr = 1, raf = 0, last = 0, clock = 0;
  var falling = false;      // spawning / respawning flakes
  var heroVisible = true;
  var level = 0, levelTarget = 0;   // global fade 0..1 (≈1.5s in / out)
  var FADE = 1.5;

  // soft radial sprites, rendered once (blur baked into the gradient → no ctx.filter per frame)
  function sprite(px, stops) {
    var c = document.createElement('canvas');
    c.width = c.height = px;
    var g = c.getContext('2d'), r = px / 2;
    var grd = g.createRadialGradient(r, r, 0, r, r, r);
    for (var i = 0; i < stops.length; i++) grd.addColorStop(stops[i][0], stops[i][1]);
    g.fillStyle = grd; g.fillRect(0, 0, px, px);
    return c;
  }
  var SPR = {
    // far: tiny, already blurry
    far: sprite(32, [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,.7)'], [0.6, 'rgba(240,246,255,.18)'], [1, 'rgba(240,246,255,0)']]),
    // mid: soft-edged flake with a brighter core
    mid: sprite(64, [[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,.85)'], [0.62, 'rgba(245,249,255,.3)'], [1, 'rgba(245,249,255,0)']]),
    // near: bokeh disc — flat plateau, very wide falloff, faint cool tint
    near: sprite(128, [[0, 'rgba(255,255,255,.75)'], [0.45, 'rgba(250,252,255,.6)'], [0.72, 'rgba(232,240,255,.22)'], [1, 'rgba(232,240,255,0)']])
  };
  //            share  size(px dia)  alpha       fall px/s   sway    wind
  var LAYERS = {
    far:  { d: [6, 11],   a: [0.3, 0.55], v: [9, 16],   s: [4, 10],  w: 0.35 },
    mid:  { d: [12, 20],  a: [0.5, 0.8],   v: [20, 32],  s: [8, 18],  w: 0.7 },
    near: { d: [36, 72],  a: [0.16, 0.32], v: [48, 72],  s: [14, 30], w: 1.35 }
  };
  function rnd(a) { return a[0] + Math.random() * (a[1] - a[0]); }

  function size() {
    if (!ctx) return;
    var r = hero.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width;
    // only snow over the first screen of the hero (tall mobile hero = wasted pixels)
    H = Math.min(r.height, Math.round(window.innerHeight * 1.1));
    canvas.style.height = H + 'px';
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function counts() {
    var n = Math.round(Math.max(44, Math.min(85, W * H / 7500)));   // ~48 mobile, ~85 desktop
    var near = W < 600 ? 3 : 5;
    var far = Math.round((n - near) * 0.58);
    return { far: far, mid: n - near - far, near: near };
  }
  function makeFlake(kind, initial) {
    var L = LAYERS[kind], d = rnd(L.d);
    return {
      k: kind, img: SPR[kind], d: d,
      x: Math.random() * (W + 2 * d) - d,
      y: initial ? Math.random() * (H + d) - d : -d - Math.random() * H * (kind === 'near' ? 0.8 : 0.25),
      vy: rnd(L.v), sway: rnd(L.s), wf: L.w * (0.8 + Math.random() * 0.4),
      ph: Math.random() * 6.283, fq: 0.25 + Math.random() * 0.5,
      a: rnd(L.a), sx: 0
    };
  }
  // wind: slow base drift + two slow sines + occasional smoothed gusts (px/s)
  var gust = 0, gustTarget = 0, nextGust = 4;
  function wind(dt) {
    if (clock > nextGust) {
      gustTarget = gustTarget ? 0 : (8 + Math.random() * 14) * (Math.random() < 0.8 ? 1 : -0.6);
      nextGust = clock + (gustTarget ? 1.8 + Math.random() * 2 : 5 + Math.random() * 6);
    }
    gust += (gustTarget - gust) * Math.min(1, dt * 0.9);
    return 7 + Math.sin(clock * 0.11) * 6 + Math.sin(clock * 0.29 + 1.3) * 3 + gust;
  }
  var ORDER = { far: 0, mid: 1, near: 2 };
  function frame(t) {
    raf = 0;
    var dt = last ? Math.min((t - last) / 1000, 0.05) : 0.016;
    last = t; clock += dt;
    // global fade
    if (level < levelTarget) level = Math.min(levelTarget, level + dt / FADE);
    else if (level > levelTarget) level = Math.max(levelTarget, level - dt / FADE);
    var wv = wind(dt);
    ctx.clearRect(0, 0, W, H);
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      f.y += f.vy * dt;
      f.ph += f.fq * dt;
      f.x += wv * f.wf * dt;
      var x = f.x + Math.sin(f.ph) * f.sway, d = f.d;
      if (x > W + d) f.x -= W + 2 * d; else if (x < -2 * d) f.x += W + 2 * d;
      if (f.y - d > H) {
        flakes[i] = makeFlake(f.k, false);   // recycle (fade-out hides any respawns)
        continue;
      }
      ctx.globalAlpha = f.a * level;
      ctx.drawImage(f.img, x - d / 2, f.y - d / 2, d, d);
    }
    ctx.globalAlpha = 1;
    if (level > 0 || levelTarget > 0) schedule();
    else { ctx.clearRect(0, 0, W, H); flakes = []; last = 0; }
  }
  function schedule() {
    if (!raf && !document.hidden && heroVisible && flakes.length) raf = requestAnimationFrame(frame);
  }
  function startSnow() {
    if (!ctx || mqReduce.matches) return;
    size();
    falling = true; levelTarget = 1;
    if (!flakes.length) {
      var c = counts();
      ['far', 'mid', 'near'].forEach(function (k) { for (var i = 0; i < c[k]; i++) flakes.push(makeFlake(k, true)); });
      flakes.sort(function (a, b) { return ORDER[a.k] - ORDER[b.k]; });   // paint far → near
    }
    schedule();
  }
  function stopSnow() { falling = false; levelTarget = 0; schedule(); /* flakes keep drifting while fading out */ }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { if (raf) cancelAnimationFrame(raf); raf = 0; last = 0; } else schedule();
  });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) {
      heroVisible = es[0].isIntersecting;
      if (!heroVisible && raf) { cancelAnimationFrame(raf); raf = 0; last = 0; } else schedule();
    }).observe(hero);
  }
  var rt;
  window.addEventListener('resize', function () {
    clearTimeout(rt);
    rt = setTimeout(function () { if (flakes.length) size(); }, 150);
  });
  mqReduce.addEventListener && mqReduce.addEventListener('change', function (e) {
    if (e.matches) { flakes = []; falling = false; level = levelTarget = 0; if (ctx) ctx.clearRect(0, 0, W, H); }
    else if (hero.classList.contains('is-on')) startSnow();
  });

  /* ---------- switch ---------- */
  function setOn(on) {
    hero.classList.toggle('is-on', on);
    sw.setAttribute('aria-checked', on ? 'true' : 'false');
    onBox.setAttribute('aria-hidden', on ? 'false' : 'true');
    if (on) onBox.removeAttribute('inert'); else onBox.setAttribute('inert', '');
    if (live) live.textContent = on ? 'SNOW MODE: ON' : 'SNOW MODE: OFF';
    if (on) startSnow(); else stopSnow();
  }
  // <button> already fires click on Enter/Space
  sw.addEventListener('click', function () {
    setOn(sw.getAttribute('aria-checked') !== 'true');
  });

  var cta = onBox.querySelector('.snow-cta');
  if (cta) cta.addEventListener('click', function (e) {
    var target = document.getElementById('booking');
    if (!target) return;
    e.preventDefault();
    target.scrollIntoView({ behavior: mqReduce.matches ? 'auto' : 'smooth', block: 'start' });
    if (history.replaceState) history.replaceState(null, '', '#booking');
  });
})();

// ===== Hokkaido price table: 全日 / 半日 =====
(function () {
  const fullBtn = document.getElementById('hk-tab-full');
  const halfBtn = document.getElementById('hk-tab-half');
  const fullPanel = document.getElementById('hk-panel-full');
  const halfPanel = document.getElementById('hk-panel-half');
  if (!fullBtn || !halfBtn || !fullPanel || !halfPanel) return;
  const tabs = [fullBtn, halfBtn];
  function show(which, focus) {
    const isFull = which === 'full';
    fullBtn.classList.toggle('on', isFull);
    halfBtn.classList.toggle('on', !isFull);
    fullBtn.setAttribute('aria-selected', isFull ? 'true' : 'false');
    halfBtn.setAttribute('aria-selected', isFull ? 'false' : 'true');
    fullBtn.tabIndex = isFull ? 0 : -1;
    halfBtn.tabIndex = isFull ? -1 : 0;
    fullPanel.hidden = !isFull;
    halfPanel.hidden = isFull;
    if (focus) (isFull ? fullBtn : halfBtn).focus();
  }
  fullBtn.addEventListener('click', () => show('full', false));
  halfBtn.addEventListener('click', () => show('half', false));
  tabs.forEach((t, i) => {
    t.addEventListener('keydown', e => {
      let j = null;
      if (e.key === 'ArrowRight') j = (i + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') j = (i - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = tabs.length - 1;
      if (j === null) return;
      e.preventDefault();
      show(j === 0 ? 'full' : 'half', true);
    });
  });
})();

// ===== back-to-top button: shows after ~1 viewport of scrolling =====
(function () {
  const btn = document.getElementById('to-top');
  if (!btn) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const mqMobile = matchMedia('(max-width: 640px)');
  const avoid = [...document.querySelectorAll('#book-form, .pt-body, .hk-season')];
  const sync = () => {
    let show = scrollY > innerHeight;
    // mobile: keep it off the booking form steppers and the price tables' right columns
    if (show && mqMobile.matches) { const b = innerHeight - parseFloat(getComputedStyle(btn).bottom); show = !avoid.some(el => { const r = el.getBoundingClientRect(); return r.top < b && r.bottom > b - 46; }); }
    btn.classList.toggle('is-shown', show);
    btn.tabIndex = show ? 0 : -1;
  };
  addEventListener('scroll', sync, { passive: true });
  addEventListener('resize', sync);
  sync();
  btn.addEventListener('click', () => {
    scrollTo({ top: 0, behavior: reduce.matches ? 'auto' : 'smooth' });
    const top = document.getElementById('top');
    if (top) { top.setAttribute('tabindex', '-1'); top.focus({ preventScroll: true }); }
  });
})();

/* ---------- step images lightbox ---------- */
(() => {
  const dlg = document.getElementById('lightbox'); if (!dlg || !dlg.showModal) return;
  const img = dlg.querySelector('img'); let last = null;
  document.querySelectorAll('.zoom').forEach(b => b.addEventListener('click', () => {
    last = b; img.src = b.dataset.full; img.alt = (b.querySelector('img') || {}).alt || '';
    dlg.showModal(); document.documentElement.style.overflow = 'hidden';
  }));
  dlg.addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => { document.documentElement.style.overflow = ''; if (last) last.focus(); });
})();

// ===== 課程費用：地區切換（電腦四頁／手機札幌國際・手稻合併）＋ 半天／全天切換 =====
(function () {
  const tabs = Array.from(document.querySelectorAll('.px-tab'));
  if (!tabs.length) return;
  const tabSp = tabs.find(t => t.id === 'px-tab-sp');
  const tabTn = tabs.find(t => t.id === 'px-tab-tn');
  const panelSp = document.getElementById('prices-sapporo');
  const panelTn = document.getElementById('prices-teine');
  const panels = tabs.map(t => document.getElementById(t.getAttribute('aria-controls')));
  const mq = window.matchMedia('(max-width:899px)');
  const isMobile = () => mq.matches;
  const visibleTabs = () => tabs.filter(t => t.id !== 'px-tab-tn' || !isMobile());
  const boxOf = panel => panel && panel.querySelector('.px-prices');
  const syncDur = (from, to) => {
    if (!from || !to || !from.dataset.show) return;
    to.dataset.show = from.dataset.show;
    to.querySelectorAll('.px-dur button').forEach(b => b.setAttribute('aria-pressed', b.dataset.dur === to.dataset.show ? 'true' : 'false'));
  };
  const setSpResort = key => {
    if (!panelSp) return;
    panelSp.dataset.spResort = key;
    const box = boxOf(panelSp);
    if (box) box.dataset.spResort = key;
    panelSp.querySelectorAll('.px-sp-switch [data-sp-resort]').forEach(b => {
      b.setAttribute('aria-selected', b.dataset.spResort === key ? 'true' : 'false');
    });
  };
  function show(tab, focus) {
    if (typeof tab === 'number') tab = tabs[tab];
    if (!tab) return;
    if (isMobile() && tab === tabTn) {
      syncDur(boxOf(panelTn), boxOf(panelSp));
      setSpResort('teine');
      tab = tabSp;
    }
    if (!isMobile() && tab === tabSp) setSpResort('kokusai');
    tabs.forEach(t => {
      const on = t === tab;
      t.classList.toggle('on', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
      const p = document.getElementById(t.getAttribute('aria-controls'));
      if (p) p.hidden = !on;
    });
    if (isMobile() && panelTn) panelTn.hidden = true;
    if (focus) tab.focus();
  }
  function showHash(h) {
    if (h === '#prices-teine') {
      if (isMobile()) { setSpResort('teine'); show(tabSp, false); }
      else show(tabTn, false);
      return true;
    }
    if (h === '#prices-sapporo') {
      setSpResort('kokusai');
      show(tabSp, false);
      return true;
    }
    const i = panels.findIndex(p => p && '#' + p.id === h);
    if (i < 0) return false;
    show(tabs[i], false);
    return true;
  }
  function syncMode() {
    if (isMobile()) {
      if (panelTn && !panelTn.hidden) {
        syncDur(boxOf(panelTn), boxOf(panelSp));
        setSpResort('teine');
        show(tabSp, false);
      } else if (panelTn) panelTn.hidden = true;
    } else if (panelSp && !panelSp.hidden && panelSp.dataset.spResort === 'teine') {
      syncDur(boxOf(panelSp), boxOf(panelTn));
      show(tabTn, false);
    }
  }
  tabs.forEach(t => {
    t.addEventListener('click', () => show(t, false));
    t.addEventListener('keydown', e => {
      const vis = visibleTabs();
      const i = vis.indexOf(t);
      if (i < 0) return;
      let j = null;
      if (e.key === 'ArrowRight') j = (i + 1) % vis.length;
      else if (e.key === 'ArrowLeft') j = (i - 1 + vis.length) % vis.length;
      else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = vis.length - 1;
      if (j === null) return;
      e.preventDefault();
      show(vis[j], true);
    });
  });
  if (panelSp) {
    panelSp.querySelectorAll('.px-sp-switch [data-sp-resort]').forEach(b => {
      b.addEventListener('click', () => setSpResort(b.dataset.spResort));
    });
  }
  const toPrices = smooth => { const el = document.getElementById('prices'); if (el) el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' }); };
  // #prices-sapporo 等連結（含頂部公告列）：切到對應地區再捲到價格區
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href^="#prices-"]');
    if (!a) return;
    if (!showHash(a.getAttribute('href'))) return;
    e.preventDefault();
    toPrices(true);
    if (history.replaceState) history.replaceState(null, '', a.getAttribute('href'));
  }, true);
  if (showHash(location.hash)) requestAnimationFrame(() => toPrices(false));
  window.addEventListener('hashchange', () => { if (showHash(location.hash)) toPrices(false); });
  if (mq.addEventListener) mq.addEventListener('change', syncMode);
  else mq.addListener(syncMode);
  syncMode();
  // 手機：半天／全天
  document.querySelectorAll('.px-prices').forEach(box => {
    const btns = Array.from(box.querySelectorAll('.px-dur button'));
    btns.forEach(b => b.addEventListener('click', () => {
      box.dataset.show = b.dataset.dur;
      btns.forEach(x => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
    }));
  });
})();
