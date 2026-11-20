import fs from 'node:fs';

// Exploratory H4 screen. Rules are frozen here so frequencies and returns are
// measured with identical execution/cost assumptions for each candidate.
const assets = {
  EURUSD: { file: 'data/EURUSD_4h.csv', spread: 0.00012 },
  GBPUSD: { file: 'data/GBPUSD_4h.csv', spread: 0.00018 },
  USDJPY: { file: 'data/USDJPY_4h.csv', spread: 0.012 },
  XAUUSD: { file: 'data/XAUUSD_4h.csv', spread: 0.30 },
  AUDUSD: { file: 'data/research_universe/AUDUSD_4h.csv', spread: 0.00015 },
  NZDUSD: { file: 'data/research_universe/NZDUSD_4h.csv', spread: 0.00018 },
  USDCAD: { file: 'data/research_universe/USDCAD_4h.csv', spread: 0.00018 },
  USDCHF: { file: 'data/research_universe/USDCHF_4h.csv', spread: 0.00015 },
  EURJPY: { file: 'data/research_universe/EURJPY_4h.csv', spread: 0.020 },
  EURGBP: { file: 'data/research_universe/EURGBP_4h.csv', spread: 0.00015 },
  GBPJPY: { file: 'data/research_universe/GBPJPY_4h.csv', spread: 0.030 },
  AUDJPY: { file: 'data/research_universe/AUDJPY_4h.csv', spread: 0.020 },
  EURAUD: { file: 'data/research_universe/EURAUD_4h.csv', spread: 0.00025 },
  XAGUSD: { file: 'data/research_universe/XAGUSD_4h.csv', spread: 0.050 },
};
const split = {
  development: [Date.UTC(2010, 0, 1), Date.UTC(2017, 11, 31, 23, 59)],
  validation: [Date.UTC(2018, 0, 1), Date.UTC(2021, 11, 31, 23, 59)],
  holdout: [Date.UTC(2022, 0, 1), Date.UTC(2026, 4, 28, 23, 59)],
};
const candidates = [
  ...[8, 12, 20, 32].flatMap(n => [
    { name: `DONCHIAN_${n}`, kind: 'breakout', n, trend: false },
    { name: `DONCHIAN_${n}_EMA_FILTER`, kind: 'breakout', n, trend: true },
  ]),
  ...[20, 40].flatMap(n => [
    { name: `SWEEP_${n}`, kind: 'sweep', n, trend: false },
    { name: `SWEEP_${n}_EMA_FILTER`, kind: 'sweep', n, trend: true },
  ]),
  ...[1.5, 2].flatMap(stopAtr => [1.5, 2, 3].map(targetR => ({
    name: `PULLBACK_${stopAtr}ATR_${targetR}R`, kind: 'pullback', stopAtr, targetR,
  }))),
];

function readCsv(file) {
  const rows = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const col = Object.fromEntries(rows.shift().split(',').map((x, i) => [x, i]));
  return rows.map(row => {
    const v = row.split(',');
    return { time: Date.parse(v[col.datetime]), open: +v[col.open], high: +v[col.high],
      low: +v[col.low], close: +v[col.close], volume: +v[col.volume] };
  }).filter(b => Number.isFinite(b.time) && [b.open,b.high,b.low,b.close].every(Number.isFinite));
}
function indicators(bars) {
  const n = bars.length, atr = Array(n).fill(NaN), ema20 = Array(n), ema100 = Array(n);
  let e20 = bars[0].close, e100 = bars[0].close;
  for (let i = 0; i < n; i++) {
    if (i) {
      e20 += (2 / 21) * (bars[i].close - e20);
      e100 += (2 / 101) * (bars[i].close - e100);
    }
    ema20[i] = e20; ema100[i] = e100;
    if (i >= 14) {
      let sum = 0;
      for (let j = i - 13; j <= i; j++) {
        const prev = bars[j - 1].close;
        sum += Math.max(bars[j].high - bars[j].low, Math.abs(bars[j].high - prev), Math.abs(bars[j].low - prev));
      }
      atr[i] = sum / 14;
    }
  }
  return { atr, ema20, ema100 };
}
function signalAt(bars, ind, i, c) {
  const b = bars[i], atr = ind.atr[i];
  if (!(atr > 0) || i < 110) return 0;
  const trend = ind.ema20[i] > ind.ema100[i] ? 1 : ind.ema20[i] < ind.ema100[i] ? -1 : 0;
  if (c.kind === 'breakout') {
    const prior = bars.slice(i - c.n, i);
    const side = b.close > Math.max(...prior.map(x => x.high)) ? 1 : b.close < Math.min(...prior.map(x => x.low)) ? -1 : 0;
    return side && (!c.trend || side === trend) ? side : 0;
  }
  if (c.kind === 'sweep') {
    const prior = bars.slice(i - c.n, i);
    const high = Math.max(...prior.map(x => x.high)), low = Math.min(...prior.map(x => x.low));
    const side = b.high > high + 0.05 * atr && b.close < high ? -1
      : b.low < low - 0.05 * atr && b.close > low ? 1 : 0;
    return side && (!c.trend || side === trend) ? side : 0;
  }
  if (c.kind === 'pullback') {
    const p = bars[i - 1], above = trend === 1 && p.close < ind.ema20[i - 1] && b.close > ind.ema20[i];
    const below = trend === -1 && p.close > ind.ema20[i - 1] && b.close < ind.ema20[i];
    const bullish = b.close > b.open, bearish = b.close < b.open;
    return (above && bullish) ? 1 : (below && bearish) ? -1 : 0;
  }
  return 0;
}
function backtest(bars, ind, candidate, spread, start, end) {
  const selected = [];
  let periodEndIndex = -1;
  for (let i = 110; i < bars.length - 1; i++) {
    if (bars[i].time <= end) periodEndIndex = i;
    if (bars[i].time >= start && bars[i].time <= end) {
      const side = signalAt(bars, ind, i, candidate);
      if (side) selected.push({ i, side, atr: ind.atr[i] });
    }
  }
  const times = bars.filter(b => b.time >= start && b.time <= end).map(b => b.time);
  const years = Math.max(1 / 52, (times.at(-1) - times[0]) / (365.25 * 86400_000));
  const weeks = years * 52.1775;
  const trades = [];
  let nextFree = 0;
  for (const s of selected) {
    const i = s.i + 1;
    if (i < nextFree || i > periodEndIndex) continue;
    const entry = bars[i].open;
    const stopAtr = candidate.stopAtr ?? 1.5;
    const stopDistance = s.atr * stopAtr;
    const stop = entry - s.side * stopDistance;
    const target = entry + s.side * stopDistance * (candidate.targetR ?? 2);
    let exit = bars[Math.min(periodEndIndex, i + 30)].close, exitIndex = Math.min(periodEndIndex, i + 30);
    for (let j = i; j <= Math.min(periodEndIndex, i + 30); j++) {
      const bar = bars[j];
      let hit = null;
      if (s.side === 1 && bar.open <= stop) hit = bar.open;
      else if (s.side === -1 && bar.open >= stop) hit = bar.open;
      else if (s.side === 1 && bar.open >= target) hit = bar.open;
      else if (s.side === -1 && bar.open <= target) hit = bar.open;
      else if (s.side === 1 && bar.low <= stop) hit = stop;
      else if (s.side === -1 && bar.high >= stop) hit = stop;
      else if (s.side === 1 && bar.high >= target) hit = target;
      else if (s.side === -1 && bar.low <= target) hit = target;
      if (hit !== null) { exit = hit; exitIndex = j; break; }
    }
    const grossR = s.side * (exit - entry) / stopDistance;
    // Round-trip spread plus a conservative 7bp commission on notional.
    const costR = (spread / Math.abs(entry) + 0.00007) / (stopDistance / Math.abs(entry));
    trades.push({ r: grossR - costR, signalIndex: s.i, exitIndex });
    nextFree = exitIndex + 1;
  }
  const wins = trades.filter(t => t.r > 0), losses = trades.filter(t => t.r < 0);
  const gp = wins.reduce((s, t) => s + t.r, 0), gl = -losses.reduce((s, t) => s + t.r, 0);
  let curve = 0, peak = 0, maxDd = 0;
  for (const t of trades) { curve += t.r; peak = Math.max(peak, curve); maxDd = Math.max(maxDd, peak - curve); }
  return { setups: selected.length, trades: trades.length, setupsPerWeek: selected.length / weeks,
    tradesPerWeek: trades.length / weeks, expectancyR: trades.length ? trades.reduce((s,t)=>s+t.r,0)/trades.length : 0,
    pf: gl ? gp / gl : gp ? Infinity : 0, winRate: trades.length ? wins.length / trades.length : 0,
    grossWinR: gp, grossLossR: gl, netR: trades.reduce((s,t)=>s+t.r,0), netPctAt0_5Risk: trades.reduce((s,t)=>s+t.r,0)*0.5,
    maxDdR: maxDd, weeks };
}

const all = {};
for (const [symbol, meta] of Object.entries(assets)) {
  const bars = readCsv(meta.file), ind = indicators(bars); all[symbol] = {};
  for (const c of candidates) {
    all[symbol][c.name] = {};
    for (const [period, [start, end]] of Object.entries(split))
      all[symbol][c.name][period] = backtest(bars, ind, c, meta.spread, start, end);
  }
}
const summary = {};
for (const c of candidates) {
  summary[c.name] = {};
  for (const period of Object.keys(split)) {
    const rows = Object.values(all).map(x => x[c.name][period]);
    const totalWeeks = rows[0].weeks;
    const setups = rows.reduce((s,x)=>s+x.setups,0), trades = rows.reduce((s,x)=>s+x.trades,0);
    const netR = rows.reduce((s,x)=>s+x.netR,0);
    const grossWinR = rows.reduce((s,x)=>s+x.grossWinR,0), grossLossR = rows.reduce((s,x)=>s+x.grossLossR,0);
    const positiveSymbols = rows.filter(x=>x.netR>0).length;
    summary[c.name][period] = { symbols: rows.length, positiveSymbols, setups, trades, setupsPerWeek: setups / totalWeeks, tradesPerWeek: trades / totalWeeks,
      avgExpectancyR: trades ? netR / trades : 0, netR, avgNetPctAt0_5Risk: rows.reduce((s,x)=>s+x.netPctAt0_5Risk,0)/rows.length,
      pf: grossLossR ? grossWinR / grossLossR : grossWinR ? Infinity : 0,
      avgWinRate: rows.reduce((s,x)=>s+x.winRate,0)/rows.length,
      summedMaxDdR: rows.reduce((s,x)=>s+x.maxDdR,0) };
  }
}
const output = { note: 'Exploratory only; fixed assumptions, 4 instruments; CSV ends 2026-05-28. Results do not establish a tradable edge.', candidates, summary, bySymbol: all };
fs.writeFileSync('quant_frequency_screen_results.json', JSON.stringify(output, null, 2));
for (const [name, data] of Object.entries(summary)) {
  const v = data.validation, h = data.holdout;
  console.log(`${name.padEnd(28)} val ${v.tradesPerWeek.toFixed(2)}/wk exp ${v.avgExpectancyR.toFixed(3)}R PF ${v.pf.toFixed(2)} net ${v.netR.toFixed(1)}R (${v.positiveSymbols}/${v.symbols} +); hold ${h.tradesPerWeek.toFixed(2)}/wk exp ${h.avgExpectancyR.toFixed(3)}R PF ${h.pf.toFixed(2)} net ${h.netR.toFixed(1)}R (${h.positiveSymbols}/${h.symbols} +)`);
}
