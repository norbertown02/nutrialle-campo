import test from 'node:test'
import assert from 'node:assert/strict'
import { matchesFarmSearch, mergeFarmCache } from '../src/lib/farmSearch.js'
const current={id:'current',name:'SÍTIO JAPONES',city:'LUIZIANA',clientCode:'NUT-2878',searchAliases:['PESQUEIRO DO JAPONES']}
test('pesquisa pelo nome oficial, alias, código e cidade',()=>{
  for(const q of ['sitio','sítio japonês','pesqueiro do japonês','NUT-2878','luiziana']) assert.ok(matchesFarmSearch(current,q),q)
  assert.equal(matchesFarmSearch(current,'NUT-2842'),false)
})
test('edição de cliente ausente fica preservada mas indisponível para nova operação',()=>{
  const stale={id:'old',name:'PESQUEIRO DO JAPONES'}
  const result=mergeFarmCache([current],[stale],[{entity_id:'old',op:'update'}])
  assert.equal(result.length,2)
  assert.equal(result[0].id,'current')
  assert.equal(result[1]._unavailable,true)
  assert.equal(result[1].name,stale.name)
})
test('novo cliente offline continua disponível e cache parcial não presume remoção',()=>{
  const local={id:'new',name:'Novo',_pending:true}
  assert.equal(mergeFarmCache([], [local],[{entity_id:'new',op:'upsert'}])[0]._unavailable,false)
  assert.equal(mergeFarmCache([], [local],[{entity_id:'new',op:'update'}], false)[0]._unavailable,false)
})
test('cliente que retorna à carteira é restaurado sem duplicação',()=>{
  assert.deepEqual(mergeFarmCache([current],[{...current,_unavailable:true}],[{entity_id:current.id,op:'update'}]),[current])
})
