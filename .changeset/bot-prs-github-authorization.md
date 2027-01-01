---
'@giantswarm/backstage-plugin-bot-prs': patch
---

The Bot PRs page asks for the authorization of marge's GitHub App. marge keeps each person's GitHub grant itself and answers a call without one with a page to open, which the page showed as a plain error. It now offers **Connect GitHub**, and marking a PR or a run over one team opens the page directly.
