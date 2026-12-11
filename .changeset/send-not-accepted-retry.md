---
'@giantswarm/backstage-plugin-agent-platform-backend': patch
'@giantswarm/backstage-plugin-agent-platform': patch
'@giantswarm/backstage-plugin-gs-common': patch
---

A message kagent did not take because the session's runtime was still being resumed is no longer shown as "This session is still working on the previous turn" with Stop the turn. The backend answers it as a 503 with `Retry-After`; the session page sends the message again for up to 45 seconds, saying "The agent's workspace is being restored. Sending again…", and then hands it back with Send again. An answer to a question or an approval goes the same way; once its retries are spent the question card says the answer was not sent, with Send again. New fixture scenarios `send-not-accepted` and `send-never-accepted` show both outcomes.
