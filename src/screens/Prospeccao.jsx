import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/useAuth.jsx'
import { useFarms } from '../lib/useFarms'
import { db } from '../lib/db'
import { IconPlus, IconFileText, IconClock, IconCloudUpload } from '@tabler/icons-react'

const STATUS_CFG = {
  rascunho:   { label: 'Rascunho',   color: 'var(--text-faint)', bg: 'var(--surface-2)' },
  enviada:    { label: 'Enviada',    color: 'var(--amber)',      bg: 'var(--amber-bg)'   },
  convertida: { label: 'Convertida', color: 'var(--green)',      bg: 'var(--green-bg)'   },
  cancelada:  { label: 'Cancelada',  color: 'var(--red)',        bg: 'var(--red-bg)'     },
}

function fmt(n) { return Number(n||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}) }
function fmtK(n) { if(n>=1000000) return `R$ ${(n/1000000).toFixed(1)}M`; if(n>=1000) return `R$ ${(n/1000).toFixed(1)}k`; return `R$ ${fmt(n)}` }

export default function Prospeccao() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { farms } = useFarms()
  const [quotes, setQuotes] = useState([])
  const [loading, setLoading] = useState(true)
  const [filtro, setFiltro] = useState('todos')

  useEffect(() => { if(user?.id) carregar() }, [user])

  async function carregar() {
    setQuotes((await db.quotes_cache.toArray()).filter(q=>q.seller_id===user.id));setLoading(false)
    if(!navigator.onLine)return
    const { data, error } = await supabase
      .from('quotes')
      .select('*')
      .eq('seller_id', user.id)
      .order('created_at', {ascending: false})

    if (!error && data) {
      // Mantém visíveis cotações criadas/editadas offline que ainda não
      // confirmaram no servidor, igual fazemos com fazendas.
      const pendentes = await db.outbox.where('entity').equals('quote').toArray()
      const idsPendentes = new Set(pendentes.map(p => p.entity_id))
      const cacheAtual = await db.quotes_cache.toArray()
      const somenteLocais = cacheAtual.filter(q => q.seller_id===user.id && idsPendentes.has(q.id))

      const merged = [...somenteLocais.map(q=>({...q,_pending:true})),...data.filter(d=>!idsPendentes.has(d.id))]
      await db.transaction('rw',db.quotes_cache,async()=>{await db.quotes_cache.bulkPut(merged)})
      setQuotes(merged)
    } else {
      const cached = await db.quotes_cache.toArray()
      setQuotes(cached.filter(q => q.seller_id === user.id))
    }
    setLoading(false)
  }

  const filtrados = filtro === 'todos' ? quotes : quotes.filter(q => q.status === filtro)

  const totais = {
    rascunho:   quotes.filter(q => q.status === 'rascunho').length,
    enviada:    quotes.filter(q => q.status === 'enviada').length,
    convertida: quotes.filter(q => q.status === 'convertida').length,
    cancelada:  quotes.filter(q => q.status === 'cancelada').length,
  }

  return (
    <div className="screen-content">
      <div style={{padding:'16px 16px 0'}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:16}}>
          <div>
            <div style={{fontSize:18,fontWeight:700}}>Cotações</div>
            <div style={{fontSize:12,color:'var(--text-faint)'}}>{quotes.length} cotações no total</div>
          </div>
          <button className="btn btn-primary" style={{fontSize:13,padding:'7px 14px'}} onClick={() => navigate('/prospeccao/nova')}>
            <IconPlus size={14}/> Nova Cotação
          </button>
        </div>

        {/* KPIs filtro */}
        <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:8,marginBottom:16}}>
          {Object.entries(totais).map(([status, count]) => {
            const cfg = STATUS_CFG[status]
            return (
              <div key={status}
                onClick={() => setFiltro(filtro === status ? 'todos' : status)}
                style={{
                  background: filtro===status ? cfg.bg : 'var(--surface-2)',
                  border: `1px solid ${filtro===status ? cfg.color : 'var(--line)'}`,
                  borderRadius:10, padding:'10px 8px', textAlign:'center', cursor:'pointer'
                }}>
                <div style={{fontSize:20,fontWeight:700,color:cfg.color}}>{count}</div>
                <div style={{fontSize:10,color:'var(--text-faint)'}}>{cfg.label}</div>
              </div>
            )
          })}
        </div>
      </div>

      {loading ? (
        <div style={{textAlign:'center',padding:40,color:'var(--text-faint)'}}>Carregando...</div>
      ) : filtrados.length === 0 ? (
        <div style={{textAlign:'center',padding:40,color:'var(--text-faint)'}}>
          <IconFileText size={36} style={{marginBottom:12,opacity:.3}}/>
          <div style={{marginBottom:8}}>Nenhuma cotação encontrada</div>
          <button className="btn btn-primary btn-sm" onClick={() => navigate('/prospeccao/nova')}>
            Criar primeira cotação
          </button>
        </div>
      ) : (
        <div style={{padding:'0 16px 100px'}}>
          {filtrados.map(q => {
            const farm = farms.find(f => f.id === q.farm_id)
            const cfg = STATUS_CFG[q.status] || STATUS_CFG.rascunho
            const valido = q.valid_until && new Date(q.valid_until) >= new Date()
            return (
              <div key={q.id}
                onClick={() => navigate(`/prospeccao/${q.id}`)}
                style={{background:'var(--surface-1)',border:'1px solid var(--line)',borderRadius:12,padding:14,marginBottom:10,cursor:'pointer'}}>
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',marginBottom:8}}>
                  <div style={{flex:1}}>
                    <div style={{fontWeight:600,fontSize:14}}>{farm?.name || '—'}</div>
                    <div style={{fontSize:11,color:'var(--text-faint)',marginTop:2,textTransform:'capitalize'}}>
                      {farm?.segment} · {farm?.prospect ? 'Prospecto' : 'Cliente ativo'}
                    </div>
                  </div>
                  <div style={{display:'flex',flexDirection:'column',alignItems:'flex-end',gap:4,flexShrink:0}}>
                    {q._pending && (
                      <span style={{background:'var(--amber-bg)',color:'var(--amber)',borderRadius:20,padding:'2px 8px',fontSize:10,fontWeight:600,display:'flex',alignItems:'center',gap:3}}>
                        <IconCloudUpload size={10}/> sincronizando
                      </span>
                    )}
                    <span style={{background:cfg.bg,color:cfg.color,borderRadius:20,padding:'3px 10px',fontSize:11,fontWeight:600}}>
                      {cfg.label}
                    </span>
                    {q.needs_approval && (
                      <span style={{background:'var(--red-bg)',color:'var(--red)',borderRadius:20,padding:'2px 8px',fontSize:10,fontWeight:600}}>
                        Precisa aprovação
                      </span>
                    )}
                  </div>
                </div>
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
                  <div>
                    <div style={{fontSize:16,fontWeight:700,color:'var(--orange)'}}>{fmtK(q.total)}</div>
                    <div style={{fontSize:11,color:'var(--text-faint)'}}>{q.payment_term_label || '—'}</div>
                  </div>
                  <div style={{textAlign:'right'}}>
                    {q.valid_until && (
                      <div style={{fontSize:11,color: valido ? 'var(--text-faint)' : 'var(--red)',display:'flex',alignItems:'center',gap:3,justifyContent:'flex-end'}}>
                        <IconClock size={11}/>
                        {valido
                          ? `válida até ${new Date(q.valid_until+'T12:00:00').toLocaleDateString('pt-BR',{day:'2-digit',month:'short'})}`
                          : 'Expirada'}
                      </div>
                    )}
                    <div style={{fontSize:11,color:'var(--text-faint)',marginTop:2}}>
                      {new Date(q.created_at).toLocaleDateString('pt-BR',{day:'2-digit',month:'short'})}
                    </div>
                  </div>
                </div>
                {q.notes && (
                  <div style={{fontSize:11,color:'var(--text-dim)',marginTop:8,borderTop:'1px solid var(--line)',paddingTop:6}}>
                    {q.notes}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
