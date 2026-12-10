---
'app': minor
---

The portal can be installed as an app. Its manifest now opens at the portal's root (an installed portal used to open on a "page not found"), carries 512px and maskable icons, and a service worker makes it installable and shows an offline page when a page load fails. Nothing else is cached. On iOS the portal opens full screen from the home screen under the app's title. The bottom bar no longer steps aside while a text field has focus on a phone.
