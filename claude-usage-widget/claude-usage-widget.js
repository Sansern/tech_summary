// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-brown; icon-glyph: chart-bar;

/*
 * Claude Usage Widget for iPhone (Scriptable)
 * ------------------------------------------------------------
 * Shows month-to-date cost, token usage, a 14-day cost chart and the
 * top models for your Claude Console / Claude Enterprise organization.
 *
 * Data source: Usage and Cost Analytics API (beta)
 *   GET https://api.anthropic.com/v1/organizations/analytics/cost
 *   GET https://api.anthropic.com/v1/organizations/analytics/usage
 *
 * Needs an Admin API key (sk-ant-admin...) for a Console organization,
 * or a key with the read:analytics scope for a Claude Enterprise org.
 * The key is stored in the iOS Keychain, never in this file.
 *
 * Widget parameter (long-press the widget > Edit Widget > Parameter),
 * optional, separated by ";":
 *   budget=200      monthly budget in USD -> shows a progress bar
 *   demo            show sample data (no key needed)
 * e.g.  budget=150
 */

// ===== Settings =====================================================
const CONFIG = {
  defaultBudgetUSD: 0,          // 0 = no budget bar (override with widget parameter)
  refreshMinutes: 60,           // data lands within ~4h, so hourly is plenty
  chartDays: 14,
  accent: new Color("#D97757"), // Claude orange
  keychainKey: "claude_usage_widget_admin_key",
  cacheFile: "claude-usage-widget-cache.json",
};

const API_BASE = "https://api.anthropic.com/v1/organizations/analytics";
const HEADERS_BASE = {
  "anthropic-version": "2026-10-21",
  "anthropic-beta": "analytics-usage-cost-2026-08-24",
  "user-agent": "ClaudeUsageWidget/1.0 (Scriptable)",
};

// ===== Colors =======================================================
const C = {
  bg: Color.dynamic(new Color("#FAF9F5"), new Color("#1F1E1D")),
  text: Color.dynamic(new Color("#1F1E1D"), new Color("#F5F4EF")),
  sub: Color.dynamic(new Color("#6B6A65"), new Color("#A3A19A")),
  track: Color.dynamic(new Color("#E8E6DC"), new Color("#3A3936")),
  warn: new Color("#C2410C"),
  over: new Color("#DC2626"),
};

// ===== Helpers ======================================================
function parseParams(raw) {
  const out = { budget: CONFIG.defaultBudgetUSD, demo: false };
  (raw || "").split(/[;,]/).map((s) => s.trim()).filter(Boolean).forEach((p) => {
    const [k, v] = p.split("=").map((s) => s.trim());
    if (k.toLowerCase() === "demo") out.demo = true;
    if (k.toLowerCase() === "budget" && !isNaN(parseFloat(v))) out.budget = parseFloat(v);
  });
  return out;
}

function utcMidnight(d) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function iso(d) {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

// amount strings are cents with 6 decimals: "41280.000000" = $412.80
function centsToUSD(s) {
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n / 100;
}

function fmtUSD(n) {
  if (n >= 10000) return "$" + (n / 1000).toFixed(1) + "K";
  if (n >= 100) return "$" + Math.round(n).toLocaleString("en-US");
  return "$" + n.toFixed(2);
}

function fmtNum(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(1) + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
  return String(Math.round(n));
}

function shortModel(m) {
  if (!m) return "other";
  return m.replace(/^claude-/, "").replace(/-(\d+)-(\d+)$/, " $1.$2").replace(/-(\d+)$/, " $1");
}

// ===== API ==========================================================
async function apiGet(endpoint, params, key) {
  const rows = [];
  let page = null;
  let refreshed = null;
  for (let i = 0; i < 20; i++) {
    const q = params.slice();
    if (page) q.push(["page", page]);
    const url = `${API_BASE}/${endpoint}?` +
      q.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
    const req = new Request(url);
    req.headers = Object.assign({}, HEADERS_BASE, { "x-api-key": key });
    req.timeoutInterval = 20;
    const json = await req.loadJSON();
    const status = req.response ? req.response.statusCode : 0;
    if (status === 410 && page) { page = null; rows.length = 0; continue; } // cursor expired: restart
    if (status >= 400 || (json && json.type === "error")) {
      const msg = json && json.error && json.error.message ? json.error.message : `HTTP ${status}`;
      throw new Error(msg);
    }
    rows.push(...(json.data || []));
    refreshed = json.data_refreshed_at || refreshed;
    if (!json.has_more || !json.next_page) break;
    page = json.next_page;
  }
  return { rows, refreshed };
}

async function fetchStats(key) {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const today = utcMidnight(now);
  const chartStart = new Date(today.getTime() - CONFIG.chartDays * 86400000);
  // With no bucket width the range is rounded down to the hour; make sure it is not empty.
  const mtdEnd = now.getTime() - monthStart.getTime() < 3600000
    ? new Date(monthStart.getTime() + 3600000) : now;

  const [costMTD, costDaily, usageMTD] = await Promise.all([
    // 1) month-to-date cost by model (one row per model, whole range)
    apiGet("cost", [
      ["starting_at", iso(monthStart)], ["ending_at", iso(mtdEnd)],
      ["group_by[]", "model"], ["limit", "1000"],
    ], key),
    // 2) daily cost for the chart (completed UTC days)
    apiGet("cost", [
      ["starting_at", iso(chartStart)], ["ending_at", iso(today)],
      ["time_bucket_width", "1d"], ["order_by", "time"], ["order", "asc"], ["limit", "1000"],
    ], key),
    // 3) month-to-date tokens / requests
    apiGet("usage", [
      ["starting_at", iso(monthStart)], ["ending_at", iso(mtdEnd)], ["limit", "1000"],
    ], key),
  ]);

  const byModel = {};
  let totalCost = 0;
  for (const r of costMTD.rows) {
    const usd = centsToUSD(r.cost && r.cost.amount);
    totalCost += usd;
    const m = shortModel(r.group && r.group.model);
    byModel[m] = (byModel[m] || 0) + usd;
  }

  const daily = [];
  for (let i = 0; i < CONFIG.chartDays; i++) {
    const d = new Date(chartStart.getTime() + i * 86400000);
    daily.push({ date: iso(d), usd: 0 });
  }
  for (const r of costDaily.rows) {
    const t = Date.parse(r.starting_at);
    const idx = Math.round((t - chartStart.getTime()) / 86400000);
    if (idx >= 0 && idx < daily.length) daily[idx].usd += centsToUSD(r.cost && r.cost.amount);
  }

  let tokens = 0, requests = 0, output = 0;
  for (const r of usageMTD.rows) {
    const u = r.usage || {};
    tokens += u.total_tokens || 0;
    requests += u.requests || 0;
    output += u.output_tokens || 0;
  }

  const topModels = Object.entries(byModel)
    .map(([name, usd]) => ({ name, usd }))
    .sort((a, b) => b.usd - a.usd)
    .slice(0, 4);

  return {
    totalCost, tokens, requests, output, daily, topModels,
    refreshedAt: costMTD.refreshed || usageMTD.refreshed,
    fetchedAt: iso(now),
    monthLabel: monthStart.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }),
  };
}

function demoStats() {
  const now = new Date();
  const daily = [];
  for (let i = 0; i < CONFIG.chartDays; i++) {
    daily.push({ date: "", usd: 4 + Math.abs(Math.sin(i * 1.3)) * 14 + (i % 7 === 5 ? 6 : 0) });
  }
  return {
    totalCost: 186.42, tokens: 48_300_000, requests: 12_480, output: 3_900_000, daily,
    topModels: [
      { name: "opus 5.5", usd: 121.3 }, { name: "sonnet 5.5", usd: 52.1 },
      { name: "haiku 5.5", usd: 13.02 },
    ],
    refreshedAt: iso(new Date(now.getTime() - 3 * 3600000)),
    fetchedAt: iso(now),
    monthLabel: now.toLocaleDateString("en-US", { month: "short" }),
    demo: true,
  };
}

// ===== Cache (show last good data when offline) =====================
const fm = FileManager.local();
const cachePath = fm.joinPath(fm.cacheDirectory(), CONFIG.cacheFile);
function saveCache(s) { try { fm.writeString(cachePath, JSON.stringify(s)); } catch (e) {} }
function loadCache() {
  try { return fm.fileExists(cachePath) ? JSON.parse(fm.readString(cachePath)) : null; } catch (e) { return null; }
}

// ===== Drawing ======================================================
function barChartImage(values, w, h) {
  const ctx = new DrawContext();
  ctx.size = new Size(w, h);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const max = Math.max(...values, 0.01);
  const gap = 3;
  const bw = (w - gap * (values.length - 1)) / values.length;
  values.forEach((v, i) => {
    const bh = Math.max(2, (v / max) * h);
    const p = new Path();
    p.addRoundedRect(new Rect(i * (bw + gap), h - bh, bw, bh), 2, 2);
    ctx.addPath(p);
    ctx.setFillColor(i === values.length - 1 ? CONFIG.accent : new Color(CONFIG.accent.hex, 0.45));
    ctx.fillPath();
  });
  return ctx.getImage();
}

function progressImage(ratio, w, h) {
  const ctx = new DrawContext();
  ctx.size = new Size(w, h);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const track = new Path();
  track.addRoundedRect(new Rect(0, 0, w, h), h / 2, h / 2);
  ctx.addPath(track);
  ctx.setFillColor(new Color("#888888", 0.25));
  ctx.fillPath();
  const r = Math.min(1, Math.max(0, ratio));
  if (r > 0) {
    const fill = new Path();
    fill.addRoundedRect(new Rect(0, 0, Math.max(h, w * r), h), h / 2, h / 2);
    ctx.addPath(fill);
    ctx.setFillColor(ratio >= 1 ? C.over : ratio >= 0.8 ? C.warn : CONFIG.accent);
    ctx.fillPath();
  }
  return ctx.getImage();
}

function addText(stack, str, font, color, opts = {}) {
  const t = stack.addText(str);
  t.font = font;
  t.textColor = color;
  if (opts.lines) t.lineLimit = opts.lines;
  if (opts.min) t.minimumScaleFactor = opts.min;
  return t;
}

function header(w, s) {
  const h = w.addStack();
  h.centerAlignContent();
  const icon = h.addImage(SFSymbol.named("sparkle").image);
  icon.imageSize = new Size(12, 12);
  icon.tintColor = CONFIG.accent;
  h.addSpacer(4);
  addText(h, "Claude", Font.semiboldSystemFont(12), C.text);
  h.addSpacer();
  addText(h, s.demo ? "DEMO" : s.monthLabel + " MTD", Font.mediumSystemFont(10), C.sub);
}

function footer(w, s, stale) {
  const f = w.addStack();
  const ref = s.refreshedAt ? new Date(s.refreshedAt) : null;
  const df = new DateFormatter();
  df.dateFormat = "d MMM HH:mm";
  const txt = (stale ? "⚠︎ offline · " : "") + (ref ? "data to " + df.string(ref) : "no data yet");
  addText(f, txt, Font.systemFont(9), stale ? C.warn : C.sub, { lines: 1, min: 0.7 });
}

function budgetBlock(w, s, budget, width) {
  if (!budget) return;
  const ratio = s.totalCost / budget;
  const img = w.addImage(progressImage(ratio, width, 6));
  img.imageSize = new Size(width, 6);
  w.addSpacer(3);
  addText(w, `${Math.round(ratio * 100)}% of ${fmtUSD(budget)}`,
    Font.mediumSystemFont(10), ratio >= 1 ? C.over : C.sub, { lines: 1 });
}

// ===== Widget layouts ===============================================
function buildWidget(s, family, budget, stale) {
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  w.url = "https://platform.claude.com/spending/api-usage";
  w.refreshAfterDate = new Date(Date.now() + CONFIG.refreshMinutes * 60000);

  // ---- Lock screen ----
  if (family === "accessoryInline") {
    w.addText(`Claude ${fmtUSD(s.totalCost)} · ${fmtNum(s.tokens)} tok`);
    return w;
  }
  if (family === "accessoryCircular") {
    const st = w.addStack();
    st.layoutVertically();
    addText(st, "✻", Font.boldSystemFont(10), Color.white());
    addText(st, fmtUSD(s.totalCost), Font.boldRoundedSystemFont(13), Color.white(), { min: 0.5, lines: 1 });
    return w;
  }
  if (family === "accessoryRectangular") {
    addText(w, "✻ Claude " + (s.demo ? "(demo)" : s.monthLabel), Font.semiboldSystemFont(12), Color.white());
    addText(w, fmtUSD(s.totalCost) + (budget ? ` / ${fmtUSD(budget)}` : ""), Font.boldRoundedSystemFont(18), Color.white(), { min: 0.6 });
    addText(w, `${fmtNum(s.tokens)} tokens · ${fmtNum(s.requests)} req`, Font.systemFont(11), Color.white(), { min: 0.6 });
    return w;
  }

  w.setPadding(14, 14, 12, 14);
  header(w, s);
  w.addSpacer(6);

  if (family === "small") {
    addText(w, fmtUSD(s.totalCost), Font.boldRoundedSystemFont(30), C.text, { lines: 1, min: 0.5 });
    addText(w, `${fmtNum(s.tokens)} tokens · ${fmtNum(s.requests)} req`, Font.systemFont(11), C.sub, { lines: 1, min: 0.7 });
    w.addSpacer();
    if (budget) budgetBlock(w, s, budget, 130);
    else {
      const img = w.addImage(barChartImage(s.daily.slice(-7).map((d) => d.usd), 130, 26));
      img.imageSize = new Size(130, 26);
    }
    w.addSpacer(4);
    footer(w, s, stale);
    return w;
  }

  // medium / large
  const row = w.addStack();
  const left = row.addStack();
  left.layoutVertically();
  addText(left, fmtUSD(s.totalCost), Font.boldRoundedSystemFont(30), C.text, { lines: 1, min: 0.5 });
  addText(left, "cost this month", Font.systemFont(10), C.sub);
  left.addSpacer(6);
  addText(left, fmtNum(s.tokens), Font.semiboldRoundedSystemFont(15), C.text);
  addText(left, `tokens · ${fmtNum(s.requests)} requests`, Font.systemFont(10), C.sub, { lines: 1, min: 0.7 });
  left.addSpacer();
  budgetBlock(left, s, budget, 120);

  row.addSpacer(12);
  const right = row.addStack();
  right.layoutVertically();
  addText(right, `Last ${CONFIG.chartDays} days`, Font.mediumSystemFont(10), C.sub);
  right.addSpacer(4);
  const chartH = family === "large" ? 70 : 54;
  const img = right.addImage(barChartImage(s.daily.map((d) => d.usd), 150, chartH));
  img.imageSize = new Size(150, chartH);
  right.addSpacer(4);
  const last = s.daily.length ? s.daily[s.daily.length - 1].usd : 0;
  const avg = s.daily.reduce((a, d) => a + d.usd, 0) / Math.max(1, s.daily.length);
  addText(right, `yesterday ${fmtUSD(last)} · avg ${fmtUSD(avg)}`, Font.systemFont(10), C.sub, { lines: 1, min: 0.7 });

  if (family === "large") {
    w.addSpacer(14);
    addText(w, "TOP MODELS", Font.semiboldSystemFont(10), C.sub);
    w.addSpacer(6);
    const maxUsd = Math.max(...s.topModels.map((m) => m.usd), 0.01);
    for (const m of s.topModels) {
      const r = w.addStack();
      r.centerAlignContent();
      const name = r.addStack();
      name.size = new Size(90, 0);
      addText(name, m.name, Font.mediumSystemFont(12), C.text, { lines: 1, min: 0.7 });
      r.addSpacer(6);
      const bar = r.addImage(progressImage(m.usd / maxUsd, 150, 8));
      bar.imageSize = new Size(150, 8);
      r.addSpacer();
      addText(r, fmtUSD(m.usd), Font.semiboldRoundedSystemFont(12), C.text);
      w.addSpacer(6);
    }
    if (!s.topModels.length) addText(w, "No usage yet this month", Font.systemFont(12), C.sub);
  }

  w.addSpacer();
  footer(w, s, stale);
  return w;
}

function errorWidget(msg) {
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  w.setPadding(14, 14, 14, 14);
  addText(w, "✻ Claude usage", Font.semiboldSystemFont(12), CONFIG.accent);
  w.addSpacer(6);
  addText(w, msg, Font.systemFont(11), C.text, { lines: 5, min: 0.7 });
  w.refreshAfterDate = new Date(Date.now() + 15 * 60000);
  return w;
}

// ===== Key management (in-app) ======================================
async function askForKey() {
  const a = new Alert();
  a.title = "Admin API key";
  a.message = "Paste an Admin API key (sk-ant-admin…) or a read:analytics key. It is saved in the iOS Keychain.";
  a.addSecureTextField("sk-ant-admin…", "");
  a.addAction("Save");
  a.addCancelAction("Cancel");
  if ((await a.presentAlert()) === -1) return null;
  const key = a.textFieldValue(0).trim();
  if (key) Keychain.set(CONFIG.keychainKey, key);
  return key || null;
}

function getKey() {
  return Keychain.contains(CONFIG.keychainKey) ? Keychain.get(CONFIG.keychainKey) : null;
}

// ===== Main =========================================================
async function loadStats(params) {
  if (params.demo) return { stats: demoStats(), stale: false };
  const key = getKey();
  if (!key) return { error: "No API key yet. Open Scriptable and run this script once to add your Admin API key." };
  try {
    const stats = await fetchStats(key);
    saveCache(stats);
    return { stats, stale: false };
  } catch (e) {
    const cached = loadCache();
    if (cached) return { stats: cached, stale: true };
    return { error: "Could not load usage: " + e.message };
  }
}

async function main() {
  const params = parseParams(args.widgetParameter);

  if (config.runsInWidget) {
    const res = await loadStats(params);
    Script.setWidget(res.error ? errorWidget(res.error) : buildWidget(res.stats, config.widgetFamily, params.budget, res.stale));
    Script.complete();
    return;
  }

  // Running inside the Scriptable app: small menu
  const menu = new Alert();
  menu.title = "Claude Usage Widget";
  menu.message = getKey() ? "API key saved ✓" : "No API key yet";
  const actions = [
    ["Preview small", "small"], ["Preview medium", "medium"], ["Preview large", "large"],
    ["Preview with demo data", "demo"], [getKey() ? "Replace API key" : "Add API key", "key"],
    ["Remove API key", "remove"],
  ];
  actions.forEach(([t]) => menu.addAction(t));
  menu.addCancelAction("Close");
  const i = await menu.presentSheet();
  if (i === -1) return;
  const act = actions[i][1];

  if (act === "key") { await askForKey(); return main(); }
  if (act === "remove") { if (Keychain.contains(CONFIG.keychainKey)) Keychain.remove(CONFIG.keychainKey); return main(); }

  if (act !== "demo" && !getKey()) { if (!(await askForKey())) return; }
  const res = await loadStats(act === "demo" ? Object.assign({}, params, { demo: true }) : params);
  const family = act === "demo" ? "medium" : act;
  const w = res.error ? errorWidget(res.error) : buildWidget(res.stats, family, params.budget || (act === "demo" ? 250 : 0), res.stale);
  if (family === "small") await w.presentSmall();
  else if (family === "large") await w.presentLarge();
  else await w.presentMedium();
}

await main();
