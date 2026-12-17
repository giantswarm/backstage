---
'@giantswarm/backstage-plugin-agent-platform': patch
---

Ship context windows for the GPT models the codex harness runs: `gpt-6.3-astra`, `gpt-6.2-sol`, `gpt-6.1-terra` and `gpt-6-luna`, each with 1,050,000 tokens. Sessions on these models now show how full the context window is instead of a raw token count.
