export const CAMPOS_TECNICOS = {
 leite:[{key:'producaoLitrosDia',label:'Produção diária média do rebanho',unit:'L/dia'},{key:'vacasLactacao',label:'Vacas em lactação',unit:'cab.'},{key:'ccs',label:'CCS',unit:'mil céls/mL'},{key:'cbt',label:'CBT',unit:'mil UFC/mL'},{key:'gordura',label:'Gordura',unit:'%'},{key:'proteina',label:'Proteína',unit:'%'}],
 corte:[{key:'numeroAnimais',label:'Número de animais',unit:'cab.'},{key:'pesoMedio',label:'Peso médio',unit:'kg'},{key:'gmd',label:'Ganho médio diário medido',unit:'g/dia'},{key:'taxaLotacaoCabHa',label:'Taxa de lotação',unit:'cab./ha'}],
 suinos:[{key:'numeroAnimais',label:'Número de animais',unit:'cab.'},{key:'pesoMedioSaida',label:'Peso médio de saída',unit:'kg'},{key:'conversaoAlimentar',label:'Conversão alimentar',unit:'kg/kg'},{key:'mortalidadePct',label:'Mortalidade',unit:'%'},{key:'ganhoMedioDiario',label:'Ganho médio diário',unit:'g/dia'}]
}
export function mesReferencia(now=new Date()){return new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit'}).format(now)}
export function dadosAlterados(fields,values,existing={}){
 const result={}
 for(const f of fields){const v=values[f.key];if(v==null||String(v).trim()==='')continue;const n=Number(v);if(!Number.isFinite(n)||n<0)throw Error('Valor inválido: '+f.label);if(existing[f.key]==null||String(existing[f.key]).trim()===''||Number(existing[f.key])!==n)result[f.key]=n}
 return result
}
export function ultimoIndicador(records,field,segment,month=mesReferencia()){
 const valid=(records||[]).filter(r=>r.segmento===segment&&r.periodo?.slice(0,7)<=month).sort((a,b)=>String(b.periodo).localeCompare(String(a.periodo)))
 const r=valid.find(r=>{const v=r.dados?.[field];return (typeof v==='number'||typeof v==='string')&&String(v).trim()!==''&&Number.isFinite(Number(v))&&Number(v)>=0})
 return r?{value:Number(r.dados[field]),period:r.periodo.slice(0,7),source:r.origem}:null
}
