import {createHash} from 'node:crypto';

export type MichiganJournalScope={year:number;number:number;date:string;printedFirstPage:number};
// Annual index says 2712, but the journal prints 2716 on PDF page 2
// and 2781 on page 67. Only the exact independently fingerprinted
// journal qualifies. All per-page header and list checks remain in force.
export function correctMichiganPrintedFirstPage(scope:MichiganJournalScope,sourceUrl:string,bodySha256:string,bodyBytes:number):MichiganJournalScope{
 if(scope.year===2012&&scope.number===82&&scope.date==='2012-12-13'&&scope.printedFirstPage===2712&&
 sourceUrl==='https://legislature.mi.gov/documents/2011-2012/Journal/House/pdf/2012-HJ-12-13-082.pdf'&&
 bodySha256==='06ad9614321801aa7e6079c34e0729263c14d415a6b15001cca1dae8c49eb39e'&&bodyBytes===322947)
  return {...scope,printedFirstPage:2715};
 return scope;
}
type Line={text:string;page:number;pageHeader:boolean};
type Choice='yea'|'nay'|'no_named_choice';
type HeldRoll={roll:number;pdfPage:number;reason:string};
export type MichiganFloorCandidate={
 roll:number;choice:Choice;yeas:number;nays:number;firstPdfPage:number;lastPdfPage:number;
 firstPrintedPage:number;lastPrintedPage:number;questionContextSha256:string;
 questionContextFirstPdfPage:number;questionContextTruncated:boolean;billHint:string|null;
 questionReviewRequired:true;originalRetained:false;servingEligible:false;
};
const fold=(s:string)=>s.normalize('NFKC').replace(/[‘’]/g,"'").replace(/[‐‑–]/g,'-').replace(/\s+/g,' ').trim();
const columns=(s:string)=>s.trim().split(/(?: {2,}|\t+)/).map(fold).filter(Boolean);
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const marker=/^Roll Call No\.\s*(\d{1,4})(?:\s|$)/i;
const fullMarker=/^Roll Call No\.\s*(\d{1,4})\s+Yeas\s*[—–-]\s*(\d{1,3})$/i;
const yeaHeader=/^Yeas\s*[—–-]\s*(\d{1,3})$/i;
const nayHeader=/^Nays\s*[—–-]\s*(\d{1,3})$/i;
const chair=/^In The Chair\s*:/i;
const attendance=/^([\p{L}][\p{L}'’.\-‐‑]*(?:,\s*[A-Z]\.)?)\s*[—–-]\s*(?:present|excused|absent|e\/d\/s)$/iu;
const safeInteger=(v:number,min:number,max:number)=>Number.isSafeInteger(v)&&v>=min&&v<=max;

function names(lines:Line[],roster:Set<string>,expected:number){
 const found=new Set<string>();
 for(const l of lines){
  if(l.pageHeader||!l.text.trim())continue;
  for(const name of columns(l.text)){
   if(!roster.has(name)||found.has(name))throw Error('ROLL_NAME_OR_DUPLICATE');
   found.add(name);
  }
 }
 if(found.size!==expected)throw Error('ROLL_TALLY_MISMATCH');
 return found;
}

// Keyless candidate extraction only. Attendance is used solely as an identity
// dictionary, never as a choice. Every complete roll needs both named lists,
// exact list counts, disjoint membership, verified journal page headers and
// the printed chair boundary. Missing/ambiguous choice is not an abstention.
// The preceding context hash is a locator, not a reviewed motion or outcome.
export function parseMichiganFloorRolls(layout:string,scope:MichiganJournalScope){
 if(![2011,2012].includes(scope.year)||!safeInteger(scope.number,1,scope.year===2011?104:84)||
    !/^\d{4}-\d{2}-\d{2}$/.test(scope.date)||!scope.date.startsWith(String(scope.year)+'-')||
    !Number.isFinite(Date.parse(scope.date))||new Date(scope.date).toISOString().slice(0,10)!==scope.date||
    !safeInteger(scope.printedFirstPage,1,10000)||!layout.length||layout.length>4000000)throw Error('JOURNAL_SCOPE');
 const pages=layout.replace(/\r\n/g,'\n').split('\f');
 while(pages.length&&!pages[pages.length-1].trim())pages.pop();
 if(!pages.length||pages.length>450)throw Error('JOURNAL_PAGES');
 const dateLabel=new Intl.DateTimeFormat('en-US',{year:'numeric',month:'long',day:'numeric',timeZone:'UTC'}).format(new Date(scope.date));
 const first=pages[0].split('\n');
 if(!first.some(l=>l.trim()==='No. '+scope.number)||!first.some(l=>fold(l).includes('House Chamber, Lansing,')&&fold(l).includes(dateLabel))||
    !first.some(l=>fold(l).includes('REGULAR SESSION OF '+scope.year)))throw Error('JOURNAL_IDENTITY');
 const roster=new Set<string>();
 for(const line of first){
  for(const cell of columns(line)){
   const m=attendance.exec(cell);
   if(!m)continue;
   const name=fold(m[1]);
   if(roster.has(name))throw Error('JOURNAL_ATTENDANCE_DUPLICATE');
   roster.add(name);
  }
 }
 if(!safeInteger(roster.size,90,110)||!roster.has('Olson')||[...roster].filter(n=>/^Olson(?:,|$)/.test(n)).length!==1)throw Error('JOURNAL_IDENTITY_DICTIONARY');
 const flat:Line[]=[],pageValid:boolean[]=[];
 for(let i=0;i<pages.length;i++){
  const lines=pages[i].split('\n'),printed=scope.printedFirstPage+i;
  const isHeader=(line:string)=>{
   const t=fold(line);
   return t.includes('JOURNAL OF THE HOUSE')&&t.includes(dateLabel)&&new RegExp('\\bNo\\.\\s*'+scope.number+'\\b').test(t)&&
    (t.startsWith(String(printed)+' ')||t.endsWith(' '+printed));
  };
  pageValid.push(i===0?false:lines.some(isHeader));
  for(const line of lines)flat.push({text:line,page:i+1,pageHeader:isHeader(line)});
 }
 const starts=flat.flatMap((l,i)=>{const m=marker.exec(l.text.trim());return m?[{i,roll:Number(m[1])}]:[];});
 const records:MichiganFloorCandidate[]=[],holds:HeldRoll[]=[];
 for(let n=0;n<starts.length;n++){
  const {i,roll}=starts[n],next=starts[n+1]?.i??flat.length;
  try{
   if(!safeInteger(roll,1,3000)||starts.filter(s=>s.roll===roll).length!==1)throw Error('ROLL_NUMBER_AMBIGUOUS');
   const exact=fullMarker.exec(flat[i].text.trim());let yeas:number,listStart=i+1;
   if(exact)yeas=Number(exact[2]);
   else{
    if(flat[i].text.trim()!=='Roll Call No. '+roll)throw Error('ROLL_HEADER');
    while(listStart<next&&(!flat[listStart].text.trim()||flat[listStart].pageHeader))listStart++;
    const h=yeaHeader.exec(flat[listStart]?.text.trim()??'');
    if(!h)throw Error('ROLL_HEADER');
    yeas=Number(h[1]);listStart++;
   }
   const possibleNays=flat.slice(listStart,next).flatMap((l,j)=>nayHeader.test(l.text.trim())?[listStart+j]:[]);
   const end=flat.findIndex((l,j)=>j>=listStart&&j<next&&chair.test(l.text.trim()));
   if(end<0)throw Error('ROLL_CHAIR_BOUNDARY');
   const within=possibleNays.filter(j=>j<end);
   if(within.length!==1)throw Error('ROLL_NAYS_BOUNDARY');
   const nayAt=within[0],nays=Number(nayHeader.exec(flat[nayAt].text.trim())![1]);
   if(!safeInteger(yeas,0,110)||!safeInteger(nays,0,110)||!safeInteger(yeas+nays,1,110))throw Error('ROLL_TALLY_RANGE');
   const firstPdfPage=flat[i].page,lastPdfPage=flat[end].page;
   if(pageValid.slice(firstPdfPage-1,lastPdfPage).some(ok=>!ok))throw Error('ROLL_PAGE_HEADER');
   const y=names(flat.slice(listStart,nayAt),roster,yeas),no=names(flat.slice(nayAt+1,end),roster,nays);
   if([...y].some(name=>no.has(name)))throw Error('ROLL_OVERLAP');
   const choice:Choice=y.has('Olson')?'yea':no.has('Olson')?'nay':'no_named_choice';
   let from=i-1;
   while(from>=0&&!chair.test(flat[from].text.trim())&&!marker.test(flat[from].text.trim()))from--;
   const actualFrom=from+1;
   const contextStart=Math.max(actualFrom,i-250);
   const context=flat.slice(contextStart,i).filter(l=>!l.pageHeader).map(l=>fold(l.text)).filter(Boolean);
   const hints=context.flatMap(l=>{const m=/^(House|Senate) Bill No\.\s*(\d{1,5})(?:,|\s|$)/.exec(l);return m?[(m[1]==='House'?'HB':'SB')+m[2]]:[];});
   records.push({roll,choice,yeas,nays,firstPdfPage,lastPdfPage,firstPrintedPage:scope.printedFirstPage+firstPdfPage-1,
    lastPrintedPage:scope.printedFirstPage+lastPdfPage-1,questionContextSha256:digest(context.join('\n')),
    questionContextFirstPdfPage:flat[contextStart]?.page??firstPdfPage,questionContextTruncated:contextStart!==actualFrom,
    billHint:hints.at(-1)??null,questionReviewRequired:true,originalRetained:false,servingEligible:false});
  }catch(e){const reason=e instanceof Error&&/^ROLL_[A-Z_]+$/.test(e.message)?e.message:'ROLL_UNVERIFIED';holds.push({roll,pdfPage:flat[i].page,reason});}
 }
 return {journal:scope,rosterNames:roster.size,rollMarkers:starts.length,namedChoiceCandidates:records.filter(r=>r.choice!=='no_named_choice').length,
  noNamedChoice:records.filter(r=>r.choice==='no_named_choice').length,holds,records,rawBodyRetained:false,admittedChoices:0};
}
