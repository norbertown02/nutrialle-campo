import { useState, useEffect, useCallback } from 'react'
import { db } from './db'
import { enqueue } from './syncEngine'
import { useAuth } from './useAuth.jsx'
import { supabase } from './supabase'
import { mergeFarmCache } from './farmSearch'
import { normalizeClientName, normalizeProducerName } from './clientName'

function fromDB(row) {
  if (!row) return null
  return {
    id: row.id,
    sellerId: row.seller_id,
    parentStoreId: row.parent_store_id ?? null,
    supportOnly: !!row.support_only,
    clientCode: row.client_code,
    name: normalizeClientName(row.name),
    searchAliases: row.search_aliases || [],
    unavailable: !!row._unavailable,
    ownerRole: row.owner_role,
    phone: row.phone,
    email: row.email,
    authUserId: row.auth_user_id,
    city: row.city,
    state: row.state,
    countryCode: row.country_code || 'BR',
    foreignTaxId: row.foreign_tax_id || '',
    region: row.region,
    cep: row.cep,
    street: row.street,
    streetNumber: row.street_number,
    bairro: row.bairro,
    complemento: row.complemento,
    segment: row.segment,
    herdSize: row.herd_size,
    production: row.production,
    area: row.area,
    status: row.status,
    hasChecklist: row.has_checklist,
    clientSince: row.client_since,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    cpfCnpj: row.cpf_cnpj,
    ie: row.ie,
    cadPro: row.cad_pro,
    docTipo: row.doc_tipo,
    cpf: row.cpf,
    cnpj: row.cnpj,
    cadpro1: row.cadpro_1,
    cadpro2: row.cadpro_2,
    cadpro3: row.cadpro_3,
    owner: normalizeProducerName(row.owner),
    prospect: row.prospect,
    notes: row.notes,
    marcaAtual: row.marca_atual,
    ultraSyncStatus: row.ultra_sync_status || null,
    ultraError: row.ultra_error || null,
    ultraPartnerId: row.ultra_partner_id ?? null,
    pending: !!row._pending,
  }
}

function toDB(farm) {
  const explicitDocTipo = String(farm.docTipo ?? farm.doc_tipo ?? '').trim().toLowerCase()
  const isForeign = !!farm.countryCode && String(farm.countryCode).toUpperCase() !== 'BR'
  const docTipo = isForeign ? null : (explicitDocTipo === 'cpf' || explicitDocTipo === 'cnpj'
    ? explicitDocTipo
    : farm.cnpj ? 'cnpj' : farm.cpf ? 'cpf' : undefined)

  return {
    id: farm.id,
    client_code: farm.clientCode,
    name: normalizeClientName(farm.name),
    owner_role: farm.ownerRole,
    phone: farm.phone,
    email: farm.email,
    city: farm.city,
    state: farm.state,
    country_code: farm.countryCode,
    foreign_tax_id: farm.foreignTaxId,
    region: farm.region,
    cep: farm.cep,
    street: farm.street,
    street_number: farm.streetNumber,
    bairro: farm.bairro,
    complemento: farm.complemento,
    segment: farm.segment,
    herd_size: farm.herdSize,
    production: farm.production,
    area: farm.area,
    status: farm.status,
    has_checklist: farm.hasChecklist,
    client_since: farm.clientSince,
    seller_id: farm.sellerId,
    parent_store_id: Object.prototype.hasOwnProperty.call(farm, 'parentStoreId') ? farm.parentStoreId || null : undefined,
    support_only: typeof farm.supportOnly === 'boolean' ? farm.supportOnly : undefined,
    cpf_cnpj: farm.cpfCnpj,
    ie: farm.ie,
    cad_pro: farm.cadPro,
    doc_tipo: docTipo,
    cpf: farm.cpf,
    cnpj: farm.cnpj,
    cadpro_1: farm.cadpro1 ?? farm.cadPro ?? null,
    cadpro_2: farm.cadpro2 ?? null,
    cadpro_3: farm.cadpro3 ?? null,
    owner: normalizeProducerName(farm.owner),
    prospect: farm.prospect,
    notes: farm.notes,
    marca_atual: farm.marcaAtual,
  }
}

function generateClientCode(farms) {
  const codes = farms
    .map(f => f.clientCode)
    .filter(c => c && c.startsWith('NUT-'))
    .map(c => parseInt(c.replace('NUT-', ''), 10))
    .filter(n => !isNaN(n))
  const next = codes.length > 0 ? Math.max(...codes) + 1 : 2841
  return `NUT-${next}`
}

const FARM_COLUMNS = [
  'id','client_code','seller_id','parent_store_id','support_only','name','owner_role','phone','email','auth_user_id',
  'city','state','country_code','foreign_tax_id','region','cep','street','street_number','bairro','complemento',
  'segment','herd_size','production','area','status','has_checklist','client_since',
  'created_at','updated_at','cpf_cnpj','ie','cad_pro','doc_tipo','cpf','cnpj',
  'cadpro_1','cadpro_2','cadpro_3','owner','prospect','notes','marca_atual',
  'ultra_sync_status','ultra_error','ultra_partner_id','search_aliases'
].join(',')

export function useFarms() {
  const { user } = useAuth()
  const [farms, setFarms] = useState([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const refresh = useCallback(() => setReloadKey(key => key + 1), [])

  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible' && navigator.onLine) refresh() }
    const onOnline = () => refresh()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
    }
  }, [refresh])

  useEffect(() => {
    let active = true

    if (!user?.id) {
      setFarms([])
      setLoading(false)
      return () => { active = false }
    }

    async function load() {
      setLoading(true)

      // 1) Cache primeiro: a carteira aparece imediatamente, sem esperar a rede.
      const cached = await db.farms_cache.orderBy('name').toArray()
      if (!active) return
      if (cached.length) {
        setFarms(cached.map(fromDB))
        setLoading(false)
      }

      // 2) Atualização silenciosa em segundo plano.
      setRefreshing(true)
      const { data, error } = await supabase
        .from('farms')
        .select(FARM_COLUMNS)
        .order('name')

      if (!active) return

      if (!error && data) {
        const merged = await db.transaction('rw', db.farms_cache, db.outbox, async () => {
          const pendentes = await db.outbox.where('entity').equals('farm').toArray()
          const cacheAtual = await db.farms_cache.toArray()
          const merged = mergeFarmCache(data, cacheAtual, pendentes, data.length < 1000)
          // Troca atômica do cache; preserva os clientes ainda pendentes na fila.
          await db.farms_cache.clear()
          if (merged.length) await db.farms_cache.bulkPut(merged)
          return merged
        })
        if (active) setFarms(merged.map(fromDB))
      } else if (!cached.length) {
        const fallback = await db.farms_cache.orderBy('name').toArray()
        if (active) setFarms(fallback.map(fromDB))
      }

      if (active) {
        setLoading(false)
        setRefreshing(false)
      }
    }

    load().catch(error => {
      console.warn('Falha ao carregar clientes:', error)
      if (active) {
        setLoading(false)
        setRefreshing(false)
      }
    })

    return () => { active = false }
  }, [user?.id, reloadKey])

  const addFarm = useCallback(async (farmData) => {
    const id = crypto.randomUUID()
    const clientCode = generateClientCode(farms)
    const newFarm = {
      ...farmData,
      name: normalizeClientName(farmData.name),
      owner: normalizeProducerName(farmData.owner),
      id,
      clientCode,
      clientSince: String(new Date().getFullYear()),
      status: 'ativo',
      sellerId: farmData.sellerId || user?.id,
      hasChecklist: false,
      createdAt: new Date().toISOString(),
    }
    const payload = toDB(newFarm)

    await db.farms_cache.put({ ...payload, _pending: true })
    setFarms(prev => [newFarm, ...prev])
    await enqueue({ entity: 'farm', entityId: id, op: 'upsert', payload })
    return newFarm
  }, [farms, user])

  const updateFarm = useCallback(async (id, changes) => {
    const updatedAt = new Date().toISOString()
    const normalizedChanges = {
      ...changes,
      ...(typeof changes.name === 'string' ? { name: normalizeClientName(changes.name) } : {}),
      ...(typeof changes.owner === 'string' ? { owner: normalizeProducerName(changes.owner) } : {}),
    }
    const payload = toDB(normalizedChanges)
    Object.keys(payload).forEach(key => {
      if (payload[key] === undefined) delete payload[key]
    })
    payload.updated_at = updatedAt

    const cached = await db.farms_cache.get(id)
    const docAlterado = cached && Object.prototype.hasOwnProperty.call(payload, 'cpf_cnpj') &&
      payload.cpf_cnpj !== cached.cpf_cnpj
    const ultraPendente = docAlterado
      ? { ultra_sync_status: 'pendente', ultra_error: null }
      : {}
    if (cached) await db.farms_cache.put({ ...cached, ...payload, ...ultraPendente, _pending: true })
    setFarms(prev => prev.map(f =>
      f.id === id
        ? {
            ...f, ...normalizedChanges, updatedAt, pending: true,
            ...(docAlterado ? { ultraSyncStatus: 'pendente', ultraError: null } : {}),
          }
        : f
    ))

    await enqueue({ entity: 'farm', entityId: id, op: 'update', payload })
    return { error: null }
  }, [])

  const removeFarm = useCallback(async (id) => {
    const { error } = await supabase.from('farms').delete().eq('id', id)
    if (error) throw error
    if (!error) {
      setFarms(prev => prev.filter(f => f.id !== id))
      await db.farms_cache.delete(id)
    }
  }, [])

  const getFarm = useCallback((id) => farms.find(f => f.id === id), [farms])

  return { farms, loading, refreshing, refresh, addFarm, updateFarm, removeFarm, getFarm }
}
