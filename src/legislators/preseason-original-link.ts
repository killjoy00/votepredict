// Client-safe link only; the server independently authorizes the exact member and receipt.
export function governmentOriginalHref(lrlId:string|undefined,receiptSha:string){
 if(!lrlId||!/^\d{1,8}$/.test(lrlId)||!/^[a-f0-9]{64}$/.test(receiptSha))return undefined;
 return '/api/legislators/preseason/'+lrlId+'/government-original/'+receiptSha;
}
