import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  IconArrowLeft, IconPhone, IconBrandWhatsapp, IconMapPin,
  IconEdit, IconTrash, IconClipboardList, IconCalendarPlus,
  IconReceipt, IconUser, IconBuildingWarehouse, IconFileText,
  IconChecklist, IconRoute, IconCash, IconChartBar, IconDownload,
  IconLock, IconCopy, IconAlertTriangle, IconBuildingStore, IconArrowRight
} from '@tabler/icons-react'
import { useFarms } from '../lib/useFarms'
import { normalizeClientName, normalizeProducerName } from '../lib/clientName'
import { showToast } from '../lib/toast'
import { criarAcessoCliente } from '../lib/clienteAcesso'
import { useVisits } from '../lib/useVisits'
import { useChecklists } from '../lib/useChecklists'
import { useAppointments } from '../lib/useAppointments'
import StorePortfolio from '../components/StorePortfolio'
import AssistenciaCliente from '../components/AssistenciaCliente'
import '../styles/lojas-carteira.css'
import { gerarRelatorioChecklist } from '../lib/gerarRelatorioChecklist'
import { CHECKLIST_TEMPLATES } from '../data/checklists'
import { useSales } from '../lib/useSales'
import { useConfig } from '../lib/useConfig'
import { supabase } from '../lib/supabase'
import { db } from '../lib/db'
import { erroDocumento, somenteDigitos } from '../lib/documentValidation'
import CountrySelector, { countryName, isBrazilianCountry } from '../components/CountrySelector'

const STATUS_COTACAO_CFG = {
  rascunho:   { label: 'Rascunho',   color: 'var(--text-faint)', bg: 'var(--surface-2)' },
  enviada:    { label: 'Enviada',    color: 'var(--amber)',      bg: 'var(--amber-bg)'   },
  convertida: { label: 'Convertida', color: 'var(--green)',      bg: 'var(--green-bg)'   },
  cancelada:  { label: 'Cancelada',  color: 'var(--red)',        bg: 'var(--red-bg)'     },
}

function initials(name) {
  return (name || '')
    .split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()
}

function onlyDigits(s) {
  return (s || '').replace(/\D/g, '')
}

function formatDate(iso) {
  if (!iso) return ''
  return new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR')
}

const backBtnStyle = {
  background: 'none',
  border: 'none',
  cursor: 'pointer',
  color: 'var(--text-dim)',
  fontSize: 13,
  fontWeight: 500,
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: 0,
  marginBottom: 14,
  fontFamily: 'inherit'
}

const actionBtnStyle = {
  padding: '12px 2px',
  flexDirection: 'column',
  gap: 5,
  fontSize: 10
}

function Row(props) {
  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      gap: 11,
      padding: '8px 0',
      borderBottom: '1px solid var(--line-soft)'
    }}>
      <div style={{ color: 'var(--text-faint)', flexShrink: 0 }}>{props.icon}</div>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{props.label}</div>
        <div style={{ fontSize: 13, fontWeight: 500 }}>{props.value}</div>
      </div>
    </div>
  )
}

function EmptyHistory(props) {
  return (
    <div className="empty" style={{ padding: 30 }}>
      {props.icon}
      <p>{props.label}</p>
      <p style={{
        fontSize: 11,
        color: 'var(--text-faint)',
        marginTop: 6,
        maxWidth: 240,
        marginLeft: 'auto',
        marginRight: 'auto'
      }}>{props.hint}</p>
    </div>
  )
}

function VisitCard(props) {
  const v = props.visit
  const o = v.outcome
  const color = o === 'positiva' ? 'var(--green)' : o === 'negativa' ? 'var(--red)' : 'var(--silver-dim)'
  const bg = o === 'positiva' ? 'var(--green-bg)' : o === 'negativa' ? 'var(--red-bg)' : 'var(--surface-2)'
  const label = o === 'positiva' ? 'Positiva' : o === 'negativa' ? 'Negativa' : 'Neutra'

  return (
    <div className="card" style={{ padding: 14, marginBottom: 8 }}>
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 6
      }}>
        <span style={{ fontWeight: 600, fontSize: 13 }}>{formatDate(v.visitDate)}</span>
        <span style={{
          fontSize: 11,
          fontWeight: 600,
          padding: '3px 9px',
          borderRadius: 20,
          background: bg,
          color: color
        }}>
          {label}
        </span>
      </div>
      {v.notes ? (
        <div style={{
          fontSize: 12,
          color: 'var(--text-dim)',
          lineHeight: 1.45,
          marginTop: 6
        }}>
          {v.notes}
        </div>
      ) : null}
      {v.nextVisitDate ? (
        <div style={{
          fontSize: 11,
          color: 'var(--text-faint)',
          marginTop: 8,
          paddingTop: 8,
          borderTop: '1px solid var(--line-soft)'
        }}>
          Proxima visita: {formatDate(v.nextVisitDate)}
        </div>
      ) : null}
      <button type="button" className="btn btn-ghost" disabled={v.pending} onClick={()=>props.onEdit(v.id)} style={{marginTop:10,fontSize:12}}>
        <IconEdit size={15}/> {v.pending?'Aguardando sincronização':'Editar visita'}
      </button>
    </div>
  )
}

export default function FichaCliente() {
  const params = useParams()
  const id = params.id
  const navigate = useNavigate()
  const farmsHook = useFarms()
  const getFarm = farmsHook.getFarm
  const allFarms = farmsHook.farms
  const removeFarm = farmsHook.removeFarm
  const updateFarm = farmsHook.updateFarm
  const visitsHook = useVisits()
  const { appointments } = useAppointments()
  const getVisitsByFarm = visitsHook.getVisitsByFarm
  const checklistsHook = useChecklists()
  const getChecklistsByFarm = checklistsHook.getChecklistsByFarm
  const salesHook = useSales()
  const { SEGMENTS, SEGMENT_COLORS, SEGMENT_OPTIONS } = useConfig()
  const getSalesByFarm = salesHook.getSalesByFarm

  const [tab, setTab] = useState('visitas')
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [farmQuotes, setFarmQuotes] = useState([])

  const farm = getFarm(id)
  const parentStore = farm?.parentStoreId ? allFarms.find(f => f.id === farm.parentStoreId) : null
  const farmVisits = farm ? getVisitsByFarm(farm.id) : []
  const farmChecklists = farm ? getChecklistsByFarm(farm.id) : []
  const farmSales = farm ? getSalesByFarm(farm.id) : []

  useEffect(() => {
    if (!farm?.id) return
    let ativo = true
    async function carregarCotacoes() {
      const { data, error } = await supabase
        .from('quotes')
        .select('*')
        .eq('farm_id', farm.id)
        .order('created_at', { ascending: false })
      if (!ativo) return
      if (!error && data) {
        setFarmQuotes(data)
      } else {
        // offline: usa o cache local, igual as outras telas de cotação
        const cached = await db.quotes_cache.where('farm_id').equals(farm.id).toArray()
        if (ativo) setFarmQuotes(cached)
      }
    }
    carregarCotacoes()
    return () => { ativo = false }
  }, [farm?.id])

  const [editando, setEditando] = useState(false)
  const [editForm, setEditForm] = useState({})

  const [acesso, setAcesso] = useState({
    aberto: false,
    email: farm?.email || '',
    loading: false,
    error: null,
    resultado: null,
    copiado: false,
  })

  if (!farm) {
    return (
      <div className="content">
        <button onClick={() => navigate('/clientes')} style={backBtnStyle}>
          <IconArrowLeft size={16} /> Voltar
        </button>
        <div className="empty" style={{ marginTop: 40 }}>
          <IconUser />
          <p>Fazenda nao encontrada</p>
        </div>
      </div>
    )
  }

  const segmentColor = SEGMENT_COLORS[farm.segment]

  const handleRemove = async () => {
    if (allFarms.some(f => f.parentStoreId === farm.id)) {
      showToast('Esta loja possui fazendas vinculadas. Antes de excluir, reorganize os vínculos da carteira.', 'error', 7000)
      return
    }
    if (!confirmRemove) { setConfirmRemove(true); return }
    try {
      await removeFarm(farm.id)
      navigate('/clientes')
    } catch (error) {
      showToast('Não foi possível excluir o cadastro: ' + (error?.message || 'Erro desconhecido'), 'error', 7000)
    }
  }

  const handleVisita = () => {
    navigate('/visitas/nova?farm=' + farm.id)
  }

  const handleChecklist = () => {
    navigate('/clientes/' + farm.id + '/checklist')
  }
  

 const handleVenda = () => {
    navigate('/vendas/nova?farm=' + farm.id)
  }

  const handleCotacao = () => {
    navigate('/prospeccao/nova?farm=' + farm.id)
  }

  const handleEditar = () => {
    setEditForm({
      clientCode:    farm.clientCode || '',
      name:          farm.name || '',
      owner:         farm.owner || '',
      ownerRole:     farm.ownerRole || 'Proprietário',
      phone:         farm.phone || '',
      email:         farm.email || '',

      city:          farm.city || '',
      state:         farm.state || '',
      countryCode:   farm.countryCode || 'BR',
      foreignTaxId:  farm.foreignTaxId || '',
      region:        farm.region || '',
      cep:           farm.cep || '',
      street:        farm.street || '',
      streetNumber:  farm.streetNumber || '',
      bairro:        farm.bairro || '',
      complemento:   farm.complemento || '',

      docTipo:       farm.docTipo === 'cnpj' || somenteDigitos(farm.cpfCnpj).length === 14 ? 'cnpj' : 'cpf',
      cpfCnpj:       farm.cpfCnpj || '',
      ie:            farm.ie || '',
      cadPro:        farm.cadPro || '',

      herdSize:      farm.herdSize || '',
      production:    farm.production || '',
      area:          farm.area || '',
      marcaAtual:    farm.marcaAtual || '',

      notes:         farm.notes || '',
      segment:       farm.segment || 'leite',
      parentStoreId: farm.parentStoreId || '',
    })
    setEditando(true)
  }

  async function salvarEdicao() {
    const isBrazil = isBrazilianCountry(editForm.countryCode)
    if (!/^[A-Z]{2}$/.test(editForm.countryCode || '')) {
      showToast('Informe o país (código ISO de duas letras).', 'error')
      return
    }
    if (!isBrazil && farm.ultraPartnerId) {
      showToast('Cliente já vinculado ao Ultra: mudança para exterior exige conferência fiscal.', 'error', 8000)
      return
    }
    const tipo = isBrazil ? (editForm.docTipo === 'cnpj' ? 'cnpj' : 'cpf') : null
    const problema = isBrazil ? erroDocumento(tipo, editForm.cpfCnpj) : null
    if (problema && somenteDigitos(editForm.cpfCnpj)) {
      showToast(problema, 'error', 7000)
      return
    }
    const changes = {
      clientCode:    editForm.clientCode?.trim(),
      name:          editForm.name?.trim(),
      owner:         editForm.owner?.trim(),
      ownerRole:     editForm.ownerRole?.trim(),
      phone:         editForm.phone?.trim(),
      email:         editForm.email?.trim(),

      city:          editForm.city?.trim(),
      state:         editForm.state?.trim(),
      countryCode:   editForm.countryCode,
      foreignTaxId:  isBrazil ? null : editForm.foreignTaxId?.trim(),
      region:        editForm.region?.trim(),
      cep:           editForm.cep?.trim(),
      street:        editForm.street?.trim(),
      streetNumber:  editForm.streetNumber?.trim(),
      bairro:        editForm.bairro?.trim(),
      complemento:   editForm.complemento?.trim(),

      cpfCnpj:       isBrazil ? editForm.cpfCnpj?.trim() : null,
      docTipo:       tipo,
      cpf:           tipo === 'cpf' ? editForm.cpfCnpj?.trim() || null : null,
      cnpj:          tipo === 'cnpj' ? editForm.cpfCnpj?.trim() || null : null,
      ie:            isBrazil ? editForm.ie?.trim() : null,
      cadPro:        isBrazil ? editForm.cadPro?.trim() : null,

      herdSize:      editForm.herdSize,
      production:    editForm.production,
      area:          editForm.area,
      marcaAtual:    editForm.marcaAtual?.trim(),

      notes:         editForm.notes,
      segment:       editForm.segment,
      ...(farm.segment !== 'loja' ? {
        parentStoreId: editForm.parentStoreId || null,
        supportOnly: farm.supportOnly && Boolean(editForm.parentStoreId),
      } : {}),
    }

    const { error } = await updateFarm(farm.id, changes)

    if (!error) {
      setEditando(false)
    } else {
      showToast('Erro ao salvar: ' + error.message, 'error')
    }
  }

  const jaTemAcesso = !!farm.authUserId

  function abrirAcesso() {
    setAcesso(a => ({ ...a, aberto: true, error: null, resultado: null, email: a.email || farm.email || '' }))
  }

  function fecharAcesso() {
    setAcesso(a => ({ ...a, aberto: false, error: null }))
  }

  async function enviarCriarAcesso() {
    const email = (acesso.email || '').trim()
    if (!email || !email.includes('@')) {
      setAcesso(a => ({ ...a, error: 'Informe um e-mail válido.' }))
      return
    }
    setAcesso(a => ({ ...a, loading: true, error: null }))
    try {
      const resultado = await criarAcessoCliente({ farmId: farm.id, email })
      setAcesso(a => ({ ...a, loading: false, resultado }))
      if (email !== farm.email) {
        updateFarm(farm.id, { email })
      }
    } catch (err) {
      setAcesso(a => ({ ...a, loading: false, error: err.message || 'Erro ao criar acesso.' }))
    }
  }

  function copiarLink() {
    if (!acesso.resultado?.link) return
    navigator.clipboard.writeText(acesso.resultado.link).then(() => {
      setAcesso(a => ({ ...a, copiado: true }))
      setTimeout(() => setAcesso(a => ({ ...a, copiado: false })), 2000)
    })
  }

  if (editando) return (
    <div className="content">
      <button onClick={() => setEditando(false)} style={backBtnStyle}>
        <IconArrowLeft size={16} /> Voltar
      </button>
      <div className="page-head">
        <div className="eyebrow">Editar dados</div>
        <h2>{farm.name}</h2>
        <p>Atualize todos os dados cadastrais, fiscais, endereço e operação do cliente.</p>
      </div>

      <div className="section-label">Dados principais</div>
      {[
        { label: 'Código do cliente', key: 'clientCode' },
        { label: 'Nome da fazenda / cliente', key: 'name' },
        { label: 'Produtor / responsável', key: 'owner' },
        { label: 'Cargo / função', key: 'ownerRole' },
        { label: 'Telefone / WhatsApp', key: 'phone' },
        { label: 'E-mail', key: 'email', type: 'email' },
      ].map(f => (
        <div key={f.key} style={{ marginBottom: 12 }}>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-dim)', marginBottom: 4 }}>{f.label}</label>
          <input
            type={f.type || 'text'}
            value={editForm[f.key] || ''}
            onChange={e => setEditForm(p => ({ ...p, [f.key]: f.key === 'name' ? normalizeClientName(e.target.value) : f.key === 'owner' ? normalizeProducerName(e.target.value) : e.target.value }))}
          />
        </div>
      ))}

      <div className="section-label">Segmento</div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
        {(SEGMENT_OPTIONS || []).filter(opt => !farm.parentStoreId || opt.value !== 'loja').map(opt => (
          <button key={opt.value} type="button" onClick={() => setEditForm(p => ({ ...p, segment: opt.value }))} style={{
            flex: '1 1 auto', padding: '12px 8px', borderRadius: 10,
            border: '1px solid ' + (editForm.segment === opt.value ? 'var(--orange)' : 'var(--line)'),
            background: editForm.segment === opt.value ? 'rgba(240,125,26,0.08)' : 'var(--surface-2)',
            color: editForm.segment === opt.value ? 'var(--orange)' : 'var(--text-dim)',
            fontFamily: 'inherit', fontSize: 12, fontWeight: 600, cursor: 'pointer'
          }}>
            {opt.label.replace('Bovinos · ', '')}
          </button>
        ))}
      </div>

      {farm.segment !== 'loja' && (
        <div className="store-link-chooser">
          <label htmlFor="editar-loja-responsavel">Loja responsável pelo atendimento</label>
          <select id="editar-loja-responsavel" value={editForm.parentStoreId || ''}
            onChange={e => setEditForm(p => ({ ...p, parentStoreId: e.target.value, segment: e.target.value && p.segment === 'loja' ? 'leite' : p.segment }))}>
            {!farm.supportOnly && <option value="">Nenhuma · cliente direto</option>}
            {allFarms.filter(f => f.segment === 'loja' && f.status !== 'inativo' &&
              (f.sellerId == null || f.sellerId === farm.sellerId)).map(loja => (
              <option key={loja.id} value={loja.id}>{loja.name}</option>
            ))}
          </select>
          <p>{farm.supportOnly ? 'Fazenda de suporte: troque a loja quando necessário. Para converter em cliente direto, use um fluxo comercial específico.' : 'O vínculo técnico não modifica o cadastro de venda no Ultra.'}</p>
        </div>
      )}
      <div className="section-label">País e documentos</div>
      <div style={{ marginBottom: 12 }}>
        <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-dim)', marginBottom: 4 }}>País *</label>
        <CountrySelector value={editForm.countryCode} onChange={code => setEditForm(p => ({
          ...p, countryCode: code, state: code === 'BR' ? 'PR' : '', city: '',
          cpfCnpj: '', ie: '', cadPro: '', foreignTaxId: '',
        }))} />
      </div>
      {isBrazilianCountry(editForm.countryCode) ? (<>
      <div style={{ marginBottom: 12 }}>
        <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-dim)', marginBottom: 4 }}>Tipo de documento</label>
        <select value={editForm.docTipo || 'cpf'} onChange={e => setEditForm(p => ({ ...p, docTipo: e.target.value, cpfCnpj: '' }))}>
          <option value="cpf">CPF — pessoa física</option>
          <option value="cnpj">CNPJ — pessoa jurídica</option>
        </select>
      </div>
      <div style={{ marginBottom: 12 }}>
        <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-dim)', marginBottom: 4 }}>{editForm.docTipo === 'cnpj' ? 'CNPJ' : 'CPF'}</label>
        <input inputMode="numeric" value={editForm.cpfCnpj || ''} onChange={e => setEditForm(p => ({ ...p, cpfCnpj: e.target.value }))} />
        {somenteDigitos(editForm.cpfCnpj) && erroDocumento(editForm.docTipo, editForm.cpfCnpj) && (
          <p role="alert" style={{ marginTop: 6, color: 'var(--red)', fontSize: 12 }}>{erroDocumento(editForm.docTipo, editForm.cpfCnpj)}</p>
        )}
      </div>
      {[
        { label: 'Inscrição Estadual (opcional até a venda)', key: 'ie' },
        { label: 'CAD/PRO', key: 'cadPro' },
      ].map(f => (
        <div key={f.key} style={{ marginBottom: 12 }}>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-dim)', marginBottom: 4 }}>{f.label}</label>
          <input value={editForm[f.key] || ''} onChange={e => setEditForm(p => ({ ...p, [f.key]: e.target.value }))} />
        </div>
      ))}

      </>) : (
        <div style={{ marginBottom: 12 }}>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-dim)', marginBottom: 4 }}>
            Documento fiscal do exterior (RUC, NIF, Tax ID)
          </label>
          <input value={editForm.foreignTaxId || ''} onChange={e => setEditForm(p => ({ ...p, foreignTaxId: e.target.value }))} />
        </div>
      )}
      <div className="section-label">Endereço completo</div>
      {[
        { label: isBrazilianCountry(editForm.countryCode) ? 'CEP' : 'Código postal', key: 'cep' },
        { label: 'Rua / Logradouro', key: 'street' },
        { label: 'Número', key: 'streetNumber' },
        { label: 'Bairro', key: 'bairro' },
        { label: 'Complemento', key: 'complemento' },
        { label: 'Cidade', key: 'city' },
        { label: isBrazilianCountry(editForm.countryCode) ? 'Estado / UF' : 'Estado / Província', key: 'state' },
        { label: 'Região', key: 'region' },
      ].map(f => (
        <div key={f.key} style={{ marginBottom: 12 }}>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-dim)', marginBottom: 4 }}>{f.label}</label>
          <input value={editForm[f.key] || ''} onChange={e => setEditForm(p => ({ ...p, [f.key]: e.target.value }))} />
        </div>
      ))}

      <div className="section-label">Operação / produção</div>
      {[
        { label: 'Rebanho', key: 'herdSize' },
        { label: 'Produção', key: 'production' },
        { label: 'Área', key: 'area' },
        { label: 'Marca atual', key: 'marcaAtual' },
      ].map(f => (
        <div key={f.key} style={{ marginBottom: 12 }}>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-dim)', marginBottom: 4 }}>{f.label}</label>
          <input value={editForm[f.key] || ''} onChange={e => setEditForm(p => ({ ...p, [f.key]: e.target.value }))} />
        </div>
      ))}

      <div className="section-label">Observações</div>
      <textarea
        value={editForm.notes || ''}
        onChange={e => setEditForm(p => ({ ...p, notes: e.target.value }))}
        style={{ width: '100%', minHeight: 80, marginBottom: 20 }}
        placeholder="Observações sobre o cliente..."
      />

      <button className="btn btn-primary" style={{ width: '100%' }} onClick={salvarEdicao}>
        Salvar alterações
      </button>
    </div>
  )

  return (
    <div className="content">
      <button onClick={() => navigate('/clientes')} style={backBtnStyle}>
        <IconArrowLeft size={16} /> Voltar
      </button>

      <div className="card" style={{ padding: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{
            width: 64,
            height: 64,
            borderRadius: 16,
            background: segmentColor,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#000',
            fontWeight: 700,
            fontSize: 22,
            fontFamily: "'Barlow Condensed', sans-serif",
            flexShrink: 0
          }}>
            {initials(farm.name)}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 style={{
              fontFamily: "'Barlow Condensed', sans-serif",
              fontWeight: 600,
              fontSize: 22,
              lineHeight: 1.1
            }}>
              {farm.name}
            </h2>
            <div style={{
              fontSize: 12,
              color: 'var(--text-dim)',
              marginTop: 4,
              display: 'flex',
              alignItems: 'center',
              gap: 4
            }}>
              <IconMapPin size={12} /> {[farm.city, farm.state, countryName(farm.countryCode)].filter(Boolean).join(', ')}
            </div>
            <div style={{
              display: 'flex',
              gap: 6,
              marginTop: 8,
              alignItems: 'center'
            }}>
              <span className="pill pill-silver">{SEGMENTS[farm.segment]}</span>
              {farm.clientCode ? (
                <span style={{
                  fontSize: 10,
                  color: 'var(--text-faint)',
                  letterSpacing: 0.5
                }}>
                  {farm.clientCode}
                </span>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {parentStore && (
        <div className="store-child-path">
          <div className="store-child-path__intro"><IconBuildingStore size={15}/> ATENDIMENTO VIA LOJA</div>
          <button type="button" className="store-child-path__parent"
            onClick={() => navigate('/clientes/' + encodeURIComponent(parentStore.id))}>
            <span>{parentStore.name}</span><IconArrowRight size={17}/>
          </button>
          <p>{farm.supportOnly
            ? 'Fazenda de suporte técnico. Visitas, checklists e agendamentos são individuais; a compra ocorre por meio da loja.'
            : 'Fazenda vinculada à loja para acompanhamento. O cadastro comercial permanece independente.'}</p>
        </div>
      )}
      {farm.segment === 'loja' && (
        <StorePortfolio
          store={farm}
          farms={allFarms}
          visits={visitsHook.visits}
          checklists={checklistsHook.checklists}
          appointments={appointments}
          updateFarm={updateFarm}
        />
      )}

      {farm.ultraSyncStatus === 'documento_invalido' && (
        <div role="alert" style={{
          display: 'flex', flexDirection: 'column', gap: 8, padding: 14,
          border: '1px solid var(--red)', background: 'var(--red-bg)',
          color: 'var(--red)', borderRadius: 12, marginTop: 12
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
            <IconAlertTriangle size={19} />
            {farm.docTipo === 'cnpj' ? 'CNPJ inválido — ação necessária' : 'CPF inválido — ação necessária'}
          </div>
          <div style={{ fontSize: 12, lineHeight: 1.5 }}>
            {farm.ultraError || 'O documento cadastrado não passou na validação.'}
            {' '}A sincronização com a Ultra fica suspensa até a correção. Os dados e o histórico do cliente continuam salvos.
          </div>
          <button type="button" onClick={handleEditar} className="btn btn-primary"
            style={{ alignSelf: 'flex-start', fontSize: 12, padding: '9px 13px' }}>
            <IconEdit size={16} /> Corrigir CPF/CNPJ
          </button>
        </div>
      )}

      <div style={{
            display: 'grid',
            gridTemplateColumns: farm.supportOnly ? 'repeat(4, minmax(0, 1fr))' : 'repeat(5, minmax(0, 1fr))',
            gap: 6,
            marginTop: 12
          }}>
            <button className="btn btn-ghost" style={actionBtnStyle} onClick={handleChecklist}>
              <IconClipboardList size={20} />
              <span>Checklist</span>
            </button>
            <button className="btn btn-ghost" style={actionBtnStyle} onClick={handleVisita}>
              <IconCalendarPlus size={20} />
              <span>Visita</span>
            </button>
            {farm.supportOnly ? (
              <button className="btn btn-ghost" style={actionBtnStyle}
                onClick={() => navigate('/agenda/novo?farm=' + encodeURIComponent(farm.id))}>
                <IconCalendarPlus size={20} /><span>Agendar</span>
              </button>
            ) : (
              <button className="btn btn-ghost" style={actionBtnStyle} onClick={handleCotacao}>
                <IconFileText size={20} /><span>Cotação</span>
              </button>
            )}
            <button className="btn btn-ghost" style={actionBtnStyle} onClick={() => navigate('/fazenda-dados/' + farm.id)}>
              <IconChartBar size={20} />
              <span>Dados</span>
            </button>
            {!farm.supportOnly && (
              <button className="btn btn-primary" style={actionBtnStyle} onClick={handleVenda}>
                <IconReceipt size={20} /><span>Venda</span>
              </button>
            )}
          </div>

      {farm.segment !== 'loja' && (
        <button
          type="button"
          onClick={() => navigate('/nutricao?farm=' + encodeURIComponent(farm.id))}
          style={{
            display: 'flex', width: '100%', alignItems: 'center', gap: 13,
            textAlign: 'left', border: '1px solid #352b25', borderRadius: 15,
            background: 'linear-gradient(130deg,#14120f,#272019)',
            color: '#fff', marginTop: 12, marginBottom: 14,
            padding: '15px 16px', cursor: 'pointer', fontFamily: 'inherit'
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center',
            width: 40, height: 40, borderRadius: 12, flexShrink: 0, background: '#e87722' }}>
            <IconChartBar size={21} />
          </span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <strong style={{ display: 'block', fontSize: 13, fontWeight: 800 }}>Nutrição e TMR</strong>
            <small style={{ display: 'block', color: '#c5b6ab', fontSize: 10.5, lineHeight: 1.4, marginTop: 4 }}>
              Abrir lotes, dietas, formulações e relatórios desta fazenda
            </small>
          </span>
          <IconArrowRight size={19} color="#e99457" />
        </button>
      )}

      <div className="section-label">Produtor</div>
      <div className="card">
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <div style={{
            width: 40,
            height: 40,
            borderRadius: 11,
            background: 'var(--surface-2)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--text-dim)'
          }}>
            <IconUser size={20} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 14 }}>
              {farm.owner || 'Sem nome cadastrado'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>
              {farm.ownerRole || 'Proprietario'}
            </div>
            {farm.phone ? (
              <div style={{ fontSize: 12, color: 'var(--text-faint)', marginTop: 2 }}>
                {farm.phone}
              </div>
            ) : null}
          </div>
        </div>
        {farm.phone ? (
          <div style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 8,
            marginTop: 12
          }}>
            <a
              href={'tel:' + onlyDigits(farm.phone)}
              className="btn btn-ghost"
              style={{ textDecoration: 'none', padding: '10px' }}
            >
              <IconPhone size={16} /> Ligar
            </a>
            <a
              href={'https://wa.me/55' + onlyDigits(farm.phone)}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                background: '#1e4a2e',
                color: '#5BAE4A',
                textDecoration: 'none',
                borderRadius: 10,
                padding: '10px',
                fontFamily: "'Barlow Condensed', sans-serif",
                fontWeight: 600,
                fontSize: 14,
                letterSpacing: 0.6,
                textTransform: 'uppercase',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6
              }}
            >
              <IconBrandWhatsapp size={16} /> WhatsApp
            </a>
          </div>
        ) : null}
      </div>

      <div className="section-label">Acesso ao Conecta</div>
      <div className="card">
        {!acesso.aberto && !acesso.resultado ? (
          <>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <div style={{
                width: 40,
                height: 40,
                borderRadius: 11,
                background: jaTemAcesso ? 'rgba(91,174,74,0.12)' : 'var(--surface-2)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: jaTemAcesso ? '#5BAE4A' : 'var(--text-dim)'
              }}>
                <IconLock size={18} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>
                  {jaTemAcesso ? 'Acesso já configurado' : 'Sem acesso ao portal'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>
                  {jaTemAcesso
                    ? 'O cliente já pode entrar no Nutrialle Conecta.'
                    : 'Assim que o cadastro tiver um e-mail, o acesso é criado sozinho.'}
                </div>
              </div>
            </div>
            <button className="btn btn-ghost" style={{ width: '100%', marginTop: 12 }} onClick={abrirAcesso}>
              <IconLock size={16} /> Gerar link para enviar
            </button>
          </>
        ) : null}

        {acesso.aberto && !acesso.resultado ? (
          <>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-dim)', marginBottom: 4 }}>
              E-mail do cliente
            </label>
            <input
              type="email"
              value={acesso.email}
              onChange={e => setAcesso(a => ({ ...a, email: e.target.value }))}
              placeholder="email@exemplo.com"
            />
            {acesso.error ? (
              <div style={{ fontSize: 12, color: 'var(--red)', marginTop: 8 }}>{acesso.error}</div>
            ) : null}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 12 }}>
              <button className="btn btn-ghost" onClick={fecharAcesso} disabled={acesso.loading}>
                Cancelar
              </button>
              <button className="btn btn-primary" onClick={enviarCriarAcesso} disabled={acesso.loading}>
                {acesso.loading ? 'Gerando...' : 'Gerar link'}
              </button>
            </div>
          </>
        ) : null}

        {acesso.resultado ? (
          <>
            <div style={{ fontSize: 12, color: 'var(--text-dim)', marginBottom: 8 }}>
              Link {acesso.resultado.reused ? 'de redefinição' : 'de primeiro acesso'} gerado para {acesso.resultado.email}. Envie para o cliente:
            </div>
            <div style={{
              fontSize: 11,
              color: 'var(--text-faint)',
              background: 'var(--surface-2)',
              borderRadius: 8,
              padding: '8px 10px',
              wordBreak: 'break-all',
              marginBottom: 10
            }}>
              {acesso.resultado.link}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: farm.phone ? '1fr 1fr' : '1fr', gap: 8 }}>
              <button className="btn btn-ghost" onClick={copiarLink}>
                <IconCopy size={16} /> {acesso.copiado ? 'Copiado!' : 'Copiar link'}
              </button>
              {farm.phone ? (
                <a
                  href={'https://wa.me/55' + onlyDigits(farm.phone) + '?text=' + encodeURIComponent(
                    'Olá! Aqui está o link para você acessar o Nutrialle Conecta e acompanhar seus pedidos e planos: ' + acesso.resultado.link
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    background: '#1e4a2e',
                    color: '#5BAE4A',
                    textDecoration: 'none',
                    borderRadius: 10,
                    padding: '10px',
                    fontFamily: "'Barlow Condensed', sans-serif",
                    fontWeight: 600,
                    fontSize: 14,
                    letterSpacing: 0.6,
                    textTransform: 'uppercase',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6
                  }}
                >
                  <IconBrandWhatsapp size={16} /> Enviar
                </a>
              ) : null}
            </div>
            <button
              className="btn btn-ghost"
              style={{ width: '100%', marginTop: 8, fontSize: 12 }}
              onClick={() => setAcesso(a => ({ ...a, aberto: false, resultado: null }))}
            >
              Fechar
            </button>
          </>
        ) : null}
      </div>

      <div className="section-label">
        Operacao
        <button
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            color: 'var(--orange)',
            fontSize: 11,
            fontWeight: 600,
            marginLeft: 'auto',
            fontFamily: 'inherit'
          }}
          onClick={handleEditar}
        >
          <IconEdit size={13} style={{ verticalAlign: -2 }} /> editar
        </button>
      </div>
      <div className="card">
        <Row icon={<IconBuildingWarehouse size={18} />} label="Rebanho"
          value={farm.herdSize || 'Nao cadastrado'} />
        <Row icon={<IconRoute size={18} />} label="Producao"
          value={farm.production || 'Nao cadastrada'} />
        <Row icon={<IconMapPin size={18} />} label="Area"
          value={farm.area || 'Nao cadastrada'} />
        {farm.region ? (
          <Row icon={<IconMapPin size={18} />} label="Regiao"
            value={farm.region} />
        ) : null}
      </div>

      <AssistenciaCliente key={farm.id} farmId={farm.id} farmName={farm.name} segment={farm.segment} checklists={farmChecklists} visits={farmVisits}/>
      <div className="section-label">Historico</div>

      <div style={{
        display: 'flex',
        gap: 5,
        background: 'var(--surface-2)',
        padding: 4,
        borderRadius: 10,
        marginBottom: 12
      }}>
        <button
          onClick={() => setTab('visitas')}
          style={{
            flex: 1,
            padding: '9px 4px',
            borderRadius: 7,
            border: 'none',
            cursor: 'pointer',
            fontFamily: "'Barlow Condensed', sans-serif",
            fontSize: 12,
            fontWeight: 600,
            letterSpacing: 0.4,
            textTransform: 'uppercase',
            background: tab === 'visitas' ? 'var(--orange)' : 'transparent',
            color: tab === 'visitas' ? '#1a0d00' : 'var(--text-dim)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 5
          }}
        >
          <IconRoute size={14} /> Visitas {farmVisits.length > 0 ? '(' + farmVisits.length + ')' : ''}
        </button>
        <button
          onClick={() => setTab('vendas')}
          style={{
            flex: 1,
            padding: '9px 4px',
            borderRadius: 7,
            border: 'none',
            cursor: 'pointer',
            fontFamily: "'Barlow Condensed', sans-serif",
            fontSize: 12,
            fontWeight: 600,
            letterSpacing: 0.4,
            textTransform: 'uppercase',
            background: tab === 'vendas' ? 'var(--orange)' : 'transparent',
            color: tab === 'vendas' ? '#1a0d00' : 'var(--text-dim)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 5
          }}
        >
          <IconCash size={14} /> Vendas {farmSales.length > 0 ? '(' + farmSales.length + ')' : ''}
        </button>
        <button
          onClick={() => setTab('cotacoes')}
          style={{
            flex: 1,
            padding: '9px 4px',
            borderRadius: 7,
            border: 'none',
            cursor: 'pointer',
            fontFamily: "'Barlow Condensed', sans-serif",
            fontSize: 12,
            fontWeight: 600,
            letterSpacing: 0.4,
            textTransform: 'uppercase',
            background: tab === 'cotacoes' ? 'var(--orange)' : 'transparent',
            color: tab === 'cotacoes' ? '#1a0d00' : 'var(--text-dim)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 5
          }}
        >
          <IconFileText size={14} /> Cotações {farmQuotes.length > 0 ? '(' + farmQuotes.length + ')' : ''}
        </button>
        <button
          onClick={() => setTab('checklists')}
          style={{
            flex: 1,
            padding: '9px 4px',
            borderRadius: 7,
            border: 'none',
            cursor: 'pointer',
            fontFamily: "'Barlow Condensed', sans-serif",
            fontSize: 12,
            fontWeight: 600,
            letterSpacing: 0.4,
            textTransform: 'uppercase',
            background: tab === 'checklists' ? 'var(--orange)' : 'transparent',
            color: tab === 'checklists' ? '#1a0d00' : 'var(--text-dim)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 5
          }}
        >
          <IconChecklist size={14} /> Checklists {farmChecklists.length > 0 ? '(' + farmChecklists.length + ')' : ''}
        </button>
      </div>

      {tab === 'visitas' && farmVisits.length === 0 ? (
        <EmptyHistory
          icon={<IconRoute />}
          label="Nenhuma visita registrada"
          hint="Toque em Visita acima para registrar a primeira."
        />
      ) : null}

      {tab === 'visitas' && farmVisits.length > 0 ? (
        farmVisits.map(v => <VisitCard key={v.id} visit={v} onEdit={id=>navigate("/visitas/"+encodeURIComponent(id)+"/editar")} />)
      ) : null}

      {tab === 'vendas' && farmSales.length === 0 ? (
        <EmptyHistory
          icon={<IconCash />}
          label="Nenhuma venda registrada"
          hint="Toque em Venda acima para registrar a primeira."
        />
      ) : null}

      {tab === 'vendas' && farmSales.length > 0 ? (
        farmSales.map(s => (
          <div key={s.id} className="card" style={{ padding: 14, marginBottom: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontWeight: 600, fontSize: 13 }}>
                {formatDate(s.saleDate)}
              </span>
              {s.needsApproval && (
                <span style={{
                  fontSize: 11, fontWeight: 600, padding: '3px 9px', borderRadius: 20,
                  background: 'var(--red-bg)', color: 'var(--red)'
                }}>
                  Precisa aprovação
                </span>
              )}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-dim)', marginBottom: 6 }}>
              {s.items.length} {s.items.length === 1 ? 'item' : 'itens'} · {s.paymentTermLabel}
            </div>
            <div style={{
              fontFamily: "'Barlow Condensed', sans-serif",
              fontWeight: 700, fontSize: 18, color: 'var(--orange)'
            }}>
              R$ {Number(s.total).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </div>
          </div>
        ))
      ) : null}

      {tab === 'cotacoes' && farmQuotes.length === 0 ? (
        <EmptyHistory
          icon={<IconFileText />}
          label="Nenhuma cotação registrada"
          hint="Toque em Cotação acima para criar a primeira."
        />
      ) : null}

      {tab === 'cotacoes' && farmQuotes.length > 0 ? (
        farmQuotes.map(q => {
          const cfg = STATUS_COTACAO_CFG[q.status] || STATUS_COTACAO_CFG.rascunho
          return (
            <div
              key={q.id}
              className="card"
              style={{ padding: 14, marginBottom: 8, cursor: 'pointer' }}
              onClick={() => navigate('/prospeccao/' + q.id)}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontWeight: 600, fontSize: 13 }}>
                  {formatDate(q.created_at?.slice(0, 10))}
                </span>
                <span style={{
                  fontSize: 11, fontWeight: 600, padding: '3px 9px', borderRadius: 20,
                  background: cfg.bg, color: cfg.color
                }}>
                  {cfg.label}
                </span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-dim)', marginBottom: 6 }}>
                {(q.items || []).length} {(q.items || []).length === 1 ? 'item' : 'itens'} · {q.payment_term_label || '—'}
              </div>
              <div style={{
                fontFamily: "'Barlow Condensed', sans-serif",
                fontWeight: 700, fontSize: 18, color: 'var(--orange)'
              }}>
                R$ {Number(q.total).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
              </div>
            </div>
          )
        })
      ) : null}

      {tab === 'checklists' && farmChecklists.length === 0 ? (
        <EmptyHistory
          icon={<IconChecklist />}
          label="Nenhum checklist aplicado"
          hint="Toque em Checklist acima para fazer a primeira avaliacao."
        />
      ) : null}

      {tab === 'checklists' && farmChecklists.length > 0 ? (
        <>
          <button
            className="btn btn-ghost"
            style={{ width: '100%', justifyContent: 'center', marginBottom: 14 }}
            onClick={() => gerarRelatorioChecklist({
              farm,
              checklists: farmChecklists,
              template: CHECKLIST_TEMPLATES[farm.segment] || CHECKLIST_TEMPLATES.leite
            })}
          >
            <IconDownload size={15} /> Exportar relatório PDF completo
          </button>
          {farmChecklists.map(c => {
          const color = c.overallScore >= 75 ? 'var(--green)'
            : c.overallScore >= 50 ? 'var(--amber)' : 'var(--red)'
          const bg = c.overallScore >= 75 ? 'var(--green-bg)'
            : c.overallScore >= 50 ? 'var(--amber-bg)' : 'var(--red-bg)'
          return (
            <div key={c.id} className="card" style={{ padding: 14, marginBottom: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontWeight: 600, fontSize: 13 }}>{formatDate(c.appliedAt)}</span>
                <div style={{
                  fontFamily: "'Barlow Condensed', sans-serif",
                  fontWeight: 700, fontSize: 20, color: color,
                  padding: '2px 12px', borderRadius: 20, background: bg
                }}>
                  {c.overallScore}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {Object.entries(c.stageScores).map(([stage, score]) => (
                  <span key={stage} style={{
                    fontSize: 10, fontWeight: 600,
                    padding: '3px 8px', borderRadius: 12,
                    background: 'var(--surface-2)', color: 'var(--text-dim)'
                  }}>
                    {stage}: {score}
                  </span>
                ))}
              </div>
            </div>
          )
          })
          }
        </>
      ) : null}

      <div style={{
        marginTop: 30,
        paddingTop: 20,
        borderTop: '1px solid var(--line-soft)'
      }}>
        {confirmRemove ? (
          <div className="hint" style={{
            background: 'var(--red-bg)',
            borderColor: 'rgba(217,83,79,0.3)',
            color: 'var(--red)',
            flexDirection: 'column',
            alignItems: 'stretch'
          }}>
            <div>
              <strong>Tem certeza?</strong> Esta acao remove a fazenda da sua carteira.
              Os dados historicos serao perdidos.
            </div>
            <div style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 8,
              marginTop: 10
            }}>
              <button
                className="btn btn-ghost"
                onClick={() => setConfirmRemove(false)}
                style={{ padding: '10px' }}
              >
                Cancelar
              </button>
              <button
                onClick={handleRemove}
                style={{
                  background: 'var(--red)',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 10,
                  padding: '10px',
                  fontFamily: "'Barlow Condensed', sans-serif",
                  fontWeight: 600,
                  letterSpacing: 0.6,
                  textTransform: 'uppercase',
                  fontSize: 14,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6
                }}
              >
                <IconTrash size={16} /> Remover
              </button>
            </div>
          </div>
        ) : (
          <button
            onClick={handleRemove}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--text-faint)',
              fontSize: 12,
              fontFamily: 'inherit',
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              margin: '0 auto'
            }}
          >
            <IconTrash size={14} /> Remover da carteira
          </button>
        )}
      </div>
    </div>
  )
}
