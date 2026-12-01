import { useState } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import {
  IconArrowLeft, IconCheck, IconMoodSmile,
  IconMinus, IconMoodSad, IconCalendar
} from '@tabler/icons-react'
import { useFarms } from '../lib/useFarms'
import { useVisits } from '../lib/useVisits'
import { useAppointments } from '../lib/useAppointments'
import { hojeLocal } from '../lib/agendaUtils'
import { VISIT_PURPOSES, VISIT_REASONS, visitReasonLabel, visitPurposeLabel } from '../data/visitReasons'

function todayISO() {
  return hojeLocal()
}

function addDays(isoDate, days) {
  const d = new Date(isoDate + 'T12:00:00')
  d.setDate(d.getDate() + days)
  return d.toISOString().split('T')[0]
}

const OUTCOMES = [
  { id: 'positiva', label: 'Positiva', desc: 'Bom alinhamento, chance de negocio', Icon: IconMoodSmile, color: 'var(--green)',      bg: 'var(--green-bg)'   },
  { id: 'neutra',   label: 'Neutra',   desc: 'Conversa boa, sem definicao',        Icon: IconMinus,     color: 'var(--silver-dim)', bg: 'var(--surface-2)'  },
  { id: 'negativa', label: 'Negativa', desc: 'Sem interesse no momento',           Icon: IconMoodSad,   color: 'var(--red)',        bg: 'var(--red-bg)'     },
]

export default function NovaVisita() {
  const {id}=useParams()
  const navigate=useNavigate()
  const visitsHook=useVisits()
  const visit=id?visitsHook.visits.find(v=>v.id===id):null
  if(id&&(!visit||visit.pending))return <div className="content"><button className="btn btn-ghost" onClick={()=>navigate(-1)}>Voltar</button><p>{visitsHook.loading?'Carregando visita…':visit?.pending?'Aguarde a sincronização para editar.':'Visita não encontrada na sua carteira.'}</p></div>
  return <VisitaForm key={id||'nova'} initialVisit={visit} visitsHook={visitsHook}/>
}

function VisitaForm({initialVisit,visitsHook}) {
  const editing=!!initialVisit
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { farms, getFarm } = useFarms()
  const { addVisit, updateVisit } = visitsHook
  const { addAppointment, markAsDone } = useAppointments()

  const compromissoOrigem = editing ? null : searchParams.get('appointment')
  const preselectedFarmId = initialVisit?.farmId || searchParams.get('farm')
  const preselectedFarm   = preselectedFarmId ? getFarm(preselectedFarmId) : null

  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [farmId,        setFarmId]        = useState(preselectedFarmId || '')
  const [visitDate,     setVisitDate]     = useState(initialVisit?.visitDate || todayISO())
  const [outcome,       setOutcome]       = useState(initialVisit?.outcome || '')
  const [notes,         setNotes]         = useState(initialVisit?.notes || '')
  const [visitPurpose, setVisitPurpose] = useState(initialVisit?.visitPurpose || '')
  const [outcomeReasons, setOutcomeReasons] = useState(initialVisit?.outcomeReasons || [])
  const [relatedProductId, setRelatedProductId] = useState(initialVisit?.relatedProductId || '')
  const [nextVisitDate, setNextVisitDate] = useState(editing ? initialVisit.nextVisitDate || '' : addDays(todayISO(), 15))

  const selectedFarm = farmId ? getFarm(farmId) : preselectedFarm
  const isValid = farmId && OUTCOMES.some(o=>o.id===outcome) && visitDate && (visitPurpose || (editing&&!initialVisit.visitPurpose)) && (outcomeReasons.length>0 || (editing&&outcome===initialVisit.outcome&&!initialVisit.outcomeReasons?.length))
  const reasonOptions=[...(VISIT_REASONS[outcome]||[]),...outcomeReasons.filter(id=>!(VISIT_REASONS[outcome]||[]).some(([key])=>key===id)).map(id=>[id,visitReasonLabel(id)])]

  const handleSave = async () => {
    if (!isValid || saving) return
    setSaving(true)
    setSaveError('')
    try {

    if(editing){
      await updateVisit(initialVisit.id,{visitDate,outcome,notes,visitPurpose,outcomeReasons,relatedProductId,nextVisitDate})
      navigate('/clientes/'+encodeURIComponent(farmId))
      return
    }
    // Salva a visita
    await addVisit({ farmId, visitDate, outcome, notes: notes.trim(), visitPurpose, outcomeReasons, relatedProductId: relatedProductId || null, nextVisitDate: nextVisitDate || null })

    // Conclui o agendamento original somente depois da visita de fato registrada.
    if (compromissoOrigem) {
      try { await markAsDone(compromissoOrigem) }
      catch (erro) { console.warn('Visita salva, mas agendamento não foi concluído:', erro) }
    }

    // Cria compromisso automático para a próxima visita
    if (nextVisitDate) {
      await addAppointment({
        title: `Visita — ${selectedFarm?.name || ''}`,
        appointmentDate: nextVisitDate,
        appointmentTime: null,
        farmId,
        notes: 'Agendado automaticamente após visita.',
      })
    }

    navigate('/clientes/' + farmId)
    } catch (e) { setSaveError(e.message || 'Falha ao salvar visita') } finally { setSaving(false) }
  }

  return (
    <div className="content">
      {saveError && <div role="alert" style={{color:"var(--red)", padding:12}}>{saveError}</div>}
      <button
        onClick={() => navigate(-1)}
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-dim)', fontSize: 13, fontWeight: 500, display: 'flex', alignItems: 'center', gap: 4, padding: 0, marginBottom: 14, fontFamily: 'inherit' }}
      >
        <IconArrowLeft size={16} /> Voltar
      </button>

      <div className="page-head">
        <div className="eyebrow">{editing?"Histórico de visitas":"Nova visita"}</div>
        <h2>{editing?"Editar visita":"Registrar visita"}</h2>
        <p>{selectedFarm ? selectedFarm.name : 'Escolha a fazenda visitada e como foi a conversa'}</p>
      </div>

      {!editing && !preselectedFarm && (
        <>
          <div className="section-label">Fazenda</div>
          {farms.length === 0 ? (
            <div className="hint" style={{ marginBottom: 18 }}>
              Você ainda não tem fazendas cadastradas. Volte para Clientes e cadastre primeiro.
            </div>
          ) : (
            <div style={{ marginBottom: 14 }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-dim)', marginBottom: 6, letterSpacing: 0.3 }}>
                Selecione a fazenda *
              </label>
              <select value={farmId} onChange={e => setFarmId(e.target.value)}>
                <option value="">Escolher...</option>
                {farms.map(f => (
                  <option key={f.id} value={f.id}>{f.name} — {f.city}</option>
                ))}
              </select>
            </div>
          )}
        </>
      )}

      <div className="section-label">Quando</div>
      <div style={{ marginBottom: 14 }}>
        <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-dim)', marginBottom: 6, letterSpacing: 0.3 }}>
          Data da visita *
        </label>
        <input type="date" value={visitDate} onChange={e => setVisitDate(e.target.value)} />
        {visitDate === todayISO() && (
          <div style={{ fontSize: 11, color: 'var(--text-faint)', marginTop: 4 }}>Hoje</div>
        )}
      </div>

      <div className="section-label">Como foi a visita *</div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginBottom: 14 }}>
        {OUTCOMES.map(o => {
          const isSelected = outcome === o.id
          const Icon = o.Icon
          return (
            <button key={o.id} type="button" onClick={() => { if(outcome!==o.id){setOutcome(o.id); setOutcomeReasons([])} }} style={{
              padding: '14px 8px', borderRadius: 12,
              border: '1px solid ' + (isSelected ? o.color : 'var(--line)'),
              background: isSelected ? o.bg : 'var(--surface-2)',
              color: isSelected ? o.color : 'var(--text-dim)',
              cursor: 'pointer', fontFamily: 'inherit',
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, transition: '0.15s'
            }}>
              <Icon size={26} />
              <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: 0.3 }}>{o.label}</span>
            </button>
          )
        })}
      </div>
      {outcome && (
        <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: -6, marginBottom: 14, textAlign: 'center' }}>
          {OUTCOMES.find(o => o.id === outcome)?.desc}
        </div>
      )}

      <div className="section-label">Objetivo principal da visita *</div>
      <div style={{marginBottom:16}}>
        <select value={visitPurpose} onChange={e=>setVisitPurpose(e.target.value)} aria-label="Objetivo principal da visita">
          <option value="">Selecione o objetivo...</option>
          {visitPurpose&&!VISIT_PURPOSES.some(([id])=>id===visitPurpose)&&<option value={visitPurpose}>{visitPurposeLabel(visitPurpose)}</option>}
          {VISIT_PURPOSES.map(([id,label])=><option key={id} value={id}>{label}</option>)}
        </select>
      </div>
      {outcome && <section style={{marginBottom:18}}>
        <div className="section-label">Motivos do resultado *</div>
        <p style={{fontSize:12,color:'var(--text-dim)',margin:'0 0 10px'}}>Selecione um ou mais motivos ({outcomeReasons.length} selecionados).</p>
        <div style={{display:'grid',gap:6}}>
          {reasonOptions.map(([id,label])=><label key={id} style={{display:'flex',alignItems:'center',gap:10,padding:'10px 12px',background:'var(--surface-2)',border:'1px solid var(--line)',borderRadius:9,fontSize:12,cursor:'pointer'}}>
            <input type="checkbox" style={{width:18,height:18,flexShrink:0}} checked={outcomeReasons.includes(id)} onChange={e=>setOutcomeReasons(prev=>e.target.checked?[...prev,id]:prev.filter(x=>x!==id))}/>
            <span>{label}</span>
          </label>)}
        </div>
      </section>}
      <div className="section-label">Produto relacionado (opcional)</div>
      <div style={{marginBottom:14}}>
        <input type="text" value={relatedProductId} onChange={e=>setRelatedProductId(e.target.value)} placeholder="Código ou nome do produto relacionado" aria-label="Produto relacionado"/>
      </div>
      <div className="section-label">Anotações</div>
      <div style={{ marginBottom: 14 }}>
        <textarea
          value={notes}
          onChange={e => setNotes(e.target.value)}
          placeholder="O que foi conversado? O que o produtor pediu? Algum detalhe importante?"
          style={{ minHeight: 100 }}
        />
      </div>

      <div className="section-label">Próxima visita</div>
      <div style={{ marginBottom: 14 }}>
        <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-dim)', marginBottom: 6, letterSpacing: 0.3 }}>
          Sugerimos retornar em
        </label>
        <input type="date" value={nextVisitDate} onChange={e => setNextVisitDate(e.target.value)} />
        <div style={{ fontSize: 11, color: 'var(--text-faint)', marginTop: 4 }}>
          {editing?'A correção da data não altera compromissos já existentes na Agenda. Se necessário, edite o compromisso separadamente.':'Será adicionada à sua agenda automaticamente.'}
        </div>
      </div>

      <button
        className="btn btn-primary"
        style={{ marginTop: 18, opacity: isValid ? 1 : 0.45, cursor: isValid ? 'pointer' : 'not-allowed' }}
        onClick={handleSave} disabled={saving || !isValid}
      >
        <IconCheck size={18} /> {saving?'Salvando…':editing?'Salvar alterações':'Salvar visita'}
      </button>
    </div>
  )
}
