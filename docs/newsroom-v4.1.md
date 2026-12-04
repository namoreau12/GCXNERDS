# Newsroom V4.1: coverage and package readiness

The existing newsroom command center now includes a read-only portfolio report in
`GET /api/newsroom/ops` under `portfolio`. Open `newsroom.html` to see four ranked
recommendations and expand the full queue for all stored articles and opportunities.
This is an advisory workflow, not a publishing worker, live news scan, or approval gate
on the existing publication endpoint. Existing article content and permissions are unchanged.

## Editorial workflow

1. Review recommendations and their blockers. Existing stored scores are not current audience measurements.
2. Inspect overlap flags. Exact normalized headline/search intent matches and explicit existing-article references suggest review of an existing URL. Shared topics alone never mandate merging.
3. Attach a complete package: body, reporting sources, hero, image source URL, alt text, credit, display rights, and SEO description.
4. Verify important claims with the source and record `verification: { status: "verified", checkedAt: "<ISO timestamp>", sourceUrl: "<attached source URL>" }`. This records human verification; it does not perform it. The verification source must appear in `sourceLinks`.
5. Record `lastReviewedAt`. Trackers require review after seven days; guides/hubs/living articles after thirty; other packages after seven. Missing, invalid, or future dates need review. Verification checks expire after seven days.
6. Record `heroImageRightsStatus` as `press-asset`, `approved`, `owned`, `licensed`, or `permission-granted`. A matching media entry with approved rights also qualifies. A URL or an “official” label alone does not establish display rights. Pending/source-link-only media cannot clear the hero check.
7. Preview and approve through the existing human publishing workflow. Readiness only checks metadata, not factual truth, layout, image availability, or legal rights.

Stored article JSON can carry these fields; V4.1 does not yet add a verification editor
or a persistent draft workflow to the intake form. No verification records are backfilled automatically.

## Ranking and coverage

Priority = stored opportunity score (0–100), minus 20 for stale or unknown review
dates and minus 15 for existing-coverage overlap, floored at zero. These are explicit
initial editorial heuristics, not learned performance weights. Missing scores stay
unscored. Expired candidates remain visible but cannot enter the top four. Top picks
prefer different known clusters, then fill remaining slots from the ranked queue.
All candidates stay visible. Cluster aliases use the configured ID/name/slug mapping.

Shared-source checks remove tracking parameters and fragments, preserve meaningful
query parameters, and flag identical URLs across packages. Multiple source domains
are not treated as proof of independent reporting. No external requests occur.

## Validation

Run `npm run test:newsroom`, `npm run check`, and `npm run build`.
The tests include a local HTTP smoke check and dashboard escaping/rendering checks.

## Remaining phases

Persistent draft editing and queue transitions, claim-level evidence and contradiction
tracking, media retrieval/rights review, the four current story packages, and scheduled
discovery/publishing remain follow-up work. No analytics-based weight changes are introduced.
