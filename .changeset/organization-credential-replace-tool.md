---
'@giantswarm/backstage-plugin-agent-platform': patch
---

Replace key and Replace credential on an organization's Models and Connectors tabs, and a new key from Edit model, ask agent-manager's `replace_organization_credential`, which writes the credential's Secret only. A connector with several credential Secrets offers one Replace for each. An organization model's provider can no longer be changed on Edit model. Refusals say what to do, Replace needs agent-manager v2.24.0-rc.6 or later.
