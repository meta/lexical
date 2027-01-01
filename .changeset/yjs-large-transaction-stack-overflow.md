---
'@lexical/yjs': patch
---

[fix] Apply a remote update or undo that changes thousands of paragraphs in one Yjs transaction without overflowing the stack and leaving the Yjs document unable to sync, in the v1 collaboration binding (`CollaborationPlugin`, `syncYjsChangesToLexical`); `CollaborationPluginV2__EXPERIMENTAL` is not fixed yet
