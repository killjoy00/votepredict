import {createHash} from 'node:crypto';

// Browser pre-review only. These expectations do NOT establish retained
// originals, publication dates, exact question text, or permission to admit.
// The caller must extract visible cells from the separately hash-verified
// original, pin each reviewed question digest, and apply the protected
// archive/receipt/ledger and semantic deduplication gates before admission.
const EXPECTED=[
 ['Life','1','fetal_heartbeat_life_protection','support','Supports legal protection for unborn children after a heartbeat is detectable.'],
 ['Life','2','abortion_provider_public_funding','oppose','Opposes taxpayer funding of organizations providing abortions.'],
 ['Life','3','physician_assisted_suicide','oppose','Opposes voluntary physician-assisted suicide for terminally ill patients.'],
 ['First Amendment','4','professional_licensing_belief_protection','support','Supports prohibiting belief-based denial of professional licenses and certifications.'],
 ['First Amendment','5','faith_based_regulatory_exemptions','support','Supports exemptions for faith-based organizations from regulations that conflict with sincere religious beliefs.'],
 ['First Amendment','6','belief_based_financial_service_termination','support','Supports barring financial institutions from terminating accounts or insurance because of religious or political beliefs.'],
 ['Family','7','child_social_media_parental_safeguards','support','Supports parental permission, parental control and protections against addictive design and data exploitation for underage social media users.'],
 ['Family','8(a)','parental_counseling_biological_sex','support','Supports parental access to professional counseling intended to help children accept their biological sex.'],
 ['Family','8(b)','parental_custody_biological_sex','support','Supports protection against loss of custody solely for treating children in accordance with their biological sex.'],
 ['Education','9','school_choice_religious_school_inclusion','support','Supports school-choice tax credits, vouchers or education savings accounts, including for private religious schools.'],
 ['Education','10','school_pronoun_compulsion','support','Supports protecting students and teachers from compelled use of pronouns that do not correspond to sex.'],
 ['Education','11','school_health_parental_disclosure','support','Supports requiring schools to disclose children’s health information and treatment to parents.'],
 ['Education','12','school_curriculum_access_and_opt_out','support','Supports parental curriculum access and the ability to opt children out of specified lessons or activities.'],
 ['Health and Welfare','13','medical_worker_conscience_protection','support','Supports employment protection for health workers declining procedures or treatments on conscience grounds.'],
 ['Health and Welfare','14','female_sex_separated_facilities','support','Supports restricting female-designated sex-separated facilities to females.'],
 ['Health and Welfare','15','pregnancy_center_government_protection','support','Supports protecting pregnancy centers against government targeting or penalties.'],
] as const;

export type ExtractedResponseTable={
 section:string;
 columns:readonly string[];
 rows:readonly {questionId:string;questionText:string;responseCells:readonly string[]}[];
};
export const normalizedQuestionDigest=(text:string)=>createHash('sha256').update(text.normalize('NFC').replace(/\s+/gu,' ').trim()).digest('hex');

// Fail closed on changes to the browser-reviewed matrix. This is a pure
// structural/semantic precheck, not an extractor or an admission function.
// A later manifest must pin the digests from actual retained HTML, not a
// browser transcription or fixture. No fabricated archive pins are supplied.
export function verifyFreedomResponseMatrix(tables:readonly ExtractedResponseTable[],reviewedQuestionDigests:Readonly<Record<string,string>>){
 const sections=[...new Set(EXPECTED.map(r=>r[0]))];
 if(tables.length!==sections.length||Object.keys(reviewedQuestionDigests).length!==EXPECTED.length)throw Error('freedom_matrix_scope');
 const expectedIds=new Set<string>(EXPECTED.map(r=>r[1]));
 if(Object.keys(reviewedQuestionDigests).some(k=>!expectedIds.has(k)))throw Error('freedom_matrix_pin_scope');
 const result=[];
 for(const [i,section] of sections.entries()){
  const table=tables[i],expected=EXPECTED.filter(r=>r[0]===section);
  if(table.section!==section||table.columns.length!==3||table.columns.join('|')!=='S|O|NR'||table.rows.length!==expected.length)throw Error('freedom_matrix_columns_or_scope');
  for(const [j,pin] of expected.entries()){
   const row=table.rows[j],id=pin[1],direction=pin[3],questionDigest=reviewedQuestionDigests[id];
   if(row.questionId!==id||typeof row.questionText!=='string'||!row.questionText.trim()||row.questionText.length>4000||
      !/^[0-9a-f]{64}$/.test(questionDigest??'')||normalizedQuestionDigest(row.questionText)!==questionDigest)throw Error('freedom_matrix_question');
   if(row.responseCells.length!==3||row.responseCells.some(x=>x!==''&&x!=='X')||row.responseCells.filter(x=>x==='X').length!==1)throw Error('freedom_matrix_mark');
   const column=row.responseCells.indexOf('X');
   if(column!== (direction==='support'?0:1))throw Error('freedom_matrix_direction');
   const responseColumn=direction==='support'?'S':'O';
   result.push({questionId:id,topic:pin[2],direction,paraphrase:pin[4],questionDigest,responseColumn,responseMark:'X',
    sourceLocator:section+', Q'+id+', marked '+responseColumn+' column',
    representation:'reviewer_paraphrase_of_candidate_position' as const,billId:null,voteChoice:null});
  }
 }
 if(result.length!==16||new Set(result.map(x=>x.topic)).size!==16)throw Error('freedom_matrix_count');
 return result;
}
