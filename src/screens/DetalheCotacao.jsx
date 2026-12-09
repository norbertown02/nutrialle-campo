import { getBagKg } from '../lib/bagWeights'
import { useState, useEffect } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/useAuth.jsx'
import { db } from '../lib/db'
import { showToast } from '../lib/toast'
import { confirmDialog } from '../lib/confirm'
import { QUOTE_CANCELLATION_REASONS } from '../lib/quoteCancellationReasons'
import { normalizeQuoteProductNames } from '../lib/quoteProductName'
import '../styles/quote-cancellation.css'
import { useSales } from '../lib/useSales'
import {
  IconFileText,
  IconCheck,
  IconEdit,
  IconDownload,
  IconBrandWhatsapp,
  IconCalendarPlus,
} from '@tabler/icons-react'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import logoHeader from '../assets/logo-cotacao-header.png'

function fmt(n) {
  return Number(n || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function moeda(n) {
  return Number(n || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  })
}

function dataBR(date) {
  if (!date) return '—'

  try {
    if (String(date).includes('T')) {
      return new Date(date).toLocaleDateString('pt-BR')
    }

    return new Date(date + 'T12:00:00').toLocaleDateString('pt-BR')
  } catch {
    return '—'
  }
}

function limparNomeArquivo(nome) {
  return String(nome || 'Cliente')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '_')
}

function labelSegmento(segment) {
  if (!segment) return '—'

  const mapa = {
    leite: 'Leite',
    corte: 'Corte',
    loja: 'Loja',
    suinos: 'Suínos',
    aves: 'Aves',
  }

  return mapa[segment] || String(segment).charAt(0).toUpperCase() + String(segment).slice(1)
}

const STATUS_CFG = {
  rascunho: {
    label: 'Rascunho',
    color: 'var(--text-faint)',
    bg: 'var(--surface-2)',
  },
  enviada: {
    label: 'Enviada',
    color: 'var(--amber)',
    bg: 'var(--amber-bg)',
  },
  convertida: {
    label: 'Convertida',
    color: 'var(--green)',
    bg: 'var(--green-bg)',
  },
  cancelada: {
    label: 'Cancelada',
    color: 'var(--red)',
    bg: 'var(--red-bg)',
  },
}

export default function DetalheCotacao() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { addSale } = useSales()

  const [quote, setQuote] = useState(null)
  const [farm, setFarm] = useState(null)
  const [produtosPorId, setProdutosPorId] = useState({})
  const [loading, setLoading] = useState(true)
  const [atualizando, setAtualizando] = useState(false)
  const [cancelamentoAberto, setCancelamentoAberto] = useState(false)
  const [motivosSelecionados, setMotivosSelecionados] = useState([])
  const [erroCancelamento, setErroCancelamento] = useState('')

  async function carregar() {
    setLoading(true)

    // Tenta o Supabase primeiro; se falhar (offline) ou a cotação ainda
    // não tiver sincronizado, cai para o que estiver salvo no aparelho.
    let q
    const { data: qNet, error: qErr } = await supabase.from('quotes').select('*').eq('id', id).single()
    const local = await db.quotes_cache.get(id)
    if (local?._pending) {
      q = local
    } else if (!qErr && qNet) {
      q = qNet
      await db.quotes_cache.put({ ...qNet, _pending: false })
    } else {
      q = await db.quotes_cache.get(id)
    }

    if (q) {
      setQuote(normalizeQuoteProductNames(q))

      let f
      const { data: fNet, error: fErr } = await supabase.from('farms').select('*').eq('id', q.farm_id).single()
      if (!fErr && fNet) {
        f = fNet
      } else {
        f = await db.farms_cache.get(q.farm_id)
      }
      setFarm(f)

      // Cotações antigas podem ter itens salvos sem bag_kg/price_kg.
      // Buscamos os produtos para preencher esses dados na hora de montar o PDF.
      const productIds = [...new Set((q.items || []).map(it => it.product_id).filter(Boolean))]

      if (productIds.length > 0) {
        const { data: prodsNet, error: prodErr } = await supabase
          .from('products')
          .select('id,bag_kg,price_kg')
          .in('id', productIds)

        const prods = !prodErr && prodsNet
          ? prodsNet
          : (await db.products_cache.bulkGet(productIds)).filter(Boolean)

        const mapa = {}
        for (const p of prods || []) mapa[p.id] = p
        setProdutosPorId(mapa)
      }
    }

    setLoading(false)
  }

  useEffect(() => {
    carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  async function mudarStatus(status) {
    setAtualizando(true)

    await supabase
      .from('quotes')
      .update({ status })
      .eq('id', id)

    setQuote(prev => ({ ...prev, status }))
    setAtualizando(false)
  }

  function alternarMotivo(motivo) {
    setErroCancelamento('')
    setMotivosSelecionados(prev =>
      prev.includes(motivo) ? prev.filter(item => item !== motivo) : [...prev, motivo]
    )
  }

  function fecharCancelamento() {
    if (atualizando) return
    setCancelamentoAberto(false)
    setMotivosSelecionados([])
    setErroCancelamento('')
  }

  async function cancelarCotacao() {
    if (atualizando) return
    setErroCancelamento('')
    if (!motivosSelecionados.length) { setErroCancelamento('Selecione pelo menos um motivo.'); return }
    if (!['rascunho', 'enviada'].includes(quote?.status)) { setErroCancelamento('Esta cotação já foi encerrada. Atualize a tela.'); return }
    setAtualizando(true)
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 20000)
    try {
      if (quote._pending && (await db.quotes_cache.get(id))?._pending) {
        setErroCancelamento('Esta cotação ainda está sincronizando. Aguarde a confirmação do envio antes de cancelar.'); return
      }
      const payload = {
        status: 'cancelada',
        cancellation_reasons: QUOTE_CANCELLATION_REASONS.filter(motivo => motivosSelecionados.includes(motivo)),
        cancelled_at: new Date().toISOString(),
      }
      const { data, error } = await supabase.from('quotes')
        .update(payload)
        .eq('id', id)
        .in('status', ['rascunho', 'enviada'])
        .select('id,status,cancellation_reasons,cancelled_at')
        .abortSignal(controller.signal)
        .maybeSingle()
      if (error) throw error
      if (!data) throw new Error('Não foi possível alterar esta cotação. Ela pode já ter sido encerrada ou estar fora da sua permissão. Atualize a tela.')

      const atualizada = { ...quote, ...data, _pending: false }
      setQuote(atualizada)
      // A gravação remota foi confirmada; não bloquear o formulário pelo cache.
      void db.quotes_cache.put(atualizada).catch(cacheError => {
        console.warn('Não foi possível atualizar cache da cotação cancelada:', cacheError)
      })
      setCancelamentoAberto(false)
      setMotivosSelecionados([])
      showToast('Cotação cancelada e motivos registrados', 'success')
    } catch (error) {
      console.error('Falha ao cancelar cotação:', error)
      const message = controller.signal.aborted
        ? 'O servidor demorou para responder. Atualize a tela para conferir o status antes de tentar novamente.'
        : error?.code === '23514'
          ? 'O servidor rejeitou os motivos selecionados. Atualize o aplicativo e tente novamente.'
          : error?.code === '42501'
            ? 'Seu usuário não tem permissão para cancelar esta cotação.'
            : !navigator.onLine
              ? 'Sem conexão. Conecte-se à internet e tente novamente.'
              : error?.message || 'Não foi possível cancelar. Tente novamente.'
      setErroCancelamento(message)
    } finally {
      clearTimeout(timeout)
      setAtualizando(false)
    }
  }

  // Renova a validade da cotação por mais 15 dias sem exigir nenhuma
  // outra alteração — útil quando o cliente pede mais tempo para decidir.
  async function postergarValidade() {
    setAtualizando(true)

    const novaValidade = new Date(Date.now() + 15 * 86400000).toISOString().split('T')[0]

    await supabase
      .from('quotes')
      .update({ valid_until: novaValidade })
      .eq('id', id)

    const cached = await db.quotes_cache.get(id)
    if (cached) await db.quotes_cache.put({ ...cached, valid_until: novaValidade })

    setQuote(prev => ({ ...prev, valid_until: novaValidade }))
    setAtualizando(false)
    showToast('Validade renovada por mais 15 dias', 'success')
  }

  // A conversão só prepara o pedido: o vendedor completa previsão de entrega,
  // método de pagamento e demais campos obrigatórios na tela de Nova Venda.
  // A cotação permanece aberta até a gravação bem-sucedida do pedido.
  function converterEmVenda() {
    if (atualizando || !['rascunho', 'enviada'].includes(quote?.status)) return
    if (!quote?.items?.length) {
      showToast('Adicione produtos à cotação antes de converter em venda.', 'error')
      return
    }
    if (farm?.support_only) {
      showToast('Esta fazenda recebe suporte por meio de uma loja. A venda deve ser registrada no cliente comprador.', 'error', 7500)
      return
    }
    navigate('/vendas/nova?quote=' + encodeURIComponent(id))
  }

  function buildPDF() {
    const doc = new jsPDF('p', 'mm', 'a4')

    const W = 210
    const H = 297
    const M = 14

    const ORANGE = [232, 119, 34]
    const ORANGE_DARK = [204, 90, 0]
    const BLACK = [8, 8, 8]
    const WHITE = [255, 255, 255]
    const PAPER = [248, 246, 243]
    const LINE = [225, 218, 211]
    const TEXT = [22, 22, 22]
    const MUTED = [112, 106, 100]
    const SOFT = [160, 154, 147]

    const cliente = farm?.name || 'Cliente'
    const vendedor = user?.name || user?.email || '—'
    const cidadeUf = [farm?.city, farm?.state, farm?.countryCode && farm.countryCode !== 'BR' ? farm.countryCode : null].filter(Boolean).join(' / ')
    const emitidaEm = quote?.created_at ? dataBR(quote.created_at) : new Date().toLocaleDateString('pt-BR')
    const validade = dataBR(quote?.valid_until)

    const items = quote?.items || []
    const subtotal = items.reduce((acc, item) => acc + Number(item.subtotal || 0), 0)
    const desconto = Number(quote?.discount_total || 0)
    const freteValor = Number(quote?.freight_value || 0)
    const total = Number(quote?.total ?? subtotal - desconto + freteValor)

    function drawFooter(pageNumber, pageCount) {
      doc.setDrawColor(...ORANGE)
      doc.setLineWidth(0.35)
      doc.line(M, H - 16, W - M, H - 16)

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(8)
      doc.setTextColor(...TEXT)
      doc.text('Nutrialle Nutrição Animal', M, H - 10)

      doc.setFont('helvetica', 'normal')
      doc.setTextColor(...MUTED)
      doc.text(`Vendedor: ${vendedor}`, W / 2, H - 10, { align: 'center' })

      doc.setTextColor(...SOFT)
      doc.text(`Página ${pageNumber} de ${pageCount}`, W - M, H - 10, { align: 'right' })
    }

    function drawHeader() {
      doc.setFillColor(...BLACK)
      doc.rect(0, 0, W, 48, 'F')

      doc.setFillColor(...ORANGE)
      doc.rect(0, 48, W, 1.3, 'F')

      try {
        doc.addImage(logoHeader, 'PNG', M, 12, 66, 14)
      } catch (e) {
        console.warn('Não foi possível desenhar o logo no PDF:', e)
      }

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(19)
      doc.setTextColor(...WHITE)
      doc.text('COTAÇÃO', W - M, 18, { align: 'right' })

      doc.setTextColor(...ORANGE)
      doc.text('COMERCIAL', W - M, 26, { align: 'right' })

      doc.setDrawColor(...ORANGE)
      doc.setLineWidth(0.35)
      doc.line(W - M - 42, 31, W - M, 31)

      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8)
      doc.setTextColor(215, 215, 215)
      doc.text('Emitida em', W - M - 43, 38)
      doc.text('Válida até', W - M - 43, 44)

      doc.setFont('helvetica', 'bold')
      doc.setTextColor(...WHITE)
      doc.text(emitidaEm, W - M, 38, { align: 'right' })
      doc.text(validade, W - M, 44, { align: 'right' })
    }

    drawHeader()

    let y = 57

    doc.setFillColor(...WHITE)
    doc.setDrawColor(...LINE)
    doc.setLineWidth(0.3)
    doc.roundedRect(M, y, W - M * 2, 34, 4, 4, 'FD')

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.8)
    doc.setTextColor(...ORANGE_DARK)
    doc.text('CLIENTE', M + 7, y + 8)

    doc.setFontSize(19)
    doc.setTextColor(...TEXT)
    doc.text(cliente, M + 7, y + 18, { maxWidth: 95 })

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.4)
    doc.setTextColor(...MUTED)

    const infosCliente = [
      labelSegmento(farm?.segment),
      cidadeUf || '—',
      farm?.prospect ? 'Prospecto' : 'Cliente ativo',
    ].filter(Boolean)

    doc.text(infosCliente.join('  ·  '), M + 7, y + 26)

    doc.setDrawColor(...LINE)
    doc.line(W - M - 58, y + 7, W - M - 58, y + 27)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.8)
    doc.setTextColor(...ORANGE_DARK)
    doc.text('VENDEDOR', W - M - 51, y + 10)

    doc.setFontSize(10)
    doc.setTextColor(...TEXT)
    doc.text(vendedor, W - M - 51, y + 18, { maxWidth: 45 })

    y += 40

    autoTable(doc, {
      startY: y,
      head: [[
        'Produto',
        'Quantidade (kg)',
        'Sacos (kg/saco)',
        'R$/kg',
        'R$/saco',
        'Subtotal',
      ]],
      body: items.map(item => {
        const produto = produtosPorId[item.product_id]
        // Prioriza o cadastro atual do produto; não inventa peso de sacaria.
        const bagKg = getBagKg(item.product_name, produto?.bag_kg, item.bag_kg)
        const pesoValido = Number.isFinite(bagKg) && bagKg > 0
        const totalKg = Number(item.quantity || 0) * (item.unit === 'kg' ? 1 : (pesoValido ? bagKg : 1))
        const valorKg = Number(item.price_kg) || (
          item.unit === 'kg' ? Number(item.unit_price || 0) : (pesoValido ? Number(item.unit_price || 0) / bagKg : 0)
        ) || Number(produto?.price_kg || 0)
        const sacos = pesoValido ? totalKg / bagKg : null
        const sacosFormatados = sacos === null ? 'Peso não cadastrado' :
          `${Number(sacos.toFixed(3)).toLocaleString('pt-BR', { maximumFractionDigits: 3 })} sacos (${bagKg.toLocaleString('pt-BR')} kg)`

        return [
          item.product_name || '—',
          `${totalKg.toLocaleString('pt-BR')} kg`,
          sacosFormatados,
          moeda(valorKg),
          pesoValido ? moeda(valorKg * bagKg) : '—',
          moeda(item.subtotal),
        ]
      }),
      theme: 'grid',
      margin: {
        left: M,
        right: M,
        top: M,
        bottom: 26,
      },
      tableWidth: W - M * 2,
      styles: {
        font: 'helvetica',
        fontSize: 8,
        cellPadding: {
          top: 1.5,
          right: 3,
          bottom: 1.5,
          left: 3,
        },
        lineColor: LINE,
        lineWidth: 0.2,
        textColor: TEXT,
        valign: 'middle',
      },
      headStyles: {
        fillColor: PAPER,
        textColor: ORANGE_DARK,
        fontStyle: 'bold',
        fontSize: 7.3,
        halign: 'center',
        lineColor: LINE,
        lineWidth: 0.2,
      },
      bodyStyles: {
        fillColor: WHITE,
        textColor: TEXT,
      },
      alternateRowStyles: {
        fillColor: [253, 251, 248],
      },
      columnStyles: {
        0: { cellWidth: 52, halign: 'left', fontStyle: 'bold' },
        1: { cellWidth: 25, halign: 'center' },
        2: { cellWidth: 32, halign: 'center' },
        3: { cellWidth: 21, halign: 'center' },
        4: { cellWidth: 24, halign: 'center' },
        5: { cellWidth: 28, halign: 'right', fontStyle: 'bold', textColor: ORANGE_DARK },
      },
      // Never paint over a completed page: AutoTable has already drawn its rows.
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
    })

    y = doc.lastAutoTable.finalY + 9

    if (y > 218) {
      doc.addPage()
      y = 24
    }

    const leftW = 105
    const rightW = W - M * 2 - leftW - 8

    doc.setFillColor(...WHITE)
    doc.setDrawColor(...LINE)
    doc.roundedRect(M, y, leftW, 47, 4, 4, 'FD')

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.8)
    doc.setTextColor(...ORANGE_DARK)
    doc.text('CONDIÇÕES COMERCIAIS', M + 6, y + 8)

    const condicoes = [
      ['Condição', quote?.payment_term_label || '—'],
      ['Frete', quote?.frete_label || quote?.frete || 'CIF - Frete por conta do vendedor'],
      ['Validade', validade],
      ['Observações', quote?.notes || 'Valores sujeitos à confirmação de estoque e disponibilidade.'],
    ]

    let cy = y + 17

    condicoes.forEach((linha, index) => {
      const valorLinhas = doc.splitTextToSize(String(linha[1]), 62)

      if (index > 0) {
        doc.setDrawColor(...LINE)
        doc.line(M + 6, cy - 5, M + leftW - 6, cy - 5)
      }

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(8)
      doc.setTextColor(...TEXT)
      doc.text(linha[0], M + 6, cy)

      doc.setFont('helvetica', 'normal')
      doc.setTextColor(...MUTED)
      doc.text(valorLinhas, M + 35, cy)

      cy += Math.max(8, valorLinhas.length * 4 + 2)
    })

    const sx = M + leftW + 8

    doc.setFillColor(...WHITE)
    doc.setDrawColor(...LINE)
    doc.roundedRect(sx, y, rightW, 47, 4, 4, 'FD')

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.8)
    doc.setTextColor(...ORANGE_DARK)
    doc.text('RESUMO', sx + 6, y + 8)

    const resumo = [
      ['Subtotal', moeda(subtotal)],
      ['Descontos', desconto > 0 ? moeda(desconto) : '—'],
      ['Frete', freteValor > 0 ? moeda(freteValor) : '—'],
    ]

    let sy = y + 17

    resumo.forEach((linha, index) => {
      if (index > 0) {
        doc.setDrawColor(...LINE)
        doc.line(sx + 6, sy - 5, sx + rightW - 6, sy - 5)
      }

      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8.3)
      doc.setTextColor(...MUTED)
      doc.text(linha[0], sx + 6, sy)

      doc.setFont('helvetica', 'bold')
      doc.setTextColor(...TEXT)
      doc.text(linha[1], sx + rightW - 6, sy, { align: 'right' })

      sy += 8
    })

    doc.setDrawColor(...ORANGE)
    doc.setLineWidth(0.45)
    doc.line(sx + 6, y + 35, sx + rightW - 6, y + 35)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.setTextColor(...ORANGE_DARK)
    doc.text('Total da cotação', sx + 6, y + 42)

    doc.setFontSize(13)
    doc.text(moeda(total), sx + rightW - 6, y + 42, { align: 'right' })

    const pageCount = doc.internal.getNumberOfPages()

    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i)
      drawFooter(i, pageCount)
    }

    return doc
  }

  function nomeArquivoPDF() {
    return `Cotacao_${limparNomeArquivo(farm?.name)}_${new Date().toISOString().slice(0, 10)}.pdf`
  }

  async function gerarPDF() {
    try {
      const doc = buildPDF()
      doc.save(nomeArquivoPDF())
    } catch (e) {
      showToast('Erro ao gerar PDF: ' + e.message, 'error')
    }
  }

  async function compartilharPDF() {
    try {
      const doc = buildPDF()
      const pdfBlob = doc.output('blob')

      const nomeArq = `cotacoes/cotacao_${id}_${Date.now()}.pdf`

      const { error: upErr } = await supabase
        .storage
        .from('cotacoes')
        .upload(nomeArq, pdfBlob, {
          contentType: 'application/pdf',
          upsert: true,
        })

      if (upErr) {
        showToast(
          navigator.onLine
            ? 'Erro ao fazer upload: ' + upErr.message
            : 'Sem conexão — para compartilhar por WhatsApp é preciso estar online. Use "Baixar PDF" para salvar offline.',
          'error'
        )
        return
      }

      const { data } = supabase
        .storage
        .from('cotacoes')
        .getPublicUrl(nomeArq)

      const url = data.publicUrl

      const msg = encodeURIComponent(
        `Olá. Segue a cotação comercial Nutrialle para análise:\n\n${url}`
      )

      window.open(`https://wa.me/?text=${msg}`, '_blank')
    } catch (e) {
      showToast('Erro ao compartilhar: ' + e.message, 'error')
    }
  }

  if (loading) {
    return (
      <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-faint)' }}>
        Carregando...
      </div>
    )
  }

  if (!quote) {
    return (
      <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-faint)' }}>
        Cotação não encontrada
      </div>
    )
  }

  const cfg = STATUS_CFG[quote.status] || STATUS_CFG.rascunho
  const valido = quote.valid_until && new Date(quote.valid_until) >= new Date()

  return (
    <div className="screen-content">
      {cancelamentoAberto && (
        <div className="quote-cancel-overlay" onMouseDown={event => {
          if (event.target === event.currentTarget) fecharCancelamento()
        }}>
          <div className="quote-cancel-dialog" role="dialog" aria-modal="true" aria-labelledby="quote-cancel-title" onKeyDown={event => {
            if (event.key === 'Escape') fecharCancelamento()
          }}>
            <div className="quote-cancel-header">
              <div>
                <span className="quote-cancel-eyebrow">Cotações / Encerramento</span>
                <h2 id="quote-cancel-title">Cancelar cotação</h2>
                <p>Selecione um ou mais motivos. Nenhuma observação é necessária.</p>
              </div>
              <button type="button" className="quote-cancel-close" aria-label="Fechar" onClick={fecharCancelamento} disabled={atualizando}>×</button>
            </div>
            <div className="quote-cancel-options">
              {QUOTE_CANCELLATION_REASONS.map((motivo, index) => (
                <label className="quote-cancel-option" key={motivo}>
                  <input type="checkbox" autoFocus={index === 0} checked={motivosSelecionados.includes(motivo)} onChange={() => alternarMotivo(motivo)} disabled={atualizando} />
                  <span>{motivo}</span>
                </label>
              ))}
            </div>
            <div className="quote-cancel-footer">
              {erroCancelamento && <div className="quote-cancel-error" role="alert">{erroCancelamento}</div>}
              <div className="quote-cancel-counter">{motivosSelecionados.length} motivo{motivosSelecionados.length === 1 ? '' : 's'} selecionado{motivosSelecionados.length === 1 ? '' : 's'}</div>
              <div className="quote-cancel-actions">
                <button type="button" className="btn btn-ghost" onClick={fecharCancelamento} disabled={atualizando}>Voltar</button>
                <button type="button" className="quote-cancel-confirm" onClick={cancelarCotacao} disabled={atualizando || motivosSelecionados.length === 0}>
                  {atualizando ? 'Cancelando...' : 'Confirmar cancelamento'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <div style={{ padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
          <button
            onClick={() => navigate('/prospeccao')}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--text-faint)',
              padding: 0,
            }}
          >
            ← Voltar
          </button>

          <div style={{ fontWeight: 700, fontSize: 16, flex: 1 }}>
            Cotação
          </div>

          {quote._pending && (
            <span
              style={{
                background: 'var(--amber-bg)',
                color: 'var(--amber)',
                borderRadius: 20,
                padding: '4px 10px',
                fontSize: 11,
                fontWeight: 600,
                marginRight: 6,
              }}
            >
              sincronizando
            </span>
          )}

          <span
            style={{
              background: cfg.bg,
              color: cfg.color,
              borderRadius: 20,
              padding: '4px 12px',
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            {cfg.label}
          </span>

          {quote.needs_approval && (
            <span
              style={{
                background: 'var(--red-bg)',
                color: 'var(--red)',
                borderRadius: 20,
                padding: '4px 12px',
                fontSize: 12,
                fontWeight: 600,
                marginLeft: 8,
              }}
            >
              Precisa aprovação
            </span>
          )}
        </div>

        <div
          style={{
            background: 'var(--surface-2)',
            borderRadius: 12,
            padding: '12px 14px',
            marginBottom: 16,
          }}
        >
          <div style={{ fontWeight: 700, fontSize: 15 }}>
            {farm?.name}
          </div>

          <div
            style={{
              fontSize: 12,
              color: 'var(--text-faint)',
              marginTop: 2,
              textTransform: 'capitalize',
            }}
          >
            {farm?.segment} · {farm?.prospect ? 'Prospecto' : 'Cliente ativo'}
            {farm?.city && ` · ${farm.city}`}
          </div>
        </div>

        {quote.valid_until && (
          <div
            style={{
              fontSize: 12,
              color: valido ? 'var(--text-faint)' : 'var(--red)',
              marginBottom: 16,
              textAlign: 'center',
            }}
          >
            {valido
              ? `Válida até ${new Date(quote.valid_until + 'T12:00:00').toLocaleDateString('pt-BR')}`
              : '⚠️ Cotação expirada'}
          </div>
        )}

        <div style={{ fontWeight: 600, marginBottom: 10 }}>
          Produtos
        </div>

        {(quote.items || []).map((it, i) => (
          <div
            key={i}
            style={{
              background: 'var(--surface-1)',
              border: '1px solid var(--line)',
              borderRadius: 10,
              padding: '10px 12px',
              marginBottom: 8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>
                  {it.product_name}
                </div>

                <div style={{ fontSize: 11, color: 'var(--text-faint)', marginTop: 2 }}>
                  {(Number(it.quantity || 0) * (it.unit === 'kg' ? 1 : (getBagKg(it.product_name, produtosPorId[it.product_id]?.bag_kg, it.bag_kg) || 1))).toLocaleString('pt-BR')} kg × R$ {fmt(Number(it.price_kg) || (it.unit === 'kg' ? Number(it.unit_price) : Number(it.unit_price) / (getBagKg(it.product_name, produtosPorId[it.product_id]?.bag_kg, it.bag_kg) || 1)))}/kg
                  <div>{(() => { const kg = getBagKg(it.product_name, produtosPorId[it.product_id]?.bag_kg, it.bag_kg); const price = Number(it.price_kg ?? (it.unit === 'kg' ? it.unit_price : kg ? Number(it.unit_price) / kg : 0)); return kg > 0 ? `R$ ${fmt(price * kg)}/saco (${kg} kg)` : 'Peso da sacaria não cadastrado' })()}</div>
                  {Number(it.discount) > 0 && (
                    <span
                      style={{
                        color: Number(it.discount) > 10 ? 'var(--amber)' : 'var(--green)',
                      }}
                    >
                      {' '}· {it.discount}% desc.
                    </span>
                  )}
                </div>
              </div>

              <div style={{ fontWeight: 700, color: 'var(--orange)', fontSize: 14, whiteSpace: 'nowrap' }}>
                R$ {fmt(it.subtotal)}
              </div>
            </div>
          </div>
        ))}

        <div
          style={{
            background: 'var(--surface-2)',
            borderRadius: 10,
            padding: '12px 14px',
            margin: '16px 0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 14,
          }}
        >
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-faint)' }}>
              Total
            </div>

            <div style={{ fontSize: 11, color: 'var(--text-faint)' }}>
              {quote.payment_term_label}
            </div>
          </div>

          <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--orange)', whiteSpace: 'nowrap' }}>
            R$ {fmt(quote.total)}
          </div>
        </div>

        {quote.needs_approval && (
          <div
            style={{
              background: 'var(--amber-bg)',
              border: '1px solid var(--amber)',
              borderRadius: 8,
              padding: '8px 12px',
              marginBottom: 16,
              fontSize: 12,
              color: 'var(--amber)',
            }}
          >
            ⚠️ Desconto acima de 10% — aguardando aprovação do gestor
          </div>
        )}

        {quote.notes && (
          <div
            style={{
              fontSize: 12,
              color: 'var(--text-dim)',
              marginBottom: 16,
              padding: '10px 12px',
              background: 'var(--surface-2)',
              borderRadius: 8,
            }}
          >
            <strong>Obs:</strong> {quote.notes}
          </div>
        )}

        {quote.status === 'cancelada' && Array.isArray(quote.cancellation_reasons) && quote.cancellation_reasons.length > 0 && (
          <div className="quote-cancel-reasons">
            <div className="quote-cancel-reasons-title">Motivos do cancelamento</div>
            <div className="quote-cancel-reasons-list">
              {quote.cancellation_reasons.map(motivo => <span key={motivo}>{motivo}</span>)}
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingBottom: 110 }}>
          {(quote.status === 'rascunho' || quote.status === 'enviada') && (
            <button
              className="btn btn-ghost"
              onClick={() => navigate(`/prospeccao/${id}/editar`)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                fontSize: 14,
                padding: '12px 16px',
              }}
            >
              <IconEdit size={15} />
              Editar Cotação
            </button>
          )}

          {(quote.status === 'rascunho' || quote.status === 'enviada') && (
            <button
              className="btn btn-ghost"
              onClick={postergarValidade}
              disabled={atualizando}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                fontSize: 14,
                padding: '12px 16px',
              }}
            >
              <IconCalendarPlus size={15} />
              Postergar validade (+15 dias)
            </button>
          )}

          <button
            className="btn btn-ghost"
            onClick={gerarPDF}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              fontSize: 14,
              padding: '12px 16px',
            }}
          >
            <IconDownload size={15} />
            Baixar PDF
          </button>

          <button
            className="btn btn-primary"
            onClick={compartilharPDF}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              fontSize: 14,
              padding: '12px 16px',
              background: '#0d2e1a',
              color: '#25D366',
              border: '1px solid #1a4a28',
            }}
          >
            <IconBrandWhatsapp size={15} />
            Compartilhar no WhatsApp
          </button>

          {quote.status === 'rascunho' && (
            <button
              className="btn btn-ghost"
              onClick={() => mudarStatus('enviada')}
              disabled={atualizando}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                fontSize: 14,
                padding: '12px 16px',
              }}
            >
              <IconFileText size={15} />
              Marcar como Enviada
            </button>
          )}

          {(quote.status === 'rascunho' || quote.status === 'enviada') && (
            <button
              className="btn btn-ghost"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                fontSize: 14,
                padding: '12px 16px',
                color: 'var(--red)',
              }}
              onClick={() => { setErroCancelamento(''); setCancelamentoAberto(true) }}
              disabled={atualizando}
            >
              Cancelar cotação
            </button>
          )}

          {(quote.status === 'rascunho' || quote.status === 'enviada') && (
            <button
              className="btn btn-primary"
              onClick={converterEmVenda}
              disabled={atualizando}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                fontSize: 14,
                padding: '12px 16px',
              }}
            >
              <IconCheck size={15} />
              Converter em Venda
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
