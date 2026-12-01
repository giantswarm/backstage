---
'@giantswarm/backstage-plugin-ui-react': minor
---

`InfoCard` takes `dividers`, a rule from edge to edge under its header and over its footer, and `footerAlign`. `CollapsibleToggle` takes `variant="disclosure"` (a caret that points right while closed and down while open, the label in regular weight) and a plain shown/hidden state besides `useCollapsible`'s. `EffectBadge` and `MarkerBadge`, with `ToolEffect`, `TOOL_EFFECT_LABELS` and `TOOL_EFFECT_HINTS`, moved here from the muster plugin, which re-exports them; `EffectBadge` takes `subject="workflow"` for a workflow's hint. `FactList` now stacks each label over its value at phone width, as documented: its own column rule overrode the narrow one. `FactList` takes `preserveWhitespace` to keep the line breaks and repeated spaces of its values.
