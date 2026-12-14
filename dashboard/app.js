const $=id=>document.getElementById(id),el=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x}
const labels={candidate:"Kontrol bekliyor",checked:"Kontrol edildi",pending:"Sırada",accepted:"Gmail kabul etti",unknown:"Manuel kontrol",error:"Hatalı",invalid:"Uygun değil",blocked:"Engelli / çıkarıldı"}
let data,tab='overview',page=1,asc=true,max=1,busy=false
const norm=s=>(s||'').toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replaceAll('ı','i')
const date=d=>d?new Date(d+'T12:00:00Z').toLocaleDateString('tr-TR',{day:'numeric',month:'short',year:'numeric',timeZone:'Europe/Istanbul'}):'—'
const time=d=>new Date(d).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit',second:'2-digit',timeZone:'Europe/Istanbul'})
function choose(t,status=''){
 tab=t;page=1;$('query').value='';$('overview').hidden=t!=='overview'
 document.querySelectorAll('nav button').forEach(b=>{b.classList.toggle('on',b.dataset.tab===t);b.setAttribute('aria-pressed',String(b.dataset.tab===t))})
 $('filter').replaceChildren(new Option('Tüm durumlar',''))
 for(const [k,v] of Object.entries(labels))if(t!=='queue'||!['candidate','checked'].includes(k))$('filter').add(new Option(v,k))
 $('filter').value=status;render()
}
function source(r){
 if(!r.source)return el('span','—')
 const a=el('a','İncele ↗');a.href=r.source;a.target='_blank';a.rel='noopener noreferrer';a.title=r.source;return a
}
function detail(r){
 $('name').textContent=r.name;$('fields').replaceChildren()
 for(const [k,v] of [['Alan adı',r.domain],['Durum',labels[r.status]],['Kurumsal e-posta',r.email||'Doğrulanmadı'],['Son kontrol',date(r.checked)],['Gönderim günü',date(r.day)],['Gmail isteği',r.stamp?time(r.stamp):'—'],['Kaynak',source(r)]]){
 const row=el('div');row.append(el('span',k),typeof v==='string'?el('strong',v):v);$('fields').append(row)
 }
 if(r.blocked)$('fields').append(el('p','Bu şirket engel listesinde.'))
 $('detail').showModal()
}
function render(){
 if(!data)return
 const q=tab==='queue',all=data.rows,today=all.filter(r=>r.day===data.day),num=s=>today.filter(x=>x.status===s).length
 const stopped=!data.active||data.paused||data.mode==='Test modu'
 $('mode').textContent=!data.active?'Kampanya sona erdi':data.paused?'Duraklatıldı':data.mode
 $('summary').textContent=(stopped?'Otomatik gönderim kapalı. ':'')+(data.next?'Uygun zaman aralığı • '+date(data.next)+' · 02.00–08.00':'Kampanya için yeni gönderim günü yok.')
 $('metrics').replaceChildren()
 for(const [title,n,sub,status,path] of [
 ['Şirketler',all.length,'Yerel kayıtlarda','', 'M4 21V4h11v17M15 9h5v12M2 21h20M8 8h3M8 12h3M8 16h3'],
 ['Gönderim sırası',all.filter(x=>x.status==='pending').length,'Tüm günler','pending','M4 5h16v14H4zM4 6l8 7 8-7'],
 ['Gmail kabulü',num('accepted'),'Bugün','accepted','M3 12l6 6L21 5'],
 ['Manuel kontrol',all.filter(x=>x.status==='unknown').length,'Belirsiz sonuçlar','unknown','M12 8v5M12 16v.2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0']]){
 const b=el('button',undefined,'metric'),icon=el('span',undefined,'icon')
 icon.innerHTML='<svg viewBox="0 0 24 24"><path d="'+path+'"/></svg>'
 b.append(icon,el('span',title),el('b',n),el('small',sub));b.onclick=()=>{choose(status?'queue':'companies',status);if(status==='accepted'){$('filter').value='today';render()}};$('metrics').append(b)
 }
 if(q&&!$('filter').querySelector('[value=today]'))$('filter').add(new Option('Bugünkü kabuller','today'))
 $('title').textContent=q?'Gönderimler':'Şirketler';$('when').textContent=q?'Planlanan gün':'Son kontrol';$('contact').textContent=q?'Alıcı':'Alan adı'
 $('stats').textContent=q?date(data.day)+'  •  Gmail kabulü '+num('accepted')+'  ·  Hatalı '+num('error')+'  ·  Belirsiz '+num('unknown')+'  ·  Ertelenen '+data.deferred+'  —  Kabul, teslimat garantisi vermez.':''
 const search=norm($('query').value.trim()),filter=$('filter').value
 const list=all.filter(r=>(!q||r.id)&&(!filter||r.status===filter||(filter==='today'&&r.status==='accepted'&&r.day===data.day))&&norm([r.name,r.domain,r.email].join(' ')).includes(search)).sort((a,b)=>(asc?1:-1)*a.name.localeCompare(b.name,'tr'))
 const size=tab==='overview'?6:12
 max=Math.max(1,Math.ceil(list.length/size));page=Math.min(max,page);const start=(page-1)*size
 $('rows').replaceChildren();$('count').textContent=list.length+' kayıt';$('sort').textContent='Şirket '+(asc?'↑':'↓')
 for(const r of list.slice(start,start+size)){
 const tr=el('tr'),b=el('button',undefined,'company'),initials=r.name.replace(/[^\p{L}0-9 ]/gu,'').split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toLocaleUpperCase('tr')
 b.append(el('span',initials,'avatar c'+(r.domain.charCodeAt(0)+r.domain.length)%5),el('span',r.name));b.onclick=()=>detail(r)
 for(const x of [b,el('span',q?r.email:r.domain),el('span',labels[r.status],'badge '+r.status),el('span',date(q?r.day:r.checked)),source(r)]){let td=el('td');td.append(x);tr.append(td)}
 $('rows').append(tr)
 }
 $('empty').hidden=!!list.length;$('empty').textContent=search||filter?'Bu filtrelerle eşleşen kayıt yok.':q?'Henüz gönderim kaydı yok.':'Henüz şirket kaydı yok.'
 $('range').textContent=list.length?(start+1)+'–'+Math.min(start+size,list.length)+' / '+list.length:'0 kayıt'
 $('prev').disabled=page===1;$('next').disabled=page===max;$('page').textContent=page+' / '+max
 $('limits').textContent='Günlük '+data.daily+' · Saatlik '+data.hourly+' · En az '+data.interval+' sn ara'
}
async function refresh(){
 if(busy)return;busy=true;$('refresh').disabled=true
 try{const r=await fetch('/api/status',{headers:{'X-MindOn':'dashboard'},signal:AbortSignal.timeout(6000)});if(!r.ok)throw Error();data=await r.json();render();$('info').textContent='Yerel D1 · Salt okunur · '+date(data.day)+' '+time(data.now)+' (İstanbul)'}
 catch{$('info').textContent='Bağlantı kesildi. Veriler güncel olmayabilir.';$('mode').textContent='Çevrimdışı'}
 finally{busy=false;$('refresh').disabled=false}
}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>choose(b.dataset.tab))
$('prev').onclick=()=>{page--;render()};$('next').onclick=()=>{page++;render()}
$('refresh').onclick=refresh;$('close').onclick=()=>$('detail').close()
$('sort').onclick=()=>{asc=!asc;page=1;render()}
$('query').oninput=$('filter').onchange=()=>{page=1;render()}
choose(tab);refresh();setInterval(()=>{if(!document.hidden)refresh()},30000)

