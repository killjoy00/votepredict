import ledger from '../../data/evaluation/senate-three-original-publisher-direct-speech-20-excerpts-v1.json';
import projected from '../../docs/evaluation/source-proof/2027-gambling-research-replay-20261214.json';
import type {MinnesotaInputObservation} from './minnesota-input-preview';

const sha=/^[a-f0-9]{64}$/;
const stampPattern=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.000Z$/;

// Scope only the two current projected identities. The older Tomassoni
// speaker turn in the source ledger is not eligible for this 2027 preview.
const bindings=[
  {lrlId:'15649',name:'Doron Clark',seat:'senate:60',pageId:'doron-mpr-jan2025-original-interview',
    identityHash:'f617dd76b86dbdfa72d343444826dbd3206f8ed2b32f4cb540ac9eef4907358c',
    setting:'candidate_interview',relation:'direct_candidate_quotes_before_special_election_but_not_candidate_owned_site'},
  {lrlId:'15583',name:'Susan Pha',seat:'senate:38',pageId:'pha-sahan-nov2022-original-interview',
    identityHash:'1ea03cd889c4fede0dee2e6e544f9be417aaffcc48d766d529fcee1352274644',
    setting:'senator_elect_interview',relation:'2022_senator_elect_interview_after_general_election_before_2023_sworn_no_retroactive_2022_prediction'},
] as const;

/** Public literal context only; never a vote or a position on a new proposal. */
export function readMinnesotaArchivedPublisherInput(lrlId:string):MinnesotaInputObservation[]{
  const binding=bindings.find(row=>row.lrlId===lrlId);
  if(!binding)return [];
  const roster=projected.members.filter(row=>row.id===lrlId);
  const pages=ledger.pages.filter(row=>row.id===binding.pageId);
  if(ledger.schema!=='mn-senate-three-original-archived-publisher-attributed-speaker-20-exact-short-quotes-v1'||
    ledger.scope.independentOriginalPublisherAcquisitionRun!==38193981012||
    ledger.scope.sourceIsPublisherHostedNotCandidateWebsite!==true||
    roster.length!==1||roster[0].name!==binding.name||roster[0].seat!==binding.seat||pages.length!==1)
    throw new Error('Archived Minnesota publisher identity or source scope does not match');
  const [p]=pages;
  const capture=Date.parse(p.publicByUTC);
  if(p.person!==binding.name||p.officialSenatorName!==binding.name||'senate:'+p.senateDistrict!==binding.seat||
    p.sourceElectionRelation!==binding.relation||!stampPattern.test(p.publicByUTC)||
    !Number.isFinite(capture)||new Date(capture).toISOString()!==p.publicByUTC||
    !/^\d{4}-\d{2}-\d{2}$/.test(p.sourceElection)||
    (binding.setting==='candidate_interview'?p.publicByUTC.slice(0,10)>=p.sourceElection:p.publicByUTC.slice(0,10)<=p.sourceElection)||
    p.articleClaimDate>p.publicByUTC.slice(0,10)||!/^https:\/\/[^\s]+$/.test(p.originalURL)||
    !sha.test(p.originalRawHtmlSha256)||!sha.test(p.originalWholeCdxSha256)||
    !/^[A-Z2-7]{32}$/.test(p.originalCdxSha1Base32)||p.candidateCampaignWebsiteOriginal!==false||
    p.originalFirstAuthoredDateProven!==false||p.officialRollCallProven!==false||p.automaticallyEligibleForForecast!==false)
    throw new Error('Archived Minnesota publisher provenance does not match');
  const excerpts=ledger.excerpts.filter(row=>row.pageId===p.id);
  if(excerpts.length!==7||new Set(excerpts.map(row=>row.id)).size!==7||
    new Set(excerpts.map(row=>row.exactOriginalSpeakerExcerpt)).size!==7)
    throw new Error('Archived Minnesota publisher excerpt count drifted');
  const stamp=p.publicByUTC.replace(/\D/g,'').slice(0,14);
  const archive='https://web.archive.org/web/'+stamp+'id_/'+p.originalURL;
  return excerpts.map(q=>{
    if(!q.id.startsWith(p.id+'-')||!q.originalSpeakerQuotedRegionVerified||
      q.attributionClass!=='exact_named_candidate_direct_quote_in_historical_publisher_HTML'||
      q.firstAuthoredDateProven!==false||q.officialSenateActionVerified!==false||
      q.automaticallyEligibleForForecast!==false||!/^[a-z_]+$/.test(q.issueFamily)||
      q.exactOriginalSpeakerExcerpt.length<8||q.exactOriginalSpeakerExcerpt.length>130)
      throw new Error('Archived Minnesota publisher quote does not match reviewed scope');
    return {
      family:'attributed_statement',key:'publisher-archive:'+q.id,lrlId,proposalKey:null,
      source:{url:archive,sha256:p.originalRawHtmlSha256,
        recordRef:q.id+'; named quote within '+p.historicalNamedCandidateSectionStart+' … '+p.historicalNamedCandidateSectionEnd,
        supportingOriginals:[{url:'https://www.lrl.mn.gov/legdb/fulldetail?ID='+lrlId,sha256:binding.identityHash,pages:[]}]},
      question:'Named direct statement in an archived publisher interview',
      excerpt:q.exactOriginalSpeakerExcerpt,choice:null,attribution:binding.name+' ('+p.originalPublisher+')',
      scope:'Literal independently archived publisher quote. No first-publication date, candidate-owned website, recorded vote, named-bill stance, or automatic scoring inferred.',
      publisherCapture:{capturedAt:p.publicByUTC,originalUrl:p.originalURL,publisher:p.originalPublisher,
        cdxSha1Base32:p.originalCdxSha1Base32,electionDay:p.sourceElection,setting:binding.setting,issueFamily:q.issueFamily},
      usableAfter:p.publicByUTC,
    };
  });
}
