---
'lexical': patch
'@lexical/text': patch
---

[fix] Keep text inserted at an annotated node's edge from inheriting its `NodeState` when another text entity in the same paragraph stops matching, and preserve `NodeState` when typing into a run of repeated characters

Verify: insert text matching a registered text entity (such as a hashtag) at the edge of a commented or `NodeState`-annotated text node in the same update where another entity in that paragraph stops matching, and confirm the new entity does not inherit the `NodeState`. Also verify that typing inside a run of repeated characters keeps `NodeState` on the existing characters. Note that custom transforms that manually copy a demoted entity's text into a committed neighbor via `spliceText` + `remove` (rather than `mergeWithSibling` or normalization) now have the spliced characters treated as newly inserted.
