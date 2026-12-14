import {requireOwner} from '@/lib/auth/guard';
import {pool} from '@/lib/db';
import {readGovernmentOriginal} from '@/legislators/preseason-government-original-access';
import {serveGovernmentOriginal} from '@/legislators/preseason-government-original-response';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(_request:Request,{params}:{params:Promise<{lrlId:string;receiptSha:string}>}){
 return serveGovernmentOriginal(params,requireOwner,(lrlId,receiptSha)=>readGovernmentOriginal(pool,lrlId,receiptSha));
}
