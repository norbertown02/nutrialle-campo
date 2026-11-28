import test from 'node:test'
import assert from 'node:assert/strict'
import {CAMPOS_TECNICOS,dadosAlterados,ultimoIndicador,mesReferencia} from '../src/lib/acompanhamentoTecnico.js'
test('empty fields and unchanged fields are not sent; explicit zero preserved',()=>{
 assert.deepEqual(dadosAlterados(CAMPOS_TECNICOS.corte,{numeroAnimais:'120',pesoMedio:'',gmd:'0'},{numeroAnimais:120,pesoMedio:320,gmd:850}),{gmd:0})
})
test('latest measured value uses reference period and matching segment',()=>{
 const rows=[{segmento:'corte',periodo:'2026-09-01',dados:{gmd:750}},{segmento:'corte',periodo:'2026-10-01',dados:{gmd:''}},{segmento:'leite',periodo:'2026-11-01',dados:{gmd:999}},{segmento:'corte',periodo:'2026-12-01',dados:{gmd:1000}}]
 assert.equal(ultimoIndicador(rows,'gmd','corte','2026-11').value,750)
 assert.equal(ultimoIndicador(rows,'pesoMedio','corte','2026-11'),null)
})
test('negative values rejected and month respects Brazil timezone',()=>{
 assert.throws(()=>dadosAlterados(CAMPOS_TECNICOS.leite,{ccs:'-10'}))
 assert.equal(mesReferencia(new Date('2026-12-01T01:00:00Z')),'2026-11')
})
