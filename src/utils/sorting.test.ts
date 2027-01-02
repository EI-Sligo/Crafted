import {test} from 'node:test';import assert from 'node:assert';
import {sortItems,ts} from './sorting';
const items=[{n:'a',price:50,likes:2,d:'2027-01-01',km:10},{n:'b',price:10,likes:9,d:'2027-01-02',km:2}];
test('sorting keys',()=>{
 assert.equal(sortItems(items,'price_asc',{price:x=>x.price})[0].n,'b');
 assert.equal(sortItems(items,'price_desc',{price:x=>x.price})[0].n,'a');
 assert.equal(sortItems(items,'most_liked',{likes:x=>x.likes})[0].n,'b');
 assert.equal(sortItems(items,'nearest',{distanceKm:x=>x.km})[0].n,'b');
 assert.equal(sortItems(items,'newest',{date:x=>ts(x.d)})[0].n,'b');});
