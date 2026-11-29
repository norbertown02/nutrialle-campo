import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { IconArrowLeft, IconChartRadar, IconTrendingUp, IconScale } from '@tabler/icons-react'
import { useFarms } from '../lib/useFarms'
import { useChecklists } from '../lib/useChecklists'
import { CHECKLIST_TEMPLATES } from '../data/checklists'

const TABS = [
  { id: 'resumo',      label: 'Resumo',      Icon: IconChartRadar },
  { id: 'evolucao',    label: 'Evolução',     Icon: IconTrendingUp },
  { id: 'comparativo', label: 'Comparativo',  Icon: IconScale },
]

const MEDIA_NACIONAL_GERAL = 68
const MEDIAS_NACIONAIS = {
  leite:  { ordenha: 62, nutricao: 65, bezerras: 58, reproducao: 70, conforto: 55 },
  corte:  { pasto: 60, suplementacao: 58, sanidade: 72, ganho: 65, manejo: 55 },
  suinos: { sanidade: 70, ambiencia: 65, racao: 68, reproducao: 72, biosseguridade: 60 },
}
const CORES_ETAPAS = ['#F07D1A', '#5B97C8', '#5BAE4A', '#9B7FD4', '#E0A52E']

function notaCor(n)  { return n >= 80 ? 'var(--green)' : n >= 60 ? 'var(--amber)' : 'var(--red)' }
function notaBg(n)   { return n >= 80 ? 'var(--green-bg)' : n >= 60 ? 'var(--amber-bg)' : 'var(--red-bg)' }
function notaLabel(n){ return n >= 80 ? 'Ótimo' : n >= 60 ? 'Regular' : 'Atenção' }


// Native SVG charts keep this lazy screen independent of the chart-library bundle.
const SERIES_COLORS=['#F07D1A','#5B97C8','#8B8D91','#9B7FD4','#5BAE4A','#E0A52E']
function ScoreChart({data=[],series=[],kind='line',labelKey='data'}){
 const width=340,height=230,left=30,right=12,top=15,bottom=45,w=width-left-right,h=height-top-bottom
 const valid=v=>v!=null&&String(v).trim()!==''&&Number.isFinite(Number(v))
 const value=v=>Math.max(0,Math.min(100,Number(v)))
 const x=i=>left+(data.length<=1?w/2:i*w/(data.length-1))
 const y=v=>top+h*(1-value(v)/100)
 const short=v=>String(v??'').slice(0,12)
 const colors=series.map((s,i)=>s.color||SERIES_COLORS[i%SERIES_COLORS.length])
 const cx=width/2,cy=height/2-3,r=70
 const point=(i,v)=>{const a=-Math.PI/2+i*2*Math.PI/Math.max(1,data.length);return [cx+Math.cos(a)*r*value(v)/100,cy+Math.sin(a)*r*value(v)/100]}
 const poly=points=>points.map(p=>p.join(',')).join(' ')
 if(!data.length||!series.some(s=>data.some(d=>valid(d[s.key]))))return <p style={{padding:16,color:'var(--text-faint)'}}>Sem dados suficientes para o gráfico.</p>
 return <div style={{width:'100%',minWidth:0}}>
 <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label={kind==='radar'?'Radar de notas':kind==='bar'?'Comparativo de notas':'Evolução de notas'}>
 {kind==='radar'?<>
 {[25,50,75,100].map(n=><polygon key={n} points={poly(data.map((_,i)=>point(i,n)))} stroke="var(--line)" fill="none"/>)}
 {data.map((d,i)=>{const p=point(i,100),a=point(i,100);return <g key={i}><line x1={cx} y1={cy} x2={p[0]} y2={p[1]} stroke="var(--line)"/><text x={cx+(a[0]-cx)*1.22} y={cy+(a[1]-cy)*1.22} textAnchor="middle" dominantBaseline="middle" fontSize="9" fill="var(--text-dim)">{short(d[labelKey])}</text></g>})}
 {series.map((s,j)=>data.every(d=>valid(d[s.key]))?<polygon key={s.key} points={poly(data.map((d,i)=>point(i,d[s.key])))} stroke={colors[j]} fill={colors[j]} fillOpacity=".10" strokeWidth="1.8"/>:data.map((d,i)=>valid(d[s.key])?<circle key={s.key+i} cx={point(i,d[s.key])[0]} cy={point(i,d[s.key])[1]} r="3" fill={colors[j]}><title>{d[labelKey]} · {s.key}: {d[s.key]}</title></circle>:null))}
 </>:<>
 {[0,25,50,75,100].map(n=><g key={n}><line x1={left} x2={width-right} y1={y(n)} y2={y(n)} stroke="var(--line)" strokeDasharray="3 3"/><text x={left-5} y={y(n)+3} textAnchor="end" fontSize="9" fill="var(--text-faint)">{n}</text></g>)}
 {kind==='bar'?data.map((d,i)=>{const group=w/data.length,bw=Math.min(18,group/(series.length+1));return <g key={i}>{series.map((s,j)=>valid(d[s.key])?<rect key={s.key} x={left+i*group+(group-series.length*bw)/2+j*bw} y={y(d[s.key])} width={Math.max(1,bw-1)} height={top+h-y(d[s.key])} rx="2" fill={colors[j]}><title>{d[labelKey]} · {s.key}: {d[s.key]}</title></rect>:null)}<text x={left+(i+.5)*group} y={height-bottom+13} fontSize="8" textAnchor="middle" fill="var(--text-faint)">{short(d[labelKey])}</text></g>}):<>
 {series.map((s,j)=><g key={s.key}>{data.map((d,i)=>i>0&&valid(d[s.key])&&valid(data[i-1][s.key])?<line key={i} x1={x(i-1)} x2={x(i)} y1={y(data[i-1][s.key])} y2={y(d[s.key])} stroke={colors[j]} strokeWidth="2"/>:null)}{data.map((d,i)=>valid(d[s.key])?<circle key={i} cx={x(i)} cy={y(d[s.key])} r="3" fill={colors[j]}><title>{d[labelKey]} · {s.key}: {d[s.key]}</title></circle>:null)}</g>)}
 {data.map((d,i)=>(i===0||i===data.length-1||i%Math.max(1,Math.ceil(data.length/5))===0)?<text key={i} x={x(i)} y={height-bottom+15} textAnchor="middle" fontSize="9" fill="var(--text-faint)">{short(d[labelKey])}</text>:null)}
 </>}
 </>}
 </svg>
 <div style={{display:'flex',flexWrap:'wrap',gap:10,padding:'0 12px 10px',fontSize:11,color:'var(--text-dim)'}}>{series.map((s,i)=><span key={s.key} style={{display:'inline-flex',alignItems:'center',gap:4}}><i style={{display:'inline-block',width:8,height:8,borderRadius:2,background:colors[i]}}/>{s.key}</span>)}</div>
 </div>
}

export default function FazendaDados() {
  const navigate  = useNavigate()
  const { id }    = useParams()
  const { getFarm, farms, loading } = useFarms()
  const { getChecklistsByFarm, checklists } = useChecklists()
  const [tabAtiva, setTabAtiva] = useState('resumo')

  const fazenda = getFarm(id)
  if (!fazenda) return (
    <div className="content">
      <div className="empty"><p>{loading?'Carregando dados da fazenda…':'Fazenda não encontrada.'}</p></div>
    </div>
  )

  // Checklists em ordem cronológica crescente
  const checks = getChecklistsByFarm(id).filter(c=>c.segment===fazenda.segment).slice().reverse()
  const template    = CHECKLIST_TEMPLATES[fazenda.segment] || []
  const ultimoCheck = checks[checks.length - 1] || null
  const notaGeral   = ultimoCheck?.overallScore ?? null
  const stageScores = ultimoCheck?.stageScores ?? {}
  const mediaNac    = MEDIAS_NACIONAIS[fazenda.segment] || {}

  // Média da região
  const outrasChecks = checklists.filter(c => {
    const f = farms.find(x => x.id === c.farmId)
    return f && f.id !== id && f.region === fazenda.region && f.segment === fazenda.segment
  })
  const porFazenda = {}
  outrasChecks.forEach(c => {
    if (!porFazenda[c.farmId] || c.appliedAt > porFazenda[c.farmId].appliedAt) porFazenda[c.farmId] = c
  })
  const ultimasReg = Object.values(porFazenda)
  const mediaRegGeral = ultimasReg.length
    ? Math.round(ultimasReg.reduce((a, c) => a + (c.overallScore || 0), 0) / ultimasReg.length)
    : null
  const mediaRegEtapas = {}
  if (ultimasReg.length) {
    template.forEach(s => {
      const vals = ultimasReg.map(c => c.stageScores?.[s.stage]).filter(v => v != null)
      if (vals.length) mediaRegEtapas[s.stage] = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length)
    })
  }

  // Dados radar
  const radarData = template.map(s => {
    const obj = { etapa: s.title.split(' ')[0], Fazenda: stageScores[s.stage] ?? null, Nacional: mediaNac[s.stage] ?? null }
    if (mediaRegGeral !== null) obj['Região'] = mediaRegEtapas[s.stage] ?? null
    return obj
  })

  // Evolução geral
  const evolGeral = checks.map(c => {
    const obj = { data: new Date(c.appliedAt).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }), Fazenda: c.overallScore }
    if (mediaRegGeral !== null) obj['Região'] = mediaRegGeral
    obj['Nacional'] = MEDIA_NACIONAL_GERAL
    return obj
  })

  // Evolução por etapa
  const evolEtapas = checks.map(c => {
    const obj = { data: new Date(c.appliedAt).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }) }
    template.forEach(s => { obj[s.title.split(' ')[0]] = c.stageScores?.[s.stage] ?? null })
    return obj
  })

  // Comparativo barras
  const comparativo = template.map(s => {
    const obj = { etapa: s.title.split(' ')[0], Fazenda: stageScores[s.stage] ?? null, Nacional: mediaNac[s.stage] ?? null }
    if (mediaRegGeral !== null) obj['Região'] = mediaRegEtapas[s.stage] ?? null
    return obj
  })

  const segLabel = fazenda.segment === 'suinos' ? 'Suínos'
    : fazenda.segment?.charAt(0).toUpperCase() + fazenda.segment?.slice(1)

  return (
    <div className="content">

      {/* Voltar */}
      <button
        onClick={() => navigate(-1)}
        style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: 'none', color: 'var(--orange)', fontSize: 14, cursor: 'pointer', marginBottom: 16, padding: 0 }}
      >
        <IconArrowLeft size={16} /> Voltar
      </button>

      {/* Header fazenda */}
      <div className="page-head" style={{ marginBottom: 16 }}>
        <div className="eyebrow">{fazenda.region || fazenda.city} · {segLabel}</div>
        <h2>{fazenda.name}</h2>
        <p>{fazenda.owner} · {fazenda.herdSize || '—'} animais · {checks.length} visita{checks.length !== 1 ? 's' : ''}</p>
      </div>

      {/* Nota geral */}
      {notaGeral !== null ? (
        <div style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 14, padding: 16, marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div style={{ background: notaBg(notaGeral), borderRadius: 14, width: 72, height: 72, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <span style={{ fontSize: 30, fontWeight: 700, color: notaCor(notaGeral), lineHeight: 1 }}>{notaGeral}</span>
              <span style={{ fontSize: 11, color: notaCor(notaGeral), marginTop: 2 }}>{notaLabel(notaGeral)}</span>
            </div>
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 6 }}>
                Nota geral · {new Date(ultimoCheck.appliedAt).toLocaleDateString('pt-BR')}
              </div>
              {mediaRegGeral !== null && (
                <div style={{ fontSize: 12, color: notaGeral >= mediaRegGeral ? 'var(--green)' : 'var(--red)', marginBottom: 3 }}>
                  {notaGeral >= mediaRegGeral ? '▲' : '▼'} {Math.abs(notaGeral - mediaRegGeral)} vs região ({mediaRegGeral})
                </div>
              )}
              <div style={{ fontSize: 12, color: notaGeral >= MEDIA_NACIONAL_GERAL ? 'var(--green)' : 'var(--red)' }}>
                {notaGeral >= MEDIA_NACIONAL_GERAL ? '▲' : '▼'} {Math.abs(notaGeral - MEDIA_NACIONAL_GERAL)} vs nacional ({MEDIA_NACIONAL_GERAL})
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 14, padding: 20, textAlign: 'center', color: 'var(--text-faint)', fontSize: 14, marginBottom: 16 }}>
          Nenhum checklist aplicado ainda nesta fazenda.
        </div>
      )}

      {/* Tabs */}
      {checks.length > 0 && (
        <>
          <div style={{ display: 'flex', background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--line)', overflow: 'hidden', marginBottom: 20 }}>
            {TABS.map(({ id: tid, label }) => (
              <button key={tid} onClick={() => setTabAtiva(tid)} style={{
                flex: 1, padding: '10px 0', border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 500,
                background: tabAtiva === tid ? 'var(--orange)' : 'transparent',
                color: tabAtiva === tid ? '#fff' : 'var(--text-dim)',
                transition: 'background 0.2s',
              }}>{label}</button>
            ))}
          </div>

          {/* ── RESUMO ── */}
          {tabAtiva === 'resumo' && (
            <>
              <div className="section-label">Notas por etapa</div>
              <div style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 14, overflow: 'hidden', marginBottom: 20 }}>
                {template.map((s, i) => {
                  const nota = stageScores[s.stage] ?? null
                  const reg  = mediaRegEtapas[s.stage] ?? null
                  const nac  = mediaNac[s.stage] ?? null
                  return (
                    <div key={s.stage} style={{ padding: '12px 16px', borderBottom: i < template.length - 1 ? '1px solid var(--line-soft)' : 'none' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <span style={{ fontSize: 13, color: 'var(--text)' }}>{s.title}</span>
                        <span style={{ fontSize: 15, fontWeight: 700, color: nota != null ? notaCor(nota) : 'var(--text-faint)' }}>{nota ?? '—'}</span>
                      </div>
                      <div style={{ background: 'var(--surface-3)', borderRadius: 4, height: 5, overflow: 'hidden', marginBottom: 5 }}>
                        {nota != null && <div style={{ width: `${nota}%`, height: '100%', background: notaCor(nota), borderRadius: 4 }} />}
                      </div>
                      <div style={{ display: 'flex', gap: 14 }}>
                        {reg != null && <span style={{ fontSize: 11, color: 'var(--text-faint)' }}>Região: <span style={{ color: 'var(--silver-dim)' }}>{reg}</span></span>}
                        {nac != null && <span style={{ fontSize: 11, color: 'var(--text-faint)' }}>Nacional: <span style={{ color: 'var(--silver-dim)' }}>{nac}</span></span>}
                      </div>
                    </div>
                  )
                })}
              </div>

              <div className="section-label">Visão radar</div>
              <div style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 14, padding: '14px 0 4px' }}>
                <div style={{ display: 'flex', gap: 14, paddingLeft: 16, marginBottom: 4, flexWrap: 'wrap' }}>
                  {[['var(--orange)', 'Fazenda'], mediaRegGeral !== null && ['var(--blue)', 'Região'], ['var(--text-faint)', 'Nacional']].filter(Boolean).map(([cor, label]) => (
                    <span key={label} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--text-dim)' }}>
                      <span style={{ width: 8, height: 8, borderRadius: 2, background: cor, display: 'inline-block' }} />{label}
                    </span>
                  ))}
                </div>
                <ScoreChart kind="radar" data={radarData} labelKey="etapa" series={[{key:'Fazenda'},...(mediaRegGeral!==null?[{key:'Região',color:'#5B97C8'}]:[]),{key:'Nacional',color:'#8B8D91'}]}/>
              </div>
            </>
          )}

          {/* ── EVOLUÇÃO ── */}
          {tabAtiva === 'evolucao' && (
            <>
              <div className="section-label">Nota geral — evolução</div>
              {checks.length < 2 ? (
                <div style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 14, padding: 20, textAlign: 'center', color: 'var(--text-faint)', fontSize: 13 }}>
                  Necessário pelo menos 2 visitas para ver a evolução.
                </div>
              ) : (
                <div style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 14, padding: '16px 8px 8px', marginBottom: 20 }}>
                  <ScoreChart data={evolGeral} series={[{key:'Fazenda'},...(mediaRegGeral!==null?[{key:'Região',color:'#5B97C8'}]:[]),{key:'Nacional',color:'#8B8D91'}]}/>
                </div>
              )}

              {checks.length >= 2 && (
                <>
                  <div className="section-label">Evolução por etapa</div>
                  <div style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 14, padding: '16px 8px 8px' }}>
                    <ScoreChart data={evolEtapas} series={template.map((s,i)=>({key:s.title.split(' ')[0],color:CORES_ETAPAS[i%CORES_ETAPAS.length]}))}/>
                  </div>
                </>
              )}
            </>
          )}

          {/* ── COMPARATIVO ── */}
          {tabAtiva === 'comparativo' && (
            <>
              <div className="section-label">Fazenda vs médias — por etapa</div>
              <div style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 14, padding: '16px 8px 8px', marginBottom: 20 }}>
                <ScoreChart kind="bar" data={comparativo} labelKey="etapa" series={[{key:'Fazenda'},...(mediaRegGeral!==null?[{key:'Região',color:'#5B97C8'}]:[]),{key:'Nacional',color:'#8B8D91'}]}/>
              </div>

              <div className="section-label">Detalhe por etapa</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                {template.map(s => {
                  const nota = stageScores[s.stage] ?? null
                  const reg  = mediaRegEtapas[s.stage] ?? null
                  const nac  = mediaNac[s.stage] ?? null
                  const dReg = nota != null && reg != null ? nota - reg : null
                  const dNac = nota != null && nac != null ? nota - nac : null
                  return (
                    <div key={s.stage} style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12, padding: 12 }}>
                      <div style={{ fontSize: 11, color: 'var(--text-faint)', marginBottom: 4 }}>{s.title}</div>
                      <div style={{ fontSize: 24, fontWeight: 700, color: nota != null ? notaCor(nota) : 'var(--text-faint)', marginBottom: 6, lineHeight: 1 }}>
                        {nota ?? '—'}
                      </div>
                      {dReg !== null && (
                        <div style={{ fontSize: 11, color: dReg >= 0 ? 'var(--green)' : 'var(--red)', marginBottom: 2 }}>
                          {dReg >= 0 ? '▲' : '▼'} {Math.abs(dReg)} vs região
                        </div>
                      )}
                      {dNac !== null && (
                        <div style={{ fontSize: 11, color: dNac >= 0 ? 'var(--green)' : 'var(--red)' }}>
                          {dNac >= 0 ? '▲' : '▼'} {Math.abs(dNac)} vs nacional
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
