---
'@giantswarm/backstage-plugin-agent-platform': minor
'@giantswarm/backstage-plugin-gs-common': patch
---

The skill catalog says when private skill repositories are left out of it, and Connect signs the person in to their Git host so that they are listed. Private skills from a host other than github.com no longer promise the installation's credential, which is for GitHub only: the agent form names the credential of its own the agent needs.
