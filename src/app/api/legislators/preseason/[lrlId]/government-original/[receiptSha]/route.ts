import {requireOwner} from '@/lib/auth/guard';
import {pool} from '@/lib/db';
import {readGovernmentOriginal} from '@/legislators/preseason-government-original-access';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const privateHeaders={
 'Cache-Control':'private, no-store, max-age=0','Vary':'Cookie',
 'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',
 'Referrer-Policy':'no-referrer','Content-Security-Policy':"sandbox; default-src 'none'",
};
export async function GET(_request:Request,{params}:{params:Promise<{lrlId:string;receiptSha:string}>}){
 await requireOwner();
 const {lrlId,receiptSha}=await params;
 try{
  const result=await readGovernmentOriginal(pool,lrlId,receiptSha);
  if(!result)return new Response('Verified original not available.',{status:404,headers:privateHeaders});
  // Preserve the exact bytes, but never render historical HTML as active content.
  const extension=result.mediaType==='application/pdf'?'.pdf':'.html.txt';
  return new Response(Uint8Array.from(result.body),{headers:{...privateHeaders,
   'Content-Type':result.mediaType,'Content-Length':String(result.body.length),
   'Content-Disposition':'attachment; filename="government-'+lrlId+'-'+result.bodySha.slice(0,12)+extension+'"',
   'X-Source-Sha256':result.bodySha,'X-Receipt-Sha256':result.receiptSha}});
 }catch{return new Response('Original review temporarily unavailable.',{status:503,headers:privateHeaders});}
}
