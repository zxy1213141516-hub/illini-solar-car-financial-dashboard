/** Replace the full contents of RecordedDashboard.gs with this file.
 * Reads original team spreadsheets only; refreshes normalized tabs in YOUR own spreadsheet.
 * Keep importFinancialData() and createBudgetsClean() unchanged.
 * Script Properties already used: DASHBOARD_SYNC_URL, DASHBOARD_SYNC_SECRET.
 * New property: DASHBOARD_SITE_ACCESS_TOKEN from the owner /sync-setup page.
 * Call syncRecordedDashboard() AFTER your two import functions finish.
 * No records, amounts, or secrets are written to logs or a public Drive file.
 */
function syncRecordedDashboard() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const base = props.getProperty('DASHBOARD_SYNC_URL');
    const secret = props.getProperty('DASHBOARD_SYNC_SECRET');
    const access = props.getProperty('DASHBOARD_SITE_ACCESS_TOKEN');
    if (!base || !/^https:\/\/[^/?#]+\/api\/sync\/expenses$/.test(base) || !secret || secret.length < 43 || !access) {
      throw new Error('Configure DASHBOARD_SYNC_URL, DASHBOARD_SYNC_SECRET and DASHBOARD_SITE_ACCESS_TOKEN in Script Properties.');
    }
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) throw new Error('Run this from the spreadsheet-bound script.');
    const sheets = buildRecordedV2_(ss);
    const payload = {schemaVersion:2,dataMode:'recorded-source',batchId:Utilities.getUuid(),lastUpdated:new Date().toISOString(),sheets:sheets};
    const body = JSON.stringify(payload);
    if (Utilities.newBlob(body).getBytes().length > 1536*1024) throw new Error('Import exceeds 1.5 MiB; dashboard unchanged. Ask for batch upload support.');
    const time = String(Date.now()), id = Utilities.getUuid();
    const signature = Utilities.computeHmacSha256Signature(time+'\n'+id+'\n'+body,secret,Utilities.Charset.UTF_8)
      .map(function(b){return ('0'+((b+256)%256).toString(16)).slice(-2);}).join('');
    const endpoint = base.replace(/\/api\/sync\/expenses$/, '/api/sync/records');
    const options = {method:'post',contentType:'application/json',payload:body,followRedirects:false,muteHttpExceptions:true,
      headers:{'OAI-Sites-Authorization':'Bearer '+access,'X-Sync-Timestamp':time,'X-Sync-Request-Id':id,'X-Sync-Signature':signature}};
    for (let attempt=0;attempt<3;attempt++) {
      let response;
      try { response = UrlFetchApp.fetch(endpoint,options); }
      catch(e) {if(attempt===2)throw new Error('Dashboard synchronization network failure.');Utilities.sleep(1000);continue;}
      const code = response.getResponseCode();
      if(code>=200 && code<300){
        let result;try{result=JSON.parse(response.getContentText());}catch(e){throw new Error('Unexpected dashboard response.');}
        if(result.ok!==true || result.batchId!==payload.batchId)throw new Error('Dashboard did not confirm this batch.');
        Object.keys(sheets).forEach(function(name){if(result.rowCounts[name]!==sheets[name].length)throw new Error('Dashboard row count mismatch.');});
        ss.toast('Dashboard synchronized: '+sheets.Expenses_Imported.length+' expenses, '+sheets.Sponsorship_Imported.length+' sponsorship records, '+sheets.Budgets_Clean.length+' budget items.');
        return;
      }
      if((code===429||code>=500)&&attempt<2){Utilities.sleep(1000);continue;}
      throw new Error('Dashboard rejected the import (HTTP '+code+'). Previous batch remains active.');
    }
  } finally {lock.releaseLock();}
}

function buildRecordedV2_(ss) {
  const accountingId='1GKmWrCAOJX8m7irpcRJ4ol1v9yJH1GD4XDuZOEHoonE';
  const sponsorshipId='1k6LiWTZtofUspLnDOvNyQGCTCPTHaCvBtGeCahPDscM';
  if(ss.getId()===accountingId||ss.getId()===sponsorshipId)throw new Error('Use your consolidation spreadsheet, never an original team spreadsheet.');
  const accounting=SpreadsheetApp.openById(accountingId),sponsors=SpreadsheetApp.openById(sponsorshipId);
  const mappings=recordedManual_(ss,'Vehicle_Mapping',['Record Type','Record ID','Vehicle ID','Status','Evidence']);
  const confirmations=recordedManual_(ss,'Sponsorship_Verification',['Sponsorship ID','Confirmation Status','Confirmation Evidence','Verified By','Verified At']);
  const budgetMeta=recordedManual_(ss,'Budget_Metadata',['Budget ID','Fiscal Year','Subteam']);
  const sponsorAliases=recordedManual_(ss,'Sponsor_Aliases',['Company','Sponsor ID']);
  function read(book,name,headerRow,required){
    const sheet=book.getSheetByName(name);if(!sheet)throw new Error('Missing original tab: '+name);
    const width=Math.max.apply(null,required.map(function(c){return c[0];}))+1;
    if(sheet.getLastRow()<headerRow)throw new Error('Original source is empty: '+name);
    const rows=sheet.getRange(1,1,sheet.getLastRow(),width).getDisplayValues();
    required.forEach(function(c){if(String(rows[headerRow-1][c[0]]).trim()!==c[1])throw new Error('Original headers changed: '+name+' column '+(c[0]+1));});
    return {sheet:sheet,rows:rows};
  }
  function url(bookId,sheet,row){return 'https://docs.google.com/spreadsheets/d/'+bookId+'/edit#gid='+sheet.getSheetId()+'&range=A'+row;}
  function provenance(record,bookId,sheet,row){record['Source Row']=row;record['Source File ID']=bookId;record['Source Sheet ID']=String(sheet.getSheetId());record['Source URL']=url(bookId,sheet,row);}
  const occurrences={};
  function id(kind,parts){const raw=JSON.stringify(parts),hash=recordedHash_(raw),key=kind+'-'+hash;occurrences[key]=(occurrences[key]||0)+1;return key+'-'+occurrences[key];}
  function vehicle(record,kind,key){const matches=mappings.filter(function(m){return m['Record Type']===kind&&m['Record ID']===key;});if(matches.length>1)throw new Error('Duplicate Vehicle_Mapping key; review '+kind);const m=matches[0];record['Vehicle ID']=m?m['Vehicle ID']:'';record['Vehicle Mapping Status']=m?m.Status:'';record['Vehicle Evidence']=m?m.Evidence:'';}
  const source=read(accounting,'Spending Form',1,[[0,'Time'],[3,'Item'],[4,'Description'],[5,'Price'],[6,'Sponsored'],[7,'Link'],[8,'Why'],[9,'Subteam'],[10,'Category Mech'],[11,'Category Elec'],[12,'Category Business'],[13,'Category Race'],[14,'Payment Method'],[15,'SSC FA24 Category'],[16,'SSC SP25 Category'],[17,'SSC FA25 Category']]);
  const expenses=[];
  source.rows.slice(1).forEach(function(r,index){
    // Do not include private User / Final Approver columns, even in IDs.
    const allowed=[0,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17];
    if(!allowed.some(function(i){return String(r[i]||'').trim()!=='';}))return;
    const record={Time:r[0],Item:r[3],Description:r[4],Price:r[5],Sponsored:r[6],Subteam:r[9],Category:[r[10],r[11],r[12],r[13]].filter(Boolean).filter(function(v,i,a){return a.indexOf(v)===i;}).join(' | '),'Payment Method':r[14]};
    record['Expense ID']=id('Expense',[accountingId,source.sheet.getSheetId()].concat(allowed.map(function(i){return r[i];})));
    record['Purchase Link']=r[7];record.Why=r[8];
    ['Category Mech','Category Elec','Category Business','Category Race'].forEach(function(c,i){record[c]=r[10+i];});
    ['SSC FA24 Category','SSC SP25 Category','SSC FA25 Category'].forEach(function(c,i){record[c]=r[15+i];});
    record['Date ISO']=recordedDate_(r[0]);record['Record Type']=String(r[14]).trim().toUpperCase()==='NOT BOUGHT YET'?'Planned':'Recorded';
    record['Payment Status']='';vehicle(record,'Expense',record['Expense ID']);provenance(record,accountingId,source.sheet,index+2);expenses.push(record);
  });
  // Read I:O only; private cash/reimbursement notes beyond O are never imported.
  const accountSheet=accounting.getSheetByName('Accounts');if(!accountSheet)throw new Error('Missing Accounts tab');
  const accounts=accountSheet.getRange(1,9,Math.max(40,accountSheet.getLastRow()),7).getDisplayValues();
  if(String(accounts[0][1]).trim()!=='$ Allocated'||String(accounts[0][3]).trim()!=='Official Reallocated')throw new Error('Accounts budget headers changed; dashboard preserved.');
  const budgets=[];
  [['SSC FA24',2,11],['SSC SP25',14,33],['SSC FA25',37,40]].forEach(function(block){for(let row=block[1];row<=block[2];row++){
    const r=accounts[row-1],item=String(r[0]||'').trim();if(!item||item.toLowerCase()==='n/a')throw new Error('Approved budget structure changed at row '+row);
    const key='Budget-'+recordedHash_(JSON.stringify([accountingId,block[0],item]));
    const record={Item:item,Allocated:r[1],'Official Budget':r[3],Spent:r[4],Remaining:r[6],'Budget ID':key,'Current Approved Budget':r[3],'Funding Period':block[0],'Row Type':'Detail','Working Reallocated':r[2],'Working Remaining':r[5],'Official Remaining':r[6]};
    const meta=budgetMeta.filter(function(m){return m['Budget ID']===key;});if(meta.length>1)throw new Error('Duplicate Budget_Metadata key');record['Fiscal Year']=meta[0]?meta[0]['Fiscal Year']:'';record.Subteam=meta[0]?meta[0].Subteam:'';
    vehicle(record,'Budget',key);provenance(record,accountingId,accountSheet,row);budgets.push(record);
  }});
  const contributions=[];
  ['Project E','Delos','Calypso'].forEach(function(project){
    const c=project==='Calypso',mon=c?5:4,ink=c?6:5,total=c?7:6,org=c?8:7,status=c?9:8,loi=c?11:10;
    const sheet=read(sponsors,project,3,[[0,'Company'],[3,'Date Confirmed'],[mon,'Monetary'],[ink,'In-Kind'],[total,'Total'],[org,'ISC/University'],[status,'Recieved/Pending'],[loi,'LOI Signed'],[c?12:11,c?'Or Info Sent':'LOI Uploaded']]);
    sheet.rows.slice(3).forEach(function(r,index){if(!String(r[0]||'').trim())return;
      const record={Project:project,Company:r[0],'Date Confirmed':r[3],Monetary:r[mon],'In-Kind':r[ink],Total:r[total],'ISC/University':r[org],'Received/Pending':r[status]};
      const key=id('Sponsorship',[sponsorshipId,project,r[0],r[3],r[mon],r[ink],r[total],r[org],r[status]]);record['Sponsorship ID']=key;record['Date ISO']=recordedDate_(r[3]);record['LOI Signed']=r[loi];record['LOI Uploaded']=c?'':r[11];
      const verified=confirmations.filter(function(m){return m['Sponsorship ID']===key;});if(verified.length>1)throw new Error('Duplicate sponsorship verification key');['Confirmation Status','Confirmation Evidence','Verified By','Verified At'].forEach(function(k){record[k]=verified[0]?verified[0][k]:'';});
      const alias=sponsorAliases.filter(function(m){return m.Company.trim().toLowerCase()===String(r[0]).trim().toLowerCase();});if(alias.length>1)throw new Error('Duplicate Sponsor_Aliases company');record['Sponsor ID']=alias[0]?alias[0]['Sponsor ID']:'';
      vehicle(record,'Sponsorship',key);provenance(record,sponsorshipId,sheet.sheet,index+4);contributions.push(record);
    });
  });
  const result={Expenses_Imported:expenses,Sponsorship_Imported:contributions,Budgets_Clean:budgets};
  Object.keys(result).forEach(function(name){if(!result[name].length||result[name].length>10000)throw new Error('Unexpected source count; dashboard unchanged: '+name);});
  // All sources validate before writing our own normalized sheets. Original books receive no writes.
  Object.keys(result).forEach(function(name){recordedWrite_(ss,name,result[name]);});
  return result;
}
function recordedManual_(ss,name,columns){
  let sheet=ss.getSheetByName(name);if(!sheet){sheet=ss.insertSheet(name);sheet.getRange(1,1,1,columns.length).setValues([columns]);sheet.setFrozenRows(1);return [];}
  const rows=sheet.getDataRange().getDisplayValues(),head=rows[0];columns.forEach(function(c){if(head.indexOf(c)<0||head.lastIndexOf(c)!==head.indexOf(c))throw new Error('Manual mapping headers changed: '+name);});
  return rows.slice(1).filter(function(r){return r.some(function(v){return String(v).trim()!=='';});}).map(function(r){const x={};columns.forEach(function(c){x[c]=r[head.indexOf(c)];});return x;});
}
function recordedWrite_(ss,name,rows){
  const sheet=ss.getSheetByName(name)||ss.insertSheet(name),columns=Object.keys(rows[0]);
  rows.forEach(function(r){Object.keys(r).forEach(function(k){if(columns.indexOf(k)<0)columns.push(k);});});
  if(sheet.getMaxRows()<rows.length+1)sheet.insertRowsAfter(sheet.getMaxRows(),rows.length+1-sheet.getMaxRows());
  if(sheet.getMaxColumns()<columns.length)sheet.insertColumnsAfter(sheet.getMaxColumns(),columns.length-sheet.getMaxColumns());
  // Prevent source text beginning '=' from becoming an executable formula in the consolidation sheet.
  const literal=function(v){return typeof v==='string'&&/^[=+@]/.test(v)?"'"+v:v;};
  sheet.clearContents();sheet.getRange(1,1,rows.length+1,columns.length).setValues([columns].concat(rows.map(function(r){return columns.map(function(k){return literal(r[k]===undefined?'':r[k]);});})));sheet.setFrozenRows(1);
}
function recordedHash_(value){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,value,Utilities.Charset.UTF_8).map(function(b){return ('0'+((b+256)%256).toString(16)).slice(-2);}).join('');}
function recordedDate_(value){
  const s=String(value||'').trim().replace(/\u00a0/g,' ');let m=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[ T])/),y,month,day;
  if(m){y=+m[1];month=+m[2];day=+m[3];}else if((m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:$|\s)/))){y=+m[3];month=+m[1];day=+m[2];}else if((m=s.match(/^([A-Za-z]{3}) (\d{1,2}), (\d{4})/))){month=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(m[1])+1;day=+m[2];y=+m[3];}else return '';
  const d=new Date(Date.UTC(y,month-1,day));if(d.getUTCFullYear()!==y||d.getUTCMonth()+1!==month||d.getUTCDate()!==day)return '';
  return y+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');
}
