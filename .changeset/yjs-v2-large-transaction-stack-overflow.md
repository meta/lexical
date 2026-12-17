---
'@lexical/yjs': patch
---

[fix] Apply a remote update or undo that changes thousands of paragraphs in one Yjs transaction without overflowing the stack and leaving the Yjs document unable to sync, in the experimental v2 collaboration binding (`CollaborationPluginV2__EXPERIMENTAL`, `syncYjsChangesToLexicalV2__EXPERIMENTAL`), matching the v1 fix
