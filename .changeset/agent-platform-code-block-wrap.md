---
'@giantswarm/backstage-plugin-agent-platform': patch
---

Code blocks in agent replies now wrap long lines instead of scrolling sideways, keeping their line breaks and indentation, so a long-lined block such as a system prompt the agent proposes reads without scrolling. The same applies to code blocks in a skill's instructions and in the agent's questions; the skill file viewer still shows a whole file unwrapped.
