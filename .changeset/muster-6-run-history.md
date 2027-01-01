---
'@giantswarm/backstage-plugin-muster-backend': minor
---

A workflow's run history works with muster 6, whose `core_workflow_run_list` and `core_workflow_run_get` replaced muster 5's `core_workflow_execution_list` and `core_workflow_execution_get`. The backend asks each installation's muster which of them it has, so one portal serves installations on both majors, and an upgrade or a rollback needs no restart. `/executions` keeps its shape: at a muster 6, `total` is `null` when there are more runs than the page has, `offset` plus `limit` may not exceed 1000, and a run carries muster 6's own fields (`subject`, `dry_run`, `waiting`, …). `/executions/stats` also counts `cancelled` and `dry_runs`, and its `runs` is `null` when muster does not say how many there are.
