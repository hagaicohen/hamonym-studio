# Portal public archive bundle

`portal-public-archive.json` is the approved public homepage snapshot. Its order is the display order. Copy into it only card fields and local covers explicitly approved for public distribution. Use a public-safe approval reference. The private preview catalog is independent and is never an input to the bundle.

Use the existing category ID and capture the approved platform and category colors in the snapshot. The existing portal settings response can reconcile the current category colors, section visibility and catalog presentation designations. It returns only designated IDs already present in the public bundle. Changing a designation does not grant publication approval. Withdrawing publication requires removing the card and its asset from the public bundle because deployed static content remains downloadable.

Place approved WebP or AVIF covers under `public/portal/archive-covers/`. Use files no larger than 120 KiB per card and record their actual dimensions. Keep monetary fields null when they are unapproved or unknown. Add a story path only when an approved public read-only route exists. The PNG used for the local HERO is independent of the archive cover bundle.

Run `node --test tools/hist11a/public-archive-bundle.test.cjs` before accepting bundle changes.

Full stories load on demand at `/archive/<slug>`, using the existing Simple Studio renderer in read-only mode. For each approved story, save `page.json` and its approved media in `public/portal/archive-pages/<slug>/`. The file contains version 1, the same public-safe approval reference as the card, the public Studio document and approved bindings, approved metrics, and local media bindings. It may include publicly approved YouTube and Vimeo embeds. Private acceptance metrics, donor records and private media must stay out of the public files. The asset check verifies package structure. Publication and rights review determine which files enter the package.

## Stage a full release

Use Python 3.11 or later with Pillow installed. The packager reads approved public exports of the selected revisions from Simple Studio. The document input contains only `studio` and `metrics`. The `studio` object contains the public document, approved media bindings and, where authorized, the public rewards, partner logos and historical support amounts. Preserve the renderer's media handles in this document. The package binds them to campaign-local files or to explicitly approved player embeds.

The release approval JSON has `version: 1`, `scope: "public-archive-release"`, the existing `historicalVisible`, `defaultAccent` and `categoryAccents` snapshot values, and an ordered `campaigns` array. Each entry contains:

- `approvedForPublication: true` and `card` with the existing public card fields except `storyPath` and `cover`. The packager generates those fields from the stable numeric source ID and the compressed cover.
- `page` and optional `cover`, each with a source-relative `file`, exact `sha256`, and `approvedForPublication: true`.
- `media` with one entry per approved document binding. Each has `role`, `ordinal` and `approvedForPublication: true`, plus either `file` and `sha256` or an `embed` URL. Use canonical `https://www.youtube.com/embed/<id>` or `https://player.vimeo.com/video/<id>`; Vimeo may include an approved unlisted-video hash in `h`.

```text
python tools/hist11a/build-public-archive.py build release-approval.json APPROVED_EXPORT_DIR dist/archive-release
python tools/hist11a/build-public-archive.py check dist/archive-release
```

The staged output contains the card snapshot, the existing fast cover directory, and one folder per stable ID. Each folder contains its public page, campaign assets, and a manifest of file sizes and SHA-256 digests. The builder creates WebP derivatives without upscaling, strips image metadata and preserves original MP4 and WebM bytes. The check verifies every binding, file, format and digest. Repeat generation in a fresh staging directory using the newly approved export after any authorized edit. Only a separate authorized release may take the staged output into the Angular asset tree. Opening a public archive page reads its local JSON and does not call the portal settings API.

## Withdraw a public archive release

Changing homepage presentation in portal settings leaves approved archive files available. For an actual withdrawal, prepare a candidate bundle omitting the campaign and run `node tools/hist11a/portal-archive-withdrawal.cjs OLD.json CANDIDATE.json CANDIDATE_ORIGIN`. This reports exact cover paths, story directories, and cache keys. It fails if withdrawn files are still present in the candidate origin. Shared covers stay available for retained cards.

The authorized release must remove the reported files from the serving origin, retire the old HTML and JavaScript releases that embed the withdrawn card, and purge the exact URLs and story asset prefixes in the hosting cache. Include the previous hashed JavaScript paths from the host's deployed release inventory. Verify the retired origin paths with cache bypass and verify they are no longer available through the public cache. The planning command performs no writes or cache operations.
