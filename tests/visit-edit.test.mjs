import test from 'node:test'
import assert from 'node:assert/strict'
import {visitEditPatch,canEditVisit} from '../src/lib/visitEdit.js'
test('editing cannot change visit identity, farm or seller',()=>{const p=visitEditPatch({id:'new',farmId:'other',sellerId:'other',visitDate:'2026-12-01',outcome:'neutra',notes:' revised ',visitPurpose:'pos_venda',outcomeReasons:['acompanhamento']});assert.equal(p.notes,'revised');assert.equal(p.visit_date,'2026-12-01');assert.equal(p.next_visit_date,null);for(const k of ['id','farm_id','seller_id','created_at'])assert.equal(Object.hasOwn(p,k),false)})
test('ownership and synchronization guard',()=>{assert.equal(canEditVisit({sellerId:'a',pending:false},'a'),true);assert.equal(canEditVisit({sellerId:'a'},'b'),false);assert.equal(canEditVisit({sellerId:'a',pending:true},'a'),false);assert.equal(canEditVisit(null,'a'),false)})
