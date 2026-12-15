import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inSection,pageOf,positionLabel,sectionOf,workspaceHref,gamingFinanceLead,projectedHistory} from '../src/gambling/workspace-filters.js';
import {isHeldSf3414Question,gamblingQuestionLabel,statementDirection,SF3414_HOLD_NOTICE,isHeldGamblingNamedChoice,reviewedGamblingQuestion,benchmarkQuestionEligible,GAMBLING_NAMED_CHOICE_HOLDS} from '../src/gambling/evidence-display.js';
test('workspace destinations keep existing topic classification and literal text leads separate',()=>{
 assert.equal(inSection({topic:'sports_betting',tribal_phrase:null},'tribal'),false);
 assert.equal(inSection({topic:'sports_betting',tribal_phrase:'tribal gaming'},'tribal'),true);
 assert.equal(inSection({topic:'charitable_gambling',pulltab_phrase:null},'pull-tabs'),false);
 assert.equal(inSection({topic:'charitable_gambling',pulltab_phrase:'electronic pull-tabs'},'pull-tabs'),true);
 assert.equal(inSection({topic:'sports_betting',racing_phrase:'racetrack'},'racing'),true);
 assert.equal(inSection({topic:'sports_betting'},'other'),false);
});
test('recorded votes alone never become a support or opposition stance',()=>{
 assert.equal(positionLabel(0,0,0,12),'Not enough evidence');
 assert.equal(positionLabel(0,0,0,0),'No recorded position');
 assert.equal(positionLabel(1,1,2,0),'Mixed positions');
 assert.equal(positionLabel(1,0,1,0),'Recorded support');
 assert.equal(positionLabel(0,1,1,0),'Recorded opposition');
});
test('filters normalize unsupported destinations, safely encode input, and bound pagination',()=>{
 assert.equal(sectionOf(['sports','finance']),'overview');
 assert.equal(sectionOf('sports'),'sports');
 assert.equal(workspaceHref({view:'sports',session:'all',q:'HF 1&2'}),'/dashboard/gambling?view=sports&q=HF+1%262');
 assert.deepEqual(pageOf([1,2,3],'100',2),{page:2,pages:2,total:3,rows:[3]});
 assert.equal(gamingFinanceLead('Canterbury Park'),true);
 assert.equal(gamingFinanceLead('Not related'),false);
});
test('gambling workspace requires owner before reads and does not run external acquisition on page load',()=>{
 const page=readFileSync('src/app/dashboard/gambling/page.tsx','utf8');
 const workspace=readFileSync('src/gambling/workspace.ts','utf8');
 const profile=readFileSync('src/gambling/intelligence.ts','utf8');
 assert.ok(page.indexOf('const owner=await requireOwner()')<page.indexOf('const data=await loadResearchWorkspace'));
 assert.match(workspace,/BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY/);
 assert.match(workspace,/ROLLBACK/);
 assert.match(workspace,/f\.owner_user_id=\$1/);
 assert.doesNotMatch(workspace,/\bfetch\s*\(/);
 assert.doesNotMatch(profile,/\bfetch\s*\(/);
 assert.match(page,/\/dashboard\/bills\/compare\?bill=/);
});

test('projection uses only exact unique LRL identifiers and excludes projected/future terms',()=>{
 const base={legislator_id:'a',session_slug:'2025-2026',status:'current',votes:2,yeas:1,nays:0,conflicts:0,held:1,records:1,supports:1,opposes:0,committees:['Commerce']};
 const members=[base,{...base,session_slug:'2027-2028',votes:9},{...base,status:'future',votes:8},{...base,legislator_id:'b',votes:10}];
 const ids=[{external_key:'lrl:12',legislator_id:'a'}];
 assert.equal(projectedHistory('12',ids,members).votes,2);
 assert.equal(projectedHistory('12',ids,members).supports,1);
 assert.equal(projectedHistory('12',ids,members).held,1);
 assert.equal(projectedHistory('12',ids,members).nays,0);
 assert.equal(projectedHistory('1',ids,members).legislatorId,undefined);
 assert.equal(projectedHistory('12',[...ids,{external_key:'lrl:12',legislator_id:'b'}],members).votes,0);
});

test('gambling pages use the shared app header and disable expensive navigation prefetch',()=>{
 const page=readFileSync('src/app/dashboard/gambling/page.tsx','utf8');
 const profile=readFileSync('src/app/dashboard/legislators/[legislatorId]/gambling/page.tsx','utf8');
 const layout=readFileSync('src/app/dashboard/layout.tsx','utf8');
 assert.match(layout,/<DashboardNavigation\s*\/>/);
 for(const source of [page,profile]){
  assert.doesNotMatch(source,/styles\.brand(?:Link|Mark)?\b/);
  for(const link of source.match(/<Link\b[^>]*>/g)??[])assert.match(link,/prefetch=\{false\}/);
 }
 assert.match(page,/tabIndex=\{0\} role="region" aria-label="Scrollable research table"/);
 assert.match(page,/Inspect version/);
 assert.match(readFileSync('src/app/dashboard/gambling/workspace.module.css','utf8'),/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
});

test('display holds only the exact unresolved SF3414 session/date, preserves separate question and statement types',()=>{
 assert.equal(isHeldSf3414Question('SF3414','2025-2026','2025-04-23'),true);
 assert.equal(isHeldSf3414Question('SF3414','2023-2024','2025-04-23'),false);
 assert.equal(isHeldSf3414Question('SF3414','2025-2026','2025-04-24'),false);
 assert.equal(isHeldSf3414Question('SF757','2025-2026','2025-04-23'),false);
 assert.match(SF3414_HOLD_NOTICE,/15–50/);
 assert.equal(gamblingQuestionLabel('motion',false),'Procedural question');
 assert.equal(gamblingQuestionLabel('amendment',false),'Amendment question');
 assert.equal(gamblingQuestionLabel('passage',true),'Passage question');
 assert.equal(gamblingQuestionLabel('other',false),'Recorded question (other)');
 assert.equal(statementDirection('direct_statement','official','supports'),'supports');
 for(const kind of ['vote','sponsorship','campaign_finance','district_context'])assert.equal(statementDirection(kind,'official','supports'),undefined);
 assert.equal(statementDirection('direct_statement','secondary','opposes'),undefined);
 assert.equal(statementDirection('direct_statement','official','neutral'),undefined);
});
test('gambling pages do not duplicate hard-coded named lists or present held questions as verified choices',()=>{
 const page=readFileSync('src/app/dashboard/gambling/page.tsx','utf8');
 const profile=readFileSync('src/app/dashboard/legislators/[legislatorId]/gambling/page.tsx','utf8');
 const intel=readFileSync('src/gambling/intelligence.ts','utf8');
 assert.doesNotMatch(page,/v\.(?:yesNames|noNames)/);
 assert.doesNotMatch(profile,/getSf3414OsbProceduralVote|osbProcedural/);
 assert.match(page,/Withheld: source review/);
 assert.match(page,/statementDirection\(e.kind,e.quality,e.stance\)/);
 assert.match(profile,/held\?'HELD'/);
 assert.match(profile,/vote\.motionText/);
 assert.match(intel,/!isHeldGamblingNamedChoice\(vote.identifier,vote.sessionSlug,vote.occurredOn\)/);
 assert.match(intel,/ve\.motion_text/);
});

test('consolidated sports and racing source dispositions do not mislabel amendments or release held named lists',()=>{
 const hf='https://www.lrl.mn.gov/archive/minutes/senate/2022/Fin/20220519/Fin_20220519_minutes.pdf';
 const sf='https://www.lrl.mn.gov/archive/minutes/senate/2025/finstlocalgov/20250213/finstlocalgov_20250213_Minutes.pdf';
 const racing='https://www.senate.mn/journals/2023-2024/20240519119.pdf';
 assert.equal(reviewedGamblingQuestion('HF778','2021-2022','2022-05-19',4,6,hf)?.label,'Procedural question');
 assert.equal(reviewedGamblingQuestion('HF778','2021-2022','2022-05-19',5,4,hf),undefined);
 assert.equal(reviewedGamblingQuestion('HF778','2021-2022','2022-05-19',4,6,'https://example.com/other'),undefined);
 assert.match(reviewedGamblingQuestion('SF757','2025-2026','2025-02-13',6,6,sf)?.description??'',/re-referred/);
 assert.equal(isHeldGamblingNamedChoice('SF2219','2023-2024','2024-05-19'),true);
 assert.equal(isHeldGamblingNamedChoice('SF2219','2023-2024','2024-05-18'),false);
 assert.equal(isHeldGamblingNamedChoice('SF2219','2025-2026','2024-05-19'),false);
 assert.equal(reviewedGamblingQuestion('SF2219','2023-2024','2024-05-19',36,25,racing)?.label,'Passage question — named list held');
 assert.equal(reviewedGamblingQuestion('SF2219','2023-2024','2024-05-19',24,36,racing)?.label,'Procedural question — named list held');
 assert.equal(reviewedGamblingQuestion('SF2219','2023-2024','2024-05-19',24,36,racing)?.held,true);
 assert.equal(reviewedGamblingQuestion('SF2219','2023-2024','2024-05-19',0,0)?.held,true);
 assert.equal(reviewedGamblingQuestion('SF3414','2025-2026','2025-04-23',15,50)?.held,true);
});

test('held choice pins are shared by display and counts; procedural, conflicting and held choices never become directional benchmark inputs',()=>{
 for(const p of GAMBLING_NAMED_CHOICE_HOLDS){assert.equal(isHeldGamblingNamedChoice(p.identifier,p.session_slug,p.occurred_on),true);assert.equal(benchmarkQuestionEligible(p.identifier,p.session_slug,p.occurred_on,36,25,null,true,'yea'),false);}
 const hf='https://www.lrl.mn.gov/archive/minutes/senate/2022/Fin/20220519/Fin_20220519_minutes.pdf';
 assert.equal(benchmarkQuestionEligible('HF778','2021-2022','2022-05-19',4,6,hf,true,'yea'),false);
 assert.equal(benchmarkQuestionEligible('SF4474','2025-2026','2026-04-01',50,10,null,false,'yea'),false);
 assert.equal(benchmarkQuestionEligible('SF4474','2025-2026','2026-04-01',50,10,null,true,null),false);
 assert.equal(benchmarkQuestionEligible('SF4474','2025-2026','2026-04-01',50,10,null,true,'nay'),true);
 const page=readFileSync('src/app/dashboard/gambling/page.tsx','utf8');
 assert.match(page,/Any non-held Yes choice/);assert.match(page,/Any non-held No choice/);assert.match(page,/m\.held/);
 const intel=readFileSync('src/gambling/intelligence.ts','utf8');assert.match(intel,/benchmarkQuestionEligible\(row.identifier/);
});

test('profile choice display and finance empty states preserve source and coverage distinctions',()=>{
 const profile=readFileSync('src/app/dashboard/legislators/[legislatorId]/gambling/page.tsx','utf8');
 const intel=readFileSync('src/gambling/intelligence.ts','utf8');
 const page=readFileSync('src/app/dashboard/gambling/page.tsx','utf8');
 assert.match(profile,/vote.choice===null\?'CONFLICT':'OTHER'/);
 assert.match(profile,/No source link recorded/);
 assert.match(intel,/sourceUrl: vote.sourceUrl,/);
 assert.match(intel,/isHeldGamblingNamedChoice\(row.identifier,row.session_slug,row.occurred_on\)\?null:row.choice/);
 assert.match(page,/this does not establish that no contributions exist/);
});
