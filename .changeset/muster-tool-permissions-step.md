---
'@giantswarm/backstage-plugin-muster': minor
---

The connector wizard's Test & Tools step: _New tools_ and every tool's setting are a `SegmentedRadioGroup` (`ApprovalRadioGroup` replaces `ApprovalPills`) and _Start from_ a `SegmentedToggleGroup` that applies a preset only on a press, the step is headed _Tool permissions_ while it shows the tool settings, a changed row no longer carries an _Edited, was …_ marker with Reset, the labels and the tools' description are 14px, and every tool is listed at once. The portal labels muster's `Block` _Disable_ (`APPROVAL_SETTING_LABELS`) in the options, the legend, the filters and the Tools tab; the stored value stays `Block`.
