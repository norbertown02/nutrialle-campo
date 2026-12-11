import { db } from './db'
import {offlineOwner} from './offlineAccount'
import { supabase } from './supabase'
import { showToast } from './toast'
import { logError } from './logError'
import { normalizeClientPayload } from './clientName'

// Depois de N tentativas com um erro que veio de verdade do servidor
// (validação, permissão etc — não conectividade), paramos de tentar
// sozinhos. Continuar tentando a cada 30s pra sempre não vai fazer o
// mesmo payload ter sucesso, só gasta bateria/dados e deixa o item preso
// silenciosamente. Erros de rede (offline de verdade) não têm esse teto.
const MAX_TENTATIVAS_ERRO_SERVIDOR = 3

// Motor de sincronização: processa a fila "outbox" (gravações feitas
// offline) e envia para o Supabase assim que há conexão. Usa upsert/
// update idempotentes — reenviar o mesmo item não duplica nada, porque
// o id é gerado no aparelho no momento da criação (crypto.randomUUID()).

const TABLE_BY_ENTITY = {
  farm: 'farms',
  quote: 'quotes',
  visit: 'visits',
  appointment: 'appointments',
  checklist: 'checklists',
  sale: 'sales',
}

// Ordem de sincronização: fazendas antes de cotações, porque uma
// cotação pode referenciar uma fazenda que ainda não chegou ao servidor.
const ENTITY_ORDER = { farm: 0, visit: 1, appointment: 2, checklist: 3, quote: 4, sale: 5, sale_email: 6 }

let syncing = false
const listeners = new Set()

function notify() {
  listeners.forEach(cb => {
    try { cb() } catch (e) { console.warn('Listener de sync falhou:', e) }
  })
}

export function onSyncChange(cb) {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export async function getPendingCount() {
  return db.outbox.where('status').anyOf('pending', 'syncing', 'failed').count()
}

// Itens que já tentaram o suficiente e o servidor recusou de verdade
// (não é falta de conexão) — precisam de atenção manual, não vão se
// resolver sozinhos tentando de novo.
export async function getErrorCount() {
  return db.outbox.where('status').equals('error').count()
}

// Erro de rede (sem resposta do servidor) tem retry infinito, sem custo
// de UX — simplesmente ainda não conseguimos conversar com o Supabase.
// Erro "real" (o servidor respondeu recusando) não se resolve reenviando
// o mesmo payload pra sempre.
function isErroDeServidor(error) {
  if(!error||!navigator.onLine||/fetch|network|timeout|abort|connection/i.test(error.message||'')||[408,429,500,502,503,504].includes(Number(error.status)))return false
  return !!(error.code||error.status||error.hint)
}

export async function getOutboxItems() {
  return db.outbox.orderBy('created_at').toArray()
}

// entity: 'farm' | 'quote'
// op: 'upsert' (criação — envia a linha inteira) | 'update' (edição — envia só o que mudou)
export async function enqueue({ entity, entityId, op, payload }) {
  if (!TABLE_BY_ENTITY[entity] && entity !== 'sale_email') throw new Error('Tipo de sincronização desconhecido: ' + entity)
  await db.outbox.add({
    entity,
    entity_id: entityId,
    op,
    payload: entity === 'farm' ? normalizeClientPayload(payload) : payload,
    status: 'pending',
    attempts: 0,
    error: null,
    created_at: new Date().toISOString(),
  })
  notify()
  // tenta sincronizar na hora, sem bloquear quem chamou enqueue()
  processOutbox()
}

export async function processOutbox() {
  if (syncing) return
  if (typeof navigator !== 'undefined' && !navigator.onLine) return
  syncing = true
  notify()

  try {
    const {data:auth,error:authError}=await supabase.auth.getSession()
    if(authError||!auth.session?.user?.id||auth.session.user.id!==offlineOwner())return
    await db.outbox.where('status').equals('syncing').modify({status:'pending'})
    const pendentes = await db.outbox.where('status').anyOf('pending', 'failed').toArray()
    pendentes.sort((a, b) => {
      const ordA = ENTITY_ORDER[a.entity] ?? 9
      const ordB = ENTITY_ORDER[b.entity] ?? 9
      if (ordA !== ordB) return ordA - ordB
      return String(a.created_at).localeCompare(String(b.created_at))
    })

    for (const item of pendentes) {
      await db.outbox.update(item._seq, { status: 'syncing' })
      notify()

      const table = TABLE_BY_ENTITY[item.entity]
      // Normaliza também itens antigos ainda guardados offline no aparelho.
      const payload = item.entity === 'farm' ? normalizeClientPayload(item.payload) : item.payload
      let error = null

      try {
        if (item.entity === 'sale') {
          // Never overwrite an already integrated order on retry.
          const saved = await supabase.from('sales').select('id,seller_id,source_quote_id').eq('id',item.entity_id).maybeSingle()
          if(saved.error) throw saved.error
          if(saved.data && (saved.data.seller_id!==payload.seller_id || saved.data.source_quote_id!==(payload.source_quote_id||null))) throw Object.assign(new Error('Pedido existente com identidade diferente'),{code:'SALE_CONFLICT'})
          if(!saved.data){
            if(payload.source_quote_id){
              const q=await supabase.from('quotes').select('status').eq('id',payload.source_quote_id).single()
              if(q.error)throw q.error
              if(!['rascunho','enviada'].includes(q.data.status))throw Object.assign(new Error('Cotação não está disponível para conversão'),{code:'QUOTE_CONFLICT'})
            }
            const inserted=await supabase.from('sales').insert(payload).select('id').single()
            if(inserted.error)throw inserted.error
            if(!inserted.data)throw Error('Gravação de pedido não confirmada')
          }
          if(payload.source_quote_id){
            const converted=await supabase.from('quotes').update({status:'convertida',converted_at:payload.created_at}).eq('id',payload.source_quote_id).in('status',['rascunho','enviada']).select('id')
            if(converted.error)throw converted.error
            if(!converted.data?.length){
              const q=await supabase.from('quotes').select('status').eq('id',payload.source_quote_id).single()
              if(q.error||q.data?.status!=='convertida')throw q.error||Object.assign(Error('Pedido registrado, conversão da cotação exige revisão'),{code:'QUOTE_CONFLICT'})
            }
            const local=await db.quotes_cache.get(payload.source_quote_id)
            if(local)await db.quotes_cache.update(payload.source_quote_id,{status:'convertida',converted_at:payload.created_at,_pending:false})
          }
        } else if(item.entity === 'sale_email') {
          const result=await supabase.functions.invoke('enviar-pedido-email',{body:{sale_id:item.entity_id}})
          if(result.error||!result.data?.ok)throw result.error||Error('Notificação não confirmada')
        } else if (item.op === 'update') {
          const res = await supabase.from(table).update(payload).eq('id', item.entity_id).select('id')
          error = res.error || (!res.data?.length ? new Error('Atualização não confirmada pelo servidor') : null)
        } else {
          const res = await supabase.from(table).upsert(payload, { onConflict: 'id' }).select('id')
          error = res.error || (!res.data?.length ? new Error('Gravação não confirmada pelo servidor') : null)
        }
      } catch (e) {
        error = e
      }

      if (!error) {
        await db.transaction('rw',db.outbox,async()=>{
          if(item.entity==='sale'){
            const existing=await db.outbox.where('entity_id').equals(item.entity_id).filter(x=>x.entity==='sale_email').first()
            if(!existing)await db.outbox.add({entity:'sale_email',entity_id:item.entity_id,op:'notify',payload:{},status:'pending',attempts:0,created_at:new Date().toISOString()})
          }
          await db.outbox.delete(item._seq)
        })
        const remaining=await db.outbox.where('entity_id').equals(item.entity_id).filter(x=>x.entity===item.entity).count()
        if(!remaining)await marcarSincronizado(item.entity,item.entity_id)
      } else {
        const attempts = (item.attempts || 0) + 1
        const erroDeServidor = isErroDeServidor(error)
        const esgotouTentativas = erroDeServidor && attempts >= MAX_TENTATIVAS_ERRO_SERVIDOR

        await db.outbox.update(item._seq, {
          status: esgotouTentativas ? 'error' : 'failed',
          error: error.message || String(error),
          attempts,
        })

        if (esgotouTentativas) {
          showToast(
            `Não foi possível enviar um registro (${({farm:'cliente',quote:'cotação',visit:'visita',appointment:'compromisso'})[item.entity] || item.entity}) depois de ${attempts} tentativas: ${error.message || error}. Fale com o suporte se persistir.`,
            'error',
            10000
          )
          logError('sync_engine', error, { entity: item.entity, entity_id: item.entity_id, op: item.op, attempts })
        }
      }
      notify()
    }
  } finally {
    syncing = false
    notify()
  }
}

async function marcarSincronizado(entity, entityId) {
  const cacheTable = ({ farm: db.farms_cache, quote: db.quotes_cache, visit: db.visits_cache, appointment: db.appointments_cache, checklist: db.checklists_cache, sale: db.sales_cache })[entity]
  if (!cacheTable) return
  const row = await cacheTable.get(entityId)
  if (row) await cacheTable.update(entityId, { _pending: false })
}

let started = false

export function startAutoSync() {
  if (started || typeof window === 'undefined') return
  started = true

  window.addEventListener('online', () => processOutbox())
  navigator.serviceWorker?.addEventListener('message',e=>{if(e.data?.type==='SYNC_REQUESTED')processOutbox()})
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') processOutbox()
  })
  // tentativa periódica de segurança enquanto o app está aberto
  setInterval(() => processOutbox(), 30000)
  // tenta uma vez ao carregar, caso já esteja online
  processOutbox()
}
