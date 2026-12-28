(() => {
"use strict";
  (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('compare-quotes'); // fle-selfcheck.js
const btnId="fle-compare-quotes", dlgId="fle-quote-compare-dialog";
const qid=/\bPQ\s*ID\s*:?\s*(\d{4,14})\b/i;
const escText=(e)=> (e?.innerText||e?.textContent||"").trim();
const make=(tag,text)=>{const el=document.createElement(tag);if(text!=null)el.textContent=text;return el};
const clean=(s)=>s.replace(/\s+/g," ").trim();
const months=["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
function amount(s){
 const m=s.match(/\bSelling Price\s*:\s*([$€£])\s*([0-9,]+)\.(\d{2})(?!\d)/i);
 if(!m)return null;
 const cents=Number(m[2].replace(/,/g,""))*100+Number(m[3]);
 return Number.isSafeInteger(cents)?{symbol:m[1],cents}:null;
}
function money(a){return a?a.symbol+(a.cents/100).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2}):"Not verified"}
function clock(raw){
 if(!raw)return null;
 const m=raw.match(/^(\d{1,2})(\d{2})([AP])(?:M)?$/i);if(!m)return null;
 const h=Number(m[1]), min=Number(m[2]);if(h<1||h>12||min>59)return null;
 return {minutes:(h%12+(m[3].toUpperCase()==="P"?12:0))*60+min,label:h+":"+m[2]+" "+m[3].toUpperCase()+"M"};
}
function dayNum(s){
 const mon=months.indexOf(s?.slice(2));const d=Number(s?.slice(0,2));
 if(mon<0||d<1||d>new Date(Date.UTC(2000,mon+1,0)).getUTCDate())return null;
 return Date.UTC(2000,mon,d)/86400000;
}
function legs(text){
 const body=text.split(/\bINTERNAL REMARKS\b/i)[0];
 const split=body.replace(/\r/g,"").split(/(?:^|\s+)(?=\d{1,2}\s+[A-Z0-9]{2}\s*\d{1,4}[A-Z]?\s+\d{2}[A-Z]{3}\s)/g);
 return split.map(line=>{
 const m=line.match(/^\s*\d{1,2}\s+([A-Z0-9]{2})\s*(\d{1,4})([A-Z]?)\s+(\d{2}[A-Z]{3})(?:\s+[A-Z0-9]{1,2})?\s+([A-Z]{3})\s*([A-Z]{3})[^\s]*\s+(?:[A-Z]{2}\d+\s+)?(\d{3,4}[AP](?:M)?)\s+(\d{3,4}[AP](?:M)?)(?:\s+(\d{2}[A-Z]{3}))?/i);
 if(!m)return null;
 const op=line.match(/OPERATED BY\s+\/?([^\n/]+?)(?=\s+\d{1,2}\s+[A-Z0-9]{2}\s*\d|\s+INTERNAL REMARKS|$)/i);
 return {flight:m[1]+" "+m[2],cls:m[3],date:m[4],from:m[5],to:m[6],depart:clock(m[7]),arrive:clock(m[8]),arriveDate:m[9]||"",operator:op?clean(op[1]).slice(0,80):""};
 }).filter(Boolean);
}
function gap(a,b){
 if(!a||a.to!==b.from||!a.arrive||!b.depart)return null;
 const da=dayNum(a.arriveDate||a.date),db=dayNum(b.date);
 if(da==null||db==null)return null;
 let d=db-da;if(d< -360)d+=366;
 if(d>2||d<0)return null;
 const m=d*1440+b.depart.minutes-a.arrive.minutes;
 return m>=0&&m<24*60?Math.floor(m/60)+"h "+String(m%60).padStart(2,"0")+"m":null;
}
function withBags(segments,luggage){
 const options=new Map();
 for(const m of luggage.matchAll(/\b([A-Z]{3})\s*(?:\u2192|->|–|-|\/)\s*([A-Z]{3})\s*\(\s*(\d{1,2})\s*[x\u00d7]\s*(\d{1,3}(?:[.,]\d+)?)\s*(lbs?|kgs?)\s*\)/gi)){
  const route=(m[1]+"-"+m[2]).toUpperCase();
  const count=Number(m[3]),unit=m[5].toLowerCase().startsWith("kg")?"kg":"lb";
  const label=count+" "+(count===1?"bag":"bags")+" \u00b7 "+m[4]+" "+unit+" each";
  if(!options.has(route)) options.set(route,new Set());
  options.get(route).add(label);
 }
 return segments.map(leg=>{
  const matches=options.get(leg.from+"-"+leg.to);
  return {...leg,bags:matches?.size===1?[...matches][0]:""};
 });
}
function bagBadge(text){
 const b=make("span","\ud83e\uddf3 "+text);
 b.style.cssText="display:inline-block;margin:3px 0 2px;padding:2px 6px;border-radius:4px;background:var(--flx-soft,#eef5fa);color:var(--flx-blue-text,#254b61);font-size:11px;font-weight:650";
 b.title="Baggage listed in this CRM quote";
 return b;
}
function sharedBags(segments){
 const sample=segments[0]?.bags;
 return sample&&segments.every(leg=>leg.bags===sample)?sample:"";
}
function directionCabins(cabin){
 const name="(first class|first|business class|business|premium economy|economy)";
 const labels={first:"First Class","first class":"First Class",business:"Business","business class":"Business","premium economy":"Premium Economy",economy:"Economy"};
 const find=(dir)=>{
  const key=cabin.match(new RegExp("\\b(?:"+dir+")\\s*[:=-]\\s*"+name+"\\b","i"))?.[1]||
   cabin.match(new RegExp("\\b"+name+"\\s+(?:"+dir+")\\b","i"))?.[1];
  return key?labels[key.toLowerCase()]:"";
 };
 const out=find("outbound|out|going"),back=find("inbound|return|coming back");
 return {out,back};
}

function quoteFrom(cells,headers){
 const id=escText(cells.find(c=>qid.test(escText(c)))).match(qid)?.[1];
 if(!id)return null;
 const get=(rx)=>escText(cells[headers.findIndex(x=>rx.test(x))]);
 const detail=get(/^\*IA$/i);
 const value=amount(get(/^PRICE$/i)||cells.map(escText).find(t=>/selling price/i.test(t))||"");
 const cabin=clean(get(/^BOOKING CLASS$/i));
 const created=cells.map(escText).find(s=>qid.test(s))?.match(/\bDATE\s+([\d/]+\s+\d{1,2}:\d{2}\s*[AP]M)/i)?.[1];
 return {id,value,cabin,created,profit:profitFrom(get(/^PRICE$/i),value?.symbol),segments:withBags(legs(detail),get(/^(LUGGAGE|BAGGAGE)$/i))};
}
function readQuotes(scope){
 for(const table of scope.querySelectorAll("table")){
  const h=table.querySelector("thead tr");
  if(!h)continue;
  const headers=[...h.cells].map(c=>clean(escText(c)));
  if(!headers.includes("*IA")||!headers.includes("PRICE"))continue;
  const all=[...table.querySelectorAll("tbody tr")].filter(r=>r.getClientRects().length && r.cells[0]?.querySelector('input[type="checkbox"]:checked')).map(r=>quoteFrom([...r.cells],headers)).filter(Boolean);
  return [...new Map(all.map(q=>[q.id,q])).values()];
 }
 return [];
}
function controls(b){b.type="button";b.style.cssText="padding:7px 11px;background:var(--flx-green-soft,#eaf2ec);color:var(--flx-green-text,#214d3a);border:1px solid var(--flx-line,#c9d8cd);border-radius:7px;cursor:pointer;font:inherit"}
function returnStart(segments){
 if(segments.length<2||segments[0].from!==segments.at(-1).to)return -1;
 const cuts=[];
 for(let i=1;i<segments.length;i++){
  const a=segments[i-1],b=segments[i];
  const arrive=dayNum(a.arriveDate||a.date),depart=dayNum(b.date);
  if(arrive==null||depart==null)continue;
  let days=depart-arrive;if(days< -330)days+=366;
  const turnaround=a.to===b.from&&b.to===a.from;
  if(days>=2||(days>=0&&turnaround&&!gap(a,b)))cuts.push(i);
 }
 if(cuts.length!==1)return -1;
 const i=cuts[0];
 const continuous=part=>part.every((leg,j)=>!j||part[j-1].to===leg.from);
 return continuous(segments.slice(0,i))&&continuous(segments.slice(i))?i:-1;
}

// Airline logos are image files in icons/airlines/ (not text inside this script).
const airlineImages=Object.fromEntries(["delta", "klm", "korean"].map(k=>[k,chrome.runtime.getURL("icons/airlines/"+k+".png")]));
function airportName(code){
 const city=globalThis.FlyAirports?.[code]?.[0];
 return city?city+" ("+code+")":code;
}
function displayDate(value){
 const m=String(value||"").match(/^(\d{2})([A-Z]{3})$/i);
 if(!m)return value||"";
 const month={JAN:"January",FEB:"February",MAR:"March",APR:"April",MAY:"May",JUN:"June",JUL:"July",AUG:"August",SEP:"September",OCT:"October",NOV:"November",DEC:"December"}[m[2].toUpperCase()];
 if(!month)return value;
 const day=Number(m[1]),suffix=day>=11&&day<=13?"th":({1:"st",2:"nd",3:"rd"}[day%10]||"th");
 return day+suffix+" of "+month;
}
function timeRow(label,date,time){
 const row=make("div",label+" ");
 const b=make("strong",[displayDate(date),time].filter(Boolean).join(" \u00B7 "));
 b.style.cssText="font-size:inherit;font-weight:700";
 row.append(b);return row;
}
function directionPlane(back){
 const plane=make("span","\u2708");plane.setAttribute("aria-hidden","true");
 plane.style.cssText="display:inline-block;margin-right:5px;"+(back?"transform:scaleX(-1);":"");
 return plane;
}
function stopLabel(legs){
 if(!legs.length||legs.some((leg,i)=>i&&legs[i-1].to!==leg.from))return "";
 return ["Nonstop","One stop","Two stops"][legs.length-1]||(legs.length-1)+" stops";
}
function operatorRow(operator){
 const isDelta=/^DELTA AIR LINES\b/i.test(operator), isKlm=/^KLM\b(?!.*CITYHOPPER)/i.test(operator);
 const brand=isDelta?"delta":isKlm?"klm":"";
 const line=make("div");line.style.cssText="display:flex;align-items:center;gap:6px;margin-top:4px;color:var(--flx-muted,#526859);font-size:11px";
 if(airlineImages[brand]){
  const owner=isDelta?"Delta Air Lines":"KLM";
  const img=make("img");img.src=airlineImages[brand];img.alt="Operated by "+owner;img.title=img.alt;
  img.style.cssText="width:auto;height:15px;max-width:72px;object-fit:contain";
  line.append(img);
 } else {
  const badge=make("span","\u2708");badge.setAttribute("aria-hidden","true");
  line.append(badge,make("span",operator));
 }
 return line;
}

// Airport time zones come from FLE's shared table (airport-tz-data.js).
const airportZones=new Proxy({},{get:(_,code)=>typeof code==="string"&&globalThis.FlAirportTz?globalThis.FlAirportTz.zone(code)||undefined:undefined});
const zoneFormats=new Map();
function quoteYear(value){
 const m=String(value||"").match(/\/(\d{4})\s/);
 const n=Number(m?.[1]);
 return n>=2000&&n<=2090?n:new Date().getUTCFullYear();
}
function stamp(date,minutes,code,year){
 const zone=airportZones[code],d=Number(date?.slice(0,2)),m=months.indexOf(date?.slice(2));
 if(!zone||!minutes&&minutes!==0||m<0||d<1)return null;
 const local=Date.UTC(year,m,d,0,minutes);
 if(new Date(local).getUTCMonth()!==m)return null;
 let fmt=zoneFormats.get(zone);
 if(!fmt){
  try{fmt=new Intl.DateTimeFormat("en-GB",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});zoneFormats.set(zone,fmt);}catch{return null;}
 }
 const toLocal=(ts)=>{
  const parts=Object.fromEntries(fmt.formatToParts(ts).map(x=>[x.type,x.value]));
  return Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute);
 };
 const offsets=new Set([-30,0,30].map(h=>{const probe=local+h*3600000;return toLocal(probe)-probe;}));
 const matches=[...offsets].map(o=>local-o).filter(ts=>toLocal(ts)===local);
 return matches.length===1?matches[0]:null;
}
function timesFor(leg,year){
 const arrDate=leg.arriveDate||leg.date;
 const arrYear=year+(months.indexOf(leg.date.slice(2))===11&&months.indexOf(arrDate.slice(2))===0?1:0)-(months.indexOf(leg.date.slice(2))===0&&months.indexOf(arrDate.slice(2))===11?1:0);
 const start=stamp(leg.date,leg.depart?.minutes,leg.from,year),end=stamp(arrDate,leg.arrive?.minutes,leg.to,arrYear);
 if(start==null||end==null)return null;
 const min=(end-start)/60000;return min>=15&&min<=24*60?{start,end,min}:null;
}
function stableDuration(work,year){
 const values=[year,year+1,year+2].map(work);
 return values[0]!=null&&values.every(v=>v===values[0])?values[0]:null;
}
function flightMinutes(leg,year){return stableDuration(y=>timesFor(leg,y)?.min,year);}
function tripMinutes(legs,year){
 if(!legs.length||legs.some((leg,i)=>i&&legs[i-1].to!==leg.from))return null;
 return stableDuration(y=>{
  let current=y, prev, first;
  for(const l of legs){
   if(prev&&months.indexOf(prev.date.slice(2))===11&&months.indexOf(l.date.slice(2))===0)current++;
   const t=timesFor(l,current);if(!t)return null;
   if(prev&&(t.start<prev.end||t.start-prev.end>=86400000))return null;
   if(!first)first=t;
   prev={...t,date:l.date};
  }
  return (prev.end-first.start)/60000;
 },year);
}
function durationBadge(label,min){
 const badge=make("div",min==null?label+" not verified":"\u23F1 "+label+": "+Math.floor(min/60)+"h "+String(min%60).padStart(2,"0")+"m");
 badge.style.cssText="margin:3px 0;color:var(--flx-blue-text,#355a6c);font-size:11px;font-weight:650";
 return badge;
}

function marketingLogo(flight){
 const code=flight.split(" ")[0];
 const item={KE:["korean","Korean Air"],DL:["delta","Delta Air Lines"],KL:["klm","KLM"]}[code];
 if(!item||!airlineImages[item[0]])return null;
 const img=make("img");
 img.src=airlineImages[item[0]];img.alt=item[1]+" (flight number)";
 img.title=item[1]+" \u00b7 airline on the flight number";
 img.style.cssText="width:auto;height:12px;max-width:68px;object-fit:contain";
 return img;
}

function renderQuote(q){
 const card=make("article");card.style.cssText="padding:12px;border:1px solid var(--flx-line,#dbe8df);border-radius:12px;background:var(--flx-surface,#fff);min-width:0";
 const top=make("div");top.style.cssText="background:var(--flx-green-soft,#edf7f0);border-radius:7px;padding:7px 9px;margin-bottom:8px";
 const heading=make("h3","PQ "+q.id);heading.style.cssText="font-size:12px;font-weight:700;color:var(--flx-green-text,#315b47);margin:0 0 2px";
 const price=make("strong",money(q.value));price.style.cssText="font-size:20px;line-height:1.15;color:var(--flx-green-text,#153d2b);display:block;margin-bottom:3px";
 const names={"BUSINESS":"Business","BUSINESS CLASS":"Business","PREMIUM ECONOMY":"Premium Economy","ECONOMY":"Economy","FIRST":"First Class","FIRST CLASS":"First Class"};
 const cabin=make("div","\u25C8 "+(q.cabin?"Quote cabin: "+(names[q.cabin.toUpperCase()]||q.cabin):"Cabin not listed"));cabin.style.cssText="font-size:12px;font-weight:700;color:var(--flx-green-text,#235541)";
 const year=quoteYear(q.created),cross=returnStart(q.segments);
 const sides=cross>0?[["Outbound",q.segments.slice(0,cross)],["Return",q.segments.slice(cross)]]:[["Trip",q.segments]];
 const titleRow=make("div");titleRow.style.cssText="display:flex;justify-content:space-between;align-items:flex-start;gap:6px";
 const labels=make("div");labels.className="fle-rank-badges";labels.style.cssText="display:flex;justify-content:flex-end;flex-wrap:wrap;gap:3px";
 titleRow.append(heading,labels);top.append(titleRow);
 const priceRow=make("div");priceRow.style.cssText="display:flex;align-items:center;justify-content:space-between;gap:6px;margin:4px 0 7px";
 const brands=make("span");brands.style.cssText="display:flex;gap:5px;align-items:center;justify-content:flex-end;flex-wrap:wrap";
 const carriers=new Set();
 for(const leg of q.segments){
  const code=leg.flight.split(" ")[0];
  if(carriers.has(code))continue;carriers.add(code);
  if(brands.childNodes.length>=3)break;
  const logo=marketingLogo(leg.flight);
  if(logo)brands.append(logo);
 }
 priceRow.append(price,brands);top.append(priceRow);
 const facts=make("div");facts.style.cssText="display:grid;grid-template-columns:repeat("+sides.length+",minmax(0,1fr));gap:5px;margin-bottom:6px";
 for(const [label,part] of sides){
  const side=make("div");side.style.cssText="background:var(--flx-surface,#fff);border:1px solid var(--flx-line,#dfece2);border-radius:6px;padding:5px 7px";
  const mark=make("div");mark.style.cssText="font-size:10px;font-weight:750;white-space:nowrap";
  mark.append(directionPlane(label==="Return"),make("span",label));
  side.append(mark);
  const min=tripMinutes(part,year),count=stopLabel(part);
  if(min!=null){const time=make("strong",Math.floor(min/60)+"h "+String(min%60).padStart(2,"0")+"m");time.style.cssText="display:block;font-size:15px;line-height:1.25";time.title="Total travel time including connections";side.append(time);}
  if(count&&!(cross<0&&part[0]?.from===part.at(-1)?.to))side.append(make("small",count));
  facts.append(side);
 }
 top.append(facts,cabin);card.append(top);

 if(!q.segments.length){card.append(make("p","Flight details could not be verified from this quote."));return card;}
 const list=make("ol");list.style.cssText="padding:0;margin:0;list-style:none";
 const cabins=directionCabins(q.cabin);
 const outBags=sharedBags(cross>0?q.segments.slice(0,cross):q.segments);
 const backBags=cross>0?sharedBags(q.segments.slice(cross)):"";
 if(cross<0&&outBags)card.append(bagBadge(outBags));
 q.segments.forEach((leg,i)=>{
   if(cross>0&&(i===0||i===cross)){
    const section=make("li");
    section.style.cssText=i===cross?"list-style:none;border-top:2px solid var(--flx-line,#cfdfd5);padding:9px 0 6px;margin-top:12px":"list-style:none;padding:0 0 6px";
    const label=make("strong",i===0?"Outbound":"Inbound / Return");
    label.style.cssText="font-size:12px;color:var(--flx-green-text,#285640);letter-spacing:.02em";
    section.append(directionPlane(i===cross),label);const cabinText=i===cross?cabins.back:cabins.out; if(cabinText){const tag=make("div",cabinText);tag.style.cssText="font-weight:700;font-size:11px;color:var(--flx-green-text,#235541)";section.append(tag);}const bags=i===cross?backBags:outBags;if(bags){section.append(make("br"),bagBadge(bags));}list.append(section);
   }
   const connection=i===cross?null:gap(q.segments[i-1],leg);
   const line=make("li");line.style.cssText="margin:0 0 8px;font-size:12px;color:var(--flx-text,#334d40)";
   if(connection){
    const tag=make("div","\u23F1 "+airportName(leg.from)+" connection \u00B7 "+connection);
    tag.style.cssText="background:var(--flx-amber-soft,#fff1d8);color:var(--flx-amber-text,#6b470f);border-radius:5px;padding:4px 7px;margin-bottom:7px;font-size:11px;font-weight:700";
    line.append(tag);
   }
   const flight=make("div");flight.style.cssText="display:flex;align-items:center;justify-content:space-between;gap:6px";
   const route=make("strong",airportName(leg.from)+" \u2192 "+airportName(leg.to));route.style.cssText="font-size:13px;color:var(--flx-green-text,#173c2c);overflow-wrap:anywhere";
   const number=make("span",leg.flight);number.style.cssText="font-size:11px;color:var(--flx-muted,#526859);white-space:nowrap";
   const carrier=make("span");carrier.style.cssText="display:inline-flex;align-items:flex-end;flex-direction:column;gap:2px";const logo=marketingLogo(leg.flight);if(logo)carrier.append(logo);carrier.append(number);flight.append(route,carrier);line.append(flight);
   line.append(timeRow("Departs",leg.date,leg.depart?.label));
   line.append(durationBadge("Flight duration",flightMinutes(leg,year)));
   if(leg.arrive)line.append(timeRow("Arrives",leg.arriveDate,leg.arrive.label));
   const groupBags=cross>0&&i>=cross?backBags:outBags;if(!groupBags&&leg.bags){line.append(bagBadge(leg.bags));}
   if(leg.operator)line.append(operatorRow(leg.operator));
   list.append(line);
 });
 const details=make("details");details.style.cssText="padding-top:6px;border-top:1px solid var(--flx-line,#dbe8df)";const summary=make("summary","Flight details");summary.style.cssText="cursor:pointer;font-size:12px;font-weight:700;padding:3px 0";details.append(summary,list);card.append(details);return card;
}

function profitFrom(text,currency){
 const m=text.match(/\bProfit\s*:\s*(-?)\s*([$€£])\s*([0-9,]+)\.(\d{2})(?!\d)/i);
 if(!m||m[2]!==currency)return null;
 const cents=(Number(m[3].replace(/,/g,""))*100+Number(m[4]))*(m[1]?-1:1);
 return Number.isSafeInteger(cents)?cents:null;
}
function durationRank(q){
 const group=returnStart(q.segments),legs=q.segments,year=quoteYear(q.created);
 if(!legs.length||group<0&&legs[0].from===legs.at(-1).to)return null;
 const paths=group>0?[legs.slice(0,group),legs.slice(group)]:[legs];
 const times=paths.map(p=>tripMinutes(p,year));
 return times.some(t=>t==null)?null:{kind:paths.length,minutes:times.reduce((a,b)=>a+b,0)};
}
function rankQuotes(qs,cards,modal){
 const bar=make("div");bar.style.cssText="display:flex;flex-wrap:wrap;gap:6px;margin:6px 0";
 const status=make("div");status.setAttribute("aria-live","polite");status.style.cssText="font-size:12px;color:var(--flx-green-text,#315b47)";
 const sameCurrency=qs[0].value&&qs.every(q=>q.value?.symbol===qs[0].value.symbol);
 const times=qs.map(durationRank);
 const available=[
  {key:"Cheapest Price",values:sameCurrency?qs.map(q=>q.value.cents):[],low:true},
  {key:"Fastest",values:times[0]&&times.every(t=>t&&t.kind===times[0].kind)?times.map(t=>t.minutes):[],low:true},
  {key:"Highest Profit",values:sameCurrency?qs.map(q=>q.profit):[],low:false}
 ];
 let active="";
 const buttons=[];
 for(const item of available){
  const b=make("button",item.key==="Highest Profit"?"\u25C8 Highest Profit":item.key);
  controls(b);b.setAttribute("aria-pressed","false");
  const ok=item.values.length===qs.length&&item.values.every(Number.isFinite);
  if(!ok){b.disabled=true;b.style.opacity=".5";b.title="Comparable values must be available for all selected quotes.";}
  if(item.key==="Highest Profit"&&ok)b.title="Internal comparison only";
  buttons.push(b);bar.append(b);
   if(ok){
    const best=item.low?Math.min(...item.values):Math.max(...item.values);
    cards.forEach((card,i)=>{
     if(item.values[i]!==best)return;
     const tag=make("span",item.key);
     tag.style.cssText="font-size:9px;font-weight:700;background:var(--flx-green-soft,#d8eee0);color:var(--flx-green-text,#205b42);padding:2px 5px;border-radius:10px";
     card.querySelector(".fle-rank-badges")?.append(tag);
    });
   }
  b.addEventListener("click",()=>{
   active=active===item.key?"":item.key;
   const target=item.low?Math.min(...item.values):Math.max(...item.values);
   const winners=[];
   cards.forEach((card,i)=>{
    const on=Boolean(active)&&item.values[i]===target;
    card.style.boxShadow=on?"inset 0 0 0 2px #16835d":"";
    if(on)winners.push("PQ "+qs[i].id);
   });
   buttons.forEach((button,i)=>button.setAttribute("aria-pressed",String(available[i].key===active)));
   status.textContent=active?active+": "+winners.join(", ")+(winners.length>1?" (tie)":""):"";
  });
 }
 const toolbar=make("div");toolbar.style.cssText="position:sticky;top:0;z-index:3;background:var(--flx-surface,#fff);padding:3px 0 5px;border-bottom:1px solid var(--flx-line,#dce7df)";toolbar.append(bar,status);modal.append(toolbar);
}

function open(scope){
 const qs=readQuotes(scope);
 document.getElementById(dlgId)?.remove();
 const modal=make("dialog");modal.id=dlgId;modal.setAttribute("aria-label","Compare Quotes");
 modal.style.cssText="width:min(1350px,95vw);max-height:85vh;border:1px solid var(--flx-line,#d5ded7);border-radius:14px;padding:22px;color:var(--flx-text,#26352d);box-shadow:0 12px 38px #1234;overflow:auto";
 // It grows out of its button, and shrinks away when closed. The page is free again the moment it's
 // closed: what fades is only a picture of it that can't be clicked (fle-motion.js).
 const M=globalThis.FlyMotion;let at=null;
 const seen=()=>{at=modal.getBoundingClientRect();};
 const x=make("button","Close");controls(x);x.style.float="right";x.addEventListener("click",()=>{seen();modal.close();});
 modal.addEventListener("cancel",seen);
 modal.append(x,make("h2","Compare Quotes"));
 modal.addEventListener("close",()=>{
  if(!M||!at||!at.width||!modal.isConnected){modal.remove();return;}
  const back=getComputedStyle(modal).backgroundColor, scrolled=modal.scrollTop;
  modal.removeAttribute("id");modal.setAttribute("aria-hidden","true");modal.inert=true;
  Object.assign(modal.style,{display:"block",position:"fixed",inset:"auto",left:at.left+"px",top:at.top+"px",width:at.width+"px",height:at.height+"px",maxWidth:"none",maxHeight:"none",boxSizing:"border-box",margin:"0",pointerEvents:"none",zIndex:"2147483000",background:back});
  modal.scrollTop=scrolled;
  M.play(modal,M.calm()?[{opacity:0}]:[{opacity:0,scale:0.96}],{duration:120,easing:"ease-out",fill:"forwards"});
  setTimeout(()=>modal.remove(),120);
 },{once:true});
 document.body.append(modal);
 if(qs.length<2||qs.length>5){
  const message=qs.length>5?"You selected "+qs.length+" quotes. Leave up to five checked, then click Compare Quotes again.":"Check the boxes in the first column for two to five quotes, then click Compare Quotes.";
  modal.append(make("p",message));appear();return;
 }
 const scroll=make("div");scroll.style.cssText="overflow-x:auto;margin-top:12px;padding-bottom:8px";
 scroll.setAttribute("tabindex","0");scroll.setAttribute("aria-label","Selected quotes side by side");
 const grid=make("div");grid.style.cssText="display:grid;grid-template-columns:repeat("+qs.length+",minmax(230px,1fr));gap:12px";
 const cards=qs.map(renderQuote);rankQuotes(qs,cards,modal);grid.append(...cards);
 scroll.append(grid);modal.append(scroll);
 appear();
 function appear(){modal.showModal();if(M)M.grow(modal,document.getElementById(btnId));}
}

let timer;
function refresh(){timer=null;
 const scope=/^\/leads\/\d+\/?$/.test(location.pathname)?document.getElementById("kt_price_quotes_tab"):null;
 const head=scope&&[...scope.querySelectorAll("h1,h2,h3,h4,h5,[role=heading]")].find(n=>clean(escText(n)).toLowerCase()==="price quotes");
 let b=document.getElementById(btnId);
 if(!head){b?.remove();document.getElementById(dlgId)?.remove();return;}
 if(!b){b=make("button");b.id=btnId;b.type="button";b.className="flx-pill";
  const NS="http://www.w3.org/2000/svg",svg=document.createElementNS(NS,"svg"),p=document.createElementNS(NS,"path");
  for(const [k,v] of Object.entries({viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":"2","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true"}))svg.setAttribute(k,v);
  p.setAttribute("d","M4 5h6v14H4z M14 5h6v14h-6z");svg.append(p);b.append(svg,make("span","Compare quotes"));b.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();open(scope);});head.insertAdjacentElement("afterend",b);}
}
function schedule(){if(!timer)timer=setTimeout(refresh,100)}
new MutationObserver(schedule).observe(document.documentElement,{childList:true,subtree:true});
window.addEventListener("popstate",schedule);schedule();
})();