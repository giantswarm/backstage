---
'@giantswarm/backstage-plugin-ui-react': minor
---

`EffectBadge` draws its icon (an eye for "Reads", a bolt for "Changes things") at every size, the compact one of the workflow flow and step list included, so the badge looks the same everywhere. It takes `hint={false}` to leave its explanation to what is around it. A catalog filter option can be drawn with content of its own (`optionContent` on a `CatalogFacet`, `content` on a `CatalogFilterOption`), still named and searched by its label.
