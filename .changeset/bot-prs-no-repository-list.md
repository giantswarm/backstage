---
'@giantswarm/backstage-plugin-bot-prs': patch
---

Reword the alert for a team marge does not sweep because giantswarm/github has no repository list for it. It is now titled "No repository list for <team>", names the file marge looked for (`repositories/team-<name>.yaml`), links the `repositories/` directory, and says that the person's other teams can still be classified, previewed and merged. It is an info note when another team in view answered, and a warning when none did.
