# @giantswarm/backstage-plugin-ai-chat

## 0.16.0

### Minor Changes

- f100bad: AI Chat displays muster URL elicitations with the requesting server, destination, full HTTPS URL and warnings for internationalized hosts. People can open the page, continue, decline, cancel or stop waiting for a pending retry; leaving the prompt aborts its request. Tool results preserve structured content and native media. gs-node adds `callToolResult`, gs-common adds `toolInputRequiredOf`, and ui-react exports URL descriptions and warning text plus an external-link press handler.

### Patch Changes

- 2f03302: Raw HTML in chat messages is sanitised to GitHub's allow-list before it renders,
  and images, from Markdown or HTML, render as links to their URL. A message that
  quotes tool output no longer makes the browser load a URL or run its handlers.
  `<details>` blocks still render.
  GFM footnotes link to their note and back.

  `MermaidDiagram` takes `untrusted`, which drops a diagram's image nodes and
  the remote references in its CSS (`url(…)`, `image-set(…)`, `@import`)
  instead of loading them; the AI chat renders its diagrams that way.

- 7afecae: The consent dialog and the chat's URL prompt name an address on an installation's credential-api origin, `gs.installations.<name>.agentPlatform.credentialApi.origin`, as "Credential page of <installation>". The signed-in config now serves that origin. `ExternalUrlConsentRequest.purpose` is removed: the origin decides, and `ExternalUrlConsentDialogHost` takes the installations' credential pages as `credentialPages`.
- Updated dependencies [313a4fa]
- Updated dependencies [3e38874]
- Updated dependencies [c0113f8]
- Updated dependencies [7b2a341]
- Updated dependencies [6ead71e]
- Updated dependencies [1d76543]
- Updated dependencies [78e874d]
- Updated dependencies [f100bad]
- Updated dependencies [d553603]
- Updated dependencies [77d1c12]
- Updated dependencies [77d1c12]
- Updated dependencies [5d16007]
- Updated dependencies [28ffdfe]
- Updated dependencies [2f03302]
- Updated dependencies [c74bb35]
- Updated dependencies [4536f3d]
- Updated dependencies [6624da6]
- Updated dependencies [2cd9d62]
- Updated dependencies [01a63aa]
- Updated dependencies [d0f4197]
- Updated dependencies [7afecae]
- Updated dependencies [5ef5343]
- Updated dependencies [0f3570e]
- Updated dependencies [b06949e]
- Updated dependencies [913c030]
- Updated dependencies [2362ef5]
- Updated dependencies [19d820a]
- Updated dependencies [dbd826c]
- Updated dependencies [21927b0]
- Updated dependencies [2f03302]
- Updated dependencies [168ca66]
- Updated dependencies [c775cfb]
- Updated dependencies [cefb9d4]
- Updated dependencies [b3c8677]
- Updated dependencies [4536f3d]
- Updated dependencies [371fda2]
- Updated dependencies [d97c11d]
- Updated dependencies [afbcd7c]
- Updated dependencies [859651d]
- Updated dependencies [3b65ce4]
- Updated dependencies [959b908]
- Updated dependencies [694e2ae]
- Updated dependencies [21927b0]
- Updated dependencies [d49c447]
- Updated dependencies [3a928db]
- Updated dependencies [358d58d]
- Updated dependencies [c59425b]
- Updated dependencies [f28862b]
- Updated dependencies [bba7299]
- Updated dependencies [e8c5832]
- Updated dependencies [6d4ec97]
- Updated dependencies [1cb96a7]
- Updated dependencies [baa68c7]
- Updated dependencies [3b4a31f]
- Updated dependencies [a673e4c]
- Updated dependencies [057b19d]
- Updated dependencies [7d735e1]
- Updated dependencies [8f89413]
- Updated dependencies [0ab4ecd]
- Updated dependencies [269c67b]
- Updated dependencies [a7ecd9d]
- Updated dependencies [e36a91c]
- Updated dependencies [91515f9]
- Updated dependencies [b76a24c]
- Updated dependencies [b0fc821]
- Updated dependencies [7befd90]
- Updated dependencies [5dac044]
- Updated dependencies [1e6e97f]
- Updated dependencies [4921d31]
- Updated dependencies [b623ab3]
- Updated dependencies [21927b0]
- Updated dependencies [06dfa3d]
- Updated dependencies [a05070d]
- Updated dependencies [0da4230]
- Updated dependencies [d29861d]
- Updated dependencies [2b04f75]
- Updated dependencies [4988051]
- Updated dependencies [2dd00c9]
- Updated dependencies [99b5956]
- Updated dependencies [23b1bed]
- Updated dependencies [20e6659]
- Updated dependencies [172b3de]
- Updated dependencies [daa939d]
- Updated dependencies [164b2e4]
- Updated dependencies [416b463]
- Updated dependencies [8949a13]
- Updated dependencies [d29861d]
- Updated dependencies [9d415e8]
- Updated dependencies [c65ee7b]
- Updated dependencies [3627dfd]
- Updated dependencies [7e12f91]
- Updated dependencies [b905271]
- Updated dependencies [719239c]
- Updated dependencies [671372c]
- Updated dependencies [a5971c9]
- Updated dependencies [313a4fa]
- Updated dependencies [129b0af]
- Updated dependencies [b0f7be8]
- Updated dependencies [7bd3a8c]
- Updated dependencies [db30c57]
- Updated dependencies [42adcd6]
- Updated dependencies [c7a9a5d]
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
- Updated dependencies [f37a3f1]
  - @giantswarm/backstage-plugin-gs-common@0.24.0
  - @giantswarm/backstage-plugin-analytics-react@0.4.0
  - @giantswarm/backstage-plugin-ui-react@0.11.0
  - @giantswarm/backstage-plugin-ai-chat-react@0.6.1
  - @giantswarm/backstage-plugin-gs-react@0.2.0

## 0.15.1

### Patch Changes

- Updated dependencies [db5c770]
- Updated dependencies [5ded107]
- Updated dependencies [8fd67a7]
- Updated dependencies [8ab4a8f]
- Updated dependencies [a665a44]
- Updated dependencies [a2e34ef]
- Updated dependencies [6bfac24]
- Updated dependencies [0314965]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5bde8bf]
- Updated dependencies [4f2299d]
- Updated dependencies [0f927e4]
- Updated dependencies [c72aab9]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [5ded107]
- Updated dependencies [6dee1f6]
- Updated dependencies [ed68f95]
- Updated dependencies [3745db0]
  - @giantswarm/backstage-plugin-analytics-react@0.3.0
  - @giantswarm/backstage-plugin-ui-react@0.10.0
  - @giantswarm/backstage-plugin-gs-react@0.1.1

## 0.15.0

### Minor Changes

- d4ea92f: Move the AI chat frontend to `ai@7` and the assistant-ui 0.15 line, so the
  whole AI chat stack is on one generation of the Vercel AI SDK.

  - Bump `ai` → `^7.0.101`, `@assistant-ui/react` → `^0.15.22`,
    `@assistant-ui/react-ai-sdk` → `^1.4.13`, `@assistant-ui/react-markdown` →
    `^0.14.17`, `@assistant-ui/react-devtools` → `^1.2.21`, and
    `@assistant-ui/tap` → `^0.9.19`.
  - Drop the root `resolutions` that held the frontend on the `ai@6` line
    (`@assistant-ui/tap`, `@assistant-ui/core`, `assistant-stream`, the scoped
    `.../ai-chat-backend/ai` override, and the `@ai-sdk/provider-utils@4.0.41`
    pin) and the `.yarnrc.yml` `zustand` package extension for
    `@assistant-ui/core`, which `@assistant-ui/core@0.3` no longer needs.
  - The `@assistant-ui/tap` "Maximum update depth exceeded" freeze that kept tap
    pinned to 0.9.12 does not occur on the 0.15 line
    (assistant-ui/assistant-ui#6133).
  - Lift the Renovate version holds on the assistant-ui packages. The
    `ai`/`@ai-sdk/*` major-hold stays: the frontend's `ai` must match the `ai`
    peer of `@assistant-ui/react-ai-sdk`, and no test checks that pairing.

- ba553f1: Read the muster, ai-chat, agent-platform and flux frontend config from the
  signed-in config (`GET /api/gs/config`) instead of the public `index.html`.

  `muster.serverName` and `muster.installations[].name/authProvider` (the
  fleet's codenames), `aiChat.welcome.*`, `aiChat.mcp[].name/authProvider`,
  `aiChat.contextWindow`, `agentPlatform.skills.repositories` and
  `flux.gitRepositoryPatterns` keep the default (backend) visibility and reach
  the browser after sign-in through `@giantswarm/backstage-plugin-gs-react`.
  The plans, platform-capabilities, repositories and roadmap backends drop the
  `@visibility frontend` markers no frontend read, so the public config no
  longer names their muster installation, repositories, board or teams. No
  `@visibility frontend` is left in these plugins.

### Patch Changes

- b30a7fc: Support the Claude 5 model family in the AI chat.

  `claude-sonnet-5`, `claude-opus-5` and `claude-fable-5`/`-5-1` use adaptive thinking plus `output_config.effort`; the legacy `thinking: { type: 'enabled', budgetTokens }` shape they were previously sent is rejected with a 400, as are `temperature`, `topP` and `topK`. Adding them to `ADAPTIVE_THINKING_MODEL_PREFIXES` fixes both, because the same predicate also gates the sampling-parameter strip.

  Adaptive-thinking models now also ask for `thinking.display: summarized`. That default is not stable across model generations — Opus 4.6 and Sonnet 4.6 default to `summarized`, Opus 4.7+ and the Claude 5 family to `omitted` — so the reasoning pane rendered empty blocks on the newer models. Thinking is billed the same either way.

  The frontend context-usage display learns their context windows (1M each) and prices, along with the `claude-opus-4-7`, `claude-opus-4-8` and `claude-haiku-4-5` entries that were missing — those models showed no context bar and no cost estimate at all.

- 408bdfe: A failed chat reply says why, instead of "An error occurred.": an error from the model provider shows its reason and whether it was already retried ("The model provider reports an error: Overloaded. The request was already tried 3 times. Please try again in a moment."), and any other failure a generic message without internal details. The error box has a "Try again" button that retries the last message, so nothing needs retyping.
- 9c0ba49: Report meaningful portal actions through Backstage's analytics API: a new
  `analytics-react` library with the typed event list and `useTrackedMutation`.
  Creating an agent (`AgentPlatform.agentCreated`), starting a session
  (`AgentPlatform.sessionStarted`) and registering an MCP server
  (`Muster.mcpServerAdded`) are tracked; every other write opts out explicitly.
- 4114dde: A page whose first read failed no longer says "No items" while the retry
  waits for the tab to come back to the foreground: it shows its loading state
  until the retry answers, then the data or the error. `isAwaitingData` in
  `ui-react` is the shared check (no data yet, fetching or waiting to retry),
  used in place of react-query's `isLoading`, which is false while a retry is
  paused.
- ee2786b: `GSMarkdownContent` renders ` ```mermaid ` blocks as SVG diagrams in the
  theme's light or dark palette, so Hive > Knowledge shows a document's diagrams
  instead of their source. A diagram that cannot be rendered shows its source
  under a note saying why. The new `MermaidDiagram` export renders one diagram on
  its own; ai-chat uses it instead of its own copy.
- Updated dependencies [6c096fb]
- Updated dependencies [5859267]
- Updated dependencies [e62dd24]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2494c9a]
- Updated dependencies [c5b9c46]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [57df63e]
- Updated dependencies [d6bec76]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [c4f3eca]
- Updated dependencies [fedd5d8]
- Updated dependencies [2b79a0c]
- Updated dependencies [d129ee1]
- Updated dependencies [2b94c2a]
- Updated dependencies [9312feb]
- Updated dependencies [a060513]
- Updated dependencies [1e1e0e3]
- Updated dependencies [2b79a0c]
- Updated dependencies [9c0ba49]
- Updated dependencies [281d787]
- Updated dependencies [ef01d42]
- Updated dependencies [9602074]
- Updated dependencies [464f5ad]
- Updated dependencies [9e00143]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [f905068]
- Updated dependencies [86eec55]
- Updated dependencies [884bd42]
- Updated dependencies [23bfca0]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2789f3d]
- Updated dependencies [3043a1d]
- Updated dependencies [0a05757]
- Updated dependencies [66ac70b]
- Updated dependencies [b431a04]
- Updated dependencies [5c82125]
- Updated dependencies [4f6d765]
- Updated dependencies [2b79a0c]
- Updated dependencies [4114dde]
- Updated dependencies [731296e]
- Updated dependencies [56d8c05]
- Updated dependencies [ee2786b]
- Updated dependencies [ad90805]
- Updated dependencies [cfb83c6]
- Updated dependencies [94a61cb]
- Updated dependencies [7b63a47]
- Updated dependencies [4b7522d]
- Updated dependencies [6b3ac77]
- Updated dependencies [4aa60ba]
- Updated dependencies [b8afa37]
- Updated dependencies [8e3b668]
- Updated dependencies [bbb9406]
- Updated dependencies [9180429]
- Updated dependencies [12aaa8b]
- Updated dependencies [398c4b1]
- Updated dependencies [22b2ad6]
- Updated dependencies [fd7799f]
- Updated dependencies [582faca]
- Updated dependencies [ce9e155]
- Updated dependencies [2b79a0c]
- Updated dependencies [b9aff1b]
- Updated dependencies [fd05081]
- Updated dependencies [b4a3dee]
- Updated dependencies [ebd7572]
- Updated dependencies [eb7ed35]
- Updated dependencies [69e07c8]
- Updated dependencies [eb2bbd1]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [f205e33]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [eb337fb]
- Updated dependencies [14e878c]
- Updated dependencies [2b79a0c]
- Updated dependencies [14e878c]
- Updated dependencies [a2443de]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [b44a375]
- Updated dependencies [2b79a0c]
- Updated dependencies [1893681]
- Updated dependencies [f94930d]
- Updated dependencies [cba71a8]
- Updated dependencies [2b79a0c]
- Updated dependencies [0bed874]
- Updated dependencies [483c8f4]
- Updated dependencies [e807fa6]
- Updated dependencies [b097034]
- Updated dependencies [2e425c5]
- Updated dependencies [6e0bd9d]
- Updated dependencies [b9433d4]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [322e58c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [0d6360e]
- Updated dependencies [d19ad0c]
- Updated dependencies [b990251]
- Updated dependencies [2b79a0c]
- Updated dependencies [d9673e8]
- Updated dependencies [9e57736]
- Updated dependencies [2b79a0c]
- Updated dependencies [d95e52d]
- Updated dependencies [ff8b3f1]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [a8bb5a6]
- Updated dependencies [1ec7387]
- Updated dependencies [d63665c]
- Updated dependencies [6ce4a71]
- Updated dependencies [2b79a0c]
- Updated dependencies [600a4c3]
- Updated dependencies [6079d5b]
- Updated dependencies [e6ced92]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [2b79a0c]
- Updated dependencies [ca3ad93]
- Updated dependencies [af67bbf]
- Updated dependencies [b032f65]
- Updated dependencies [0388b0e]
- Updated dependencies [2b79a0c]
  - @giantswarm/backstage-plugin-ui-react@0.9.0
  - @giantswarm/backstage-plugin-analytics-react@0.2.0
  - @giantswarm/backstage-plugin-ai-chat-react@0.6.0
  - @giantswarm/backstage-plugin-gs-react@0.1.0

## 0.14.0

### Minor Changes

- bc88c69: Forward the main Dex ID token as the MCP bearer token when an MCP server's `authProvider` has no dedicated `auth.providers` entry. `MCPAuthProviders` and `MusterAuthProviders` accept an optional main auth API (wired to `gsAuthProvidersApi.getMainAuthApi()` in the app) and fall back to its ID token, enabling single sign-on for muster via its trusted-audiences validation. Deployments enable this by removing the `mcp-muster` provider from `auth.providers`, which also removes the separate PKCE login from the user settings page; dedicated providers keep taking precedence while still configured.

## 0.13.6

### Patch Changes

- db81de5: Fix the muster Workflows page failing with 401 ("requires a user token for
  auth provider ... but the request did not include one") when the muster MCP
  server uses per-user auth.

  The muster frontend resolves the server's `authProvider` by matching the
  `aiChat.mcp` entry by `name`, but `name` was not declared frontend-visible in
  the config schema, so the browser never saw it, never resolved the auth
  provider, and never sent the auth header. `aiChat.mcp[].name` is now
  `@visibility frontend`, and `muster.serverName` is declared frontend-visible
  in the muster frontend plugin's own config schema so overriding the entry
  name also works in the browser.

## 0.13.5

### Patch Changes

- 3871ed1: AI chat: forward chat-level errors to the error reporter (Sentry) so the "Network error" banner is no longer silent. Network-class failures (TypeError + /fetch|network/) are reported as warnings to avoid paging on flaky-wifi users; other errors are reported as errors. The error reporter is looked up via the api holder so the chat still works in environments where Sentry isn't wired up. On the backend, the chat route now logs a warning when the client socket closes before the SSE stream finishes, giving a server-side trace for mid-stream disconnects that previously left no log entry.
- 08f6739: add Opus 4.8 context window info

## 0.13.4

### Patch Changes

- 1ee4d77: Pin `ai` to a single version via root yarn resolution to fix `AI_TypeValidationError` when invoking MCP tools. The backend's `ai@6.0.177` emitted `tool-input-available` chunks with a new `toolMetadata` field that the client's older nested `ai@6.0.168` (pinned by `@ai-sdk/react`) rejected as an unrecognized key.

## 0.13.3

### Patch Changes

- 6f1b8a9: AI chat: always log network-level diagnostics (request URL, response status / headers, fetch errors, SSE stream lifecycle including premature termination) to the browser console so a "Network error" banner can be triaged from a user report without requiring the `ai-chat-verbose-debugging` feature flag. Verbose payload-level logging (messages, system prompt, tool schemas, per-event SSE detail) remains gated on the feature flag in non-production builds.

## 0.13.2

### Patch Changes

- 02b1923: AI chat: render user messages as plain text with preserved whitespace, so line breaks (shift+enter) appear consistently in the message bubble instead of being collapsed by markdown rendering.
- Updated dependencies [9cf3777]
  - @giantswarm/backstage-plugin-ai-chat-react@0.5.0

## 0.13.1

### Patch Changes

- b01606a: Render `<details>`/`<summary>` HTML in AI chat markdown.
- d9e4112: Fix AI chat input freezing after typing dead keys (e.g., backtick on German keyboard) by replacing the upstream `ComposerPrimitive.Input` with a controlled `TextField` bound directly to the assistant runtime.
- b01606a: Add Mermaid diagram support to AI chat markdown rendering.

## 0.13.0

### Minor Changes

- 3953b15: Add conversation history page with table listing conversations (delete, rename, batch delete), tabs on the AI chat page, and a conversation history view in the drawer with active-conversation highlight. Includes a shared QueryClient between page and drawer, a conversation API client with React Query hooks, and dialogs for delete, batch delete, and rename.

### Patch Changes

- 3953b15: Generate the conversation id eagerly so the new conversation appears in the history list immediately on the first user message, instead of after the first assistant token arrives.
- 3953b15: Paginate the conversation history table on the AI chat history page.
- Updated dependencies [3953b15]
- Updated dependencies [3953b15]
  - @giantswarm/backstage-plugin-ui-react@0.8.5
  - @giantswarm/backstage-plugin-ai-chat-react@0.4.3

## 0.12.1

### Patch Changes

- 693d573: Allow overriding the context window size used by the context usage bar via `aiChat.contextWindow` in app-config. When set, this value is used regardless of the model name; otherwise the built-in model-prefix lookup applies.
- 0c368e6: Improve markdown table rendering: wrap tables in a horizontally scrollable container and adjust cell padding and line-height for better readability.

## 0.12.0

### Minor Changes

- d8d8e7b: Redesign tool call and tool group UI with compact inline layout, argument summary previews, inline status icons, and tool name breakdown in grouped headers.

## 0.11.6

### Patch Changes

- f800ea6: Reasoning blocks in the AI chat now stream live and look like other modern
  chat UIs (ChatGPT, Claude, Cursor).

  Previously the `ReasoningGroup` slot defaulted to **closed**, so even though
  the SDK was streaming `reasoning-delta` chunks every ~50-200ms (verified
  end-to-end against vLLM/Nemotron), the user only saw collapsed "Reasoning"
  triggers pop into the chat -- creating the perception that everything
  happened "at once" at the end.

  Changes:
  - The reasoning block now **auto-opens while the model is reasoning** and
    **auto-collapses** ~800ms after the model moves on to a tool call or the
    final answer. The user can override either way with a click.
  - The trigger label is now a live progress indicator: "Thinking 5s…" while
    streaming, "Thought for 12s" once finished.
  - Reasoning text reveals character-by-character (same animator used by
    `StreamingMarkdownText`) so the user perceives smooth typing even when SSE
    chunks are batched into a single React render.
  - The reasoning container auto-scrolls to the latest tokens while streaming.
  - Visual redesign: borderless block with a subtle 2px left accent line that
    highlights in the primary color while streaming, italic muted text, and a
    small inline trigger -- matching the "thinking" presentation in modern
    chat UIs instead of the previous heavy boxed look.
  - The global "Thinking…" spinner below the message is now hidden once any
    assistant content (reasoning or text) starts streaming, so the in-message
    Reasoning trigger and the streaming text itself act as the single live
    progress indicator.

## 0.11.5

### Patch Changes

- 9c6edac: Stream reasoning tokens from OpenAI-compatible models (vLLM) to the chat UI.

  When `aiChat.openai.api: chat` is configured (the vLLM/llama.cpp/SGLang
  path), the backend now talks to the model via `@ai-sdk/openai-compatible`
  instead of `@ai-sdk/openai`'s chat-completions client. The
  openai-compatible provider understands the `delta.reasoning` and
  `delta.reasoning_content` SSE fields that these servers emit when a
  reasoning parser is enabled (e.g. vLLM's
  `--reasoning-parser nemotron_v3` for Nemotron-Super), and forwards them
  as proper LanguageModelV3 reasoning stream parts. The OpenAI Responses
  path (`aiChat.openai.api: responses`, the default for real OpenAI),
  Azure, and Anthropic flows are unchanged.

  Also unconditionally renders the `Reasoning` and `ReasoningGroup`
  assistant-ui slots in `Thread.tsx` (previously gated behind the
  `ai-chat-verbose-debugging` feature flag). Without the slots, the
  streamed reasoning was silently dropped on the frontend even when the
  backend emitted it -- the chat just showed the "Thinking..." spinner
  for the full reasoning phase and then a sudden burst of answer text.

  Visible effect: with a reasoning-capable model the user now sees a
  collapsible "Reasoning" block that streams in token-by-token starting
  within ~500ms of pressing send, followed by the final answer.

## 0.11.4

### Patch Changes

- 66c54f9: Add optional `aiChat.welcome.{title,subtitle,suggestions}` config to customize the AI chat welcome screen. Falls back to the built-in defaults when not set.
- 0af418e: Redesign AI chat layout with PluginHeader, sticky composer, scroll-on-send behavior, and polished UI styling. Decouple sidebar item from page extension toggle and add title link to drawer header.
- Updated dependencies [0af418e]
  - @giantswarm/backstage-plugin-ai-chat-react@0.4.2

## 0.11.3

### Patch Changes

- e7f7b27: Don't scroll to bottom when a new AI run starts if the user has scrolled up to read previous content.
- e7f7b27: Add streaming text-reveal animation for assistant messages with skip rules for tables and links, and fadeInUp animations for user messages.

## 0.11.2

### Patch Changes

- 90343c4: Move ai-chat-verbose-debugging feature flag from app overrides module to the ai-chat plugin.
- Updated dependencies [9d911b1]
  - @giantswarm/backstage-plugin-ui-react@0.8.3

## 0.11.1

### Patch Changes

- c06f5bf: Push right-anchored MUI drawers when the AI chat drawer opens in persistent mode, preventing overlap with other drawers like Flux resource details.
- c06f5bf: Replace AI chat floating action button with a sidebar nav item that toggles the chat drawer.
- Updated dependencies [c06f5bf]
- Updated dependencies [c06f5bf]
- Updated dependencies [c06f5bf]
  - @giantswarm/backstage-plugin-ai-chat-react@0.4.1
  - @giantswarm/backstage-plugin-ui-react@0.8.2

## 0.11.0

### Minor Changes

- 35dc69b: Improvements on the getContextUsage tool in AI chat, adding cost estimate, changing token calculation

### Patch Changes

- b3e9dd7: Reject attachments in AI chat

## 0.10.1

### Patch Changes

- 7ff0594: Fix AI chat FAB: use more specific CSS selector for bottom padding and only display when user is authenticated.
- f2047ff: Fix inline code and code block styling in markdown rendering.
- a119027: Add context window sizes for opus and sonnet 4.6 models
- Updated dependencies [843fedf]
  - @giantswarm/backstage-plugin-ui-react@0.8.1

## 0.10.0

### Minor Changes

- d7cd901: Add AI chat drawer with persistent/overlay variants, FAB, and openMode prop.
  - New `aiChatDrawerApiRef` and `AIChatDrawerApi` for controlling the drawer from anywhere in the app
  - `AIChatButton` gains an `openMode` prop (`'drawer' | 'navigate'`); defaults to drawer when the API is available
  - `AiChatDrawer` component with responsive persistent (desktop) and overlay (mobile) variants
  - `AiChatFab` floating action button component registered as an app-root-element
  - Shared `useChatSetup` hook extracted from the chat page for reuse in the drawer

### Patch Changes

- Updated dependencies [d7cd901]
  - @giantswarm/backstage-plugin-ai-chat-react@0.4.0

## 0.9.1

### Patch Changes

- 55f532b: Improve logging in ai-chat. Add conversation ID, better differentiation of log levels.

## 0.9.0

### Minor Changes

- 915083b: Replace GSFeatureEnabled with NFS config-based extension toggling. Page and nav-item blueprints are now disabled by default and enabled via `app.extensions` in app-config.yaml. Delete FeatureEnabled and MainMenu components from gs plugin.
- ebd466f: Update Backstage dependencies from 1.47.3 to 1.48.2.

### Patch Changes

- cb36dac: Fix config visibility annotations to prevent sensitive backend configuration from being exposed to the frontend.
- Updated dependencies [ebd466f]
  - @giantswarm/backstage-plugin-ai-chat-react@0.3.0
  - @giantswarm/backstage-plugin-ui-react@0.8.0

## 0.8.0

### Minor Changes

- 5850ce3: Add tool to display context window usage

### Patch Changes

- cd72c54: Make AIChatButton conditionally visible based on ai-chat plugin availability using NFS Utility API and route ref.
- Updated dependencies [cd72c54]
  - @giantswarm/backstage-plugin-ai-chat-react@0.2.1

## 0.7.0

### Minor Changes

- d3fd8a5: Add Inspect/Troubleshoot with AI button

### Patch Changes

- 24c279b: Improve link rendering in AI chat
- bb1a3a4: Syntax highlighting for verbose tool call details
- Updated dependencies [24c279b]
- Updated dependencies [d3fd8a5]
  - @giantswarm/backstage-plugin-ui-react@0.7.3
  - @giantswarm/backstage-plugin-ai-chat-react@0.2.0

## 0.6.0

### Minor Changes

- f09f501: Migrate ai-chat plugin to New Frontend System

## 0.5.1

### Patch Changes

- 77e6969: Fix markdown styling in AI chat: add display inline-block to inline code elements and vertical spacing to list items

## 0.5.0

### Minor Changes

- a68a2b2: Add OAuth2 PKCE authentication support for MCP servers
  - Add custom OAuth2 authenticator with PKCE (Proof Key for Code Exchange) support for secure public client authentication
  - Add CIMD (Client ID Metadata Document) router to serve OAuth client metadata for MCP server authorization flows
  - Register MCP auth providers (prefixed with `mcp-`) in the backend auth module
  - Add `MCPAuthProviders` API in ai-chat plugin to fetch credentials for configured MCP auth providers
  - Update AI Chat page to automatically inject MCP auth tokens into request headers
  - Refactor `GSAuthProviders` to separate Kubernetes and MCP auth providers with dedicated methods

### Patch Changes

- a68a2b2: Add authentication provider support and multi-installation features for MCP servers
  - Add `authProvider` configuration option to inject authentication tokens from request headers into MCP server requests
  - Add `installation` option to prefix tool names and descriptions for multi-installation setups
  - Add MCP resources loading and expose them as callable tools
  - Add `deduplicateToolCallIds` utility to fix Anthropic API errors with duplicate tool call IDs
  - Add TypeScript config schema for AI chat configuration

## 0.4.0

### Minor Changes

- 13198eb: Show suggestions to start with in AI chat

### Patch Changes

- 31207f3: Add feature flag ai-chat-verbose-debugging to toggle reasoning and tool usage info
- ccaf194: Reduce list indentation in chat responses

## 0.3.0

### Minor Changes

- 0384d69: Update ai-sdk packages to v6
- 98f9ffb: Add components to render tools calling in the AI chat.
- 98f9ffb: Add components to display reasoning in the AI chat.

## 0.2.3

### Patch Changes

- feb7eb2: Support initializing a chat from a URL parameter

## 0.2.2

### Patch Changes

- 027a200: Fix React dependency.

## 0.2.1

### Patch Changes

- e1816f4: Fix React dependency.

## 0.2.0

### Minor Changes

- 1a75706: Add AI Chat plugin.
