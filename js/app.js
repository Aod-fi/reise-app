import * as store from './store.js';
// In fremden Seiten eingebettet nichts anzeigen
if(top!==self){document.body.replaceChildren();throw new Error('eingebettet')}
const $=i=>document.getElementById(i);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safe=u=>/^https:\/\//.test(u||'')?u:'';
const ARTEN=['Restaurant','Café','Bar','Hotel','Strand','Natur','Aktivität','Sehenswert','Aussicht','Einkaufen','Route','Reiseinfo','Sonstiges'];
const STATI=['gemerkt','war da','eher nicht'];
const RST=[['idee','Idee'],['planung','In Planung'],['gebucht','Gebucht'],['vorbei','Vorbei']];
let R=[],O=[],eingang=[],loaded={r:false,o:false},shown=30,view='heute',seg='',mapOn=false,cur='',projekt='',gesichert='';
/* Eigener Standort: nur im Arbeitsspeicher, wird nie gespeichert oder verschickt */
let me=null,near=false,filtOpen=false;

/* ---------- Datum ---------- */
const day=s=>{if(!/^\d{4}-\d\d-\d\d$/.test(s||''))return null;const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const today=()=>{const d=new Date();return new Date(d.getFullYear(),d.getMonth(),d.getDate())};
const until=s=>{const d=day(s);return d?Math.round((d-today())/864e5):null};
const fmt=(s,o={day:'numeric',month:'short',year:'numeric'})=>{const d=day(s);return d?d.toLocaleDateString('de-DE',o):''};
const rel=n=>n===0?'Heute':n===1?'Morgen':n===-1?'Gestern':n<0?`Vor ${-n} Tagen`:`In ${n} Tagen`;
const iso=t=>[t.getFullYear(),String(t.getMonth()+1).padStart(2,'0'),String(t.getDate()).padStart(2,'0')].join('-');
const span=r=>r.von&&r.bis?fmt(r.von,{day:'numeric',month:'short'})+' bis '+fmt(r.bis):r.von?'ab '+fmt(r.von):'Zeitraum offen';
function state(r){
  const a=until(r.von),b=until(r.bis||r.von);
  if(r.status==='vorbei'||(b!==null&&b<0))return{k:'past',t:'Vorbei'};
  if(a!==null&&a<=0&&r.status!=='idee')return{k:'live',t:'Unterwegs'};
  return{k:r.status==='gebucht'&&a!==null&&a<=14?'soon':r.status,t:(RST.find(x=>x[0]===r.status)||RST[0])[1]};
}
const byDate=(a,b)=>(a.fremd?1:0)-(b.fremd?1:0)||(a.von||'9999').localeCompare(b.von||'9999');

/* ---------- Tipps zu einer Reise ---------- */
function km(a,b,c,d){const r=Math.PI/180,x=(c-a)*r,y=(d-b)*r,h=Math.sin(x/2)**2+Math.cos(a*r)*Math.cos(c*r)*Math.sin(y/2)**2;return 12742*Math.asin(Math.sqrt(h))}
const has=p=>typeof p.lat==='number'&&typeof p.lng==='number';
/* Punkte liegen in der Datenbank als [{lat,lng}], ältere Einträge auch als [lat,lng] */
const pts=r=>(Array.isArray(r.punkte)?r.punkte:[]).map(p=>Array.isArray(p)?p:[p.lat,p.lng]).filter(p=>p.every(n=>typeof n==='number'));
const fits=(r,p)=>p.reise===r.id||(has(p)&&pts(r).some(q=>km(q[0],q[1],p.lat,p.lng)<=(r.radius||40)));
const dist=p=>me&&has(p)?km(me.lat,me.lng,p.lat,p.lng):Infinity;
const far=d=>d<.095?Math.max(10,Math.round(d*100)*10)+' m':d<1?Math.round(d*20)*50+' m':d.toLocaleString('de-DE',{maximumFractionDigits:d<10?1:0})+' km';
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
let raf=0;const redraw=()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(draw)};
const zoom=d3.zoom().scaleExtent([.5,60000]).filter(e=>!e.button).on('zoom',e=>{tf=e.transform;redraw()});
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
fetch('laender.json').then(r=>r.json()).then(t=>{land=topojson.merge(t,t.objects.countries.geometries);lines=topojson.mesh(t,t.objects.countries,(a,b)=>a!==b);redraw()}).catch(()=>hint('Kartenumriss konnte nicht geladen werden'));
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
const kurzSpan=r=>{const a=day(r.von),b=day(r.bis);return a&&b&&a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()?a.getDate()+'. bis '+fmt(r.bis):span(r)};
function tripRow(r){const s=state(r),n=until(r.von),p=pageList(r);
  const big=s.k==='live'?'Jetzt':s.k!=='past'&&n!==null?n:r.von?fmt(r.von,{month:'short'}).replace('.',''):'Offen';
  const small=s.k==='live'?'bis '+fmt(r.bis,{day:'numeric',month:'short'}):s.k!=='past'&&n!==null?(n===1?'Tag noch':'Tage noch'):r.von?r.von.slice(0,4):'Datum';
  return `<article class="line"><div class="day ${esc(s.k)}">${esc(big)}<small>${esc(small)}</small></div><div class="m"><h3><a href="#reise-${esc(r.id)}">${esc(r.titel)}</a></h3><p>${esc([kurzSpan(r),['idee','planung'].includes(s.k)?s.t:''].filter(Boolean).join(', '))}</p></div>${p.length===1?`<a class="btn x" href="${esc(p[0].u)}" target="_blank" rel="noopener" aria-label="${esc(p[0].t+' zu '+r.titel)}" title="Seite">${globe}</a>`:p.length?`<button class="x" data-pages="${esc(r.id)}" aria-label="Seiten zu ${esc(r.titel)}" title="Seiten">${globe}</button>`:''}${safe(r.chat)?`<a class="btn x ink" ${chatAttr(r.chat)} aria-label="Thread zu ${esc(r.titel)} öffnen" title="Thread">${bubble}</a>`:''}</article>`}
const cut=(t,n)=>{t=t||'';return t.length>n?t.slice(0,t.lastIndexOf(' ',n))+' …':t};
/* Eigene Seiten einer Reise (GitHub Pages oder Claude), andere Links stehen nur in den Details */
const own=u=>/^https:\/\/(aod-fi\.github\.io|claude\.ai\/artifact)\//i.test(u);
const pageList=r=>r.links.filter(l=>safe(l.u)&&own(l.u));
const linkBtns=l=>l.map(x=>`<a class="btn" href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.t||'Link')}</a>`).join('');
/* Reisen ohne eigenen Thread führen in den Projekt-Chat */
const chatBtn=(r,c)=>safe(r.chat)?`<a class="btn ${c}" ${chatAttr(r.chat)}>Chat öffnen</a>`:safe(projekt)&&c?`<a class="btn" href="${esc(projekt)}" target="_blank" rel="noopener">Im Projekt-Chat starten</a>`:'';
const loading=k=>!loaded[k]?'<p class="empty">Wird geladen …</p>':'';
function taskLi(r,t,i,withTrip){const n=until(t.bis);return `<li><input type="checkbox" id="${withTrip?'a':'t'}-${esc(r.id)}-${i}" data-task="${esc(r.id)}" data-i="${i}" ${t.done?'checked':''} ><label for="${withTrip?'a':'t'}-${esc(r.id)}-${i}" style="font-weight:400;display:block" class="${t.done?'done':''}">${esc(t.t)}${withTrip?`<br><span class="soft">${esc(r.titel)}</span>`:''}</label>${t.bis?`<b class="${!t.done&&n<=7?'late':''}">${esc(!t.done&&n<0?'Überfällig':!t.done&&n<2?rel(n):fmt(t.bis))}</b>`:''}</li>`}
/* Heute: die nächsten Termine aller eigenen Reisen. Heutiges bleibt den ganzen Tag stehen, weil Uhrzeiten Ortszeiten sind. */
function renderToday(){
  const act=R.filter(r=>state(r).k!=='past').sort(byDate),own=act.filter(r=>!r.fremd),live=own.find(r=>state(r).k==='live'),nx=own.find(r=>until(r.von)>0),top=live||nx,d=n=>n===1?'1 Tag':n+' Tagen';
  $('trip').innerHTML=loading('r')||(top?`<div class="cur"><h2><a href="#reise-${esc(top.id)}">${esc(top.titel)}</a></h2><p class="soft">${esc(live?`Bis ${fmt(live.bis||live.von,{day:'numeric',month:'long'})}${nx?`, danach ${nx.titel} in ${d(until(nx.von))}`:''}`:`Beginnt in ${d(until(top.von))}, ${span(top)}`)}</p><div class="row">${chatBtn(top,'ink')}<a class="btn" href="#reise-${esc(top.id)}">Zur Reise</a></div></div>`:'<p class="soft">Keine Reise geplant. Unter „Reisen“ legst du mit „Neu“ eine an.</p>');
  const all=own.filter(r=>r.status!=='idee').flatMap(r=>r.gebucht.filter(g=>g.datum&&until(g.datum)>=0).map(g=>({r,g}))).sort((a,b)=>when(a.g).localeCompare(when(b.g)));
  const pack=own.filter(r=>{const n=until(r.von);return n!==null&&n>=0&&n<=7&&r.packliste.some(p=>!p.done)});
  // Die nächsten zwei Tage mit Terminen, ein Tag wird nie mittendrin abgeschnitten
  $('dates').innerHTML=[...new Set(all.map(x=>x.g.datum))].slice(0,2).map(t=>{const n=until(t);return `<li><b class="${n<2?'late':''}">${esc(rel(n))}<small>${esc(fmt(t,{day:'numeric',month:'short'}))}</small></b><div>${all.filter(x=>x.g.datum===t).map(({r,g})=>`<a href="#reise-${esc(r.id)}">${g.zeit?`<span>${esc(g.zeit)}</span> `:''}${esc(g.t)}</a>`).join('')}</div></li>`}).join('')
    +pack.map(r=>`<li><b>Packen</b><div><a href="#reise-${esc(r.id)}/packen">${esc(r.titel)}: ${r.packliste.filter(p=>p.done).length} von ${r.packliste.length} eingepackt</a></div></li>`).join('')
    ||(loading('r')?'':'<li style="display:block" class="soft">Keine gebuchten Termine eingetragen.</li>');
  const open=act.flatMap(r=>r.aufgaben.map((t,i)=>({r,t,i}))).filter(x=>!x.t.done).sort((a,b)=>(a.t.bis||'9999').localeCompare(b.t.bis||'9999')),li=x=>taskLi(x.r,x.t,x.i,true);
  // Drei Aufgaben, aber alles Überfällige und heute Fällige immer sichtbar
  const now=open.filter((x,i)=>x.t.bis&&(until(x.t.bis)<=0||i<3&&until(x.t.bis)<=14)),rest=open.slice(now.length);
  $('todo').innerHTML=now.map(li).join('')||(loading('r')?'':'<li style="display:block" class="soft">In den nächsten zwei Wochen ist nichts fällig.</li>');
  $('later').innerHTML=rest.map(li).join('');$('latern').textContent=rest.length===1?'1 weitere Aufgabe':`${rest.length} weitere Aufgaben`;$('latert').hidden=!rest.length}
function renderTrips(){
  const act=R.filter(r=>state(r).k!=='past').sort(byDate),old=R.filter(r=>state(r).k==='past').sort((a,b)=>byDate(b,a));
  $('next').innerHTML=loading('r')||act.map(tripRow).join('')||'<p class="empty">Noch keine Reise geplant. Mit „Neu“ legst du die erste an.</p>';
  $('past').innerHTML=old.filter(r=>r.von).concat(old.filter(r=>!r.von)).map(tripRow).join('')||'<p class="empty">Noch keine.</p>';
  $('pastn').textContent=`Vergangene Reisen (${old.length})`}
function head(){if(!loaded.r)return;const r=view==='reise'&&R.find(x=>x.id===cur),n=R.filter(x=>state(x).k!=='past').length;
  const [t,s]=r?[r.titel,span(r)]:view==='heute'?['Heute',today().toLocaleDateString('de-DE',{weekday:'long',day:'numeric',month:'long'})]:view==='fundgrube'?['Tipps',O.length+' gespeichert']:view==='reisen'?['Reisen',n===1?'1 geplant':n+' geplant']:['Reise','Nicht gefunden'];
  $('big').textContent=t;$('sub').textContent=s}
function filtered(){const q=$('f-q').value.trim().toLowerCase(),l=$('f-land').value,o=$('f-ort').value,a=$('f-art').value,s=$('f-st').value;
  return O.filter(p=>(!l||p.land===l)&&(!o||p.ort===o)&&(!a||p.art===a)&&(!s||(s==='fav'?p.fav:s==='neu'?p.pruefen:p.status===s))&&(!q||[p.name,p.ort,p.land,p.art,p.info,p.notiz,p.quelle].join(' ').toLowerCase().includes(q)))
   .sort((x,y)=>(near&&me?(dist(x)-dist(y)||0):0)||(y.erfasst||'').localeCompare(x.erfasst||'')||(y.fav?1:0)-(x.fav?1:0)||(x.name||'').localeCompare(y.name||'','de'))}
function opts(id,all,vals){const e=$(id),v=e.value,h=`<option value="">${all}</option>`+vals.map(x=>Array.isArray(x)?`<option value="${esc(x[0])}">${esc(x[1])}</option>`:`<option>${esc(x)}</option>`).join('');if(e.dataset.h!==h){e.innerHTML=h;e.dataset.h=h;e.value=v;if(e.selectedIndex<0)e.value=''}}
function card(p){return `<article class="line"><div class="m"><h3><button data-place="${esc(p.id)}">${p.fav?'<span class="fav" title="Favorit">★</span> ':''}${esc(p.name)}</button></h3><p>${near&&me&&has(p)?`<b>${esc(far(dist(p)))}</b>, `:''}${esc([p.art,p.ort||p.land,p.status!=='gemerkt'?p.status:'',p.ergaenzen?'Claude ergänzt noch':''].filter(Boolean).join(', '))}</p>${p.pruefen&&p.info?`<p class="txt">${esc(p.info)}</p>`:''}</div>${ortlos(p)?'':`<a class="btn x" href="${esc(mapsUrl(p))}" target="_blank" rel="noopener" aria-label="${esc(p.name)} in Google Maps öffnen">${pin}</a>`}</article>`}
function renderPlaces(){
  const u=(f,l=O)=>[...new Set(l.map(p=>p[f]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'de'));
  opts('f-land','Alle Länder',u('land'));const l=$('f-land').value;opts('f-ort','Alle Orte',u('ort',l?O.filter(p=>p.land===l):O));opts('f-art','Alle Arten',u('art'));opts('f-st','Jeder Status',[['neu','Neu ausgelesen'],['fav','Favoriten'],...STATI]);
  const f=filtered();$('fcount').textContent=f.length===O.length?'':`${f.length} von ${O.length} Tipps`;$('fcount').hidden=f.length===O.length;
  const w=eingang.length+store.status().shots;$('wartet').hidden=!w;$('wartet').innerHTML=(w===1?'1 Upload mit Screenshots wartet auf die Auswertung durch Claude.':`${w} Uploads mit Screenshots warten auf die Auswertung durch Claude.`)+(eingang.length?' <button class="lnk" id="uploads">Ansehen</button>':'');
  const nw=O.filter(p=>p.pruefen),isNew=$('f-st').value==='neu',msg=`${nw.length===1?'1 neuer Tipp':nw.length+' neue Tipps'} ausgelesen. <a href="#neu">${nw.length===1?'Ansehen':'Alle ansehen'}</a>`;
  $('h-neu').hidden=!nw.length;$('t-neu').hidden=!nw.length||isNew;$('h-neu').innerHTML=$('t-neu').innerHTML=msg;$('neubar').hidden=!isNew||!nw.length;$('seendel').hidden=!nw.some(p=>p.bilder.length);if(!$('seendel').dataset.sure)$('seendel').textContent='Gesehen, Screenshots löschen';
  const nf=['f-land','f-ort','f-art','f-st'].filter(i=>$(i).value).length;$('filt').textContent=nf?`Filter (${nf})`:'Filter';$('filt').setAttribute('aria-expanded',filtOpen);
  const on=near&&!!me,first=on?f.find(has):null;$('near').setAttribute('aria-pressed',near);$('nearn').hidden=!near;
  $('nearn').textContent=!me?'Standort wird gesucht …':first?`Der nächste Tipp ist ${far(dist(first))} entfernt. Dein Standort bleibt auf diesem Gerät.`:'Keiner dieser Tipps hat einen Kartenpunkt.';
  $('places').innerHTML=loading('o')||f.slice(0,shown).map(card).join('')||(isNew?'<p class="empty">Alles angesehen. <a href="#fundgrube">Zu allen Tipps</a></p>':'<p class="empty">Kein Tipp passt zu diesen Filtern.</p>');
  $('more').hidden=f.length<=shown;return f}
const when=g=>(g.datum||'9999')+(g.zeit||'99');
/* Gebuchtes: nur was man unterwegs nachsieht, nie Buchungsnummern oder Türcodes */
const bookings=r=>{const g=(r.gebucht||[]).slice().sort((a,b)=>when(a).localeCompare(when(b)));
  return g.length?`<h2 class="sec">Gebucht</h2><ul class="book">${g.map(x=>`<li><b>${esc(fmt(x.datum,{day:'numeric',month:'short'})||'Offen')}${x.zeit?`<small>${esc(x.zeit)} Uhr</small>`:''}</b><div><h3>${esc(x.t)}</h3>${x.info?`<p class="soft">${esc(x.info)}</p>`:''}</div></li>`).join('')}</ul>`:''};
/* Packliste */
const GRUND=['Reisepass oder Ausweis','Kreditkarte und Bargeld','Krankenversicherung und Auslandsschutz','Führerschein','Handy und Ladekabel','Powerbank','Reiseadapter','Kopfhörer','Medikamente','Zahnbürste und Kulturbeutel','Sonnenschutz','Unterwäsche und Socken','T-Shirts','Hosen','Pullover oder Jacke','Schuhe','Badesachen','Sonnenbrille','Trinkflasche','Wäschebeutel'];
function packing(r){const L=r.packliste,n=L.filter(p=>p.done).length;
  const from=R.filter(x=>x.id!==r.id&&x.packliste.length).sort((a,b)=>byDate(b,a)).slice(0,4);
  return `${L.length?`<p class="soft">${n} von ${L.length} eingepackt</p>`:'<p class="soft">Noch leer.</p>'}
  <ul class="todo pack">${L.map((p,i)=>`<li><input type="checkbox" id="k-${i}" data-pack="${i}" ${p.done?'checked':''}><label for="k-${i}" style="font-weight:400;display:block" class="${p.done?'done':''}">${esc(p.t)}</label><button data-unpack="${i}" aria-label="${esc(p.t)} von der Liste nehmen">Entfernen</button></li>`).join('')}</ul>
  <form class="addrow" id="pform"><input id="pnew" maxlength="120" placeholder="Was muss mit?" aria-label="Neuer Eintrag" autocomplete="off" required><button>Hinzufügen</button></form>
  ${L.length?'':`<div class="row"><button data-packfrom="">Grundliste einfügen</button>${from.map(x=>`<button data-packfrom="${esc(x.id)}">Von „${esc(x.titel)}“ übernehmen</button>`).join('')}</div>`}`}
document.addEventListener('submit',async e=>{if(e.target.id!=='pform')return;e.preventDefault();const t=$('pnew').value.trim(),r=R.find(x=>x.id===cur);if(!t||!r)return;
  if(r.packliste.some(p=>p.t===t)){toast('Steht schon auf der Liste');return}
  $('pnew').value='';if(!await write(()=>store.addPack(r.id,[t]),'Hinzugefügt'))$('pnew').value=t;$('pnew')?.focus()});
function renderTrip(){
  const r=R.find(x=>x.id===cur),v=$('v-reise');
  if(!r){$('segs').innerHTML='';v.innerHTML=loading('r')||'<p class="empty">Diese Reise gibt es nicht mehr. <a href="#reisen">Zu allen Reisen</a></p>';return[]}
  const s=state(r),tips=O.filter(p=>fits(r,p)).sort((a,b)=>(b.fav?1:0)-(a.fav?1:0)||a.name.localeCompare(b.name,'de')),T=r.aufgaben||[];
  const groups=ARTEN.concat([...new Set(tips.map(p=>p.art))].filter(a=>!ARTEN.includes(a))).map(a=>[a,tips.filter(p=>p.art===a)]).filter(g=>g[1].length);
  const open=T.filter(t=>!t.done).length,packed=r.packliste.filter(p=>p.done).length;
  $('segs').innerHTML=[['','Überblick',''],['aufgaben','Aufgaben',open||''],['packen','Packen',r.packliste.length?packed+'/'+r.packliste.length:''],['tipps','Tipps',tips.length||'']].map(x=>`<button data-seg="${x[0]}" aria-pressed="${seg===x[0]}">${x[1]}${x[2]!==''?` <small>${x[2]}</small>`:''}</button>`).join('');
  // Angefangenes nicht verlieren, wenn der Abgleich die Ansicht neu aufbaut
  const draft=$('pnew')&&{v:$('pnew').value,f:document.activeElement===$('pnew')};
  v.innerHTML=seg==='aufgaben'?`<ul class="todo">${T.map((t,i)=>[t,i]).sort((a,b)=>a[0].done-b[0].done||(a[0].bis||'9999').localeCompare(b[0].bis||'9999')).map(x=>taskLi(r,...x)).join('')||'<li style="display:block" class="soft">Noch keine.</li>'}</ul><div class="row"><button data-edit-trip="${esc(r.id)}">Aufgaben bearbeiten</button></div>`
  :seg==='packen'?packing(r)
  :seg==='tipps'?`<div class="list two">${groups.map(g=>`<h2 class="grp">${esc(g[0])}</h2>${g[1].map(card).join('')}`).join('')||'<p class="empty">Noch keine Tipps in dieser Gegend.</p>'}</div><p class="soft" style="margin-top:14px">Höchstens ${esc(r.radius||40)} km von den Orten dieser Reise oder ihr direkt zugeordnet.</p>`
  :`<p><span class="st ${esc(s.k)}">${esc(s.t)}</span> <span class="soft">${esc([r.land,r.mit].filter(Boolean).join(', '))}</span></p><p style="margin-top:10px;max-width:70ch">${esc(r.kurz)}</p>
  <div class="row">${chatBtn(r,'ink')}${linkBtns(r.links.filter(l=>safe(l.u)))}<button data-edit-trip="${esc(r.id)}">Bearbeiten</button></div>${bookings(r)}`;
  if(draft&&$('pnew')){$('pnew').value=draft.v;if(draft.f)$('pnew').focus({preventScroll:true})}
  return tips}
function render(){
  const tips=view==='reise'&&seg==='tipps',can=view!=='heute'&&(view!=='reise'||tips),map=can&&mapOn;
  for(const k of['heute','reisen','fundgrube','reise'])$('v-'+k).hidden=view!==k||map;
  for(const k of['heute','reisen','fundgrube'])if(k===view||(k==='reisen'&&view==='reise'))$('n-'+k).setAttribute('aria-current','page');else $('n-'+k).removeAttribute('aria-current');
  $('back').hidden=$('segs').hidden=view!=='reise';$('tools').hidden=!can;$('f-q').hidden=$('near').hidden=$('filt').hidden=view!=='fundgrube';$('filters').hidden=view!=='fundgrube'||!filtOpen;
  $('m-list').setAttribute('aria-pressed',!map);$('m-map').setAttribute('aria-pressed',map);document.querySelector('.mapbox').hidden=!map;
  head();renderToday();renderTrips();const f=renderPlaces(),t=view==='reise'?renderTrip():[];
  if(!map)return;
  if(view==='reisen')setDots(R.flatMap(r=>{const p=pts(r)[0];return p?[{id:r.id,lat:p[0],lng:p[1],name:r.titel,label:r.titel,dim:state(r).k==='past',open:()=>location.hash='reise-'+r.id}]:[]}));
  else if(view==='fundgrube'&&near&&me){const d=f.filter(has).map(placeDot);setDots(d,[...d.slice(0,8),me])}
  else setDots((tips?t:f).filter(has).map(placeDot));
}
const pos={};history.scrollRestoration='manual';
function route(){const h=location.hash.slice(1),o=view+cur;pos[o]=scrollY;
  if(h.startsWith('reise-')){const m=h.slice(6).match(/^(.*?)(?:\/(aufgaben|packen|tipps))?$/);view='reise';cur=m[1];seg=m[2]||''}else{view=h==='neu'?'fundgrube':['reisen','fundgrube'].includes(h)?h:'heute';cur=seg='';if(h==='neu'){opts('f-st','Jeder Status',[['neu','Neu ausgelesen'],['fav','Favoriten'],...STATI]);for(const i of['f-q','f-land','f-ort','f-art'])$(i).value='';$('f-st').value='neu';near=false}else if($('f-st').value==='neu')$('f-st').value=''}
  if(o!==view+cur){mapOn=false;$('v-reise').innerHTML=''}
  render();if(o!==view+cur)scrollTo(0,view==='reise'?0:pos[view]||0)}
$('m-list').onclick=()=>{mapOn=false;render()};$('m-map').onclick=()=>{mapOn=true;render();scrollTo(0,0)};
$('filt').onclick=()=>{filtOpen=!filtOpen;render()};
addEventListener('hashchange',route);
for(const i of['f-q','f-land','f-ort','f-art','f-st'])$(i).addEventListener('input',()=>{shown=30;render()});
/* ---------- In meiner Nähe ---------- */
function locate(){near=true;shown=30;render();const no=t=>{if(!me)near=false;render();toast(t)};
  if(!navigator.geolocation)return no('Dieses Gerät gibt keinen Standort weiter.');
  navigator.geolocation.getCurrentPosition(p=>{me={lat:p.coords.latitude,lng:p.coords.longitude,at:Date.now()};if(near)render()},
    e=>no(e.code===1?'Kein Zugriff auf den Standort. Bitte in den Einstellungen des Geräts unter „Datenschutz“ und „Ortungsdienste“ erlauben.':'Der Standort wurde nicht gefunden. Bitte noch einmal versuchen.'),{enableHighAccuracy:true,timeout:15000,maximumAge:60000})}
$('near').onclick=()=>{if(near){near=false;me=null;render()}else locate()};
let shownDay=iso(new Date());
document.addEventListener('visibilitychange',()=>{if(document.hidden)return;if(near&&me&&Date.now()-me.at>12e4)locate();
  if(shownDay!==iso(new Date())){shownDay=iso(new Date());render()}});
$('more').onclick=()=>{shown+=30;render()};

/* ---------- Speichern ---------- */
let tt;function toast(t){$('toast').textContent=t;$('toast').hidden=false;clearTimeout(tt);tt=setTimeout(()=>$('toast').hidden=true,2600)}
async function write(fn,ok){try{await fn();toast(ok);return true}catch(e){toast('Nicht gespeichert. Der Speicher auf dem Gerät ist voll oder gesperrt.');render();return false}}
document.addEventListener('change',e=>{const d=e.target.dataset;if(d.pack!==undefined){const r=R.find(x=>x.id===cur),p=r?.packliste[+d.pack];if(p)write(()=>store.setPacked(r.id,p.t,e.target.checked),e.target.checked?'Eingepackt':'Wieder offen');return}if(d.task===undefined)return;const r=R.find(x=>x.id===d.task);if(!r)return;
  write(()=>store.setTask(r.id,r.aufgaben[+d.i].t,e.target.checked),e.target.checked?'Erledigt':'Wieder offen')});
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;if(b.id==='uploads')uploadsDlg();else if(d.place)placeDlg(d.place);
  else if(d.drop!==undefined){picked.splice(+d.drop,1);showPicked()}
  else if(d.seg!==undefined){history.replaceState(null,'','#reise-'+cur+(d.seg?'/'+d.seg:''));seg=d.seg;mapOn=false;render();scrollTo(0,0)}
  else if(d.pages){const r=R.find(x=>x.id===d.pages);if(r)open('Seiten zu '+r.titel,`<div class="row">${linkBtns(pageList(r))}</div>`)}
  else if(d.editPlace)placeForm(d.editPlace);else if(d.editTrip)tripForm(d.editTrip);
  else if(d.near){location.hash='fundgrube';locate()}
  else if(d.unpack!==undefined||d.packfrom!==undefined){const r=R.find(x=>x.id===cur);if(!r)return;
    if(d.unpack!==undefined){const p=r.packliste[+d.unpack];if(p)write(()=>store.removePack(r.id,p.t),'Entfernt')}
    else write(()=>store.addPack(r.id,d.packfrom?R.find(x=>x.id===d.packfrom).packliste.map(p=>p.t):GRUND),'Liste eingefügt')}});

/* ---------- Dialoge ---------- */
function open(t,h){$('dt').textContent=t;$('db').innerHTML=h;if(!$('dlg').open)$('dlg').showModal();$('dlg').scrollTop=0}
$('dx').onclick=()=>$('dlg').close();
function placeDlg(id){const p=O.find(x=>x.id===id);if(!p)return;const src=safe(p.quelleUrl),r=R.find(x=>x.id===p.reise);
  open(p.name,`<p class="soft">${esc([p.art,p.ort,p.land,p.status].filter(Boolean).join(', '))}</p>${p.notiz?`<p class="note" style="margin-top:10px">${esc(p.notiz)}</p>`:''}<p style="margin-top:10px;white-space:pre-line">${esc(p.info)}</p><p class="soft" style="margin-top:10px">${p.quelle?'Quelle: '+(src?`<a href="${esc(src)}" target="_blank" rel="noopener">${esc(p.quelle)}</a>`:esc(p.quelle))+'<br>':''}${r?'Reise: '+esc(r.titel)+'<br>':''}Erfasst am ${esc(fmt(p.erfasst)||'unbekannt')}</p><div class="row">${ortlos(p)?'':`<a class="btn" href="${esc(mapsUrl(p))}" target="_blank" rel="noopener">Google Maps</a>`}${p.bilder.length?`<button id="orig">${p.bilder.length===1?'Screenshot':'Screenshots'} ansehen</button><button id="origdel">${p.bilder.length===1?'Screenshot':'Screenshots'} löschen</button>`:''}${p.pruefen?'<button class="ink" id="passt">Gesehen</button>':''}<button data-edit-place="${esc(id)}">Bearbeiten</button></div>`);
  if($('passt'))$('passt').onclick=async()=>{if(await write(()=>store.setSeen([id]),'Als gesehen markiert'))$('dlg').close()};
  if($('origdel'))$('origdel').onclick=()=>sure($('origdel'),async()=>{const n=O.filter(x=>x.id!==id&&x.bilder.some(b=>p.bilder.includes(b))).length;if(await write(()=>store.dropImages(p.bilder),n?`Gelöscht, auch bei ${n===1?'einem weiteren Tipp':n+' weiteren Tipps'}`:'Gelöscht'))$('dlg').close()});
  if($('orig'))$('orig').onclick=async()=>{const b=$('orig');b.disabled=true;b.textContent='Wird geladen …';try{for(const x of p.bilder){const i=new Image();i.className='shot';i.alt='Screenshot zu '+p.name;i.src=await store.image(x);if(!b.isConnected)return;$('db').append(i)}b.remove()}catch(e){b.disabled=false;b.textContent='Noch einmal versuchen';toast(e.net?'Zum Ansehen brauchst du Internet.':'Das Bild konnte nicht geladen werden.')}}}
/* Löschen erst beim zweiten Tippen */
function sure(b,fn){if(b.dataset.sure){delete b.dataset.sure;fn()}else{b.dataset.sure=1;b.textContent='Wirklich löschen?'}}
$('seen').onclick=()=>write(()=>store.setSeen(O.filter(p=>p.pruefen).map(p=>p.id)),'Alles als gesehen markiert');
$('seendel').onclick=()=>sure($('seendel'),()=>{const l=O.filter(p=>p.pruefen);write(()=>{store.dropImages([...new Set(l.flatMap(p=>p.bilder))]);store.setSeen(l.map(p=>p.id))},'Gesehen, Screenshots gelöscht')});
function uploadsDlg(){open('Screenshots in der Warteschlange',eingang.map((u,i)=>`<div class="line"><div class="m"><h3>${u.bilder.length===1?'1 Bild':u.bilder.length+' Bilder'}${u.name?': '+esc(u.name):''}</h3><p>${esc([fmt(u.erfasst),u.notiz].filter(Boolean).join(', '))}</p></div><button class="x" data-up="${i}">Löschen</button></div>`).join('')||'<p class="empty">Nichts mehr in der Warteschlange.</p>');
  $('db').querySelectorAll('[data-up]').forEach(b=>{const u=eingang[+b.dataset.up];b.onclick=()=>sure(b,async()=>{if(await write(()=>store.removeUpload(u.id),'Upload gelöscht'))uploadsDlg()})})}
/* Allgemeine Reiseinfos ohne Ort haben kein Ziel in Google Maps */
const ortlos=p=>p.art==='Reiseinfo'&&!has(p)&&!p.maps;
function listDlg(it){open(it.length+' Einträge an dieser Stelle','<div class="row">'+it.map((i,n)=>`<button data-n="${n}">${esc(i.name)}</button>`).join('')+'</div>');$('db').querySelectorAll('[data-n]').forEach(b=>b.onclick=()=>{$('dlg').close();it[b.dataset.n].open()})}
const sl=(id,vals,v)=>`<select id="${id}">${vals.map(x=>{const[a,b]=Array.isArray(x)?x:[x,x];return `<option value="${esc(a)}" ${a===v?'selected':''}>${esc(b)}</option>`}).join('')}</select>`;
const inp=(id,v,x='')=>`<input id="${id}" value="${esc(v)}" ${x}>`;
function coords(t){t=(t||'').trim();const m=t.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/)||t.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/)||t.match(/[?&](?:q|query|ll)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i)||t.match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);if(!m)return null;const a=+m[1],b=+m[2];return Math.abs(a)<=90&&Math.abs(b)<=180?[a,b]:null}
const foot=(id)=>`<div class="full row"><button class="main" id="ok">Speichern</button>${id?'<button type="button" id="del">Löschen</button>':''}</div>`;
const vals=()=>Object.fromEntries([...$('db').querySelectorAll('input,select,textarea')].map(e=>[e.id,e.type==='checkbox'?e.checked:e.value]));
function wire(kind,id,coll,build,v0){
  const was=id?(kind==='r'?R:O).find(x=>x.id===id):{};if(v0)for(const[k,v]of Object.entries(v0)){const e=$(k);if(e)e.type==='checkbox'?e.checked=v:e.value=v}
  const f=$('db').querySelector('form');f.addEventListener('submit',async e=>{e.preventDefault();const d=build();if(!d)return;$('ok').disabled=true;
    const good=await write(()=>id?store.update(coll+'/'+id,d,was):store.add(coll,d),'Gespeichert');if(good)$('dlg').close();else if($('ok'))$('ok').disabled=false});
  if($('del'))$('del').onclick=async()=>{if($('del').dataset.sure){if(await write(()=>store.remove(coll+'/'+id),'Gelöscht'))$('dlg').close()}else{$('del').dataset.sure=1;$('del').textContent='Wirklich löschen?'}}}
/* Schneller Tipp oder Screenshots: Claude ergänzt den Rest beim täglichen Lauf (Feld "ergaenzen" oder Sammlung "eingang") */
let picked=[];
async function shrink(file){ // auf höchstens 1200 × 2600 Punkte verkleinern, Standortdaten im Foto fallen dabei weg
  const u=URL.createObjectURL(file),i=new Image();
  try{i.src=u;await i.decode();const k=Math.min(1,1200/i.naturalWidth,2600/i.naturalHeight),c=document.createElement('canvas');c.width=Math.max(1,Math.round(i.naturalWidth*k));c.height=Math.max(1,Math.round(i.naturalHeight*k));
    const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(i,0,0,c.width,c.height);const d=c.toDataURL('image/jpeg',.82);c.width=c.height=0;return d}
  finally{URL.revokeObjectURL(u)}}
async function pick(files){let bad=0;for(const f of files){if(picked.length>=10){toast('Höchstens zehn Bilder auf einmal.');break}try{picked.push(await shrink(f))}catch{bad++}}
  if(bad)toast(bad===1?'Ein Bild konnte nicht gelesen werden.':bad+' Bilder konnten nicht gelesen werden.');showPicked()}
function showPicked(){if(!$('shots'))return;$('shots').innerHTML=picked.map((d,i)=>`<button type="button" data-drop="${i}" aria-label="Bild ${i+1} entfernen"><img src="${esc(d)}" alt=""></button>`).join('');
  $('p-name').required=!picked.length;$('namel').textContent=picked.length?'Name (kann leer bleiben)':'Name';$('ptext').textContent=picked.length?'Weitere Bilder auswählen':'Screenshots auswählen';
  $('phint').textContent=picked.length?'Claude liest die Bilder beim nächsten täglichen Lauf aus und legt daraus Tipps an.':'Art, Ort, Beschreibung und Kartenpunkt ergänzt Claude beim nächsten täglichen Lauf.'}
document.addEventListener('paste',e=>{if(!$('shots')||!$('dlg').open)return;const f=[...e.clipboardData.files].filter(x=>x.type.startsWith('image/'));if(f.length){e.preventDefault();pick(f)}});
function quickForm(){const reise=view==='reise'?cur:'';picked=[];
  open('Neuer Tipp',`<form><label class="full pick"><span id="ptext"></span><input type="file" id="p-files" accept="image/*" multiple></label><div class="full shots" id="shots"></div>
  <label class="full"><span id="namel"></span>${inp('p-name','','maxlength="140" autocomplete="off"')}</label>
  <label class="full">Meine Notiz<small>Zum Beispiel Ort, wer es empfohlen hat oder was gut ist.</small><textarea id="p-notiz"></textarea></label>
  <label class="full">Link<small>Kann leer bleiben.</small>${inp('p-url','','type="url"')}</label>
  <p class="full soft" id="phint"></p>${foot()}</form>
  <div class="row"><button type="button" id="full">Alle Felder selbst ausfüllen</button><button type="button" id="sw">Reise anlegen</button></div>`);
  showPicked();$('p-files').onchange=e=>{pick([...e.target.files]);e.target.value=''};
  $('sw').onclick=()=>tripForm();$('full').onclick=()=>placeForm('',vals());
  $('db').querySelector('form').addEventListener('submit',async e=>{e.preventDefault();const v=vals(),name=v['p-name'].trim(),url=v['p-url'].trim(),notiz=v['p-notiz'].trim(),erfasst=iso(new Date());
    if(!name&&!picked.length)return toast('Bitte einen Namen eintragen oder ein Bild auswählen.');if(url&&!safe(url))return toast('Der Link muss mit https:// beginnen.');$('ok').disabled=true;
    const good=picked.length?await write(()=>store.addShots(picked.map(d=>d.split(',')[1]),{name,notiz,link:url,reise,erfasst}),picked.length===1?'Screenshot gespeichert':picked.length+' Screenshots gespeichert')
      :await write(()=>store.add('orte',{name,notiz,quelleUrl:url,quelle:'',art:'Sonstiges',status:'gemerkt',ort:'',land:'',info:'',maps:'',reise,fav:false,lat:null,lng:null,erfasst,ergaenzen:true}),'Gespeichert');
    if(good){picked=[];$('dlg').close()}else if($('ok'))$('ok').disabled=false})}
function placeForm(id,v0){const p=id?O.find(x=>x.id===id):{status:'gemerkt',art:'Restaurant',reise:view==='reise'?cur:''};if(!p)return;
  open(id?'Tipp bearbeiten':'Neuer Tipp',`${id?'':'<div class="row"><button type="button" id="sw">Stattdessen eine Reise anlegen</button></div>'}<form>
  <label class="full">Name${inp('p-name',p.name,'required maxlength="140"')}</label><label>Art${sl('p-art',ARTEN.includes(p.art)?ARTEN:[...ARTEN,p.art],p.art)}</label><label>Status${sl('p-status',STATI,p.status)}</label>
  <label>Ort${inp('p-ort',p.ort,'placeholder="z. B. Lissabon"')}</label><label>Land${inp('p-land',p.land)}</label>
  <label class="full">Meine Notiz<textarea id="p-notiz">${esc(p.notiz)}</textarea></label><label class="full">Beschreibung<textarea id="p-info">${esc(p.info)}</textarea></label>
  <label class="full">Kartenpunkt<small>Koordinaten oder langer Google-Maps-Link. Leer lassen, wenn unbekannt.</small>${inp('p-pos',has(p)?p.lat+', '+p.lng:'')}</label>
  <label>Quelle${inp('p-quelle',p.quelle,'placeholder="z. B. Instagram"')}</label><label>Link zur Quelle${inp('p-url',p.quelleUrl,'type="url"')}</label>
  <label>Gehört zu${sl('p-reise',[['','keiner Reise'],...R.slice().sort(byDate).map(r=>[r.id,r.titel])],p.reise||'')}</label><label class="chk">${`<input type="checkbox" id="p-fav" ${p.fav?'checked':''}>`}Favorit</label><label class="chk full"><input type="checkbox" id="p-erg" ${p.ergaenzen?'checked':''}>Claude soll fehlende Angaben ergänzen</label>${foot(id)}</form>`);
  if($('sw'))$('sw').onclick=()=>tripForm();
  wire('p',id,'orte',()=>{const v=vals(),raw=v['p-pos'].trim(),c=coords(raw);if(raw&&!c){toast('Kartenpunkt nicht erkannt. Kurze Google-Links enthalten keine Koordinaten.');return null}
    const d={name:v['p-name'].trim(),art:v['p-art'],status:v['p-status'],ort:v['p-ort'].trim(),land:v['p-land'].trim(),notiz:v['p-notiz'].trim(),info:v['p-info'].trim(),quelle:v['p-quelle'].trim(),quelleUrl:v['p-url'].trim(),reise:v['p-reise'],fav:v['p-fav'],ergaenzen:v['p-erg'],lat:c?c[0]:null,lng:c?c[1]:null};
    if(!id){d.erfasst=iso(new Date());d.maps=/^https:\/\//.test(raw)?raw:''}return d},v0)}
function tripForm(id,v0){const r=id?R.find(x=>x.id===id):{status:'idee',radius:40};if(!r)return;const P=pts(r).map(p=>p.join(', ')).join('\n');
  open(id?'Reise bearbeiten':'Neue Reise',`${id?'':'<div class="row"><button type="button" id="sw">Stattdessen einen Tipp anlegen</button></div>'}<form><label class="full">Titel${inp('r-titel',r.titel,'required maxlength="100"')}</label><label>Land${inp('r-land',r.land)}</label><label>Status${sl('r-status',RST,r.status)}</label>
  <label>Von${inp('r-von',r.von,'type="date"')}</label><label>Bis${inp('r-bis',r.bis,'type="date"')}</label><label class="full">Wer kommt mit?${inp('r-mit',r.mit)}</label><label class="full">Kurz beschrieben<textarea id="r-kurz">${esc(r.kurz)}</textarea></label>
  <label class="full">Aufgaben<small>Eine pro Zeile. Frist mit | anhängen, zum Beispiel: Restzahlung | 2030-05-31. Erledigtes beginnt mit x und Leerzeichen.</small><textarea id="r-auf">${esc((r.aufgaben||[]).map(t=>(t.done?'x ':'')+t.t+(t.bis?' | '+t.bis:'')).join('\n'))}</textarea></label>
  <label class="full">Gebucht<small>Eine Zeile pro Buchung: 2030-05-31 14:00 | Flug nach Rom | Hinweis. Uhrzeit und Hinweis können fehlen. Bitte keine Buchungsnummern oder Türcodes.</small><textarea id="r-geb">${esc((r.gebucht||[]).map(g=>[[g.datum,g.zeit].filter(Boolean).join(' '),g.t,g.info].filter((x,i)=>i<2||x).join(' | ')).join('\n'))}</textarea></label>
  <label class="full">Link zum Chat<small>Adresse des Threads, in dem wir diese Reise planen.</small>${inp('r-chat',r.chat,'type="url"')}</label>
  <label class="full">Links<small>Eine Zeile pro Link: Titel | https://…</small><textarea id="r-links">${esc((r.links||[]).map(l=>l.t+' | '+l.u).join('\n'))}</textarea></label>
  <label class="full">Orte auf der Karte<small>Koordinaten oder langer Google-Maps-Link, einer pro Zeile.</small><textarea id="r-pos">${esc(P)}</textarea></label><label>Umkreis für Tipps in km${inp('r-rad',r.radius||40,'type="number" min="1" max="2000"')}</label><label class="chk"><input type="checkbox" id="r-fremd" ${r.fremd?'checked':''}>Ich reise nicht selbst mit</label>${foot(id)}</form>`);
  if($('sw'))$('sw').onclick=()=>quickForm();
  wire('r',id,'reisen',()=>{const v=vals(),ln=k=>v[k].split('\n').map(s=>s.trim()).filter(Boolean);
    if(v['r-von']&&v['r-bis']&&v['r-bis']<v['r-von']){toast('Das Ende liegt vor dem Anfang.');return null}
    const pos=ln('r-pos').map(coords);if(pos.includes(null)){toast('Ein Kartenpunkt wurde nicht erkannt.');return null}
    const auf=ln('r-auf').map(s=>{const done=/^x\s+/i.test(s);s=s.replace(/^x\s+/i,'');const m=s.match(/^(.*?)\s*\|\s*(\d{4}-\d\d-\d\d)$/);return{t:m?m[1]:s,done,bis:m?m[2]:''}});
    const links=ln('r-links').map(s=>{const i=s.lastIndexOf('|');return i<0?{t:'Link',u:s}:{t:s.slice(0,i).trim(),u:s.slice(i+1).trim()}});if(links.some(l=>!safe(l.u))){toast('Links müssen mit https:// beginnen.');return null}
    const geb=ln('r-geb').map(s=>{const m=s.match(/^(?:(\d{4}-\d\d-\d\d)(?:\s+(\d\d:\d\d))?)?\s*\|\s*([^|]+?)\s*(?:\|\s*(.*))?$/);return m&&{datum:m[1]||'',zeit:m[2]||'',t:m[3],info:m[4]||''}});if(geb.includes(null)){toast('Eine Zeile unter „Gebucht“ passt nicht zum Muster: Datum | Titel | Hinweis.');return null}
    return{gebucht:geb,titel:v['r-titel'].trim(),land:v['r-land'].trim(),status:v['r-status'],von:v['r-von'],bis:v['r-bis'],mit:v['r-mit'].trim(),kurz:v['r-kurz'].trim(),aufgaben:auf,chat:v['r-chat'].trim(),fremd:v['r-fremd'],links,punkte:pos.map(p=>({lat:p[0],lng:p[1]})),radius:+v['r-rad']||40}},v0)}
$('add').onclick=()=>view==='reisen'?tripForm():quickForm();

/* ---------- Sichern ---------- */
const xml=s=>esc(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'');
async function save(name,data){const f=new File([data],name,{type:name.endsWith('json')?'application/json':'application/vnd.google-earth.kml+xml'});
  if(matchMedia('(pointer:coarse)').matches&&navigator.canShare?.({files:[f]})){try{await navigator.share({files:[f]})}catch(e){}return}
  const a=document.createElement('a');a.href=URL.createObjectURL(f);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),6e4);toast('Datei erstellt')}
const xjson=()=>save('reise-zentrale.json',JSON.stringify(store.raw(),null,1));
const xkml=()=>save('reise-tipps.kml','<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Reise-Tipps</name>'+O.filter(has).map(p=>`<Placemark><name>${xml(p.name)}</name><description>${xml([p.art,p.ort,p.notiz,p.info].filter(Boolean).join('\n'))}</description><Point><coordinates>${p.lng},${p.lat}</coordinates></Point></Placemark>`).join('')+'</Document></kml>');

/* ---------- Einrichtung und Abgleich ---------- */
const KEY_URL='https://github.com/settings/personal-access-tokens/new?name=Reise-App+iPhone&description=Zugriff+der+Reise-App+auf+reise-daten&target_name=Aod-fi&expires_in=365&contents=write';
const keyForm='<form><label class="full">Zugangsschlüssel<small>Beginnt mit github_pat_ und bleibt nur auf diesem Gerät.</small><input id="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" required></label><label class="full">Gültig bis<small>Damit die App dich rechtzeitig erinnert.</small><input id="kbis" type="date" required></label><p class="full late" id="kerr" role="alert" hidden></p><div class="full"><button class="main" id="kok">Verbinden</button></div></form>';
const inYear=()=>{const d=new Date();d.setFullYear(d.getFullYear()+1);d.setDate(d.getDate()-1);return iso(d)};
const installed=navigator.standalone||matchMedia('(display-mode:standalone)').matches;
function wireKey(root,done){$('kbis').value=inYear();root.querySelector('form').addEventListener('submit',async e=>{e.preventDefault();const b=$('kok');b.disabled=true;b.textContent='Wird geprüft …';$('kerr').hidden=true;
  try{await store.connect($('key').value,$('kbis').value);toast('Verbunden');done()}catch(x){$('kerr').textContent=x.message;$('kerr').hidden=false;b.disabled=false;b.textContent='Verbinden'}})}
function setup(){const need=!store.status().token&&!loaded.r;document.body.classList.toggle('new',need);$('setup').hidden=!need;if(!need){$('setup').innerHTML='';return}
  if($('setup').innerHTML)return;
  $('setup').innerHTML=`<h2>Einmal verbinden</h2>${installed?'':'<p class="note" style="margin-top:12px">Du bist gerade im Browser. Sicherer ist die App vom Home-Bildschirm oder am Mac aus dem Dock, denn sie hat ihren eigenen Speicher. Dort den Schlüssel eintragen, nicht hier.</p>'}<ol><li><a href="${KEY_URL}" target="_blank" rel="noopener">Schlüssel bei GitHub anlegen</a></li><li>Bei „Expiration“ „Custom“ und ein Datum in etwa einem Jahr wählen</li><li>Bei „Repository access“ „Only select repositories“ und dann <b>reise-daten</b> wählen</li><li>Unten auf „Generate token“ tippen, kopieren und hier einfügen</li></ol>${keyForm}`;wireKey($('setup'),()=>{})}
$('set').onclick=()=>{const s=store.status();
  open('Einstellungen',`<p style="margin-top:14px">${esc(s.state==='busy'?s.message:s.message||(s.lastSync?'Alles abgeglichen.':'Noch nicht verbunden.'))}</p><p class="soft">${s.lastSync?'Zuletzt '+esc(new Date(s.lastSync).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short'})):''}${s.open?`<br>${s.open===1?'1 Änderung wartet':s.open+' Änderungen warten'} auf Verbindung.`:''}${gesichert?`<br>Zweite Sicherung außerhalb von GitHub: Stand ${esc(fmt(gesichert))}`:''}</p>
  ${s.token?`<form id="uf"><label>Schlüssel gültig bis<input id="ubis" type="date" value="${esc(s.until)}"></label></form><label class="chk" style="margin-top:14px"><input type="checkbox" id="inapp" ${store.inApp(apple)?'checked':''}>Chats in der Claude-App öffnen</label><div class="row"><button class="main" id="now">Jetzt abgleichen</button></div><details><summary>Daten als Datei sichern</summary><div class="row"><button id="xjson">Alles als JSON</button><button id="xkml">Tipps als KML</button></div></details>${(n=>n?`<details><summary>Screenshots (${n})</summary><p class="soft">Alle Bilder löschen, die ausgelesenen Tipps bleiben erhalten.</p><div class="row"><button id="alldel">Alle Screenshots löschen</button></div></details>`:'')(new Set(O.flatMap(p=>p.bilder)).size)}<details id="dk"><summary>Schlüssel erneuern</summary><p class="soft"><a href="${KEY_URL}" target="_blank" rel="noopener">Neuen Schlüssel anlegen</a>, nur für reise-daten. Bei „Expiration“ ein Datum in etwa einem Jahr wählen.</p>${keyForm}</details><details><summary>Von diesem Gerät entfernen</summary><p class="soft">Löscht Daten und Schlüssel hier. In reise-daten bleibt alles erhalten.${s.open?' Noch nicht abgeglichene Änderungen gehen verloren.':''}</p><div class="row"><button id="off">Entfernen</button></div></details>`:''}`);
  if(!s.token)return;
  $('now').onclick=async()=>{$('now').disabled=true;await store.sync();const n=store.status();if($('now'))$('set').onclick();toast(n.state==='ok'?'Abgeglichen':n.message)};
  if($('alldel'))$('alldel').onclick=()=>sure($('alldel'),async()=>{if(await write(()=>store.dropImages([...new Set(O.flatMap(p=>p.bilder))]),'Alle Screenshots gelöscht'))$('set').onclick()});
  $('inapp').onchange=()=>{store.setInApp($('inapp').checked);render();toast('Gemerkt')};
  $('xjson').onclick=xjson;$('xkml').onclick=xkml;
  $('ubis').onchange=()=>{store.setUntil($('ubis').value);toast('Gemerkt')};$('uf').onsubmit=e=>e.preventDefault();
  wireKey($('dk'),()=>$('dlg').close());
  $('off').onclick=()=>{if($('off').dataset.sure){store.disconnect();location.hash='';location.reload()}else{$('off').dataset.sure=1;$('off').textContent='Wirklich entfernen?'}}};

/* ---------- Start ---------- */
let seen='';
function refresh(){const d=store.snapshot(),s=store.status(),k=JSON.stringify(d)+s.shots;
  const left=s.token&&s.until?until(s.until):null,soon=left!==null&&left<=21;
  $('set').classList.toggle('warn',s.state==='error'||soon||s.open>0&&s.state!=='busy');
  $('note').hidden=!soon;if(soon)$('note').textContent=left<0?'Der Zugangsschlüssel ist abgelaufen. Bitte unter Einstellungen erneuern.':`Der Zugangsschlüssel läuft in ${left===1?'1 Tag':left+' Tagen'} ab. Bitte unter Einstellungen erneuern.`;
  if(k!==seen){seen=k;R=d.reisen;O=d.orte;projekt=d.chat;gesichert=d.gesichert;eingang=d.eingang;loaded={r:d.ready,o:d.ready};render()}
  if(!d.ready)$('sub').textContent=s.message||(s.token?'Wird geladen …':'Alle Reisen und Tipps an einem Ort.');
  setup()}
store.onChange(refresh);
route();refresh();store.sync();
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
