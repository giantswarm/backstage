---
'@giantswarm/backstage-plugin-gs': patch
---

Sign in through a full-page redirect instead of a popup on phones and tablets, and on the sign-in page when a desktop browser blocks the popup. Loading the sign-in page never leaves for Dex. The Login Required dialog keeps the popup and, when the browser blocks it, offers to try again or to continue in this tab. The redirect is used only when the login scopes include `offline_access`. `PopupBlockedError` and `isPopupBlockedError` are exported, and `SignInConnectorMemory` has `rememberPending`, `commitPending` and `dropPending`.
