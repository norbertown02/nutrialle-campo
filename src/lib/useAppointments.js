import { useState, useEffect, useCallback } from 'react'
import { useAuth } from './useAuth.jsx'
import { supabase } from './supabase'
import { db } from './db'
import { enqueue, onSyncChange } from './syncEngine'
import { logError } from './logError'

const fromDB = row => row ? ({ id: row.id, farmId: row.farm_id, title: row.title, appointmentDate: row.appointment_date, appointmentTime: row.appointment_time, city: row.city, notes: row.notes, status: row.status, doneAt: row.done_at, createdAt: row.created_at, kind: row.kind || 'visita', pending: !!row._pending }) : null

export function useAppointments() {
  const { user } = useAuth()
  const [appointments, setAppointments] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    if (!user?.id) { setAppointments([]); setLoading(false); return () => { active = false } }
    setLoading(true)
    const load = async () => {
      try {
      const local = await db.appointments_cache.where('seller_id').equals(user.id).toArray()
      if (active) {setAppointments(local.map(fromDB));setLoading(false)}
        if(!navigator.onLine)return
      const { data, error } = await supabase.from('appointments').select('*').eq('seller_id', user.id).order('appointment_date', {ascending:true})
      if (error) { logError('appointments_load', error); return }
      const pending = await db.outbox.where('entity').equals('appointment').toArray()
      const pendingIds = new Set(pending.map(x => x.entity_id))
      const preserved = local.filter(x => pendingIds.has(x.id))
      const merged = new Map(data.map(x => [x.id, {...x, _pending:false}]))
      for (const row of preserved) merged.set(row.id, row)
      if (!active) return
      await db.appointments_cache.bulkPut([...merged.values()])
      if (active) setAppointments([...merged.values()].map(fromDB))
      } finally {
        if (active) setLoading(false)
      }
    }
    load().catch(error => logError('appointments_load', error))
    const unsub = onSyncChange(() => { load().catch(console.warn) })
    const onFocus = () => load().catch(console.warn)
    window.addEventListener('focus', onFocus)
    return () => { active = false; unsub(); window.removeEventListener('focus', onFocus) }
  }, [user?.id])

  const addAppointment = useCallback(async (data) => {
    if (!user?.id) throw new Error('Entre novamente na conta para salvar.')
    const record = { id: 'a' + crypto.randomUUID(), farm_id: data.farmId || null, title: data.title, appointment_date: data.appointmentDate, appointment_time: data.appointmentTime || null, city: data.city || null, notes: data.notes || null, status: 'agendado', kind: data.kind || 'visita', seller_id: user.id, created_at: new Date().toISOString() }
    await db.appointments_cache.put({...record, _pending:true})
    setAppointments(prev => [fromDB({...record, _pending:true}), ...prev])
    await enqueue({entity:'appointment', entityId:record.id, op:'upsert', payload:record})
    return {id:record.id, pending:true}
  }, [user?.id])

  const removeAppointment = useCallback(async (id) => {
    const pending = await db.outbox.where('entity_id').equals(id).toArray()
    if (pending.length) throw new Error('Aguarde a sincronização antes de excluir este registro.')
    const { error } = await supabase.from('appointments').delete().eq('id', id).eq('seller_id', user.id)
    if (error) throw error
    await db.appointments_cache.delete(id)
    setAppointments(prev => prev.filter(x => x.id !== id))
  }, [user?.id])

  const markAsDone = useCallback(async (id) => {
    const doneAt = new Date().toISOString()
    const existing = await db.appointments_cache.get(id)
    if (!existing || existing.seller_id !== user?.id) throw new Error('Compromisso não encontrado para este usuário')
    await db.appointments_cache.update(id, { status:'realizado', done_at:doneAt, _pending:true })
    setAppointments(prev => prev.map(a => a.id === id ? {...a, status:'realizado', doneAt, pending:true} : a))
    await enqueue({ entity:'appointment', entityId:id, op:'update', payload:{status:'realizado',done_at:doneAt} })
  }, [user?.id])

  const updateAppointment = useCallback(async (id, changes) => {
    if (!user?.id) throw new Error('Faça login para editar o compromisso.')
    const allowed = {
      ...(Object.hasOwn(changes, 'title') ? { title: changes.title } : {}),
      ...(Object.hasOwn(changes, 'appointmentDate') ? { appointment_date: changes.appointmentDate } : {}),
      ...(Object.hasOwn(changes, 'appointmentTime') ? { appointment_time: changes.appointmentTime || null } : {}),
      ...(Object.hasOwn(changes, 'farmId') ? { farm_id: changes.farmId || null } : {}),
      ...(Object.hasOwn(changes, 'kind') ? { kind: changes.kind } : {}),
      ...(Object.hasOwn(changes, 'notes') ? { notes: changes.notes } : {}),
      ...(Object.hasOwn(changes, 'status') ? { status: changes.status } : {}),
    }
    const existing = await db.appointments_cache.get(id)
    if (!existing || existing.seller_id !== user.id) throw new Error('Compromisso não encontrado.')
    await db.appointments_cache.put({ ...existing, ...allowed, _pending: true })
    setAppointments(prev => prev.map(a => a.id === id
      ? fromDB({ ...existing, ...allowed, _pending: true }) : a))
    await enqueue({ entity: 'appointment', entityId: id, op: 'update', payload: allowed })
  }, [user?.id])

  const cancelAppointment = useCallback(async id =>
    updateAppointment(id, { status: 'cancelado' }), [updateAppointment])
  return { appointments, loading, addAppointment, updateAppointment, cancelAppointment, removeAppointment, markAsDone }
}
