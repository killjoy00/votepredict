import {requireOwner} from '@/lib/auth/guard';
import {pool} from '@/lib/db';
import {readEducationOriginal} from '@/legislators/preseason-education-original';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const privateHeaders={
  'Cache-Control':'private, no-store, max-age=0',
  'Vary':'Cookie',
  'X-Content-Type-Options':'nosniff',
  'Cross-Origin-Resource-Policy':'same-origin',
  'Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"sandbox; default-src 'none'",
};
export async function GET(_request:Request,{params}:{params:Promise<{lrlId:string}>}){
  // Auth before reading the manifest, receipt, or original, including on failure.
  await requireOwner();
  const {lrlId}=await params;
  try{
    const result=await readEducationOriginal(pool,lrlId);
    if(!result)return new Response('Verified original not available.',{status:404,headers:privateHeaders});
    return new Response(Uint8Array.from(result.pdf),{headers:{...privateHeaders,
      'Content-Type':'application/pdf','Content-Length':String(result.pdf.length),
      'Content-Disposition':'attachment; filename="education-'+lrlId+'.pdf"',
      'X-Source-Sha256':result.sourceSha,'X-Receipt-Sha256':result.receiptSha}});
  }catch{
    return new Response('Original review temporarily unavailable.',{status:503,headers:privateHeaders});
  }
}
