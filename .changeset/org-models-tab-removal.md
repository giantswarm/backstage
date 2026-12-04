---
'@giantswarm/backstage-plugin-agent-platform': minor
---

An organization's page has no Models tab any more: its models are on Customize › Models, filtered by Owner, and the tab's former address lands on Members. `ORGANIZATION_PAGE_TABS` no longer lists `models`. A model's page offers Replace key in its actions menu, for an organization's model (in its organization namespace or its public one) to a person who may add the organization's models and replace its Secrets: its admins; on Pending erase and while Erasing it is disabled, with the reason. Above an organization's tabs its admins see an alert when it has no model yet (with New model) or none marked as the default (with Customize › Models). New model offers an organization's public namespace as an Owner, "<organization> (public)", to whom the cluster lets create ModelConfigs there.
