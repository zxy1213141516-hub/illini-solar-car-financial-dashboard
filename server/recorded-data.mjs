import { EXTRA_COLUMNS } from '../public/records-schema.mjs';
import { digest, exactKeys } from './expense-sync.mjs';
export const RECORD_COLUMNS = {
  Expenses_Imported: ['Time','Item','Description','Price','Sponsored','Subteam','Category','Payment Method','Source Row'],
  Sponsorship_Imported: ['Project','Company','Date Confirmed','Monetary','In-Kind','Total','ISC/University','Received/Pending','Source Row'],
  Budgets_Clean: ['Item','Allocated','Official Budget','Spent','Remaining','Source Row'],
};
export const RECORD_LIMIT = 1536 * 1024;
// Full source descriptions may be long; the total request remains bounded.
export const RECORD_CELL_LIMIT = 100000;
const reply = (body,status=200) => Response.json(body,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'}});
export function authorizeRecordedReader(request,env,user) {
  if(request.method!=='GET') return reply({error:'Method not allowed.'},405);
  // Explicit owner-approved public reading of recorded financial data.
  // This never grants ingestion, owner setup, or secret access.
  if(env.RECORDS_PUBLIC_READ === 'true') return env.DB ? null : reply({error:'Storage unavailable.'},503);
  // Intentionally independent of the old public fictional-data flag.
  if(!user?.userId) return reply({error:'Sign-in required.'},401);
  const ids=(env.EXPENSES_READER_IDS||'').split(',').map(x=>x.trim()).filter(Boolean);
  const emails=(env.EXPENSES_READER_EMAILS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
  if(!ids.includes(user.userId) && !emails.includes(user.email?.trim().toLowerCase())) return reply({error:'Reader permission required.'},403);
  if(!env.DB) return reply({error:'Storage unavailable.'},503);
  return null;
}
class RecordedValidationError extends Error {
  constructor(code, sheet, row, column) {
    super(code);
    this.diagnostic = {code, ...(sheet ? {sheet} : {}), ...(row ? {row} : {}), ...(column ? {column} : {})};
  }
}
const invalid = (code,sheet,row,column) => { throw new RecordedValidationError(code,sheet,row,column); };
function checkedKeys(value,allowed,sheet,row) {
  try { exactKeys(value,allowed); }
  catch { invalid('INVALID_FIELDS',sheet,row); }
}
export function validateRecorded(input,now=Date.now()) {
  checkedKeys(input,['dataMode','batchId','lastUpdated','sheets','schemaVersion']);
  if(input.schemaVersion!==undefined&&input.schemaVersion!==2)invalid('UNSUPPORTED_SCHEMA');
  if(input.dataMode!=='recorded-source') invalid('INVALID_DATA_MODE');
  if(typeof input.batchId!=='string' || !/^[a-zA-Z0-9-]{16,80}$/.test(input.batchId)) invalid('INVALID_BATCH_ID');
  if(typeof input.lastUpdated!=='string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(input.lastUpdated) || !Number.isFinite(Date.parse(input.lastUpdated)) || new Date(input.lastUpdated).toISOString()!==input.lastUpdated || Date.parse(input.lastUpdated)>now+300000) invalid('INVALID_EXPORT_TIMESTAMP');
  checkedKeys(input.sheets,Object.keys(RECORD_COLUMNS));
  for(const [name,columns] of Object.entries(RECORD_COLUMNS)) {
    const rows=input.sheets[name];
    if(!Array.isArray(rows) || rows.length>10000) invalid('INVALID_ROW_COUNT',name);
    const identifiers=new Set(),idColumn={Expenses_Imported:'Expense ID',Sponsorship_Imported:'Sponsorship ID',Budgets_Clean:'Budget ID'}[name];
    if(input.schemaVersion===2&&!rows.length)invalid('EMPTY_SOURCE',name);
    // Row numbers identify payload positions, not Source Row cell values.
    // Whole-snapshot replacement avoids appending duplicate records.
    for(const [index,row] of rows.entries()) {
      checkedKeys(row,input.schemaVersion===2?[...columns,...EXTRA_COLUMNS[name]]:columns,name,index+2);
      if((input.schemaVersion!==2&&Object.keys(row).length!==columns.length) || columns.some(c=>!Object.hasOwn(row,c))) invalid('MISSING_COLUMN',name,index+2);
      if(input.schemaVersion===2){const key=row[idColumn];if(typeof key!=='string'||!key||identifiers.has(key))invalid('INVALID_OR_DUPLICATE_ID',name,index+2,idColumn);identifiers.add(key);}
      for(const column of Object.keys(row)) {
        const value=row[column];
        if(typeof value==='string') {
          if(value.length>RECORD_CELL_LIMIT) invalid('CELL_TOO_LONG',name,index+2,column);
          if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) invalid('CELL_CONTROL_CHARACTER',name,index+2,column);
        } else if(value!==null && typeof value!=='boolean' && !(typeof value==='number' && Number.isFinite(value) && Math.abs(value)<=Number.MAX_SAFE_INTEGER)) {
          invalid('UNSUPPORTED_CELL_TYPE',name,index+2,column);
        }
      }
    }
  }
  return input;
}
async function bounded(request) {
  const reader=request.body?.getReader(); if(!reader) throw Error('Missing body');
  const parts=[]; let size=0;
  while(true){const {done,value}=await reader.read(); if(done)break; size+=value.length; if(size>RECORD_LIMIT){await reader.cancel();throw Error('Too large');}parts.push(value);}
  const bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.length;}return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}
export async function ingestRecorded(request,env,now=Date.now()) {
  if(request.method!=='POST') return reply({error:'Method not allowed.'},405);
  if(env.RECORDS_IMPORT_ENABLED!=='true' || !env.DB || typeof env.EXPENSES_SYNC_SECRET!=='string' || env.EXPENSES_SYNC_SECRET.length<43) return reply({error:'Recorded import is not enabled.'},503);
  if(request.headers.get('content-type')?.split(';')[0].trim()!=='application/json')return reply({error:'Expected JSON.'},415);
  const time=request.headers.get('x-sync-timestamp')||'', id=request.headers.get('x-sync-request-id')||'', signature=request.headers.get('x-sync-signature')||'';
  if(!/^\d{13}$/.test(time)||Math.abs(now-Number(time))>300000||!/^[a-zA-Z0-9-]{16,80}$/.test(id)||! /^[a-f0-9]{64}$/.test(signature))return reply({error:'Invalid synchronization authentication.'},401);
  let body; try{body=await bounded(request);}catch{return reply({error:'Request exceeds 1.5 MiB or is invalid.'},413);}
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.EXPENSES_SYNC_SECRET),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  const valid=await crypto.subtle.verify('HMAC',key,Uint8Array.from(signature.match(/../g),x=>parseInt(x,16)),new TextEncoder().encode(time+'\n'+id+'\n'+body));
  if(!valid)return reply({error:'Invalid synchronization authentication.'},401);
  let data;try{data=validateRecorded(JSON.parse(body),now);}catch(error){
    // Never log cells, payloads, amounts, credentials, or arbitrary exception text.
    const diagnostic=error instanceof RecordedValidationError ? error.diagnostic : {code:'INVALID_JSON'};
    console.warn(JSON.stringify({event:'recorded-import-rejected',diagnostic}));
    await logRecordedFailure(env,id,now,diagnostic.code);
    return reply({error:'Source data validation failed; previous batch preserved.',diagnostic},400);
  }
  const hash=await digest(JSON.stringify(data)), ms=Date.parse(data.lastUpdated),received=new Date(now).toISOString();
  try {
    const prior=await env.DB.prepare('SELECT content_hash FROM recorded_sync_log WHERE batch_id=? AND status=?').bind(data.batchId,'Succeeded').first();
    if(prior&&prior.content_hash!==hash)return reply({error:'Batch ID conflict; previous batch preserved.'},409);
    // Snapshot and successful history entry commit together. Older clients cannot overwrite V2 metadata.
    const statement=env.DB.prepare(`INSERT INTO recorded_snapshots (dataset,source_updated_ms,received_at,content_hash,payload_json) VALUES (?,?,?,?,?) ON CONFLICT(dataset) DO UPDATE SET source_updated_ms=excluded.source_updated_ms,received_at=excluded.received_at,content_hash=excluded.content_hash,payload_json=excluded.payload_json WHERE (excluded.source_updated_ms>recorded_snapshots.source_updated_ms OR (excluded.source_updated_ms=recorded_snapshots.source_updated_ms AND excluded.content_hash=recorded_snapshots.content_hash)) AND NOT (COALESCE(json_extract(recorded_snapshots.payload_json,'$.schemaVersion'),1)=2 AND COALESCE(json_extract(excluded.payload_json,'$.schemaVersion'),1)=1)`).bind('recorded-v1',ms,received,hash,JSON.stringify(data));
    const result=await env.DB.batch([statement,
      env.DB.prepare(`INSERT INTO recorded_sync_log (batch_id,received_at,status,content_hash,counts_json,error_code) SELECT ?,?,'Succeeded',?,?,NULL WHERE EXISTS (SELECT 1 FROM recorded_snapshots WHERE dataset='recorded-v1' AND content_hash=?) ON CONFLICT(batch_id) DO NOTHING`).bind(data.batchId,received,hash,JSON.stringify(Object.fromEntries(Object.entries(data.sheets).map(([k,v])=>[k,v.length]))),hash)
    ]);
    if(!result[0].meta.changes)return reply({error:'Stale or conflicting batch; previous batch preserved.'},409);
    return reply({ok:true,batchId:data.batchId,rowCounts:Object.fromEntries(Object.entries(data.sheets).map(([k,v])=>[k,v.length])),lastSuccessfulSync:received});
  }catch{await logRecordedFailure(env,id,now,'STORAGE_FAILURE');return reply({error:'Import failed; previous batch preserved.'},503);}
}
export async function readRecorded(request,env,user) {
  const denied=authorizeRecordedReader(request,env,user);if(denied)return denied;
  try {
    const row=await env.DB.prepare('SELECT payload_json,received_at FROM recorded_snapshots WHERE dataset=?').bind('recorded-v1').first();
    if(!row)return reply({status:'awaiting-first-sync',dataMode:'recorded-source',sheets:null,lastSuccessfulSync:null,publicRead:env.RECORDS_PUBLIC_READ==='true'});
    const data=validateRecorded(JSON.parse(row.payload_json));
    const history=await env.DB.prepare('SELECT batch_id,received_at,status,counts_json,error_code FROM recorded_sync_log ORDER BY received_at DESC LIMIT 50').all();
    return reply({...data,syncHistory:history.results,status:'connected',lastSuccessfulSync:row.received_at,publicRead:env.RECORDS_PUBLIC_READ==='true'});
  }catch{return reply({error:'Recorded source temporarily unavailable.'},503);}
}

async function logRecordedFailure(env,id,now,code){
 try{await env.DB.prepare("INSERT INTO recorded_sync_log (batch_id,received_at,status,content_hash,counts_json,error_code) VALUES (?,?,'Failed',NULL,NULL,?) ON CONFLICT(batch_id) DO NOTHING").bind(id,new Date(now).toISOString(),code).run();}catch{/* Keep original rejection if history storage is unavailable. */}
}
