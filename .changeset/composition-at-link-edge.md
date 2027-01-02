---
'lexical': patch
---

[fix] Text composed with an input method (IME) right after a link (or another inline element that takes no text at its edge, such as a comment's MarkNode) is no longer duplicated, lost, or added to the link

Three cases, each measured with the real input method: Firefox with fcitx5 pinyin keeps the caret at the start of the composition, and the second keystroke was inserted again (`ab` + `nihao` became `ni好n`); when no keydown comes before `compositionstart` (ibus with a short key press, macOS Safari) the composition stayed inside the link and the text was lost or went into the link; Android keyboards that recompose the word before the caret (Samsung Keyboard, HeliBoard, Yandex in Chrome, Samsung Internet and WebView) put the typed word inside the link. Composition now starts outside the link where the browser allows it, and in Chrome on Android (also Samsung Internet and WebView) the composed word moves out of the link when the composition ends, as `RangeSelection.insertText` would place it; Firefox for Android is unchanged. Text inserted at the end of a link that is the last child of a comment's MarkNode (or at the end of a comment inside a link) now goes after them instead of before them, for typing as well. With HeliBoard, deleting a word typed right after a link and typing again can still lose the new letter; before this change the word stayed in the link.

Verify: type with an IME at the end of a link (and before text that follows a link). The composed text should appear after the link, once, and the link text should stay unchanged (in Firefox for Android it still goes into the link). With a comment around a link, text typed at the end of the link should appear right after the comment.
