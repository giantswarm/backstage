---
'@giantswarm/backstage-plugin-cluster-manager': minor
'@giantswarm/backstage-plugin-ui-react': minor
---

The Configuration step of Deploy an app has the chart's defaults and its schema one tab away from the values, checks the values against the schema as the person types (the review's dry run still decides), and takes optional secret values, which are kept in a Secret and not shown again once reviewed. ui-react's `YamlEditor` and `YamlEditorFormField` take `schemaMode="complete"` for a schema that only completes keys, and `FileView` shows JSON. `focusFirstInvalidField` reaches the text of a code editor. `YamlEditor` and `YamlEditorFormField` take `describedBy`, the id of a text such as the field's error.
