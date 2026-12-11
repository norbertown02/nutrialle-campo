import { useState, useEffect, useCallback } from 'react'
import { supabase } from './supabase'
import {db} from './db'
import {processOutbox} from './syncEngine'

function fromDB(row) {
  if (!row) return null
  return {
    id:           row.id,
    farmId:       row.farm_id,
    segment:      row.segment,
    appliedAt:    row.applied_at,
    overallScore: row.overall_score,
    stageScores:  row.stage_scores,
    answers:      row.answers,
    createdAt:    row.created_at,
  }
}

export function useChecklists() {
  const [checklists, setChecklists] = useState([])

  useEffect(() => {
    async function load() {
      const local=await db.checklists_cache.toArray();setChecklists(local.map(fromDB));if(!navigator.onLine)return
      const { data, error } = await supabase
        .from('checklists')
        .select('*')
        .order('applied_at', { ascending: false })
      if(!error&&data){await db.transaction('rw',db.checklists_cache,db.outbox,async()=>{const pending=new Set((await db.outbox.where('entity').equals('checklist').toArray()).map(x=>x.entity_id));const current=await db.checklists_cache.toArray();const merged=[...current.filter(x=>pending.has(x.id)),...data.filter(x=>!pending.has(x.id))];await db.checklists_cache.clear();await db.checklists_cache.bulkPut(merged)});setChecklists((await db.checklists_cache.toArray()).map(fromDB))}
    }
    load().catch(console.warn)
  }, [])

  const addChecklist = useCallback(async (data) => {
    const item = {
      id:            'c' + crypto.randomUUID(),
      farm_id:       data.farmId,
      segment:       data.segment,
      applied_at:    data.appliedAt,
      overall_score: data.overallScore,
      stage_scores:  data.stageScores,
      answers:       data.answers,
    }
    await db.transaction('rw',db.checklists_cache,db.outbox,async()=>{await db.checklists_cache.put({...item,_pending:true});await db.outbox.add({entity:'checklist',entity_id:item.id,op:'upsert',payload:item,status:'pending',attempts:0,created_at:new Date().toISOString()})})
    setChecklists(prev=>[fromDB(item),...prev]);processOutbox().catch(console.warn)
  }, [])

  const removeChecklist = useCallback(async (id) => {
    const { error } = await supabase.from('checklists').delete().eq('id', id)
    if (!error) setChecklists(prev => prev.filter(c => c.id !== id))
  }, [])

  const getChecklistsByFarm = useCallback((farmId) => {
    return checklists
      .filter(c => c.farmId === farmId)
      .sort((a, b) => b.appliedAt.localeCompare(a.appliedAt))
  }, [checklists])

  return { checklists, addChecklist, removeChecklist, getChecklistsByFarm }
}
