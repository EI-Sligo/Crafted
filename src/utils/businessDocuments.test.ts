import {test} from 'node:test';import assert from 'node:assert';
import {computeTotals,effectiveStatus} from './businessDocuments';
test('VAT totals mixed rates',()=>{const t=computeTotals([{description:'Labour',qty:2,unit:'hr',unitPrice:50,vatRate:13.5},{description:'Materials',qty:1,unit:'item',unitPrice:100,vatRate:23}]);assert.equal(t.subtotal,200);assert.equal(t.vat,36.5);assert.equal(t.total,236.5);});
test('reverse charge zero VAT + RCT deduction',()=>{const t=computeTotals([{description:'Subcontract',qty:1,unit:'job',unitPrice:1000,vatRate:23}],{reverseCharge:true,rctRate:20});assert.equal(t.vat,0);assert.equal(t.rctDeduction,200);assert.equal(t.amountDue,800);});
test('overdue computed',()=>{assert.equal(effectiveStatus({doc_type:'invoice',status:'sent',due_date:'2020-01-01'}),'overdue');assert.equal(effectiveStatus({doc_type:'invoice',status:'paid',due_date:'2020-01-01'}),'paid');});
