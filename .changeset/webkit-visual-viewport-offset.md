---
'lexical': patch
---

[fix] Typing on iOS Safari no longer scrolls the editor under the on-screen keyboard

With the keyboard open, WebKit reports `visualViewport.offsetTop` equal to `window.scrollY` while `getBoundingClientRect` already measures from the visible top, so scrolling the caret into view read a caret near the top of the visible area as hidden above it and scrolled the page up on the first keystroke. The visible area is now located through `visualViewport.pageTop - window.scrollY`, which equals `offsetTop` in every engine that follows the spec.
