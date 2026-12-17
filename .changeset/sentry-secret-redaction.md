---
'@internal/backend-common': patch
---

Config secrets are redacted in what the backend sends to Sentry, not only in the log line: the message, the exception, the extras (the stack and an error's cause among them), the breadcrumbs, the contexts, the tags and the request data. The same secrets as the log line's, kept current when the config changes.
