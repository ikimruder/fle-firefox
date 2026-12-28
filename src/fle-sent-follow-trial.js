(() => {
  "use strict";
  const PREFIX="fleSentFollowOn:";
  const rowKey=/^\/leads\/(\d{4,12})\/?$/;
  const byId=(id)=>document.getElementById(id);
  const dates=new Map();
  let active=false, timer, reads=new Set();
  const cairo=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Cairo",year:"numeric",month:"2-digit",day:"2-digit"});
  function day(now=new Date()) {const p=Object.fromEntries(cairo.formatToParts(now).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;}
  function due(date,today) {
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date||"")) return false;
    const d=new Date(date+"T00:00:00Z");
    return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===date&&date<=today;
  }
  function make(tag,text) {const e=document.createElement(tag);if(text)e.textContent=text;return e;}
  const clean=s=>s.replace(/[↑↓▲▼]/g," ").replace(/\s+/g," ").trim().toLowerCase(); // "Status ↑": sorted by it
  // "Follow up today": on Active leads (since 28 Dec 2026 the CRM's one page for leads with and without a PQ;
  // before that, on "PQ sent").
  function view() {return /^\/leads\/?$/.test(location.pathname)&&["active-leads","pq-sent"].includes(new URLSearchParams(location.search).get("view")||"active-leads");}
  function schedule(){if(!timer)timer=setTimeout(()=>{timer=null;draw();},90);}
  function rowId(tr) {
    for(const a of tr.querySelectorAll("a[href]")){
      if(a.origin!==location.origin)continue;
      const m=a.pathname.match(rowKey);if(m)return m[1];
    }
    return null;
  }
  function tableInfo(){
    for(const t of document.querySelectorAll("table")){
      if(!t.getClientRects().length)continue;
      const h=t.querySelector("thead tr");if(!h)continue;
      const cs=[...h.cells].map(n=>clean(n.textContent));
      const client=cs.indexOf("client");
      if(client<0||cs.indexOf("status")<0||cs.indexOf("request details")<0)continue;
      return {t,client};
    }
    return null;
  }
  function lookup(ids) {
    const missing=ids.filter(id=>!dates.has(id)&&!reads.has(id));
    if(!missing.length)return;
    for(const id of missing)reads.add(id);
    chrome.storage.local.get(missing.map(id=>PREFIX+id)).then(items=>{
      for(const id of missing)dates.set(id,items[PREFIX+id]||"");
    }).catch(()=>{}).finally(()=>{for(const id of missing)reads.delete(id);if(missing.some(id=>dates.has(id)))schedule();});
  }
  function addEditor(){
    const id=location.pathname.match(rowKey)?.[1];
    const anchor=id&&[...document.querySelectorAll("#kt_price_quotes_tab h1,#kt_price_quotes_tab h2,#kt_price_quotes_tab h3,#kt_price_quotes_tab h4,#kt_price_quotes_tab h5,#kt_price_quotes_tab [role=heading]")].find(n=>clean(n.textContent)==="price quotes"&&n.getClientRects().length);
    let wrap=byId("fle-sent-follow-editor");
    if(wrap && (!anchor||wrap.dataset.lead!==id)){wrap.remove();wrap=null;}
    if(!anchor)return;
    lookup([id]);
    if(!wrap){
      wrap=make("span");wrap.id="fle-sent-follow-editor";wrap.dataset.lead=id;
      const b=make("button");b.type="button";b.className="flx-pill";
      b.setAttribute("aria-haspopup","dialog");b.setAttribute("aria-expanded","false");
      b.append(icon("M4 5h16v15H4z M4 9.500h16 M8 3v4 M16 3v4"),make("span","Set follow-up"));
      // The panel (follow-panel.js): day, time, whose clock, what about. Save puts the lead on Later On too.
      b.addEventListener("click",e=>{
        e.preventDefault();e.stopPropagation();
        globalThis.FlyFollowPanel?.open({id,name:nameHere(),zone:zone(),anchor:b});
      });
      wrap.append(b);anchor.insertAdjacentElement("afterend",wrap);
    }
    const RT=globalThis.FlyRemindTime, b=wrap.querySelector("button"), label=wrap.querySelector("button span");
    const item=itemOf(id), at=RT?RT.brief(item):{state:"none"}, c=RT?RT.clocks(item):{};
    const text=at.state==="none"?"Set follow-up":at.state==="late"?"Follow-up overdue "+at.time:"Follow-up "+[at.day==="Today"||at.day==="Tomorrow"?at.day.toLowerCase():at.day,at.time].filter(Boolean).join(", ");
    const title=at.state==="none"?"Pick a day and time. The lead goes on Later On, and FLE reminds you."
      :[c.mine+(c.theirs?" for you":""),c.theirs&&c.theirs+" for the client ("+c.zone+")",RT.noteOf(item)].filter(Boolean).join(" \u00B7 ")+". On Later On. Click to change.";
    if(b.dataset.state!==at.state){
      b.dataset.state=at.state;
      b.querySelector("path").setAttribute("d",at.state==="none"||at.state==="late"?"M4 5h16v15H4z M4 9.500h16 M8 3v4 M16 3v4":"M5 12.500l4.500 4.500L19 7.500");
    }
    if(label.textContent!==text){
      const M=globalThis.FlyMotion,set=wrap.dataset.shown;wrap.dataset.shown="1";label.textContent=text;
      if(M&&set&&at.state!=="late")M.rise(label,4); // only after you set or clear it, never on its own
    }
    wrap.dataset.shown="1";
    if(b.title!==title)b.title=title;
  }
  function icon(d){
    const NS="http://www.w3.org/2000/svg",svg=document.createElementNS(NS,"svg"),p=document.createElementNS(NS,"path");
    for(const [k,v] of Object.entries({viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":"2","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true"}))svg.setAttribute(k,v);
    p.setAttribute("d",d);svg.append(p);return svg;
  }
  // The reminder on Later On (it can have a time), else the plain follow-up date.
  function itemOf(id){
    const r=globalThis.FleLaterOn&&globalThis.FleLaterOn.reminderOf?globalThis.FleLaterOn.reminderOf(id):null;
    return r&&r.item&&r.date?r.item:{reminderDate:dates.get(id)||""};
  }
  const nameHere=()=>document.querySelector("[data-flx-phone-actions][data-name]")?.getAttribute("data-name")||"";
  // The client's time zone from the lead's phone number (client-time.js).
  function zone(){
    const tel=[...document.querySelectorAll('[data-flx-contact^="tel:"]')].find(el=>el.getClientRects().length)?.getAttribute("data-flx-contact");
    try{const z=tel&&globalThis.FlyClientTime?.lookup(tel).zone;return z&&globalThis.FlyRemindTime?.validZone(z)?z:"";}catch{return "";}
  }
  // Due on PQ sent's "Follow up today": on the reminder's own clock when it's on Later On.
  function dueFor(id,today){
    const r=globalThis.FleLaterOn&&globalThis.FleLaterOn.reminderOf?globalThis.FleLaterOn.reminderOf(id):null;
    if(r&&r.item&&r.date&&globalThis.FlyRemindTime) return globalThis.FlyRemindTime.status(r.item).order<=1;
    return due(dates.get(id),today);
  }
  function cleanup(){
    active=false;
    byId("fle-sent-toolbar")?.remove();
    for(const r of document.querySelectorAll(".fle-sent-hidden"))r.classList.remove("fle-sent-hidden");
    for(const w of document.querySelectorAll(".fle-sent-date"))w.remove();
  }
  function draw(){
    addEditor();
    if(!view()){cleanup();return;}
    const table=tableInfo();
    const filter=[...document.querySelectorAll("button")].find(b=>clean(b.textContent)==="filter"&&b.getClientRects().length);
    const fire=document.querySelector("button.flx-hot-only")||[...document.querySelectorAll("button")].find(b=>b.getClientRects().length&&/^\s*(🔥\s*only|Rushed)(\s*\(\d+\))?\s*$/u.test(b.textContent));
    const toolbarAnchor=fire||filter;
    if(!table||!toolbarAnchor)return;
    if(!byId("fle-sent-style")){
      const s=make("style");s.id="fle-sent-style";
      s.textContent=".fle-sent-hidden{display:none!important}.fle-sent-is-due>summary{color:var(--flx-warn-text,#8c381e);font-weight:600}";
      document.documentElement.append(s);
    }
    let toolbar=byId("fle-sent-toolbar");
    if(!toolbar){
      toolbar=make("span");toolbar.id="fle-sent-toolbar";
      toolbar.style.cssText="display:inline-flex;align-items:center;gap:6px;margin:0 4px";
      const b=make("button","Follow up today");b.id="fle-sent-due-toggle";b.type="button";
      b.style.cssText="border:1px solid var(--flx-line,#cbd8d1);background:var(--flx-green-soft,#eff7f1);color:var(--flx-green-text,#255342);border-radius:6px;padding:6px 9px;font:inherit";
      b.addEventListener("click",e=>{e.stopPropagation();active=!active;
        const M=globalThis.FlyMotion,t=tableInfo()?.t;
        if(M&&t)M.filter(()=>new Map([...t.querySelectorAll("tbody tr")].map(tr=>[rowId(tr),tr]).filter(x=>x[0])),draw);else draw();
      });toolbar.append(b);
      const n=make("small");n.id="fle-sent-due-note";n.setAttribute("role","status");n.style.whiteSpace="nowrap";
      toolbar.append(n);toolbarAnchor.insertAdjacentElement("beforebegin",toolbar);
    }
    const rows=[...table.t.querySelectorAll("tbody tr")].map(tr=>[tr,rowId(tr)]).filter(x=>x[1]);
    lookup(rows.map(x=>x[1]));
    const now=day();let count=0;
    for(const [tr,id] of rows){
      const d=dueFor(id,now);if(d)count++;
      tr.classList.toggle("fle-sent-hidden",active&&!d);
    }
    const button=byId("fle-sent-due-toggle");button.setAttribute("aria-pressed",String(active));
    const label=active?"Show all on this page":"Follow up today";
    if(button.textContent!==label)button.textContent=label;
    const txt=active?(count?count+" due on this page (incl. overdue)":"No follow-ups due on this page"):"";
    const note=byId("fle-sent-due-note");
    if(note.textContent!==txt)note.textContent=txt;
  }
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=="local")return;
    for(const [k,v] of Object.entries(changes))if(k.startsWith(PREFIX))dates.set(k.slice(PREFIX.length),v.newValue||"");
    schedule();
  });
  new MutationObserver(schedule).observe(document.documentElement,{childList:true,subtree:true});
  window.addEventListener("popstate",schedule);
  window.addEventListener("flx-later",schedule); // fle-later-on.js: the reminder came in or changed
  setInterval(schedule,1400);
  schedule();
})();