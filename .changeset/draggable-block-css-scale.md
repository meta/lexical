---
'@lexical/react': patch
---

[fix] Place the `DraggableBlockPlugin` drag handle and drop line beside their block when an ancestor of the editor has a CSS `transform: scale()` or `scale`

Verify: with `scale: 0.7` on `.editor-shell` in the playground, the drag handle sits beside the hovered block, and during a drag the drop line sits in the gap between blocks and spans the editor. The drop line also lands in the gap when an ancestor has CSS `zoom`, alone or together with a scale, and the handle position is now also corrected when CSS `zoom` is set on the contenteditable itself.
