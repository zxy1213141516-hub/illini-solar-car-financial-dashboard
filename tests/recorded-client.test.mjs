import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import * as Analytics from '../public/recorded-analytics.mjs';
import * as Finance from '../public/finance-v2.mjs';
import { readFileSync } from 'node:fs';
class Node {
 constructor(tag='div',text=''){this.tag=tag;this.textContent=text;this.children=[];this.style={};this.value='';this.attrs={};this.events={};this.classes=new Set();this.classList={add:x=>this.classes.add(x),remove:x=>this.classes.delete(x)};}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(k,v){this.attrs[k]=v;}
 addEventListener(k,v){this.events[k]=v;}
 querySelector(s){return find(this,n=>s==='.'+n.className);}
 showModal(){this.open=true;}
 close(){this.open=false;this.events.close?.();}
 remove(){this.removed=true;}
}
const find=(n,fn)=>fn(n)?n:n.children.map(c=>find(c,fn)).find(Boolean);
const text=n=>n.textContent+' '+n.children.map(text).join(' ');
function setup(responses){
 const ids=Object.fromEntries(['overview','vehicles','expenses','budgets','sponsorship','data','modal','mimg','mtext','empty','checks','refresh','update','vyear'].map(x=>[x,new Node()]));
 const body=new Node(),foot=new Node();let selected=[];ids.checks.querySelectorAll=()=>selected.map(value=>({value}));
 const document={body,getElementById:id=>ids[id],createElement:t=>new Node(t),querySelector:s=>s==='.foot'?foot:null,querySelectorAll:s=>s==='dialog'?body.children.filter(n=>n.tag==='dialog'):[]};
 const window={illiniVehicles:[['argo','Argo',1,'2026','race','Official car','authentic-photo','source']]};
 const ctx=vm.createContext({Analytics,Finance,document,window,setTimeout,Option:class extends Node {constructor(text,value){super('option',text);this.value=value;}},fetch:async()=>{const r=responses.shift();if(r instanceof Error)throw r;return Response.json(r.body||{}, {status:r.status||200});},Date,Intl,console});
 vm.runInContext(readFileSync(new URL('../public/recorded-integration.js',import.meta.url),'utf8').replace(/^import .*;$/gm,''),ctx);
 return {ids,window,body,select:x=>selected=x,tick:()=>new Promise(r=>setImmediate(r))};
}
function data(){return {dataMode:'recorded-source',lastUpdated:'2026-10-31T12:00:00.000Z',lastSuccessfulSync:'2026-10-31T12:00:00.000Z',sheets:{
 Expenses_Imported:Array.from({length:57},(_,i)=>({'Time':'Original Time','Item':'Item '+i,'Description':i===7?'<img src=x onerror=alert(1)>':'source text','Price':'$25.00','Sponsored':'Maybe','Subteam':i%2?'Electrical':'Mechanical','Category':'Parts','Payment Method':'University','Source Row':String(i+2)})),
 Sponsorship_Imported:[{'Project':'Project A','Company':'Fictional Partner','Date Confirmed':'2026-10-01','Monetary':'100','In-Kind':'200','Total':'300','ISC/University':'ISC','Received/Pending':'Needs review','Source Row':'3'}],
 Budgets_Clean:[{'Item':'Fictional budget','Allocated':'10','Official Budget':'20','Spent':'3','Remaining':'7','Source Row':'4'}]}};}
test('all source columns and original values display; search, pagination, sort and detail are interactive',async()=>{
 const h=setup([{body:data()}]);await h.tick();const expenses=h.ids.expenses,wrap=expenses.children[3],table=wrap.children[2].children[0],tbody=table.children[1],controls=wrap.children[0],pager=wrap.children[3];
 assert.match(text(expenses),/Recorded Expenses/);assert.match(text(expenses),/Payment Method/);assert.equal(tbody.children.length,50);assert.match(text(pager),/Page 1 of 2/);
 pager.children[2].onclick();assert.equal(tbody.children.length,7);assert.match(text(pager),/Page 2 of 2/);
 const search=controls.children.find(n=>n.type==='search');search.value='onerror';search.events.input();assert.equal(tbody.children.length,1);assert.match(text(tbody),/<img src=x onerror=alert\(1\)>/);
 tbody.children[0].children.at(-1).children[0].onclick();assert.ok(h.body.children[0].open);assert.match(text(h.body.children[0]),/Original Time/);
 search.value='';search.events.input();table.children[0].children[0].children[1].children[0].onclick();assert.match(text(tbody.children[0]),/Item 0/);
 assert.match(text(h.ids.sponsorship),/Received\/Pending/);assert.match(text(h.ids.sponsorship),/Needs review/);assert.match(text(h.ids.budgets),/Current Approved Budget/);assert.match(text(h.ids.budgets),/Calculated Remaining/);
});
test('failed refresh retains old snapshot with error; unauthorized refresh clears records and open detail',async()=>{
 const h=setup([{body:data()},new Error('network'),{status:403}]);await h.tick();h.ids.refresh.onclick();await h.tick();assert.match(text(h.ids.expenses),/Connection failed/);assert.match(text(h.ids.expenses),/Item 0/);
 h.ids.refresh.onclick();await h.tick();assert.ok(!text(h.ids.expenses).includes('Item 0'));assert.ok(!text(h.ids.overview).includes('57'));assert.match(text(h.ids.expenses),/Source data unavailable/);
});
test('vehicles without mapped finances do not open empty details; mapped vehicles retain authentic photos',async()=>{
 const h=setup([{body:data()}]);await h.tick();h.window.openConnectedVehicle('argo');assert.ok(!h.ids.modal.classes.has('open'));assert.equal(h.window.compareConnectedVehicles,undefined);
 const d=data();d.sheets.Expenses_Imported[0]['Vehicle ID']='argo';d.sheets.Expenses_Imported[0]['Vehicle Mapping Status']='Confirmed';d.sheets.Expenses_Imported[0]['Vehicle Evidence']='Reviewed';
 const mapped=setup([{body:d}]);await mapped.tick();mapped.window.openConnectedVehicle('argo');assert.equal(mapped.ids.mimg.src,'authentic-photo');assert.match(text(mapped.ids.mtext),/\$25.00/);assert.ok(mapped.ids.modal.classes.has('open'));
});

test('confirmed V2 overview and charts replace unconfirmed budget basis without replacing the original theme',async()=>{
 const d=data();d.sheets.Expenses_Imported[0].Time='2026-10-01';const h=setup([{body:d}]);await h.tick();
 assert.match(text(h.ids.overview),/Total Budget/);assert.match(text(h.ids.overview),/Budget Remaining/);assert.match(text(h.ids.overview),/Price breakdown by Subteam/);assert.match(text(h.ids.overview),/\$1,425.00/);
 assert.equal(h.ids.overview.children.at(-1),h.ids.vehicles);assert.equal(h.ids.vehicles.className,'overview-vehicles');assert.ok(!text(h.ids.overview).includes('Budget utilization'));assert.match(text(h.ids.sponsorship),/Sponsorship Over Time/);assert.match(text(h.ids.sponsorship),/\$300/);assert.ok(!find(h.ids.overview,n=>n.className==='dc'));assert.ok(find(h.ids.overview,n=>n.className==='donut-summary'));assert.match(text(h.ids.budgets),/Current Approved Budget/);assert.match(text(h.ids.expenses),/Export CSV/);
});

test('time charts select years and scroll monthly columns with top value labels and no vertical axis',async()=>{
 const d=data();d.sheets.Expenses_Imported[0].Time='2025-01-01';d.sheets.Expenses_Imported[1].Time='2026-10-07';
 const h=setup([{body:d}]);await h.tick();const page=h.ids.expenses,years=find(page,n=>n.className==='chart-years');
 assert.match(text(years),/2025/);assert.match(text(years),/2026/);assert.ok(!find(page,n=>n.className==='chart-months'));
 assert.ok(!find(page,n=>n.className==='chart-axis'));assert.ok(find(page,n=>n.className==='chart-value'));assert.ok(find(page,n=>n.className==='chart-scroll'));
 years.children.find(n=>n.textContent==='2025').onclick();assert.match(text(page),/Jan/);assert.match(text(page),/Dec/);assert.match(text(page),/\$25/);
});

test('English calendar selects a date and filters records; expense KPI row is removed',async()=>{
 const d=data();d.sheets.Expenses_Imported[0].Time='2026-10-01';const h=setup([{body:d}]);await h.tick();
 const expenses=h.ids.expenses,picker=find(expenses,n=>n.className==='btn date-picker-button');assert.ok(picker);picker.onclick();
 const dialog=h.body.children.at(-1),controls=find(dialog,n=>n.className==='date-calendar-controls');controls.children[0].value='9';controls.children[1].value='2026';controls.children[0].onchange();
 assert.match(text(dialog),/Select date/);assert.match(text(dialog),/October/);find(dialog,n=>n.attrs['aria-label']==='2026-10-01').onclick();
 assert.match(text(expenses),/1 matching records/);assert.ok(!find(expenses,n=>n.className==='card kpi'));
});

test('sponsorship has four KPIs, stacked charts with combined values, and a filtered sponsor count by the table',async()=>{
 const d=data();d.sheets.Sponsorship_Imported.push({...d.sheets.Sponsorship_Imported[0],Project:'Project B',Company:'Second Partner',Monetary:'50','In-Kind':'25',Total:'75','Received/Pending':'Pending','Source Row':'4'});
 const h=setup([{body:d}]);await h.tick();const page=h.ids.sponsorship,analytics=page.children[2],stats=analytics.children[0];
 assert.equal(stats.children.length,4);assert.deepEqual(stats.children.map(n=>n.children[0].textContent),['Monetary Sponsorship','In-Kind Contributions','Received Monetary','Pending Monetary']);
 assert.match(text(analytics.children[1]),/Sponsorship Over Time/);assert.match(text(analytics.children[2]),/Sponsorship by Project/);assert.match(text(analytics.children[2]),/\$300/);assert.match(text(analytics.children[2]),/\$75/);
 assert.ok(!text(stats).includes('Confirmed'));assert.ok(!text(stats).includes('Unknown'));assert.match(text(page.children[3]),/2 sponsors/);assert.match(text(h.ids.data),/Unknown sponsorship status/);
 const search=find(page.children[3],n=>n.type==='search');search.value='Second Partner';search.events.input();assert.match(text(page.children[3]),/1 sponsors/);assert.match(text(analytics),/\$75/);assert.ok(!text(analytics).includes('$300'));
});
