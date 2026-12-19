import { readFileSync } from 'node:fs';
import {
  assessTexasModelReadiness,
  evaluateTexasFloorBaseline,
  evaluateTexasIntroductionBaseline,
  type TexasFloorVoteEventRecord,
  type TexasIntroRecord,
} from '../src/evaluation/texas-evaluation';

interface TexasEvaluationInputFile {
  introRecords?: TexasIntroRecord[];
  floorEvents?: TexasFloorVoteEventRecord[];
}

function main() {
  const args = process.argv.slice(2);
  const inputPath = args.find((a) => a.startsWith('--input='))?.slice('--input='.length);
  if (!inputPath) {
    throw new Error('Usage: tsx scripts/eval-texas-baselines.ts --input=<texas-evaluation-json>');
  }

  const data = JSON.parse(readFileSync(inputPath, 'utf8')) as TexasEvaluationInputFile;
  const introRecords = data.introRecords ?? [];
  const floorEvents = data.floorEvents ?? [];

  const introReport = evaluateTexasIntroductionBaseline(introRecords);
  const floorReport = evaluateTexasFloorBaseline(floorEvents);
  const readiness = assessTexasModelReadiness({
    trainIntroBills: introReport.trainCount,
    holdoutIntroBills: introReport.holdoutCount,
    trainFloorEvents: floorReport.trainEvents,
    holdoutFloorEvents: floorReport.holdoutEvents,
    holdoutMemberVotes: floorReport.memberMetrics.observations,
  });

  console.log(JSON.stringify({ readiness, introReport, floorReport }, null, 2));
}

main();
