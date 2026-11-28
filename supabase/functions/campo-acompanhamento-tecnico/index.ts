import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "jsr:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const fields:Record<string,string[]>={leite:["producaoLitrosDia","vacasLactacao","ccs","cbt","gordura","proteina"],corte:["numeroAnimais","pesoMedio","gmd","taxaLotacaoCabHa"],suinos:["numeroAnimais","pesoMedioSaida","conversaoAlimentar","mortalidadePct","ganhoMedioDiario"]};
const select="id,periodo,segmento,dados,origem,observacoes,updated_at";
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Método inválido"},405);
 const auth=req.headers.get("Authorization");if(!auth)return json({error:"Não autenticado"},401);
 const url=Deno.env.get("SUPABASE_URL")!;
 const user=createClient(url,Deno.env.get("SUPABASE_ANON_KEY")!,{global:{headers:{Authorization:auth}}});
 const {data:identity,error:authError}=await user.auth.getUser();
 if(authError||!identity.user)return json({error:"Sessão inválida"},401);
 let body;try{body=await req.json()}catch{return json({error:"Requisição inválida"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"Requisição inválida"},400);
 const farmId=typeof body.farm_id==="string"?body.farm_id.trim():"";
 if(!farmId||farmId.length>200)return json({error:"Fazenda inválida"},400);
 const {data:allowed,error:accessError}=await user.rpc("conecta_can_publish_technical",{p_farm_id:farmId});
 if(accessError||allowed!==true)return json({error:"Sem permissão nesta fazenda"},403);
 const db=createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
 const {data:farm,error:farmError}=await db.from("farms").select("id,segment").eq("id",farmId).maybeSingle();
 if(farmError||!farm)return json({error:"Fazenda indisponível"},404);
 const segment=farm.segment;
 if(!fields[segment])return json({error:"Segmento não suportado"},400);
 if(body.action==="list"){
  const {data,error}=await db.from("producao_registros").select(select).eq("farm_id",farmId).eq("segmento",segment).order("periodo",{ascending:false}).limit(120);
  return error?json({error:"Não foi possível consultar os indicadores"},500):json({records:data||[],segment});
 }
 if(body.action!=="save")return json({error:"Ação inválida"},400);
 const month=typeof body.periodo==="string"?body.periodo:"";
 const current=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit"}).format(new Date());
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month>current)return json({error:"Mês inválido"},400);
 const patch:Record<string,number>={};
 if(!body.dados||typeof body.dados!=="object"||Array.isArray(body.dados))return json({error:"Indicadores inválidos"},400);
 for(const [key,value] of Object.entries(body.dados)){
  if(!fields[segment].includes(key)||typeof value!=="number"||!Number.isFinite(value)||value<0||value>1e12)return json({error:"Indicador inválido"},400);
  if(["gordura","proteina","mortalidadePct"].includes(key)&&value>100)return json({error:"Percentual inválido"},400);
  if(["numeroAnimais","vacasLactacao"].includes(key)&&!Number.isInteger(value))return json({error:"Número de animais deve ser inteiro"},400);
  patch[key]=Math.round(value*100)/100;
 }
 if(!Object.keys(patch).length)return json({error:"Informe ao menos um indicador"},400);
 const period=month+"-01";
 const {data:old,error:readError}=await db.from("producao_registros").select(select).eq("farm_id",farmId).eq("periodo",period).maybeSingle();
 if(readError)return json({error:"Não foi possível verificar registro anterior"},500);
 if(old&&old.segmento!==segment)return json({error:"O registro pertence a outro segmento. Solicite revisão."},409);
 // Require the version displayed in Campo; avoid overwriting concurrent changes.
 if((old?.updated_at??null)!==(body.expected_updated_at??null))return json({error:"Registro atualizado em outro atendimento. Recarregue os dados antes de salvar."},409);
 const stamp=new Date().toISOString();
 const merged={...(old?.dados||{}),...patch};
 const write=old?db.from("producao_registros").update({dados:merged,origem:"especialista",updated_at:stamp}).eq("id",old.id).eq("farm_id",farmId).eq("updated_at",old.updated_at):db.from("producao_registros").insert({farm_id:farmId,periodo:period,segmento:segment,dados:merged,origem:"especialista",updated_at:stamp});
 const {data:record,error}=await write.select(select).maybeSingle();
 if(error?.code==="23505"||(!error&&!record))return json({error:"Registro modificado. Recarregue os dados."},409);
 if(error)return json({error:"Não foi possível salvar os indicadores"},500);
 return json({record});
});
