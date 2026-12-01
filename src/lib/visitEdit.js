// Only editable visit fields may be written. The visit ID, farm, author and creation date never change.
export function visitEditPatch(data){
 return {visit_date:data.visitDate,outcome:data.outcome,notes:String(data.notes??'').trim(),visit_purpose:data.visitPurpose||null,outcome_reasons:Array.isArray(data.outcomeReasons)?data.outcomeReasons:[],related_product_id:data.relatedProductId||null,next_visit_date:data.nextVisitDate||null}
}
export function canEditVisit(visit,userId){return !!userId&&visit?.sellerId===userId&&!visit.pending}
