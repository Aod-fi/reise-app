import * as store from './store.js';
import {tx,pl,lang,LOC,setLang,translatePage} from './sprache.js';
import {INFO} from './info.js';
import {drawStreets} from './strassen.js';
import {weather} from './wetter.js';
import {ics} from './kalender.js';
import {clean,people,pack,unpack,plainTitle,tellsPlans} from './teilen.js';
// In fremden Seiten eingebettet nichts anzeigen
if(top!==self){document.body.replaceChildren();throw new Error('eingebettet')}
const $=i=>document.getElementById(i);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safe=u=>/^https:\/\//.test(u||'')?u:'';
const ARTEN=['Restaurant','Café','Bar','Hotel','Strand','Natur','Aktivität','Sehenswert','Aussicht','Einkaufen','Route','Reiseinfo','Sonstiges'];
const STATI=['gemerkt','war da','eher nicht'];
const RST=[['idee',tx('Idee')],['planung',tx('In Planung')],['gebucht',tx('Gebucht')],['vorbei',tx('Vorbei')]];
let R=[],O=[],eingang=[],loaded={r:false,o:false},shown=30,view='heute',seg='',mapOn=false,cur='',projekt='',appChat='',IMMER=[],gesichert='';
/* Eigener Standort: nur im Arbeitsspeicher, wird nie gespeichert oder verschickt */
let me=null,near=false,filtOpen=false;
/* Tipps einer Reise, null: die laufende oder nächste Reise, '': alle */
let scope=null;
/* Geteilter Link: nur die Tipps aus dem Link zeigen, eigene Daten weder anzeigen noch ändern */
const SHARED=location.hash.startsWith('#teilen=')?location.hash.slice(8):'';
let guest=SHARED?{titel:tx('Reisetipps')}:null;

/* ---------- Datum ---------- */
const day=s=>{if(!/^\d{4}-\d\d-\d\d$/.test(s||''))return null;const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const today=()=>{const d=new Date();return new Date(d.getFullYear(),d.getMonth(),d.getDate())};
const until=s=>{const d=day(s);return d?Math.round((d-today())/864e5):null};
const fmt=(s,o={day:'numeric',month:'short',year:'numeric'})=>{const d=day(s);return d?d.toLocaleDateString(LOC,o):''};
const rel=n=>n===0?tx('Heute'):n===1?tx('Morgen'):n===-1?tx('Gestern'):n<0?tx('Vor {n} Tagen',{n:-n}):tx('In {n} Tagen',{n});
const iso=t=>[t.getFullYear(),String(t.getMonth()+1).padStart(2,'0'),String(t.getDate()).padStart(2,'0')].join('-');
const span=r=>r.von&&r.bis?tx('{a} bis {b}',{a:fmt(r.von,{day:'numeric',month:'short'}),b:fmt(r.bis)}):r.von?tx('ab {a}',{a:fmt(r.von)}):tx('Zeitraum offen');
function state(r){
  const a=until(r.von),b=until(r.bis||r.von);
  if(r.status==='vorbei'||(b!==null&&b<0))return{k:'past',t:tx('Vorbei')};
  if(a!==null&&a<=0&&r.status!=='idee')return{k:'live',t:tx('Unterwegs')};
  return{k:r.status==='gebucht'&&a!==null&&a<=14?'soon':r.status,t:(RST.find(x=>x[0]===r.status)||RST[0])[1]};
}
const byDate=(a,b)=>(a.fremd?1:0)-(b.fremd?1:0)||(a.von||'9999').localeCompare(b.von||'9999');

/* ---------- Tipps zu einer Reise ---------- */
function km(a,b,c,d){const r=Math.PI/180,x=(c-a)*r,y=(d-b)*r,h=Math.sin(x/2)**2+Math.cos(a*r)*Math.cos(c*r)*Math.sin(y/2)**2;return 12742*Math.asin(Math.sqrt(h))}
const has=p=>typeof p.lat==='number'&&typeof p.lng==='number';
/* Punkte liegen in der Datenbank als [{lat,lng}], ältere Einträge auch als [lat,lng] */
const pts=r=>(Array.isArray(r.punkte)?r.punkte:[]).map(p=>Array.isArray(p)?p:[p.lat,p.lng]).filter(p=>p.every(n=>typeof n==='number'));
const fits=(r,p)=>p.reise===r.id||(has(p)&&pts(r).some(q=>km(q[0],q[1],p.lat,p.lng)<=(r.radius||40)));
/* Allgemeines und Reiseplanung (Art „Reiseinfo“) steht unter „Gut zu wissen“, nicht bei den Tipps. In geteilten Links bleibt es in der Liste. */
const isInfo=p=>!guest&&p.art==='Reiseinfo';
const tipList=()=>O.filter(p=>!isInfo(p));
/* Zu einer Reise gehört, was ihr zugeordnet ist, danach Allgemeines zum selben Land */
const infosOf=r=>O.filter(p=>isInfo(p)&&(p.reise===r.id||!p.reise&&p.land&&r.land.split(/,\s*/).includes(p.land))).sort((a,b)=>(b.reise?1:0)-(a.reise?1:0)||a.name.localeCompare(b.name,'de'));
const dist=p=>me&&has(p)?km(me.lat,me.lng,p.lat,p.lng):Infinity;
const far=d=>d<.095?Math.max(10,Math.round(d*100)*10)+' m':d<1?Math.round(d*20)*50+' m':d.toLocaleString(LOC,{maximumFractionDigits:d<10?1:0})+' km';
const mapsUrl=p=>safe(p.maps)||'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(has(p)&&!p.name?p.lat+','+p.lng:[p.name,p.ort,p.land].filter(Boolean).join(', '));

/* ---------- Karte ---------- */
const cv=$('map'),cx=cv.getContext('2d'),proj=d3.geoMercator();
let W=0,H=0,land=null,lines=null,tf=d3.zoomIdentity,dots=[],focus=null,marks=[];
const css=n=>{const e=document.createElement('i');e.style.color='var('+n+')';document.body.append(e);const c=getComputedStyle(e).color;e.remove();return c};
let col={};const colors=()=>{for(const n of['--sea','--land','--border','--red','--onred'])col[n]=css(n)};
const base=()=>W/(2*Math.PI);
const place=(lat,lng)=>proj([lng,lat]);
function draw(){
  if(!W)return;const dpr=Math.min(devicePixelRatio||1,2);
  proj.scale(base()*tf.k).translate([tf.x,tf.y]).clipExtent([[-5,-5],[W+5,H+5]]);
  cx.setTransform(dpr,0,0,dpr,0,0);cx.fillStyle=col['--sea'];cx.fillRect(0,0,W,H);
  const path=d3.geoPath(proj,cx);
  if(land){const ww=W*tf.k;for(const n of[-1,0,1]){const x=tf.x+n*ww;if(x+ww/2<0||x-ww/2>W)continue;proj.translate([x,tf.y]);
    cx.beginPath();path(land);cx.fillStyle=col['--land'];cx.fill();cx.beginPath();path(lines);cx.strokeStyle=col['--border'];cx.lineWidth=.8;cx.stroke()}proj.translate([tf.x,tf.y])}
  $('osm').hidden=!(store.online()&&drawStreets(cx,W,H,W*tf.k,tf.x,tf.y,performance.now()-moved>140,redraw));
  marks=[];
  for(const d of dots){const p=place(d.lat,d.lng);if(!p||p[0]<-20||p[1]<-20||p[0]>W+20||p[1]>H+20)continue;
    const m=marks.find(m=>Math.hypot(m.x-p[0],m.y-p[1])<(view==='reisen'?20:24));
    if(m)m.items.push(d);else marks.push({x:p[0],y:p[1],items:[d]})}
  cx.textBaseline='middle';const boxes=[];
  for(const m of marks){const n=m.items.length,r=n>1?Math.min(11+Math.sqrt(n),20):7;m.r=r;
    cx.beginPath();cx.arc(m.x,m.y,r,0,7);cx.fillStyle=m.items.every(i=>i.dim)?'#fff':col['--red'];cx.fill();cx.lineWidth=2;cx.strokeStyle=m.items.every(i=>i.dim)?col['--red']:'#fff';cx.stroke();
    if(n>1){cx.font='800 13px Overpass,sans-serif';cx.textAlign='center';cx.fillStyle=m.items.every(i=>i.dim)?'#10232b':col['--onred'];cx.fillText(n,m.x,m.y+1)}
    boxes.push([m.x-r,m.y-r,m.x+r,m.y+r])}
  if(near&&me){const p=place(me.lat,me.lng);if(p){cx.beginPath();cx.arc(p[0],p[1],8,0,7);cx.fillStyle='#1673ff';cx.fill();cx.lineWidth=3;cx.strokeStyle='#fff';cx.stroke();boxes.push([p[0]-9,p[1]-9,p[0]+9,p[1]+9])}}
  cx.font='600 14px Overpass,sans-serif';
  for(const m of [...marks].sort((a,b)=>b.items.length-a.items.length)){
    const names=[...new Set(m.items.map(i=>i.label))],t=m.items.length===1?m.items[0].name:names.length===1?names[0]:names[0]+' +'+(names.length-1);
    const w=cx.measureText(t).width;
    for(const s of[1,-1]){const x=s>0?m.x+m.r+5:m.x-m.r-5-w,b=[x-2,m.y-10,x+w+2,m.y+10];
      if(b[0]<2||b[2]>W-2||b[1]<2||b[3]>H-2||boxes.some(o=>o[0]<b[2]&&o[2]>b[0]&&o[1]<b[3]&&o[3]>b[1]))continue;
      cx.textAlign='left';cx.lineWidth=4;cx.lineJoin='round';cx.strokeStyle='#fff';cx.strokeText(t,x,m.y+1);cx.fillStyle='#10232b';cx.fillText(t,x,m.y+1);boxes.push(b);break}
  }
}
let raf=0,moved=-1e9,rest=0;const redraw=()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(draw)};
const zoom=d3.zoom().scaleExtent([.5,60000]).filter(e=>!e.button).on('zoom',e=>{tf=e.transform;moved=performance.now();clearTimeout(rest);rest=setTimeout(redraw,160);redraw()});
const sel=d3.select(cv).call(zoom);
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
function fit(anim=true,dots=focus||allDots()){
  if(!W)return;let t;
  if(!dots.length)t=d3.zoomIdentity.translate(W/2,H/2+W*.12).scale(1);
  else{const m=dots.map(d=>[d.lng*Math.PI/180,-Math.log(Math.tan(Math.PI/4+d.lat*Math.PI/360))]),x=d3.extent(m,d=>d[0]),y=d3.extent(m,d=>d[1]),b=base();
    const pad=Math.min(90,W*.16),k=Math.max(.5,Math.min((W-2*pad)/(b*(x[1]-x[0])||1e-9),(H-90)/(b*(y[1]-y[0])||1e-9),view==='reisen'?40:9000));
    t=d3.zoomIdentity.translate(W/2-b*k*(x[0]+x[1])/2,H/2-b*k*(y[0]+y[1])/2).scale(k)}
  (anim&&!calm?sel.transition().duration(500):sel).call(zoom.transform,t)}
cv.addEventListener('click',e=>{const b=cv.getBoundingClientRect(),x=e.clientX-b.left,y=e.clientY-b.top;
  const m=marks.map(m=>[Math.hypot(m.x-x,m.y-y),m]).sort((a,b)=>a[0]-b[0])[0];
  if(!m||m[0]>Math.max(22,m[1].r+4))return;const it=m[1].items;
  if(it.length===1){it[0].open();return}
  const same=it.every(i=>Math.abs(i.lat-it[0].lat)<2e-4&&Math.abs(i.lng-it[0].lng)<2e-4);
  if(same||tf.k>4e4){listDlg(it);return}
  fit(true,it)});
$('zin').onclick=()=>sel.transition().duration(200).call(zoom.scaleBy,2);
$('zout').onclick=()=>sel.transition().duration(200).call(zoom.scaleBy,.5);
$('zall').onclick=()=>fit(true,dots);
let ht;function hint(t){$('hint').textContent=t;$('hint').hidden=false;clearTimeout(ht);ht=setTimeout(()=>$('hint').hidden=true,1600)}
const ro=new ResizeObserver(()=>{const b=cv.parentElement.getBoundingClientRect(),first=!W,dpr=Math.min(devicePixelRatio||1,2),ow=W;W=b.width;H=b.height;cv.width=W*dpr;cv.height=H*dpr;colors();if(first||Math.abs(ow-W)>2)fit(false);redraw()});
ro.observe(cv.parentElement);
new MutationObserver(()=>{colors();redraw()}).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
matchMedia('(prefers-color-scheme:dark)').addEventListener('change',()=>{colors();redraw()});
fetch('laender.json').then(r=>r.json()).then(t=>{land=topojson.merge(t,t.objects.countries.geometries);lines=topojson.mesh(t,t.objects.countries,(a,b)=>a!==b);redraw()}).catch(()=>hint(tx('Kartenumriss konnte nicht geladen werden')));
document.fonts?.ready.then(redraw);
const allDots=()=>dots;
let sig='';
function setDots(list,f=null){dots=list;focus=f;const s=view+cur+(f?me.lat+','+me.lng:'')+list.map(d=>d.id).join();if(s!==sig){sig=s;fit()}redraw()}
const placeDot=p=>({id:p.id,lat:p.lat,lng:p.lng,name:p.name,label:p.ort||p.land||p.name,dim:p.status==='war da'||p.status==='eher nicht',open:()=>placeDlg(p.id)});

/* ---------- Ansichten ---------- */
const bubble='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H11l-5 4v-4H4z"/></svg>',globe='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18"/></svg>';
/* Threads öffnen direkt die Claude-App (claude://code/…), abschaltbar in den Einstellungen. Ohne Claude-App bliebe der Tipp sonst wirkungslos. */
const apple=/Mac|iPhone|iPad/.test(navigator.userAgent);
const chatAttr=u=>{const m=/^https:\/\/claude\.ai\/code\/(session_[A-Za-z0-9]+)$/.exec(u);return m&&store.inApp(apple)?`href="claude://code/${m[1]}"`:`href="${esc(u)}" target="_blank" rel="noopener"`};
const pin='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.500 7-12a7 7 0 0 0-14 0c0 5.500 7 12 7 12z"/><circle cx="12" cy="9" r="2.500"/></svg>';
/* 11. bis 18. Sept. 2027: Monat und Jahr nicht doppelt */
const kurzSpan=r=>{const a=day(r.von),b=day(r.bis);return a&&b&&a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()?tx('{a}. bis {b}',{a:a.getDate(),b:fmt(r.bis)}):span(r)};
function tripRow(r){const s=state(r),n=until(r.von),p=pageList(r);
  const big=s.k==='live'?tx('Jetzt'):s.k!=='past'&&n!==null?n:r.von?fmt(r.von,{month:'short'}).replace('.',''):tx('Offen');
  const small=s.k==='live'?tx('bis {a}',{a:fmt(r.bis,{day:'numeric',month:'short'})}):s.k!=='past'&&n!==null?(n===1?tx('Tag noch'):tx('Tage noch')):r.von?r.von.slice(0,4):tx('Datum');
  return `<article class="line"><div class="day ${esc(s.k)}">${esc(big)}<small>${esc(small)}</small></div><div class="m"><h3><a href="#reise-${esc(r.id)}">${esc(r.titel)}</a></h3><p>${esc([kurzSpan(r),['idee','planung'].includes(s.k)?s.t:''].filter(Boolean).join(', '))}</p></div>${p.length===1?`<a class="btn x" href="${esc(p[0].u)}" target="_blank" rel="noopener" aria-label="${esc(tx('{a} zu {b}',{a:p[0].t,b:r.titel}))}" title="${tx('Seite')}">${globe}</a>`:p.length?`<button class="x" data-pages="${esc(r.id)}" aria-label="${esc(tx('Seiten zu {a}',{a:r.titel}))}" title="${tx('Seiten')}">${globe}</button>`:''}${safe(r.chat)?`<a class="btn x ink" ${chatAttr(r.chat)} aria-label="${esc(tx('Thread zu {a} öffnen',{a:r.titel}))}" title="Thread">${bubble}</a>`:''}</article>`}
const cut=(t,n)=>{t=t||'';return t.length>n?t.slice(0,t.lastIndexOf(' ',n))+' …':t};
/* Eigene Seiten einer Reise (GitHub Pages oder Claude), andere Links stehen nur in den Details */
const own=u=>/^https:\/\/(aod-fi\.github\.io|claude\.ai\/artifact)\//i.test(u);
const pageList=r=>r.links.filter(l=>safe(l.u)&&own(l.u));
/* OneDrive-Ordner: Am iPhone scheitert die Anmeldung auf der Webseite, dort öffnet der Knopf die OneDrive-App.
   Die App springt nicht in den Ordner, deshalb steht der Weg dorthin darunter. */
const ios=/iPhone|iPad/.test(navigator.userAgent)||/Mac/.test(navigator.userAgent)&&navigator.maxTouchPoints>1;
const drivePath=u=>{try{const x=new URL(u);return x.hostname==='onedrive.live.com'?(x.searchParams.get('id')||'').split('/Documents/')[1]||'':''}catch{return''}};
const linkBtns=l=>l.map(x=>`<a class="btn" ${ios&&drivePath(x.u)?'href="ms-onedrive://files"':`href="${esc(x.u)}" target="_blank" rel="noopener"`}>${esc(x.t||'Link')}</a>`).join('');
const driveHint=l=>{const p=ios&&l.map(x=>drivePath(x.u)).find(Boolean);return p?`<p class="soft src">${esc(tx('In OneDrive: {a}',{a:p.split('/').join(' › ')}))}</p>`:''};
/* Reisen ohne eigenen Thread führen in den Projekt-Chat */
const chatBtn=(r,c)=>safe(r.chat)?`<a class="btn ${c}" ${chatAttr(r.chat)}>${tx('Chat öffnen')}</a>`:safe(projekt)&&c?`<a class="btn" href="${esc(projekt)}" target="_blank" rel="noopener">${tx('Im Projekt-Chat starten')}</a>`:'';
/* Thread, in dem die App selbst verbessert wird. Die Adresse steht in den Daten, nicht hier. */
const appBtn=()=>safe(appChat)?`<div class="row"><a class="btn" ${chatAttr(appChat)}>${bubble}${tx('Diese App verbessern')}</a></div>`:'';
const loading=k=>!loaded[k]?'<p class="empty">'+tx('Wird geladen …')+'</p>':'';
function taskLi(r,t,i,withTrip){const n=until(t.bis);return `<li><input type="checkbox" id="${withTrip?'a':'t'}-${esc(r.id)}-${i}" data-task="${esc(r.id)}" data-i="${i}" ${t.done?'checked':''} ><label for="${withTrip?'a':'t'}-${esc(r.id)}-${i}" style="font-weight:400;display:block" class="${t.done?'done':''}">${esc(t.t)}${withTrip?`<br><span class="soft">${esc(r.titel)}</span>`:''}</label>${t.bis?`<b class="${!t.done&&n<=7?'late':''}">${esc(!t.done&&n<0?tx('Überfällig'):!t.done&&n<2?rel(n):fmt(t.bis))}${t.zeit?`<small>${esc(tx('{a} Uhr',{a:t.zeit}))}</small>`:''}</b>`:withTrip?'':'<b></b>'}${withTrip?'':pencil('aufgaben',i,t.t)}</li>`}
const penSvg='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4L16 5l3 3L8 19z"/></svg>';
const pencil=(f,i,t)=>`<button class="ed" data-row="${f}" data-i="${i}" aria-label="${esc(tx('{a} bearbeiten',{a:t}))}">${penSvg}</button>`;
/* Heute: die nächsten Termine aller eigenen Reisen. Heutiges bleibt den ganzen Tag stehen, weil Uhrzeiten Ortszeiten sind. */
/* Wetter am Ort der laufenden Reise, sonst für die ersten Tage der nächsten, sobald die Vorhersage so weit reicht */
function showWeather(r){const w=$('wetter'),q=r&&pts(r)[0],n=r?until(r.von):null;w.hidden=true;if(!q||!store.online()||n===null||n>12)return;
  const from=n>0?r.von:iso(today()),d=weather(q[0],q[1],()=>showWeather(r))?.filter(x=>x.t>=from&&(!r.bis||x.t<=r.bis)).slice(0,4);if(!d?.length)return;
  const near=O.filter(p=>has(p)&&p.ort).map(p=>[km(q[0],q[1],p.lat,p.lng),p.ort]).sort((a,b)=>a[0]-b[0])[0];
  w.innerHTML=`<h2>${esc(tx('Wetter: {a}',{a:near&&near[0]<25?near[1]:r.titel}))}</h2><div class="days">${d.map(x=>`<div><b>${esc(until(x.t)<2?rel(until(x.t)):fmt(x.t,{weekday:'short',day:'numeric'}))}</b><span>${tx(x.kind)}</span><span>${x.max}° / ${x.min}°</span>${x.rain>0?`<small>${tx('Regen {n} %',{n:x.rain})}</small>`:''}</div>`).join('')}</div><p class="soft src">${tx('Vorhersage:')} <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a></p>`;w.hidden=false}
function renderToday(){
  const act=R.filter(r=>state(r).k!=='past').sort(byDate),own=act.filter(r=>!r.fremd),live=own.find(r=>state(r).k==='live'),nx=own.find(r=>until(r.von)>0),top=live||nx,d=n=>pl(n,'1 Tag','{n} Tagen');
  $('trip').innerHTML=loading('r')||(top?`<div class="cur"><h2><a href="#reise-${esc(top.id)}">${esc(top.titel)}</a></h2><p class="soft">${esc(live?tx('Bis {a}',{a:fmt(live.bis||live.von,{day:'numeric',month:'long'})})+(nx?tx(', danach {a} in {b}',{a:nx.titel,b:d(until(nx.von))}):''):tx('Beginnt in {a}, {b}',{a:d(until(top.von)),b:span(top)}))}</p><div class="row">${chatBtn(top,'ink')}<a class="btn" href="#reise-${esc(top.id)}">${tx('Zur Reise')}</a></div></div>`:'<p class="soft">'+tx('Keine Reise geplant. Unter „Reisen“ legst du mit „Neu“ eine an.')+'</p>');
  showWeather(top);
  const all=own.filter(r=>r.status!=='idee').flatMap(r=>r.gebucht.filter(g=>g.datum&&until(g.datum)>=0).map(g=>({r,g}))).sort((a,b)=>when(a.g).localeCompare(when(b.g)));
  const pack=own.filter(r=>{const n=until(r.von);return n!==null&&n>=0&&n<=7&&packOf(r).some(p=>!p.done)});$('hcal').hidden=!mine().some(r=>calItems(r).length);
  // Die nächsten zwei Tage mit Terminen, ein Tag wird nie mittendrin abgeschnitten
  $('dates').innerHTML=[...new Set(all.map(x=>x.g.datum))].slice(0,2).map(t=>{const n=until(t);return `<li><b class="${n<2?'late':''}">${esc(rel(n))}<small>${esc(fmt(t,{day:'numeric',month:'short'}))}</small></b><div>${all.filter(x=>x.g.datum===t).map(({r,g})=>`<a href="#reise-${esc(r.id)}">${g.zeit?`<span>${esc(g.zeit)}</span> `:''}${esc(g.t)}</a>`).join('')}</div></li>`}).join('')
    +pack.map(r=>`<li><b>${tx('Packen')}</b><div><a href="#reise-${esc(r.id)}/packen">${esc((l=>tx('{t}: {a} von {b} eingepackt',{t:r.titel,a:l.filter(p=>p.done).length,b:l.length})+(l.some(p=>p.kaufen)?', '+tx('{n} nachkaufen',{n:l.filter(p=>p.kaufen).length}):''))(packOf(r)))}</a></div></li>`).join('')
    ||(loading('r')?'':'<li style="display:block" class="soft">'+tx('Keine gebuchten Termine eingetragen.')+'</li>');
  const open=act.flatMap(r=>r.aufgaben.map((t,i)=>({r,t,i}))).filter(x=>!x.t.done).sort((a,b)=>(a.t.bis||'9999').localeCompare(b.t.bis||'9999')),li=x=>taskLi(x.r,x.t,x.i,true);
  // Drei Aufgaben, aber alles Überfällige und heute Fällige immer sichtbar
  const now=open.filter((x,i)=>x.t.bis&&(until(x.t.bis)<=0||i<3&&until(x.t.bis)<=14)),rest=open.slice(now.length);
  $('todo').innerHTML=now.map(li).join('')||(loading('r')?'':'<li style="display:block" class="soft">'+tx('In den nächsten zwei Wochen ist nichts fällig.')+'</li>');
  $('later').innerHTML=rest.map(li).join('');$('latern').textContent=pl(rest.length,'1 weitere Aufgabe','{n} weitere Aufgaben');$('latert').hidden=!rest.length}
function renderTrips(){
  const act=R.filter(r=>state(r).k!=='past').sort(byDate),old=R.filter(r=>state(r).k==='past').sort((a,b)=>byDate(b,a));
  $('next').innerHTML=loading('r')||act.map(tripRow).join('')||'<p class="empty">'+tx('Noch keine Reise geplant. Mit „Neu“ legst du die erste an.')+'</p>';
  $('past').innerHTML=old.filter(r=>r.von).concat(old.filter(r=>!r.von)).map(tripRow).join('')||'<p class="empty">'+tx('Noch keine.')+'</p>';
  $('pastn').textContent=tx('Vergangene Reisen ({n})',{n:old.length});
  const I=O.filter(p=>isInfo(p)&&!R.some(r=>r.id===p.reise)).sort((a,b)=>(a.land||'').localeCompare(b.land||'','de')||a.name.localeCompare(b.name,'de'));$('infos').hidden=!I.length;$('infon').textContent=tx('Gut zu wissen ({n})',{n:I.length});$('infol').innerHTML=I.map(infoRow).join('')}
function head(){if(!loaded.r)return;const r=view==='reise'&&R.find(x=>x.id===cur),n=R.filter(x=>state(x).k!=='past').length;
  const [t,s]=r?[r.titel,span(r)]:guest?[guest.titel,pl(O.length,'1 Tipp','{n} Tipps')]:view==='heute'?[tx('Heute'),today().toLocaleDateString(LOC,{weekday:'long',day:'numeric',month:'long'})]:view==='fundgrube'?[tx('Tipps'),tx('{n} gespeichert',{n:tipList().length})]:view==='reisen'?[tx('Reisen'),tx('{n} geplant',{n})]:[tx('Reise'),tx('Nicht gefunden')];
  $('big').textContent=t;$('sub').textContent=s}
const tipTrips=()=>R.filter(r=>state(r).k!=='past'&&tipList().some(p=>fits(r,p))).sort(byDate);
const scopeTrip=()=>guest?null:scope===null?tipTrips().find(r=>!r.fremd&&r.von)||null:R.find(r=>r.id===scope)||null;
function filtered(){const trip=scopeTrip();const q=$('f-q').value.trim().toLowerCase(),l=$('f-land').value,o=$('f-ort').value,a=$('f-art').value,s=$('f-st').value;
  return O.filter(p=>(s==='neu'||!isInfo(p))&&(!trip||fits(trip,p))&&(!l||p.land===l)&&(!o||p.ort===o)&&(!a||p.art===a)&&(!s||(s==='fav'?p.fav:s==='neu'?p.pruefen:p.status===s))&&(!q||[p.name,p.ort,p.land,p.art,p.info,p.notiz,p.quelle].join(' ').toLowerCase().includes(q)))
   .sort((x,y)=>(near&&me?(dist(x)-dist(y)||0):0)||(y.erfasst||'').localeCompare(x.erfasst||'')||(y.fav?1:0)-(x.fav?1:0)||(x.name||'').localeCompare(y.name||'','de'))}
function opts(id,all,vals){const e=$(id),v=e.value,h=`<option value="">${all}</option>`+vals.map(x=>Array.isArray(x)?`<option value="${esc(x[0])}">${esc(x[1])}</option>`:`<option>${esc(x)}</option>`).join('');if(e.dataset.h!==h){e.innerHTML=h;e.dataset.h=h;e.value=v;if(e.selectedIndex<0)e.value=''}}
const statusOpts=()=>opts('f-st',tx('Jeder Status'),[['neu',tx('Neu ausgelesen')],['fav',tx('Favoriten')],...STATI.map(s=>[s,tx(s)])]);
function card(p){return `<article class="line"><div class="m"><h3><button data-place="${esc(p.id)}">${p.fav?`<span class="fav" title="${tx('Favorit')}">★</span> `:''}${esc(p.name)}</button></h3><p>${near&&me&&has(p)?`<b>${esc(far(dist(p)))}</b>, `:''}${esc([tx(p.art),p.ort||p.land,p.status!=='gemerkt'?tx(p.status):'',p.ergaenzen?tx('Claude ergänzt noch'):''].filter(Boolean).join(', '))}</p>${(p.pruefen||guest)&&p.info?`<p class="txt">${esc(p.info)}</p>`:''}</div>${ortlos(p)?'':`<a class="btn x" href="${esc(mapsUrl(p))}" target="_blank" rel="noopener" aria-label="${esc(tx('{a} in Google Maps öffnen',{a:p.name}))}">${pin}</a>`}</article>`}
const infoRow=p=>`<article class="line info"><div class="m"><h3><button data-place="${esc(p.id)}">${esc(p.name)}</button></h3><p>${esc(cut(p.info,90))}</p></div></article>`;
function renderPlaces(){
  const T=tipList(),u=(f,l=T)=>[...new Set(l.map(p=>p[f]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'de'));
  opts('f-land',tx('Alle Länder'),u('land'));const l=$('f-land').value;opts('f-ort',tx('Alle Orte'),u('ort',l?T.filter(p=>p.land===l):T));opts('f-art',tx('Alle Arten'),u('art').map(a=>[a,tx(a)]));statusOpts();
  const st=scopeTrip(),tt=guest?[]:tipTrips();$('scope').hidden=view!=='fundgrube'||!tt.length;
  $('scope').innerHTML=[['',tx('Alle'),T.length],...tt.map(r=>[r.id,r.titel,T.filter(p=>fits(r,p)).length])].map(x=>`<button data-scope="${esc(x[0])}" aria-pressed="${(st?st.id:'')===x[0]}">${esc(x[1])} <small>${x[2]}</small></button>`).join('');
  const f=filtered();$('fcount').textContent=f.length===T.length?'':tx('{a} von {b} Tipps',{a:f.length,b:T.length});$('fcount').hidden=$('f-st').value==='neu'||f.length===T.length;$('tshare').hidden=!!guest||!f.length;
  const w=eingang.length+store.status().shots;$('wartet').hidden=!w;$('wartet').innerHTML=(pl(w,'1 Upload mit Screenshots wartet auf die Auswertung durch Claude.','{n} Uploads mit Screenshots warten auf die Auswertung durch Claude.'))+(eingang.length?' <button class="lnk" id="uploads">'+tx('Ansehen')+'</button>':'');
  const nw=O.filter(p=>p.pruefen),isNew=$('f-st').value==='neu',msg=`${pl(nw.length,'1 neuer Tipp ausgelesen.','{n} neue Tipps ausgelesen.')} <a href="#neu">${nw.length===1?tx('Ansehen'):tx('Alle ansehen')}</a>`;
  $('h-neu').hidden=!nw.length;$('t-neu').hidden=!nw.length||isNew;$('h-neu').innerHTML=$('t-neu').innerHTML=msg;$('neubar').hidden=!isNew||!nw.length;$('seendel').hidden=!nw.some(p=>p.bilder.length);if(!$('seendel').dataset.sure)$('seendel').textContent=tx('Gesehen, Screenshots löschen');
  const nf=['f-land','f-ort','f-art','f-st'].filter(i=>$(i).value).length;$('filt').textContent=tx('Filter')+(nf?` (${nf})`:'');$('filt').setAttribute('aria-expanded',filtOpen);
  const on=near&&!!me,first=on?f.find(has):null;$('near').setAttribute('aria-pressed',near);$('nearn').hidden=!near;
  $('nearn').textContent=!me?tx('Standort wird gesucht …'):first?tx('Der nächste Tipp ist {a} entfernt. Dein Standort bleibt auf diesem Gerät.',{a:far(dist(first))}):tx('Keiner dieser Tipps hat einen Kartenpunkt.');
  $('places').innerHTML=loading('o')||f.slice(0,shown).map(card).join('')||(isNew?`<p class="empty">${tx('Alles angesehen.')} <a href="#fundgrube">${tx('Zu allen Tipps')}</a></p>`:'<p class="empty">'+tx('Kein Tipp passt zu diesen Filtern.')+'</p>');
  $('more').hidden=f.length<=shown;return f}
const when=g=>(g.datum||'9999')+(g.zeit||'99');
/* Gebuchtes: nur was man unterwegs nachsieht, nie Buchungsnummern oder Türcodes */
const bookings=r=>{const g=r.gebucht.map((x,i)=>[x,i]).sort((a,b)=>when(a[0]).localeCompare(when(b[0])));
  return `<h2 class="sec">${tx('Gebucht')}</h2>${g.length?`<ul class="book">${g.map(([x,i])=>`<li><b>${esc(fmt(x.datum,{day:'numeric',month:'short'})||tx('Offen'))}${x.zeit?`<small>${esc(tx('{a} Uhr',{a:x.zeit}))}</small>`:''}</b><div><h3>${esc(x.t)}</h3>${x.info?`<p class="soft">${esc(x.info)}</p>`:''}</div>${pencil('gebucht',i,x.t)}</li>`).join('')}</ul>`:''}<div class="row"><button data-row="gebucht">${tx('Buchung eintragen')}</button>${calItems(r).length?`<button data-cal="${esc(r.id)}">${tx('In den Kalender')}</button>`:''}</div>`};
/* Ablauf nach Tagen, wie er an der Reise steht. Mehrere Einträge am selben Tag zeigen das Datum nur einmal. */
const course=r=>{const l=r.ablauf.slice().sort((a,b)=>when(a).localeCompare(when(b)));
  return `${r.ablaufInfo?`<p class="soft">${esc(r.ablaufInfo)}</p>`:''}<ul class="book">${l.map((x,i)=>{const same=i&&x.datum&&l[i-1].datum===x.datum;return `<li><b>${same?'':esc(fmt(x.datum,{day:'numeric',month:'short'})||tx('Offen'))}${same||!x.datum?'':`<small>${esc(fmt(x.datum,{weekday:'long'}))}</small>`}${x.zeit?`<small>${esc(tx('{a} Uhr',{a:x.zeit}))}</small>`:''}</b><div><h3>${esc(x.t)}</h3>${x.info?`<p class="soft">${esc(x.info)}</p>`:''}</div></li>`}).join('')}</ul>`};
/* Rückblick einer vergangenen Reise und was andere Reisen ins selbe Land daraus lernen. Die Regeln gelten nur für ihre eigene Reise. */
const parts=s=>[...new Set(s.split('\n').map(x=>x.trim()).filter(Boolean))];
const learned=r=>!!(r.gut||r.nicht||r.fehlte);
const lands=r=>r.land.split(',').map(x=>x.trim()).filter(Boolean);
const block=(t,s)=>s?`<h3 class="rb">${t}</h3><p class="pre">${esc(s)}</p>`:'';
const review=r=>r.fremd||state(r).k!=='past'?'':`<h2 class="sec">${tx('Rückblick')}</h2>${block(tx('Was war gut?'),r.gut)}${block(tx('Was nicht wieder?'),r.nicht)}${block(tx('Was fehlte im Gepäck?'),r.fehlte)}${block(tx('Regeln für diese Reise'),r.regeln)}<div class="row"><button data-review="${esc(r.id)}">${learned(r)||r.regeln?tx('Rückblick bearbeiten'):tx('Rückblick schreiben')}</button></div>`;
const earlier=r=>r.fremd||state(r).k==='past'?[]:R.filter(x=>x.id!==r.id&&!x.fremd&&state(x).k==='past'&&learned(x)&&lands(x).some(l=>lands(r).includes(l))).sort((a,b)=>byDate(b,a));
let earlyOpen=false;
function lessons(r){const L=earlier(r);if(!L.length)return'';const have=new Set([...IMMER,...r.packliste.map(p=>p.t)]);
  return `<details id="earlyd" class="fold" ${earlyOpen?'open':''}><summary>${tx('Aus früheren Reisen')} <small>${L.length}</small></summary>${L.map(x=>`<h2 class="sec"><a href="#reise-${esc(x.id)}">${esc(x.titel)}</a></h2>${block(tx('Was war gut?'),x.gut)}${block(tx('Was nicht wieder?'),x.nicht)}${x.fehlte?`<h3 class="rb">${tx('Was fehlte im Gepäck?')}</h3><div class="row">${parts(x.fehlte).map(t=>have.has(t)?`<span class="soft">✓ ${esc(t)}</span>`:`<button data-lack="${esc(t)}" aria-label="${esc(tx('{a} auf die Packliste',{a:t}))}">+ ${esc(t)}</button>`).join('')}</div>`:''}`).join('')}</details>`}
function reviewDlg(id){const r=R.find(x=>x.id===id);if(!r)return;const f=(k,t,s)=>`<label class="full">${t}${s?`<small>${s}</small>`:''}<textarea id="b-${k}">${esc(r[k])}</textarea></label>`;
  open(tx('Rückblick'),`<form>${f('gut',tx('Was war gut?'))}${f('nicht',tx('Was nicht wieder?'))}${f('fehlte',tx('Was fehlte im Gepäck?'),tx('Ein Teil pro Zeile. Du übernimmst es bei der nächsten Reise mit einem Fingertipp.'))}${f('regeln',tx('Regeln für diese Reise'),tx('Werden nicht für andere Reisen vorgeschlagen.'))}${foot()}</form>`);
  wire('r',id,'reisen',()=>{const v=vals();return Object.fromEntries(['gut','nicht','fehlte','regeln'].map(k=>[k,v['b-'+k].trim()]))})}
/* Kalender: kommende Buchungen, offene Fristen und die Reise selbst. f und row: Eintrag, aus dem der Termin stammt */
const calItems=r=>[...r.gebucht.filter(g=>g.datum&&until(g.datum)>=0).map(g=>({r,id:[r.id,g.datum,g.zeit,g.t].join('|'),titel:g.t,info:[g.info,r.titel].filter(Boolean).join('\n'),von:g.datum,zeit:g.zeit,erinnern:true,f:'gebucht',row:g})),
  ...r.aufgaben.filter(t=>t.bis&&!t.done&&until(t.bis)>=0).map(t=>({r,id:[r.id,'frist',t.t].join('|'),titel:tx('Frist: {a}',{a:t.t}),info:r.titel,von:t.bis,zeit:t.zeit,erinnern:true,f:'aufgaben',row:t})),
  ...(r.von&&until(r.bis||r.von)>=0?[{r,id:r.id,titel:r.titel,von:r.von,bis:r.bis&&r.bis>=r.von?r.bis:r.von,f:''}]:[])];
/* Eigene Reisen, deren Termine auf „Heute“ und im gemeinsamen Kalenderfenster stehen */
const mine=()=>R.filter(r=>!r.fremd&&r.status!=='idee'&&state(r).k!=='past');
/* Jeder Termin einzeln wählbar, ohne id aus allen eigenen Reisen, only: nur diesen vorab ankreuzen. Fehlt eine Uhrzeit, lässt sie sich hier ergänzen und steht danach auch in der Reise. */
function calDlg(id,only){const from=id?R.filter(x=>x.id===id):mine(),short={day:'numeric',month:'short'},all=from.flatMap(calItems).sort((a,b)=>(a.von+(a.zeit||'99')).localeCompare(b.von+(b.zeit||'99')));if(!all.length)return;
  const G=[['gebucht',tx('Buchungen')],['aufgaben',tx('Fristen')],['',id?tx('Ganze Reise'):tx('Ganze Reisen')]].map(([f,t])=>[t,all.filter(x=>x.f===f)]).filter(g=>g[1].length),L=G.flatMap(g=>g[1]);
  const li=(x,i)=>`<li><input type="checkbox" id="c-${i}" data-c="${i}" ${x.id===only?'checked':''}><label for="c-${i}">${esc(x.titel)}<br><span class="soft">${esc(x.bis&&x.bis!==x.von?tx('{a} bis {b}',{a:fmt(x.von,short),b:fmt(x.bis,short)}):fmt(x.von,short))}, ${esc([x.zeit?tx('{a} Uhr',{a:x.zeit}):tx('ganztägig'),!id&&x.f?x.r.titel:''].filter(Boolean).join(', '))}</span></label>${x.row&&!x.zeit?`<label class="tm">${tx('Uhrzeit')}<input type="time" id="cz-${i}"></label>`:''}</li>`;
  // Über alle Reisen wird es lang: Fristen und ganze Reisen sind dort erst zugeklappt
  open(tx('In den Kalender'),`<p class="soft" style="margin-top:12px">${tx('Wähle aus, was in deinen Kalender soll. Jeder Eintrag wird ein eigener Termin.')}</p><div class="row"><button id="call">${tx('Alle')}</button><button id="cnone">${tx('Keine')}</button></div>
  ${G.map(([t,l],i)=>`<details class="fold" ${id||!i?'open':''}><summary>${esc(t)} <small>${l.length}</small></summary><ul class="todo cal">${l.map(x=>li(x,L.indexOf(x))).join('')}</ul></details>`).join('')}
  <div class="row"><button class="main" id="cgo"></button></div><p class="soft" style="margin-top:12px">${tx('Mit Uhrzeit erinnert dich der Kalender einen Tag und drei Stunden vorher, sonst am Vortag um 9 Uhr. Spätere Änderungen in der App kommen nicht von allein in den Kalender.')}</p><p class="soft" style="margin-top:8px">${tx('Auf dem iPhone: Wähle im Menü „Kalender“. Fehlt das, tippe auf „In Dateien sichern“ und öffne die Datei dort.')}</p>`);
  const boxes=[...$('db').querySelectorAll('[data-c]')],count=()=>{const n=boxes.filter(b=>b.checked).length;$('cgo').disabled=!n;$('cgo').textContent=n?pl(n,'1 Termin übernehmen','{n} Termine übernehmen'):tx('Noch nichts ausgewählt')},set=v=>{boxes.forEach(b=>b.checked=v);count()};
  $('db').onchange=count;$('call').onclick=()=>set(true);$('cnone').onclick=()=>set(false);count();
  $('cgo').onclick=async()=>{const pick=L.map((x,i)=>({...x,neu:$('cz-'+i)?.value||''})).filter((x,i)=>boxes[i].checked),neu=pick.filter(x=>x.neu);
    if(neu.length&&!await write(()=>neu.forEach(x=>store.setRow(x.r.id,x.f,x.row,{...x.row,zeit:x.neu})),tx('Uhrzeit gespeichert')))return;
    $('dlg').close();save((id?'reise-'+id:'reise-termine')+'.ics',ics(pick.map(x=>x.neu?{...x,zeit:x.neu}:x)))}}
/* Eine Aufgabe oder Buchung anlegen, ändern, löschen */
function rowDlg(f,i){const r=R.find(x=>x.id===cur);if(!r)return;const old=i===undefined?null:r[f][+i],x=old||{},task=f==='aufgaben';if(i!==undefined&&!old)return;
  const c=old&&calItems(r).find(x=>x.row===old),cal=c?`<div class="row"><button type="button" id="wcal">${tx('In den Kalender')}</button></div>`:'';
  open(task?tx('Aufgabe bearbeiten'):old?tx('Buchung bearbeiten'):tx('Buchung eintragen'),task?`<form><label class="full">${tx('Aufgabe')}${inp('w-t',x.t,'required maxlength="200"')}</label><label>${tx('Frist')}${inp('w-datum',x.bis,'type="date"')}</label><label>${tx('Uhrzeit')}${inp('w-zeit',x.zeit,'type="time"')}</label>${foot(old)}</form>${cal}`
   :`<form><label class="full">${tx('Was ist gebucht?')}${inp('w-t',x.t,'required maxlength="200"')}</label><label>${tx('Datum')}${inp('w-datum',x.datum,'type="date"')}</label><label>${tx('Uhrzeit')}${inp('w-zeit',x.zeit,'type="time"')}</label><label class="full">${tx('Hinweis')}<small>${tx('Bitte keine Buchungsnummern oder Türcodes.')}</small><textarea id="w-info">${esc(x.info)}</textarea></label>${foot(old)}</form>${cal}`);
  $('db').querySelector('form').addEventListener('submit',async e=>{e.preventDefault();const v=vals(),t=v['w-t'].trim();if(!t)return;
    const row=task?{t,bis:v['w-datum'],zeit:v['w-datum']&&v['w-zeit'],...(old?{}:{done:false})}:{t,datum:v['w-datum'],zeit:v['w-zeit'],info:v['w-info'].trim()},k=store.lineKey(f,row);
    if((!old||store.lineKey(f,old)!==k)&&r[f].some(y=>store.lineKey(f,y)===k))return toast(tx('Diesen Eintrag gibt es schon'));
    $('ok').disabled=true;if(await write(()=>store.setRow(r.id,f,old,row),tx('Gespeichert')))$('dlg').close();else if($('ok'))$('ok').disabled=false});
  if($('wcal'))$('wcal').onclick=()=>calDlg(r.id,c.id);
  if($('del'))$('del').onclick=()=>sure($('del'),async()=>{if(await write(()=>store.setRow(r.id,f,old,null),tx('Gelöscht')))$('dlg').close()})}
/* Packliste: „Immer dabei“ (IMMER) gilt für jede kommende eigene Reise. An der Reise steht davon nur, was abweicht: eingepackt, nachkaufen oder diesmal weggelassen. */
const GRUND=['Reisepass oder Ausweis','Kreditkarte und Bargeld','Krankenversicherung und Auslandsschutz','Führerschein','Handy und Ladekabel','Powerbank','Reiseadapter','Kopfhörer','Medikamente','Zahnbürste und Kulturbeutel','Sonnenschutz','Unterwäsche und Socken','T-Shirts','Hosen','Pullover oder Jacke','Schuhe','Badesachen','Sonnenbrille','Trinkflasche','Wäschebeutel'].map(x=>tx(x));
const packOf=r=>{const base=r.fremd||state(r).k==='past'?[]:IMMER;
  return [...base.map(t=>({t,done:false,...r.packliste.find(p=>p.t===t),immer:true})),...r.packliste.filter(p=>!base.includes(p.t))].filter(p=>!p.weg)};
const without=r=>r.packliste.filter(p=>p.weg&&IMMER.includes(p.t));
let packOpen=false,infoOpen=false;
function packing(r){const L=packOf(r).map((p,i)=>({...p,i})),n=L.filter(p=>p.done).length,off=without(r).length,own=r.packliste.some(p=>!p.weg&&!IMMER.includes(p.t));
  const from=own?[]:R.filter(x=>x.id!==r.id&&x.packliste.some(p=>!p.weg&&!IMMER.includes(p.t))).sort((a,b)=>byDate(b,a)).slice(0,3);
  const li=p=>`<li><input type="checkbox" id="k-${p.i}" data-pack="${p.i}" ${p.done?'checked':''}><label for="k-${p.i}" style="font-weight:400;display:block" class="${p.done?'done':''}">${esc(p.t)}</label>${p.kaufen?`<button data-bought="${p.i}" aria-label="${esc(tx('{a} ist gekauft',{a:p.t}))}">${tx('Gekauft')}</button>`:'<span></span>'}<button class="ed" data-packed="${p.i}" aria-label="${esc(tx('{a} bearbeiten',{a:p.t}))}">${penSvg}</button></li>`;
  const ul=l=>`<ul class="todo edit pack">${l.map(li).join('')}</ul>`,open=L.filter(p=>!p.done),grp=(t,l)=>l.length?`<h2 class="sec">${t}</h2>${ul(l)}`:'';
  return `<p class="soft">${L.length?tx('{a} von {b} eingepackt',{a:n,b:L.length}):tx('Noch leer.')}</p>
  <form class="addrow" id="pform"><input id="pnew" maxlength="120" placeholder="${tx('Was muss mit?')}" aria-label="${tx('Neuer Eintrag')}" autocomplete="off" required><button>${tx('Hinzufügen')}</button></form>
  ${IMMER.length&&!from.length?'':`<div class="row">${IMMER.length?'':`<button data-packbase>${tx('Grundliste anlegen')}</button>`}${from.map(x=>`<button data-packfrom="${esc(x.id)}">${esc(tx('Von „{a}“ übernehmen',{a:x.titel}))}</button>`).join('')}</div>`}
  ${grp(tx('Nachkaufen'),open.filter(p=>p.kaufen))}${grp(tx('Nur für diese Reise'),open.filter(p=>!p.kaufen&&!p.immer))}${grp(tx('Immer dabei'),open.filter(p=>!p.kaufen&&p.immer))}
  ${n?`<details id="packedl" class="fold" ${packOpen?'open':''}><summary>${tx('Eingepackt')} <small>${n}</small></summary>${ul(L.filter(p=>p.done))}</details>`:''}
  ${off?`<p class="soft" style="margin-top:14px">${pl(off,'1 Teil lässt du diesmal weg.','{n} Teile lässt du diesmal weg.')} <button class="lnk" data-packall>${tx('Zurückholen')}</button></p>`:''}`}
/* Ein Teil der Packliste: immer dabei, nachkaufen oder diesmal weglassen */
function packDlg(i){const r=R.find(x=>x.id===cur),p=r&&packOf(r)[i];if(!p)return;const chk=(id,v,t,s)=>`<label class="chk full"><input type="checkbox" id="${id}" ${v?'checked':''}><span>${t}<small>${s}</small></span></label>`;
  open(p.t,`<form>${chk('q-kauf',p.kaufen,tx('Nachkaufen'),tx('Steht oben auf der Liste, bis du es gekauft hast.'))}${chk('q-immer',p.immer,tx('Immer dabei'),tx('Kommt auf die Packliste jeder Reise.'))}<div class="full row"><button class="main" id="ok">${tx('Speichern')}</button><button type="button" id="qweg">${p.immer?tx('Diesmal weglassen'):tx('Entfernen')}</button></div></form>`);
  $('db').querySelector('form').addEventListener('submit',async e=>{e.preventDefault();const v=vals();
    if(await write(()=>{const d={};if(v['q-kauf']!==!!p.kaufen){d.kaufen=v['q-kauf'];if(d.kaufen)d.done=false}
      // Aus der Grundliste genommen bleibt das Teil auf dieser Reise stehen
      if(v['q-immer']!==!!p.immer){store.packSet(r.id,p.t,d,true);store.setAlways([p.t],v['q-immer'])}else if('kaufen' in d)store.packSet(r.id,p.t,d)},tx('Gespeichert')))$('dlg').close()});
  $('qweg').onclick=async()=>{if(await write(()=>p.immer?store.packSet(r.id,p.t,{weg:true,done:false,kaufen:false}):store.removePack(r.id,p.t),p.immer?tx('Diesmal weggelassen'):tx('Entfernt')))$('dlg').close()}}
document.addEventListener('toggle',e=>{if(e.target.id==='packedl')packOpen=e.target.open;if(e.target.id==='infod')infoOpen=e.target.open;if(e.target.id==='earlyd')earlyOpen=e.target.open},true);
document.addEventListener('submit',async e=>{if(e.target.id!=='tform')return;e.preventDefault();const t=$('tnew').value.trim(),bis=$('tbis').value,r=R.find(x=>x.id===cur);if(!t||!r)return;
  if(r.aufgaben.some(x=>x.t===t)){toast(tx('Diese Aufgabe gibt es schon'));return}
  $('tnew').value=$('tbis').value='';if(!await write(()=>store.setRow(r.id,'aufgaben',null,{t,done:false,bis}),tx('Hinzugefügt'))){$('tnew').value=t;$('tbis').value=bis}});
document.addEventListener('submit',async e=>{if(e.target.id!=='pform')return;e.preventDefault();const t=$('pnew').value.trim(),r=R.find(x=>x.id===cur);if(!t||!r)return;
  if(packOf(r).some(p=>p.t===t)){toast(tx('Steht schon auf der Liste'));return}
  $('pnew').value='';if(!await write(()=>r.packliste.some(p=>p.t===t)?store.packSet(r.id,t,{weg:false}):store.addPack(r.id,[t]),tx('Hinzugefügt')))$('pnew').value=t;$('pnew')?.focus()});
function renderTrip(){
  const r=R.find(x=>x.id===cur),v=$('v-reise');
  if(!r){$('segs').innerHTML='';v.innerHTML=loading('r')||`<p class="empty">${tx('Diese Reise gibt es nicht mehr.')} <a href="#reisen">${tx('Zu allen Reisen')}</a></p>`;return[]}
  const s=state(r),tips=tipList().filter(p=>fits(r,p)).sort((a,b)=>(b.fav?1:0)-(a.fav?1:0)||a.name.localeCompare(b.name,'de')),T=r.aufgaben||[];
  const groups=ARTEN.concat([...new Set(tips.map(p=>p.art))].filter(a=>!ARTEN.includes(a))).map(a=>[a,tips.filter(p=>p.art===a)]).filter(g=>g[1].length);
  if(seg==='ablauf'&&!r.ablauf.length)seg='';
  const open=T.filter(t=>!t.done).length,P=packOf(r),infos=infosOf(r);
  $('segs').innerHTML=[['',tx('Überblick'),''],...(r.ablauf.length?[['ablauf',tx('Ablauf'),'']]:[]),['aufgaben',tx('Aufgaben'),open||''],['packen',tx('Packen'),P.filter(p=>!p.done).length||''],['tipps',tx('Tipps'),tips.length||'']].map(x=>`<button data-seg="${x[0]}" aria-pressed="${seg===x[0]}">${x[1]}${x[2]!==''?` <small>${x[2]}</small>`:''}</button>`).join('');$('segs').classList.toggle('five',!!r.ablauf.length);
  // Angefangenes nicht verlieren, wenn der Abgleich die Ansicht neu aufbaut
  const draft=[...v.querySelectorAll('.addrow input')].map(e=>({id:e.id,v:e.value,f:document.activeElement===e}));
  v.innerHTML=seg==='aufgaben'?`<form class="addrow task" id="tform"><input id="tnew" maxlength="200" placeholder="${tx('Was ist zu tun?')}" aria-label="${tx('Neue Aufgabe')}" autocomplete="off" required><label>${tx('Frist')}<input id="tbis" type="date" aria-label="${tx('Frist, kann leer bleiben')}"></label><button>${tx('Hinzufügen')}</button></form><ul class="todo edit">${T.map((t,i)=>[t,i]).sort((a,b)=>a[0].done-b[0].done||(a[0].bis||'9999').localeCompare(b[0].bis||'9999')).map(x=>taskLi(r,...x)).join('')||'<li style="display:block" class="soft">Noch keine.</li>'}</ul>`
  :seg==='packen'?packing(r)
  :seg==='ablauf'&&r.ablauf.length?course(r)
  :seg==='tipps'?`<div class="list two">${groups.map(g=>`<h2 class="grp">${esc(tx(g[0]))}</h2>${g[1].map(card).join('')}`).join('')||'<p class="empty">'+tx('Noch keine Tipps in dieser Gegend.')+'</p>'}</div><p class="soft" style="margin-top:14px">${tx('Höchstens {n} km von den Orten dieser Reise oder ihr direkt zugeordnet.',{n:r.radius||40})}</p>${tips.length?`<div class="row"><button data-share="${esc(r.id)}">${tx('Tipps teilen')}</button></div>`:''}`
  :`<p><span class="st ${esc(s.k)}">${esc(s.t)}</span> <span class="soft">${esc([r.land,r.mit].filter(Boolean).join(', '))}</span></p><p style="margin-top:10px;max-width:70ch">${esc(r.kurz)}</p>
  <div class="row">${chatBtn(r,'ink')}${linkBtns(r.links.filter(l=>safe(l.u)))}<button data-edit-trip="${esc(r.id)}">${tx('Bearbeiten')}</button>${tips.length?`<button data-share="${esc(r.id)}">${tx('Tipps teilen')}</button>`:''}</div>${driveHint(r.links.filter(l=>safe(l.u)))}${bookings(r)}${review(r)}${lessons(r)}${infos.length?`<details id="infod" class="fold" ${infoOpen?'open':''}><summary>${tx('Gut zu wissen')} <small>${infos.length}</small></summary><div class="list">${infos.map(infoRow).join('')}</div></details>`:''}`;
  for(const x of draft)if($(x.id)){$(x.id).value=x.v;if(x.f)$(x.id).focus({preventScroll:true})}
  return tips}
function render(){
  const tips=view==='reise'&&seg==='tipps',can=view!=='heute'&&(view!=='reise'||tips),map=can&&mapOn;
  for(const k of['heute','reisen','fundgrube','reise'])$('v-'+k).hidden=view!==k||map;
  for(const k of['heute','reisen','fundgrube'])if(k===view||(k==='reisen'&&view==='reise'))$('n-'+k).setAttribute('aria-current','page');else $('n-'+k).removeAttribute('aria-current');
  $('back').hidden=$('segs').hidden=view!=='reise';$('info').hidden=view==='reise';$('tools').hidden=!can;$('f-q').hidden=$('near').hidden=$('filt').hidden=view!=='fundgrube';$('filters').hidden=view!=='fundgrube'||!filtOpen;
  $('m-list').setAttribute('aria-pressed',!map);$('m-map').setAttribute('aria-pressed',map);document.querySelector('.mapbox').hidden=!map;
  head();renderToday();renderTrips();const f=renderPlaces(),t=view==='reise'?renderTrip():[];
  if(!map)return;
  if(view==='reisen')setDots(R.flatMap(r=>{const p=pts(r)[0];return p?[{id:r.id,lat:p[0],lng:p[1],name:r.titel,label:r.titel,dim:state(r).k==='past',open:()=>location.hash='reise-'+r.id}]:[]}));
  else if(view==='fundgrube'&&near&&me){const d=f.filter(has).map(placeDot);setDots(d,[...d.slice(0,8),me])}
  else setDots((tips?t:f).filter(has).map(placeDot));
}
const pos={};history.scrollRestoration='manual';
function route(){if(guest){view='fundgrube';render();return}
  const h=location.hash.slice(1),o=view+cur;pos[o]=scrollY;
  if(h.startsWith('reise-')){const m=h.slice(6).match(/^(.*?)(?:\/(ablauf|aufgaben|packen|tipps))?$/);view='reise';cur=m[1];seg=m[2]||''}else{view=h==='neu'?'fundgrube':['reisen','fundgrube'].includes(h)?h:'heute';cur=seg='';if(h==='neu'){statusOpts();for(const i of['f-q','f-land','f-ort','f-art'])$(i).value='';$('f-st').value='neu';near=false;scope=''}else if($('f-st').value==='neu'){$('f-st').value='';scope=null}}
  if(o!==view+cur){mapOn=false;$('v-reise').innerHTML=''}
  render();if(o!==view+cur)scrollTo(0,view==='reise'?0:pos[view]||0)}
$('m-list').onclick=()=>{mapOn=false;render()};$('m-map').onclick=()=>{mapOn=true;render();scrollTo(0,0)};
$('filt').onclick=()=>{filtOpen=!filtOpen;render()};
addEventListener('hashchange',()=>{if(guest||location.hash.startsWith('#teilen='))location.reload();else route()});
for(const i of['f-q','f-land','f-ort','f-art','f-st'])$(i).addEventListener('input',()=>{shown=30;if($(i).value)scope='';render()});
/* ---------- In meiner Nähe ---------- */
function locate(){near=true;scope='';shown=30;render();const no=t=>{if(!me)near=false;render();toast(t)};
  if(!navigator.geolocation)return no(tx('Dieses Gerät gibt keinen Standort weiter.'));
  navigator.geolocation.getCurrentPosition(p=>{me={lat:p.coords.latitude,lng:p.coords.longitude,at:Date.now()};if(near)render()},
    e=>no(e.code===1?tx('Kein Zugriff auf den Standort. Bitte in den Einstellungen des Geräts unter „Datenschutz“ und „Ortungsdienste“ erlauben.'):tx('Der Standort wurde nicht gefunden. Bitte noch einmal versuchen.')),{enableHighAccuracy:true,timeout:15000,maximumAge:60000})}
$('near').onclick=()=>{if(near){near=false;me=null;render()}else locate()};
let shownDay=iso(new Date());
document.addEventListener('visibilitychange',()=>{if(document.hidden)return;if(near&&me&&Date.now()-me.at>12e4)locate();
  if(shownDay!==iso(new Date())){shownDay=iso(new Date());render()}});
$('more').onclick=()=>{shown+=30;render()};

/* ---------- Speichern ---------- */
let tt;function toast(t){$('toast').textContent=t;$('toast').hidden=false;clearTimeout(tt);tt=setTimeout(()=>$('toast').hidden=true,2600)}
async function write(fn,ok){if(guest)return false;try{await fn();toast(ok);return true}catch(e){toast(tx('Nicht gespeichert. Der Speicher auf dem Gerät ist voll oder gesperrt.'));render();return false}}
document.addEventListener('change',e=>{const d=e.target.dataset;if(d.pack!==undefined){const r=R.find(x=>x.id===cur),p=r&&packOf(r)[+d.pack];if(p)write(()=>store.packSet(r.id,p.t,e.target.checked?{done:true,kaufen:false}:{done:false}),e.target.checked?tx('Eingepackt'):tx('Wieder offen'));return}if(d.task===undefined)return;const r=R.find(x=>x.id===d.task);if(!r)return;
  write(()=>store.setTask(r.id,r.aufgaben[+d.i].t,e.target.checked),e.target.checked?tx('Erledigt'):tx('Wieder offen'))});
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;if(b.id==='uploads')uploadsDlg();else if(d.place)placeDlg(d.place);
  else if(d.drop!==undefined){picked.splice(+d.drop,1);showPicked()}
  else if(d.seg!==undefined){history.replaceState(null,'','#reise-'+cur+(d.seg?'/'+d.seg:''));seg=d.seg;mapOn=false;render();scrollTo(0,0)}
  else if(d.row)rowDlg(d.row,d.i);
  else if(d.cal!==undefined)calDlg(d.cal);
  else if(d.scope!==undefined){scope=d.scope;shown=30;render()}
  else if(d.share!==undefined)shareDlg(d.share);
  else if(d.pages){const r=R.find(x=>x.id===d.pages);if(r)open(tx('Seiten zu {a}',{a:r.titel}),`<div class="row">${linkBtns(pageList(r))}</div>${safe(r.chat)?`<div class="row"><a class="btn" ${chatAttr(r.chat)}>${bubble}${tx('Im Chat verbessern')}</a></div>`:''}`)}
  else if(d.editPlace)placeForm(d.editPlace);else if(d.editTrip)tripForm(d.editTrip);
  else if(d.near){location.hash='fundgrube';locate()}
  else if(d.packed!==undefined)packDlg(+d.packed);
  else if(d.review)reviewDlg(d.review);
  else if(d.lack){const r=R.find(x=>x.id===cur);if(r)write(()=>store.addPack(r.id,[d.lack]),tx('Steht jetzt auf der Packliste'))}
  else if(d.packbase!==undefined)write(()=>store.setAlways(GRUND,true),tx('Grundliste angelegt'));
  else if(d.bought!==undefined||d.packfrom||d.packall!==undefined){const r=R.find(x=>x.id===cur);if(!r)return;
    if(d.bought!==undefined){const p=packOf(r)[+d.bought];if(p)write(()=>store.packSet(r.id,p.t,{kaufen:false}),tx('Gekauft'))}
    else if(d.packfrom)write(()=>store.addPack(r.id,R.find(x=>x.id===d.packfrom).packliste.filter(p=>!p.weg&&!IMMER.includes(p.t)).map(p=>p.t)),tx('Liste eingefügt'));
    else write(()=>without(r).forEach(p=>store.packSet(r.id,p.t,{weg:false})),tx('Wieder auf der Liste'))}});

/* ---------- Dialoge ---------- */
function open(t,h){$('db').onchange=null;$('dt').textContent=t;$('db').innerHTML=h;if(!$('dlg').open)$('dlg').showModal();$('dlg').scrollTop=0}
$('dx').onclick=()=>$('dlg').close();
function placeDlg(id){const p=O.find(x=>x.id===id);if(!p)return;const src=safe(p.quelleUrl),r=R.find(x=>x.id===p.reise);
  open(p.name,`<p class="soft">${esc([tx(p.art),p.ort,p.land,guest||isInfo(p)?'':tx(p.status)].filter(Boolean).join(', '))}</p>${p.notiz?`<p class="note" style="margin-top:10px">${esc(p.notiz)}</p>`:''}<p style="margin-top:10px;white-space:pre-line">${esc(p.info)}</p><p class="soft" style="margin-top:10px">${p.quelle?tx('Quelle: ')+(src?`<a href="${esc(src)}" target="_blank" rel="noopener">${esc(p.quelle)}</a>`:esc(p.quelle))+'<br>':''}${r?tx('Reise: ')+esc(r.titel)+'<br>':''}${guest?'':esc(tx('Erfasst am {a}',{a:fmt(p.erfasst)||tx('unbekannt')}))}</p>${guest||isInfo(p)?'':`<div class="row"><button id="qfav" aria-pressed="${p.fav}">${p.fav?'★':'☆'} ${tx('Favorit')}</button><button id="qda" aria-pressed="${p.status==='war da'}">${p.status==='war da'?'✓ ':''}${tx('War da')}</button></div>`}<div class="row">${ortlos(p)?'':`<a class="btn" href="${esc(mapsUrl(p))}" target="_blank" rel="noopener">Google Maps</a>`}${p.bilder.length?`<button id="orig">${pl(p.bilder.length,'Screenshot ansehen','Screenshots ansehen')}</button><button id="origdel">${pl(p.bilder.length,'Screenshot löschen','Screenshots löschen')}</button>`:''}${p.pruefen?'<button class="ink" id="passt">'+tx('Gesehen')+'</button>':''}${guest?'':`<button data-edit-place="${esc(id)}">${tx('Bearbeiten')}</button>`}</div>`);
  if($('qfav')){const quick=(d,ok)=>write(()=>store.update('orte/'+id,d,p),ok).then(y=>{if(y)placeDlg(id)});
    $('qfav').onclick=()=>quick({fav:!p.fav},p.fav?tx('Kein Favorit mehr'):tx('Als Favorit gemerkt'));$('qda').onclick=()=>quick({status:p.status==='war da'?'gemerkt':'war da'},tx('Gemerkt'))}
  if($('passt'))$('passt').onclick=async()=>{if(await write(()=>store.setSeen([id]),tx('Als gesehen markiert')))$('dlg').close()};
  if($('origdel'))$('origdel').onclick=()=>sure($('origdel'),async()=>{const n=O.filter(x=>x.id!==id&&x.bilder.some(b=>p.bilder.includes(b))).length;if(await write(()=>store.dropImages(p.bilder),n?pl(n,'Gelöscht, auch bei einem weiteren Tipp','Gelöscht, auch bei {n} weiteren Tipps'):tx('Gelöscht')))$('dlg').close()});
  if($('orig'))$('orig').onclick=async()=>{const b=$('orig');b.disabled=true;b.textContent=tx('Wird geladen …');try{for(const x of p.bilder){const i=new Image();i.className='shot';i.alt=tx('Screenshot zu {a}',{a:p.name});i.src=await store.image(x);if(!b.isConnected)return;$('db').append(i)}b.remove()}catch(e){b.disabled=false;b.textContent=tx('Noch einmal versuchen');toast(e.net?tx('Zum Ansehen brauchst du Internet.'):tx('Das Bild konnte nicht geladen werden.'))}}}
/* Löschen erst beim zweiten Tippen */
function sure(b,fn){if(b.dataset.sure){delete b.dataset.sure;fn()}else{b.dataset.sure=1;b.textContent=tx('Wirklich löschen?')}}
$('seen').onclick=()=>write(()=>store.setSeen(O.filter(p=>p.pruefen).map(p=>p.id)),tx('Alles als gesehen markiert'));
$('seendel').onclick=()=>sure($('seendel'),()=>{const l=O.filter(p=>p.pruefen);write(()=>{store.dropImages([...new Set(l.flatMap(p=>p.bilder))]);store.setSeen(l.map(p=>p.id))},tx('Gesehen, Screenshots gelöscht'))});
function uploadsDlg(){open(tx('Screenshots in der Warteschlange'),eingang.map((u,i)=>`<div class="line"><div class="m"><h3>${pl(u.bilder.length,'1 Bild','{n} Bilder')}${u.name?': '+esc(u.name):''}</h3><p>${esc([fmt(u.erfasst),u.notiz].filter(Boolean).join(', '))}</p></div><button class="x" data-up="${i}">${tx('Löschen')}</button></div>`).join('')||'<p class="empty">'+tx('Nichts mehr in der Warteschlange.')+'</p>');
  $('db').querySelectorAll('[data-up]').forEach(b=>{const u=eingang[+b.dataset.up];b.onclick=()=>sure(b,async()=>{if(await write(()=>store.removeUpload(u.id),tx('Upload gelöscht')))uploadsDlg()})})}
/* Allgemeine Reiseinfos ohne Ort haben kein Ziel in Google Maps */
const ortlos=p=>p.art==='Reiseinfo'&&!has(p)&&!p.maps;
function listDlg(it){open(tx('{n} Einträge an dieser Stelle',{n:it.length}),'<div class="row">'+it.map((i,n)=>`<button data-n="${n}">${esc(i.name)}</button>`).join('')+'</div>');$('db').querySelectorAll('[data-n]').forEach(b=>b.onclick=()=>{$('dlg').close();it[b.dataset.n].open()})}
const sl=(id,vals,v)=>`<select id="${id}">${vals.map(x=>{const[a,b]=Array.isArray(x)?x:[x,x];return `<option value="${esc(a)}" ${a===v?'selected':''}>${esc(b)}</option>`}).join('')}</select>`;
const inp=(id,v,x='')=>`<input id="${id}" value="${esc(v)}" ${x}>`;
function coords(t){t=(t||'').trim();const m=t.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/)||t.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/)||t.match(/[?&](?:q|query|ll)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i)||t.match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);if(!m)return null;const a=+m[1],b=+m[2];return Math.abs(a)<=90&&Math.abs(b)<=180?[a,b]:null}
const foot=(id)=>`<div class="full row"><button class="main" id="ok">${tx('Speichern')}</button>${id?'<button type="button" id="del">'+tx('Löschen')+'</button>':''}</div>`;
const vals=()=>Object.fromEntries([...$('db').querySelectorAll('input,select,textarea')].map(e=>[e.id,e.type==='checkbox'?e.checked:e.value]));
function wire(kind,id,coll,build,v0){
  const was=id?(kind==='r'?R:O).find(x=>x.id===id):{};if(v0)for(const[k,v]of Object.entries(v0)){const e=$(k);if(e)e.type==='checkbox'?e.checked=v:e.value=v}
  const f=$('db').querySelector('form');f.addEventListener('submit',async e=>{e.preventDefault();const d=build();if(!d)return;$('ok').disabled=true;
    const good=await write(()=>id?store.update(coll+'/'+id,d,was):store.add(coll,d),tx('Gespeichert'));if(good)$('dlg').close();else if($('ok'))$('ok').disabled=false});
  if($('del'))$('del').onclick=async()=>{if($('del').dataset.sure){if(await write(()=>store.remove(coll+'/'+id),tx('Gelöscht')))$('dlg').close()}else{$('del').dataset.sure=1;$('del').textContent=tx('Wirklich löschen?')}}}
/* Schneller Tipp oder Screenshots: Claude ergänzt den Rest beim täglichen Lauf (Feld "ergaenzen" oder Sammlung "eingang") */
let picked=[];
async function shrink(file){ // auf höchstens 1200 × 2600 Punkte verkleinern, Standortdaten im Foto fallen dabei weg
  const u=URL.createObjectURL(file),i=new Image();
  try{i.src=u;await i.decode();const k=Math.min(1,1200/i.naturalWidth,2600/i.naturalHeight),c=document.createElement('canvas');c.width=Math.max(1,Math.round(i.naturalWidth*k));c.height=Math.max(1,Math.round(i.naturalHeight*k));
    const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(i,0,0,c.width,c.height);const d=c.toDataURL('image/jpeg',.82);c.width=c.height=0;return d}
  finally{URL.revokeObjectURL(u)}}
async function pick(files){let bad=0;for(const f of files){if(picked.length>=10){toast(tx('Höchstens zehn Bilder auf einmal.'));break}try{picked.push(await shrink(f))}catch{bad++}}
  if(bad)toast(pl(bad,'Ein Bild konnte nicht gelesen werden.','{n} Bilder konnten nicht gelesen werden.'));showPicked()}
function showPicked(){if(!$('shots'))return;$('shots').innerHTML=picked.map((d,i)=>`<button type="button" data-drop="${i}" aria-label="${tx('Bild {n} entfernen',{n:i+1})}"><img src="${esc(d)}" alt=""></button>`).join('');
  $('p-name').required=!picked.length;$('namel').textContent=picked.length?tx('Name (kann leer bleiben)'):tx('Name');$('ptext').textContent=picked.length?tx('Weitere Bilder auswählen'):tx('Screenshots auswählen');
  $('phint').textContent=picked.length?tx('Claude liest die Bilder beim nächsten täglichen Lauf aus und legt daraus Tipps an.'):tx('Art, Ort, Beschreibung und Kartenpunkt ergänzt Claude beim nächsten täglichen Lauf.')}
document.addEventListener('paste',e=>{if(guest||!$('shots')||!$('dlg').open)return;const f=[...e.clipboardData.files].filter(x=>x.type.startsWith('image/'));if(f.length){e.preventDefault();pick(f)}});
function quickForm(){const reise=view==='reise'?cur:'';picked=[];
  open(tx('Neuer Tipp'),`<form><label class="full pick"><span id="ptext"></span><input type="file" id="p-files" accept="image/*" multiple></label><div class="full shots" id="shots"></div>
  <label class="full"><span id="namel"></span>${inp('p-name','','maxlength="140" autocomplete="off"')}</label>
  <label class="full">${tx('Meine Notiz')}<small>${tx('Zum Beispiel Ort, wer es empfohlen hat oder was gut ist.')}</small><textarea id="p-notiz"></textarea></label>
  <label class="full">${tx('Link')}<small>${tx('Kann leer bleiben.')}</small>${inp('p-url','','type="url"')}</label>
  <p class="full soft" id="phint"></p>${foot()}</form>
  <div class="row"><button type="button" id="full">${tx('Alle Felder selbst ausfüllen')}</button><button type="button" id="sw">${tx('Reise anlegen')}</button></div>`);
  showPicked();$('p-files').onchange=e=>{pick([...e.target.files]);e.target.value=''};
  $('sw').onclick=()=>tripForm();$('full').onclick=()=>placeForm('',vals());
  $('db').querySelector('form').addEventListener('submit',async e=>{e.preventDefault();const v=vals(),name=v['p-name'].trim(),url=v['p-url'].trim(),notiz=v['p-notiz'].trim(),erfasst=iso(new Date());
    if(!name&&!picked.length)return toast(tx('Bitte einen Namen eintragen oder ein Bild auswählen.'));if(url&&!safe(url))return toast(tx('Der Link muss mit https:// beginnen.'));$('ok').disabled=true;
    const good=picked.length?await write(()=>store.addShots(picked.map(d=>d.split(',')[1]),{name,notiz,link:url,reise,erfasst}),pl(picked.length,'Screenshot gespeichert','{n} Screenshots gespeichert'))
      :await write(()=>store.add('orte',{name,notiz,quelleUrl:url,quelle:'',art:'Sonstiges',status:'gemerkt',ort:'',land:'',info:'',maps:'',reise,fav:false,lat:null,lng:null,erfasst,ergaenzen:true}),tx('Gespeichert'));
    if(good){picked=[];$('dlg').close()}else if($('ok'))$('ok').disabled=false})}
function placeForm(id,v0){const p=id?O.find(x=>x.id===id):{status:'gemerkt',art:'Restaurant',reise:view==='reise'?cur:''};if(!p)return;
  open(id?tx('Tipp bearbeiten'):tx('Neuer Tipp'),`${id?'':`<div class="row"><button type="button" id="sw">${tx('Stattdessen eine Reise anlegen')}</button></div>`}<form>
  <label class="full">${tx('Name')}${inp('p-name',p.name,'required maxlength="140"')}</label><label>${tx('Art')}${sl('p-art',(ARTEN.includes(p.art)?ARTEN:[...ARTEN,p.art]).map(a=>[a,tx(a)]),p.art)}</label><label>${tx('Status')}${sl('p-status',STATI.map(x=>[x,tx(x)]),p.status)}</label>
  <label>${tx('Ort')}${inp('p-ort',p.ort,`placeholder="${tx('z. B. Lissabon')}"`)}</label><label>${tx('Land')}${inp('p-land',p.land)}</label>
  <label class="full">${tx('Meine Notiz')}<textarea id="p-notiz">${esc(p.notiz)}</textarea></label><label class="full">${tx('Beschreibung')}<textarea id="p-info">${esc(p.info)}</textarea></label>
  <label class="full">${tx('Kartenpunkt')}<small>${tx('Koordinaten oder langer Google-Maps-Link. Leer lassen, wenn unbekannt.')}</small>${inp('p-pos',has(p)?p.lat+', '+p.lng:'')}</label>
  <label>${tx('Quelle')}${inp('p-quelle',p.quelle,`placeholder="${tx('z. B. Instagram')}"`)}</label><label>${tx('Link zur Quelle')}${inp('p-url',p.quelleUrl,'type="url"')}</label>
  <label>${tx('Gehört zu')}${sl('p-reise',[['',tx('keiner Reise')],...R.slice().sort(byDate).map(r=>[r.id,r.titel])],p.reise||'')}</label><label class="chk">${`<input type="checkbox" id="p-fav" ${p.fav?'checked':''}>`}${tx('Favorit')}</label><label class="chk full"><input type="checkbox" id="p-erg" ${p.ergaenzen?'checked':''}>${tx('Claude soll fehlende Angaben ergänzen')}</label>${foot(id)}</form>`);
  if($('sw'))$('sw').onclick=()=>tripForm();
  wire('p',id,'orte',()=>{const v=vals(),raw=v['p-pos'].trim(),c=coords(raw);if(raw&&!c){toast(tx('Kartenpunkt nicht erkannt. Kurze Google-Links enthalten keine Koordinaten.'));return null}
    const d={name:v['p-name'].trim(),art:v['p-art'],status:v['p-status'],ort:v['p-ort'].trim(),land:v['p-land'].trim(),notiz:v['p-notiz'].trim(),info:v['p-info'].trim(),quelle:v['p-quelle'].trim(),quelleUrl:v['p-url'].trim(),reise:v['p-reise'],fav:v['p-fav'],ergaenzen:v['p-erg'],lat:c?c[0]:null,lng:c?c[1]:null};
    if(!id){d.erfasst=iso(new Date());d.maps=/^https:\/\//.test(raw)?raw:''}return d},v0)}
function tripForm(id,v0){const r=id?R.find(x=>x.id===id):{status:'idee',radius:40};if(!r)return;const P=pts(r).map(p=>p.join(', ')).join('\n');
  open(id?tx('Reise bearbeiten'):tx('Neue Reise'),`${id?'':`<div class="row"><button type="button" id="sw">${tx('Stattdessen einen Tipp anlegen')}</button></div>`}<form><label class="full">${tx('Titel')}${inp('r-titel',r.titel,'required maxlength="100"')}</label><label>${tx('Land')}${inp('r-land',r.land)}</label><label>${tx('Status')}${sl('r-status',RST,r.status)}</label>
  <label>${tx('Von')}${inp('r-von',r.von,'type="date"')}</label><label>${tx('Bis')}${inp('r-bis',r.bis,'type="date"')}</label><label class="full">${tx('Wer kommt mit?')}${inp('r-mit',r.mit)}</label><label class="full">${tx('Kurz beschrieben')}<textarea id="r-kurz">${esc(r.kurz)}</textarea></label>
  <label class="full">${tx('Link zum Chat')}<small>${tx('Adresse des Threads, in dem wir diese Reise planen.')}</small>${inp('r-chat',r.chat,'type="url"')}</label>
  <label class="full">${tx('Links')}<small>${tx('Eine Zeile pro Link: Titel | https://…')}</small><textarea id="r-links">${esc((r.links||[]).map(l=>l.t+' | '+l.u).join('\n'))}</textarea></label>
  <label class="full">${tx('Orte auf der Karte')}<small>${tx('Koordinaten oder langer Google-Maps-Link, einer pro Zeile.')}</small><textarea id="r-pos">${esc(P)}</textarea></label><label>${tx('Umkreis für Tipps in km')}${inp('r-rad',r.radius||40,'type="number" min="1" max="2000"')}</label><label class="chk"><input type="checkbox" id="r-fremd" ${r.fremd?'checked':''}>${tx('Ich reise nicht selbst mit')}</label>${foot(id)}</form>`);
  if($('sw'))$('sw').onclick=()=>quickForm();
  wire('r',id,'reisen',()=>{const v=vals(),ln=k=>v[k].split('\n').map(s=>s.trim()).filter(Boolean);
    if(v['r-von']&&v['r-bis']&&v['r-bis']<v['r-von']){toast(tx('Das Ende liegt vor dem Anfang.'));return null}
    const pos=ln('r-pos').map(coords);if(pos.includes(null)){toast(tx('Ein Kartenpunkt wurde nicht erkannt.'));return null}
    const links=ln('r-links').map(s=>{const i=s.lastIndexOf('|');return i<0?{t:'Link',u:s}:{t:s.slice(0,i).trim(),u:s.slice(i+1).trim()}});if(links.some(l=>!safe(l.u))){toast(tx('Links müssen mit https:// beginnen.'));return null}
    return{titel:v['r-titel'].trim(),land:v['r-land'].trim(),status:v['r-status'],von:v['r-von'],bis:v['r-bis'],mit:v['r-mit'].trim(),kurz:v['r-kurz'].trim(),...(id?{}:{aufgaben:[],gebucht:[]}),chat:v['r-chat'].trim(),fremd:v['r-fremd'],links,punkte:pos.map(p=>({lat:p[0],lng:p[1]})),radius:+v['r-rad']||40}},v0)}
$('add').onclick=()=>view==='reisen'?tripForm():quickForm();

/* ---------- Teilen ---------- */
/* Der Link enthält die Tipps selbst, hinter dem #. Dieser Teil geht nie an einen Server. Was hineinkommt, bestimmt teilen.js. */
function shareDlg(id){const r=id&&R.find(x=>x.id===id),list=(r?tipList().filter(p=>fits(r,p)):filtered().filter(p=>!isInfo(p))).slice().sort((a,b)=>a.name.localeCompare(b.name,'de')),who=people(R.map(x=>x.mit),O.flatMap(p=>[p.ort,p.land]));
  const items=list.map(p=>({p,info:clean(p.info,who),on:!(p.art==='Hotel'||p.art==='Reiseinfo'||p.status==='eher nicht'||tellsPlans(p,who))}));
  const one=k=>{const v=[...new Set(list.map(p=>p[k]).filter(Boolean))];return v.length===1?v[0]:''};
  open(tx('Tipps teilen'),`<p class="note" style="margin-top:12px">${tx('Deine Freunde sehen Name, Art, Ort, Beschreibung und Karte. Zeiträume, Buchungen, Aufgaben, Notizen und Mitreisende sind nicht dabei.')}</p>
  <form><label class="full">${tx('Titel')}${inp('s-titel',plainTitle(r?r.titel:scopeTrip()?.titel||one('ort')||one('land'))||tx('Reisetipps'),'maxlength="80"')}</label><label class="chk full"><input type="checkbox" id="s-info" checked>${tx('Beschreibungen mitschicken')}</label></form>
  <p style="margin-top:14px"><b id="s-n"></b></p><p class="soft" id="s-warn" role="status"></p><div class="row"><button class="main" id="s-go" disabled>${tx('Link teilen')}</button><button id="s-look" disabled>${tx('Vorschau')}</button></div>
  <details><summary>${tx('Auswahl ändern')}</summary><p class="soft">${tx('Hotels und Tipps, die etwas über deine Pläne verraten könnten, sind zuerst abgewählt.')}</p><div class="row"><button id="s-all">${tx('Alle')}</button><button id="s-none">${tx('Keine')}</button></div><ul class="todo">${items.map((x,i)=>`<li><input type="checkbox" id="s-${i}" data-s="${i}" ${x.on?'checked':''}><label for="s-${i}" style="font-weight:400;display:block">${esc(x.p.name)}<br><span class="soft">${esc([tx(x.p.art),x.p.ort].filter(Boolean).join(', '))}</span></label></li>`).join('')}</ul></details>`);
  let url='',turn=0;const boxes=[...$('db').querySelectorAll('[data-s]')];
  const make=async()=>{const me=++turn,pick=items.filter((x,i)=>boxes[i].checked),info=$('s-info').checked;$('s-go').disabled=$('s-look').disabled=true;$('s-n').textContent=pl(pick.length,'1 Tipp ausgewählt','{n} Tipps ausgewählt');
    const code=pick.length?await pack({titel:$('s-titel').value.trim()||tx('Reisetipps'),orte:pick.map(x=>({...x.p,info:info?x.info:'',quelleUrl:own(x.p.quelleUrl)||!safe(x.p.quelleUrl)?'':x.p.quelleUrl}))}):'';
    if(me!==turn||!$('s-go'))return;url=location.origin+location.pathname+'#teilen='+code;const long=url.length>30000;
    $('s-warn').textContent=long?tx('Der Link wird zu lang. Bitte weniger Tipps auswählen oder die Beschreibungen weglassen.'):url.length>8000?tx('Der Link wird sehr lang. Manche Apps kürzen ihn. Weniger Tipps sind sicherer.'):'';$('s-go').disabled=$('s-look').disabled=!pick.length||long};
  $('db').onchange=$('s-titel').oninput=make;
  $('s-all').onclick=()=>{boxes.forEach(b=>b.checked=true);make()};$('s-none').onclick=()=>{boxes.forEach(b=>b.checked=false);make()};
  $('db').querySelector('form').onsubmit=e=>e.preventDefault();$('s-look').onclick=()=>{location.href=url};
  $('s-go').onclick=async()=>{const title=$('s-titel').value.trim()||tx('Reisetipps');
    if(matchMedia('(pointer:coarse)').matches&&navigator.share){try{await navigator.share({title,url})}catch(e){if(e.name!=='AbortError')toast(tx('Das Teilen hat nicht geklappt.'))}return}
    try{await navigator.clipboard.writeText(url);toast(tx('Link kopiert'))}catch{toast(tx('Das Teilen hat nicht geklappt.'))}};
  make()}

/* ---------- Sichern ---------- */
const xml=s=>esc(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'');
async function save(name,data){const f=new File([data],name,{type:name.endsWith('json')?'application/json':name.endsWith('ics')?'text/calendar':'application/vnd.google-earth.kml+xml'});
  if(matchMedia('(pointer:coarse)').matches&&navigator.canShare?.({files:[f]})){try{await navigator.share({files:[f]})}catch(e){}return}
  const a=document.createElement('a');a.href=URL.createObjectURL(f);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),6e4);toast(tx('Datei erstellt'))}
const xjson=()=>save('reise-zentrale.json',JSON.stringify(store.raw(),null,1));
const xkml=()=>save('reise-tipps.kml','<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Reise-Tipps</name>'+O.filter(has).map(p=>`<Placemark><name>${xml(p.name)}</name><description>${xml([p.art,p.ort,p.notiz,p.info].filter(Boolean).join('\n'))}</description><Point><coordinates>${p.lng},${p.lat}</coordinates></Point></Placemark>`).join('')+'</Document></kml>');

/* ---------- Einrichtung und Abgleich ---------- */
const KEY_URL='https://github.com/settings/personal-access-tokens/new?name=Reise-App+iPhone&description=Zugriff+der+Reise-App+auf+reise-daten&target_name=Aod-fi&expires_in=365&contents=write';
const keyForm='<form><label class="full">'+tx('Zugangsschlüssel')+'<small>'+tx('Beginnt mit github_pat_ und bleibt nur auf diesem Gerät.')+'</small><input id="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" required></label><label class="full">'+tx('Gültig bis')+'<small>'+tx('Damit die App dich rechtzeitig erinnert.')+'</small><input id="kbis" type="date" required></label><p class="full late" id="kerr" role="alert" hidden></p><div class="full"><button class="main" id="kok">'+tx('Verbinden')+'</button></div></form>';
const inYear=()=>{const d=new Date();d.setFullYear(d.getFullYear()+1);d.setDate(d.getDate()-1);return iso(d)};
const installed=navigator.standalone||matchMedia('(display-mode:standalone)').matches;
function wireKey(root,done){$('kbis').value=inYear();root.querySelector('form').addEventListener('submit',async e=>{e.preventDefault();const b=$('kok');b.disabled=true;b.textContent=tx('Wird geprüft …');$('kerr').hidden=true;
  try{await store.connect($('key').value,$('kbis').value);toast(tx('Verbunden'));done()}catch(x){$('kerr').textContent=x.message;$('kerr').hidden=false;b.disabled=false;b.textContent=tx('Verbinden')}})}
function setup(){const need=!store.status().token&&!loaded.r;document.body.classList.toggle('new',need);$('setup').hidden=!need;if(!need){$('setup').innerHTML='';return}
  if($('setup').innerHTML)return;
  $('setup').innerHTML=`<h2>${tx('Einmal verbinden')}</h2><p class="soft" style="margin-top:8px">${tx('Diese App ist privat und nur mit eigenem Zugangsschlüssel nutzbar. Tipps von anderen siehst du über einen Link, den sie dir schicken.')}</p>${installed?'':'<p class="note" style="margin-top:12px">'+tx('Du bist gerade im Browser. Sicherer ist die App vom Home-Bildschirm oder am Mac aus dem Dock, denn sie hat ihren eigenen Speicher. Dort den Schlüssel eintragen, nicht hier.')+'</p>'}<ol><li><a href="${KEY_URL}" target="_blank" rel="noopener">${tx('Schlüssel bei GitHub anlegen')}</a></li><li>${tx('Bei „Expiration“ „Custom“ und ein Datum in etwa einem Jahr wählen')}</li><li>${tx('Bei „Repository access“ „Only select repositories“ und dann {a} wählen',{a:'<b>reise-daten</b>'})}</li><li>${tx('Unten auf „Generate token“ tippen, kopieren und hier einfügen')}</li></ol>${keyForm}`;wireKey($('setup'),()=>{})}
const langRow=()=>`<label style="margin-top:14px">${tx('Sprache')}<select id="lang"><option value="de" ${lang==='de'?'selected':''}>Deutsch</option><option value="en" ${lang==='en'?'selected':''}>English</option></select></label>`;
$('db').addEventListener('change',e=>{if(e.target.id==='lang'){setLang(e.target.value);location.reload()}});
$('set').onclick=()=>{if(guest)return open(tx('Einstellungen'),langRow());const s=store.status();
  open(tx('Einstellungen'),`${appBtn()}${langRow()}<p style="margin-top:14px">${esc(s.state==='busy'?s.message:s.message||(s.lastSync?tx('Alles abgeglichen.'):tx('Noch nicht verbunden.')))}</p><p class="soft">${s.lastSync?tx('Zuletzt ')+esc(new Date(s.lastSync).toLocaleString(LOC,{dateStyle:'short',timeStyle:'short'})):''}${s.open?`<br>${pl(s.open,'1 Änderung wartet auf Verbindung.','{n} Änderungen warten auf Verbindung.')}`:''}${gesichert?`<br>${tx('Zweite Sicherung außerhalb von GitHub: Stand {a}',{a:esc(fmt(gesichert))})}`:''}</p>
  ${s.token?`<form id="uf"><label>${tx('Schlüssel gültig bis')}<input id="ubis" type="date" value="${esc(s.until)}"></label></form><label class="chk" style="margin-top:14px"><input type="checkbox" id="inapp" ${store.inApp(apple)?'checked':''}>${tx('Chats in der Claude-App öffnen')}</label><label class="chk" style="margin-top:14px"><input type="checkbox" id="net" ${store.online()?'checked':''}>${tx('Straßenkarte und Wetter laden')}</label><div class="row"><button class="main" id="now">${tx('Jetzt abgleichen')}</button></div><details><summary>${tx('Daten als Datei sichern')}</summary><div class="row"><button id="xjson">${tx('Alles als JSON')}</button><button id="xkml">${tx('Tipps als KML')}</button></div></details>${(n=>n?`<details><summary>Screenshots (${n})</summary><p class="soft">${tx('Alle Bilder löschen, die ausgelesenen Tipps bleiben erhalten.')}</p><div class="row"><button id="alldel">${tx('Alle Screenshots löschen')}</button></div></details>`:'')(new Set(O.flatMap(p=>p.bilder)).size)}<details id="dk"><summary>${tx('Schlüssel erneuern')}</summary><p class="soft"><a href="${KEY_URL}" target="_blank" rel="noopener">${tx('Neuen Schlüssel anlegen')}</a>${tx(', nur für reise-daten. Bei „Expiration“ ein Datum in etwa einem Jahr wählen.')}</p>${keyForm}</details><details><summary>${tx('Von diesem Gerät entfernen')}</summary><p class="soft">${tx('Löscht Daten und Schlüssel hier. In reise-daten bleibt alles erhalten.')}${s.open?' '+tx('Noch nicht abgeglichene Änderungen gehen verloren.'):''}</p><div class="row"><button id="off">${tx('Entfernen')}</button></div></details>`:''}`);
  if(!s.token)return;
  $('now').onclick=async()=>{$('now').disabled=true;await store.sync();const n=store.status();if($('now'))$('set').onclick();toast(n.state==='ok'?tx('Abgeglichen'):n.message)};
  if($('alldel'))$('alldel').onclick=()=>sure($('alldel'),async()=>{if(await write(()=>store.dropImages([...new Set(O.flatMap(p=>p.bilder))]),tx('Alle Screenshots gelöscht')))$('set').onclick()});
  $('inapp').onchange=()=>{store.setInApp($('inapp').checked);render();toast(tx('Gemerkt'))};
  $('net').onchange=()=>{store.setOnline($('net').checked);render();redraw();toast(tx('Gemerkt'))};
  $('xjson').onclick=xjson;$('xkml').onclick=xkml;
  $('ubis').onchange=()=>{store.setUntil($('ubis').value);toast(tx('Gemerkt'))};$('uf').onsubmit=e=>e.preventDefault();
  wireKey($('dk'),()=>$('dlg').close());
  $('off').onclick=()=>{if($('off').dataset.sure){store.disconnect();location.hash='';location.reload()}else{$('off').dataset.sure=1;$('off').textContent=tx('Wirklich entfernen?')}}};

/* ---------- Start ---------- */
let seen='';
function refresh(){if(guest)return;const d=store.snapshot(),s=store.status(),k=JSON.stringify(d)+s.shots;
  const left=s.token&&s.until?until(s.until):null,soon=left!==null&&left<=21;
  $('set').classList.toggle('warn',s.state==='error'||soon||s.open>0&&s.state!=='busy');
  $('note').hidden=!soon;if(soon)$('note').textContent=left<0?tx('Der Zugangsschlüssel ist abgelaufen. Bitte unter Einstellungen erneuern.'):tx('Der Zugangsschlüssel läuft in {a} ab. Bitte unter Einstellungen erneuern.',{a:pl(left,'1 Tag','{n} Tagen')});
  if(k!==seen){seen=k;R=d.reisen;O=d.orte;projekt=d.chat;appChat=d.appChat;IMMER=d.immer;gesichert=d.gesichert;eingang=d.eingang;loaded={r:d.ready,o:d.ready};render()}
  if(!d.ready)$('sub').textContent=s.message||(s.token?tx('Wird geladen …'):tx('Alle Reisen und Tipps an einem Ort.'));
  setup()}
store.onChange(refresh);
translatePage();
$('info').onclick=()=>open(guest?tx('Über diese Seite'):tx('So funktioniert die App'),INFO[lang].filter(x=>!guest||x.gast).filter(x=>guest||!x.nurGast).map((x,i)=>`<details class="info" ${i?'':'open'}><summary>${x.t}</summary>${x.h}</details>`).join('')+(guest?'':appBtn()));
if(guest){document.body.classList.add('guest');
  // Ohne Manifest merkt sich „Zum Home-Bildschirm“ den Link mit den Tipps
  document.querySelector('link[rel=manifest]').remove();
  unpack(SHARED).then(g=>{guest=g;O=store.guestSpots(g.orte);loaded={r:true,o:true};route()},()=>{$('big').textContent=tx('Link unvollständig');$('sub').textContent='';$('places').innerHTML='<p class="empty">'+tx('Dieser Link ist beschädigt oder wurde beim Verschicken gekürzt. Bitte lass ihn dir noch einmal schicken.')+'</p>'});
  if(store.status().token){$('mine').hidden=false;$('mine').onclick=()=>{location.hash='heute'}}
}else{route();refresh();store.sync()}
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
