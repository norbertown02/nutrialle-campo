import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const source=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8')
function worker(failing=false){
 const handlers={},stored=new Map(),cache={put:async(k,v)=>stored.set(k,v),match:async k=>stored.get(k)}
 vm.runInNewContext("const BUILD_VERSION='test';const BUILD_ASSETS=['/assets/a.js','/assets/b.js'];"+source,{self:{addEventListener:(n,f)=>handlers[n]=f,location:{origin:'https://app.test'}},caches:{open:async()=>cache},fetch:async p=>({ok:!(failing&&p==='/assets/b.js'),headers:{get:()=> 'application/javascript'}}),URL})
 return {handlers,stored}
}
test('install precaches every chunk including lazy screens; APIs bypass cache',async()=>{
 const {handlers,stored}=worker()
 let work;handlers.install({waitUntil:p=>work=p});await work
 assert.ok(stored.has('/index.html'));assert.ok(stored.has('/assets/b.js'))
 handlers.fetch({request:{method:'GET',url:'https://app.test/agenda',mode:'navigate'},respondWith:p=>work=p})
 assert.equal(await work,stored.get('/index.html'))
 let hit=false;handlers.fetch({request:{method:'GET',url:'https://x.supabase.co/rest/v1/farms'},respondWith:()=>hit=true})
 assert.equal(hit,false)
})
test('incomplete update refuses installation',async()=>{
 const {handlers}=worker(true);let work;handlers.install({waitUntil:p=>work=p});await assert.rejects(work,/Offline asset unavailable/)
})
