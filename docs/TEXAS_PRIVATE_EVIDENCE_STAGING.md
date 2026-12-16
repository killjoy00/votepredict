# Texas research: private review staging

The application and historical corpus are separate from this offline handoff. This research path links officially filed proposal versions, named journal records, and late prior-office additions without admitting evidence to the production database or forecasts. The public-source companion is described below. Use it alongside #1804, #1807, and #1812, not as another historical acquisition lane.

## Run locally, never in CI with real files

Keep every input and output outside the Git checkout. Use the exact identity snapshot referenced by the proposal register and its finalized prior-office successor. This version is deliberately scoped to the first bounded pass, not a generic session importer.

```sh
python3 scripts/stage-texas-research-private.py \
  --base-identity /your-private-directory/base-identity.json \
  --final-identity /your-private-directory/finalized-identity.json \
  --proposal-register /your-private-directory/verified-proposals.json \
  --output /your-private-directory/review-stage.json
python3 scripts/test-stage-texas-research-private.py
```

The command prints counts and the output SHA-256, never evidence rows. It refuses CI, paths inside the checkout, identity or term drift, duplicate semantic keys, mismatched vote totals, and conflicting existing output. An exact rerun verifies the existing bytes without rewriting. The output is owner-readable/writable only. Include no actual research inputs, staged outputs, paths, or fingerprints in repository files or CI artifacts.

## Review contract

- **Prefiles:** observe one version as of the public source snapshot. Store filing action, source and version fingerprints separately. The publisher's label “Introduced” is the PDF version name, not proof of floor introduction, approval, or enactment.
- **Event bindings:** keys are jurisdiction/session/recording chamber/journal record number, with person rows additionally keyed by permanent LRL ID. Match an existing event by that key instead of importing the same journal record as a new fact. Verify existing source and action labels; stop on disagreement. Roll-call attendance, support, opposition, aggregate-only events and statements of intent are different observations. Second reading and amendments are not final passage. A previous vote is not a current position.
- **Prior offices:** review only appended, source-backed office rows, keyed by permanent LRL ID and normalized office name. An exact match is a reference, not another office. Retain date precision, missing endpoints, and conflicts; blank means unverified, not “never held office.”
- **State boundaries:** held or vacant seats remain held or vacant. A verified historical vote for a held 2027 candidate has a historical identity but no projected seat binding in the vote row. There are no qualification, sworn roster, policy inference, or model eligibility changes.

The staging payload is not a production migration, app loader, merge instruction, or deployment authorization.

## Public-source companion

[`research/texas-public-source-evidence-20261216.json`](../research/texas-public-source-evidence-20261216.json) contains only official-source-linked proposal versions, reported authorship, historical journal evidence, and prior office facts. It includes only necessary official identity links and source-linked provisional seat references, kept separate from historical votes. A recount or eligibility hold and a vacancy have no occupant binding. It contains no private ledgers or hashes of private files, unsupported eligibility assumptions, private data paths, or campaign finance. The workflow tests synthetic inputs and separately checks this public-source companion. No application reader, workflow dispatch, database seed, or deployment is added.
