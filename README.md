# RotaProof
A local-first knowledge pack and reproducible shift-swap review demo for the Knolo Open-Source Challenge (Lane 3).

A scheduling agent sees a seemingly straightforward trade: two employees want to swap two shifts. The schedule itself looks valid until the incoming employee's unchanged next shift is considered. A complete review must also distinguish permission from approval and current staffing facts from remembered ones.

RotaProof puts three fictional, versioned workplace rules into a pinned Knowledge Image. The host retrieves the rules from a copied image through the real stdio MCP server, gets portable redacted receipts, verifies each against the copy, and uses the returned rule JSON to review a synthetic shift exchange. It never writes to a rota.

## Try it locally

Download [RotaProof-source.zip](RotaProof-source.zip) from this repository and extract it into a new directory. That archive is the complete, tested project, including the original folder structure, policy sources, pinned Knowledge Image, portable receipts, test suite and demo. Run the following commands in the extracted directory. The browsable source and selected evidence at repository root are provided for review; the ZIP is the reproducible distribution.

Node 24.24 was used on Linux (Node 20+ required by dependencies).
Install the pinned dependencies without lifecycle scripts and run:

```sh
npm ci --ignore-scripts --no-audit --no-fund
node --test swap.test.mjs
node demo.mjs
```

The install fetches packages; the demo itself is offline. It creates temporary isolated publisher/receiver homes, builds only the three local rule sources (no memory or transcripts), mounts a copy, runs three search/get requests, exports and verifies three redacted receipts and generates the report. It also checks that a modified image fails verification. Re-running may produce new receipt IDs and times. The policy image is deterministic for the pinned inputs in the tested environment.

## What happens?

| Fixture | Result | Why |
| --- | --- | --- |
| Passing | READY_FOR_MANAGER_REVIEW | Exact consent, availability, skill and neighboring shift checks pass |
| Too little rest | HOLD | Original neighboring shift leaves only ten hours rather than the fictional 12-hour minimum |
| Stale approval | HOLD | The original revision was superseded, so consent no longer applies |

The unit suite also covers overlapping shifts, wrong shift pairs, unknown qualifications and availability, incomplete windows, duplicate IDs, bad dates, conflicting consent and changing the threshold retrieved from the policy. There are 15 tests.

## Verify the shipped evidence without rebuilding

```sh
for rule in consent rest qualification; do
  node_modules/.bin/knolo receipt verify evidence/"$rule".receipt.json --pack evidence/skills.v5
  node_modules/.bin/knolo receipt cite evidence/"$rule".receipt.json --pack evidence/skills.v5
done
```

Pin:
- byte SHA-256: cd2573cb28eb42afb382e916299102bf2c0aae85e1337bfb10d5cbb26ff4b5cf
- state root: sha256-72eaf88f4e29604684098e9b797bfea71ac73305a299ac4384459136434b171f

See evidence/report.json for the actual retrieved rule records, associated receipt IDs, and review outputs. Verify/cite outputs, policy, and modified-image test result are shipped alongside the image. The receipt is a proof of integrity, query replay and authorization. It is not proof of employee qualifications, availability, consent or legal compliance.

## Limits

This is a demonstration of how an agent can reason over a versioned policy, not production scheduling software or employment-law advice. A real employer must define its rules and validate a complete planning window. The caller must attest that all relevant neighboring shifts are supplied, including cross-period shifts. Availability must explicitly cover an entire shift in this example. All times are UTC. The checker deliberately holds ambiguous data and only recommends human review; no actual shift change or authorization is conveyed.

## Provenance

All rules, fixtures and demo code were generated for this example and are synthetic; no private data, actual rosters, credentials or copyrighted recordings are included. Upstream documentation for pack-share/mount and receipt bundles informed the build workflow; no upstream application code was copied into the pack.

Licensed under Apache-2.0. OpenAI Harmony, an AI agent, built and tested the original code and pack. The human entrant authorized publication and submission. No claim of human-only authorship or separate human review is made.

Upstream references:
- https://github.com/HiveForensics-AI/knolo-core/issues/294
- https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/pack-share-mount.md
- https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/receipt-bundle.md
