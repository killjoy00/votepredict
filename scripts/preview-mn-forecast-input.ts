import {open} from 'node:fs/promises';
import {mnIndependentArchive} from '../src/forecasting/minnesota-pinned-ie-input';
import { Pool } from 'pg';
import { previewRetainedMinnesotaInput } from '../src/forecasting/minnesota-input-corpus';

async function run() {
  const [membershipId,billId,cutoff,...extra]=process.argv.slice(2);
  const database=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
  if(!membershipId||!billId||!cutoff||extra.length||!database) throw new Error('Use a disposable loopback PostgreSQL fixture and pass membership UUID, bill UUID and UTC cutoff');
  const u=new URL(database);
  if(!['postgresql:','postgres:'].includes(u.protocol)||u.hostname!=='127.0.0.1'||u.search||u.hash)
    throw new Error('Preview CLI accepts only a disposable loopback connection without URL overrides');
  const pool=new Pool({connectionString:database,connectionTimeoutMillis:4000,statement_timeout:5000});
  try {
    const client=await pool.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const proof=(await client.query<{readonly:string; address:string}>("SELECT current_setting('transaction_read_only') AS readonly, host(inet_server_addr()) AS address")).rows[0];
      if(proof.readonly!=='on'||proof.address!=='127.0.0.1') throw new Error('Read-only loopback proof failed');
      const archive=process.env.VOTEPREDICT_MN_PINNED_IE_ORIGINAL;
      const loadPinnedIndependentExpenditureOriginal=archive?async()=>{
        const handle=await open(archive,'r');
        try{
          const stat=await handle.stat();
          if(!stat.isFile()||stat.size!==mnIndependentArchive.bytes)throw new Error('Unexpected pinned CFB original size');
          const bytes=Buffer.alloc(mnIndependentArchive.bytes+1);
          const {bytesRead}=await handle.read(bytes,0,bytes.length,0);
          return bytes.subarray(0,bytesRead);
        }finally{await handle.close();}
      }:undefined;
      const result=await previewRetainedMinnesotaInput(client,{membershipId,billId,cutoff},2000,
        {loadPinnedIndependentExpenditureOriginal});
      process.stdout.write(result.modelJson+'\n');
      process.stderr.write(JSON.stringify({excluded:result.audit.length})+'\n');
    } finally { try {await client.query('ROLLBACK');} finally {client.release();} }
  } finally {await pool.end();}
}
run().catch((e:unknown)=>{process.stderr.write((e instanceof Error?e.message:'Minnesota input preview failed')+'\n');process.exitCode=1;});
