---
'@giantswarm/backstage-plugin-ui-react': minor
---

At phone width a filter bar with three or more dropdowns folds behind a "Filters" button that counts the active filters, and labelled fields in a page header (Usage's Environment, Organization and Time range) go two to a row. `ComposerFrame` takes `inline` to put its controls beside a one-line field. New exports: `captureInstallPrompt`, `useInstallApp`, `isAppleMobile` and `SHELL_READING_BACK_ATTRIBUTE`. On a phone the breadcrumb folds to one way back, "‹ Parent" in bold body type, the whole row a 44px target. `PHONE_QUERY` (and `usePhoneLayout`) now also matches a touch screen under 500px tall, a phone held sideways; `NARROW_QUERY` and `PHONE_MAX_HEIGHT` are new, and the test mock takes a `height`. `ShellPage`'s compact header applies a resize in the next frame, which ends a ResizeObserver loop on rotation.
