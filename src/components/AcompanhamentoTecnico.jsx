import {useEffect,useState} from 'react'
import {supabase} from '../lib/supabase'
import {CAMPOS_TECNICOS,mesReferencia,dadosAlterados,ultimoIndicador} from '../lib/acompanhamentoTecnico'
async function request(payload){
 const {data,error}=await supabase.functions.invoke('campo-acompanhamento-tecnico',{body:payload})
 if(error){let message=error.message;try{const body=await error.context?.json();if(body?.error)message=body.error}catch{}throw Error(message)}
 if(data?.error)throw Error(data.error)
 return data
}
const monthLabel=p=>p?p.slice(5,7)+'/'+p.slice(0,4):'—'
export default function AcompanhamentoTecnico({farmId,segment,checklists=[],visits=[]}){
 const fields=CAMPOS_TECNICOS[segment]||[]
 const [records,setRecords]=useState(null),[period,setPeriod]=useState(mesReferencia),[values,setValues]=useState({}),[busy,setBusy]=useState(false),[editing,setEditing]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[rev,setRev]=useState(0)
 useEffect(()=>{let active=true;if(!fields.length)return;setRecords(null);setError('');request({action:'list',farm_id:farmId}).then(data=>{if(active)setRecords(data.records||[])}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[farmId,segment,rev])
 const existing=records?.find(r=>r.periodo?.slice(0,7)===period)
 const check=[...checklists].filter(c=>c.segment===segment).sort((a,b)=>String(b.appliedAt||b.applied_at||'').localeCompare(String(a.appliedAt||a.applied_at||'')))[0]
 const lastVisit=[...visits].filter(v=>!v.pending).sort((a,b)=>String(b.visitDate||'').localeCompare(String(a.visitDate||'')))[0]
 function editMonth(month){setPeriod(month);setValues(records?.find(r=>r.periodo?.slice(0,7)===month)?.dados||{});setNotice('');setError('')}
 async function save(e){e.preventDefault();if(busy||!records)return;setError('');setNotice('');setBusy(true);try{const patch=dadosAlterados(fields,values,existing?.dados);if(!Object.keys(patch).length){setError('Nenhum indicador novo ou alterado.');return}const result=await request({action:'save',farm_id:farmId,periodo:period,dados:patch,expected_updated_at:existing?.updated_at??null});setRecords(old=>[result.record,...old.filter(r=>r.id!==result.record.id)]);setEditing(false);setNotice('Indicadores atualizados na mesma base do Conecta.')}catch(e){setError(e.message)}finally{setBusy(false)}}
 if(!fields.length)return null
 return <section style={{display:'grid',gap:10,borderBottom:'1px solid var(--line)',paddingBottom:14}}>
 <strong>Acompanhamento produtivo · {segment==='leite'?'Leite':segment==='corte'?'Corte':'Suínos'}</strong>
 <small>Última visita: {lastVisit?.visitDate||'Sem registro'} · Checklist: {check?.appliedAt||check?.applied_at||'Sem registro'}</small>
 <p style={{fontSize:13,color:'var(--text-dim)'}}>Consulte a última informação de cada indicador e atualize somente o que foi medido. O cliente verá os dados na sua área de acompanhamento.</p>
 {error&&<p role="alert" style={{color:'var(--red)',fontSize:13}}>{error}</p>}{notice&&<p role="status" style={{color:'var(--green)',fontSize:13}}>{notice}</p>}
 {records===null?<button type="button" className="btn btn-ghost" onClick={()=>setRev(v=>v+1)}>{error?'Tentar novamente':'Carregando indicadores…'}</button>:<>
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))',gap:8}}>{fields.map(f=>{const last=ultimoIndicador(records,f.key,segment);return <div key={f.key} style={{border:'1px solid var(--line)',borderRadius:8,padding:10}}><small>{f.label}</small><div style={{fontSize:18,fontWeight:700}}>{last?last.value.toLocaleString('pt-BR',{maximumFractionDigits:2})+' '+f.unit:'Não informado'}</div><small>Referência: {monthLabel(last?.period)}</small></div>})}</div>
 {segment==='corte'&&<small>Informe dados da propriedade, não de um lote isolado. GMD em g/dia: 0,850 kg/dia = 850 g/dia. Não utilize GMD alvo como medição.</small>}
 {!editing?<button type="button" className="btn btn-primary" onClick={()=>{editMonth(period);setEditing(true)}}>Atualizar indicadores</button>:<form onSubmit={save} style={{display:'grid',gap:10}}>
 <label>Mês de referência<input type="month" required max={mesReferencia()} value={period} onChange={e=>editMonth(e.target.value)} disabled={busy}/></label>
 {existing&&<small>Registro já existente: {monthLabel(period)} · Última origem: {existing.origem==='especialista'?'Equipe técnica':existing.origem==='cliente'?'Cliente':'Não informada'}</small>}
 {fields.map(f=><label key={f.key}>{f.label} ({f.unit})<input type="number" step={['numeroAnimais','vacasLactacao'].includes(f.key)?'1':'0.01'} min="0" value={values[f.key]??''} onChange={e=>setValues(old=>({...old,[f.key]:e.target.value}))} placeholder="Não informado" disabled={busy}/></label>)}
 <small>Campos vazios não apagam dados anteriores. Para corrigir um valor, informe o novo valor.</small>
 <button type="submit" className="btn btn-primary" disabled={busy}>{busy?'Salvando…':'Salvar no Conecta'}</button><button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>{setEditing(false);setError('')}}>Cancelar</button><button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>{setEditing(false);setRev(v=>v+1)}}>Recarregar dados</button>
 </form>}
 </>}
 </section>
}
