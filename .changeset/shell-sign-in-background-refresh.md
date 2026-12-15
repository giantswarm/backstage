---
'app': patch
---

The Agent Platform shell renders at once on a reload: the person's display profile and entity refs from the last sign-in (never a token) answer while the session refresh runs in the background, and API calls wait for the refreshed session. A refresh that finds no session or fails signs the person out; one that answers for another person reloads the page. Sign-out forgets the stored profile.
