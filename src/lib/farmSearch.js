// Pesquisa de clientes em todas as telas; nunca determina identidade para gravar pedidos.
export function normalizeFarmSearch(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}

export function matchesFarmSearch(farm, query, extra = '') {
  const q = normalizeFarmSearch(query)
  if (!q) return true
  const values = [farm.name, farm.owner, farm.owner_name, farm.city, farm.state,
    farm.clientCode, farm.client_code, farm.cpfCnpj, farm.cpf_cnpj, farm.cpf, farm.cnpj,
    ...(farm.searchAliases || farm.search_aliases || []), extra]
  return normalizeFarmSearch(values.filter(Boolean).join(' ')).includes(q)
}

// Não apaga alterações pendentes. Uma edição de um ID que não veio da
// carteira atual não deve oferecer esse ID para uma nova venda/cotação.
export function mergeFarmCache(remote, cached, pending, complete = true) {
  const remoteIds = new Set(remote.map(f => f.id))
  const pendingIds = new Set(pending.map(p => p.entity_id))
  const localCreates = new Set(pending.filter(p => ['upsert', 'insert'].includes(p.op)).map(p => p.entity_id))
  const preserved = cached.filter(f => pendingIds.has(f.id) && !remoteIds.has(f.id))
    .map(f => ({ ...f, _unavailable: complete ? !localCreates.has(f.id) : !!f._unavailable }))
  return [...remote, ...preserved]
}
