---
'@giantswarm/backstage-plugin-agent-platform': minor
---

The platform's namespace is the one each installation's agent-manager names in `get_info` (`namespaces.default`), no longer `kagent` everywhere: agents and models there show the owner Platform, and the installation's models are added and saved there. Before an installation changes over to the platform public namespace this is `kagent`, after it `public-agents`. While `get_info` is still read, the agent page shows a placeholder for the owner and the lists show none; where it cannot be read, the namespace is named as it is.
