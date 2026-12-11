import { useState, useEffect, useCallback } from 'react'
import { useAuth } from './useAuth.jsx'
import { supabase } from './supabase'
import { db } from './db'
import {processOutbox} from './syncEngine'

function fromDB(row) {
  if (!row) return null
  return {
    id: row.id,
    farmId: row.farm_id,
    sourceQuoteId: row.source_quote_id,
    saleDate: row.sale_date,
    deliveryDate: row.delivery_date,
    items: row.items,
    total: row.total,
    paymentTerm: row.payment_term,
    paymentTermLabel: row.payment_term_label,
    paymentMethodId: row.payment_method_id,
    paymentMethodLabel: row.payment_method_label,
    priceTableId: row.price_table_id,
    priceTableLabel: row.price_table_label,
    frete: row.frete,
    frete_label: row.frete_label,
    needsApproval: row.needs_approval,
    comissaoPct: Number(row.comissao_pct || 0),
    notes: row.notes,
    integrationStatus: row.integration_status,
    integrationAttempts: row.integration_attempts,
    ultraError: row.ultra_error,
    ultraOrderId: row.ultra_order_id,
    ultraOrderNumber: row.ultra_order_number,
    ultraStatus: row.ultra_status,
    createdAt: row.created_at,
    pending: !!row._pending,
  }
}

const SALE_COLUMNS = [
  'id','farm_id','source_quote_id','sale_date','delivery_date','items','total','payment_term','payment_term_label',
  'payment_method_id','payment_method_label','price_table_id','price_table_label','frete','frete_label',
  'needs_approval','comissao_pct','notes','integration_status','integration_attempts','ultra_error',
  'ultra_order_id','ultra_order_number','ultra_status','created_at'
].join(',')

export function useSales() {
  const { user } = useAuth()
  const [sales, setSales] = useState([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    let active = true

    async function load() {
      setLoading(true)

      const cached = await db.sales_cache.orderBy('sale_date').reverse().toArray()
      if (!active) return
      if (cached.length) {
        setSales(cached.map(fromDB))
        setLoading(false)
      }

      if(!navigator.onLine){setLoading(false);setRefreshing(false);return}
      setRefreshing(true)
      const { data, error } = await supabase
        .from('sales')
        .select(SALE_COLUMNS)
        .order('sale_date', { ascending: false })

      if (!active) return

      if (!error && data) {
        await db.transaction('rw',db.sales_cache,db.outbox,async()=>{
          const pending=new Set((await db.outbox.where('entity').equals('sale').toArray()).map(x=>x.entity_id))
          const current=await db.sales_cache.toArray()
          const merged=[...current.filter(x=>pending.has(x.id)),...data.filter(x=>!pending.has(x.id))]
          await db.sales_cache.clear();await db.sales_cache.bulkPut(merged)
        })
        if(active)setSales((await db.sales_cache.orderBy('sale_date').reverse().toArray()).map(fromDB))
      } else if (!cached.length) {
        const fallback = await db.sales_cache.orderBy('sale_date').reverse().toArray()
        if (active) setSales(fallback.map(fromDB))
      }

      if (active) {
        setLoading(false)
        setRefreshing(false)
      }
    }

    if (user) {
      load().catch(error => {
        console.warn('Falha ao carregar vendas:', error)
        if (active) {
          setLoading(false)
          setRefreshing(false)
        }
      })
    } else {
      setSales([])
      setLoading(false)
    }

    return () => { active = false }
  }, [user?.id])

  const addSale = useCallback(async (saleData) => {
    if(!user?.id)return {error:Error('Identificação do vendedor indisponível')}
    const item = {
      id: 's' + crypto.randomUUID(),
      farm_id: saleData.farmId,
      source_quote_id: saleData.sourceQuoteId || null,
      sale_date: saleData.saleDate,
      delivery_date: saleData.deliveryDate || null,
      items: saleData.items,
      total: saleData.total,
      payment_term: saleData.paymentTermId,
      payment_term_label: saleData.paymentTermLabel,
      payment_method_id: saleData.paymentMethodId || null,
      payment_method_label: saleData.paymentMethodLabel || null,
      price_table_id: saleData.priceTableId || null,
      price_table_label: saleData.priceTableLabel || null,
      frete: saleData.frete || 'CIF',
      frete_label: saleData.frete_label,
      needs_approval: saleData.needsApproval ?? false,
      comissao_pct: saleData.comissaoPct ?? 0,
      notes: saleData.notes || null,
      seller_id: user && user.id,
      integration_status: saleData.foreign ? 'exportacao_pendente' : 'pendente',
      created_at: new Date().toISOString(),
    }
    try {
      await db.transaction('rw',db.sales_cache,db.quotes_cache,db.outbox,async()=>{
        if(item.source_quote_id){
          const sales=await db.sales_cache.toArray()
          if(sales.some(x=>x.source_quote_id===item.source_quote_id))throw Object.assign(Error('Cotação já possui pedido local'),{code:'23505'})
          const quote=await db.quotes_cache.get(item.source_quote_id)
          if(!quote||!['rascunho','enviada'].includes(quote.status))throw Error('Cotação não disponível localmente para conversão')
          await db.quotes_cache.update(quote.id,{status:'convertida',converted_at:item.created_at,_pending:true})
        }
        await db.sales_cache.put({...item,_pending:true})
        await db.outbox.add({entity:'sale',entity_id:item.id,op:'insert',payload:item,status:'pending',attempts:0,created_at:item.created_at})
      })
      setSales(prev=>[fromDB({...item,_pending:true}),...prev])
      processOutbox().catch(console.warn)
      return {error:null,pending:true,id:item.id}
    }catch(error){return {error}}
  }, [user])

  const resendSaleToUltra = useCallback(async (id) => {
    const sale = sales.find(s => s.id === id)
    if (!sale) return { error: new Error('Venda não encontrada.') }
    if(sale.pending||!navigator.onLine)return {error:Error('Aguarde a confirmação do pedido no servidor antes de reenviar ao Ultra.')}
    if (sale.integrationStatus === 'exportacao_pendente') return { error: new Error('Pedido internacional exige conferência fiscal antes do envio ao Ultra.') }
    if (sale.ultraOrderId) return { error: new Error(`Esta venda já possui pedido no Ultra (${sale.ultraOrderNumber || sale.ultraOrderId}).`) }

    const { error: markError } = await supabase
      .from('sales')
      .update({ integration_status: 'reenviando', ultra_error: null, ultra_response: null })
      .eq('id', id)
    if (markError) return { error: markError }

    setSales(prev => prev.map(s => s.id === id ? { ...s, integrationStatus: 'reenviando', ultraError: null } : s))

    try {
      const { data, error } = await supabase.functions.invoke('push-sales', { body: { saleIds: [id] } })
      if (error) throw error
      const result = Array.isArray(data?.results) ? data.results[0] : null
      if (result?.status === 'erro') throw new Error(result.error || 'A Ultra recusou o pedido.')

      const { data: updatedRow, error: refreshError } = await supabase
        .from('sales').select(SALE_COLUMNS).eq('id', id).maybeSingle()
      if (!refreshError && updatedRow) {
        await db.sales_cache.put(updatedRow)
        setSales(prev => prev.map(s => s.id === id ? fromDB(updatedRow) : s))
      }
      return { data, error: null }
    } catch (error) {
      await supabase.from('sales').update({ integration_status: 'erro', ultra_error: error?.message || String(error) }).eq('id', id)
      setSales(prev => prev.map(s => s.id === id ? { ...s, integrationStatus: 'erro', ultraError: error?.message || String(error) } : s))
      return { error }
    }
  }, [sales])

  const removeSale = useCallback(async (id) => {
    const { error } = await supabase.from('sales').delete().eq('id', id)
    if (!error) {
      setSales(prev => prev.filter(s => s.id !== id))
      await db.sales_cache.delete(id)
    }
    return { error }
  }, [])

  const getSalesByFarm = useCallback((farmId) => {
    return sales.filter(s => s.farmId === farmId).sort((a, b) => b.saleDate.localeCompare(a.saleDate))
  }, [sales])

  return { sales, loading, refreshing, addSale, resendSaleToUltra, removeSale, getSalesByFarm }
}
