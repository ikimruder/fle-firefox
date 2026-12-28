(() => {
  "use strict";
  (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('later-on'); // fle-selfcheck.js
  const KEY = "fleLaterOnV1";
  const SAFE = /^\d{4,12}$/;
  const detail = /^\/leads\/(\d{4,12})\/?$/;
  const list = /^\/leads\/?$/;
  const get = (id) => document.getElementById(id);
  const make = (tag, label) => { const e = document.createElement(tag); if (label) e.textContent = label; return e; };
  const VIEW_KEY="fleLaterSelectedV1";
  function readView() { try { return sessionStorage.getItem(VIEW_KEY)==="1"; } catch { return false; } }
  function selectView(on) {
    open=on;
    try { if(on) sessionStorage.setItem(VIEW_KEY,"1"); else sessionStorage.removeItem(VIEW_KEY); } catch {}
  }
  let saved = {}, open = readView(), ready = false, busy = false, timer, enriching = false;
  const local = chrome.storage.local;
  const laterButtonId = "fle-later-tab";
  const paneId = "fle-later-pane";
  const actionId = "fle-later-action";
  function schedule() { if (!timer) timer = setTimeout(() => { timer = null; draw(); }, 80); }
  const cairo=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Cairo",year:"numeric",month:"2-digit",day:"2-digit"});
  function todayInCairo(now=new Date()) {
    const p=Object.fromEntries(cairo.formatToParts(now).map(x=>[x.type,x.value]));
    return p.year+"-"+p.month+"-"+p.day;
  }
  function validDate(value) {
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value||"")) return false;
    if(value<"2000") return false; // a year half typed: 0002, 0020, 0202
    const d=new Date(value+"T00:00:00Z");
    return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===value;
  }
  // A date box typed into goes through 0002-01-08, 0020-…, 0202-… before 2027, and is empty while a part of
  // it is being retyped. onSet gets only real dates; "" (cleared) only once it stays empty for a moment or
  // you leave the box, so retyping the day doesn't lose the reminder and its time.
  const CLEAR_AFTER_MS=1200;
  function watchDate(input,onSet) {
    let clearing=0,last=input.value;
    const stop=()=>{clearTimeout(clearing);clearing=0;};
    const set=v=>{stop();if(v===last)return;last=v;onSet(v);};
    input.addEventListener("focus",()=>{if(!clearing)last=input.value;});
    input.addEventListener("change",()=>{
      stop();
      if(validDate(input.value)) set(input.value);
      else if(!input.value) clearing=setTimeout(()=>{if(!input.value)set("");},CLEAR_AFTER_MS);
    });
    input.addEventListener("blur",()=>{
      if(clearing&&!input.value) set("");
      else if(input.value&&!validDate(input.value)) input.value=last; // left half typed
      stop();
    });
  }
  const pageTheme=()=>document.documentElement.getAttribute("data-theme")==="dark"?"dark":"light"; // the CRM's mode
  const RT=globalThis.FlyRemindTime;
  const validTime=v=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v||"");
  // 1.5.1: a reminder can have a time (Cairo clock); remind-time.js says when it's due.
  function dueStatus(item,today) {
    const date=item&&item.reminderDate;
    if(RT) return RT.status(item);
    if(!validDate(date)) return {order:3,label:""};
    if(date<today) return {order:0,label:"Overdue"};
    if(date===today) return {order:1,label:"Due today"};
    return {order:2,label:""};
  }
  const sortKey=item=>RT?RT.sortKey(item):(validDate(item.reminderDate)?item.reminderDate:"9999-99-99");
  // Undo (fle-undo.js): a lead taken off Later On (whole) or a cleared reminder comes back as it was,
  // with the lead page's follow-up date. Nothing is overwritten if it was set again meanwhile.
  const nameOf=(item,id)=>{const n=String(item&&item.name||"").trim();return n?"\u201c"+(n.length>32?n.slice(0,31)+"\u2026":n)+"\u201d":"Lead "+id;};
  function undoBar(text,restoreFn){ try{ globalThis.FlyUndo&&globalThis.FlyUndo.show(text,restoreFn); }catch{} }
  function restore(id,item,date,whole){
    return local.get(KEY).then(({[KEY]:store})=>{
      const next={...(store||{})};
      if(whole){ if(next[id]) return; next[id]=item; }
      else {
        if(!next[id]||next[id].reminderDate) return;
        const back={...next[id]};
        for(const k of ["reminderDate","reminderTime","reminderIn","reminderNote","reminderSetAt"]) if(item[k]) back[k]=item[k];
        next[id]=back;
      }
      const writes={[KEY]:next};
      if(validDate(date)) writes["fleSentFollowOn:"+id]=date;
      return local.set(writes).then(()=>{saved=next;schedule();});
    });
  }
  // value: a date ("" clears the reminder, time too), or {date,time} (a time needs a date: today if none).
  function saveReminder(id,value,tries=0) {
    const set=typeof value==="object"&&value?value:{date:value};
    if(set.time&&!set.date) set.date=saved[id]?.reminderDate||(RT?RT.wall(Date.now(),RT.zoneOf(withMode(saved[id]||{},set.mode))).date:todayInCairo());
    if(!ready||!SAFE.test(id)||!saved[id]||(set.date&&!validDate(set.date))||(set.time&&!validTime(set.time))) return;
    if(busy){if(tries<30)setTimeout(()=>saveReminder(id,value,tries+1),100);return;} // another save is on its way: right after it
    const value2=set.date||"";
    busy=true;
    local.get(KEY).then(({[KEY]:existing})=>{
      const next={...(existing||{})};
      if(!next[id]) return;
      const item={...next[id]}, before={...next[id]};
      const mode=withMode(item,set.mode); // before the date: a new reminder may start on the client's clock
      if(value2){item.reminderDate=value2;item.reminderSetAt=Date.now();} else clearReminder(item);
      if(!value2&&before.reminderDate) undoBar("Reminder cleared for "+nameOf(before,id),()=>restore(id,before,before.reminderDate,false));
      if(value2&&"time" in set){ if(set.time) item.reminderTime=set.time; else delete item.reminderTime; }
      if(value2&&mode.reminderIn) item.reminderIn=mode.reminderIn; else delete item.reminderIn;
      next[id]=item;
      // The lead page's follow-up date shows the same date (fle-sent-follow-trial.js).
      const follow="fleSentFollowOn:"+id;
      return local.set({[KEY]:next}).then(()=>{saved=next;return value2?local.set({[follow]:value2}):local.remove(follow);});
    }).catch(()=>{window.alert("Could not save the reminder. Please try again.");})
      .finally(()=>{busy=false;schedule();});
  }
  // Its note ("What about?", 1.7) goes with it; reminderSetAt says when it was set (background.js: no
  // "in 10 minutes" for one set for a few minutes from now).
  function clearReminder(item) { for(const k of ["reminderDate","reminderTime","reminderIn","reminderNote","reminderSetAt"]) delete item[k]; }
  // Whose clock: an explicit choice ('client' / 'me'); a reminder from before keeps yours; a new one (no
  // date yet) starts on the client's when their time zone is known ("call me at 3 tomorrow").
  function withMode(item,mode) {
    if(mode==="client"||mode==="me") return {reminderIn:mode};
    if(item.reminderIn) return {reminderIn:item.reminderIn};
    return !item.reminderDate&&RT&&RT.validZone(item.clientZone)?{reminderIn:"client"}:{};
  }
  // [ My time | Client time ] for a lead whose time zone is known; mode() says which is on.
  function modeToggle(zone,mode,onPick) {
    const box=make("span");
    box.className="fle-when-mode";
    box.setAttribute("role","group");
    box.setAttribute("aria-label","Whose time");
    box.style.cssText="display:inline-flex;margin-inline-start:4px;border:1px solid var(--flx-line,#d9e1ea);border-radius:6px;overflow:hidden;vertical-align:middle";
    for(const [value,text,title] of [["me","My time","The date and time are on your clock (Cairo)"],["client","Client time","The date and time are on the client’s clock ("+RT.place(zone)+")"]]){
      const b=make("button",text);
      b.type="button";b.title=title;b.dataset.mode=value;
      const on=mode()===value;
      b.setAttribute("aria-pressed",String(on));
      b.style.cssText="all:unset;cursor:pointer;padding:4px 9px;font:inherit;font-size:12.5px;white-space:nowrap;"+(on?"background:#335b4e;color:#fff":"color:inherit");
      // (a date or time box keeping the focus would hold back the redraw with the new line)
      b.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();document.activeElement?.blur?.();if(mode()!==value)onPick(value);});
      box.append(b);
    }
    return box;
  }
  function inFollowUp() {
    return list.test(location.pathname) && new URLSearchParams(location.search).get("view") === "followup";
  }
  function configureButton(btn) { btn.type = "button"; btn.style.cssText = "cursor:pointer;border:1px solid var(--flx-line,#b8c5ce);border-radius:6px;padding:5px 11px;background:var(--flx-surface,#fff);color:var(--flx-text,#263749);font:inherit"; }
  const cols=[
    ["created","Created At"],["assigned","Assigned On"],["wait","Lead Wait Time"],["agent","Agent"],
    ["clientType","Client Type"],["client","Client"],["request","Request Details"],["conversion","Conversion"],["reached","Reached"],
    ["profit","Profit"],["status","Status"]
  ];
  const nativePanels="[id^=kt_tab_pane_]";
  const cls="fle-later-only-view";
  function useDedicatedPane(on) {
    if (on && !get("fle-later-view-style")) {
      const css=make("style");
      css.id="fle-later-view-style";
      css.textContent=`
        body.${cls} ${nativePanels} {display:none!important}
        body.${cls} #${laterButtonId}[aria-expanded="true"] {
          position:relative;color:var(--flx-green-text,#284f43)!important;
        }
        body.${cls} #${laterButtonId}[aria-expanded="true"]::after {
          content:"";position:absolute;inset-inline:0;bottom:0;
          height:1px;background:var(--flx-green-text,#284f43);pointer-events:none;
        }
        body.${cls} li>a[href*="#kt_tab_pane_"] {border-bottom-color:transparent!important}
        body.${cls} li>a[href*="#kt_tab_pane_"]::after {border-bottom-color:transparent!important;background-color:transparent!important}
      `;
      document.documentElement.append(css);
    }
    document.body?.classList.toggle(cls,on);
  }
  const visualKeys=new Set(["clientType","conversion","reached","profit","status"]);
  const classClean = v => typeof v==="string" ? v.replace(/[^a-zA-Z0-9_:\- /]/g,"").slice(0,350) : "";
  const colorClean = v => /^(?:rgba?\([0-9.,%\s]+\)|#[a-fA-F0-9]{3,8}|transparent|currentcolor)$/i.test(v||"") ? v : "";
  const svgNS="http://www.w3.org/2000/svg";
  const iconTags=new Set(["svg","path","circle","ellipse","rect","line","polyline","polygon","g"]);
  const iconAttrs=["viewBox","d","cx","cy","r","rx","ry","x","y","width","height","x1","x2","y1","y2","points","stroke-width","stroke-linecap","stroke-linejoin","fill-rule","fill","stroke","transform"];
  function saveIcon(el,depth=0) {
    const t=el.localName;
    if(!iconTags.has(t)||depth>5) return null;
    const attrs={};
    for(const attr of iconAttrs) {
      const v=el.getAttribute(attr);
      if(v && v.length<7500 && (attr==="fill"||attr==="stroke" ? colorClean(v)||v==="none" : /^[a-zA-Z0-9.,() +\-]+$/.test(v))) attrs[attr]=v;
    }
    const kids=[...el.children].slice(0,16).map(c=>saveIcon(c,depth+1)).filter(Boolean);
    return {t,attrs,kids,c:classClean(el.getAttribute("class"))};
  }
  function drawIcon(icon,depth=0) {
    if(!icon||!iconTags.has(icon.t)||depth>5) return null;
    const el=document.createElementNS(svgNS,icon.t);
    for(const [k,v] of Object.entries(icon.attrs||{})) {
      if(iconAttrs.includes(k)&&typeof v==="string"&&v.length<7500&&(k==="fill"||k==="stroke"?colorClean(v)||v==="none":/^[a-zA-Z0-9.,() +\-]+$/.test(v))) el.setAttribute(k,v);
    }
    if(icon.c) el.setAttribute("class",classClean(icon.c));
    for(const kid of (icon.kids||[]).slice(0,16)){const child=drawIcon(kid,depth+1);if(child)el.append(child);}
    return el;
  }
  function visualFor(el) {
    const ours=e=>e.closest(".flx-expert,.flx-follow,.flx-age"); // FLE's own marks in the cell aren't part of it
    const badge=el.querySelector('[class*="badge"],[class*="label"]') || [...el.children].find(c=>!ours(c)) || el;
    const icon=[...el.querySelectorAll("svg")].find(s=>!ours(s));
    const fontIcon=el.querySelector("i,[class*=fa-],[class*=ki-]");
    const iconBox=(icon||fontIcon)?.getBoundingClientRect();
    const req=el.querySelector(".flx-req");
    const requestParts=req?[...req.childNodes].map(n=>({text:n.textContent||"",c:n.nodeType===1?classClean(n.getAttribute("class")):""})).filter(x=>x.text):[];
    const style=window.getComputedStyle(badge);
    const tooltip=[...el.querySelectorAll("[title],[data-bs-original-title],[aria-label]")].find(t=>!ours(t));
    return {
      cell:classClean(el.getAttribute("class")),
      badge:classClean(badge===el?"":badge.getAttribute("class")),
      fg:colorClean(style.color),bg:colorClean(style.backgroundColor),theme:pageTheme(),
      icon:icon?saveIcon(icon):null,
      iconW:iconBox?.width?Math.max(11,Math.min(22,Math.round(iconBox.width))):undefined,
      iconH:iconBox?.height?Math.max(11,Math.min(22,Math.round(iconBox.height))):undefined,
      requestParts,
      fontIcon:classClean(fontIcon?.getAttribute("class")),
      label:(tooltip?.getAttribute("title")||tooltip?.getAttribute("data-bs-original-title")||tooltip?.getAttribute("aria-label")||"").slice(0,100)
    };
  }
  function paintCell(td,data,value) {
    if(!data){td.textContent=value;return;}
    td.className=classClean(data.cell);
    const label=make("span");
    label.className=classClean(data.badge);
    // The CRM's own colours, as they were on the list. Without a background of its own (plain text) they only
    // fit the mode they were saved in: white text saved in dark mode would vanish in light mode.
    const solid=colorClean(data.bg)&&!/^(?:transparent|rgba\([^)]*,\s*0(?:\.0+)?\))$/i.test(data.bg);
    if(data.fg&&(solid||data.theme===pageTheme())) label.style.color=colorClean(data.fg);
    if(solid) label.style.backgroundColor=colorClean(data.bg);
    if(data.label) label.title=data.label;
    if(Array.isArray(data.requestParts)&&data.requestParts.length) {
      label.className="flx-req";
      for(const p of data.requestParts){
        if(!p.c){label.append(document.createTextNode(p.text));continue;}
        const n=make("span",p.text);n.className=classClean(p.c);label.append(n);
      }
      td.append(label);return;
    }
    const icon=drawIcon(data.icon);
    const w=Math.min(22,Number(data.iconW)||16), h=Math.min(22,Number(data.iconH)||16);
    if(icon){icon.setAttribute("aria-hidden","true");icon.style.cssText="display:inline-block;vertical-align:middle;width:"+w+"px;height:"+h+"px;max-width:"+w+"px;max-height:"+h+"px";label.append(icon);}
    else if(data.fontIcon){const i=make("i");i.className=classClean(data.fontIcon);i.setAttribute("aria-hidden","true");i.style.cssText="font-size:"+h+"px;vertical-align:middle";label.append(i);}
    if(value!=="—"||!(icon||data.fontIcon)) label.append(document.createTextNode(value!=="—"?value:data.label&&!icon&&!data.fontIcon?data.label:value));
    if((icon||data.fontIcon)&&value==="—"&&data.label) label.setAttribute("aria-label",data.label);
    td.append(label);
  }
  // Read only native rows that the CRM has already rendered; never fetch another route.
  const rowCacheKey="fleLaterSourceV1";
  const aliases={
    created:["created","created date","created on"],assigned:["assigned","assigned at","assigned date"],
    wait:["wait time"],clientType:["type","customer type"],client:["client name","customer","customer name","lead","lead name"],
    request:["request","details","lead details"],reached:["reach status"],status:["follow up status","follow-up status"]
  };
  const normHeader=s=>s.trim().toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
  function nativeTables(){
    return [...document.querySelectorAll("table")].filter(t=>!t.closest("#"+paneId));
  }
  function rowInfo(tr,table){
    const head=table.querySelector("thead tr");
    if(!head) return null;
    const headers=[...head.cells].map(c=>normHeader(c.innerText||c.textContent));
    const idx=Object.fromEntries(cols.map(([k,h])=>[k,headers.findIndex(text=>[h,...(aliases[k]||[])].map(normHeader).includes(text))]));
    if(idx.client<0 || (idx.created<0&&idx.assigned<0&&idx.request<0)) return null;
    const fields={},appearance={};
    for(const [k] of cols){
      const el=tr.cells[idx[k]];
      if(!el) continue;
      const source=k==="request"?el.querySelector(".flx-req")||el:el;
      const ours=k==="profit"?el.querySelector(".flx-follow"):k==="status"?el.querySelector(".flx-age"):null; // FLE's own words in the cell
      const val=(ours?[...el.childNodes].filter(n=>!ours.isSameNode(n)).map(n=>n.textContent).join(" "):source.innerText||source.textContent).replace(/\s+/g," ").trim().slice(0,350);
      if(val&&!/^(?:[—–-]|loading[.…]*)$/i.test(val)) fields[k]=val;
      if(visualKeys.has(k)||k==="request"){
        const v=visualFor(el);
        if(fields[k]||v.icon||v.fontIcon||v.label||v.requestParts.length) appearance[k]=v;
        if(k==="clientType"&&!fields[k]&&v.label) fields[k]=v.label;
      }
    }
    const zone=zoneOf(tr.querySelector('a[href^="tel:"]')?.getAttribute("href"));
    return Object.keys(fields).length||Object.keys(appearance).length?{fields,appearance,...(zone?{zone}:{})}:null;
  }
  // The client's time zone from their phone number (client-time.js), for "their 10 AM" picks.
  function zoneOf(tel) {
    try { const z=tel&&globalThis.FlyClientTime?.lookup(tel).zone; return z&&(!RT||RT.validZone(z))?z:""; } catch { return ""; }
  }
  function nativeRowId(tr){
    const ids=new Set([...tr.querySelectorAll("a[href]")].filter(a=>a.origin===location.origin)
      .map(a=>a.pathname.match(detail)?.[1]).filter(Boolean));
    return ids.size===1?[...ids][0]:null;
  }
  function mergeInfo(item,info){
    const fields={...item.fields,...info.fields},appearance={...item.appearance};
    for(const [k,v] of Object.entries(info.appearance||{})){
      const old=appearance[k], sameField=!info.fields?.[k]||info.fields[k]===item.fields?.[k];
      if(sameField&&(old?.icon||old?.fontIcon)&&!v.icon&&!v.fontIcon) continue;
      appearance[k]=v;
    }
    return {...item,fields,appearance,...(info.zone?{clientZone:info.zone}:{})};
  }
  function captureSourceRow(event){
    if(!list.test(location.pathname)) return;
    const a=event.target.closest?.("a[href]");
    const id=a?.origin===location.origin&&a.pathname.match(detail)?.[1];
    const row=a?.closest("tbody tr"),table=row?.closest("table");
    if(!id||!row||!table||table.closest("#"+paneId)||nativeRowId(row)!==id) return;
    const info=rowInfo(row,table);
    if(!info) return;
    // Remember only the single row the user opened. Use the extension store so a new
    // browser tab can receive it. Discard unused snapshots shortly after navigation.
    const key=rowCacheKey, at=Date.now();
    void local.set({[key]:{...info,id,at}}).then(()=>setTimeout(async()=>{
      try{ const v=(await local.get(key))[key]; if(v?.at===at) await local.remove(key); }catch{}
    },15*60000)).catch(()=>{});
  }
  window.addEventListener("click",captureSourceRow,true);
  window.addEventListener("auxclick",captureSourceRow,true);
  function collectVisibleMetadata(){
    if(open||enriching||busy||!ready||!list.test(location.pathname)||!Object.keys(saved).length) return;
    const found={};
    for(const table of nativeTables()){
      // A mounted native pane hidden by Later On still contains already-rendered rows.
      // Ignore other hidden tables, and do not visit other pages in the background.
      if(!table.getClientRects().length) continue;
      for(const tr of table.querySelectorAll("tbody tr")){
        if(tr.closest("table")!==table) continue;
        const id=nativeRowId(tr);
        if(!id||!saved[id]) continue;
        const info=rowInfo(tr,table);
        if(info&&JSON.stringify(mergeInfo(saved[id],info))!==JSON.stringify(saved[id])) found[id]=info;
      }
    }
    if(!Object.keys(found).length) return;
    enriching=true;
    local.get(KEY).then(({[KEY]:existing})=>{
      const next={...(existing||{})};
      let changed=false;
      for(const [id,info] of Object.entries(found)){
        if(!next[id]) continue;
        const merged=mergeInfo(next[id],info);
        if(JSON.stringify(merged)===JSON.stringify(next[id])) continue;
        next[id]=merged; changed=true;
      }
      if(changed&&!busy) return local.set({[KEY]:next}).then(()=>{saved=next;});
    }).catch(()=>{}).finally(()=>{enriching=false;schedule();});
  }
  function closePane() {
    selectView(false);
    useDedicatedPane(false);
    get(paneId)?.remove();
    get(laterButtonId)?.setAttribute("aria-expanded", "false");
  }
  window.addEventListener("click",event=>{
    const nativeTab=event.target.closest?.("a[href]");
    if(open&&event.isTrusted&&nativeTab&&/^#kt_tab_pane_\d+$/.test(nativeTab.hash)&&nativeTab.closest("li")) closePane();
  },true);
  function tryWrite(id, remove, name) {
    if (busy || !ready || !SAFE.test(id)) return;
    busy = true;
    if (remove) fadeRow(id);
    const cacheKey=rowCacheKey;
    const follow="fleSentFollowOn:"+id;
    local.get(remove?[KEY,follow]:[KEY,cacheKey]).then((got) => {
      const store=got[KEY], snapshot=remove?null:got[cacheKey];
      const gone=remove&&store&&store[id]?{...store[id]}:null, goneDate=remove?got[follow]:"";
      const next = {...(store || {})};
      if (remove) delete next[id];
      else {
        const item=next[id]||{name:name||"",savedAt:Date.now()};
        next[id]=snapshot?.id===id&&snapshot.at&&Date.now()-snapshot.at<15*60000?mergeInfo(item,snapshot):item;
      }
      return local.set({[KEY]:next}).then(() => {
        saved=next;
        if (remove) void local.remove(follow).catch(()=>{});
        if (gone) undoBar(nameOf(gone,id)+" removed from Later On",()=>restore(id,gone,goneDate,true));
        if(snapshot?.id===id) void local.get(cacheKey).then(r=>{
          if(r[cacheKey]?.at===snapshot.at) return local.remove(cacheKey);
        }).catch(()=>{});
      });
    }).catch(() => { unfade(); window.alert("Later On could not save. Please try again."); })
      .finally(() => {busy = false; schedule();});
  }
  const localValue="__fle_later_local_only__";
  const originalValue=new WeakMap();
  const swallowChange=new WeakSet();
  function isFollowStatusSelect(select) {
    const labels=[...select.options].filter(o=>o.value!==localValue).map(o=>o.textContent.trim().replace(/\s+/g," ").toLowerCase());
    return labels.includes("select status") && labels.includes("potential") && labels.includes("50x50") &&
      labels.includes("follow up") && labels.includes("junk");
  }
  function readName() {
    const s=document.title.replace(/\s*[-|]\s*Avia CRM.*$/i,"").trim();
    return /^(lead details|avia crm|leads)$/i.test(s) ? "" : s.slice(0,100);
  }
  let decoratedSelect=null;
  // The menu's own text ("Follow up") is hidden while "Later On" is written over it. Set on the element
  // itself: the CRM forces its text colour in dark mode (color:…!important), which beat a style rule and
  // left both texts on top of each other.
  function showSelectText(select) {
    select.removeAttribute("data-fle-later-display");
    for(const p of ["color","transition","--fle-later-text"]) select.style.removeProperty(p);
  }
  function hideSelectText(select) {
    // Its real colour, from a copy (the menu itself may already be hidden, or still fading between themes).
    const probe=select.cloneNode(false);
    probe.removeAttribute("id");probe.removeAttribute("data-fle-later-display");
    probe.style.cssText="position:absolute;visibility:hidden;pointer-events:none;transition:none";
    select.after(probe);
    const color=window.getComputedStyle(probe).color;
    probe.remove();
    select.style.setProperty("--fle-later-text",color);
    select.style.setProperty("transition","none","important");
    select.style.setProperty("color","transparent","important");
    select.setAttribute("data-fle-later-display",pageTheme());
    return color;
  }
  function resetDetailDisplay() {
    if(decoratedSelect) showSelectText(decoratedSelect);
    decoratedSelect=null;
    get(actionId)?.remove();
    window.removeEventListener("resize",schedule);
  }
  function drawDetail() {
    const d=location.pathname.match(detail);
    if(!d||!ready){resetDetailDisplay();return;}
    const candidates=[...document.querySelectorAll("select")].filter(s=>isFollowStatusSelect(s) && s.getClientRects().length);
    if(candidates.length!==1){resetDetailDisplay();return;}
    const select=candidates[0], marked=!!saved[d[1]];
    let option=select.querySelector('option[data-fle-later-on]');
    if(!option) {
      option=make("option","Later On");
      option.value=localValue;
      option.setAttribute("data-fle-later-on","");
      option.title="FLE’s own list (synced to your Drive). The CRM status doesn’t change.";
      select.append(option);
    }
    const optionLabel=marked?"Later On ✓":"Later On";
    if(option.textContent!==optionLabel) option.textContent=optionLabel;
    if(select.value!==localValue) originalValue.set(select,select.value);
    if(!marked){resetDetailDisplay();return;}
    if(decoratedSelect&&decoratedSelect!==select) resetDetailDisplay();
    const host=select.offsetParent;
    if(!host){resetDetailDisplay();return;}
    if(!get("fle-later-display-style")){
      const style=make("style");
      style.id="fle-later-display-style";
      style.textContent="select[data-fle-later-display] option{color:var(--fle-later-text,CanvasText)!important}"; // the open list stays readable
      document.documentElement.append(style);
    }
    let label=get(actionId);
    const computed=window.getComputedStyle(select);
    if(!label){
      label=make("span","Later On");
      label.id=actionId;
      label.setAttribute("role","status");
      label.title="On your Later On list (synced to your Drive). The CRM status doesn’t change.";
      label.style.cssText="position:absolute;pointer-events:none;display:flex;align-items:center;white-space:nowrap;overflow:hidden;z-index:1;box-sizing:border-box";
    }
    const update=(key,value)=>{ if(label.style[key]!==value) label.style[key]=value; };
    update("left",select.offsetLeft+"px");
    update("top",select.offsetTop+"px");
    update("width",Math.max(0,select.offsetWidth-26)+"px");
    update("height",select.offsetHeight+"px");
    update("paddingLeft",computed.paddingLeft);
    update("font",computed.font);
    // First time, or the CRM switched between light and dark (or redrew the menu).
    if(select.getAttribute("data-fle-later-display")!==pageTheme()||select.style.getPropertyPriority("color")!=="important") update("color",hideSelectText(select));
    if(label.parentElement!==host) host.append(label);
    decoratedSelect=select;
    window.addEventListener("resize",schedule);
  }
  function captureLocalChoice(event) {
    const select=event.target;
    if(!select||select.tagName!=="SELECT"||!originalValue.has(select)) return;
    const d=location.pathname.match(detail);
    if(!d) return;
    if(select.value!==localValue) {
      if(event.type==="change" && swallowChange.has(select)) {
        event.stopImmediatePropagation();
        swallowChange.delete(select);
      } else {
        originalValue.set(select,select.value);
      }
      return;
    }
    event.stopImmediatePropagation();
    select.value=originalValue.get(select);
    if(event.type==="input") {
      swallowChange.add(select);
      setTimeout(()=>swallowChange.delete(select),0);
    }
    if(!saved[d[1]]) tryWrite(d[1],false,readName());
  }
  window.addEventListener("input",captureLocalChoice,true);
  window.addEventListener("change",captureLocalChoice,true);
  function drawList() {
    if (!inFollowUp()) { closePane(); get(laterButtonId)?.closest("li")?.remove(); return;}
    const junk=[...document.querySelectorAll("a[href]")].find(a=> (a.hash === "#kt_tab_pane_4" || /^junk\s*\d*$/i.test(a.textContent.trim())) && a.closest("li"));
    // A temporary CRM redraw must not change the active view.
    if (!junk) { if(open) useDedicatedPane(true); return; }
    const li=junk.closest("li"), strip=li.parentElement;
    let btn=get(laterButtonId);
    if(btn&&btn.closest("li")?.parentElement!==strip) { btn.closest("li")?.remove(); btn=null; }
    if (!btn) {
      const wrap=make("li");
      btn=make("button"); btn.id=laterButtonId; configureButton(btn);
      const style=window.getComputedStyle(junk);
      for(const prop of ["fontFamily","fontSize","fontWeight","lineHeight","letterSpacing","color","paddingTop","paddingRight","paddingBottom","paddingLeft","borderRadius","borderTop","borderRight","borderBottom","borderLeft","backgroundColor","verticalAlign"]) {
        if(style[prop]) btn.style[prop]=style[prop];
      }
      btn.style.display="inline-block";
      btn.setAttribute("aria-controls",paneId);
      btn.setAttribute("aria-expanded","false");
      btn.addEventListener("click",e=>{
        e.preventDefault();e.stopImmediatePropagation();
        if(!open){collectVisibleMetadata();selectView(true);}
        drawList();
      });
      wrap.append(btn); li.after(wrap);
    }
    const today=todayInCairo();
    const entries=Object.entries(saved).filter(([id,item])=>SAFE.test(id)&&item).sort((a,b)=>{
      const x=a[1],y=b[1];
      return dueStatus(x,today).order-dueStatus(y,today).order ||
        sortKey(x).localeCompare(sortKey(y)) || (y.savedAt||0)-(x.savedAt||0);
    });
    const due=entries.filter(([,item])=>dueStatus(item,today).order===1).length;
    const overdue=entries.filter(([,item])=>dueStatus(item,today).order===0).length;
    const label="Later On ("+entries.length+")"+(due+overdue?" · "+(due+overdue)+" due":"");
    if (btn.textContent !== label) btn.textContent=label;
    btn.disabled=!ready;
    if (!open) return;
    useDedicatedPane(true);
    btn.setAttribute("aria-expanded","true");
    let pane=get(paneId);
    if (!pane) {
      pane=make("section"); pane.id=paneId; pane.setAttribute("aria-label","Later On follow-ups");
      pane.style.cssText="padding:14px;border:1px solid var(--flx-line,#d5dce3);border-radius:8px;margin:10px 0;background:var(--flx-surface,#fff)";
    }
    if(strip.nextElementSibling!==pane) strip.after(pane);
    const rev=JSON.stringify([today,pageTheme(),globalThis.FlFeatures?globalThis.FlFeatures.on("leadsExtras"):true,entries,entries.map(([,item])=>dueStatus(item,today).label)]);
    if(["date","time"].includes(document.activeElement?.type)&&pane.contains(document.activeElement)) return;
    if(pane.dataset.rev===rev) return;
    pane.dataset.rev=rev;
    const M=globalThis.FlyMotion, hadRows=!!pane.querySelector("tbody");
    const heading=make("h3","Later On");
    const note=make("p",entries.length ? "Due today: "+due+" · Overdue: "+overdue+" · With a time, FLE reminds you 10 minutes before and at the time (on your clock or the client’s). Synced to your Drive with your templates." : "No saved leads yet. Choose Later On from a lead's follow-up menu.");
    const scroller=make("div"); scroller.style.overflowX="auto";
    const table=make("table");
    const nativeTable=document.querySelector(nativePanels+" table");
    if(nativeTable) table.className=classClean(nativeTable.className);
    table.style.cssText="width:100%;border-collapse:collapse";
    const head=make("thead"), top=make("tr"), body=make("tbody");
    const nh=nativeTable?.querySelector("thead");
    const nr=nh?.querySelector("tr");
    if(nh) head.className=classClean(nh.className);
    if(nr) top.className=classClean(nr.className);
    // Nothing is sold on Later On, so no Profit column (part of "Active leads extras" in the menu).
    const shownCols=globalThis.FlFeatures&&!globalThis.FlFeatures.on("leadsExtras")?cols:cols.filter(([k])=>k!=="profit");
    for(const label of ["ID",...shownCols.map(c=>c[1]),"Reminder Date","Actions"]) {
      const cell=make("th",label);cell.scope="col";
      const ref=nr && [...nr.cells].find(c=>c.textContent.normalize().trim().toLowerCase()===label.toLowerCase());
      if(ref) {cell.className=classClean(ref.className);cell.textContent=ref.textContent.trim();}
      else cell.style.cssText="padding:8px;text-align:left;white-space:nowrap;border-bottom:1px solid var(--flx-line,#d9e1ea)";
      top.append(cell);
    }
    head.append(top);
    for (const [id,item] of entries) {
      const row=make("tr");
      row.dataset.lead=id;
      const cell=make("td"), link=make("a",id);
      link.href="/leads/"+id; link.target="_blank";link.rel="noopener";cell.append(link);row.append(cell);
      for(const [k] of shownCols){
        const td=make("td");
        const val=item.fields?.[k]||(k==="client"?item.name:"")||"—";
        if(k==="client"&&val!=="—"){
          const client=make("a",val);
          client.href="/leads/"+id;client.target="_blank";client.rel="noopener";td.append(client);
        } else {
          const info=item.appearance?.[k];
          paintCell(td,info,k==="clientType"&&(info?.icon||info?.fontIcon)?"—":val);
        }
        row.append(td);
      }
      const dateCell=make("td");
      dateCell.style.minWidth="230px"; // on a narrower screen the clock choice goes under the date and time
      const when=make("span"); when.style.whiteSpace="nowrap"; dateCell.append(when);
      const input=make("input");
      input.type="date";
      input.value=validDate(item.reminderDate)?item.reminderDate:"";
      input.setAttribute("aria-label","Reminder date for "+(item.name||"lead "+id));
      input.style.cssText="padding:4px 6px;border:1px solid var(--flx-line,#d9e1ea);border-radius:5px;font:inherit;color:inherit";
      watchDate(input,value=>saveReminder(id,value));
      input.addEventListener("blur",schedule);
      when.append(input);
      const time=make("input");
      time.type="time";time.step=300;time.className="fle-later-time";
      time.value=validTime(item.reminderTime)?item.reminderTime:"";
      time.setAttribute("aria-label","Reminder time (Cairo) for "+(item.name||"lead "+id));
      time.title="Cairo time. FLE pops up a reminder then (empty: no pop-up, just the date).";
      time.style.cssText=input.style.cssText+";margin-inline-start:4px";
      time.addEventListener("change",()=>saveReminder(id,{date:input.value,time:time.value}));
      input.title=time.title=RT&&RT.inClientTime(item)?"On the client’s clock ("+RT.place(item.clientZone)+"). FLE pops up a reminder then.":"On your clock (Cairo). With a time, FLE pops up a reminder then.";
      time.addEventListener("blur",schedule);
      when.append(time);
      const zone=RT&&RT.validZone(item.clientZone)?item.clientZone:"";
      const mode=()=>zone&&withMode(item).reminderIn==="client"?"client":"me";
      if(zone) dateCell.append(modeToggle(zone,mode,(value)=>saveReminder(id,{date:input.value,time:time.value,mode:value})));
      const line=RT?RT.confirmLine(item):"";
      if(line){const t=make("small",line);t.className="fle-later-theirs";t.style.cssText="display:block;margin-top:3px;color:var(--flx-muted,#6b7a88)";dateCell.append(t);}
      const about=RT?RT.noteOf(item):"";
      if(about){const t=make("small",about);t.className="fle-later-note";t.style.cssText="display:block;margin-top:3px;white-space:normal;max-width:300px;color:var(--flx-text,#263749)";dateCell.append(t);}
      const status=dueStatus(item,today).label;
      if(status) {
        const tag=make("span",status);
        tag.className="badge "+(status.startsWith("Overdue")?"badge-light-danger":"badge-light-warning");
        tag.style.marginInlineStart="5px";
        dateCell.append(tag);
      }
      row.append(dateCell);
      const actions=make("td"), remove=make("button","Remove");
      configureButton(remove);
      remove.addEventListener("click",()=>tryWrite(id,true));
      actions.append(remove); row.append(actions);
      for(const td of row.cells) { td.style.verticalAlign="middle"; if(!td.className) td.style.padding="8px"; }
      body.append(row);
    }
    table.append(head,body);scroller.append(table);
    // A lead taken off, put back (Undo) or with another date: the rows slide to their new places.
    const put=()=>pane.replaceChildren(heading,note,scroller);
    fading.clear();
    if(!M||!hadRows) put();
    else for(const back of M.flip(()=>new Map([...pane.querySelectorAll("tr[data-lead]")].map(r=>[r.dataset.lead,r])),put))
      M.play(back,[{opacity:0},{opacity:1}],{delay:40,fill:"backwards"});
  }
  // The row fades at once while the removal is being saved; if that fails it comes back.
  const fading=new Map();
  function fadeRow(id) {
    const row=get(paneId)?.querySelector('tr[data-lead="'+id+'"]'), M=globalThis.FlyMotion;
    const move=row&&M?M.play(row,[{opacity:0}],{duration:120,easing:"ease-out",fill:"forwards"}):null;
    if(move) fading.set(id,move);
  }
  function unfade() { for(const move of fading.values()) move.cancel(); fading.clear(); }
  function draw() { collectVisibleMetadata(); drawList(); drawDetail(); }
  // 1.5.1: follow-up dates set on lead pages before Later On took them in join Later On once,
  // with that date as the Reminder date (a lead already on Later On keeps its own reminder).
  function takeInOldFollowUps() {
    return local.get(null).then(all=>{
      if(all.fleLaterFollowMerged) return;
      const next={...(all[KEY]||{})}, names=all.flxLeadNames||{};
      let changed=false;
      for(const [key,value] of Object.entries(all)){
        const id=key.startsWith("fleSentFollowOn:")?key.slice("fleSentFollowOn:".length):"";
        if(!SAFE.test(id)||!validDate(value)) continue;
        if(next[id]){ if(!next[id].reminderDate){next[id]={...next[id],reminderDate:value};changed=true;} continue; }
        next[id]={name:String(names[id]||""),savedAt:Date.now(),reminderDate:value};changed=true;
      }
      return local.set(changed?{[KEY]:next,fleLaterFollowMerged:1}:{fleLaterFollowMerged:1}).then(()=>{if(changed){saved=next;schedule();}});
    }).catch(()=>{});
  }
  local.get([KEY,rowCacheKey]).then(res=>{
    saved=res[KEY]||{}; ready=true; schedule();
    window.dispatchEvent(new CustomEvent("flx-later")); // the Follow-up column can show times now
    void takeInOldFollowUps();
    const cached=res[rowCacheKey];
    if(cached?.at && Date.now()-cached.at>=15*60000) void local.get(rowCacheKey).then(r=>{
      if(r[rowCacheKey]?.at===cached.at) return local.remove(rowCacheKey);
    }).catch(()=>{});
  }).catch(()=>{});
  chrome.storage.onChanged.addListener((changes, area)=>{ if(area==="local" && changes[KEY]) {saved=changes[KEY].newValue||{}; schedule(); window.dispatchEvent(new CustomEvent("flx-later"));} });
  new MutationObserver(schedule).observe(document.documentElement,{childList:true,subtree:true});
  window.addEventListener("popstate",schedule);
  window.addEventListener("hashchange",schedule);
  window.addEventListener("flx-features",schedule);
  setInterval(schedule, 1200);

  // The lead page's "Set follow-up date" (fle-sent-follow-trial.js) puts the lead on Later On with that
  // date as its Reminder date; clearing the date clears the reminder (the lead stays on Later On).
  function leadPageName() {
    const actions=document.querySelector("[data-flx-phone-actions][data-name]");
    return (actions&&actions.getAttribute("data-name"))||readName();
  }
  // extra (1.5.1): {time} sets or clears the reminder time ("" clears); {zone} remembers the client's time zone.
  function followUpDate(id,value,extra={}) {
    if(!SAFE.test(id)||(value&&!validDate(value))||(extra.time&&!validTime(extra.time))) return Promise.resolve(false);
    return local.get([KEY,rowCacheKey]).then(({[KEY]:store,[rowCacheKey]:snapshot})=>{
      const next={...(store||{})};
      if(!next[id]&&!value) return false;
      let item=next[id]?{...next[id]}:{name:leadPageName()||String(extra.name||"").slice(0,100),savedAt:Date.now()};
      const before=next[id]?{...next[id]}:null;
      if(!next[id]&&snapshot?.id===id&&snapshot.at&&Date.now()-snapshot.at<15*60000) item=mergeInfo(item,snapshot);
      if(extra.zone&&RT&&RT.validZone(extra.zone)&&!item.clientZone) item.clientZone=extra.zone;
      const mode=withMode(item,extra.mode);
      if(value){item.reminderDate=value;item.reminderSetAt=Date.now();} else clearReminder(item);
      if(value&&"note" in extra){ const n=String(extra.note||"").replace(/\s+/g," ").trim().slice(0,120); if(n) item.reminderNote=n; else delete item.reminderNote; }
      if(value&&"time" in extra){ if(extra.time) item.reminderTime=extra.time; else delete item.reminderTime; }
      if(extra.zone&&RT&&RT.validZone(extra.zone)) item.clientZone=extra.zone;
      if(value&&mode.reminderIn) item.reminderIn=mode.reminderIn; else delete item.reminderIn;
      next[id]=item;
      return local.set({[KEY]:next}).then(()=>{
        saved=next;schedule();
        if(!value&&before&&before.reminderDate) undoBar("Reminder cleared for "+nameOf(before,id),()=>restore(id,before,before.reminderDate,false));
        return true;
      });
    });
  }
  const reminderOf=(id)=>saved[id]?{date:saved[id].reminderDate||"",time:saved[id].reminderTime||"",zone:saved[id].clientZone||"",mode:saved[id].reminderIn||"",item:saved[id]}:null;
  // From the reminder bar (remind-bar.js): done = the reminder goes, the lead stays on Later On (with Undo);
  // snooze = so many minutes from now, on your clock.
  const follow=(id)=>"fleSentFollowOn:"+id;
  const done=(id)=>local.remove(follow(id)).then(()=>followUpDate(id,""));
  function snooze(id,minutes) {
    const w=RT.wall(Date.now()+minutes*60000);
    return local.set({[follow(id)]:w.date}).then(()=>followUpDate(id,w.date,{time:w.time,mode:"me"}));
  }
  // Every timed reminder but this lead's: [{id,name,at}] (follow-panel.js: two at the same time).
  const timed=(except)=>RT?Object.entries(saved).filter(([id,item])=>id!==except&&SAFE.test(id)&&item).map(([id,item])=>({id,name:String(item.fields?.client||item.name||"Lead "+id),at:RT.dueAt(item)})).filter(x=>x.at!==null):[];
  globalThis.FleLaterOn=Object.freeze({done,snooze,timed,followUpDate,reminderOf,withMode,watchDate,modeToggle:(zone,mode,onPick)=>RT&&RT.validZone(zone)?modeToggle(zone,mode,onPick):null});
})();