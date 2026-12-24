---
'@giantswarm/backstage-plugin-kubernetes-react': patch
---

`Harness.getImage()` returns `undefined` for a kagent 2.0 Harness without `spec.workload`, such as the built-in `kagent`, `claude` and `codex` Harnesses, instead of throwing. The Agents pages no longer fail with "Cannot read properties of undefined (reading 'image')" on such a Harness.
