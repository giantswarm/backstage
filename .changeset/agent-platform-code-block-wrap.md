---
'@giantswarm/backstage-plugin-agent-platform': patch
---

Code blocks in agent replies now wrap long lines instead of scrolling sideways. Line breaks and each line's indentation stay as written, and a wrapped continuation starts at the block's left edge, so a long-lined block such as a system prompt the agent proposes reads without scrolling. The same applies to code blocks in a skill's instructions and in the agent's questions; the skill file viewer still shows a whole file unwrapped.
