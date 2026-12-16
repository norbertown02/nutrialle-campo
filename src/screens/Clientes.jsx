import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  IconSearch, IconUserPlus, IconMapPin,
  IconUsersGroup, IconCheck, IconClock, IconCloudUpload, IconLoader2, IconAlertTriangle
} from '@tabler/icons-react'
import { useFarms } from '../lib/useFarms'
import { matchesFarmSearch } from '../lib/farmSearch'
import { useConfig } from '../lib/useConfig'

const SEGMENT_TABS = [
  { id: 'todos', label: 'Todos' },
  { id: 'loja', label: 'Lojas' },
  { id: 'assistidas', label: 'Via lojas' },
  { id: 'leite', label: 'Leite' },
  { id: 'corte', label: 'Corte' },
  { id: 'suinos', label: 'Suínos' },
]

function initials(name) {
  return (name || '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0])
    .join('')
    .toUpperCase()
}

function LoadingClients() {
  return (
    <div style={{ padding: '38px 20px', textAlign: 'center', color: 'var(--text-dim)' }}>
      <IconLoader2 size={28} style={{ animation: 'spin 0.8s linear infinite', color: 'var(--orange)', marginBottom: 10 }} />
      <div style={{ fontWeight: 600, fontSize: 14 }}>Carregando clientes...</div>
      <div style={{ fontSize: 11, color: 'var(--text-faint)', marginTop: 4 }}>Buscando sua carteira atualizada</div>
    </div>
  )
}

export default function Clientes() {
  const { farms: allFarms, loading, refreshing, refresh } = useFarms()
  const farms = allFarms.filter(f => !f.unavailable)
  const { SEGMENTS, SEGMENT_COLORS } = useConfig()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [segment, setSegment] = useState('todos')

  let filtered = farms
  if (segment === 'assistidas') filtered = filtered.filter(f => Boolean(f.parentStoreId))
  else if (segment !== 'todos') filtered = filtered.filter(f => f.segment === segment)
  if (search.trim()) {
    filtered = filtered.filter(f => matchesFarmSearch(f, search, farms.find(loja => loja.id === f.parentStoreId)?.name))
  }

  const isEmpty = !loading && farms.length === 0
  const numLojas = farms.filter(f => f.segment === 'loja').length
  const numAssistidas = farms.filter(f => f.parentStoreId).length
  const clientesDocumentoInvalido = farms.filter(f => f.ultraSyncStatus === 'documento_invalido').length

  return (
    <div className="content">
      <div className="page-head">
        <div className="eyebrow">Sua carteira</div>
        <h2>Clientes</h2>
        <p>
          {loading
            ? 'Carregando sua carteira...'
            : isEmpty
              ? 'Cadastre seu primeiro cliente para começar'
              : `${farms.length} cadastros · ${numLojas} ${numLojas === 1 ? 'loja' : 'lojas'} · ${numAssistidas} ${numAssistidas === 1 ? 'fazenda assistida' : 'fazendas assistidas'}${refreshing ? ' · atualizando...' : ''}`}
        </p>
        <button type="button" className="btn btn-ghost" disabled={refreshing} onClick={refresh} style={{marginTop:8}}>{refreshing ? 'Atualizando carteira...' : 'Atualizar carteira'}</button>
      </div>

      {!loading && clientesDocumentoInvalido > 0 && (
        <div role="alert" style={{
          display: 'flex', gap: 10, alignItems: 'flex-start',
          border: '1px solid var(--red)', background: 'var(--red-bg)',
          borderRadius: 12, padding: '12px 14px', marginBottom: 14,
          color: 'var(--red)', fontSize: 12, lineHeight: 1.5
        }}>
          <IconAlertTriangle size={19} style={{ flexShrink: 0 }} />
          <span><strong>{clientesDocumentoInvalido} {clientesDocumentoInvalido === 1 ? 'cliente precisa' : 'clientes precisam'} corrigir o CPF/CNPJ.</strong> Toque no cadastro sinalizado para corrigir o documento e liberar o envio à Ultra.</span>
        </div>
      )}

      {loading ? (
        <LoadingClients />
      ) : isEmpty ? (
        <div style={{
          background: 'var(--surface)',
          border: '2px dashed var(--line)',
          borderRadius: 16,
          padding: '40px 24px',
          textAlign: 'center',
          marginTop: 8
        }}>
          <div style={{
            width: 72, height: 72, borderRadius: 20,
            background: 'rgba(240,125,26,0.13)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: 'var(--orange)', margin: '0 auto 16px'
          }}>
            <IconUsersGroup size={36} />
          </div>
          <h3 style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: 22, fontWeight: 600, marginBottom: 6 }}>
            Sua carteira está vazia
          </h3>
          <p style={{ fontSize: 13, color: 'var(--text-dim)', lineHeight: 1.5, maxWidth: 280, margin: '0 auto 20px' }}>
            Comece cadastrando as fazendas que você atende. Cada fazenda fica visível apenas para você.
          </p>
          <button className="btn btn-primary" style={{ maxWidth: 240, margin: '0 auto' }} onClick={() => navigate('/clientes/novo')}>
            <IconUserPlus size={18} /> Cadastrar primeiro cliente
          </button>
        </div>
      ) : (
        <>
          <div style={{ position: 'relative', marginBottom: 12 }}>
            <IconSearch size={16} style={{ position: 'absolute', left: 12, top: 13, color: 'var(--text-faint)' }} />
            <input
              placeholder="Buscar fazenda, produtor, cidade ou código"
              value={search}
              onChange={e => setSearch(e.target.value)}
              style={{
                width: '100%', background: 'var(--surface-2)', border: '1px solid var(--line)',
                borderRadius: 10, padding: '12px 12px 12px 36px', color: 'var(--text)',
                fontFamily: 'inherit', fontSize: 14, outline: 'none'
              }}
            />
          </div>

          <div style={{ display: 'flex', gap: 6, overflowX: 'auto', marginBottom: 14, paddingBottom: 4 }}>
            {SEGMENT_TABS.map(t => (
              <button
                key={t.id}
                onClick={() => setSegment(t.id)}
                style={{
                  padding: '8px 14px', borderRadius: 20, border: 'none', cursor: 'pointer',
                  fontSize: 12, fontWeight: 600, fontFamily: 'inherit', whiteSpace: 'nowrap',
                  background: segment === t.id ? 'var(--orange)' : 'var(--surface-2)',
                  color: segment === t.id ? '#1a0d00' : 'var(--text-dim)'
                }}
              >{t.label}</button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <div className="empty"><IconSearch /><p>Nenhum cadastro encontrado</p></div>
          ) : (
            filtered.map(f => (
              <div key={f.id} className="row-item" onClick={() => navigate(`/clientes/${f.id}`)}>
                <div style={{ display: 'flex', gap: 11, alignItems: 'center' }}>
                  <div style={{
                    width: 44, height: 44, borderRadius: 12, background: SEGMENT_COLORS[f.segment] || 'var(--surface-2)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#000', fontWeight: 700,
                    fontSize: 14, fontFamily: "'Barlow Condensed', sans-serif", flexShrink: 0
                  }}>{initials(f.name)}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{f.name}</div>
                    {f.owner && <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 1 }}>{f.owner}</div>}
                    {f.parentStoreId && <div style={{color:'#c36c2e',fontSize:11,fontWeight:700,marginTop:5}}>
                      Via loja · {farms.find(loja => loja.id === f.parentStoreId)?.name || 'Loja vinculada'}
                    </div>}
                    {f.segment === 'loja' && <div style={{color:'#9a846e',fontSize:11,marginTop:5}}>
                      {farms.filter(child => child.parentStoreId === f.id).length} fazendas assistidas
                    </div>}
                    <div style={{ fontSize: 11, color: 'var(--text-faint)', marginTop: 3, display: 'flex', alignItems: 'center', gap: 4 }}>
                      <IconMapPin size={11} /> {f.city || 'Cidade não informada'}{f.state ? `, ${f.state}` : ''}{f.countryCode && f.countryCode !== 'BR' ? ` · ${f.countryCode}` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                    <span className="pill pill-silver">{SEGMENTS[f.segment] || f.segment}</span>
                    {f.supportOnly ? (
                      <span className="pill" style={{background:'#fff1e5',color:'#b7692f'}}>Apoio técnico</span>
                    ) : f.ultraSyncStatus === 'documento_invalido' ? (
                      <span className="pill" style={{ background: 'var(--red-bg)', color: 'var(--red)', border: '1px solid var(--red)', display: 'flex', gap: 3, alignItems: 'center' }}>
                        <IconAlertTriangle size={12} /> {f.docTipo === 'cnpj' ? 'CNPJ inválido' : 'CPF inválido'}
                      </span>
                    ) : f.pending ? (
                      <span className="pill pill-amber"><IconCloudUpload size={11} /> enviando</span>
                    ) : null}
                    {f.hasChecklist ? (
                      <span className="pill pill-green"><IconCheck size={11} /> avaliada</span>
                    ) : (
                      <span className="pill pill-amber"><IconClock size={11} /> pendente</span>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </>
      )}

      {!loading && !isEmpty && (
        <button className="fab" onClick={() => navigate('/clientes/novo')}><IconUserPlus /></button>
      )}
    </div>
  )
}
