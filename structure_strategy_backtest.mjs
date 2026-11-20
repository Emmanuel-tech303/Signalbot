import fs from 'node:fs';

const assets = {
  EURUSD: { file: 'data/EURUSD_4h.csv', yahoo: 'EURUSD=X', spread: 0.00012 },
  GBPUSD: { file: 'data/GBPUSD_4h.csv', yahoo: 'GBPUSD=X', spread: 0.00018 },
  USDJPY: { file: 'data/USDJPY_4h.csv', yahoo: 'JPY=X', spread: 0.012 },
  XAUUSD: { file: 'data/XAUUSD_4h.csv', yahoo: 'GC=F', spread: 0.30 },
};
const yahooMode = process.argv.includes('--yahoo');
const wideMode = process.argv.includes('--wide-universe');
const assetUniverse = wideMode ? {
  ...assets,
  AUDUSD: { file: 'data/research_universe/AUDUSD_4h.csv', yahoo: 'AUDUSD=X', spread: 0.00015 },
  NZDUSD: { file: 'data/research_universe/NZDUSD_4h.csv', yahoo: 'NZDUSD=X', spread: 0.00018 },
  USDCAD: { file: 'data/research_universe/USDCAD_4h.csv', yahoo: 'CAD=X', spread: 0.00018 },
  USDCHF: { file: 'data/research_universe/USDCHF_4h.csv', yahoo: 'CHF=X', spread: 0.00015 },
  EURJPY: { file: 'data/research_universe/EURJPY_4h.csv', yahoo: 'EURJPY=X', spread: 0.020 },
  EURGBP: { file: 'data/research_universe/EURGBP_4h.csv', yahoo: 'EURGBP=X', spread: 0.00015 },
  GBPJPY: { file: 'data/research_universe/GBPJPY_4h.csv', yahoo: 'GBPJPY=X', spread: 0.030 },
  AUDJPY: { file: 'data/research_universe/AUDJPY_4h.csv', yahoo: 'AUDJPY=X', spread: 0.020 },
  EURAUD: { file: 'data/research_universe/EURAUD_4h.csv', yahoo: 'EURAUD=X', spread: 0.00025 },
  XAGUSD: { file: 'data/research_universe/XAGUSD_4h.csv', yahoo: 'SI=F', spread: 0.050 },
} : assets;
const rules = { startEquity: 100000, target: 0.10, dailyLoss: 0.05, totalLoss: 0.10, risk: 0.005, maxLeverage: 5, stopBufferATR: 0.20, stopATRCap: 4, rewardRisk: 2, orderExpiryBars: 6, maxHoldBars: 30 };
const periods = {
  development: [Date.UTC(2010, 0, 1), Date.UTC(2017, 11, 31, 23, 59)],
  validation: [Date.UTC(2018, 0, 1), Date.UTC(2021, 11, 31, 23, 59)],
  holdout: [Date.UTC(2022, 0, 1), Date.UTC(2026, 11, 31, 23, 59)],
};
function signalConfluenceScore(f) {
  const side = f.sweep;
  if (!side) return 0;
  let score = 0;
  if (f.trend === side) score += 20;
  if (f.premiumDiscountSide === side) score += 15;
  if (f.sr === side) score += 15;
  if (f.fvg === side) score += 15;
  if (f.ob === side) score += 15;
  if (f.structureBreak === side && f.displacement) score += 15;
  if (f.volume) score += 8;
  if (f.volumeBuild) score += 8;
  if (f.trendline === side) score += 10;
  return Math.min(100, score);
}
const candidates = {
  SR_NISON: f => f.sr && f.candle === f.sr,
  SR_SWEEP: f => f.sr && f.sweep === f.sr,
  OB_NISON: f => f.ob && f.candle === f.ob,
  FVG_NISON: f => f.fvg && f.candle === f.fvg,
  SWEEP_NISON: f => f.sweep && f.candle === f.sweep,
  TRENDLINE_NISON: f => f.trendline && f.candle === f.trendline,
  VOLUME_SWEEP_NISON: f => f.sweep && f.candle === f.sweep && f.volume,
  VOLUME_BUILD_SWEEP_NISON: f => f.sweep && f.candle === f.sweep && f.volumeBuild,
  CONF_3: f => f.sweep && f.candle === f.sweep && (f.sr === f.sweep || f.ob === f.sweep || f.fvg === f.sweep),
  CONF_4: f => f.sweep && f.candle === f.sweep && [f.sr, f.ob, f.fvg, f.trendline].filter(x => x === f.sweep).length >= 2,
  CONF_5: f => f.sweep && f.candle === f.sweep && f.sr === f.sweep && f.ob === f.sweep && f.fvg === f.sweep,
  FULL_FILTERED: f => f.sweep && f.candle === f.sweep && f.sr === f.sweep && f.ob === f.sweep && f.fvg === f.sweep && f.trendline === f.sweep && f.volume && f.volumeBuild,
  SMC_BOS_FVG: f => f.fvg && f.fvg === f.recentStructureSide,
  SMC_BOS_OB: f => f.ob && f.ob === f.recentStructureSide,
  SMC_SWEEP_CHOCH_FVG: f => f.fvg && f.structureBreak === f.fvg && f.recentSweepSide === f.fvg && f.recentSweepAge <= 8,
  SMC_SWEEP_CHOCH_OB: f => f.ob && f.structureBreak === f.ob && f.recentSweepSide === f.ob && f.recentSweepAge <= 8,
  SMC_PD_ARRAY: f => (f.fvg === f.recentStructureSide || f.ob === f.recentStructureSide) && f.premiumDiscountSide === f.recentStructureSide,
  SMC_DISP_BOS_FVG: f => f.fvg && f.fvg === f.recentStructureSide && f.recentStructureDisplacement,
  SMC_SWEEP_MSS_DISP_FVG: f => f.fvg && f.structureBreak === f.fvg && f.displacement && f.recentSweepSide === f.fvg && f.recentSweepAge <= 8,
  HYBRID_ICT_SMC: f => f.sweep && f.candle === f.sweep && (f.sr === f.sweep || f.ob === f.sweep || f.fvg === f.sweep) && f.recentStructureSide === f.sweep && f.premiumDiscountSide === f.sweep,
  HYBRID_CONF3_BOS: f => f.sweep && f.candle === f.sweep && (f.sr === f.sweep || f.ob === f.sweep || f.fvg === f.sweep) && f.structureBreak === f.sweep,
  HYBRID_CONF3_DISP_BOS: f => f.sweep && f.candle === f.sweep && (f.sr === f.sweep || f.ob === f.sweep || f.fvg === f.sweep) && f.structureBreak === f.sweep && f.displacement,
  HYBRID_CONF3_TREND: f => f.sweep && f.candle === f.sweep && (f.sr === f.sweep || f.ob === f.sweep || f.fvg === f.sweep) && f.trend === f.sweep,
  SCORE_SWEEP_NISON_40: f => f.sweep && f.candle === f.sweep && signalConfluenceScore(f) >= 40,
  SCORE_SWEEP_NISON_50: f => f.sweep && f.candle === f.sweep && signalConfluenceScore(f) >= 50,
  SCORE_SWEEP_NISON_60: f => f.sweep && f.candle === f.sweep && signalConfluenceScore(f) >= 60,
  SCORE_SWEEP_NISON_70: f => f.sweep && f.candle === f.sweep && signalConfluenceScore(f) >= 70,
};

function loadCsv(file) {
  const lines = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const ix = Object.fromEntries(lines.shift().split(',').map((x, i) => [x, i]));
  return lines.map(line => {
    const v = line.split(',');
    return { time: Date.parse(v[ix.datetime]), open: +v[ix.open], high: +v[ix.high], low: +v[ix.low], close: +v[ix.close], volume: +v[ix.volume] };
  });
}
async function loadYahooBars(ticker) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=730d&interval=1h&events=history`;
  const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!response.ok) throw new Error(`Yahoo ${ticker} returned HTTP ${response.status}`);
  const json = await response.json();
  const chart = json.chart;
  if (chart?.error) throw new Error(`Yahoo ${ticker}: ${chart.error.description}`);
  const result = chart?.result?.[0];
  if (!result?.timestamp?.length) throw new Error(`Yahoo returned no history for ${ticker}`);
  const q = result.indicators.quote[0];
  const bins = new Map();
  for (let i = 0; i < result.timestamp.length; i++) {
    if ([q.open[i], q.high[i], q.low[i], q.close[i]].some(x => x == null)) continue;
    const ts = result.timestamp[i] * 1000;
    const bucket = Math.floor(ts / (4 * 3600_000)) * (4 * 3600_000);
    let b = bins.get(bucket);
    if (!b) { b = { time: bucket, open: q.open[i], high: q.high[i], low: q.low[i], close: q.close[i], volume: 0, count: 0 }; bins.set(bucket, b); }
    b.high = Math.max(b.high, q.high[i]); b.low = Math.min(b.low, q.low[i]);
    b.close = q.close[i]; b.volume += q.volume[i] || 0; b.count++;
  }
  const bars = [...bins.values()].filter(b => b.count >= 3 && b.time + 4 * 3600_000 <= Date.now()).sort((a, b) => a.time - b.time);
  fs.mkdirSync('data/yahoo', { recursive: true });
  fs.writeFileSync(`data/yahoo/${ticker.replace(/[^A-Za-z0-9]/g, '_')}_4h.csv`,
    ['datetime,open,high,low,close,volume', ...bars.map(b => [new Date(b.time).toISOString(), b.open, b.high, b.low, b.close, b.volume].join(','))].join('\n') + '\n');
  return bars;
}
function rollingMean(values, end, n) { let s = 0; for (let i = end - n + 1; i <= end; i++) s += values[i]; return s / n; }
function atrAt(bars, i, n = 14) {
  if (i < n) return NaN;
  let sum = 0;
  for (let j = i - n + 1; j <= i; j++) {
    const p = bars[j - 1].close;
    sum += Math.max(bars[j].high - bars[j].low, Math.abs(bars[j].high - p), Math.abs(bars[j].low - p));
  }
  return sum / n;
}
function maxHigh(bars, a, z) { let m = -Infinity; for (let i = a; i <= z; i++) m = Math.max(m, bars[i].high); return m; }
function minLow(bars, a, z) { let m = Infinity; for (let i = a; i <= z; i++) m = Math.min(m, bars[i].low); return m; }

function candlePattern(bars, i) {
  if (i < 2) return { side: 0, name: '' };
  const b = bars[i], p = bars[i - 1], p2 = bars[i - 2];
  const range = b.high - b.low, body = Math.abs(b.close - b.open);
  if (range <= 0) return { side: 0, name: '' };
  const upper = b.high - Math.max(b.open, b.close), lower = Math.min(b.open, b.close) - b.low;
  if (p.close < p.open && b.close > b.open && b.open <= p.close && b.close >= p.open && body > Math.abs(p.close - p.open)) return { side: 1, name: 'Bullish Engulfing' };
  if (p.close > p.open && b.close < b.open && b.open >= p.close && b.close <= p.open && body > Math.abs(p.close - p.open)) return { side: -1, name: 'Bearish Engulfing' };
  if (body / range <= 0.10 && lower >= 0.60 * range && upper <= 0.10 * range) return { side: 1, name: 'Dragonfly Doji' };
  if (body / range <= 0.10 && upper >= 0.60 * range && lower <= 0.10 * range) return { side: -1, name: 'Gravestone Doji' };
  if (body / range <= 0.10) return { side: 0, name: 'Doji' };
  if (body / range <= 0.30 && lower >= 2 * Math.max(body, 1e-12) && upper <= 0.5 * Math.max(body, 1e-12) && b.close >= b.low + range * 0.65) return { side: 1, name: 'Hammer' };
  if (body / range <= 0.30 && upper >= 2 * Math.max(body, 1e-12) && lower <= 0.5 * Math.max(body, 1e-12) && b.close <= b.low + range * 0.35) return { side: -1, name: 'Shooting Star' };
  const body2 = Math.abs(p2.close - p2.open), body1 = Math.abs(p.close - p.open);
  if (p2.close < p2.open && body1 < body2 * 0.4 && b.close > b.open && b.close > (p2.open + p2.close) / 2) return { side: 1, name: 'Morning Star' };
  if (p2.close > p2.open && body1 < body2 * 0.4 && b.close < b.open && b.close < (p2.open + p2.close) / 2) return { side: -1, name: 'Evening Star' };
  return { side: 0, name: '' };
}

function buildSetups(bars) {
  const features = Array(bars.length).fill(null), setups = Array(bars.length).fill(null);
  const pivots = [], fvgs = [], obs = [], lows = [], highs = [];
  const volumes = bars.map(x => x.volume);
  let emaFast = bars[0].close, emaSlow = bars[0].close, lastVolMean = NaN;
  const aFast = 2 / 21, aSlow = 2 / 101;
  for (let i = 0; i < bars.length; i++) {
    emaFast = i ? bars[i].close * aFast + emaFast * (1 - aFast) : bars[i].close;
    emaSlow = i ? bars[i].close * aSlow + emaSlow * (1 - aSlow) : bars[i].close;
    const atr = atrAt(bars, i), b = bars[i];
    if (!Number.isFinite(atr) || i < 30) continue;

    // A swing is unavailable until all three right-side bars have closed.
    const pivotIndex = i - 3;
    if (pivotIndex >= 3) {
      const ph = bars[pivotIndex].high, pl = bars[pivotIndex].low;
      if (ph >= maxHigh(bars, pivotIndex - 3, pivotIndex + 3)) highs.push({ price: ph, pivot: pivotIndex, known: i, kind: 'R' });
      if (pl <= minLow(bars, pivotIndex - 3, pivotIndex + 3)) lows.push({ price: pl, pivot: pivotIndex, known: i, kind: 'S' });
    }
    // FVG is a three-candle gap, known only after the third candle closes.
    if (i >= 2 && b.low > bars[i - 2].high) fvgs.push({ side: 1, lo: bars[i - 2].high, hi: b.low, born: i });
    if (i >= 2 && b.high < bars[i - 2].low) fvgs.push({ side: -1, lo: b.high, hi: bars[i - 2].low, born: i });
    // OB: prior opposite candle before a >=1.5 ATR displacement closing through a 10-bar extreme.
    if (i >= 12) {
      const prev = bars[i - 1], body = Math.abs(b.close - b.open), priorHigh = maxHigh(bars, i - 11, i - 1), priorLow = minLow(bars, i - 11, i - 1);
      if (prev.close < prev.open && b.close > b.open && body >= 1.5 * atr && b.close > priorHigh)
        obs.push({ side: 1, lo: prev.low, hi: prev.high, born: i });
      if (prev.close > prev.open && b.close < b.open && body >= 1.5 * atr && b.close < priorLow)
        obs.push({ side: -1, lo: prev.low, hi: prev.high, born: i });
    }
    const activePivots = [...lows, ...highs].filter(z => z.known <= i && i - z.pivot <= 100 && Math.abs(b.close - z.price) <= 3 * atr);
    const srLevels = activePivots.filter(z => b.low <= z.price + 0.15 * atr && b.high >= z.price - 0.15 * atr);
    let sr = 0, srLevel = null;
    for (const z of srLevels) {
      if (z.kind === 'S' && (!sr || Math.abs(z.price - b.close) < Math.abs(srLevel - b.close))) { sr = 1; srLevel = z.price; }
      if (z.kind === 'R' && (!sr || Math.abs(z.price - b.close) < Math.abs(srLevel - b.close))) { sr = -1; srLevel = z.price; }
    }
    let sweep = 0, sweepLevel = null;
    for (const z of activePivots) {
      const buffer = 0.05 * atr;
      if (z.kind === 'S' && b.low < z.price - buffer && b.close > z.price) { sweep = 1; sweepLevel = z.price; }
      if (z.kind === 'R' && b.high > z.price + buffer && b.close < z.price) { sweep = -1; sweepLevel = z.price; }
    }
    const activeZones = (zones, type) => {
      const touched = zones.filter(z => z.born < i && i - z.born <= 100 && !z.used &&
        !(z.side === 1 ? b.close < z.lo : b.close > z.hi) &&
        (type !== 'FVG' || (z.side === 1 ? b.low > z.lo : b.high < z.hi)) &&
        b.low <= z.hi && b.high >= z.lo);
      // Treat the first OB touch as its mitigation; no repeated entries from a consumed block.
      if (type === 'OB') touched.forEach(z => { z.used = true; });
      return touched.map(z => ({ ...z, type }));
    };
    const fvgZones = activeZones(fvgs, 'FVG'), obZones = activeZones(obs, 'OB');
    let fvg = 0, fvgZone = null, ob = 0, obZone = null;
    for (const z of fvgZones) if (!fvg || Math.abs(z.hi - z.lo) < Math.abs(fvgZone.hi - fvgZone.lo)) { fvg = z.side; fvgZone = z; }
    for (const z of obZones) if (!ob || Math.abs(z.hi - z.lo) < Math.abs(obZone.hi - obZone.lo)) { ob = z.side; obZone = z; }
    const candle = candlePattern(bars, i);
    const volMean = rollingMean(volumes, i - 1, 20);
    const volume = b.volume > volMean * 1.2 ? 1 : 0;
    const volumeBuild = rollingMean(volumes, i, 3) > volMean * 1.2 ? 1 : 0;
    const trend = emaFast > emaSlow ? 1 : emaFast < emaSlow ? -1 : 0;
    const prevLows = lows.filter(z => z.known <= i && i - z.pivot <= 100).slice(-2);
    const prevHighs = highs.filter(z => z.known <= i && i - z.pivot <= 100).slice(-2);
    let trendline = 0, linePrice = null;
    if (prevLows.length === 2) {
      const [p1, p2] = prevLows;
      if (p2.price > p1.price && p2.pivot > p1.pivot) {
        linePrice = p2.price + (p2.price - p1.price) * (i - p2.pivot) / (p2.pivot - p1.pivot);
        if (b.low <= linePrice + 0.15 * atr && b.close > linePrice && trend === 1) trendline = 1;
      }
    }
    if (prevHighs.length === 2) {
      const [p1, p2] = prevHighs;
      if (p2.price < p1.price && p2.pivot > p1.pivot) {
        linePrice = p2.price + (p2.price - p1.price) * (i - p2.pivot) / (p2.pivot - p1.pivot);
        if (b.high >= linePrice - 0.15 * atr && b.close < linePrice && trend === -1) trendline = -1;
      }
    }
    const lastSwingHigh = highs.filter(z => z.known <= i && i - z.pivot <= 100).at(-1);
    const lastSwingLow = lows.filter(z => z.known <= i && i - z.pivot <= 100).at(-1);
    let structureBreak = 0;
    if (lastSwingHigh && b.close > lastSwingHigh.price) structureBreak = 1;
    else if (lastSwingLow && b.close < lastSwingLow.price) structureBreak = -1;
    const displacement = Math.abs(b.close - b.open) >= 1.5 * atr;
    let recentSweepSide = 0, recentSweepAge = Infinity, recentStructureSide = 0, recentStructureAge = Infinity, recentStructureDisplacement = false;
    for (let j = i - 1; j >= Math.max(0, i - 30); j--) {
      if (!recentSweepSide && features[j]?.sweep) { recentSweepSide = features[j].sweep; recentSweepAge = i - j; }
      if (!recentStructureSide && features[j]?.structureBreak) { recentStructureSide = features[j].structureBreak; recentStructureAge = i - j; recentStructureDisplacement = features[j].displacement; }
      if (recentSweepSide && recentStructureSide) break;
    }
    if (structureBreak) { recentStructureSide = structureBreak; recentStructureAge = 0; recentStructureDisplacement = displacement; }
    const rangeHi = maxHigh(bars, Math.max(0, i - 50), i - 1);
    const rangeLo = minLow(bars, Math.max(0, i - 50), i - 1);
    const eq = (rangeHi + rangeLo) / 2;
    const premiumDiscountSide = b.close <= eq ? 1 : -1;
    const f = { sr, srLevel, sweep, sweepLevel, fvg, fvgZone, ob, obZone, candle: candle.side, candleName: candle.name,
      trendline, trendlinePrice: linePrice, volume, volumeBuild, trend, atr, structureBreak,
      structureType: structureBreak ? (trend === structureBreak ? 'BOS' : 'MSS') : '', recentStructureSide,
      recentStructureAge, recentStructureDisplacement, recentSweepSide, recentSweepAge, premiumDiscountSide, displacement };
    features[i] = f;
    for (const [name, condition] of Object.entries(candidates)) {
      if (!condition(f)) continue;
      let side;
      if (name.startsWith('SMC_')) {
        if (name === 'SMC_PD_ARRAY') side = f.fvg === f.recentStructureSide ? f.fvg : f.ob;
        else side = name.includes('_OB') ? f.ob : f.fvg;
      } else if (['SR_NISON', 'OB_NISON', 'FVG_NISON', 'TRENDLINE_NISON'].includes(name)) side = f.candle;
      else side = f.sweep;
      let zone = null;
      const canUseOb = name.startsWith('OB_') || name.startsWith('CONF_') || name.startsWith('SMC_') || name.startsWith('HYBRID_') || name.startsWith('SCORE_') || name === 'FULL_FILTERED';
      const canUseFvg = name.startsWith('FVG_') || name.startsWith('CONF_') || name.startsWith('SMC_') || name.startsWith('HYBRID_') || name.startsWith('SCORE_') || name === 'FULL_FILTERED';
      const preferOb = name.includes('_OB') || name.startsWith('CONF_') || name.startsWith('HYBRID_') || name.startsWith('SCORE_');
      if (preferOb && canUseOb && f.obZone?.side === side) zone = f.obZone;
      if (!zone && canUseFvg && f.fvgZone?.side === side) zone = f.fvgZone;
      if (!zone && canUseOb && f.obZone?.side === side) zone = f.obZone;
      let limit = zone ? (zone.lo + zone.hi) / 2 : (name.includes('SWEEP') ? (f.sweepLevel ?? f.srLevel ?? f.trendlinePrice) : (f.srLevel ?? f.trendlinePrice));
      if (!Number.isFinite(limit)) continue;
      if ((side === 1 && limit > b.close) || (side === -1 && limit < b.close)) continue;
      const zoneEdge = zone ? (side === 1 ? zone.lo : zone.hi) : limit;
      const stop = side === 1 ? Math.min(b.low, zoneEdge) - rules.stopBufferATR * atr : Math.max(b.high, zoneEdge) + rules.stopBufferATR * atr;
      const risk = Math.abs(limit - stop);
      if (!(risk > 0 && risk <= rules.stopATRCap * atr)) continue;
      setups[i] ??= {};
      const marketNow = Math.abs(b.close - limit) <= 0.10 * atr;
      const plannedEntry = marketNow ? b.close : limit;
      const plannedRisk = Math.abs(plannedEntry - stop);
      if (!(plannedRisk > 0 && plannedRisk <= rules.stopATRCap * atr)) continue;
      setups[i][name] = { side, limit, signalEntry: plannedEntry, entryType: marketNow ? 'MARKET' : 'LIMIT', stop,
        target: plannedEntry + side * rules.rewardRisk * plannedRisk, signalIndex: i, candle: f.candleName,
        score: [f.sr, f.fvg, f.ob, f.sweep, f.trendline].filter(x => x === side).length,
        volumeSpike: Boolean(f.volume), volumeBuild: Boolean(f.volumeBuild) };
    }
  }
  return { features, setups };
}

function backtest(bars, setups, candidate, spread, start, end, challengeMode = false, costMultiplier = 1) {
  const ids = [];
  for (let i = 0; i < bars.length; i++) if (bars[i].time >= start && bars[i].time <= end) ids.push(i);
  if (ids.length < 100) return null;
  let balance = rules.startEquity, equity = balance, peak = equity, dayStart = equity, maxDD = 0, maxDayDD = 0;
  let pos = null, pending = null, trades = 0, wins = 0, grossWin = 0, grossLoss = 0, firstBreach = null, targetTime = null, status = 'NO_TARGET';
  const halfSpreadRate = spread / 2 * costMultiplier;
  const comm = 0.000035 * costMultiplier;
  const fee = (lev, price) => lev * (halfSpreadRate / price + comm);
  const exitTrade = (price, reason, time) => {
    const before = pos.baseBalance;
    const pnl = pos.notionalEquity * pos.side * (price / pos.entry - 1) - pos.notionalEquity * fee(1, price);
    balance += pnl;
    const tradePnl = balance - before;
    trades++;
    if (tradePnl > 0) { wins++; grossWin += tradePnl; } else grossLoss += Math.abs(tradePnl);
    pos = null; equity = balance;
    return { reason, time };
  };
  for (let k = 1; k < ids.length; k++) {
    const i = ids[k], prevI = ids[k - 1], b = bars[i], prev = bars[prevI];
    if (new Date(b.time).toISOString().slice(0, 10) !== new Date(prev.time).toISOString().slice(0, 10)) dayStart = equity;
    if (pos) {
      let exitPrice = null, reason = '';
      if (pos.side === 1 && b.open <= pos.stop) { exitPrice = b.open; reason = 'GAP_STOP'; }
      else if (pos.side === -1 && b.open >= pos.stop) { exitPrice = b.open; reason = 'GAP_STOP'; }
      else if (pos.side === 1 && b.open >= pos.target) { exitPrice = b.open; reason = 'GAP_TARGET'; }
      else if (pos.side === -1 && b.open <= pos.target) { exitPrice = b.open; reason = 'GAP_TARGET'; }
      else if (pos.side === 1 && b.low <= pos.stop) { exitPrice = pos.stop; reason = 'STOP'; }
      else if (pos.side === -1 && b.high >= pos.stop) { exitPrice = pos.stop; reason = 'STOP'; }
      else if (pos.side === 1 && b.high >= pos.target) { exitPrice = pos.target; reason = 'TARGET'; }
      else if (pos.side === -1 && b.low <= pos.target) { exitPrice = pos.target; reason = 'TARGET'; }
      else if (i - pos.entryIndex >= rules.maxHoldBars) { exitPrice = b.close; reason = 'TIME'; }
      if (exitPrice !== null) exitTrade(exitPrice, reason, b.time);
      else {
        equity = balance + pos.notionalEquity * pos.side * (b.close / pos.entry - 1);
      }
    }
    if (!pos && pending) {
      const age = i - pending.signalIndex;
      if (age > rules.orderExpiryBars) pending = null;
      else if (b.low <= pending.limit && b.high >= pending.limit) {
        const entry = pending.side === 1 && b.open < pending.limit ? b.open : pending.side === -1 && b.open > pending.limit ? b.open : pending.limit;
        const invalid = (pending.side === 1 && entry <= pending.stop) || (pending.side === -1 && entry >= pending.stop);
        if (!invalid) {
          const dist = Math.abs(entry - pending.stop), lev = Math.min(rules.maxLeverage, rules.risk / (dist / entry));
          const base = balance, notional = base * lev;
          balance -= notional * fee(1, entry);
          pos = { ...pending, entry, lev, notionalEquity: notional, baseBalance: base, entryIndex: i };
          pending = null;
          // Conservative same-bar sequencing: if both brackets trade, stop is checked first.
          let exitPrice = null, reason = '';
          if (pos.side === 1 && b.low <= pos.stop) { exitPrice = pos.stop; reason = 'SAME_BAR_STOP'; }
          else if (pos.side === -1 && b.high >= pos.stop) { exitPrice = pos.stop; reason = 'SAME_BAR_STOP'; }
          else if (pos.side === 1 && b.high >= pos.target) { exitPrice = pos.target; reason = 'SAME_BAR_TARGET'; }
          else if (pos.side === -1 && b.low <= pos.target) { exitPrice = pos.target; reason = 'SAME_BAR_TARGET'; }
          if (exitPrice !== null) exitTrade(exitPrice, reason, b.time);
          else equity = balance + notional * pos.side * (b.close / entry - 1);
        }
      }
    }
    if (!pos && !pending && setups[prevI]?.[candidate]) {
      const setup = { ...setups[prevI][candidate] };
      if (setup.entryType === 'MARKET') {
        const entry = b.open;
        const invalid = (setup.side === 1 && entry <= setup.stop) || (setup.side === -1 && entry >= setup.stop);
        if (!invalid) {
          const dist = Math.abs(entry - setup.stop), lev = Math.min(rules.maxLeverage, rules.risk / (dist / entry));
          const base = balance, notional = base * lev;
          balance -= notional * fee(1, entry);
          pos = { ...setup, entry, target: entry + setup.side * rules.rewardRisk * dist, lev,
            notionalEquity: notional, baseBalance: base, entryIndex: i };
          let exitPrice = null, reason = '';
          if (pos.side === 1 && b.low <= pos.stop) { exitPrice = pos.stop; reason = 'SAME_BAR_STOP'; }
          else if (pos.side === -1 && b.high >= pos.stop) { exitPrice = pos.stop; reason = 'SAME_BAR_STOP'; }
          else if (pos.side === 1 && b.high >= pos.target) { exitPrice = pos.target; reason = 'SAME_BAR_TARGET'; }
          else if (pos.side === -1 && b.low <= pos.target) { exitPrice = pos.target; reason = 'SAME_BAR_TARGET'; }
          if (exitPrice !== null) exitTrade(exitPrice, reason, b.time);
          else equity = balance + notional * pos.side * (b.close / entry - 1);
        }
      } else pending = setup;
    }
    const mark = pos ? balance + pos.notionalEquity * pos.side * (b.close / pos.entry - 1) : equity;
    const adversePrice = pos ? (pos.side === 1 ? Math.min(b.low, pos.entry) : Math.max(b.high, pos.entry)) : b.close;
    const adverse = pos ? balance + pos.notionalEquity * pos.side * (adversePrice / pos.entry - 1) : mark;
    equity = mark;
    const dailyDD = Math.max(0, (dayStart - Math.min(mark, adverse)) / dayStart);
    maxDayDD = Math.max(maxDayDD, dailyDD);
    peak = Math.max(peak, mark); maxDD = Math.max(maxDD, (peak - Math.min(mark, adverse)) / peak);
    if (firstBreach === null && dailyDD >= rules.dailyLoss) { firstBreach = b.time; status = 'DAILY_DD'; }
    if (firstBreach === null && (rules.startEquity - mark) / rules.startEquity >= rules.totalLoss) { firstBreach = b.time; status = 'TOTAL_DD'; }
    if (targetTime === null && mark >= rules.startEquity * (1 + rules.target)) targetTime = b.time;
    if (challengeMode && (firstBreach !== null || targetTime !== null)) {
      if (targetTime !== null && (firstBreach === null || targetTime < firstBreach)) status = 'PASS';
      else status = status;
      break;
    }
  }
  if (pos) exitTrade(bars[ids.at(-1)].close, 'END', bars[ids.at(-1)].time);
  const years = Math.max(1 / 365, (bars[ids.at(-1)].time - bars[ids[0]].time) / (365.25 * 86400_000));
  return { trades, wins, grossProfit: grossWin, grossLoss, winRate: trades ? wins / trades : 0, pf: grossLoss ? grossWin / grossLoss : grossWin ? Infinity : 0,
    netPct: (balance / rules.startEquity - 1) * 100, cagrPct: (Math.pow(Math.max(0.01, balance / rules.startEquity), 1 / years) - 1) * 100,
    maxDDPct: maxDD * 100, maxDailyDDPct: maxDayDD * 100, status,
    passDate: status === 'PASS' ? new Date(targetTime).toISOString() : null,
    breachDate: firstBreach === null ? null : new Date(firstBreach).toISOString() };
}

function eventStudy(bars, features, setups, spread) {
  const contexts = {
    conf3_all: i => setups[i]?.CONF_3,
    conf3_trend_aligned: i => setups[i]?.CONF_3 && features[i].trend === setups[i].CONF_3.side,
    conf3_countertrend: i => setups[i]?.CONF_3 && features[i].trend === -setups[i].CONF_3.side,
    conf3_volume_spike: i => setups[i]?.CONF_3 && features[i].volume,
    conf3_volume_build: i => setups[i]?.CONF_3 && features[i].volumeBuild,
    conf3_europe_utc: i => setups[i]?.CONF_3 && [8, 12].includes(new Date(bars[i].time + 4 * 3600_000).getUTCHours()),
    conf3_asia_utc: i => setups[i]?.CONF_3 && [0, 4].includes(new Date(bars[i].time + 4 * 3600_000).getUTCHours()),
    conf3_us_utc: i => setups[i]?.CONF_3 && [16, 20].includes(new Date(bars[i].time + 4 * 3600_000).getUTCHours()),
  };
  const out = {};
  for (const [name, predicate] of Object.entries(contexts)) {
    out[name] = {};
    for (const horizon of [3, 6, 12]) {
      const events = [];
      let nextAllowed = -1;
      for (let i = 200; i + horizon + 1 < bars.length; i++) {
        if (i < nextAllowed || !features[i] || !predicate(i)) continue;
        const setup = setups[i].CONF_3;
        const entry = bars[i + 1].open, exit = bars[i + 1 + horizon].close;
        const side = setup.side, atr = features[i].atr;
        const cost = spread / entry + 2 * 0.000035;
        const ret = side * (exit / entry - 1) - cost;
        const risk = 2 * atr / entry;
        events.push({ ret, r: ret / risk, win: ret > 0, i });
        nextAllowed = i + horizon;
      }
      const n = events.length, sum = events.reduce((s, e) => s + e.ret, 0);
      out[name][`h${horizon}`] = { n, netBpsPerTrade: n ? sum / n * 10000 : 0,
        meanR: n ? events.reduce((s, e) => s + e.r, 0) / n : 0,
        winRate: n ? events.filter(e => e.win).length / n : 0 };
    }
  }
  return out;
}

const strategyDefinitions = {
  CONF_3: 'ICT-style reversal: confirmed swing liquidity sweep + same-direction Nison reversal + same-direction S/R, OB, or FVG confluence.',
  SMC_BOS_FVG: 'SMC continuation: retest of an active same-direction FVG within 30 bars of a confirmed swing break.',
  SMC_BOS_OB: 'SMC continuation: first retest of an active same-direction order block within 30 bars of a confirmed swing break.',
  SMC_SWEEP_CHOCH_FVG: 'SMC reversal: a sweep with matching reversal direction within 8 bars, current confirmed structure break, and same-direction FVG retest.',
  SMC_SWEEP_CHOCH_OB: 'SMC reversal: a sweep with matching reversal direction within 8 bars, current confirmed structure break, and same-direction OB retest.',
  SMC_PD_ARRAY: 'SMC location filter: same-direction FVG/OB retest aligned with the latest structure break and 50-bar premium/discount half.',
  SMC_DISP_BOS_FVG: 'SMC continuation with a same-direction FVG retest and a recent structure break whose break candle has at least 1.5 ATR body.',
  SMC_SWEEP_MSS_DISP_FVG: 'SMC reversal with matching-direction sweep, displacement-confirmed current structure shift, and matching FVG retest.',
  HYBRID_ICT_SMC: 'CONF_3 plus a recent same-direction structure break and premium/discount alignment.',
  HYBRID_CONF3_BOS: 'CONF_3 plus a same-direction structure break on the signal candle.',
  HYBRID_CONF3_DISP_BOS: 'CONF_3 plus a same-direction structure break with at least 1.5 ATR body on the signal candle.',
  HYBRID_CONF3_TREND: 'CONF_3 plus 20/100 EMA trend alignment.',
  SCORE_SWEEP_NISON_40: 'Sweep plus same-direction Nison reversal, with a 40-point weighted confluence score.',
  SCORE_SWEEP_NISON_50: 'Sweep plus same-direction Nison reversal, with a 50-point weighted confluence score.',
  SCORE_SWEEP_NISON_60: 'Sweep plus same-direction Nison reversal, with a 60-point weighted confluence score.',
  SCORE_SWEEP_NISON_70: 'Sweep plus same-direction Nison reversal, with a 70-point weighted confluence score.',
};
const report = { data: yahooMode ? 'Yahoo Finance hourly bars aggregated to UTC 4h' : 'Downloaded Dukascopy-source 4h bars distributed by Yllvar; see data/README.md', rules, strategyDefinitions, periods: yahooMode ? 'chronological 60/20/20 split within Yahoo intraday history' : periods, results: [] };
for (const [symbol, meta] of Object.entries(assetUniverse)) {
  const bars = yahooMode ? await loadYahooBars(meta.yahoo) : loadCsv(meta.file);
  const activePeriods = yahooMode ? (() => {
    const a = Math.floor(bars.length * 0.60), b = Math.floor(bars.length * 0.80);
    return { development: [bars[0].time, bars[Math.max(0, a - 1)].time], validation: [bars[a].time, bars[Math.max(a, b - 1)].time], holdout: [bars[b].time, bars.at(-1).time] };
  })() : periods;
  const { setups, features } = buildSetups(bars);
  const asset = { symbol, first: new Date(bars[0].time).toISOString(), last: new Date(bars.at(-1).time).toISOString(), bars: bars.length, eventStudy: eventStudy(bars, features, setups, meta.spread), candidates: {} };
  for (const name of Object.keys(candidates)) {
    const result = {};
    for (const [period, range] of Object.entries(activePeriods)) {
      result[period] = { performance: backtest(bars, setups, name, meta.spread, ...range), challenge: backtest(bars, setups, name, meta.spread, ...range, true) };
    }
    result.holdout_2x_costs = backtest(bars, setups, name, meta.spread, ...activePeriods.holdout, false, 2);
    asset.candidates[name] = result;
  }
  report.results.push(asset);
  console.log(`\n${symbol} ${asset.first.slice(0, 10)} to ${asset.last.slice(0, 10)} (${bars.length} bars)`);
  for (const [name, r] of Object.entries(asset.candidates)) {
    const h = r.holdout.performance, v = r.validation.performance, c = r.holdout.challenge;
    console.log(`${name.padEnd(18)} val ${v.netPct.toFixed(1)}% PF ${v.pf.toFixed(2)} n ${v.trades}; hold ${h.netPct.toFixed(1)}% PF ${h.pf.toFixed(2)} n ${h.trades}; challenge ${c.status}${c.passDate ? ' '+c.passDate.slice(0,10) : ''}; 2x ${r.holdout_2x_costs.netPct.toFixed(1)}%`);
  }
}
const outputFile = yahooMode ? 'yahoo_backtest_results.json' : wideMode ? 'structure_strategy_results_wide.json' : 'structure_strategy_results.json';
fs.writeFileSync(outputFile, JSON.stringify(report, null, 2));
