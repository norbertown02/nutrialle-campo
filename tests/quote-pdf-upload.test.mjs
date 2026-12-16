import test from 'node:test'
import assert from 'node:assert/strict'
import { uploadQuotePdf } from '../src/lib/quotePdfUpload.js'

function storageMock(uploadError = null) {
  const uploads = []
  const publicUrls = []
  return { uploads, publicUrls, from(bucket) {
    assert.equal(bucket, 'cotacoes')
    return {
      async upload(path, blob, options) {
        uploads.push({path, blob, options})
        // Simula a política atual: só se aceita INSERT, não sobrescrita.
        return {error: options.upsert ? new Error('new row violates row-level security policy') : uploadError}
      },
      getPublicUrl(path) {
        publicUrls.push(path)
        return {data:{publicUrl:'https://example.test/'+path}}
      }
    }
  }}
}

test('cotação envia PDF por INSERT, sem solicitar autorização para sobrescrita', async () => {
  const storage = storageMock()
  const blob = new Blob(['pdf'], {type:'application/pdf'})
  const result = await uploadQuotePdf(storage,'quote-123',blob)
  assert.equal(result.error,null)
  assert.equal(storage.uploads.length,1)
  assert.equal(storage.uploads[0].blob,blob)
  assert.deepEqual(storage.uploads[0].options,{contentType:'application/pdf',upsert:false})
  assert.match(result.url,/cotacao_quote-123_.*\.pdf$/)
  assert.equal(storage.publicUrls[0],storage.uploads[0].path)
})

test('compartilhamentos repetidos não sobrescrevem o PDF anterior', async () => {
  const storage = storageMock()
  const blob = new Blob(['pdf'])
  const [a,b] = await Promise.all([uploadQuotePdf(storage,'same',blob),uploadQuotePdf(storage,'same',blob)])
  assert.notEqual(a.url,b.url)
})

test('falha ao enviar não produz URL nem indica sucesso', async () => {
  const error = new Error('sem conexão')
  const storage = storageMock(error)
  assert.deepEqual(await uploadQuotePdf(storage,'quote-123',new Blob()),{error,url:null})
  assert.equal(storage.publicUrls.length,0)
})
