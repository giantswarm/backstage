---
'app': patch
---

A browser that was signed in before draws the portal at once instead of a progress bar while the auth backend confirms the session, which takes it a second or more; every call the portal makes waits for the confirmation, and the greeting uses the profile from the last sign-in. A session that turns out to be gone reloads the page once into the sign-in page, with its reason.
