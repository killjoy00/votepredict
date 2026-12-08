/** Resolve the optional canonical history link independently of the pinned
 * preseason dossier. A missing or failed lookup is not evidence of no service.
 * Never select an arbitrary identity when more than one record matches. */
export type PreseasonHistoryLink =
  | {state:'linked';id:string}
  | {state:'missing'|'ambiguous'|'unavailable'};

export async function lookupPreseasonHistoryLink(
  read:()=>Promise<readonly {id:string}[]>,
):Promise<PreseasonHistoryLink>{
  try{
    const rows=await read();
    if(rows.length===0)return {state:'missing'};
    if(rows.length!==1)return {state:'ambiguous'};
    return {state:'linked',id:rows[0].id};
  }catch{
    return {state:'unavailable'};
  }
}
