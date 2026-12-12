---
'app': patch
---

Close the blank strip between the page and the keyboard in Chrome on Android. The viewport meta asks for `interactive-widget=resizes-content`, so Chrome shrinks the page to the space above the keyboard: the bottom bar and the session composer now sit directly on it. Measured on an Android 10 phone with three-button navigation; Safari ignores the setting.
