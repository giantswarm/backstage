---
'@giantswarm/backstage-plugin-agent-platform': patch
---

A session's tool activity rows name the harness's built-ins by what they acted on: `load_skill` reads "Use skill: <skill>", and `read_file`, `write_file` and `edit_file` read "Read file:", "Write file:" and "Edit file:" with the file's path instead of a preview of the arguments. An approval of one of them, its row and the approval card, names the skill or file the same way. A call that names no skill or path keeps its raw row. A "Tool call:" or "Get tool info:" row of muster's tools names the tool without the `x_<server>_` prefix of the connector it shows beside it ("Tool call: Cluster Manager create_cluster"); hovering it shows the whole name. Opening a row still shows the exact tool and all its arguments.
