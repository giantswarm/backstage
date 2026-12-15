---
'@giantswarm/backstage-plugin-auth-backend-module-gs': patch
---

A session refresh is answered from the previous one while its tokens still have at least 10 minutes left, instead of asking Dex again. Behind Dex every refresh re-reads the person from the upstream connector (about 1.3 s of GitHub API calls), and the portal refreshes on every page load. The answer is kept in memory under the hash of the refresh token it returned, reports the time its tokens have left, and is forgotten on logout; concurrent refreshes with the same token share one Dex call.
