---
'app': minor
---

The portal can be installed as an app. Its manifest now opens at the portal's root (an installed portal used to open on a "page not found"), carries 512px and maskable icons, and a service worker makes it installable and shows an offline page when a page load fails. Nothing else is cached. On iOS the portal opens full screen from the home screen under the app's title. The bottom bar no longer steps aside while a text field has focus on a phone. On a phone, Customize opens on a list of its sections, each a page of its own with a way back, instead of a tab strip that showed half of them. A phone held sideways keeps the phone layout for its content, with a slim rail of the bottom bar's items on the left instead of the bar, and the page clears the notch. Rotating a session page no longer throws a ResizeObserver loop error.
