---
'lexical': patch
'@lexical/y': patch
---

[perf] `@lexical/y`'s update listener no longer reads every node written since the node map's last compaction on each commit, so its cost for a typed character no longer grows with the document after a large edit
