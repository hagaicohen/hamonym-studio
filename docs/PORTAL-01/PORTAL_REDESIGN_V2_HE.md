# PORTAL-01-DESIGN-V2

Specification: HAMONYM_PORTAL_01_REDESIGN_V2.html. V1 failed manual acceptance. V2 replaces the historical catalogue layout within the existing protected administration shell. R13 remains open.

| V2 requirement | Implementation | Manual check |
|---|---|---|
| Structure and density | One catalogue heading at 27px, 14px body and 15px card titles. Four-column row cards with 78×62 thumbnails, action controls and a separate slim bottom row. Three live totals. | Compare top-level hierarchy, card and footer geometry with V2. |
| All 192 records | Default entry loads the full compact catalogue. Existing selected-index subset remains available as an explicit filter. True filtered counts and 25 rows per page. | Confirm 192 on entry, search by tags, title, organizer or ID, filter category and preparation/designation. |
| Separate workflow states | Preparation and designation update revision-checked catalogue fields. Portal draft choice uses the existing draft settings endpoint. Public status is read-only. Group selection starts empty and the header checkbox selects the visible page. | Check each state separately and verify a designation change does not publish. |
| Shared opening and editing | Campaign title, View and Studio share the catalogue's existing preferred draft resolution. Link to the validated HTTPS original URL, otherwise disable Source. Keep the existing shared drawer, provenance and proposal controls. Cover and media gaps are reported in the drawer. | Open the same campaign in View and Studio, then inspect Source and Properties. |
| Metrics | Keep the original authoritative values. Unverified or conflicting metrics are withheld from the card and shown with evidence in the drawer. Amount sorting compares values only within a common unit or currency. | Check verified values, an unverified record and mixed units. |
| Responsive content | Grid changes according to catalogue content width. Actions move below at 1050px. At 680px the identity spans a two-column content grid. Long titles and actions can wrap. | Check 1920, 1440, 1280, 1024, 768 and 390px, plus 125% zoom, long titles, empty results and an open drawer. |

Changed: historical-campaigns.component.html, .css and .ts, portal-home-settings.component.html, MASTER PLAN. The catalogue uses the existing local cover cache and permissions. The existing campaign renderer and data contracts are preserved.
