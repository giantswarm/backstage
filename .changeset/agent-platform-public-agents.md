---
'@giantswarm/backstage-plugin-agent-platform': minor
---

The agent lists show the public agents of every organization, each with its organization and a Public badge, which says that the organization shares the agent with everyone and that it may use the organization's credentials. The portal names a public namespace's organization from agent-manager's answers only (`list_organizations`' `publicNamespace` and `list_agents` with `public: true`), and every agent tool on a public namespace, the start of a session included, goes out with `organization` and `public: true`. Before a person's first session on a public agent of an organization they are not a member of, the portal shows the organization, the agent's tools and that the agent acts as the person, and starts the session only on Start session.
