---
'@ecopages/core': minor
'@ecopages/content-processor': minor
'@ecopages/react': minor
'ecopages': minor
---

Remove API nothing used:

- `assertIsViewReference` from `@ecopages/core/view-reference`; use `isViewReference`.
- `assertContentEntryOwnerLane` from `@ecopages/content-processor/ownership`; `invokeContentEntry` applies the same check.
- `normalizePageLayoutComponents` from `@ecopages/react/layout-compose`.
- The `ECOPAGES_ROLLDOWN_BUILD_METRICS` variable, which logged nothing; set `ECOPAGES_REQUEST_PIPELINE_METRICS` for request measurements.
