---
'@lexical/link': patch
---

[fix] Removing the link from a selected image, or another selected node, keeps the node in its place in the text

`$toggleLink(null)` (and `TOGGLE_LINK_COMMAND` with `null`) with a `NodeSelection` moved the selected node in front of its link, so an image between two words of a link ended up before both. The link is now split around the node. If the node is inside another inline element of the link, such as a comment mark, that element is split too, so the node keeps its mark and the text next to it keeps its link. A selected link itself is left as it is, where it threw an error.

Verify: with a link that holds text, an image and more text, selecting the image and removing the link leaves the image between two links, one for the text on each side.
