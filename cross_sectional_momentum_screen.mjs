import fs from 'node:fs';

const assets = {
  EURUSD: { file: 'data/EURUSD_4h.csv', spread: 0.00012 }, GBPUSD: { file: 'data/GBPUSD_4h.csv', spread: 0.00018 },
  USDJPY: { file: 'data/USDJPY_4h.csv', spread: 0.012 }, AUDUSD: { file: 'data/research_universe/AUDUSD_4h.csv', spread: 0.00015 },
  NZDUSD: { file: 'data/research_universe/NZDUSD_4h.csv', spread: 0.00018 }, USDCAD: { file: 'data/research_universe/USDCAD_4h.csv', spread: 0.00018 },
  USDCHF: { file: 'data/research_universe/USDCHF_4h.csv', spread: 0.00015 }, EURJPY: { file: 'data/research_universe/EURJPY_4h.csv', spread: 0.020 },
  EURGBP: { file: 'data/research_universe/EURGBP_4h.csv', spread: 0.00015 }, GBPJPY: { file: 'data/research_universe/GBPJPY_4h.csv', spread: 0.030 },
  AUDJPY: { file: 'data/research_universe/AUDJPY_4h.csv', spread: 0.020 }, EURAUD: { file: 'data/research_universe/EURAUD_4h.csv', spread: 0.00025 },
};
const periods = {
  development: [Date.UTC(2010,0,1), Date.UTC(2017,11,31,23,59)],
  validation: [Date.UTC(2018,0,1), Date.UTC(2021,11,31,23,59)],
  holdout: [Date.UTC(2022,0,1), Date.UTC(2026,4,28,23,59)],
};
const variants = [30, 60, 120];
const bars = {};
for (const [symbol, meta] of Object.entries(assets)) {
  const lines = fs.readFileSync(meta.file,'utf8').trim().split(/\r?\n/), ix = Object.fromEntries(lines.shift().split(',').map((x,i)=>[x,i]));
  bars[symbol] = lines.map(line=>{const v=line.split(',');return {time:Date.parse(v[ix.datetime]),open:+v[ix.open],high:+v[ix.high],low:+v[ix.low],close:+v[ix.close]};});
}
const symbols = Object.keys(assets), maps = Object.fromEntries(symbols.map(s=>[s,new Map(bars[s].map((b,i)=>[b.time,i]))]));
const timeline = bars[symbols[0]].map(b=>b.time).filter(t=>symbols.every(s=>maps[s].has(t)));
const idx = Object.fromEntries(timeline.map((t,i)=>[t,i]));
const atrs = {};
const ema20s = {}, ema100s = {};
for (const s of symbols) {
  const b=bars[s]; atrs[s]=Array(b.length).fill(NaN); ema20s[s]=Array(b.length); ema100s[s]=Array(b.length);
  let e20=b[0].close,e100=b[0].close;
  for(let i=0;i<b.length;i++){if(i){e20+=(2/21)*(b[i].close-e20);e100+=(2/101)*(b[i].close-e100);}ema20s[s][i]=e20;ema100s[s][i]=e100;}
  for(let i=14;i<b.length;i++){let sum=0;for(let j=i-13;j<=i;j++){const p=b[j-1].close;sum+=Math.max(b[j].high-b[j].low,Math.abs(b[j].high-p),Math.abs(b[j].low-p));}atrs[s][i]=sum/14;}
}
function simulate(lookback, start, end, picks=3, trendFilter=false, signFilter=false) {
  const n=timeline.length, selected=Object.fromEntries(symbols.map(s=>[s,[]]));
  let lastRebalance=-1;
  for(let i=lookback;i<n-32;i++){
    const time=timeline[i]; if(time<start||time>end)continue;
    // Rebalance once per 30 completed H4 bars (approximately once per trading week).
    if(lastRebalance>=0&&i-lastRebalance<30)continue;
    const ranked=symbols.map(s=>{const a=bars[s][maps[s].get(timeline[i])],p=bars[s][maps[s].get(timeline[i-lookback])];return {s,r:Math.log(a.close/p.close)};}).sort((a,b)=>a.r-b.r);
    const allow=(x,side)=>{
      if(signFilter&&Math.sign(x.r)!==side)return false;
      if(trendFilter){const bi=maps[x.s].get(timeline[i]);const trend=Math.sign(ema20s[x.s][bi]-ema100s[x.s][bi]);if(trend!==side)return false;}
      return true;
    };
    for(const x of ranked.slice(0,picks))if(allow(x,-1))selected[x.s].push({i,side:-1});
    for(const x of ranked.slice(-picks))if(allow(x,1))selected[x.s].push({i,side:1});
    lastRebalance=i;
  }
  const trades=[];
  for(const s of symbols){
    let free=0;
    for(const sig of selected[s]){
      const entryTi=sig.i+1;if(entryTi<free||entryTi+30>=n)continue;
      const entryIndex=maps[s].get(timeline[entryTi]), entryBar=bars[s][entryIndex], signalBar=bars[s][maps[s].get(timeline[sig.i])];
      const atr=atrs[s][maps[s].get(timeline[sig.i])]; if(!(atr>0))continue;
      const entry=entryBar.open, dist=1.5*atr, stop=entry-sig.side*dist, target=entry+sig.side*dist*2;
      let exit=bars[s][maps[s].get(timeline[entryTi+30])].close, exitTi=entryTi+30;
      for(let t=entryTi;t<=entryTi+30;t++){
        const b=bars[s][maps[s].get(timeline[t])];let hit=null;
        if(sig.side===1&&b.open<=stop)hit=b.open; else if(sig.side===-1&&b.open>=stop)hit=b.open;
        else if(sig.side===1&&b.open>=target)hit=b.open; else if(sig.side===-1&&b.open<=target)hit=b.open;
        else if(sig.side===1&&b.low<=stop)hit=stop; else if(sig.side===-1&&b.high>=stop)hit=stop;
        else if(sig.side===1&&b.high>=target)hit=target; else if(sig.side===-1&&b.low<=target)hit=target;
        if(hit!==null){exit=hit;exitTi=t;break;}
      }
      const costR=(assets[s].spread/Math.abs(entry)+0.00007)/(dist/Math.abs(entry));
      trades.push({symbol:s,time:timeline[sig.i],r:sig.side*(exit-entry)/dist-costR});free=exitTi+1;
    }
  }
  const weeks=Math.max(1,(Math.min(end,timeline.at(-1))-Math.max(start,timeline[0]))/604800000);
  const ntr=trades.length, wins=trades.filter(t=>t.r>0), loss=trades.filter(t=>t.r<0), gp=wins.reduce((a,t)=>a+t.r,0),gl=-loss.reduce((a,t)=>a+t.r,0),net=gp-gl;
  const weeklyCounts=new Map();for(const t of trades){const d=new Date(t.time),week=new Date(Date.UTC(d.getUTCFullYear(),0,1));week.setUTCDate(week.getUTCDate()+Math.floor((d-week)/604800000)*7);const k=week.toISOString().slice(0,10);weeklyCounts.set(k,(weeklyCounts.get(k)||0)+1);}
  return {signals:Object.values(selected).reduce((a,x)=>a+x.length,0),trades:ntr,tradesPerWeek:ntr/weeks,avgSignalsPerWeek:Object.values(selected).reduce((a,x)=>a+x.length,0)/weeks,meanR:ntr?net/ntr:0,pf:gl?gp/gl:gp?Infinity:0,winRate:ntr?wins.length/ntr:0,netR:net,positiveWeeks:[...weeklyCounts.values()].filter(x=>x>=5).length,observedWeeks:weeklyCounts.size,signalsAtLeastFivePct:weeklyCounts.size?[...weeklyCounts.values()].filter(x=>x>=5).length/weeklyCounts.size:0,bySymbol:Object.fromEntries(symbols.map(s=>[s,trades.filter(t=>t.symbol===s).length]))};
}
const report={source:'Yllvar fx-historical-data (Dukascopy sourced, CC BY 4.0); 12 currency pairs, UTC H4',method:'At each 30-bar rebalance, rank trailing pair log returns; select top/bottom N, optionally require EMA20/100 directional agreement or absolute momentum sign; next-bar-open entry, 1.5 ATR stop, 2R target, 30-bar time exit, conservative stop-first same-bar resolution, estimated spread plus 7bp round-trip commission.',results:{}};
for(const lookback of variants)for(const picks of [3,4,5])for(const trendFilter of [false,true])for(const signFilter of [false,true]){
  const name=`mom${lookback}_pick${picks}${trendFilter?'_ema':''}${signFilter?'_abs':''}`;report.results[name]={};
  for(const [p,[a,b]] of Object.entries(periods))report.results[name][p]=simulate(lookback,a,b,picks,trendFilter,signFilter);
}
fs.writeFileSync('cross_sectional_momentum_results.json',JSON.stringify(report,null,2));
for(const [name,periodsResult] of Object.entries(report.results)){const v=periodsResult.validation,h=periodsResult.holdout;if(v.tradesPerWeek>=5&&h.tradesPerWeek>=5)console.log(name, {validation:{n:v.trades,wk:+v.tradesPerWeek.toFixed(2),meanR:+v.meanR.toFixed(3),PF:+v.pf.toFixed(2),netR:+v.netR.toFixed(1)},holdout:{n:h.trades,wk:+h.tradesPerWeek.toFixed(2),meanR:+h.meanR.toFixed(3),PF:+h.pf.toFixed(2),netR:+h.netR.toFixed(1)},weeks5plusPct:+(h.signalsAtLeastFivePct*100).toFixed(1)});}
