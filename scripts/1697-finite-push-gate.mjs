// #1697 finite public source research. No secret-bearing job or archive access.
// Gate must pass before source requests; only a single, exact-predecessor push
// adding the corresponding finite workflow is eligible. No PR or retry trigger.
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const REPO='killjoy00/votepredict';
const REF='refs/heads/evidence/1697-mn-source-verification-checkpoint';
const SHA=/^[a-f0-9]{40}$/;
const deny=()=>{throw Error('FINITE_PUSH_GATE')};
export function authorizePush({env,event,head,parents,changed,expectedBefore,workflow}){
 if(!SHA.test(expectedBefore)||!/^\.github\/workflows\/1697-finite-research-(first|remaining)\.yml$/.test(workflow))deny();
 if(env.GITHUB_REPOSITORY!==REPO||env.GITHUB_EVENT_NAME!=='push'||env.GITHUB_REF!==REF||env.GITHUB_RUN_ATTEMPT!=='1'||!/^\d+$/.test(env.GITHUB_RUN_ID??'')||!SHA.test(env.GITHUB_SHA??''))deny();
 if(['NEON_API_KEY','DATABASE_URL','DATABASE_URL_UNPOOLED','NEON_DATABASE_URL','VOTEPREDICT_INTEGRATION_DATABASE_URL'].some(k=>env[k]))deny();
 if(event.repository?.full_name!==REPO||event.ref!==REF||event.before!==expectedBefore||event.after!==env.GITHUB_SHA||event.head_commit?.id!==event.after||event.created!==false||event.deleted!==false||event.forced!==false||event.commits?.length!==1||event.commits[0]?.id!==event.after)deny();
 if(head!==event.after||!Array.isArray(parents)||parents.length!==1||parents[0]!==expectedBefore||!Array.isArray(changed)||changed.length!==1||changed[0]!==workflow)deny();
 return {repository:REPO,ref:REF,before:expectedBefore,head,runId:env.GITHUB_RUN_ID,attempt:1,workflow};
}
export function verifyPush(expectedBefore,workflow){
 const git=(...args)=>execFileSync('git',args,{encoding:'utf8',timeout:5000,maxBuffer:32768}).trim();
 const head=git('rev-parse','HEAD'),parents=git('show','-s','--format=%P','HEAD').split(' '),changed=git('diff-tree','--no-commit-id','--name-only','-r','HEAD').split('\n').filter(Boolean);
 return authorizePush({env:process.env,event:JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8')),head,parents,changed,expectedBefore,workflow});
}
