import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { D1 } from './helpers/d1.mjs';
import { RECORD_COLUMNS, RECORD_LIMIT, RECORD_CELL_LIMIT, validateRecorded, ingestRecorded, readRecorded } from '../server/recorded-data.mjs';
import { signatureFor } from '../server/expense-sync.mjs';
import { copySiteAccess } from '../server/sync-setup.mjs';
import { recordedPage } from '../server/recorded-page.mjs';
const now=Date.parse('2026-10-31T12:00:00.000Z'), user={userId:'scoped-owner',email:'owner@example.test'};
const environment=()=>({DB:new D1(),EXPENSES_SYNC_SECRET:randomBytes(32).toString('base64url'),EXPENSES_READER_EMAILS:user.email,RECORDS_IMPORT_ENABLED:'true'});
function fixture(){return {dataMode:'recorded-source',batchId:randomUUID(),lastUpdated:new Date(now).toISOString(),sheets:Object.fromEntries(Object.entries(RECORD_COLUMNS).map(([name,columns])=>[name,[Object.fromEntries(columns.map(c=>[c,c==='Time'?'10/30/2026 3:45 PM':c==='Price'?'($25.00)':c==='Source Row'?'17':c==='Received/Pending'?'Needs review':'Fictional sample']))]]))};}
const get=()=>new Request('https://dashboard.test/api/records');
async function signed(e,data,options={}){const body=options.body??JSON.stringify(data),time=String(options.time??now),id=randomUUID();return new Request('https://dashboard.test/api/sync/records',{method:'POST',body,headers:{'content-type':'application/json','x-sync-timestamp':time,'x-sync-request-id':id,'x-sync-signature':await signatureFor(options.secret??e.EXPENSES_SYNC_SECRET,time,id,body)}});}
test('records require explicit reader identity even with fictional public flag enabled',async()=>{
 const e={...environment(),FICTIONAL_TEST_PUBLIC_READ:'true'};
 assert.equal((await readRecorded(get(),e,null)).status,401);
 assert.equal((await readRecorded(get(),e,{userId:'other',email:'other@example.test'})).status,403);
 assert.equal((await readRecorded(get(),e,{userId:'different',email:'OWNER@example.test'})).status,200);
 const spoof=new Request(get().url+'?email='+user.email,{headers:{'x-email':user.email}});
 assert.equal((await readRecorded(spoof,e,null)).status,401);
});
test('signed whole-batch import preserves all source values and exact retry never appends',async()=>{
 const e=environment(),d=fixture(),r=await signed(e,d);
 assert.equal((await ingestRecorded(r.clone(),e,now)).status,200);
 assert.equal((await ingestRecorded(r.clone(),e,now+1000)).status,200);
 const response=await readRecorded(get(),e,user),data=await response.json();
 assert.deepEqual(data.sheets,d.sheets);assert.equal(data.batchId,d.batchId);assert.equal(response.headers.get('Cache-Control'),'private, no-store');assert.equal(response.headers.get('Access-Control-Allow-Origin'),null);
 assert.ok(!JSON.stringify(data).includes(e.EXPENSES_SYNC_SECRET));
});
test('all three source changes become active together; stale/conflicting snapshots preserve prior data',async()=>{
 const e=environment(),d=fixture();await ingestRecorded(await signed(e,d),e,now);
 const newer=fixture();newer.lastUpdated=new Date(now+2000).toISOString();Object.values(newer.sheets).forEach(rows=>rows[0][Object.keys(rows[0])[0]]='Updated');
 assert.equal((await ingestRecorded(await signed(e,newer,{time:now+2000}),e,now+2000)).status,200);
 assert.equal((await ingestRecorded(await signed(e,d,{time:now+2000}),e,now+2000)).status,409);
 const conflict=structuredClone(newer);conflict.batchId=randomUUID();
 assert.equal((await ingestRecorded(await signed(e,conflict,{time:now+2000}),e,now+2000)).status,409);
 assert.deepEqual((await (await readRecorded(get(),e,user)).json()).sheets,newer.sheets);
});
test('invalid source fields, signature, expiry, size or disabled imports cannot replace valid data',async()=>{
 const e=environment(),d=fixture();await ingestRecorded(await signed(e,d),e,now);
 const bad=structuredClone(d);delete bad.sheets.Budgets_Clean;
 assert.equal((await ingestRecorded(await signed(e,bad),e,now)).status,400);
 assert.equal((await ingestRecorded(await signed(e,d,{secret:'incorrect'}),e,now)).status,401);
 assert.equal((await ingestRecorded(await signed(e,d,{time:now-400000}),e,now)).status,401);
 assert.equal((await ingestRecorded(await signed(e,d,{body:' '.repeat(RECORD_LIMIT+1)}),e,now)).status,413);
 assert.equal((await ingestRecorded(await signed(e,d),{...e,RECORDS_IMPORT_ENABLED:'false'},now)).status,503);
 assert.deepEqual((await (await readRecorded(get(),e,user)).json()).sheets,d.sheets);
 const extra=fixture();extra.sheets.Expenses_Imported[0].PrivateBankDetails='No';assert.throws(()=>validateRecorded(extra,now));
 const missing=fixture();delete missing.sheets.Expenses_Imported[0].Time;assert.throws(()=>validateRecorded(missing,now));
});
test('857 / 117 / 35 fictional rows import in one snapshot without relying on Source Row uniqueness',async()=>{
 const e=environment(),d=fixture();for(const [name,count] of [['Expenses_Imported',857],['Sponsorship_Imported',117],['Budgets_Clean',35]])d.sheets[name]=Array.from({length:count},()=>structuredClone(d.sheets[name][0]));
 const response=await ingestRecorded(await signed(e,d),e,now);assert.equal(response.status,200);assert.deepEqual((await response.json()).rowCounts,{Expenses_Imported:857,Sponsorship_Imported:117,Budgets_Clean:35});
});
test('storage failures preserve valid batch and do not expose internal details',async()=>{
 const e=environment();await ingestRecorded(await signed(e,fixture()),e,now);e.DB.prepare=()=>{throw Error('private-db-info');};
 const r=await ingestRecorded(await signed(e,fixture()),e,now);assert.equal(r.status,503);assert.ok(!(await r.text()).includes('private-db-info'));
 assert.equal((await readRecorded(get(),e,user)).status,503);
});
test('private Site service token is copied only by approved owner after same-origin checks',async()=>{
 const e={...environment(),EXPENSES_SETUP_EMAILS:user.email,RECORDS_SITE_ACCESS_TOKEN:'service-test-token'};
 const r=()=>new Request('https://dashboard.test/api/sync/site-access',{method:'POST',headers:{origin:'https://dashboard.test','content-type':'application/json'},body:'{}'});
 assert.equal((await copySiteAccess(r(),e,null)).status,401);assert.equal((await copySiteAccess(r(),e,{userId:'reader',email:'other@example.test'})).status,403);
 assert.equal((await (await copySiteAccess(r(),e,user)).json()).secret,'service-test-token');
 const cross=new Request(r(),{headers:{origin:'https://evil.test','content-type':'application/json'}});assert.equal((await copySiteAccess(cross,e,user)).status,403);
});
test('recorded HTML preserves original vehicle photos, navigation and theme; excludes fictional data controllers',()=>{
 const original=readFileSync(new URL('../dashboard.html',import.meta.url),'utf8'),html=recordedPage(original);
 assert.equal(html.match(/<style>([\s\S]*?)<\/style>/)[1],original.match(/<style>([\s\S]*?)<\/style>/)[1]);
 assert.ok(html.includes('IMG_9585-1440w.jpg'));assert.ok(html.includes('id="vehicles"'));assert.ok(html.includes('/responsive.css'));assert.ok(html.includes('/mobile-layout.js'));
 for(const controller of ['expenses-integration.js','budgets-integration.js','sponsorship-integration.js','unified-finance.js'])assert.ok(!html.includes(controller));
 assert.ok(html.includes('/recorded-integration.js'));
});
test('validation diagnostics identify source position without logging cell contents or credentials',async()=>{
 const e=environment(),d=fixture();d.sheets.Expenses_Imported[0].Description='PRIVATE-DESCRIPTION-'+String.fromCharCode(11);
 const warnings=[],warn=console.warn;console.warn=x=>warnings.push(x);
 try{
  const r=await ingestRecorded(await signed(e,d),e,now),body=await r.json();
  assert.equal(r.status,400);assert.deepEqual(body.diagnostic,{code:'CELL_CONTROL_CHARACTER',sheet:'Expenses_Imported',row:2,column:'Description'});
  assert.equal(warnings.length,1);assert.ok(!warnings[0].includes('PRIVATE-DESCRIPTION'));assert.ok(!warnings[0].includes(e.EXPENSES_SYNC_SECRET));
  const long=fixture();long.sheets.Budgets_Clean[0].Item='x'.repeat(RECORD_CELL_LIMIT+1);
  const result=await (await ingestRecorded(await signed(e,long),e,now)).json();assert.equal(result.diagnostic.code,'CELL_TOO_LONG');
 }finally{console.warn=warn;}
});

test('long source description imports intact rather than being truncated or rejected at 4000 characters',async()=>{
 const e=environment(),d=fixture();
 const description='Fictional technical source description. '.repeat(1300);
 assert.ok(description.length>4000 && description.length<=RECORD_CELL_LIMIT);
 d.sheets.Expenses_Imported[0].Description=description;
 assert.equal((await ingestRecorded(await signed(e,d),e,now)).status,200);
 assert.equal((await (await readRecorded(get(),e,user)).json()).sheets.Expenses_Imported[0].Description,description);
});
test('explicit real-data public flag allows only reads, remains reversible, and never grants writes or owner tokens',async()=>{
 const e={...environment(),RECORDS_PUBLIC_READ:'true',RECORDS_SITE_ACCESS_TOKEN:'private-service-token'};
 const d=fixture();assert.equal((await ingestRecorded(await signed(e,d),e,now)).status,200);
 const response=await readRecorded(get(),e,null),data=await response.json();
 assert.equal(response.status,200);assert.equal(data.publicRead,true);assert.deepEqual(data.sheets,d.sheets);
 assert.equal(response.headers.get('Cache-Control'),'private, no-store');
 assert.ok(!JSON.stringify(data).includes(e.EXPENSES_SYNC_SECRET));assert.ok(!JSON.stringify(data).includes(e.RECORDS_SITE_ACCESS_TOKEN));
 assert.equal((await readRecorded(get(),{...e,RECORDS_PUBLIC_READ:'false'},null)).status,401);
 assert.equal((await readRecorded(get(),{...e,RECORDS_PUBLIC_READ:'TRUE'},null)).status,401);
 assert.equal((await readRecorded(new Request(get(),{method:'POST'}),e,null)).status,405);
 assert.equal((await ingestRecorded(await signed(e,d,{secret:'wrong'}),e,now)).status,401);
 const setup=new Request('https://dashboard.test/api/sync/site-access',{method:'POST',headers:{origin:'https://dashboard.test','content-type':'application/json'},body:'{}'});
 assert.equal((await copySiteAccess(setup,e,null)).status,401);
});

test('V2 schema activates atomically, logs one successful batch, and rejects legacy downgrade or duplicate IDs',async()=>{
 const e=environment(),d=fixture();d.schemaVersion=2;
 for(const [name,idField] of [['Expenses_Imported','Expense ID'],['Sponsorship_Imported','Sponsorship ID'],['Budgets_Clean','Budget ID']])d.sheets[name][0][idField]='example-id';
 assert.equal((await ingestRecorded(await signed(e,d),e,now)).status,200);
 assert.equal((await ingestRecorded(await signed(e,d),e,now)).status,200);
 const result=await (await readRecorded(get(),e,user)).json();assert.equal(result.schemaVersion,2);assert.equal(result.syncHistory.length,1);assert.equal(result.syncHistory[0].status,'Succeeded');
 const old=fixture();old.lastUpdated=new Date(now+1000).toISOString();assert.equal((await ingestRecorded(await signed(e,old,{time:now+1000}),e,now+1000)).status,409);
 const duplicate=structuredClone(d);duplicate.batchId=randomUUID();duplicate.sheets.Expenses_Imported.push({...duplicate.sheets.Expenses_Imported[0]});assert.equal((await ingestRecorded(await signed(e,duplicate),e,now)).status,400);
 const after=await (await readRecorded(get(),e,user)).json();assert.equal(after.batchId,d.batchId);assert.ok(after.syncHistory.some(r=>r.status==='Failed'));assert.ok(!JSON.stringify(after.syncHistory).includes('Fictional sample'));
});
