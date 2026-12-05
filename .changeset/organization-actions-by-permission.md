---
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-gs-common': patch
'@giantswarm/backstage-plugin-kubernetes-react': patch
---

On an organization's page, Add member and Remove are now offered only to a person the cluster lets write the organization's RoleBindings, each by the verbs its tool writes (create and update to add, update and delete to remove); a person who may do neither reads "Only the organization’s admins add and remove members." instead, and the table has no empty Remove column; when the check fails, neither the actions nor the note show. `useSelfSubjectAccessReview` now also returns `isError`, to tell a failed review from a no. Delete organization and Erase now are offered only when the cluster also allows `delete` on that Organization, as `delete_organization` checks. Fixture mode answers these access reviews by the person's role, and its new `no-org-create` scenario shows the Organizations page to someone who may not create an organization.
