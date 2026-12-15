# HAMONYM — mandatory instructions for coding agents

## Current work scope

The user authorized Campaign Management Full V4 as one task. Use the approved HTML, implementation specification and coverage matrix for that scope. Separate authorization is required for work outside V4 and for changes to the Builder, vendor-v462, or the schema.

[HAMONYM_MASTER_PLAN.md](docs/HAMONYM_MASTER_PLAN.md) tracks tasks only. Existing project guidance still applies wherever it is consistent with these instructions.

## Mandatory HAMONYM UI standard

- Before any task that creates, changes, fixes, or reviews the HAMONYM user interface, read [hamonym-ui-standard](.agents/skills/hamonym-ui-standard/SKILL.md) and apply it as a mandatory project standard.
- Update the skill when Hagai approves a new cross-product design decision. Keep local decisions and unapproved proposals out of the standard. Changes to an approved principle require Hagai’s approval.

## Product acceptance and deployment

- Authentication, authorization and payments are core infrastructure. Design work must preserve them. Before any deploy, verify sign-in, protected access and payment routing with focused checks. UI acceptance remains manual. Payment verification must not create a charge.
- Netlify SANDBOX (https://hamonym.netlify.app) is the product manager's manual acceptance environment for all development tasks, including Campaign Design Library and AI Campaign Builder. Development and technical checks may run locally. Share localhost links only when the user explicitly requests them.
- Report the changes and technical test results, then obtain explicit approval before Commit, Push, or deployment. Include only the approved task's changes. Keep unrelated changes and frozen workstreams out of the release.
- Verify that Netlify serves the intended commit and that it matches the approved local code. Provide a direct Netlify link to the relevant screen for manual acceptance. Keep the task open until the user accepts it. Start the next task after the current acceptance closes.
- Automated UI tests are prohibited.

## Working rules

- Read HAMONYM_MASTER_PLAN.md and the specific approved specification before editing. The master plan is a backlog, not permission to implement every item.
- Work only on the explicitly authorized task IDs and files needed for them. Do not expand scope, invent UI, refactor globally, or start another task. Report blockers and propose alternatives; stop at the task boundary, not at every intermediate step.
- Builder / Studio UI and vendor-v462 are frozen. Do not modify them without separate explicit approval. Preserve existing campaign engine and public renderer. Integration fixes outside the Builder must be narrow and evidence-based.
- Approved HTML is a binding specification, not inspiration. Draft prototypes are not approved. Reuse existing Angular components and styles/services where possible; pure Angular, no legacy DOM bridges or parallel mechanisms.
- Use existing authoritative business data and stable IDs. No full stale document overwrite for unrelated edits. Preserve unknown fields, visibility choices, financial history, permissions, and existing campaigns. No automatic reconciliation of ambiguous old values.
- No MOCK payment or collection mechanisms. Use real Cardcom with appropriate environment credentials and explicit safeguards. Never trigger duplicate charges/receipts or real charges through simulated time.
- No proactive DB backups. Non-destructive development migrations are allowed only within approved scope. Flag destructive/production changes for explicit approval. No commit, push or deploy without approval.
- No UI testing of any kind: no browser, screenshots, visual comparison, responsive visual tests or UI E2E. User performs UI acceptance. Compilation and targeted backend/API/schema/business-logic tests are permitted as relevant and authorized.
- Before reporting completion, compare source implementation against each approved requirement. Report task ID, requirements implemented/not implemented, changed files, tests actually run, outstanding risks and deviations. Do not claim acceptance or functional success based on compilation alone.
- Update only the relevant MASTER status to awaiting acceptance after implementation; only the user can approve closure. Keep reports compact. Do not introduce shipping/fulfillment, invitation/import workflows or new features deferred in MASTER.
