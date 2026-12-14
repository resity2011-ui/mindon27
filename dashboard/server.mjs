import {DatabaseSync} from 'node:sqlite'
import {createServer} from 'node:http'
import {globSync,readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {parseEnv} from 'node:util'
import {key,clock,eligible,active,daily,hourly,gap} from '../core.ts'
import cfg from '../calendar.json' with {type:'json'}
const root=fileURLToPath(new URL('../',import.meta.url))
const files=globSync('.wrangler/state/v3/d1/*/*.sqlite',{cwd:root}).filter(p=>!p.endsWith('metadata.sqlite'))
const matches=files.filter(p=>{
 const d=new DatabaseSync(root+p,{readOnly:true})
 try{return d.prepare("SELECT count(*) n FROM sqlite_schema WHERE name IN ('queue','settings','candidates','deferred','blocks')").get().n===5}finally{d.close()}
})
if(matches.length!==1)throw Error("Tek bir yerel MindOn D1 veritabanı gerekli.")
const db=new DatabaseSync(root+matches[0],{readOnly:true})
db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=1500')
function state(){
 const now=Date.now(),{day}=clock(now)
 let mode='Bilinmiyor'
 try {const vars=parseEnv(readFileSync(root+'.dev.vars','utf8'));mode=vars.LIVE==='false'?'Test modu':'Yapılandırmayı kontrol et'}catch{}
 const paused=db.prepare("SELECT v FROM settings WHERE k='paused'").get()?.v==='1'
 let next=null
 for(let i=0;i<10;i++){const date=clock(now+i*86400000).day;if(eligible(date)&&(i||clock(now).min<480)){next=date;break}}
 const blocks=new Set(db.prepare('SELECT k FROM blocks').all().map(x=>x.k))
 const rows=db.prepare(`WITH firms AS (SELECT domain FROM candidates UNION SELECT domain FROM queue)
 SELECT f.domain,coalesce(q.name,c.name) name,coalesce(q.source,c.source) source,c.checked,q.email,q.day,q.status,q.stamp,q.id
 FROM firms f LEFT JOIN candidates c USING(domain) LEFT JOIN queue q USING(domain)`).all()
 for(const row of rows){
 row.blocked=[row.domain,key(row.name),row.email].some(k=>blocks.has(k))
 row.status ||= row.blocked?'blocked':row.checked?'checked':'candidate'
 try{const u=new URL(row.source);if(u.protocol!=='https:'||u.username||u.password)row.source=null}catch{row.source=null}
 }
 return {now,day,next,mode,paused,active:active(day),daily,hourly,interval:gap/1000,stop:cfg.stop,rows, deferred:db.prepare('SELECT count(*) n FROM deferred WHERE day=?').get(day).n}
}
const host='127.0.0.1:8791'
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css'],'/city.svg':['city.svg','image/svg+xml']}
createServer((req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'")
 if(req.headers.host!==host||req.method!=='GET'||(req.headers.origin&&req.headers.origin!=='http://'+host))return res.writeHead(403).end()
 try{
 if(req.url==='/api/status'){
 if(req.headers['x-mindon']!=='dashboard')return res.writeHead(403).end()
 const data=state()
 return res.writeHead(200,{'Content-Type':'application/json;charset=utf-8'}).end(JSON.stringify(data))
 }
 if(!Object.hasOwn(assets,req.url))return res.writeHead(404).end()
 const [file,type]=assets[req.url],data=readFileSync(new URL(file,import.meta.url))
 res.writeHead(200,{'Content-Type':type+';charset=utf-8'}).end(data)
 }catch{res.writeHead(503).end('Veri okunamadı')}
}).listen(8791,'127.0.0.1',()=>console.log('MindOn • http://'+host))

