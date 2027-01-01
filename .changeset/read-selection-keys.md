---
'lexical': patch
---

[perf] Answer `isSelected()` in a read of a committed state from one walk of its selection, not one walk per call, so a listener that asks it of many nodes under a large selection (the table plugin's selection sync, once per table) is no longer quadratic
