---
'app': minor
'@giantswarm/backstage-plugin-gs': minor
'@giantswarm/backstage-plugin-gs-common': minor
'@giantswarm/backstage-plugin-ui-react': minor
---

The Software section has a Catalog tab at `/software/catalog`, after Apps and behind the same `gs.features.softwareSection.enabled`: the software catalog the classic `/catalog` shows, filtered, searched, sorted and paged by the catalog backend, 50 entities a page. It opens on Components. It has search, the classic page's filters as dropdowns (Kind, Type, Owner, Lifecycle, Tags, Namespace), a column picker and sortable headers. Its view is kept in the address. The gs plugin exports `SoftwareCatalogPanel`. ui-react exports `ListToolbar`, the search, filter bar and column picker of a full-width list, which the Apps list now uses too, and `LIST_SEARCH_MAX_WIDTH`. A filter option's `count` is optional. `TagList` takes `oneLine`, which shows as many tags as fit the width and then "+N", for a table cell that keeps its row height, and its "+N" names the hidden tags in its tooltip. With `gs.fixtures`, the catalog's `CatalogApi` serves the fixture data set's software catalog (`buildCatalogEntities` in gs-common, `catalogFixtureApi` in gs's fixtures).
