// Resolve a referência de cliente sem confiar apenas no cache nem em nomes semelhantes.
const FIELDS = 'id,client_code,ultra_partner_id,name,cpf_cnpj,cpf,cnpj,city,state,country_code,segment,foreign_tax_id,support_only,prospect'
const norm = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
const country = farm => norm(farm?.countryCode || farm?.country_code || 'BR')
const document = farm => country(farm) === 'br'
  ? String(farm?.cpfCnpj || farm?.cpf_cnpj || farm?.cpf || farm?.cnpj || '').replace(/\D/g, '')
  : norm(farm?.foreignTaxId || farm?.foreign_tax_id)
const missingClient = () => Object.assign(
  new Error('O cadastro do cliente mudou ou não está disponível. Atualize e selecione o cliente novamente. Os dados do pedido continuam preenchidos.'),
  { code: 'CLIENT_RESELECT_REQUIRED' }
)

function sameIdentity(a, b) {
  const doc = document(a)
  return !!doc && doc === document(b) &&
    country(a) === country(b) &&
    !!norm(a.name) && norm(a.name) === norm(b.name) &&
    !!norm(a.city) && norm(a.city) === norm(b.city) &&
    norm(a.state) === norm(b.state) &&
    norm(a.segment) === norm(b.segment)
}

export function isFarmForeignKeyError(error) {
  return error?.code === '23503' && String(error.message || '').includes('sales_farm_id_fkey')
}

export async function resolveSaleFarm(supabase, farmId, snapshot, sourceQuoteId) {
  if (!farmId) throw missingClient()
  const { data: current, error } = await supabase.from('farms').select(FIELDS).eq('id', farmId).maybeSingle()
  if (error) throw error
  let resolved = current
  if (!resolved && snapshot?.id === farmId) {
    // O vínculo ERP e o código NUT são únicos no servidor. O documento, nome,
    // localização e segmento também devem coincidir antes de trocar o ID.
    const ultra = snapshot.ultraPartnerId || snapshot.ultra_partner_id
    const code = snapshot.clientCode || snapshot.client_code
    const keys = []
    if (Number(ultra) > 0) keys.push(['ultra_partner_id', ultra])
    if (/^NUT-\d+$/.test(String(code || ''))) keys.push(['client_code', code])
    let candidate = null
    for (const [column, value] of keys) {
      const { data, error: lookupError } = await supabase.from('farms').select(FIELDS).eq(column, value).maybeSingle()
      if (lookupError) throw lookupError
      if (!data) continue
      if (!sameIdentity(snapshot, data) || (candidate && candidate.id !== data.id)) throw missingClient()
      candidate = data
    }
    resolved = candidate
  }
  if (!resolved || resolved.support_only || resolved.prospect) throw missingClient()
  if (sourceQuoteId) {
    const { data: quote, error: quoteError } = await supabase.from('quotes').select('id,farm_id,status').eq('id', sourceQuoteId).maybeSingle()
    if (quoteError) throw quoteError
    if (!quote || quote.farm_id !== resolved.id || !['rascunho', 'enviada'].includes(quote.status)) {
      throw Object.assign(new Error('O cliente ou o status da cotação mudou. Confira a cotação original antes de converter; nenhum pedido foi enviado.'), { code: 'QUOTE_CHANGED' })
    }
  }
  return resolved.id
}
