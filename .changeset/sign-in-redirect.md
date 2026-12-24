---
'@giantswarm/backstage-plugin-muster-react': minor
'@giantswarm/backstage-plugin-plans': patch
'@giantswarm/backstage-plugin-roadmap': patch
'@giantswarm/backstage-plugin-repositories': patch
'@giantswarm/backstage-plugin-platform-capabilities': patch
'@giantswarm/backstage-plugin-gs': minor
---

muster-react exports `useSignInRedirect`, a sign-in to an MCP server that leaves the page for muster's and returns to it, with `LastSignInAttempt` and `withPostLoginRedirect`. The Plans, Roadmap, Repositories and Platform capabilities pages and the GitHub auth API use it instead of a copy each. gs no longer exports `withRedirectBack`; use `withPostLoginRedirect` of muster-react.
