---
'@internal/backend-common': patch
---

Config secrets are redacted in what the backend sends to Sentry, not only in the log line: the message, the exception, the extras (the stack and an error's cause among them), the breadcrumbs, the contexts, the tags, the request data and object keys. Sentry's 250-character cut now comes after the redaction, so a secret across it is redacted too. The log line and Sentry share one set of secrets, kept current when the config changes, and a secret that is the start of a longer one no longer leaves the rest of the longer one in clear.
