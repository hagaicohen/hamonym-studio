# PORTAL REDESIGN V1

## Baseline recorded before changes

- Acceptance worktree: integration/acceptance-20261204, port 4200, R13.6 awaiting manual acceptance.
- Local catalogue: 192 records. Draft revision 3, 23 selected, historical region enabled, home cap 9. Two independent legacy planned flags (1576, 4265); zero draft includeInBundle flags.
- Public endpoint on port 4200: revision 0, zero public archive IDs. Angular public manifest: empty. Local release candidate: 23 staged records. Publication disabled by acceptance profile.
- Preserve campaign renderer, public archive packaging, catalogue and media rights. Existing seven source-file gaps, video 346, visual HERO, Read More and performance acceptance remain open.

## Implementation

- Reused the portal admin route, revisioned settings service, category picker, platform organization lookup, historical catalogue commands and protected static media cache. The unified screen owns portal selection and temporary bulk selection separately. Existing catalogue, attribute and review routes remain available as contextual tools.
- The shell toolbar opens the guarded portal preview route in a frame or a separate tab. Both render PortalHomeComponent and the actual campaign cards. An ephemeral, same-origin channel sends only the in-memory draft snapshot. No draft is written to browser storage for preview. The frame uses actual viewport widths of 1280, 820 and 390 CSS pixels. Saved draft remains available on the separate protected draft route. Existing studio-owned colors continue to take precedence when origin is provided.
- Added optional section item limits, HERO position and visibility, and ordered organization selections. Older documents retain their defaults. The public projection now carries the saved home count.
- Moved draft, preview, version and publication actions into the shell. Publication still requires server enablement, explicit confirmation, both revisions and an approved archive manifest. No live data was published.
- Fixed a catalogue PATCH regression where the later local rows declaration shadowed the catalogue rows used to validate the batch. This caused metadata updates to fail with 503 before revision validation.
- Acceptance remains manual. Check archive preview and covers, mobile table cards and controls, draft persistence, section order and limits, metadata and bulk changes, and public revision isolation.

## Live preview acceptance

1. Open Preview from each admin section. Change the frame width between desktop 1280 px, tablet 820 px and mobile 390 px. The frame runs the same guarded home route at each width.
2. Open the live preview in a second tab. Leave the admin tab open, then change campaign selection, order, item limit, color, headings, organizations and area visibility. Both previews should update before draft save. Open the ended-campaign list from the preview to check the same unsaved selection.
3. Save the draft and independently confirm that the public portal revision did not change. Close the admin tab and confirm that the separate preview indicates its connection ended.
4. The acceptance server permits framing only the local private preview route in addition to the existing video embeds. The live snapshots are scoped per admin session and sent over a same-origin channel, with no browser-persistent draft copy.
