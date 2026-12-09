---
'lexical': minor
---

[breaking] The Flow declaration of `PASTE_COMMAND` now matches its TypeScript declaration

`lexical` exports `PasteCommandType = ClipboardEvent | InputEvent | KeyboardEvent`, and `PASTE_COMMAND` is a `LexicalCommand<PasteCommandType>`, so an `InputEvent` or `KeyboardEvent` paste can be dispatched.

Detect: Flow `PASTE_COMMAND` listeners whose parameter is typed `ClipboardEvent` (`incompatible-type`: `InputEvent` and `KeyboardEvent` are incompatible with `ClipboardEvent`), and listeners that read `event.clipboardData` without narrowing (`prop-missing` on `InputEvent` and `KeyboardEvent`).

Migration: type the listener's parameter as `PasteCommandType`, and narrow it before reading `clipboardData`, such as `objectKlassEquals(event, ClipboardEvent) ? event.clipboardData : null` with `objectKlassEquals` from `@lexical/utils`, or `event instanceof ClipboardEvent`.
