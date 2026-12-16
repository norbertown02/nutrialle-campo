// Cada compartilhamento cria um objeto novo. O bucket cotacoes concede INSERT,
// não SELECT/UPDATE: upsert pede autorização de sobrescrita desnecessária.
export async function uploadQuotePdf(storage, quoteId, pdfBlob) {
  const path = `cotacoes/cotacao_${quoteId}_${crypto.randomUUID()}.pdf`
  const bucket = storage.from('cotacoes')
  const { error } = await bucket.upload(path, pdfBlob, {
    contentType: 'application/pdf',
    upsert: false,
  })
  if (error) return { error, url: null }
  const { data } = bucket.getPublicUrl(path)
  return { error: null, url: data.publicUrl }
}
