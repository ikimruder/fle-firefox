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
  const clean=s=>s.replace(/\s+/g," ").trim().toLowerCase();
  function view() {return /^\/leads\/?$/.test(location.pathname)&&new URLSearchParams(location.search).get("view")==="pq-sent";}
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
      wrap.style.cssText="display:inline-flex;align-items:center;gap:6px;margin-inline-start:8px";
      const b=make("button");b.type="button";b.style.cssText="display:inline-flex;align-items:center;justify-content:center;gap:5px;border:1px solid transparent;background:var(--flx-green-soft,#e8f5ee);color:var(--flx-green-text,#16835d);border-radius:6px;padding:4px 8px;min-height:28px;font-size:12px;line-height:18px;font-weight:600;white-space:nowrap;cursor:pointer";
      b.setAttribute("aria-expanded","false");b.setAttribute("aria-controls","fle-lead-date-input");
      const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
      for(const [k,v] of Object.entries({width:"13",height:"13",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":"1.8","aria-hidden":"true"}))svg.setAttribute(k,v);
      const p=document.createElementNS("http://www.w3.org/2000/svg","path");
      p.setAttribute("d","M4 5h16v15H4z M4 9h16 M8 3v4 M16 3v4");svg.append(p);
      const label=make("span","Set follow-up date");b.append(svg,label);b.title="The lead also goes on Later On, with this date as its Reminder date. Add a time to get a pop-up reminder then.";
      const box=make("span");box.id="fle-lead-when";box.style.cssText="display:none;align-items:center;gap:4px";
      const input=make("input");input.id="fle-lead-date-input";input.type="date";
      input.setAttribute("aria-label","Follow-up date");
      input.style.cssText="padding:4px 6px;border:1px solid var(--flx-line,#b9cbc0);border-radius:4px;font:inherit";
      const time=make("input");time.id="fle-lead-time-input";time.type="time";time.step=300;
      time.setAttribute("aria-label","Follow-up time");time.title="FLE pops up a reminder then (empty: no pop-up).";
      time.style.cssText=input.style.cssText;
      // [ My time | Client time ] (when the client's time zone is known) and what you picked, on both clocks.
      const modeSlot=make("span");modeSlot.id="fle-lead-mode";
      const note=make("small");note.id="fle-lead-when-note";note.style.cssText="margin-inline-start:6px;color:var(--flx-muted,#6b7a88);white-space:nowrap";
      box.append(input,time,modeSlot,note);
      b.addEventListener("click",e=>{
        e.preventDefault();e.stopPropagation();
        const show=box.style.display==="none";
        box.style.display=show?"inline-flex":"none";b.setAttribute("aria-expanded",String(show));if(show)input.focus();
      });
      // Saves the date (lead page) and the reminder (Later On, fle-later-on.js); extra: {time} and/or the client's zone.
      const save=async(value,extra)=>{
        try {
          if(value)await chrome.storage.local.set({[PREFIX+id]:value});
          else await chrome.storage.local.remove(PREFIX+id);
          dates.set(id,value);schedule();
          // …and the lead goes on Later On with this date as its Reminder date (fle-later-on.js).
          if(globalThis.FleLaterOn)await globalThis.FleLaterOn.followUpDate(id,value,{mode:modeOf(id),...extra,...(zone()?{zone:zone()}:{})});
          delete wrap.dataset.mode;
        }catch{window.alert("Follow-up date could not be saved.");}
      };
      wrap.flxSave=save;
      if(globalThis.FleLaterOn?.watchDate) globalThis.FleLaterOn.watchDate(input,value=>save(value,{}));
      else input.addEventListener("change",()=>save(input.value,{}));
      time.addEventListener("change",()=>{
        // a time with no date: today, on the clock it's on
        if(time.value&&!input.value)input.value=modeOf(id)==="client"&&zone()?globalThis.FlyRemindTime.wall(Date.now(),zone()).date:day();
        save(input.value,{time:time.value});
      });
      input.addEventListener("blur",schedule);time.addEventListener("blur",schedule);
      wrap.append(b,box);anchor.insertAdjacentElement("afterend",wrap);
    }
    const value=dates.get(id)||"", input=byId("fle-lead-date-input"), time=byId("fle-lead-time-input"), label=wrap.querySelector("button span");
    const reminder=globalThis.FleLaterOn&&globalThis.FleLaterOn.reminderOf?globalThis.FleLaterOn.reminderOf(id):null;
    const at=value&&reminder&&reminder.date===value?reminder.time:"";
    if(document.activeElement!==input&&input.value!==value) input.value=value;
    if(document.activeElement!==time&&time.value!==at) time.value=at;
    const RT=globalThis.FlyRemindTime, z=zone(), mode=modeOf(id);
    // My time / Client time: shown once the client's time zone is known (from the phone number).
    const slot=byId("fle-lead-mode"), key=z?z+"|"+mode:"";
    if(slot.dataset.key!==key){
      slot.dataset.key=key;
      slot.replaceChildren();
      const toggle=z&&globalThis.FleLaterOn&&globalThis.FleLaterOn.modeToggle?globalThis.FleLaterOn.modeToggle(z,()=>modeOf(id),(m)=>{
        if(input.value) void wrap.flxSave(input.value,{time:time.value,mode:m});
        else { wrap.dataset.mode=m; schedule(); }
      }):null;
      if(toggle) slot.append(toggle);
    }
    const shown={reminderDate:value,reminderTime:at,reminderIn:mode,clientZone:z};
    const line=RT&&value?RT.confirmLine(shown):"";
    const note=byId("fle-lead-when-note");
    if(note.textContent!==line) note.textContent=line;
    const abbr=RT&&value&&at&&mode==="client"&&z?" "+RT.zoneAbbr(z,RT.dueAt(shown)):"";
    const title=value?"Follow up: "+value+(at?" · "+RT.label(at)+abbr:""):"Set follow-up date";
    if(label.textContent!==title)label.textContent=title;
  }
  const btnOf=(wrap)=>wrap.querySelector("button");
  // The client's time zone from the lead's phone number (client-time.js).
  function zone(){
    const tel=[...document.querySelectorAll('[data-flx-contact^="tel:"]')].find(el=>el.getClientRects().length)?.getAttribute("data-flx-contact");
    try{const z=tel&&globalThis.FlyClientTime?.lookup(tel).zone;return z&&globalThis.FlyRemindTime?.validZone(z)?z:"";}catch{return "";}
  }
  // Whose clock this lead's follow-up is on: picked here before a date, else the reminder's own, else (new)
  // the client's when their time zone is known.
  function modeOf(id){
    const wrap=byId("fle-sent-follow-editor"), z=zone();
    if(wrap&&wrap.dataset.mode) return wrap.dataset.mode==="client"&&z?"client":"me";
    const r=globalThis.FleLaterOn&&globalThis.FleLaterOn.reminderOf?globalThis.FleLaterOn.reminderOf(id):null;
    const m=r&&r.item?globalThis.FleLaterOn.withMode(r.item).reminderIn:(z?"client":"");
    return m==="client"&&(z||(r&&r.zone))?"client":"me";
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
      b.addEventListener("click",e=>{e.stopPropagation();active=!active;draw();});toolbar.append(b);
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
  setInterval(schedule,1400);
  schedule();
})();