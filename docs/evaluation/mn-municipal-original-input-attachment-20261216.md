# Verified Minnesota municipal originals reach shared input

Four Blaine source PDFs were rehashed from the retained originals. For Hastings, the city archive returned the original voted minutes (PDF p. 5) and exact item packet (Option A pp. 2–5, fee schedule p. 10); both were fingerprinted. The 7–0 vote on Option A and fully accounted attendance make Fox’s vote attributable; seconding alone would not. This is one vote, not one per topic, and no proposed alternative tax change was counted. The retained evidence receipt records document bytes, pages and SHA-256.

The shared input loader now accepts five exact records: the two Blaine substantive motions, two different individual-applicant motions (separate permit context), and Hastings Option A. Inputs carry the local event as their subject, exact stable LRL identity, original provenance, and attribution and scope. None is relabeled as a vote on the forecast target or a current policy stance. The historical public-by date remains unknown; the first available cutoff is no earlier than verified receipt time.

The read-only canonical census found no legislators for the three queried incoming LRL identities yet. Do not insert or invent memberships. The same serializer has a projected-roster entry point for the two tied municipal identities before swearing-in. It uses naturally distinct projected IDs rather than production UUIDs:
```sh
node --import tsx scripts/preview-mn-projected-municipal-input.ts 15691 draft-proposal 2026-12-18T00:00:00Z
node --import tsx scripts/preview-mn-projected-municipal-input.ts 15680 draft-proposal 2026-12-18T00:00:00Z
```

Both projected cases were emitted and checked; earlier-cutoff payloads remain free of the later records. The candidate video, which lacks an independently verified exact statement, still is a hold. No activation, score adjustment, application deployment, or production database write.
