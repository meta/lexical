---
'@lexical/link': patch
---

[fix] Report an automatic link that grows by a top-level domain as one url change, not as a change and a removal

Verify: with `AutoLinkExtension`, pasting `.uk` right after the link `https://example.co` calls each change handler once, with `https://example.co.uk` and `https://example.co`. Before, a second call with `null` and `https://example.co.uk` reported the link as removed, though it was still there.
