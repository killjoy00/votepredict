import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const fixtures = [
  [
    "successful bounded receipt",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "completed_batch",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "PASS",
    "COMPLETED"
  ],
  [
    "missing",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "BLOCKED",
    "MISSING"
  ],
  [
    "interrupted",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "BLOCKED",
    "INTERRUPTED"
  ],
  [
    "partial",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "partial_failure",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "BLOCKED",
    "PARTIAL_FAILURE"
  ],
  [
    "orphan",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "completed_batch",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "BLOCKED",
    "BLOCKED"
  ],
  [
    "duplicate",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "completed_batch",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "BLOCKED",
    "BLOCKED"
  ],
  [
    "duplicate terminal",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "completed_batch",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "completed_batch",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "BLOCKED",
    "BLOCKED"
  ],
  [
    "unarchived responses",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "completed_batch",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 2,
            "failed": 0
          }
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "BLOCKED",
    "BLOCKED"
  ],
  [
    "incomplete readback",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": true,
      "receiptReadbackComplete": false,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "completed_batch",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "BLOCKED",
    "UNVERIFIED"
  ],
  [
    "not expected",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": false,
      "receiptReadbackComplete": true,
      "events": [],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "PASS",
    "NOT_EXPECTED"
  ],
  [
    "unexpected activity",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": false,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "completed_batch",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "BLOCKED",
    "BLOCKED"
  ],
  [
    "missing budget",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "completed_batch",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        }
      ],
      "budget": {}
    },
    "BLOCKED",
    "COMPLETED"
  ],
  [
    "stale budget",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "completed_batch",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-11T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "BLOCKED",
    "COMPLETED"
  ],
  [
    "warning",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "completed_batch",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 7,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "WARN",
    "COMPLETED"
  ],
  [
    "budget block",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "completed_batch",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 8.5,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "BLOCKED",
    "COMPLETED"
  ],
  [
    "budget stop",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "completed_batch",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 10,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "BLOCKED",
    "COMPLETED"
  ],
  [
    "second completion",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "completed_batch",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        },
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "124",
          "state": "started",
          "startedAt": "2027-01-12T17:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "124",
          "state": "completed_batch",
          "startedAt": "2027-01-12T17:00:00Z",
          "finishedAt": "2027-01-12T17:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "BLOCKED",
    "BLOCKED"
  ],
  [
    "overlap",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "completed_batch",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        },
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "124",
          "state": "started",
          "startedAt": "2027-01-12T16:00:30Z"
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "BLOCKED",
    "BLOCKED"
  ],
  [
    "nonoverlapping retry",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "partial_failure",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        },
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "124",
          "state": "started",
          "startedAt": "2027-01-12T17:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "124",
          "state": "completed_batch",
          "startedAt": "2027-01-12T17:00:00Z",
          "finishedAt": "2027-01-12T17:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "PASS",
    "COMPLETED"
  ],
  [
    "future day",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-14",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "completed_batch",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "BLOCKED",
    "UNVERIFIED"
  ],
  [
    "invalid day",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-02-30",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "completed_batch",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "BLOCKED",
    "UNVERIFIED"
  ],
  [
    "zero-budget spend",
    {
      "asOf": "2027-01-13T16:00:00Z",
      "expectedDay": "2027-01-12",
      "collectionExpected": true,
      "receiptReadbackComplete": true,
      "events": [
        {
          "schemaVersion": "2027-collection-event-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "started",
          "startedAt": "2027-01-12T16:00:00Z"
        },
        {
          "schemaVersion": "2027-collection-report-v1",
          "session": "2027-2028",
          "day": "2027-01-12",
          "runId": "123",
          "state": "completed_batch",
          "startedAt": "2027-01-12T16:00:00Z",
          "finishedAt": "2027-01-12T16:01:00Z",
          "counters": {
            "requests": 3,
            "archived": 3,
            "failed": 0
          }
        }
      ],
      "budget": {
        "vercelCpuHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelMemoryGBHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelInvocations": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "vercelTransferGB": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "neonCUHours": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "githubRunnerMinutes": {
          "verified": true,
          "used": 1,
          "limit": 10,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        },
        "aiUsd": {
          "verified": true,
          "used": 1,
          "limit": 0,
          "observedAt": "2027-01-13T16:00:00Z",
          "periodStart": "2027-01-01T00:00:00Z",
          "periodEnd": "2027-02-01T00:00:00Z"
        }
      }
    },
    "BLOCKED",
    "COMPLETED"
  ]
] as const;
for (const [name,input,status,collection] of fixtures) {
  test('session ops monitor: '+name, () => {
    const result=spawnSync(process.execPath,['scripts/inspect-session-operations.mjs'],{
      input:JSON.stringify(input),encoding:'utf8',timeout:5000,
    });
    assert.ifError(result.error);
    const report=JSON.parse(result.stdout);
    assert.equal(report.status,status);
    assert.equal(report.collection,collection);
    assert.equal(report.authorization,false);
    assert.equal(result.status,status==='PASS'?0:status==='WARN'?1:2);
  });
}
test('session ops monitor: rejects invalid JSON without leaking input', () => {
  const r=spawnSync(process.execPath,['scripts/inspect-session-operations.mjs'],{input:'invalid-secret-marker',encoding:'utf8',timeout:5000});
  assert.equal(r.status,2);
  assert.ok(!r.stdout.includes('invalid-secret-marker'));
  assert.ok(!r.stderr.includes('invalid-secret-marker'));
});
