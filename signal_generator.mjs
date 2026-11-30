import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from './signal_strategy.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const TIMEFRAME_MS = 4 * 60 * 60 * 1000;
const DATA_LIMIT = Math.max(220, Number(process.env.DATA_LIMIT || 250));
const LEDGER_PATH = path.join(ROOT, 'data', 'forward_test_ledger.csv');
const SYMBOLS = [
  { name: 'EURUSD', ticker: 'EURUSD=X', pip: 0.0001, spread: 0.00012 },
  { name: 'GBPUSD', ticker: 'GBPUSD=X', pip: 0.0001, spread: 0.00018 },
  { name: 'USDJPY', ticker: 'JPY=X', pip: 0.01, spread: 0.012 },
  { name: 'GOLD (GC=F)', ticker: 'GC=F', pip: 0.01, spread: 0.30 },
];

const LEDGER_FIELDS = [
  'test_id', 'version', 'strategy', 'symbol', 'timeframe', 'signal_time',
  'signal_bar_time', 'direction', 'side', 'entry_type', 'signal_price',
  'planned_entry', 'stop_loss', 'target_price', 'expires_after_bars',
  'fill_time', 'fill_price', 'risk_price', 'mark_time', 'mark_price',
  'unrealized_r', 'unrealized_return_pct', 'exit_time', 'exit_price',
  'exit_reason', 'status', 'bars_held', 'gross_r', 'net_r',
  'net_return_pct', 'spread_estimate', 'created_at',
];
const STRATEGY = 'signal_repo_mjs';
const VERSION = 'signal-repo-mjs-v1';
const RISK_PERCENT = 0.5;
const COMMISSION_PER_SIDE = 0.000035;
const MAX_HOLD_BARS = 30;

function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted && c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
    else if (c === '"') quoted = !quoted;
    else if (c === ',' && !quoted) { row.push(cell); cell = ''; }
    else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(value => value !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  if (!rows.length) return [];
  const headers = rows.shift();
  return rows.map(values => Object.fromEntries(headers.map((key, i) => [key, values[i] ?? ''])));
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function writeLedger(rows) {
  fs.mkdirSync(path.dirname(LEDGER_PATH), { recursive: true });
  const body = [LEDGER_FIELDS.join(','), ...rows.map(row => LEDGER_FIELDS.map(key => csvCell(row[key])).join(','))];
  fs.writeFileSync(LEDGER_PATH, `${body.join('\n')}\n`, 'utf8');
}

function loadLedger() {
  if (!fs.existsSync(LEDGER_PATH)) return [];
  return parseCsv(fs.readFileSync(LEDGER_PATH, 'utf8'));
}

function number(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

async function fetchCandles({ name, ticker }) {
  const url = new URL(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}`);
  url.search = new URLSearchParams({ range: '730d', interval: '1h', events: 'history' }).toString();
  const response = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; SignalResearchBot/1.0)' }, signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error(`Yahoo returned HTTP ${response.status} for ${ticker}`);
  const payload = await response.json();
  if (payload.chart?.error) throw new Error(payload.chart.error.description || `Yahoo chart error for ${ticker}`);
  const result = payload.chart?.result?.[0];
  if (!result?.timestamp?.length) throw new Error(`Yahoo returned no candles for ${ticker}`);
  const quote = result.indicators?.quote?.[0] || {};
  const buckets = new Map();
  for (let i = 0; i < result.timestamp.length; i++) {
    const open = quote.open?.[i], high = quote.high?.[i], low = quote.low?.[i], close = quote.close?.[i];
    if (![open, high, low, close].every(value => Number.isFinite(Number(value)))) continue;
    const time = result.timestamp[i] * 1000;
    const bucketTime = Math.floor(time / TIMEFRAME_MS) * TIMEFRAME_MS;
    let bucket = buckets.get(bucketTime);
    if (!bucket) {
      bucket = { time: bucketTime, open: Number(open), high: Number(high), low: Number(low), close: Number(close), volume: 0, count: 0 };
      buckets.set(bucketTime, bucket);
    }
    bucket.high = Math.max(bucket.high, Number(high));
    bucket.low = Math.min(bucket.low, Number(low));
    bucket.close = Number(close);
    bucket.volume += number(quote.volume?.[i]);
    bucket.count++;
  }
  const now = Date.now();
  const bars = [...buckets.values()]
    .filter(bar => bar.count >= 3 && bar.time + TIMEFRAME_MS <= now)
    .sort((a, b) => a.time - b.time)
    .slice(-DATA_LIMIT)
    .map(({ count, ...bar }) => bar);
  if (bars.length < 220) throw new Error(`Only ${bars.length} completed 4h candles available for ${name}`);
  const lastCloseTime = bars.at(-1).time + TIMEFRAME_MS;
  if (now - lastCloseTime > TIMEFRAME_MS * 1.5 && !(process.env.DRY_RUN === 'true' && process.env.ALLOW_STALE_FEED === 'true')) {
    throw new Error(`Latest completed 4h candle for ${name} is stale (${new Date(lastCloseTime).toISOString()})`);
  }
  return bars;
}

function makeLedgerRow(signal, symbol, bar) {
  const stamp = new Date(bar.time).toISOString();
  const side = signal.direction === 'BUY' ? 1 : -1;
  return {
    test_id: `${VERSION}|${symbol.name}|${stamp}`, version: VERSION, strategy: STRATEGY,
    symbol: symbol.name, timeframe: '4h', signal_time: stamp, signal_bar_time: stamp,
    direction: signal.direction === 'BUY' ? 'LONG (BUY)' : 'SHORT (SELL)', side: String(side),
    entry_type: signal.orderType, signal_price: signal.currentPrice.toFixed(8),
    planned_entry: signal.entry.toFixed(8), stop_loss: signal.stop.toFixed(8),
    target_price: signal.target.toFixed(8), expires_after_bars: signal.orderType === 'MARKET' ? '0' : '15',
    fill_time: '', fill_price: '', risk_price: '', mark_time: '', mark_price: '',
    unrealized_r: '', unrealized_return_pct: '', exit_time: '', exit_price: '', exit_reason: '',
    status: 'PENDING', bars_held: '0', gross_r: '', net_r: '', net_return_pct: '',
    spread_estimate: symbol.spread.toFixed(8), created_at: new Date().toISOString(),
  };
}

function resolveLedgerRow(row, bars) {
  const future = bars.filter(bar => bar.time > Date.parse(row.signal_bar_time));
  if (!future.length) return row;
  const result = { ...row };
  const side = Number(row.side), planned = Number(row.planned_entry), stop = Number(row.stop_loss);
  const target = Number(row.target_price), expiry = Math.max(1, Number(row.expires_after_bars) || 6);
  const spread = Number(row.spread_estimate), entryType = row.entry_type.toUpperCase();
  let fill = null, fillTime = '', fillBar = 0;
  for (let i = 0; i < future.length; i++) {
    const bar = future[i], age = i + 1, time = new Date(bar.time).toISOString();
    if (fill === null) {
      if (entryType === 'MARKET') fill = bar.open;
      else if (entryType === 'STOP' && age <= expiry && ((side === 1 && bar.high >= planned) || (side === -1 && bar.low <= planned))) {
        fill = (side === 1 && bar.open > planned) || (side === -1 && bar.open < planned) ? bar.open : planned;
      } else if (entryType !== 'STOP' && age <= expiry && bar.low <= planned && planned <= bar.high) {
        fill = (side === 1 && bar.open < planned) || (side === -1 && bar.open > planned) ? bar.open : planned;
      } else if (age > expiry) {
        return { ...result, status: 'EXPIRED', exit_reason: 'ORDER_EXPIRED', bars_held: String(age) };
      } else continue;
      if ((side === 1 && fill <= stop) || (side === -1 && fill >= stop)) {
        return { ...result, status: 'INVALID', exit_reason: 'GAP_PAST_STOP', fill_time: time, fill_price: fill.toFixed(8), bars_held: String(age) };
      }
      const risk = Math.abs(fill - stop);
      if (!(risk > 0)) return { ...result, status: 'INVALID', exit_reason: 'ZERO_RISK', bars_held: String(age) };
      fillTime = time; fillBar = age;
      result.status = 'OPEN'; result.fill_time = fillTime; result.fill_price = fill.toFixed(8);
      result.risk_price = risk.toFixed(8); result.target_price = target.toFixed(8);
    }
    const held = fill === null ? 0 : age - fillBar + 1;
    let exitPrice = null, exitReason = '';
    if (side === 1 && bar.open <= stop) [exitPrice, exitReason] = [bar.open, 'GAP_STOP'];
    else if (side === -1 && bar.open >= stop) [exitPrice, exitReason] = [bar.open, 'GAP_STOP'];
    else if (side === 1 && bar.open >= target) [exitPrice, exitReason] = [bar.open, 'GAP_TARGET'];
    else if (side === -1 && bar.open <= target) [exitPrice, exitReason] = [bar.open, 'GAP_TARGET'];
    else if (side === 1 && bar.low <= stop) [exitPrice, exitReason] = [stop, 'STOP'];
    else if (side === -1 && bar.high >= stop) [exitPrice, exitReason] = [stop, 'STOP'];
    else if (side === 1 && bar.high >= target) [exitPrice, exitReason] = [target, 'TARGET'];
    else if (side === -1 && bar.low <= target) [exitPrice, exitReason] = [target, 'TARGET'];
    else if (age - fillBar >= MAX_HOLD_BARS) [exitPrice, exitReason] = [bar.close, 'TIME'];
    if (exitPrice !== null) {
      const risk = Math.abs(fill - stop), grossR = side * (exitPrice - fill) / risk;
      const costs = spread + 2 * COMMISSION_PER_SIDE * fill;
      const netR = (side * (exitPrice - fill) - costs) / risk;
      return { ...result, status: 'CLOSED', fill_time: fillTime, fill_price: fill.toFixed(8), risk_price: risk.toFixed(8),
        exit_time: time, exit_price: exitPrice.toFixed(8), exit_reason: exitReason, bars_held: String(held),
        gross_r: grossR.toFixed(6), net_r: netR.toFixed(6), net_return_pct: (netR * RISK_PERCENT).toFixed(6) };
    }
    result.status = 'OPEN'; result.bars_held = String(held);
  }
  if (result.status === 'OPEN' && fill !== null) {
    const last = future.at(-1), risk = Math.abs(fill - stop), cost = spread + 2 * COMMISSION_PER_SIDE * fill;
    const unrealizedR = (side * (last.close - fill) - cost) / risk;
    result.mark_time = new Date(last.time).toISOString(); result.mark_price = last.close.toFixed(8);
    result.unrealized_r = unrealizedR.toFixed(6); result.unrealized_return_pct = (unrealizedR * RISK_PERCENT).toFixed(6);
  }
  return result;
}

function escapeHtml(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

async function sendTelegram(signal, symbol) {
  const token = process.env.TELEGRAM_BOT_TOKEN, chatId = process.env.TELEGRAM_CHAT_ID;
  const targets = signal.targets || [];
  const tp1 = targets[0]?.price ?? signal.target, tp2 = signal.target;
  const typeLabel = signal.orderType === 'MARKET' ? 'Market reference' : `${signal.orderType} order (expires after 15 completed bars)`;
  const lines = [
    '<b>4H RESEARCH SIGNAL</b>',
    `Asset: <code>${escapeHtml(symbol.name)}</code>`,
    `Direction: <b>${signal.direction}</b>`,
    `Entry type: ${typeLabel}`,
    `Current price: <code>${signal.currentPrice}</code>`,
    `Planned entry: <code>${signal.entry}</code>`,
    `Confluence score: <code>${Math.round(signal.score)}</code>`,
    `Pattern: <code>${escapeHtml(signal.pattern?.type || 'Chart pattern')}</code>`,
    `Stop loss: <code>${signal.stop}</code>`,
    `Target 1: <code>${tp1}</code>`,
    `Primary target: <code>${tp2}</code>`,
    `Reward/risk: <code>${Number(signal.rr).toFixed(2)}R</code>`,
    `Candle time: <code>${new Date(signal.time).toISOString()}</code>`,
    '<i>Research signal only. Orders are not placed automatically.</i>',
  ];
  const message = lines.join('\n');
  if (!token || !chatId || process.env.DRY_RUN === 'true') {
    if (process.env.REQUIRE_TELEGRAM === 'true' && (!token || !chatId)) {
      throw new Error('TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are required for scheduled signal delivery.');
    }
    console.log('\n' + message.replaceAll(/<[^>]*>/g, ''));
    return true;
  }
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: message, parse_mode: 'HTML', disable_web_page_preview: true }),
    signal: AbortSignal.timeout(15000),
  });
  const payload = await response.json();
  if (!response.ok || !payload.ok) throw new Error(`Telegram sendMessage failed: ${payload.description || response.status}`);
  return true;
}

async function main() {
  if (process.env.REQUIRE_TELEGRAM === 'true' && (!process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_CHAT_ID)) {
    throw new Error('TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are required for scheduled signal delivery.');
  }
  const ledger = loadLedger();
  let successfulFeeds = 0, changed = false;
  const symbolErrors = [];
  for (const symbol of SYMBOLS) {
    try {
      const bars = await fetchCandles(symbol);
      successfulFeeds++;
      for (let i = 0; i < ledger.length; i++) {
        const row = ledger[i];
        if (row.symbol === symbol.name && ['PENDING', 'OPEN'].includes(row.status)) {
          const updated = resolveLedgerRow(row, bars);
          if (JSON.stringify(updated) !== JSON.stringify(row)) { ledger[i] = updated; changed = true; }
        }
      }
      const signal = pipeline(bars.slice(-DATA_LIMIT), symbol.pip);
      if (!signal) { console.log(`${symbol.name}: no actionable setup.`); continue; }
      const row = makeLedgerRow(signal, symbol, bars.at(-1));
      if (ledger.some(existing => existing.test_id === row.test_id)) {
        console.log(`${symbol.name}: signal for this candle already recorded.`);
        continue;
      }
      await sendTelegram(signal, symbol);
      if (process.env.DRY_RUN !== 'true') { ledger.push(row); changed = true; }
      console.log(`${symbol.name}: ${process.env.DRY_RUN === 'true' ? 'dry-run signal' : 'sent signal'} ${signal.direction} ${signal.orderType}, score ${Math.round(signal.score)}, RR ${Number(signal.rr).toFixed(2)}.`);
    } catch (error) {
      const detail = `${symbol.name}: ${error.message}`;
      symbolErrors.push(detail);
      console.error(detail);
    }
  }
  if (changed && process.env.DRY_RUN !== 'true') writeLedger(ledger);
  if (!successfulFeeds) throw new Error('Yahoo returned no usable market data; no signal cycle completed.');
  if (symbolErrors.length) throw new Error(`Signal cycle had ${symbolErrors.length} symbol error(s): ${symbolErrors.join(' | ')}`);
}

main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
