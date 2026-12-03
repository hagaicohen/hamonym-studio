# Local historical catalog and converter

Use the restricted local historical inventory at `tools/hist11a/catalog.json`, and the existing archive working data under `tools/hist11a/local/`. Keep both out of Git. Private donor evidence and any donor approval manifests also stay local. Missing approval manifests grant no donor access.

Start the catalog API with `node tools/hist11a/catalog-server.cjs` and the existing local Angular proxy on port 4200 with `ng serve --proxy-config proxy.historical-local.json`. Catalog and preview requests require a server-verified Super Admin. Edits in the local catalog use the existing local state. Publishing and remote database or media writes are separate operations.

Converter inputs and outputs, including WordPress exports and generated drafts, must remain in the restricted local working directory. Run the catalog tests with the existing local source inventory installed, and validate the converter against local fixtures.
