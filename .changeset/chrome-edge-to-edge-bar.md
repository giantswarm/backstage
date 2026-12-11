---
'app': patch
---

Remove the blank strip under the phone's bottom bar in Chrome on Android, which stayed above the keyboard while typing. The bar now reserves the largest bottom inset and moves down with `bottom`, as Chrome's edge-to-edge guide asks, instead of padding on the live inset (the pattern that makes Chrome keep its bottom chin).
