---
'@lexical/link': patch
---

[fix] AutoLink no longer skips text before a match that can't be linked

With several matchers, a match that could not become a link, for example a URL in parentheses, made AutoLink skip everything before it. The email in `me@example.com (https://example.com)` stayed plain text when the text was inserted at once. The other matchers now also get the text before such a match. The order of `matchers` still decides which one is tried first.

Verify: inserting text like the example with a URL matcher before an email matcher now links the email.
