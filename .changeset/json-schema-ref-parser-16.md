---
'@giantswarm/backstage-plugin-gs': patch
---

Update `@apidevtools/json-schema-ref-parser` to v16, which resolves the `$ref`s in a Helm chart's values schema. A `$ref` is now only fetched over https from a public host: references to `http:` URLs, localhost, loopback, link-local or private addresses are refused, redirects are not followed, and a referenced file is capped at 5 MB.
