---
'@lexical/yjs': patch
---

[fix] Keep an emoji whole when a collaborator types it before another emoji or replaces another with it

Emoji such as 😀 and 😁 share half of their UTF-16 code. An edit next to a shared half (typing one emoji before another, replacing one, changing a skin tone) wrote only the half that differed, and Yjs stored `��` instead: the author saw the right text, everyone else and the stored document did not. Such an edit now writes the whole emoji, in collab v1 and v2. Text that is already damaged in a stored document is not repaired.

Verify: with two clients on `hi 😀`, type 😁 before 😀 in one; both show `hi 😁😀`.
