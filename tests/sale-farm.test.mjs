import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSaleFarm, isFarmForeignKeyError } from '../src/lib/saleFarm.js'

const farm = { id:'current', client_code:'NUT-2878', ultra_partner_id:375, name:'SÍTIO JAPONES', cpf_cnpj:'12345678901', city:'LUIZIANA', state:'PR', country_code:'BR', segment:'leite', support_only:false, prospect:false }
const stale = { ...farm, id:'old', cpf_cnpj:'123.456.789-01' }
const client = (farms, quotes = [], failure = null) => ({
  from(table) {
    return { select() { return this }, eq(column, value) { return { async maybeSingle() {
      if (failure) return { data:null, error:failure }
      const rows = (table === 'farms' ? farms : quotes).filter(row => String(row[column]) === String(value))
      return rows.length > 1 ? { data:null,error:new Error('ambiguous') } : { data:rows[0] || null,error:null }
    } } } }
  }
})
test('ID atual permanece inalterado', async () => assert.equal(await resolveSaleFarm(client([farm]), farm.id, farm), farm.id))
test('referência antiga é substituída somente com identidade confirmada', async () => assert.equal(await resolveSaleFarm(client([farm]), stale.id, stale), farm.id))
test('sem snapshot não adivinha o cliente', async () => assert.rejects(resolveSaleFarm(client([farm]), 'old', null), { code:'CLIENT_RESELECT_REQUIRED' }))
test('mesmo nome e código com documento diferente não pode salvar', async () => assert.rejects(resolveSaleFarm(client([{...farm,cpf_cnpj:'99999999999'}]), stale.id, stale), {code:'CLIENT_RESELECT_REQUIRED'}))
test('cliente de suporte não pode ser comprador', async () => assert.rejects(resolveSaleFarm(client([{...farm,support_only:true}]), farm.id, farm), {code:'CLIENT_RESELECT_REQUIRED'}))
test('identificadores divergentes não escolhem automaticamente', async () => assert.rejects(resolveSaleFarm(client([{...farm,client_code:'NUT-1'},{...farm,id:'other',ultra_partner_id:999}]), stale.id, stale), {code:'CLIENT_RESELECT_REQUIRED'}))
test('falha de rede não troca cliente', async () => assert.rejects(resolveSaleFarm(client([], [], new Error('rede')), stale.id, stale), /rede/))
test('cotação vinculada a outro cliente não é convertida', async () => assert.rejects(resolveSaleFarm(client([farm],[{id:'q',farm_id:'another',status:'enviada'}]), stale.id, stale,'q'), {code:'QUOTE_CHANGED'}))
test('cotação atualizada permite vínculo correto', async () => assert.equal(await resolveSaleFarm(client([farm],[{id:'q',farm_id:farm.id,status:'enviada'}]), stale.id, stale,'q'),farm.id))
test('somente erro FK de cliente permite nova resolução', () => {
  assert.equal(isFarmForeignKeyError({code:'23503',message:'sales_farm_id_fkey'}),true)
  assert.equal(isFarmForeignKeyError({code:'23503',message:'sales_seller_id_fkey'}),false)
  assert.equal(isFarmForeignKeyError({code:'23505',message:'sales_farm_id_fkey'}),false)
})
