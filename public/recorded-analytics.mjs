// Pure presentation model. Source figures are never reclassified as settled cash.
export function amount(value) {
  if(typeof value==='number')return Number.isFinite(value)&&Number.isSafeInteger(Math.round(value*100))&&Math.abs(value*100-Math.round(value*100))<0.00001?Math.round(value*100):null;
  if(typeof value!=='string'||!value.trim())return null;
  let s=value.trim(),negative=false;
  if(s.startsWith('(')&&s.endsWith(')')){negative=true;s=s.slice(1,-1).trim();}
  s=s.replace(/^USD\s*/i,'').replace(/^([+-]?)\$\s*/,'$1');
  if(negative&&/^[+-]/.test(s))return null;
  if(!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(s))return null;
  const n=Number(s.replaceAll(',',''))*(negative?-1:1);return amount(n);
}
export function total(rows,column){
  if(!rows)return {cents:null,parsed:0,missing:0,complete:false};
  let cents=0,parsed=0,missing=0;
  for(const row of rows){const n=amount(row[column]);if(n===null)missing++;else {cents+=n;parsed++;}}
  if(!Number.isSafeInteger(cents))return {cents:null,parsed,missing,complete:false};
  return {cents:parsed?cents:null,parsed,missing,complete:missing===0};
}
export function groups(rows,field,column){
  const map=new Map();for(const row of rows||[]){const label=String(row[field]||'Not provided');if(!map.has(label))map.set(label,[]);map.get(label).push(row);}
  return [...map].map(([label,records])=>({label,count:records.length,...total(records,column)})).sort((a,b)=>(b.cents??0)-(a.cents??0));
}
export function sourceMonth(value){
  const s=String(value??'').trim();let match=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[ T])/),y,m,d;
  if(match){[,y,m,d]=match;}else {match=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:$|\s)/);if(!match)return null;[,m,d,y]=match;}
  const date=new Date(Date.UTC(Number(y),Number(m)-1,Number(d)));
  if(date.getUTCFullYear()!==Number(y)||date.getUTCMonth()+1!==Number(m)||date.getUTCDate()!==Number(d))return null;
  return String(y)+'-'+String(m).padStart(2,'0');
}
export function months(rows,dateColumn,columns){
  const grouped=new Map();let unplaced=0;
  for(const row of rows||[]){const month=sourceMonth(row[dateColumn]);if(!month){unplaced++;continue;}if(!grouped.has(month))grouped.set(month,[]);grouped.get(month).push(row);}
  return {unplaced,rows:[...grouped].sort(([a],[b])=>a.localeCompare(b)).map(([label,records])=>({label,values:columns.map(c=>total(records,c))}))};
}
export function positiveGroups(rows,field,column){
  const positive=(rows||[]).filter(r=>(amount(r[column])??0)>0),negative=(rows||[]).filter(r=>(amount(r[column])??0)<0);
  return {groups:groups(positive,field,column),positive:total(positive,column),credits:total(negative,column),all:total(rows,column)};
}
// Deliberately no budget total/utilization calculation: hierarchy and budget basis are unconfirmed.
