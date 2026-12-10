import test from 'node:test';
import assert from 'node:assert/strict';
import {amount,total,groups,months,positiveGroups,sourceMonth} from '../public/recorded-analytics.mjs';
test('strict source amount parsing preserves credits and zero without inventing amounts from text',()=>{
 for(const [input,expected] of [['$1,234.50',123450],['-$25.00',-2500],['($25.00)',-2500],['USD 100',10000],['0',0],['',null],['-',null],['25 pending',null],['€25',null],['1,23',null],['1.234',null],['(-5)',null]])assert.equal(amount(input),expected,input);
});
test('cards, category and subteam source charts reconcile; credits are separate from the positive donut',()=>{
 const rows=[{Price:'$100',Category:'A',Subteam:'Electrical'},{Price:'($10)',Category:'A',Subteam:'Mechanical'},{Price:'0',Category:'B',Subteam:'Electrical'},{Price:'pending',Category:'B',Subteam:'Mechanical'}];
 assert.deepEqual(total(rows,'Price'),{cents:9000,parsed:3,missing:1,complete:false});
 for(const field of ['Category','Subteam'])assert.equal(groups(rows,field,'Price').reduce((n,r)=>n+(r.cents??0),0),9000);
 const d=positiveGroups(rows,'Category','Price');assert.equal(d.positive.cents,10000);assert.equal(d.credits.cents,-1000);assert.equal(d.positive.cents+d.credits.cents,d.all.cents);
 assert.equal(total([{Price:''}],'Price').cents,null);assert.equal(total([{Price:'0'}],'Price').cents,0);
});
test('source month trend uses explicit ISO/US dates and reports unplaced records',()=>{
 assert.equal(sourceMonth('2026-02-30'),null);assert.equal(sourceMonth('10/01/2026 12:00 PM'),'2026-10');assert.equal(sourceMonth('Unknown'),null);
 const rows=[{Time:'2026-10-01',Price:'100'},{Time:'10/15/2026',Price:'-20'},{Time:'unknown',Price:'5'}];
 const m=months(rows,'Time',['Price']);assert.equal(m.unplaced,1);assert.equal(m.rows[0].values[0].cents,8000);
});
