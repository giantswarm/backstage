# @giantswarm/backstage-plugin-agent-platform-react

## 0.1.0

### Minor Changes

- 0ab4ecd: Add the Agent Platform's session panel: in the shell, "Inspect with AI" and "Troubleshoot with AI" buttons start an agent platform session with the page's prompt and show it in a side panel that stays open while you move around the portal. The new `agent-platform-react` library holds the panel's API ref and `AgentPromptButton`, which on classic pages stays the legacy AI chat button. The agent is `agentPlatform.metaAgents.portalAssistant`, or the installation's default agent. The shell's cluster page gets the button in its header, with the classic cluster page's prompt; the classic page's button looks and works as before. Docked, a side panel (the session panel and the create-agent assist) is resized by dragging its left edge or with the keyboard on it, between 320px and half the window; the width is kept per browser.

### Patch Changes

- Updated dependencies [f100bad]
- Updated dependencies [d553603]
- Updated dependencies [77d1c12]
- Updated dependencies [77d1c12]
- Updated dependencies [5d16007]
- Updated dependencies [2f03302]
- Updated dependencies [c74bb35]
- Updated dependencies [01a63aa]
- Updated dependencies [d0f4197]
- Updated dependencies [0f3570e]
- Updated dependencies [b06949e]
- Updated dependencies [dbd826c]
- Updated dependencies [21927b0]
- Updated dependencies [2f03302]
- Updated dependencies [168ca66]
- Updated dependencies [cefb9d4]
- Updated dependencies [e8c5832]
- Updated dependencies [3b4a31f]
- Updated dependencies [a673e4c]
- Updated dependencies [7d735e1]
- Updated dependencies [0ab4ecd]
- Updated dependencies [269c67b]
- Updated dependencies [a7ecd9d]
- Updated dependencies [e36a91c]
- Updated dependencies [7befd90]
- Updated dependencies [5dac044]
- Updated dependencies [d29861d]
- Updated dependencies [2b04f75]
- Updated dependencies [172b3de]
- Updated dependencies [daa939d]
- Updated dependencies [164b2e4]
- Updated dependencies [9d415e8]
- Updated dependencies [c65ee7b]
- Updated dependencies [3627dfd]
- Updated dependencies [7e12f91]
- Updated dependencies [b905271]
- Updated dependencies [671372c]
- Updated dependencies [a5971c9]
- Updated dependencies [129b0af]
- Updated dependencies [8a0680a]
- Updated dependencies [7d5a160]
- Updated dependencies [f5615a0]
- Updated dependencies [f1e56fe]
- Updated dependencies [21927b0]
- Updated dependencies [21927b0]
- Updated dependencies [2c1d5dd]
- Updated dependencies [c514d90]
- Updated dependencies [35f1cdd]
- Updated dependencies [c837c1f]
- Updated dependencies [249a84a]
  - @giantswarm/backstage-plugin-ui-react@0.11.0
  - @giantswarm/backstage-plugin-ai-chat-react@0.6.1
