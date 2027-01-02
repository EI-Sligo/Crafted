import {test} from 'node:test';import assert from 'node:assert';
import {standardTerms,isFullName,TERMS_DISCLAIMER} from './termsTemplates';
test('standard terms cover deposit expiry cancellation variations payment',()=>{
 const q=standardTerms('quotation');for(const w of ['30 days','deposit','cancel','variation','14 days'])assert.ok(q.toLowerCase().includes(w),w);
 assert.ok(standardTerms('invoice').includes('14 days'));
 assert.ok(standardTerms('variation').includes('only go ahead after you approve'));
 assert.ok(TERMS_DISCLAIMER.includes('solicitor'));});
test('full name needs two words',()=>{assert.equal(isFullName('Declan'),false);assert.equal(isFullName('Declan McMorrow'),true);assert.equal(isFullName('  Mary  Ann Smith '),true);});
