---
'app': patch
---

Drop `viewport-fit=cover` on Android. In Chrome on Android, edge-to-edge drawing left a blank strip about as tall as the navigation bar between the page and the keyboard while typing. iOS keeps it, so the page still runs under the notch and clears the home indicator.
