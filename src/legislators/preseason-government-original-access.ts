import {createHash} from 'node:crypto';
import type {Pool} from 'pg';
import {isIncoming,previewRoster} from './preseason-preview';
import {governmentOriginalParams,GOVERNMENT_ORIGINALS_SQL,reviewGovernmentOriginals,type GovernmentOriginalRow} from './preseason-government-originals';

import {OLSON_STATE_ORIGINALS_SQL,olsonStateOriginalParams,isOlsonStateReceipt,reviewOlsonStateOriginals,type OlsonStateOriginalRow} from './preseason-olson-state-retained';

import {OLSON_GAMBLING_ORIGINALS_SQL,olsonGamblingOriginalParams,isOlsonGamblingReceipt,reviewOlsonGamblingOriginals,type OlsonGamblingOriginalRow} from './preseason-olson-gambling-retained';

import {isMinnesotaPairedReceipt,selectMinnesotaPairedOriginal} from './preseason-minnesota-paired-reader';

const MAX_ORIGINAL=2097152;
const MAX_RECEIPT=131072;
const HOUSE_TYPE='application/vnd.votepredict.2027-preseason-house-original-review+json';
const PDF_TYPE='application/vnd.votepredict.2027-preseason-source-review+json';
const isSha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
type OriginalRow={sha256:string;media_type:string;body:Buffer};
export type OriginalSelection={bodySha:string;receiptSha:string;bytes:number;mediaType:'application/pdf'|'application/octet-stream'};

// Reuse exactly the existing profile review; never expose a generic digest store.
// Query all receipts for this one pinned source to preserve duplicate rejection.
export function selectGovernmentOriginal(member:ReturnType<typeof previewRoster>[number],sourceUrl:string,receiptSha:string,rows:GovernmentOriginalRow[]):OriginalSelection|undefined{
 if(!isIncoming(member)||!isSha(receiptSha)||rows.length!==1||
   !(governmentOriginalParams(member.lrlId)[0] as string[]).includes(sourceUrl))return;
 const row=rows[0];
 if(row.receipt_sha!==receiptSha||!row.value||typeof row.value!=='object'||Array.isArray(row.value))return;
 const value=row.value as Record<string,unknown>;
 if(value.sourceUrl!==sourceUrl||!isSha(value.bodySha256)||typeof value.bodyBytes!=='number'||
   !Number.isSafeInteger(value.bodyBytes)||value.bodyBytes<1||value.bodyBytes>MAX_ORIGINAL)return;
 const reviewed=reviewGovernmentOriginals(member,rows);
 const candidates=row.media_type===HOUSE_TYPE?reviewed.choices:row.media_type===PDF_TYPE?reviewed.documents:[];
 if(!candidates.some(d=>d.sourceUrl===sourceUrl&&d.receiptSha===receiptSha&&d.bodySha===value.bodySha256))return;
 return {bodySha:value.bodySha256,receiptSha,bytes:value.bodyBytes,mediaType:row.media_type===PDF_TYPE?'application/pdf':'application/octet-stream'};
}
export function verifiedGovernmentBody(selection:OriginalSelection,rows:OriginalRow[]){
 if(rows.length!==1)return;
 const row=rows[0];
 if(!isSha(selection.bodySha)||!isSha(selection.receiptSha)||!Buffer.isBuffer(row.body)||
   row.media_type!==selection.mediaType||row.sha256!==selection.bodySha||row.body.length!==selection.bytes||
   row.body.length<1||row.body.length>MAX_ORIGINAL||createHash('sha256').update(row.body).digest('hex')!==selection.bodySha||
   (selection.mediaType==='application/pdf'&&(row.body.length<300||row.body.subarray(0,5).toString('ascii')!=='%PDF-')))return;
 return row.body;
}

// Caller must authorize the owner before any lookup. No fetch, admission, writes,
// new evidence store, or export of other blobs. One source, bounded read-only snapshot.
export async function readGovernmentOriginal(pool:Pick<Pool,'connect'>,lrlId:string,receiptSha:string){
 if(!/^\d{1,8}$/.test(lrlId)||!isSha(receiptSha))return;
 const member=previewRoster().find(m=>m.lrlId===lrlId);
 if(!member||!isIncoming(member))return;
 const [urls,types,eventType]=governmentOriginalParams(lrlId);
 const paired=isMinnesotaPairedReceipt(lrlId,receiptSha);
 if(!paired&&!(urls as string[]).length)return;
 const client=await pool.connect();let begun=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;
  await client.query("SET LOCAL statement_timeout='5s'");
  let selection:OriginalSelection|undefined;
  if(paired){
   selection=await selectMinnesotaPairedOriginal(client,lrlId,receiptSha);
  }else if(isOlsonGamblingReceipt(member,receiptSha)){
   const rows=(await client.query<OlsonGamblingOriginalRow>(OLSON_GAMBLING_ORIGINALS_SQL,olsonGamblingOriginalParams())).rows;
   const proof=reviewOlsonGamblingOriginals(member,rows).find(p=>p.receiptSha===receiptSha);
   if(!proof)return;
   selection={bodySha:proof.bodySha256,receiptSha:proof.receiptSha,bytes:proof.bodyBytes,mediaType:'application/pdf'};
  }else if(isOlsonStateReceipt(member,receiptSha)){
   const rows=(await client.query<OlsonStateOriginalRow>(OLSON_STATE_ORIGINALS_SQL,olsonStateOriginalParams())).rows;
   const proof=reviewOlsonStateOriginals(member,rows).find(p=>p.receiptSha===receiptSha);
   if(!proof)return;
   selection={bodySha:proof.bodySha256,receiptSha:proof.receiptSha,bytes:proof.bodyBytes,mediaType:'application/pdf'};
  }else{
   const located=(await client.query<{source_url:string}>(`
    WITH exact AS MATERIALIZED (
     SELECT body FROM evidence_content_blobs WHERE sha256=$1 AND media_type=ANY($2::text[])
      AND octet_length(body) BETWEEN 1 AND $3 AND encode(sha256(body),'hex')=sha256
    ) SELECT convert_from(body,'UTF8')::jsonb->>'sourceUrl' AS source_url FROM exact
      WHERE convert_from(body,'UTF8')::jsonb->>'sourceUrl'=ANY($4::text[])
   `,[receiptSha,types,MAX_RECEIPT,urls])).rows;
   if(located.length!==1||!(urls as string[]).includes(located[0].source_url))return;
   const sourceUrl=located[0].source_url;
   const rows=(await client.query<GovernmentOriginalRow>(GOVERNMENT_ORIGINALS_SQL,[[sourceUrl],types,eventType])).rows;
   selection=selectGovernmentOriginal(member,sourceUrl,receiptSha,rows);
  }
  if(!selection)return;
  const originals=(await client.query<OriginalRow>(
   'SELECT sha256,media_type,body FROM evidence_content_blobs WHERE sha256=$1 AND media_type=$2 AND octet_length(body)=$3 AND octet_length(body)<=$4 LIMIT 2',
   [selection.bodySha,selection.mediaType,selection.bytes,MAX_ORIGINAL])).rows;
  const body=verifiedGovernmentBody(selection,originals);
  return body?{body,...selection}:undefined;
 }finally{try{if(begun)await client.query('ROLLBACK');}finally{client.release();}}
}
