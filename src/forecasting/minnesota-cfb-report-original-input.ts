import firstBatch from '../../data/evidence/mn-cfb-report-input-originals-20261216.json';
import senateBatch from '../../data/evidence/mn-cfb-report-input-senate-batch-20261216.json';
import senateDec17Batch from '../../data/evidence/mn-cfb-report-input-senate-dec17.json';
import houseDec17Batch from '../../data/evidence/mn-cfb-report-input-house-dec17.json';
import historicalSenateBatch from '../../data/evidence/mn-cfb-report-input-senate-2023-24.json';
import olderSenateBatch from '../../data/evidence/mn-cfb-report-input-senate-2021-22.json';
import candidateSenateBatch from '../../data/evidence/mn-cfb-report-input-senate-candidates-2021-22.json';
import roster from '../../docs/evaluation/source-proof/2027-gambling-research-replay-20261214.json';
import {prepareMinnesotaForecastInput,type MinnesotaInputObservation} from './minnesota-input-preview';

const valid=(s:{url:string;sha256:string;bytes:number})=>/^https:\/\//.test(s.url)&&
  /^[a-f0-9]{64}$/.test(s.sha256)&&Number.isSafeInteger(s.bytes)&&s.bytes>0;

/** Report-level original financial facts, not line items, inferred policy, or current amended balances. */
export function readMinnesotaCfbReportOriginalInput(lrlId:string):MinnesotaInputObservation[]{
  const output:MinnesotaInputObservation[]=[];
  const seen=new Set<string>();
  for(const proof of [firstBatch,senateBatch,senateDec17Batch,houseDec17Batch,historicalSenateBatch,olderSenateBatch,candidateSenateBatch]){
    for(const r of readBatch(proof,lrlId)){
      if(seen.has(r.key))throw new Error('Duplicate original CFB report version');
      seen.add(r.key);
      output.push(r);
    }
  }
  return output;
}

function readBatch(proof:typeof firstBatch|typeof houseDec17Batch|typeof historicalSenateBatch|typeof olderSenateBatch|typeof candidateSenateBatch,lrlId:string):MinnesotaInputObservation[]{
  if(proof.schema!=='mn-cfb-report-input-originals-v1'||proof.historicalPublicBy!==null||
    !Number.isFinite(Date.parse(proof.verifiedBy)))throw new Error('Invalid official CFB report verification receipt');
  return proof.records.filter(r=>r.lrlId===lrlId).map(r=>{
    if('houseDistrict' in r&&!roster.members.some(m=>m.id===lrlId&&m.seat==='house:'+r.houseDistrict&&m.name===r.name))
      throw new Error('Unproved exact CFB principal and projected seat');
    const historical='historicalSenateDistrict' in r;
    const candidate='senateCampaignDistrict' in r;
    const year=historical||candidate?r.periodStart.slice(0,4):'2025';
    const older='reportedSenateDistrict' in r;
    if(historical&&(!(older?['2021','2022']:['2023','2024']).includes(year)||!roster.members.some(m=>m.id===lrlId&&m.name===r.name&&m.seat.startsWith('senate:'))||
       !Number.isSafeInteger(r.historicalSenateDistrict)||r.historicalSenateDistrict<1||r.historicalSenateDistrict>67))
      throw new Error('Unproved historical CFB principal or historical Senate district');
    if(older&&(!historical||!Number.isSafeInteger(r.reportedSenateDistrict)||r.reportedSenateDistrict<1||r.reportedSenateDistrict>67||
       r.reportedSenateDistrict!==r.historicalSenateDistrict&&(year!=='2022'||r.receivedOn<'2023-01-03')))
      throw new Error('Unproved district on the historical CFB filing');
    if(candidate&&(!['2021','2022'].includes(year)||r.senateCampaignDistrict<1||r.senateCampaignDistrict>67||
       r.subsequentSenateDistrict<1||r.subsequentSenateDistrict>67||
       !Number.isSafeInteger(r.senateCampaignDistrict)||!Number.isSafeInteger(r.subsequentSenateDistrict)||
       year==='2022'&&r.senateCampaignDistrict!==r.subsequentSenateDistrict||
       !roster.members.some(m=>m.id===lrlId&&m.name===r.name&&m.seat.startsWith('senate:'))))
      throw new Error('Unproved candidate committee or Senate campaign district');
    const params=new URL(r.source.url).searchParams;
    const debt=(x:number|null)=>x===null?(historical||candidate):Number.isSafeInteger(x);
    if(!valid(r.source)||!valid(r.identity)||params.get('regnum')!==r.filerRegistrationNumber||params.get('amend')!=='0'||params.get('year')!==year.slice(2)||params.get('period')!=='YE'
      ||params.get('type')!=='pcc'||params.get('se')!=='0'||r.versionKey!==r.filerRegistrationNumber+':'+year.slice(2)+':pcc:YE:0:0'
      ||(historical||candidate)&&(r.periodStart!==year+'-01-01'||r.periodEnd!==year+'-12-31'||r.receivedOn<r.periodEnd||
        !/^\d{4}-\d{2}-\d{2}$/.test(r.receivedOn)||!Number.isFinite(Date.parse(r.receivedOn))||
        Date.parse(r.receivedOn+'T00:00:00Z')>Date.parse(proof.verifiedBy)||
        new URL(r.source.url).origin!=='https://cfb.mn.gov'||new URL(r.source.url).pathname!=='/rptViewer/Main.php')
      ||new URL(r.identity.url).searchParams.get('ID')!==lrlId||![r.totals.receiptsCents,r.totals.expendituresAndDisbursementsCents,r.totals.endingCashCents].every(Number.isSafeInteger)
      ||!debt(r.totals.loansOutstandingCents)||!debt(r.totals.unpaidObligationsCents))
      throw new Error('Unproved CFB original or principal identity');
    return {key:'cfb-report:'+r.versionKey,family:'finance',lrlId,proposalKey:null,
      source:{url:r.source.url,sha256:r.source.sha256,pages:r.source.pages,recordRef:r.versionKey,
        supportingOriginals:[{url:r.identity.url,sha256:r.identity.sha256,pages:[]}]},
      question:'Original '+year+' year-end principal campaign committee report',excerpt:null,choice:null,
      attribution:r.name+' principal campaign committee (CFB '+r.filerRegistrationNumber+')',
      scope:'Original reported totals only. Not a current amended balance, transaction-level evidence, or policy position.'+
        (historical?' Historical Senate district '+r.historicalSenateDistrict+'. Null means not reported, not zero.':'')+
        (older&&r.reportedSenateDistrict!==r.historicalSenateDistrict?' The filing cover lists next-session Senate district '+r.reportedSenateDistrict+'.':'')+
        (candidate?' Senate campaign district on the filing: '+r.senateCampaignDistrict+'. Subsequent Senate district: '+r.subsequentSenateDistrict+'. Not evidence of Senate incumbency during this reporting period.':''),
      financeReport:{filerRegistrationNumber:r.filerRegistrationNumber,versionKey:r.versionKey,periodStart:r.periodStart,
        periodEnd:r.periodEnd,receivedOn:r.receivedOn,reportVersion:'original_as_filed',...r.totals},
      usableAfter:proof.verifiedBy};
  });
}

export function previewProjectedMinnesotaCfbReportInput(args:{lrlId:string;subjectKey:string;cutoff:string}){
  if(!roster.members.some(m=>m.id===args.lrlId)||!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,100}$/.test(args.subjectKey))
    throw new Error('Exact pinned projected Minnesota LRL identity and a preview subject key required');
  return prepareMinnesotaForecastInput({membershipId:'mn-projected:lrl:'+args.lrlId,
    billId:'mn-preview-subject:'+args.subjectKey,cutoff:args.cutoff},async()=>readMinnesotaCfbReportOriginalInput(args.lrlId));
}
