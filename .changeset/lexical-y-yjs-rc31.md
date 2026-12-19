---
'@lexical/y': minor
---

[breaking] Require `@y/y` 14.0.0-rc.31, which fixes a document that could no longer be encoded after an update arrived around gaps in its clocks

`@lexical/y` pins its `@y/y` peer exactly (D13, D14). 14.0.0-rc.31 fixes
yjs/yjs#825: a document with gaps in a client's clocks that received an
update covering what it already held on both sides of a gap integrated it
twice, emitted an update no peer could decode, and threw from
`encodeStateAsUpdate` from then on. It also stops dropping part of such an
update. Stored states and updates are unchanged: they decode the same on
14.0.0-rc.29 and rc.31, and clients on either version can share a room
while you upgrade.

Detect: `@y/y` 14.0.0-rc.29 in an app that depends on `@lexical/y`
(`npm ls @y/y`).

Migration: install `@y/y@14.0.0-rc.31` exactly (and `lib0@1.0.0-rc.37`
if your app pins `lib0`), once, next to `@lexical/y`.
