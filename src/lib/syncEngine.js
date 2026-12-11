import { db } from './db'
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
}

// Ordem de sincronização: fazendas antes de cotações, porque uma
// cotação pode referenciar uma fazenda que ainda não chegou ao servidor.
const ENTITY_ORDER = { farm: 0, visit: 1, appointment: 2, checklist: 3, quote: 4 }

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
  if (!TABLE_BY_ENTITY[entity]) throw new Error('Tipo de sincronização desconhecido: ' + entity)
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
        if (item.op === 'update') {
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
        await db.outbox.delete(item._seq)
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
  const cacheTable = ({ farm: db.farms_cache, quote: db.quotes_cache, visit: db.visits_cache, appointment: db.appointments_cache, checklist: db.checklists_cache })[entity]
  if (!cacheTable) return
  const row = await cacheTable.get(entityId)
  if (row) await cacheTable.update(entityId, { _pending: false })
}

let started = false

export function startAutoSync() {
  if (started || typeof window === 'undefined') return
  started = true

  window.addEventListener('online', () => processOutbox())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') processOutbox()
  })
  // tentativa periódica de segurança enquanto o app está aberto
  setInterval(() => processOutbox(), 30000)
  // tenta uma vez ao carregar, caso já esteja online
  processOutbox()
}
