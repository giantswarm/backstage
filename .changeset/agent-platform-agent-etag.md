---
'@giantswarm/backstage-plugin-agent-platform': patch
---

Saving an agent sends the `etag` agent-manager reported for it in place of `expectedGeneration`, and an older agent-manager without `etag` still gets `expectedGeneration`. A stale `etag` shows the same conflict as a stale generation.
