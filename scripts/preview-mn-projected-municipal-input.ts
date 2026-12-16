import { previewProjectedMinnesotaMunicipalInput } from '../src/forecasting/minnesota-municipal-original-input';
const [lrlId,subjectKey,cutoff,...extra]=process.argv.slice(2);
if(!lrlId||!subjectKey||!cutoff||extra.length)throw new Error('Usage: preview-mn-projected-municipal-input LRL_ID SUBJECT_KEY ISO_UTC_CUTOFF');
void previewProjectedMinnesotaMunicipalInput({lrlId,subjectKey,cutoff}).then(result=>{
  process.stdout.write(result.modelJson+'\n');
  process.stderr.write(JSON.stringify({excluded:result.audit.length})+'\n');
}).catch((error:unknown)=>{
  process.stderr.write((error instanceof Error?error.message:'Municipal input preview failed')+'\n');
  process.exitCode=1;
});
