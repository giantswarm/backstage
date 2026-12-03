---
'@giantswarm/backstage-plugin-gs-common': patch
---

In fixture mode, every seeded muster workflow and every seeded cluster of the Platform section carries a `shows` note, which their record types require: a workflow's says whether it has a validation warning and how the Workflows list shows its source, category and tags; a cluster's says what its page shows first (the management cluster of the environment, creating, deleting, GPU, Azure, through GitOps or by hand), then Kubernetes past its end of life, a Karpenter pool, a node not ready and a Gateways tab of older bundles where it has them. `docs/fixtures-index.md` lists them under Workflow and Cluster, with each path in the base data set. The fixtures subpath exports `FIXTURE_INDEX_PAGES` (with `FixtureIndexPage` and `FixtureIndexRow`) and `fixtureClusterNamespaceOf`, so tests of the plugins can check each path against what their fixture APIs serve.
