import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// Job-level filters do not stop GitHub from creating a run per comment.
// Treat top-level comment triggers as an infrastructure regression, not job conditions.
function hasCommentTrigger(yaml: string): boolean {
  const lines = yaml.split(/\r?\n/);
  const start = lines.findIndex(line => /^(?:on|'on'|"on")\s*:/.test(line));
  if (start < 0) return false;
  let block = lines[start];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\S/.test(lines[i]) && !/^#/.test(lines[i])) break;
    block += '\n' + lines[i];
  }
  return /\bissue_comment\b/.test(block.split('\n').map(line => line.split('#')[0]).join('\n'));
}

test('ordinary issue comments cannot start legacy Actions workflows', () => {
  const violations = readdirSync('.github/workflows')
    .filter(name => /\.ya?ml$/.test(name))
    .filter(name => hasCommentTrigger(readFileSync('.github/workflows/' + name, 'utf8')));
  assert.deepEqual(violations, [], 'Use explicit manual dispatch or a separately reviewed narrowly scoped mechanism, not repository-wide comment triggers');
});

test('comment-trigger audit detects mapping, list and inline forms but not job guards', () => {
  for (const source of ['on:\n  issue_comment:\n    types: [created]\njobs:\n', 'on: [push, issue_comment]\njobs:\n', 'on:\n  - issue_comment\n', '"on": issue_comment\n']) assert.equal(hasCommentTrigger(source), true);
  assert.equal(hasCommentTrigger('on:\n  workflow_dispatch:\njobs:\n  check:\n    if: github.event_name == \'issue_comment\'\n'), false);
});
