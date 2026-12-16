# Minnesota House named committee amendments: offline context pilot

The [public-source manifest](../../data/evidence/mn-house-committee-amendment-context-v1.json) covers a bounded 94th Legislature, 2026 regular-session sample: nine exact committee amendment motions at three meetings. All nine motions were recorded as not adopted. The official minutes and marked roll sheets support 133 named binary choices (67 yeas, 66 nays) across 45 LRL-linked people, plus one held nonbinary record.

| Meeting | Exact amendments | Named binary choices |
| --- | --- | ---: |
| [Apr. 16 Higher Education Finance and Policy](https://www.house.mn.gov/committees/minutes/94012/101814) | HF4252 A8, A12, A13, A14, A15, A16 to H4252DE2 | 84 |
| [Apr. 13 Transportation Finance and Policy](https://www.house.mn.gov/committees/minutes/94023/101726) | HF4449 A2, A3 | 32 |
| [Mar. 17 Human Services Finance and Policy](https://www.house.mn.gov/committees/minutes/94014/101584) | HF4101 A2 | 17 |

Read the corpus offline with no credentials or network:

```sh
npm run -s data:evidence:mn-house-committee -- 15504 HF4252 H4252A8 2026-04-16
npm run -s data:evidence:mn-house-committee -- 15605 HF4101 H4101A2 2026-03-17
```

The programmatic offline counterpart is `readMinnesotaHouseCommitteeEvidence` in [forecast evidence access](../../src/evidence/forecast-evidence-access.ts). It requires the exact LRL person ID, bill identifier, amendment code, and meeting day. The result preserves the printed names, named choice on that amendment only, exact motion and recorded outcome, official URL and file fingerprint, and available source locators. Missing key or missing ballot means unknown. LRL IDs and source keys are not canonical member, bill or event database IDs.

Two primary-source caveats matter. The Transportation meeting index mislabels the A2 roll sheet as HF4492; the actual roll sheet identifies HF4449 and matches the minutes. The Human Services meeting minutes show Kim Hicks excused at opening and abstaining on the roll; the separate ballot sheet marks absent. The reader holds that record with a null choice and the conflicting source labels. The PDF linked as minutes on that meeting index actually belongs to a different committee meeting on March 17, 2025, so it is logged as excluded; use the official 2026 HTML minutes and separate marked roll. It does not substitute either label or explain the vote threshold from a tally.

This is committee research context, not a floor passage, position on the underlying bill, present stance, or automatic feature. Listed attachment posting dates do not certify original public-by timestamps; historical eligibility remains false and `availableAt` is null. No production read/write, source import, API, activation or scoring is part of this pilot.
