import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {validateRecorded} from '../server/recorded-data.mjs';
const code=readFileSync(new URL('../public/records-import.gs',import.meta.url),'utf8');
const ac='1GKmWrCAOJX8m7irpcRJ4ol1v9yJH1GD4XDuZOEHoonE',sp='1k6LiWTZtofUspLnDOvNyQGCTCPTHaCvBtGeCahPDscM';
function setup(){
 const eh=['Time','User','Final Approver','Item','Description','Price','Sponsored','Link','Why','Subteam','Category Mech','Category Elec','Category Business','Category Race','Payment Method','SSC FA24 Category','SSC SP25 Category','SSC FA25 Category'];
 const expense=(name,price,payment='Busey')=>['Mar 16, 2025, 12:01:42\u00a0AM','PRIVATE USER','PRIVATE APPROVER',name,'Test description',price,'','https://example.test/purchase','Test reason','Mechanical','Parts','Parts','','',payment,'Item 2','',''];
 const ex=[eh,expense('Part A','25.00'),expense('Planned','10.00','NOT BOUGHT YET')];
 const account=Array.from({length:40},()=>Array(15).fill(''));account[0].splice(9,6,'$ Allocated','$Reallocated','Official Reallocated','$Spent','$Remaining','Official remaining');
 for(const [start,end] of [[2,11],[14,33],[37,40]])for(let n=start;n<=end;n++)account[n-1].splice(8,7,'Item '+n,'100','200','300','25','175','275');
 account[12][8]='Summary';account[12][11]='3000';account[34][8]='N/A';account[34][11]='6000';
 function sheet(rows,gid){return {getLastRow:()=>rows.length,getSheetId:()=>gid,getRange:(r,c,n,w)=>({getDisplayValues:()=>Array.from({length:n},(_,i)=>Array.from({length:w},(_,j)=>String(rows[r-1+i]?.[c-1+j]??'')))})};}
 const sponsor=(calypso)=>{const head=calypso?['Company','Contact','Contact Name','Date Confirmed','Responsible Contact','Monetary','In-Kind','Total','ISC/University','Recieved/Pending','Responsible Person','LOI Signed','Or Info Sent']:['Company','Contact','Contact Name','Date Confirmed','Monetary','In-Kind','Total','ISC/University','Recieved/Pending','Responsible Person','LOI Signed','LOI Uploaded'];const record=calypso?['Test Sponsor','PRIVATE CONTACT','PRIVATE NAME','05/08/2025','PRIVATE PERSON','15','20','35','ISC','Pending','PRIVATE PERSON','TRUE','FALSE']:['Test Sponsor','PRIVATE CONTACT','PRIVATE NAME','05/08/2026','30','40','70','ISC','Received','PRIVATE PERSON','TRUE','TRUE'];return [[],[],head,record,['','','','','','','0','','','','FALSE','FALSE']];};
 const originals={[ac]:{getSheetByName:n=>n==='Spending Form'?sheet(ex,511159065):n==='Accounts'?sheet(account,2065716306):null},[sp]:{getSheetByName:n=>sheet(sponsor(n==='Calypso'),n==='Calypso'?0:1)}};
 const own={};function ownSheet(name){const obj={rows:[],getDataRange:()=>({getDisplayValues:()=>obj.rows}),getMaxRows:()=>10000,getMaxColumns:()=>100,clearContents:()=>{obj.rows=[];},setFrozenRows:()=>{},getRange:()=>({setValues:rows=>{obj.rows=rows;}})};own[name]=obj;return obj;}
 const ss={getId:()=> 'own-consolidation',getSheetByName:n=>own[n]||null,insertSheet:n=>ownSheet(n)};
 const ctx=vm.createContext({SpreadsheetApp:{openById:id=>originals[id]},Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(_,value)=>[...createHash('sha256').update(value).digest()]},Date,console});vm.runInContext(code,ctx);
 return {ss,own,ex,originals,build:()=>ctx.buildRecordedV2_(ss),ctx};
}
test('one V2 adapter reads originals without writes, respects Calypso shifted columns, excludes budget summaries and private contacts',()=>{
 const h=setup(),sheets=JSON.parse(JSON.stringify(h.build()));
 assert.equal(sheets.Expenses_Imported.length,2);assert.equal(sheets.Budgets_Clean.length,34);assert.equal(sheets.Sponsorship_Imported.length,3);
 assert.equal(sheets.Expenses_Imported[1]['Record Type'],'Planned');assert.equal(sheets.Expenses_Imported[0].Category,'Parts');assert.equal(sheets.Budgets_Clean[0].Remaining,'275');assert.equal(sheets.Budgets_Clean[0]['Current Approved Budget'],'300');
 const cal=sheets.Sponsorship_Imported.find(r=>r.Project==='Calypso');assert.equal(cal.Monetary,'15');assert.equal(cal['In-Kind'],'20');assert.equal(cal['Received/Pending'],'Pending');assert.equal(cal['LOI Uploaded'],'');assert.equal(cal['Confirmation Status'],'');
 assert.ok(!JSON.stringify(sheets).includes('PRIVATE'));assert.ok(h.own.Vehicle_Mapping);assert.ok(h.own.Sponsorship_Verification);
 validateRecorded({schemaVersion:2,dataMode:'recorded-source',batchId:'fixture-batch-00000001',lastUpdated:new Date().toISOString(),sheets});
 const oldID=sheets.Expenses_Imported[0]['Expense ID'];h.ex.splice(1,0,h.ex.pop());const next=h.build();assert.equal(next.Expenses_Imported.find(r=>r.Item==='Part A')['Expense ID'],oldID);
});
test('manual mappings persist across refresh and changed source headers reject import before replacing normalized sheets',()=>{
 const h=setup(),sheets=h.build(),id=sheets.Expenses_Imported[0]['Expense ID'];h.own.Vehicle_Mapping.rows.push(['Expense',id,'argo','Confirmed','Reviewed by team']);const next=h.build();assert.equal(next.Expenses_Imported[0]['Vehicle ID'],'argo');assert.equal(h.own.Vehicle_Mapping.rows.length,2);
 const before=h.own.Expenses_Imported.rows;h.ex[0][5]='Unexpected new column';assert.throws(()=>h.build(),/headers changed/);assert.equal(h.own.Expenses_Imported.rows,before);
});
test('date parser excludes invalid calendar dates and ambiguous non-date values',()=>{const h=setup();assert.equal(h.ctx.recordedDate_('2025-02-30'),'');assert.equal(h.ctx.recordedDate_('recieved'),'');assert.equal(h.ctx.recordedDate_('Mar 16, 2025, 12:01:42\u00a0AM'),'2025-03-16');});
