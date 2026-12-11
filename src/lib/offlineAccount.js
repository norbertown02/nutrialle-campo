import {db} from './db'
export const OWNER_KEY='nc_offline_owner_v1'
export function offlineOwner(){try{return localStorage.getItem(OWNER_KEY)}catch{return null}}
export async function prepareOfflineAccount(id){
 const previous=offlineOwner()
 if(previous===id)return
 const tables=[db.farms_cache,db.quotes_cache,db.sales_cache,db.visits_cache,db.appointments_cache,db.checklists_cache,db.reference_cache,db.products_cache,db.payment_terms_cache]
 await db.transaction('rw',[...tables,db.outbox],async()=>{
  const pending=await db.outbox.toArray()
  if(pending.length){
   if(previous || pending.some(x=>x.payload?.seller_id!==id))throw Error('Existem registros locais sem confirmação de outro usuário ou sem titular identificado. Preserve os dados e solicite recuperação antes de trocar de conta.')
   // Known-owner legacy operations are retained; purge only unrelated cache records.
   for(const table of tables){
    const entity=({farms_cache:'farm',quotes_cache:'quote',sales_cache:'sale',visits_cache:'visit',appointments_cache:'appointment',checklists_cache:'checklist'})[table.name]
    const ids=new Set(pending.filter(x=>x.entity===entity).map(x=>x.entity_id))
    if(entity)await table.filter(x=>!ids.has(x.id)).delete()
    else await table.clear()
   }
  }else for(const table of tables)await table.clear()
 })
 localStorage.setItem(OWNER_KEY,id)
}
