
// ===== utilities =====
const $ = s => document.querySelector(s);
const fmt = (n,d=2)=>Number(n).toLocaleString('en-US',{maximumFractionDigits:d});
const sleep = ms => new Promise(r=>setTimeout(r,ms));

// Binance endpoints
const URL_24H = "https://api.binance.com/api/v3/ticker/24hr";
const urlK = (s,tf,limit=300)=>`https://api.binance.com/api/v3/klines?symbol=${s}&interval=${tf}&limit=${limit}`;

// ==== ta helpers ====
const SMA=(arr,len)=>arr.map((_,i)=> i>=len-1 ? arr.slice(i-len+1,i+1).reduce((a,b)=>a+b,0)/len : null);
const EMA=(arr,len)=>{
  const k=2/(len+1);
  let out=[], prev=null;
  for(let i=0;i<arr.length;i++){
    if(i<len-1){out.push(null); continue;}
    if(prev===null){prev = arr.slice(0,i+1).reduce((a,b)=>a+b,0)/(i+1);}
    prev = arr[i]*k + prev*(1-k);
    out.push(prev);
  }
  return out;
};
const RSI=(arr,len=14)=>{
  let gains=[],losses=[];
  for(let i=1;i<arr.length;i++){
    const d=arr[i]-arr[i-1];
    gains.push(Math.max(d,0)); losses.push(Math.max(-d,0));
  }
  const avg=x=>x.reduce((a,b)=>a+b,0)/x.length;
  let rsis=Array(arr.length).fill(null);
  if(gains.length<len) return rsis;
  let ag=avg(gains.slice(0,len)), al=avg(losses.slice(0,len));
  rsis[len]=100-(100/(1+(ag/(al||1))));
  for(let i=len+1;i<arr.length;i++){
    ag=(ag*(len-1)+gains[i-1])/len;
    al=(al*(len-1)+losses[i-1])/len;
    rsis[i]=100-(100/(1+(ag/(al||1))));
  }
  return rsis;
};
const MACD=(arr,fast=12,slow=26,signal=9)=>{
  const e1=EMA(arr,fast), e2=EMA(arr,slow);
  const macd=arr.map((_,i)=>(e1[i]!==null&&e2[i]!==null)?e1[i]-e2[i]:null);
  const sig=EMA(macd.map(v=>v??0),signal).map((v,i)=>macd[i]==null?null:v);
  const hist=macd.map((v,i)=>(v==null||sig[i]==null)?null:(v-sig[i]));
  return {macd,sig,hist};
};
const Boll=(arr,len=20,m=2)=>{
  const sma=SMA(arr,len);
  return arr.map((_,i)=>{
    if(i<len-1) return null;
    const slice=arr.slice(i-len+1,i+1), mean=sma[i];
    const sd=Math.sqrt(slice.reduce((a,b)=>a+(b-mean)*(b-mean),0)/len);
    return {mid:mean, upper:mean+m*sd, lower:mean-m*sd};
  });
};
const swingHigh=(H,lb=10)=>{
  for(let i=H.length-2;i>=lb;i--){
    const s=H.slice(i-lb,i+lb+1);
    if(H[i]===Math.max(...s)) return {i,value:H[i]};
  }
  return {i:H.length-2,value:H[H.length-2]};
};
const swingLow=(L,lb=10)=>{
  for(let i=L.length-2;i>=lb;i--){
    const s=L.slice(i-lb,i+lb+1);
    if(L[i]===Math.min(...s)) return {i,value:L[i]};
  }
  return {i:L.length-2,value:L[L.length-2]};
};

// ===== analysis core =====
function buildReason({signal, rsi, macd, fib, golden, death, price}){
  const bits=[];
  if(golden) bits.push("terjadi golden cross pada MA50 dan MA200 yang mengindikasikan momentum kenaikan berlanjut");
  if(death) bits.push("MA50 memotong ke bawah MA200 (death cross) sehingga tren melemah");
  if(rsi!=null) bits.push(`RSI berada di ${Math.round(rsi)} yang ${rsi>55?"mendukung tren naik":"mengindikasikan tekanan turun atau netral"}`);
  if(macd!=null) bits.push(`MACD ${macd>0?"di atas":"di bawah"} garis sinyal sehingga ${macd>0?"momentum bullish":"momentum bearish"} lebih dominan`);
  bits.push(`Level Fibonacci kunci di sekitar ${fib.map(x=>x.toFixed(2)).join(", ")} menjadi referensi area reaksi harga`);
  bits.push(`Dengan mempertimbangkan volatilitas dan struktur swing terakhir, titik masuk, stop loss, dan target profit disusun untuk menjaga rasio imbal hasil yang sehat.`);
  const txt = `Sinyal ${signal} dibentuk dari konfluensi indikator teknikal. ${bits.join(". ")} Strategi ini dirancang adaptif terhadap perubahan harga dengan disiplin manajemen risiko yang jelas. Harga saat ini ${price.toFixed(2)} digunakan sebagai acuan entri.`;
  return txt;
}

function analyze(candles, reward=3){
  const C=candles.map(x=>x.c), H=candles.map(x=>x.h), L=candles.map(x=>x.l);
  const last=C.length-1, price=C[last];
  const sma50=SMA(C,50), sma200=SMA(C,200);
  const rsi14=RSI(C,14), macd=MACD(C), bb=Boll(C,20,2);
  const golden = sma50[last]!=null && sma200[last]!=null && sma50[last]>sma200[last];
  const death  = sma50[last]!=null && sma200[last]!=null && sma50[last]<sma200[last];
  const macdUp = macd.macd[last]!=null && macd.macd[last]>macd.sig[last];
  const macdDown = macd.macd[last]!=null && macd.macd[last]<macd.sig[last];
  const rsiBull = rsi14[last]!=null && rsi14[last]>50;
  const rsiBear = rsi14[last]!=null && rsi14[last]<50;

  const sh=swingHigh(H), sl=swingLow(L);
  const hi=sh.value, lo=sl.value;
  const fib = [0.236,0.382,0.5,0.618,0.786].map(p=>hi - p*(hi-lo));

  let signal="NEUTRAL";
  if(golden&&macdUp&&rsiBull) signal="LONG";
  else if(death&&macdDown&&rsiBear) signal="SHORT";

  // Divergence (simple): price vs RSI delta terakhir
  const dPrice = C[last]-C[last-5];
  const dRSI   = (rsi14[last]||50)-(rsi14[last-5]||50);
  const bullDiv = dPrice<0 && dRSI>0;
  const bearDiv = dPrice>0 && dRSI<0;

  // targets
  let entry=price, stop, tp1, tp2, tp3;
  if(signal==="LONG"){
    stop = Math.min(sl.value, (bb[last]?.lower ?? sl.value));
    const risk = entry - stop;
    tp1 = entry + 2*risk;
    const res = [fib[1], fib[0], hi].filter(x=>x>entry).sort((a,b)=>a-b);
    tp2 = res[0] ?? entry + reward*risk;
    tp3 = res[1] ?? entry + (reward+1)*risk;
  }else if(signal==="SHORT"){
    stop = Math.max(sh.value, (bb[last]?.upper ?? sh.value));
    const risk = stop - entry;
    tp1 = entry - 2*risk;
    const sup = [fib[3], fib[4], lo].filter(x=>x<entry).sort((a,b)=>b-a);
    tp2 = sup[0] ?? entry - reward*risk;
    tp3 = sup[1] ?? entry - (reward+1)*risk;
  }else{
    stop = price*0.98; tp1=price*1.02; tp2=price*1.03; tp3=price*1.05;
  }

  // scoring (weighted)
  let score=0;
  if(signal==="LONG") score+=40; if(signal==="SHORT") score+=40;
  if(macd.hist[last]>0) score+=10; else score-=10;
  if(rsi14[last]>55) score+=10; if(rsi14[last]<45) score-=10;
  if(bullDiv) score+=8; if(bearDiv) score+=8; // divergence adds interest

  const reason = buildReason({signal, rsi:rsi14[last], macd:macd.hist[last], fib:[fib[3],fib[2],fib[1]], golden, death, price});

  return {price, signal, score, entry, stop, tp1, tp2, tp3, fib, rsi:rsi14, macd, bb, hi, lo, bullDiv, bearDiv, reason};
}

// ==== fetchers ====
async function getTop50(){
  const r=await fetch(URL_24H); const js=await r.json();
  const usdt=js.filter(x=>x.symbol.endsWith("USDT"));
  usdt.sort((a,b)=> parseFloat(b.quoteVolume) - parseFloat(a.quoteVolume));
  return usdt.slice(0,50).map(x=>x.symbol);
}
async function getK(symbol, tf){
  const r=await fetch(urlK(symbol,tf,300));
  const raw=await r.json();
  return raw.map(k=>({t:k[0], o:+k[1], h:+k[2], l:+k[3], c:+k[4], v:+k[5]}));
}

// ===== state =====
let chart;
let lastTop3 = [];

// ===== chart draw =====
function drawChart(symbol, candles, A){
  const ctx = document.getElementById("chart").getContext("2d");
  if(chart) chart.destroy();

  const dataC = candles.map(c=>({x:new Date(c.t), o:c.o, h:c.h, l:c.l, c:c.c}));

  const ann = {};
  const addH=(id,y,color,label)=>{
    ann[id]={type:"line",yMin:y,yMax:y,borderColor:color,borderWidth:2,
      label:{display:true,content:label,position:"start",backgroundColor:color}}
  };
  addH("entry", A.entry, "#3b82f6", "ENTRY");
  addH("sl", A.stop, "#ef4444", "STOP");
  addH("tp1", A.tp1, "#22c55e", "TP1");
  addH("tp2", A.tp2, "#16a34a", "TP2");
  addH("tp3", A.tp3, "#15803d", "TP3");
  // fib
  addH("f236", A.fib[0], "#f59e0b", "Fibo 0.236");
  addH("f382", A.fib[1], "#f59e0b", "Fibo 0.382");
  addH("f500", A.fib[2], "#f59e0b", "Fibo 0.5");
  addH("f618", A.fib[3], "#f59e0b", "Fibo 0.618");
  addH("f786", A.fib[4], "#f59e0b", "Fibo 0.786");

  chart = new Chart(ctx, {
    type:"candlestick",
    data:{ datasets:[{ label:symbol, data:dataC }]},
    options:{
      parsing:false, responsive:true,
      scales:{ x:{ticks:{color:"#cbd5e1"}}, y:{ticks:{color:"#cbd5e1"}}},
      plugins:{
        legend:{display:false},
        annotation:{annotations:ann},
        tooltip:{mode:'index',intersect:false}
      }
    }
  });

  // smart box
  document.getElementById("chartTitle").innerText = symbol;
  document.getElementById("smartBox").innerHTML = `
    <div class="row">
      <div class="kv"><b>${symbol}</b> • Harga: ${fmt(A.price)}</div>
      <div class="kv">Sinyal: <b style="color:${A.signal==='LONG'?'#00ff7f':'#ff5c5c'}">${A.signal}</b></div>
      <div class="kv">Skor: ${A.score}</div>
      <div class="kv">RSI14: ${fmt(A.rsi[A.rsi.length-1]||0,0)}</div>
      <div class="kv">MACD Hist: ${fmt(A.macd.hist[A.macd.hist.length-1]||0,3)}</div>
    </div>
    <div class="row">
      <div class="kv">Entry: ${fmt(A.entry)}</div>
      <div class="kv">SL: ${fmt(A.stop)}</div>
      <div class="kv">TP1: ${fmt(A.tp1)}</div>
      <div class="kv">TP2: ${fmt(A.tp2)}</div>
      <div class="kv">TP3: ${fmt(A.tp3)}</div>
    </div>
    <div class="row">
      <div class="kv">Fibo 0.618: ${fmt(A.fib[3])}</div>
      <div class="kv">Fibo 0.382: ${fmt(A.fib[1])}</div>
      <div class="kv">Swing High: ${fmt(A.hi)}</div>
      <div class="kv">Swing Low: ${fmt(A.lo)}</div>
      <div class="kv">Divergence: ${(A.bullDiv||A.bearDiv)? (A.bullDiv?"Bullish":"Bearish"):"Tidak ada"}</div>
    </div>
    <p>${A.reason}</p>
  `;
  document.getElementById("tvAnchor").href = `https://www.tradingview.com/chart/?symbol=BINANCE:${symbol}`;

  // Auto fill money management inputs
  const mm = {
    entry:A.entry, sl:A.stop, tp1:A.tp1, tp2:A.tp2, tp3:A.tp3
  };
  document.getElementById("mmEntry").value = mm.entry.toFixed(6);
  document.getElementById("mmSL").value = mm.sl.toFixed(6);
  document.getElementById("mmTP1").value = mm.tp1.toFixed(6);
  document.getElementById("mmTP2").value = mm.tp2.toFixed(6);
  document.getElementById("mmTP3").value = mm.tp3.toFixed(6);
}

// ===== table / scan =====
async function scanAll(){
  const tbody = document.querySelector("#tbl tbody");
  tbody.innerHTML = `<tr><td colspan="6">Loading…</td></tr>`;

  // symbols top 50 by volume
  const syms = await getTop50();
  const tfList = ["15m","1h","4h","1d"];
  const reward = +document.getElementById("reward").value || 3;

  const results = [];
  for(const s of syms){
    try{
      // multi-timeframe confirmation
      let scoresTf = [];
      let votes = {LONG:0, SHORT:0, NEUTRAL:0};
      for(const tf of tfList){
        const ks = await getK(s, tf);
        const r = analyze(ks, reward);
        if(r.signal==="LONG") votes.LONG++; else if(r.signal==="SHORT") votes.SHORT++; else votes.NEUTRAL++;
        scoresTf.push({tf,score:r.score, signal:r.signal, ref:r});
        // take 15m set for detail later
        if(tf===document.getElementById("tfChart").value){
          results.push({s, A:r, score:r.score}); // provisional
        }
      }
      // consolidate: if already pushed provisional, update confidence
      const row = results.find(x=>x.s===s);
      const conf = Math.round((votes.LONG + votes.SHORT) / tfList.length * 100);
      row.confidence = conf;
      row.votes = votes;
      // add bonus/penalty to score based on votes alignment
      if(votes.LONG>=3 || votes.SHORT>=3) row.score += 15;
      else if(votes.NEUTRAL>=2) row.score -= 5;
    }catch(e){
      results.push({s, A:null, score:-999, confidence:0, err:true});
    }
  }

  // sort by score desc
  results.sort((a,b)=> b.score - a.score);

  // play smart notifications for top 3 (if changed)
  const top3 = results.slice(0,3).map(x=>x.s);
  const changed = JSON.stringify(top3)!==JSON.stringify(lastTop3);
  if(changed){
    // play dominant type sound for #1
    const first = results[0];
    if(first?.A?.signal==="LONG") document.getElementById("audBuy").play();
    else if(first?.A?.signal==="SHORT") document.getElementById("audSell").play();
    lastTop3 = top3;
  }

  // render table
  tbody.innerHTML = "";
  results.forEach((r,idx)=>{
    const sig = r.A?.signal ?? "ERR";
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${idx+1}</td>
      <td>${r.s}</td>
      <td class="${sig==='LONG'?'badge-long':(sig==='SHORT'?'badge-short':'')}">${sig}</td>
      <td>${r.confidence??0}%</td>
      <td>${r.score}</td>
      <td><button class="btn btn-detail" data-sym="${r.s}">Detail</button></td>
    `;
    tbody.appendChild(tr);
  });

  // bind detail buttons
  tbody.querySelectorAll("button.btn-detail").forEach(btn=>{
    btn.addEventListener("click", async (e)=>{
      const sym = e.currentTarget.getAttribute("data-sym");
      const tf = document.getElementById("tfChart").value;
      const ks = await getK(sym, tf);
      const A = analyze(ks, +document.getElementById("reward").value || 3);
      drawChart(sym, ks, A);
    });
  });

  // draw BTC default at end if first load
  if(!chart){
    const tf = document.getElementById("tfChart").value;
    const ks = await getK("BTCUSDT", tf);
    const A = analyze(ks, +document.getElementById("reward").value || 3);
    drawChart("BTCUSDT", ks, A);
  }
}

// ===== money management =====
function calcMM(){
  const bal = +document.getElementById("mmBalance").value||0;
  const riskPct = +document.getElementById("mmRiskPct").value||1;
  const entry = +document.getElementById("mmEntry").value||0;
  const sl = +document.getElementById("mmSL").value||0;
  const tp1 = +document.getElementById("mmTP1").value||0;
  const tp2 = +document.getElementById("mmTP2").value||0;
  const tp3 = +document.getElementById("mmTP3").value||0;
  const risk$ = bal * (riskPct/100);
  const riskPerUnit = Math.abs(entry-sl);
  const qty = riskPerUnit>0 ? (risk$/riskPerUnit) : 0;
  const p1 = (tp1-entry)*qty, p2=(tp2-entry)*qty, p3=(tp3-entry)*qty;
  document.getElementById("mmOut").innerHTML = `
    Risk: $${fmt(risk$,2)} • Qty: ${fmt(qty,6)}<br/>
    Profit TP1: $${fmt(p1)} • TP2: $${fmt(p2)} • TP3: $${fmt(p3)}
  `;
}

// ===== auto refresh handling =====
let autoTimer=null;
function setAuto(){
  if(autoTimer) clearInterval(autoTimer);
  const min = +document.getElementById("autoMin").value||0;
  if(min>0){
    autoTimer = setInterval(scanAll, min*60*1000);
  }
}

// ===== init =====
document.getElementById("btnRefresh").addEventListener("click", scanAll);
document.getElementById("tfChart").addEventListener("change", scanAll);
document.getElementById("mmCalc").addEventListener("click", calcMM);
document.getElementById("autoMin").addEventListener("change", ()=>{ setAuto(); });

// first run
scanAll().then(()=>setAuto()).catch(console.error);
