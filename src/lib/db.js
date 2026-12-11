import Dexie from 'dexie'

// Banco local (IndexedDB) usado para funcionamento offline e carregamento imediato.
// A UI lê primeiro o cache local e revalida com o Supabase em segundo plano.
export const db = new Dexie('nutrialle_campo')

db.version(1).stores({
  farms_cache: 'id, name, city, segment, prospect',
  products_cache: 'id, name, segment, active',
  payment_terms_cache: 'id',
  quotes_cache: 'id, farm_id, status, created_at',
  outbox: '++_seq, entity, entity_id, status, created_at',
})

db.version(2).stores({
  farms_cache: 'id, name, city, segment, prospect',
  products_cache: 'id, name, segment, active',
  payment_terms_cache: 'id',
  quotes_cache: 'id, farm_id, status, created_at',
  sales_cache: 'id, farm_id, sale_date, ultra_order_id, ultra_status',
  outbox: '++_seq, entity, entity_id, status, created_at',
})

export default db


// Histórico local durável de visitas e compromissos, preservado entre atualizações.
db.version(3).stores({
  farms_cache: 'id, name, city, segment, prospect',
  products_cache: 'id, name, segment, active',
  payment_terms_cache: 'id',
  quotes_cache: 'id, farm_id, status, created_at',
  sales_cache: 'id, farm_id, sale_date, ultra_order_id, ultra_status',
  visits_cache: 'id, farm_id, seller_id, visit_date',
  appointments_cache: 'id, farm_id, seller_id, appointment_date',
  outbox: '++_seq, entity, entity_id, status, created_at',
})

// Additive migration; existing queued data is retained.
db.version(4).stores({farms_cache:'id, name, city, segment, prospect',products_cache:'id, name, segment, active',payment_terms_cache:'id',quotes_cache:'id, farm_id, status, created_at',sales_cache:'id, farm_id, sale_date, ultra_order_id, ultra_status',visits_cache:'id, farm_id, seller_id, visit_date',appointments_cache:'id, farm_id, seller_id, appointment_date',checklists_cache:'id, farm_id, applied_at',reference_cache:'key',outbox:'++_seq, entity, entity_id, status, created_at'})
