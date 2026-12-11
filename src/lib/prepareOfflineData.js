import {db} from './db'
import {supabase} from './supabase'
import {offlineOwner} from './offlineAccount'
const FARM_COLUMNS = [
  'id','client_code','seller_id','parent_store_id','support_only','name','owner_role','phone','email','auth_user_id',
  'city','state','country_code','foreign_tax_id','region','cep','street','street_number','bairro','complemento',
  'segment','herd_size','production','area','status','has_checklist','client_since',
  'created_at','updated_at','cpf_cnpj','ie','cad_pro','doc_tipo','cpf','cnpj',
  'cadpro_1','cadpro_2','cadpro_3','owner','prospect','notes','marca_atual',
  'ultra_sync_status','ultra_error','ultra_partner_id'
].join(',')
const SALE_COLUMNS = [
  'id','farm_id','source_quote_id','sale_date','delivery_date','items','total','payment_term','payment_term_label',
  'payment_method_id','payment_method_label','price_table_id','price_table_label','frete','frete_label',
  'needs_approval','comissao_pct','notes','integration_status','integration_attempts','ultra_error',
  'ultra_order_id','ultra_order_number','ultra_status','created_at'
].join(',')
let inFlight=null
async function allRows(query){
 const result=[]
 for(let start=0;;start+=500){
  const {data,error}=await query().range(start,start+499)
  if(error)throw error
  result.push(...(data||[]))
  if(!data||data.length<500)return result
 }
}
async function replaceCache(table,rows,entity,userId){
 if(offlineOwner()!==userId)throw Error('Conta alterada durante preparação')
 await db.transaction('rw',table,db.outbox,async()=>{
  if(offlineOwner()!==userId)throw Error('Conta alterada durante preparação')
  const pending=entity?new Set((await db.outbox.where('entity').equals(entity).toArray()).map(x=>x.entity_id)):new Set()
  if(entity==='quote')for(const item of await db.outbox.where('entity').equals('sale').toArray())if(item.payload?.source_quote_id)pending.add(item.payload.source_quote_id)
  const local=(await table.toArray()).filter(x=>pending.has(x.id))
  await table.clear()
  await table.bulkPut([...rows.filter(x=>!pending.has(x.id)),...local])
 })
}
async function prepare(userId){
 if(!navigator.onLine||offlineOwner()!==userId)return false
 const tasks=[
  [db.farms_cache,'farm',()=>supabase.from('farms').select(FARM_COLUMNS).order('id')],
  [db.quotes_cache,'quote',()=>supabase.from('quotes').select('*').eq('seller_id',userId).order('id')],
  [db.sales_cache,'sale',()=>supabase.from('sales').select(SALE_COLUMNS).order('id')],
  [db.visits_cache,'visit',()=>supabase.from('visits').select('*').eq('seller_id',userId).order('id')],
  [db.appointments_cache,'appointment',()=>supabase.from('appointments').select('*').eq('seller_id',userId).order('id')],
  [db.checklists_cache,'checklist',()=>supabase.from('checklists').select('*').order('id')],
  [db.products_cache,null,()=>supabase.from('products').select('*').eq('active',true).order('id')],
  [db.payment_terms_cache,null,()=>supabase.from('payment_terms').select('*').eq('active',true).order('id')]
 ]
 for(const [table,entity,query] of tasks)await replaceCache(table,await allRows(query),entity,userId)
 const references=[
 ['paymentMethods',()=>supabase.from('erp_payment_methods').select('*').eq('active',true).order('id')],
 ['priceTables',()=>supabase.from('erp_price_tables').select('*').eq('active',true).order('id')],
 ['segments',()=>supabase.from('segments').select('*').eq('active',true).order('id')],
 ['states',()=>supabase.from('states').select('*').eq('active',true).order('id')],
 ['regions',()=>supabase.from('regions').select('*').eq('active',true).order('id')]
 ]
 const data={}
 for(const [key,query] of references)data[key]=await allRows(query)
 if(offlineOwner()!==userId)throw Error('Conta alterada durante preparação')
 await db.reference_cache.bulkPut([{key:'paymentMethods',value:data.paymentMethods},{key:'priceTables',value:data.priceTables},{key:'config',value:{segments:data.segments,states:data.states,regions:data.regions}},{key:'offlinePrepared',value:{userId,at:new Date().toISOString()}}])
 return true
}
export function prepareOfflineData(userId){
 if(!inFlight)inFlight=prepare(userId).finally(()=>{inFlight=null})
 return inFlight
}
export async function isShellReady(){
 if(!navigator.serviceWorker?.controller)return false
 return new Promise(resolve=>{
  const channel=new MessageChannel()
  const timer=setTimeout(()=>{channel.port1.close();resolve(false)},3000)
  channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data?.ready===true)}
  navigator.serviceWorker.controller.postMessage('OFFLINE_READY',[channel.port2])
 })
}
