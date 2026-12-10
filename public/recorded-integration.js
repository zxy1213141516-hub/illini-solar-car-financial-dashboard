import * as Analytics from "./recorded-analytics.mjs";
import * as Finance from "./finance-v2.mjs";
// Original field names and display values. No inferred settlement or cash flow.
const $ = id => document.getElementById(id);
const SOURCES = {
  expenses: ['Expenses_Imported',['Time','Item','Description','Price','Sponsored','Subteam','Category','Payment Method','Source Row']],
  sponsorship: ['Sponsorship_Imported',['Project','Company','Date Confirmed','Monetary','In-Kind','Total','ISC/University','Received/Pending','Source Row']],
  budgets: ['Budgets_Clean',['Item','Funding Period','Current Approved Budget','Recorded Spending','Calculated Remaining','Fiscal Year','Subteam','Source Row']],
};
let state=null, error='', busy=false;
const views=new Map();
const embeddedVehicles=document.getElementById('vehicles');
if(embeddedVehicles){
 embeddedVehicles.className='overview-vehicles';
 const heading=embeddedVehicles.querySelector('.vhero');if(heading){heading.className='head';heading.replaceChildren(el('h2','Vehicles'));}
 document.querySelector('[data-p="vehicles"]')?.remove();
 document.getElementById('compare')?.remove();
}

const money=n=>n===null||n===undefined?'Data Pending':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100);
const colors=['#ff6b26','#314d75','#7d93b3','#a6b4c9','#d5dde9'];
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;}
function note(text){const n=el('div',text,'notice');n.hidden=!text;return n;}
function button(text,fn){const b=el('button',text,'btn');b.type='button';b.onclick=fn;return b;}
function card(label,value,hint){const n=el('article',undefined,'card kpi');n.append(el('div',label,'lab'),el('div',value,'val'));return n;}
function info(){return error;}
function openDetails(record,columns){
  const dialog=el('dialog');dialog.style.cssText='border:1px solid var(--l);border-radius:16px;padding:24px;width:min(600px,90vw);max-height:85vh;overflow:auto';
  dialog.append(el('h2','Source record'));
  for(const c of [...new Set([...columns,...Object.keys(record)])]){dialog.append(el('b',c),el('p',record[c]??''));}
  const kind=record.Company?'Sponsorship':record['Official Budget']!==undefined?'Budget':'Expense',url=Finance.sourceURL(record,kind);if(url){const a=el('a','Open original record','btn');a.href=url;a.target='_blank';a.rel='noopener';dialog.append(a);}if(/^https:\/\//i.test(record['Purchase Link']||'')){const a=el('a','Open purchase link','btn');a.href=record['Purchase Link'];a.target='_blank';a.rel='noopener';dialog.append(a);}
  dialog.append(button('Close',()=>dialog.close()));dialog.addEventListener('close',()=>dialog.remove());document.body.append(dialog);dialog.showModal();
}
function register(id){
  const page=$(id),[source,columns]=SOURCES[id];page.replaceChildren();
  const head=el('div',undefined,'head'),text=el('div');text.append(el('h1',id==='expenses'?'Recorded Expenses':id==='budgets'?'Budgets':'Sponsorship'));
  head.append(text,button('Refresh',load));page.append(head,note(info()));
  const analytics=el('div');analytics.className='recorded-analytics';page.append(analytics);
  const wrap=el('article',undefined,'card pad'),controls=el('div',undefined,'filter'),search=el('input',undefined,'search');search.type='search';search.placeholder=id==='expenses'?'Search transactions':id==='budgets'?'Search budget items':'Search sponsors';search.setAttribute('aria-label','Search '+source);
  const field=el('select',undefined,'select');field.setAttribute('aria-label','Filter column');field.append(new Option('Filter column',''));columns.forEach(c=>field.append(new Option(c,c)));
  const value=el('input',undefined,'search');value.placeholder='Column contains…';value.setAttribute('aria-label','Column filter text');
  const range={};
  function rangeInput(key,type,label){
   const input=el('input',undefined,'search');input.type='text';input.inputMode='numeric';input.placeholder='YYYY-MM-DD';input.setAttribute('aria-label',label+' date (YYYY-MM-DD)');input.setAttribute('pattern','[0-9]{4}-[0-9]{2}-[0-9]{2}');
   const wrap=el('label',label+' '),fieldWrap=el('span',undefined,'date-field'),picker=button('Calendar',()=>{if(!input.disabled)openDatePicker(input,()=>{index=0;draw();});});picker.className='btn date-picker-button';picker.setAttribute('aria-label','Choose '+label.toLowerCase()+' date');picker.disabled=id==='budgets';
   fieldWrap.append(input,picker);wrap.append(fieldWrap);controls.append(wrap);range[key]=input;input.oninput=()=>{input.setCustomValidity?.(input.value&&!Finance.dateKey({Time:input.value})?'Enter a valid date as YYYY-MM-DD.':'');index=0;draw();};
  }
  rangeInput('from','date','From');rangeInput('to','date','To');
  if(id==='budgets'){for(const input of Object.values(range)){input.disabled=true;input.title='Budget dates are not available in the source data.';}}
  const selects={};
  const fs=[];
  for(const key of fs){const select=el('select',undefined,'select');select.setAttribute('aria-label',key);select.append(new Option('All '+key,''));selects[key]=select;select.onchange=()=>{index=0;draw();};controls.append(select);}
  controls.classList.add('expense-controls');search.classList.add('expense-search');controls.append(search);controls.style.marginBottom='18px';wrap.append(controls);
  const counter=el('p'),tw=el('div',undefined,'tw'),table=el('table',undefined,'table'),thead=el('thead'),tr=el('tr'),tbody=el('tbody');
  let sort=null,descending=false,index=0;
  columns.forEach(c=>{const th=el('th'),b=button(c,()=>{descending=sort===c?!descending:false;sort=c;index=0;draw();});th.append(b);tr.append(th);});tr.append(el('th','Details'));thead.append(tr);table.append(thead,tbody);tw.append(table);wrap.append(counter,tw);
  const exportButton=button('Export CSV',()=>exportCSV(currentRows,columns,source));
  let currentRows=[];
  const pager=el('div',undefined,'filter'),prev=button('Previous',()=>{index--;draw();}),next=button('Next',()=>{index++;draw();}),position=el('span');pager.style.marginTop='16px';pager.append(prev,position,next);pager.append(exportButton);wrap.append(pager);page.append(wrap);
  function draw(){
    const base=id==='expenses'?Finance.model(state||{}).expenses:id==='budgets'?Finance.model(state||{}).allocations.map(b=>({...b,'Recorded Spending':b.spent===null?null:b.spent/100,'Calculated Remaining':b.remaining===null?null:b.remaining/100})):(state?.sheets?.[source]||[]);
    for(const [key,select] of Object.entries(selects)){const selected=select.value;let options=base.flatMap(r=>key==='Category'?Finance.categories(r):key==='Vehicle'?[Finance.mappedVehicle(r)||'Unassigned']:key==='Receipt status'?[Finance.status(r)]:key==='Type'?[...(Analytics.amount(r.Monetary)!==null?['Monetary']:[]),...(Analytics.amount(r['In-Kind'])!==null?['In-Kind']:[])]:[String(r[key]||'Unassigned')]);select.replaceChildren(new Option('All '+key,''));[...new Set(options)].sort().forEach(v=>select.append(new Option(v,v)));select.value=options.includes(selected)?selected:'';}
    const boundFrom=Finance.dateKey({Time:range.from?.value}),boundTo=Finance.dateKey({Time:range.to?.value});
    const rows=base.filter(row=>Object.entries(selects).every(([key,input])=>!input.value||(key==='Category'?Finance.categories(row).includes(input.value):key==='Vehicle'?(Finance.mappedVehicle(row)||'Unassigned')===input.value:key==='Receipt status'?Finance.status(row)===input.value:key==='Type'?Analytics.amount(row[input.value])!==null:String(row[key]||'Unassigned')===input.value))&&(!boundFrom||Finance.dateKey(row)>=boundFrom)&&(!boundTo||(Finance.dateKey(row)&&Finance.dateKey(row)<=boundTo))&&(!range.min?.value||(Analytics.amount(row.Price)!==null&&Analytics.amount(row.Price)>=Number(range.min.value)*100))&&(!range.max?.value||(Analytics.amount(row.Price)!==null&&Analytics.amount(row.Price)<=Number(range.max.value)*100))&&Object.values(row).some(c=>String(c??'').toLowerCase().includes(search.value.toLowerCase()))&&(!field.value||String(row[field.value]??'').toLowerCase().includes(value.value.toLowerCase())));
    currentRows=rows;
    if(sort)rows.sort((a,b)=>{const numeric=['Price','Monetary','In-Kind','Total','Current Approved Budget','Recorded Spending','Calculated Remaining'].includes(sort),x=numeric?Analytics.amount(a[sort]):null,y=numeric?Analytics.amount(b[sort]):null;return (numeric&&x!==null&&y!==null?x-y:String(a[sort]??'').localeCompare(String(b[sort]??''),undefined,{numeric:true}))*(descending?-1:1);});
    const pages=Math.max(1,Math.ceil(rows.length/50));index=Math.max(0,Math.min(index,pages-1));tbody.replaceChildren();
    rows.slice(index*50,index*50+50).forEach(record=>{const row=el('tr');columns.forEach(c=>{const cell=el('td',record[c]??'');if(c==='Description'){cell.style.cssText='max-width:360px;overflow:hidden;text-overflow:ellipsis';}row.append(cell);});const td=el('td');td.append(button('View',()=>{if(id==='budgets')budgetDetails(record);else openDetails(record,columns);}));row.append(td);tbody.append(row);});
    if(!rows.length){const row=el('tr'),td=el('td','No matching source records.');td.colSpan=columns.length+1;row.append(td);tbody.append(row);}
    renderV2Analytics(analytics,id,rows);
    counter.textContent=rows.length+' matching records / '+(state?.sheets?.[source]?.length??0)+' source records';if(id==='sponsorship'){counter.className='table-summary';counter.append(el('span',Finance.sponsorSummary(rows).sponsors+' sponsors','sponsor-count'));}position.textContent='Page '+(index+1)+' of '+pages;prev.disabled=index===0;next.disabled=index+1>=pages;
    for(const [i,th] of [...tr.children].entries())if(i<columns.length)th.setAttribute('aria-sort',sort===columns[i]?(descending?'descending':'ascending'):'none');
  }
  [search,field,value].forEach(n=>n.addEventListener(n===field?'change':'input',()=>{index=0;draw();}));views.set(id,draw);draw();
}
function panel(title,subtitle){const n=el('article',undefined,'card pad'),head=el('div',undefined,'ph'),copy=el('div');copy.append(el('h3',title));if(Finance.PERIODS.includes(subtitle))copy.append(el('p',subtitle));head.append(copy);n.append(head);return n;}
function metric(label,result,hint){return card(label,money(result.cents));}
const trendSelection=new Map();
const compactMoney=n=>n===null?'—':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',notation:'compact',maximumFractionDigits:1}).format(n/100);
function chart(box,rows,series,scroll=false){
 if(!rows.length){box.append(el('p','No data'));return;}
 const wrap=el('div',undefined,'finance-chart'),plot=el('div',undefined,'chart-plot');
 const amounts=rows.flatMap(r=>r.values.map(v=>v.cents).filter(v=>v!==null));let high=Math.max(0,...amounts),low=Math.min(0,...amounts);if(high===low)high=low+100;
 const padding=(high-low)*.2;high+=padding;if(low<0)low-=padding;
 const span=high-low,position=v=>(high-v)/span*100;
 const baseline=el('div',undefined,'chart-zero');baseline.style.top=position(0)+'%';plot.append(baseline);
 const groups=el('div',undefined,'chart-groups');groups.style.gridTemplateColumns='repeat('+rows.length+',minmax(0,1fr))';
 for(const row of rows){const group=el('div',undefined,'chart-group');group.style.gridTemplateColumns='repeat('+series.length+',minmax(0,1fr))';
  row.values.forEach((value,i)=>{const lane=el('div',undefined,'chart-lane'),bar=el('button',undefined,'chart-bar'),n=value.cents,description=row.label+' · '+series[i]+': '+money(n)+(value.missing?' (partial)':'');bar.type='button';bar.title=description;bar.setAttribute('aria-label',description);bar.style.background=colors[i%colors.length];bar.style.borderRadius=n<0?'0 0 5px 5px':'5px 5px 0 0';
   if(n===null){bar.style.display='none';}else {bar.style.top=position(Math.max(0,n))+'%';bar.style.height=Math.max(.6,Math.abs(n)/span*100)+'%';}
   const label=el('span',compactMoney(n)+(value.missing&&n!==null?'*':''),'chart-value');label.style.top=(n===null?position(0):position(n))+'%';label.title=description;lane.append(bar,label);bar.onclick=()=>openDetails(Object.fromEntries(series.map((name,j)=>[name,money(row.values[j].cents)])),series);group.append(lane);
  });group.append(el('span',row.label,'chart-x-label'));groups.append(group);
 }
 plot.append(groups);if(scroll){const viewport=el('div',undefined,'chart-scroll');viewport.setAttribute('tabindex','0');viewport.setAttribute('aria-label','Monthly chart — scroll horizontally');viewport.append(plot);wrap.classList.add('monthly-chart');wrap.append(viewport);}else wrap.append(plot);box.append(wrap);
 const legend=el('div',undefined,'chart-legend');series.forEach((name,i)=>{const key=el('span',name);key.style.color=colors[i%colors.length];legend.append(key);});box.append(legend);
}
function trend(title,rows,dateColumn,columns){
 const valid=rows.map(r=>({...r,[dateColumn]:Finance.dateKey(r)})).filter(r=>r[dateColumn]);
 const years=[...new Set(valid.map(r=>r[dateColumn].slice(0,4)))].sort(),box=panel(title);
 if(!years.length){box.append(el('p','No dated records'));return box;}
 const saved=trendSelection.get(title),selection=saved&&years.includes(saved.year)?saved:{year:years.at(-1)};trendSelection.set(title,selection);
 const controls=el('div',undefined,'chart-controls'),buttons=el('div',undefined,'chart-years'),canvas=el('div');
 function draw(){buttons.replaceChildren();canvas.replaceChildren();for(const year of years){const b=button(year,()=>{selection.year=year;draw();});b.className='btn chart-choice'+(selection.year===year?' active':'');b.setAttribute('aria-pressed',String(selection.year===year));buttons.append(b);}
  const filtered=valid.filter(r=>r[dateColumn].startsWith(selection.year+'-'));
  const buckets=Array.from({length:12},(_,i)=>{const group=filtered.filter(r=>Number(r[dateColumn].slice(5,7))===i+1);return {label:new Date(Date.UTC(2000,i,1)).toLocaleString('en-US',{month:'short',timeZone:'UTC'}),values:columns.map(c=>{const sum=group.length?Analytics.total(group,c):{cents:null,missing:0};if(c==='Contribution Value')sum.missing+=group.filter(r=>r['Contribution Partial']).length;return sum;})};});
  canvas.append(el('div',selection.year,'chart-period'));chart(canvas,buckets,columns,true);
 }
 controls.append(buttons);box.append(controls,canvas);draw();return box;
}
function donut(rows,field,column){
  const model=Analytics.positiveGroups(rows,field,column),box=panel(column+' breakdown by '+field,'Positive source amounts · credits and missing values are shown separately'),layout=el('div',undefined,'donutrow'),disc=el('div',undefined,'donut'),legend=el('div',undefined,'keys');
  const total=model.positive.cents??0;let angle=0;const segments=[];
  for(const [i,g] of model.groups.entries()){const next=angle+g.cents/Math.max(total,1)*100;segments.push(colors[i%colors.length]+' '+angle+'% '+next+'%');angle=next;const row=el('div',undefined,'key'),name=el('span'),dot=el('i',undefined,'d');dot.style.background=colors[i%colors.length];name.append(dot,el('span',g.label));row.append(name,el('b',money(g.cents)));legend.append(row);}
  disc.style.background=segments.length?'conic-gradient('+segments.join(',')+')':'#eef1f6';const summary=el('div',undefined,'donut-summary');summary.append(el('span','Total shown'),el('b',model.positive.cents===null?'Data Pending':money(total)));legend.append(summary);disc.setAttribute('role','img');disc.setAttribute('aria-label','Positive '+column+' by '+field+': '+model.groups.map(g=>g.label+' '+money(g.cents)).join(', '));layout.append(disc,legend);box.append(layout);
  if(model.credits.parsed)box.append(el('p','Credits: '+money(model.credits.cents)));
  return box;
}
function horizontal(rows,field,column,title){
 const breakdown=field==='Subteam'&&column==='Price',order=['Mechanical','Electrical','Ops/BaM','Strategy & Telemetry','Race'],palette=['#4472c4','#f39b3c','#449d88','#9775d7','#87919f'];
 const normalized=breakdown?(rows||[]).map(r=>{const raw=Finance.clean(r[field]),key=raw.toLowerCase().replace(/\s+/g,'');return {...r,[field]:order.find(name=>name.toLowerCase().replace(/\s+/g,'')===key)||raw||'Unassigned'};}):rows;
 const grouped=Analytics.groups(normalized,field,column),values=breakdown?[...order.map(label=>grouped.find(g=>g.label===label)||{label,cents:0}),...grouped.filter(g=>!order.includes(g.label))]:grouped;
 const box=panel(breakdown?'Spending Breakdown':title||column+' by '+field),max=Math.max(1,...values.map(v=>Math.abs(v.cents??0)));
 for(const value of values){const row=el('div',undefined,breakdown?'spending-breakdown-row':'');row.style.marginBlock='14px';if(breakdown&&value.label==='Race')row.classList.add('race-separator');
  const label=el('div',undefined,'split');label.append(el('span',value.label),el('b',money(value.cents)));const track=el('div',undefined,'track'),fill=el('div',undefined,'fill');fill.style.width=(Math.abs(value.cents??0)/max*100)+'%';if(breakdown)fill.style.background=palette[order.indexOf(value.label)]||'#60749c';else if((value.cents??0)<0)fill.style.background='var(--r)';track.append(fill);row.append(label,track);box.append(row);
 }
 if(breakdown){const total=el('div',undefined,'spending-breakdown-total');total.append(el('b','Total Recorded Expenses'),el('div',money(Analytics.total(rows,column).cents)));box.append(total);}
 return box;
}
function render(){const foot=document.querySelector('.foot');if(foot){foot.replaceChildren();foot.hidden=true;}overview();Object.keys(SOURCES).forEach(id=>{if(views.has(id)){views.get(id)();const notice=$(id).querySelector('.notice');notice.textContent=info();notice.hidden=!info();}else register(id);});management();syncVehicleCards();$('update').textContent=error?'Connection failed':state?.lastSuccessfulSync?'Last sync · '+new Date(state.lastSuccessfulSync).toLocaleString('en-US'):'Not yet synchronized';}
async function load(){if(busy)return;busy=true;try{const r=await fetch('/api/records',{credentials:'same-origin',cache:'no-store'});if(!r.ok){if(r.status===401||r.status===403){state=null;views.clear();$('modal').classList.remove('open');document.querySelectorAll('dialog').forEach(n=>n.remove());}throw Error('Read failed');}const d=await r.json();if(d.dataMode!=='recorded-source'||!d.sheets)throw Error('No recorded source batch');state=d;error='';}catch{error=state?'Connection failed — showing the last fetched source batch.':'Source data unavailable. Please refresh or contact the owner.';}finally{busy=false;render();}}
window.renderConnectedOverview=overview;window.renderConnectedExpenses=()=>views.get('expenses')?.();window.renderConnectedBudgets=()=>views.get('budgets')?.();window.renderConnectedSponsorship=()=>views.get('sponsorship')?.();window.openConnectedVehicle=vehicle;
document.querySelectorAll('.notice').forEach(n=>n.remove());const foot=document.querySelector('.foot');if(foot){foot.replaceChildren();foot.hidden=true;}
const menu=document.getElementById('menu');if(menu){document.body.append(menu);menu.classList.add('standalone-menu');}
$('refresh').onclick=load;
const vyear=$('vyear');if(vyear){vyear.hidden=true;vyear.style.display='none';}
load();

function exportCSV(rows,columns,name){
 const keys=[...new Set([...columns,...rows.flatMap(r=>Object.keys(r).filter(k=>!['rows','approved','spent','remaining','invalid','reconciliation'].includes(k)))])];
 const cell=v=>'"'+String(v??'').replace(/^[=+@\t\r-]/,"'$&").replaceAll('"','""')+'"';
 const csv='\uFEFF'+[keys,...rows.map(r=>keys.map(k=>r[k]))].map(row=>row.map(cell).join(',')).join('\r\n');
 const a=el('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download=name+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function balance(m,title='Budget balance'){
 const box=panel(title,'Approved budget minus related recorded expenses · summaries excluded');
 const rows=[{label:'Recorded Spending',Price:m.spent},{label:'Remaining Budget',Price:m.remaining}].map(r=>({...r,Price:r.Price===null?null:r.Price/100}));
 if(m.spent===null||m.remaining===null){box.append(note('Data Pending'));return box;}
 if(m.remaining<0)box.append(note('Over budget by '+money(-m.remaining)));
 const ring=donut(rows,'label','Price');for(const child of [...ring.children].slice(1))box.append(child);return box;
}
function overview(){
 const p=$('overview');p.replaceChildren();const head=el('div',undefined,'head'),copy=el('div');copy.append(el('h1','Financial Overview'));head.append(copy,button('Refresh',load));p.append(head,note(info()));if(!state){if(embeddedVehicles)p.append(embeddedVehicles);return;}
 const m=Finance.model(state),spend=Analytics.total(m.expenses,'Price'),stats=el('div',undefined,'grid4');
 stats.append(card('Total Budget',money(m.approved),'SSC FA24 + SSC SP25 + SSC FA25 · approved detail only'),metric('Recorded Expenses',spend,'All recorded purchases · not a payment total'),card('Budget Remaining',money(m.remaining),m.hasMapping?'Approved budget − budget-matched recorded expenses':'Approved budget − source Accounts Spent · enhanced sync pending'));
 p.append(stats);
 const grid=el('div',undefined,'grid2');grid.append(donut(m.expenses,'Subteam','Price'),balance(m));p.append(grid);if(embeddedVehicles)p.append(embeddedVehicles);


}
function combinedContribution(r){
 const cash=Analytics.amount(r.Monetary),kind=Analytics.amount(r['In-Kind']);
 return {...r,'Contribution Value':cash===null&&kind===null?null:((cash??0)+(kind??0))/100,'Contribution Partial':[r.Monetary,r['In-Kind']].some(v=>Finance.clean(v)&&Analytics.amount(v)===null)};
}
function renderV2Analytics(node,id,rows){
 node.replaceChildren();const stats=el('div',undefined,'grid4');node.append(stats);if(!state)return;
 if(id==='expenses'){
  node.replaceChildren();
  const grid=el('div',undefined,'grid2');grid.append(horizontal(rows,'Subteam','Price'),trend('Recorded Expenses over Time',rows,'Time',['Price']));node.append(grid);
 }else if(id==='budgets'){
  const full=Finance.model(state),keys=new Set(rows.map(r=>Finance.recordId(r,'Budget'))),items=full.allocations.filter(r=>keys.has(Finance.recordId(r,'Budget')));
  const sum=k=>items.some(r=>r[k]===null)?null:items.reduce((a,r)=>a+r[k],0),m={approved:sum('approved'),spent:sum('spent'),remaining:sum('remaining')};
  stats.append(card('Current Approved Budget',money(m.approved),'Official Reallocated · detail only'),card('Recorded Spending',money(m.spent),full.hasMapping?'Unique matched purchases':'Source Accounts Spent'),card('Remaining Budget',money(m.remaining),'Approved − matched spending'),card('Over budget',items.filter(r=>r.remaining!==null&&r.remaining<0).length,'Items with negative official remaining'));
 }else{
  const s=Finance.sponsorSummary(rows);
  stats.append(card('Monetary Sponsorship',money(s.total)),metric('In-Kind Contributions',Analytics.total(rows,'In-Kind')),card('Received Monetary',money(s.received)),card('Pending Monetary',money(s.pending)));
  const contributions=rows.map(combinedContribution);
  const timeline=trend('Sponsorship Over Time',contributions,'Date Confirmed',['Contribution Value']);timeline.classList.add('sponsorship-timeline');
  const projects=horizontal(contributions,'Project','Contribution Value','Sponsorship by Project');projects.classList.add('sponsorship-projects');node.append(timeline,projects);

 }
 node.style.marginBottom='18px';
}
function budgetDetails(record){
 const b=Finance.model(state||{}).allocations.find(x=>Finance.recordId(x,'Budget')===Finance.recordId(record,'Budget'));if(!b)return;
 const fields={...Object.fromEntries(Object.entries(record).filter(([k])=>!['rows','approved','spent','remaining','invalid','reconciliation'].includes(k))),'Calculated Recorded Spending':money(b.spent),'Calculated Remaining':money(b.remaining),'Related purchase count':state.schemaVersion===2?b.rows.length:'Enhanced sync required'};
 openDetails(fields,Object.keys(fields));const dialog=document.querySelector('dialog:last-of-type');if(state.schemaVersion===2){for(const r of b.rows){const row=el('p');row.append(button((r.Item||'Purchase')+' · '+money(Analytics.amount(r.Price)),()=>openDetails(r,Object.keys(r))));dialog?.append(row);}}
}
function syncVehicleCards(){
 const m=Finance.model(state||{}),available=new Set([...m.expenses,...m.allocations].map(r=>Finance.mappedVehicle(r).toLowerCase()).filter(Boolean));
 document.querySelectorAll('#vgrid [data-v]').forEach(card=>{const hasData=available.has(card.dataset.v.toLowerCase());card.classList.toggle('has-financial-details',hasData);const action=card.querySelector('.vehicle-details');if(action){action.hidden=!hasData;action.disabled=!hasData;}});
}
function vehicle(id){
 const v=(window.illiniVehicles||[]).find(x=>x[0]===id);if(!v)return;const all=Finance.model(state||{}),rows=all.expenses.filter(r=>Finance.mappedVehicle(r).toLowerCase()===id.toLowerCase()),bs=all.allocations.filter(r=>Finance.mappedVehicle(r).toLowerCase()===id.toLowerCase());
 if(!rows.length&&!bs.length)return;
 $('mimg').src=v[6];$('mimg').alt=v[1]+' official photograph';const text=$('mtext');text.replaceChildren(el('h2',v[1]+' · Generation '+v[2]),el('p',v[5]));const approved=bs.length?bs.reduce((a,b)=>b.approved===null?NaN:a+b.approved,0):null,spent=rows.length?Analytics.total(rows,'Price'):null;
 text.append(card('Vehicle Budget',money(Number.isFinite(approved)?approved:null),'Explicit confirmed mappings only'),card('Vehicle Recorded Expenses',money(spent?.cents),'Unmapped expenses excluded'),card('Vehicle Remaining Budget',money(bs.length&&bs.every(b=>b.remaining!==null)?bs.reduce((a,b)=>a+b.remaining,0):null),'Approved minus related spending'));
 if(!rows.length&&!bs.length)text.append(note('Data Pending'));else {text.append(horizontal(rows,'Subteam','Price'));for(const r of rows)text.append(button((r.Item||'Purchase')+' · '+money(Analytics.amount(r.Price)),()=>openDetails(r,Object.keys(r))));}
 $('modal').classList.add('open');
}
function management(){
 const p=$('data');p.replaceChildren(el('div','Data Management','head'),note(error||(state?.publicRead?'Connected':'Connected')));
 const box=panel('Source synchronization','Original team spreadsheets are read only.');box.append(el('p','Last successful sync: '+(state?.lastSuccessfulSync?new Date(state.lastSuccessfulSync).toLocaleString('en-US'):'Not yet synchronized')),el('p','Source exported: '+(state?.lastUpdated||'Not available')));
 Object.values(SOURCES).forEach(([source])=>box.append(el('p',source+': '+(state?.sheets?.[source]?.length??'Data Pending')+' source records')));if(state)box.append(el('p','Recorded purchases: '+Finance.model(state).expenses.length+' · Planned: '+Finance.model(state).planned.length+' · Approved budget detail: '+Finance.budgets(state).length));
 const history=el('details');history.append(el('summary','Sync history (latest 50 attempts)'));for(const r of state?.syncHistory||[])history.append(el('p',new Date(r.received_at).toLocaleString('en-US')+' · '+r.status+(r.error_code?' · '+r.error_code:'')));if(!state?.syncHistory?.length)history.append(el('p','No sync history'));box.append(history);
 const a=el('a','Owner synchronization setup','btn');a.href='/sync-setup';box.append(a);p.append(box);if(!state)return;
 const planned=Finance.model(state).planned;if(planned.length){const d=el('details');d.append(el('summary','Planned / not purchased · '+planned.length+' excluded records'));for(const r of planned)d.append(button((r.Item||'Planned purchase')+' · '+money(Analytics.amount(r.Price)),()=>openDetails(r,Object.keys(r))));p.append(d);}
 const issues=Finance.quality(state),quality=panel('Data quality',issues.length+' review items'),groups=new Map();for(const issue of issues){if(!groups.has(issue.reason))groups.set(issue.reason,[]);groups.get(issue.reason).push(issue);}
 const sponsorshipStatus=Finance.sponsorSummary(state.sheets?.Sponsorship_Imported||[]);quality.append(el('p','Unknown sponsorship status: '+sponsorshipStatus.counts.Unknown+' records · '+money(sponsorshipStatus.unknown)));
 for(const [reason,items] of groups){const d=el('details');d.style.marginBlock='12px';d.append(el('summary',reason+' · '+items.length));for(const i of items){const line=el('p',i.kind+' · row '+i.row+' · '+i.name+' ');if(i.url){const link=el('a','Original');link.href=i.url;link.target='_blank';link.rel='noopener';line.append(link);}d.append(line);}quality.append(d);}quality.append(button('Export quality report',()=>exportCSV(issues,['kind','row','name','field','reason','url'],'data-quality')));p.append(quality);
}

function openDatePicker(input,onSelect){
 const dialog=el('dialog',undefined,'date-dialog'),title=el('h2','Select date'),controls=el('div',undefined,'date-calendar-controls'),month=el('select',undefined,'select'),year=el('input',undefined,'search'),grid=el('div',undefined,'date-calendar-grid');
 let selected=Finance.dateKey({Time:input.value}),cursor=selected?new Date(selected+'T12:00:00Z'):new Date();
 const initialYear=cursor.getUTCFullYear(),initialMonth=cursor.getUTCMonth();
 for(let i=0;i<12;i++)month.append(new Option(new Date(Date.UTC(2000,i,1)).toLocaleString('en-US',{month:'long',timeZone:'UTC'}),String(i)));
 month.value=String(initialMonth);month.setAttribute('aria-label','Month');year.type='number';year.min='1900';year.max='2100';year.value=String(initialYear);year.setAttribute('aria-label','Year');
 function draw(){
  const y=Number(year.value),m=Number(month.value);if(!Number.isInteger(y)||y<1900||y>2100)return;grid.replaceChildren();
  ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].forEach(day=>grid.append(el('span',day,'calendar-weekday')));
  const offset=new Date(Date.UTC(y,m,1)).getUTCDay(),days=new Date(Date.UTC(y,m+1,0)).getUTCDate();for(let i=0;i<offset;i++)grid.append(el('span',''));
  for(let day=1;day<=days;day++){const iso=y+'-'+String(m+1).padStart(2,'0')+'-'+String(day).padStart(2,'0'),b=button(day,()=>{input.value=iso;input.setCustomValidity?.('');onSelect();dialog.close();});b.className='btn calendar-day'+(selected===iso?' active':'');b.setAttribute('aria-label',iso);grid.append(b);}
 }
 month.onchange=draw;year.oninput=draw;controls.append(month,year);const footer=el('div',undefined,'date-calendar-footer');footer.append(button('Clear',()=>{input.value='';input.setCustomValidity?.('');onSelect();dialog.close();}),button('Cancel',()=>dialog.close()));
 dialog.append(title,controls,grid,footer);dialog.addEventListener('close',()=>dialog.remove());document.body.append(dialog);draw();dialog.showModal();
}
