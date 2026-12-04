---
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-gs-common': patch
'@giantswarm/backstage-plugin-gs': patch
---

On a public agent the person may not change, the read-only alert (and the edit page) names the organization that shares it, whose admins change it, instead of the platform team. Usage's Organization select still offers the namespace of a removed organization, so its spend stays reachable, but lists it after the current ones with "Removed: this namespace no longer exists" under it: the cluster no longer has the namespace, as kube-state-metrics reports it, and nothing else names it as current. `KubeNamespaceCreated` joins the metrics registry. In fixture mode, `meadow` has the usage of a removed organization's namespace.
