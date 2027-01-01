# Changelog

All Lexical packages are released together at one version.

From v0.23.0 on, each version starts with curated sections, then
`### All changes`, which lists every commit. Versions before v0.23.0 only
have that list.

- **Breaking changes** need a code change: an API was removed or renamed, a
  type no longer checks, or a call now throws. Each has `Detect:` (what
  identifies affected code) and `Migration:` (what to change).
- **Behavior changes** need no code change to keep building, but behave or
  render differently (HTML or JSON output, the DOM, editing behavior,
  timing). Each has `Verify:`, saying what to test. Older versions list here
  the changes their release notes called breaking or behavior changes but
  that no type or build error points at.
- **Deprecations** still work. Each names its replacement and its `Removal:`
  plan.

A version from v0.23.0 on without one of these sections had none of that
kind. To print the part between the version you have and the one you want,
run `pnpm run changelog:range -- --from <version> [--to <version>] [--breaking]`
in a clone of the repository (`--breaking` keeps the three sections above).
This file also ships in the `lexical` package as
`node_modules/lexical/CHANGELOG.md`. See
[Upgrading Lexical](https://lexical.dev/docs/upgrading).

## v0.54.0 (2026-12-02)

### Breaking changes

- **@lexical/y**: Remove `clientIDRange` and the `ClientIDRange` type: every client id is a 53-bit Yjs 14 id, so servers on yrs (y-crdt) need yrs 0.28 or later ([#9884](https://github.com/meta/lexical/pull/9884))

  `clientIDRange: 'uint32'` kept a document's client ids in 32 bits for servers on yrs before 0.28. The option is gone from `YBindingOptions`, `YCollabExtension`'s config, the `@lexical/y/headless` config, `prepareYRoom` and `migrateYState`, along with the writer's `'range'` reason of `WRITER_NEW_CLIENT_ID_WARNING`. Ids derived from content and the migration's client ids are unchanged under the default `'uint53'`.

  Migration: delete `clientIDRange` from every config and options object, and the `ClientIDRange` import. A server on yrs before 0.28 upgrades to yrs 0.28 or later first: it reads 53-bit client ids, which earlier versions truncate (an author's content comes back duplicated on reconnect).

  Detect: `clientIDRange` or `ClientIDRange` in your code; a `'range'` case on a writer warning's `data.reason`; a yrs (y-crdt, ywasm) dependency below 0.28 on a relay or server.

- **@lexical/y**: Store format runs as paired runs (layout 3), and read and write layout 3 only: `MIN_LAYOUT`, `LAYOUT_VERSION` and `SEED_LAYOUT` are now 3 ([#9777](https://github.com/meta/lexical/pull/9777))

  Each run of a text format, link, text field, text node type or comment id is now an opener and an end that names it, so concurrent formats of one key nest instead of cutting each other short, and a format's undo removes exactly its own run. Rooms stored at layout 1 or 2 open read only, showing their content, until they are migrated with `@lexical/y/migrate/2to3`, which keeps every character, node and line marker with its Yjs id and reads the same before and after. Older `@lexical/y` releases open a layout 3 room read only (`UNSUPPORTED_LAYOUT_WARNING`, reason `'newer'`). Raw Yjs writes under the root are unsupported (development builds report them with `RAW_YJS_WRITE_WARNING`): code that writes formats straight into Yjs (`Y.Node#format`) anyway still converges, but in a layout 3 room its plain items can change other text's formatting; write through an editor or `editYState` instead. An array it stores under one of those names, other than layout 3's own end shapes, is never shown as a value and is kept as stored: those shapes are reserved for ends that a later layout may add. Any other value it stores there, an object keyed by array indices or a typed array included, reads as that value. A text class's shown format must depend only on its class, fields and NodeState, not on its text content or length, its editor, or where it is attached. The binding's initialization and follow-up transactions now use instances of a class of their own as their origin, so an app `UndoManager` that tracks `Object` origins no longer captures them.

  Migration: upgrade every client of a room together. A server migrates each stored room when it loads it, before serving it, with `prepareYRoom` (`@lexical/y/server`) or `migrateYState` (`@lexical/y/migrate`), whose default steps now include `@lexical/y/migrate/2to3` (a step list of your own adds it after `@lexical/y/migrate/1to2`); keep the generation fence (`checkYSession`) on every relay, so clients still on an older release never receive a migrated room, and replace the incarnation of rooms not yet seeded (`needsNewIncarnation(room, SEED_LAYOUT)`), since the seed layout changed. Clear an app `UndoManager` at the migration with `onYMigrationEpoch(doc, fn, root?)`; one that is not cleared can restore formatting the migration replaced.

  Detect: rooms whose root records `lexical-y:1` or `lexical-y:2` but not `lexical-y:3`; `UNSUPPORTED_LAYOUT_WARNING` with `reason: 'older'`; server step lists of your own without `@lexical/y/migrate/2to3`; code that calls `format()` or inserts with attributes on the `lexical-y` root's text.

  Verify: open a stored layout 2 room after migrating it on the server: it is editable and reads as before; without the migration it opens read only and nothing is written.

  Layout 4, in the same release, raises the floor again (see its entry): a room at layout 3 then migrates with `@lexical/y/migrate/3to4` too.

- **@lexical/y**: Store NodeState values on text as paired runs (layout 4), and read and write layout 4 only: `MIN_LAYOUT`, `LAYOUT_VERSION` and `SEED_LAYOUT` are now 4 ([#9884](https://github.com/meta/lexical/pull/9884))

  A NodeState value on text (`s:<key>`) is now an opener and an end that names it, as a text format, a link or a comment id already was in layout 3: two collaborators' overlapping values of one state nest instead of cutting each other short, a value's undo removes exactly its own run, and every name the binding writes on text has one mechanism. A new room records only `lexical-y:4`. Rooms stored at layout 1, 2 or 3 open read only, showing their content, until they are migrated to layout 4 (`@lexical/y/migrate/3to4`, after `@lexical/y/migrate/2to3`, and `@lexical/y/migrate/1to2` before that for layout 1), which keeps every character, node and line marker with its Yjs id and reads the same before and after. Older `@lexical/y` releases open a layout 4 room read only (`UNSUPPORTED_LAYOUT_WARNING`, reason `'newer'`). The binding no longer writes, changes or deletes a format item of a name it does not own (one that is not `t`, `k`, `f:`, `p:`, `w:` or `s:`): text typed next to one a raw writer stored takes the value the name has there.

  Migration: upgrade every client of a room together. A server migrates each stored room when it loads it, before serving it, with `prepareYRoom` (`@lexical/y/server`) or `migrateYState` (`@lexical/y/migrate`), whose default steps now include `@lexical/y/migrate/3to4` (a step list of your own adds it after `@lexical/y/migrate/2to3`); keep the generation fence (`checkYSession`) on every relay, and replace the incarnation of rooms not yet seeded (`needsNewIncarnation(room, SEED_LAYOUT)`), since the seed layout changed. A runner call that names its target passes `to: 4` (the default target is `MIN_LAYOUT`), and code that expects a new room to record `lexical-y:1`, `lexical-y:2` or `lexical-y:3` reads `lexical-y:4` instead.

  Detect: rooms whose root records `lexical-y:3` (or lower) but not `lexical-y:4`; `UNSUPPORTED_LAYOUT_WARNING` with `reason: 'older'`; server step lists of your own without `@lexical/y/migrate/3to4`; code that reads the `lexical-y:1`, `lexical-y:2` or `lexical-y:3` root attributes of a new room.

  Verify: open a stored layout 3 room that holds NodeState values on text after migrating it on the server: it is editable and reads as before; without the migration it opens read only and nothing is written. Set one NodeState key to two values over overlapping ranges from two clients at once: both ranges keep their value outside the overlap.

- **@lexical/y**: `@lexical/y/offline`: `replayUnsyncedEdits` and `recoverYOfflineEdits` take a required `leftovers`, and with `leftovers: {wrap}` write every block that cannot be replayed into the document, in the update that replays the rest (new block ids, one undo step); `wrapLeftoversAsQuote(label)` is a ready wrapper; and a required `autoReplay` (`'replayable'`, `'none'` or `{maxBaseAge}`) says whether an old copy is replayed by itself ([#9924](https://github.com/meta/lexical/pull/9924))

  A block of a report that a replay could not apply (both sides changed it, it was deleted since, the report has no base or no block ids) used to exist only in the call's result, for a panel the app had to build; an app without one lost the edit. Now `leftovers` says where such blocks go, and has no default: `{wrap, placement?}` writes them after the block they conflict with (or at the top), through the app's wrapper, and marks the stored capture `resolved`; `{handle}` gives them to the app, which then deletes the capture itself. `autoReplay` has no default either: `'replayable'` is the behavior before, `'none'` sends every block the user added or changed to `leftovers`, and `{maxBaseAge}` does so for a copy older than that (the capture's new `baseAt`, when its base was last confirmed on the server). The result gains `inserted`, `leftovers` and `handled`; `YReplaySkipReason` gains `'in-document'` and `'not-auto-replayed'`; `YUnsyncedReport` gains `order` and, without block ids, `shifted` (the blocks the current document holds by content); `YOfflineCapture` gains `resolved`, `claimedAt`, `claimedWrite` and `baseAt`; `YOfflineLoaded` gains a required `baseAt: number | null` (code that builds one by hand must set it: `null` when unknown); `YOfflineReport` gains `baseAt`; a store's `claimCapture` takes an optional `retake` and a slot's `confirm` an optional `confirmedAt`. With `wrap`, a capture whose blocks were only moved is resolved and deleted once the server holds the document. These APIs are `@experimental`.

  Migration: with `wrap`, `replayUnsyncedEdits` throws (nothing written) when the editor update fails or the binding does not store it, instead of returning blocks as `'not-written'`; a direct caller catches it (`recoverYOfflineEdits` returns it as that capture's error and keeps the capture). Add `autoReplay: 'replayable'` (the behavior before) or `autoReplay: {maxBaseAge: 3 * 24 * 3600 * 1000}` and `leftovers: {wrap: wrapLeftoversAsQuote('Offline edits that did not merge')}` (from `@lexical/y/offline`) to each call, to have the blocks written into the document. To keep resolving them in a panel of your own, pass `leftovers: {handle: (blocks, {captureId}) => showInPanel(captureId, blocks)}` instead; nothing else changes for such an app, except that a block the document already holds as the user had it is reported as `'in-document'` instead of `'changed-since'` or `'not-replayable'`. A JavaScript caller that passes no `leftovers` or no `autoReplay` gets a `TypeError` that names the choices. A panel's button that reapplies one block (`only`) passes `autoReplay: 'replayable'`.

  Detect: code that reads `'not-written'` from a `replayUnsyncedEdits` call with `wrap` (it throws now); calls to `replayUnsyncedEdits(` and `recoverYOfflineEdits(` (every call: the TypeScript and Flow errors are "Property 'leftovers' is missing ... required in type 'YLeftoversRequiredPassWrapOrHandle'" and "Property 'autoReplay' is missing ... required in type 'YAutoReplayRequiredPassReplayableNoneOrMaxBaseAge'"); code that constructs a `YOfflineLoaded` by hand (the error is "Property 'baseAt' is missing"; pass `baseAt: null` or the stored value); code that compares a whole `YReplayResult` with `{applied, notApplied}`, or switches exhaustively over `YReplaySkipReason`; a hand-written `YOfflineStore` whose `claimCapture` should now also set `claimedAt` and honor `retake`, and whose slots' `confirm` should store `confirmedAt` (returned by `load` as `baseAt`).

  Codemod: none; whether the blocks are written into the document or handled by the app is a product decision.

  Verify: at stage `'replay'`, a document recovered after an edit both sides made holds the user's version of the block after the current one, under the wrapper's label, and one undo removes it together with the reapplied blocks; the capture is gone from the store once the document has synced.

- **@lexical/y**: Freeze the warning API with open codes and explicit code guards, widen `LAYOUT_VERSION` to `number`, and make direct Yjs writes below the binding root unsupported ([#9766](https://github.com/meta/lexical/pull/9766))

  Existing code that relies on `YWarning` as a closed discriminated union, on exhaustive switches over `YWarningCode` or over the layout and config warning reasons, or on a literal layout-version type must change. What changed:

  - `YWarningCode` is open (any string; Flow: `string`), and so is `YHeadlessWarningCode`, which includes it. The package exports no closed list of codes.
  - `YWarning<C = string>` is generic: without a code its `data` is `unknown`. `isYWarning(value)` still checks for any binding warning, and `isYWarning(value, CODE)` narrows to `YWarning<CODE>`, whose `data` is that code's.
  - `YWarningData<C>` adds `YOtherWarningData` (`{reason: 'other', detailCode, details?}`), a permanent fallback for conditions a later version reports under an existing code. For a code this version does not report it is `unknown`.
  - `YUnsupportedLayoutData` adds the `'older'` (with `upgrade`) and `'requires'` reasons, `YUnsupportedConfigData` adds `'missing-layout-upgrade'`, and `YUnsupportedEditData` (now a union) adds `'refused-at-write'` (with `record`), for a write refused at write time on an active binding.
  - `LAYOUT_VERSION` (and `MIN_LAYOUT`, `SEED_LAYOUT`) are typed `number`, no longer the literal `2`. The value is unchanged.
  - Flow: the Flow-only `YWarningOf` typing helper is no longer exported, and `YBindingOptions` and `YCollabConfig` are inexact (a later release may add optional fields).
  - The Yjs content below the binding's root (the root, its `lexical-y*` record keys, every node, marker, format and state key) is private and unsupported for direct writes. Development builds report a local transaction of another origin that changes it with `RAW_YJS_WRITE_WARNING` (`{reason: 'raw-write', root, kind, key, origin}`, once per binding and origin). Production builds carry no check.

  Migration: use `isYWarning(value, CODE)` before reading typed data, handle `reason: 'other'`, and keep a generic fallback for codes you do not know. For example, `if (isYWarning(value) && value.code === UNSUPPORTED_LAYOUT_WARNING && value.data.reason === 'newer')` becomes `if (isYWarning(value, UNSUPPORTED_LAYOUT_WARNING) && value.data.reason === 'newer')`. Use `number` for a layout value. In Flow, replace imports and uses of `YWarningOf` with `YWarning<CODE>` and handle the same `other` fallback; code that defines its own warning shape should use its own type. Configure new setups with `createYCollabConfig({doc, schemaVersion, layoutUpgrade})`, using `createYServerLayoutUpgrade()` or `null`; existing partial or complete `configExtension(YCollabExtension, ...)` configuration is still accepted. Replace direct writes to Lexical's Yjs encoding with editor or `editYState` operations, and keep other app data in separate roots. Handle `UNSUPPORTED_EDIT_WARNING` `'refused-at-write'` separately from `'read-only'`: it names the refusing `record` (`'layout'` or `'schema'`) for one refused write and says nothing about the binding's state, so read `binding.status` before showing a read-only banner. `YUnsupportedEditData` is now a union: `interface X extends YUnsupportedEditData {...}` must become `type X = YUnsupportedEditData & {...}`, or `Extract<YUnsupportedEditData, {reason: 'read-only'}>` for the read-only variant.

  Detect: compile existing warning handlers and look for unknown-data errors, failed exhaustive switches (edit-reason switches included), assignments of an edit warning's `data.reason` to the literal `'read-only'`, interfaces extending `YUnsupportedEditData` (TS2312), or literal `LAYOUT_VERSION` assignments; in Flow, a missing `YWarningOf` export; in development, look for `RAW_YJS_WRITE_WARNING`.

  Verify: compile the updated code-specific handlers, generic fallbacks included; exercise representative warnings and normal editor and headless edits; confirm that supported writes emit no raw-write warning and that documents below the floor behave as the declared `layoutUpgrade` says.

- **@lexical/markdown, @lexical/mdast**: Read emphasis beside CJK punctuation as CJK writers mean it by default, with a `punctuation` mode for Markdown import and export ([#9735](https://github.com/meta/lexical/pull/9735))

  CommonMark doesn't let `**` open or close between a letter and punctuation, so `**你好。**世界` reads with literal asterisks. Import in both packages now follows the [CommonMark CJK-friendly amendment](https://github.com/tats-u/markdown-cjk-friendly) by default, as `markdown-it-cjk-friendly` and `micromark-extension-cjk-friendly` do: Markdown reads as CommonMark reads it except beside Chinese, Japanese and Korean characters and punctuation, where `*`, `_` and `~~` markers open and close as their writer meant, and a variation selector before a marker reads as the character it follows. Export still writes, by default, Markdown that strict CommonMark and GFM readers read the same way, with a character reference where a marker needs one (`**你好。**&#19990;界`).

  `@lexical/markdown`'s `$convertFromMarkdownString`, `$generateNodesFromMarkdownString`, `$convertToMarkdownString` and `$convertSelectionToMarkdownString` also take an options object in the position of the `shouldPreserveNewLines` argument, which still takes a boolean (`MarkdownImportOptions` and `MarkdownExportOptions`, which also hold `shouldPreserveNewLines` and, for import, `shouldMergeAdjacentLines`). Its `punctuation` option is `'cjk-friendly'` (the import default) or `'strict-commonmark'` (the export default). `@lexical/mdast`'s `MdastExtension` takes the same modes as `importPunctuation` and `exportPunctuation`. With `'cjk-friendly'`, export writes such CJK text as typed (`**你好。**世界`, `**你好。**abc`), for readers that follow the amendment. `@lexical/mdast` now writes references beside `~~` as it does beside `**`, so that strikethrough beside punctuation reads back with a strict import too, and reads an emoji or another character outside the Basic Multilingual Plane as the punctuation CommonMark counts it as, so a letter beside a run that starts or ends with one goes out as a reference; with strict export the emoji does too where micromark, which reads it as a letter, would otherwise read the run differently (`Hell&#x6F;**&#x1F389; launch**`, or `Hell&#x6F;**🎉 launch**` with CJK-friendly export). Both packages read a variation selector before a marker as the CJK-friendly readers do (after whitespace as the selector itself, as `micromark-extension-cjk-friendly` reads it, and after a U+0000 as the U+FFFD that readers put in its place, as `markdown-it-cjk-friendly` reads it), writing it or the character beside the run as a reference where readers differ (`**©︎**&#50;024`), and before a closing `~~`, which `micromark-extension-cjk-friendly-gfm-strikethrough` would otherwise leave open (`~~Done ✔&#xFE0E;~~`). `@lexical/mdast` also writes U+FEFF, U+2028 and U+2029 as a reference beside a marker where micromark, which reads them as whitespace, and other readers would read the run differently. `@lexical/markdown` again reads a vertical tab (U+000B, which Office writes for a soft line break) beside a marker as whitespace, as commonmark.js, markdown-it and micromark do, so formatting beside one round-trips as it did before Unicode punctuation flanking (#9747). `@lexical/mdast`'s typed shortcuts read markers as `importPunctuation` does, so typing `中文**「强调」**` applies bold. `@lexical/mdast` now needs `micromark-core-commonmark` 2.0.4 and `mdast-util-to-markdown` 2.2.1, and its strict import reads emphasis with its own `micromark-core-commonmark`, whichever copy `micromark` resolves, so it reads a `*` run beside a `_` run, or after an escaped `*` or `_` (`foo**_bar_**baz`, `*foo\**bar`), as CommonMark and the CJK-friendly import do. In development, `@lexical/mdast` warns once if the `micromark` in use does not read a variation selector, or a character outside the Basic Multilingual Plane such as an emoji, beside a marker as its CJK-friendly import expects.

  Migration: Markdown stored from earlier versions with an emoji (`@lexical/mdast` only) or a text variation selector at the inner edge of a run beside a letter, such as `Hello**🎉 launch**` or `**©︎**2024`, now imports with literal markers. To keep the earlier reading of those, import it with `punctuation: 'strict-commonmark'` (`@lexical/markdown`) or `importPunctuation: 'strict-commonmark'` (`MdastExtension`). Where `micromark` resolved a `micromark-core-commonmark` before 2.0.4, `@lexical/mdast` read a `*` run beside a `_` run, or after an escaped `*` or `_` (`foo**_bar_**baz`, `*foo\**bar`), as emphasis; it now reads such runs as CommonMark does in both modes, and neither mode keeps the earlier reading.

  ```ts
  $convertFromMarkdownString(markdown, TRANSFORMERS, undefined, {
    punctuation: 'strict-commonmark',
  });
  configExtension(MdastExtension, {importPunctuation: 'strict-commonmark'});
  ```

  Code that passes on the type of the parameter that took `shouldPreserveNewLines`, and a function written against the type of one of these functions, such as a mock, takes `boolean | MarkdownImportOptions` (or `boolean | MarkdownExportOptions`) in that position and passes it through unchanged, which keeps `punctuation`. Where it hands the value to something that takes only booleans, pass `value !== null && typeof value === 'object' ? Boolean(value.shouldPreserveNewLines) : Boolean(value)` instead, and for import `(value !== null && typeof value === 'object' && Boolean(value.shouldMergeAdjacentLines)) || shouldMergeAdjacentLines` in the next position, as these functions read the two.

  Detect: calls to `$convertFromMarkdownString` and `$generateNodesFromMarkdownString` from `@lexical/markdown`, and `MdastExtension` imports, that read Markdown stored by earlier versions. In the types, the parameter that took `shouldPreserveNewLines` now takes `boolean | MarkdownImportOptions` in `$convertFromMarkdownString` and `$generateNodesFromMarkdownString`, and `boolean | MarkdownExportOptions` in `$convertToMarkdownString` and `$convertSelectionToMarkdownString`. `$generateNodesFromMarkdownString` is new to the Flow types. Calls compile as before. Two shapes stop compiling: in TypeScript, passing a value of that parameter's type (`Parameters<typeof $convertFromMarkdownString>[3]`, or index 2 of the other three) where only a boolean or `undefined` is expected, which TypeScript reports as `Argument of type 'boolean | MarkdownImportOptions | undefined' is not assignable to parameter of type 'boolean | undefined'` (TS2345, with `MarkdownExportOptions` for export); and, in TypeScript and in Flow, a function annotated with one of these functions' types, such as a mock, that declares only a boolean in that position, which TypeScript reports as `Type '(...) => void' is not assignable to type ...` (TS2322, with `=> string` for export, or TS2345 where the function is an argument), or that leaves the parameter's type to be inferred and uses it as a boolean (`p ?? false`), reported as `Type 'boolean | MarkdownImportOptions' is not assignable to type 'boolean'` (TS2322), or `Argument of type 'boolean | MarkdownImportOptions' is not assignable to parameter of type 'boolean'` (TS2345), with `MarkdownExportOptions` for export. In stored Markdown, `@lexical/mdast` reads a `*` run beside a `_` run, or after an escaped `*` or `_` (`foo**_bar_**baz`, `*foo\**bar`), differently from a `micromark` that resolved a `micromark-core-commonmark` before 2.0.4.

  Verify: Markdown such as `**你好。**世界` or `中文**「强调」**` imports as bold in both packages, as it did in `@lexical/markdown` before it followed CommonMark's Unicode punctuation; pass `punctuation: 'strict-commonmark'` (or `importPunctuation`) to read it as CommonMark does. `@lexical/mdast` export of strikethrough that starts or ends with punctuation beside a letter, and of formatting that starts or ends with an emoji beside a letter, now holds character references (`~~你好。~~&#x4E16;界`, `Hell&#x6F;**&#x1F389; launch**`), so check export snapshots; so does strikethrough that ends with a variation selector (`~~Done ✔&#xFE0E;~~`). `@lexical/markdown` export also writes a variation selector, or the character beside the run, as a reference where readers would read the run differently: beside a run that ends with a text variation selector (`**©︎**&#50;024`, formerly `**©︎**2024`), before a closing `~~` (`~~Done ✔&#65038;~~`, formerly `~~Done ✔︎~~`), and after a U+0000 beside a marker (`a\0&#65038;**“x”** b`, `**x\0︎**&#98;`), so check export snapshots there too. `@lexical/mdast` also escapes the backslashes right before a character that goes out as a reference beside a marker (`a\\&#x62;**。**`), so the reference doesn't come out escaped. Markdown exported before with an emoji (`@lexical/mdast` only) or a text variation selector at the inner edge of a run beside a letter, such as `Hello**🎉 launch**` or `**©︎**2024`, now imports with literal markers, as the CJK-friendly readers read it, while strict CommonMark readers, which don't count a selector as punctuation, still read `**©︎**2024` as bold; import with `'strict-commonmark'` to keep the earlier reading of such stored Markdown. In `@lexical/mdast`, both import modes now read the `**` of `foo**_bar_**baz` as literal, around italic `bar`, and `*foo\**bar` as literal text, even where `micromark` resolves a `micromark-core-commonmark` before 2.0.4.

- **@lexical/y**: A status handler and the sync choice are required: `YBindingOptions.onStatus`, `YCollabInput.onYStatus` and `YCollabInput.synced`, and `YCollabExtension` throws at build without `onYStatus` ([#9925](https://github.com/meta/lexical/pull/9925))

  Without a status handler an app never showed a read-only document's cause; read only with `unstorable-change`, the editor holds an edit the document does not, and an app that never learns it never takes it (`freeze()`), so it was lost on reload. `YBindingOptions.onStatus` and `YCollabInput.onYStatus` are now required (a function, or `null` where the app reads the status another way), and so is `YCollabInput.synced` (a forgotten `markSynced` left the editor pending for good). A config's fields cannot be required by its type, so `configExtension(YCollabExtension, ...)` without `onYStatus` throws at build, naming the fix, and `new YBinding` without `onStatus` throws from JavaScript. `createYBinding` and `yCollab` already required `onStatus` and `synced`.

  Detect: `createYCollabConfig({...})` without `onYStatus` or `synced` and `new YBinding(editor, doc, {...})` without `onStatus` (TS2345/TS2741, `Property 'onYStatus' is missing`); `configExtension(YCollabExtension, {...})` without `onYStatus` compiles (an extension's config is partial by design) but throws when the editor is built ("YCollabExtension needs onYStatus"): `@lexical/eslint-plugin`'s new `@lexical/y-collab-status` rule (in its recommended config) reports each such call that passes `doc`; without the plugin, find every call with `grep -rn 'configExtension(YCollabExtension' src` and check that each passes `onYStatus` or overrides a `yCollab(...)` / `createYCollabConfig(...)` dependency, and run one test that builds each editor. A `configExtension(YCollabExtension, {...})` that only overrides options of a `yCollab(...)` or `createYCollabConfig(...)` dependency keeps that dependency's handler and needs no change.

  Migration: pass a handler that shows the user the status (or `null` where the extension's new `yStatus` signal, or `binding.status`, is read instead), and say whether the document is synced.

  ```ts
  // Before
  createYCollabConfig({doc, layoutUpgrade: null, schemaVersion: 1});
  configExtension(YCollabExtension, {doc, schemaVersion: 1, synced: true});
  new YBinding(editor, doc, {schemaVersion: 1});
  // After
  createYCollabConfig({doc, layoutUpgrade: null, onYStatus: showStatus, schemaVersion: 1, synced: false});
  configExtension(YCollabExtension, {doc, onYStatus: null, schemaVersion: 1, synced: true});
  new YBinding(editor, doc, {onStatus: showStatus, schemaVersion: 1});
  ```

- **@lexical/y**: `HeadlessYConfig.onWarn` is required: a handler, or `null` ([#9925](https://github.com/meta/lexical/pull/9925))

  `seedYState` and `readYState` return their warnings nowhere else, and some say content was not stored as the editor had it (`UNSYNCED_VALUE_WARNING`: a NodeState value that is not JSON); with `onWarn` left out they were silent in production. `onWarn` is now required: a function, or `null` for the old behavior (`console.warn` outside production, nothing in production). A JavaScript call without it throws, naming the fix.

  Detect: `HeadlessYConfig` objects without `onWarn` passed to `seedYState`, `editYState`, `readYState`, `describeUnsyncedEdits`, `describeYOfflineCapture` or `recoverYOfflineEdits` (TS2741/TS2345, `Property 'onWarn' is missing`).

  Migration: route warnings to your logs, or pass `null`.

  ```ts
  // Before
  const config = {extensions, schemaVersion: 1};
  // After
  const config = {extensions, onWarn: warning => log.warn(warning), schemaVersion: 1};
  ```

- **@lexical/y**: `migrateYState` requires a `pending` choice and returns a union on `split`; `prepareYRoom` returns a union on `changed` with everything to store in `write` ([#9925](https://github.com/meta/lexical/pull/9925))

  A migration's pending material (pending structs, a pending delete set, what follows a skipped range) is never in the migrated state. It was a `pending` field beside `state`, so a caller that kept `.state` dropped it without a compile error. `migrateYState` now requires `options.pending`: `'return'` (the result is `{split: false, state, update, receipt}` or, where the input held pending material, `{split: true, integrated, pending, update, receipt}`) or `'discard'` (never split; the receipt's new `pendingBytes` says how much was dropped). A JavaScript call without the choice throws a `TypeError` that names it. `prepareYRoom` always returns the material: its result is `{changed: false, state, generation, receipt}` or `{changed: true, write: {state, generation, base, pending}, receipt}`.

  Detect: calls to `migrateYState(state, steps)` or with options lacking `pending` (TS2769, "No overload matches this call": `Property 'pending' is missing`); reads of `.state`, `.pending` on its result (TS2339, `Property 'state' does not exist on type 'YMigrationResult'`); reads of `.state`, `.generation`, `.base` or `.pending` on `prepareYRoom`'s result (TS2339 on `YPreparedRoom`); Flow `YMigrationResult` and `YPreparedRoom` consumers.

  Migration: pass the choice and narrow before reading the state.

  ```ts
  // Before
  const {state: migrated, pending} = migrateYState(stored, steps, {roots});
  // After (a server that stores the result)
  const result = migrateYState(stored, steps, {pending: 'return', roots});
  const migrated = result.split ? result.integrated : result.state;
  if (result.split) storePendingRecord(stored, result.pending);
  // After (a read of a migrated copy)
  const readable = migrateYState(stored, steps, {pending: 'discard', roots}).state;

  // Before
  const prepared = prepareYRoom(stored, {incarnation, roots});
  if (prepared.changed) store(prepared.state, prepared.generation, prepared.base, prepared.pending);
  // After
  const prepared = prepareYRoom(stored, {incarnation, roots});
  if (prepared.changed) {
    const {state, generation, base, pending} = prepared.write;
    store(state, generation, base, pending);
  }
  ```

- **@lexical/y**: `@lexical/y/offline`: `markSynced()` moves to `serverEpoch()`'s `'same'` verdict, and `attachYOfflineSession` requires `loaded`, `stopSync` and one `offline` value instead of `stage`, `store`, `persistEdits` and `keep` ([#9925](https://github.com/meta/lexical/pull/9925))

  `session.markSynced()` could run on a document loaded from the store before the session confirmed the room's epoch: its unsynced edits became the base, so when the room had been replaced the capture was null and the stored rows were deleted. It now exists only on a `'same'` verdict (`verdict.markSynced()`). A `'moved'` verdict could be ignored while the provider kept syncing the frozen document into the room that replaced it: the session now calls the required `stopSync` itself, right after it freezes the binding. `loaded` is required (`null` for a document not created from `loadYOffline`): left out, a loaded document started with no base and nothing unsynced. `stage`, `store`, `persistEdits` and `keep` became `offline: {stage: 'off'} | {stage: 'persist' | 'replay', store, persist: 'document' | 'unsynced' | 'captures-only'}`, so a store is there exactly when the stage uses one and `persist` (formerly `persistEdits: false` or `keep`) is an explicit choice. JavaScript callers that omit any of these get a `TypeError` that names the fix.

  Detect: `session.markSynced()` (TS2339 on `YOfflineSession`); `attachYOfflineSession({... stage, store ...})`, `persistEdits` or `keep` (TS2353, "Object literal may only specify known properties"); calls without `loaded`, `offline` or `stopSync` (TS2741/TS2345); `loaded: undefined`; `expect(verdict).toEqual({kind: 'same'})` in tests (the verdict now carries `markSynced`).

  Migration: confirm the epoch, then mark synced from the verdict; pass the mode as one value.

  ```ts
  // Before
  const session = attachYOfflineSession({binding, store, key, epoch, loaded, stage, onError});
  await session.serverEpoch(epoch);
  session.markSynced();
  // After
  const session = attachYOfflineSession({
    binding,
    epoch,
    key,
    loaded, // or null
    offline: store === null ? {stage: 'off'} : {persist: 'document', stage, store},
    onError,
    stopSync: () => provider.destroy(),
  });
  const verdict = await session.serverEpoch(epoch);
  if (verdict.kind === 'same') verdict.markSynced();
  ```

  `persistEdits: false` becomes `persist: 'captures-only'`; `keep: 'unsynced'` becomes `persist: 'unsynced'`. The sync-then-bind flow calls `await session.serverEpoch(epoch)` once after attaching (it answers `'same'` at once) to get the verdict.

- **@lexical/y**: `@lexical/y/offline`: `YOfflineError` is a union by `code`, and `store.clear` requires `slots` and `captures` ([#9925](https://github.com/meta/lexical/pull/9925))

  `YOfflineError`'s `salvage`, `epoch` and `limit` were optional on every code, so a `'corrupt'` handler was never told the readable rows existed. The error is now a union by `code` (and `where` for `'corrupt'`): a corrupt slot (`where: 'slot'`) carries a required `epoch` and `salvage` (recovery's `captureSlot` now computes one too), unreadable captures (`where: 'captures'`) carry `unreadable`, `'newer'` carries `epoch` and `'limit'` carries `limit`. `store.clear(key, {captures})` without `epoch` deleted every slot of the key, other epochs' and other tabs' unsynced edits included, and the store's own message for unreadable captures prescribed that call. `clear` now takes required `slots` (`{epoch}`, `'all'` or `'none'`) and `captures` (`'all'`, `'unreadable'` or `'none'`); a JavaScript call in the old shape throws a `TypeError` that names the fix.

  Detect: reads of `error.salvage`, `error.epoch` or `error.limit` without narrowing on `error.code` (TS2339 on `YOfflineError`); `store.clear(key, {captures: true | false})` or with `epoch` (TS2322/TS2353 on `YOfflineClear`); custom `YOfflineStore` implementations that build errors.

  Migration: narrow, then read; name what `clear` deletes.

  ```ts
  // Before
  if (error.code === 'corrupt') offer(error.salvage?.state);
  await store.clear(key, {captures: false, epoch: error.epoch});
  await store.clear(key, {captures: true});
  // After
  if (error.code === 'corrupt' && error.where === 'slot') {
    offer(error.salvage.state);
    await store.clear(key, {captures: 'none', slots: {epoch: error.epoch}});
  }
  await store.clear(key, {captures: 'all', slots: 'all'}); // a document no longer needed
  await store.clear(key, {captures: 'unreadable', slots: 'none'}); // unreadable captures only
  ```

### Behavior changes

- **lexical, @lexical/extension, @lexical/file, @lexical/history, @lexical/markdown, @lexical/mdast, @lexical/react, @lexical/rich-text, @lexical/y, @lexical/yjs**: Keep the editor active wherever Lexical reads an editor state from a listener, so a node's `getTextContent()`, `exportJSON()` and other methods can call `$getEditor()` there ([#9941](https://github.com/meta/lexical/pull/9941))

  Verify: a node method that depends on the active editor (for example, one that reads an extension's config with `$getEditor()`) used to throw "Unable to find an active editor" in text content listeners, undo merging, markdown shortcuts, collaboration (`@lexical/y`, and `@lexical/yjs` v2; v1 local syncs now read with the editor active too), HMR, `editor.toJSON()`, `editorState.toJSON()` called inside a read or update (it now keeps that read's editor, even for another state of the editor such as a listener's `prevEditorState`), `exportFile` (and `serializedDocumentFromEditorState`, which takes a new `editor` option), `useLexicalIsTextContentEmpty` and `TableOfContentsPlugin`; it now runs with that editor active. Anything else that depends on the active editor follows it in those reads too: `$getDocument()` returns the editor's own document (an iframe editor's, not the global one), and with structure enforcement on (`NodeStructureExtension` or `@lexical/y`) `$isBlockContainer()` recognizes elements whose children are blocks. A command dispatched from inside one of these reads now gets the existing development warning about updates started in a read-only context, as inside `editor.read()`; dispatch after the read returns. `@lexical/yjs` local syncs apply their awareness update after the read, so awareness listeners run outside it. Yjs's callbacks during a `@lexical/y` local write (observers, `afterTransaction` handlers, its undo manager's listeners) still run as before: without an active editor, or in the context of an app transaction the write joins.

- **@lexical/html**: `BlockIdHTMLExtension` keeps the id of a list item that only wraps a nested list through an HTML round trip, in a `data-block-wrapper-id` attribute on the nested list ([#9648](https://github.com/meta/lexical/pull/9648))

  Verify: with `BlockIdHTMLExtension`, export a list with a nested list and import the HTML into another editor: the item that wraps the nested list keeps its id, like every other list item.

- **lexical**: Keep the caret out of a scroll container's `scroll-padding` when the caret is scrolled into view, as already done for the document's, so it no longer stops under a sticky toolbar inside that container ([#9753](https://github.com/meta/lexical/pull/9753))

  Verify: in an editor inside a scrolling element with `scroll-padding-top`, move the caret above the visible area (ArrowUp, or Enter at the bottom with `scroll-padding-bottom`); it lands inside the padding's edge.

- **@lexical/list**: After a click on a check mark, a Space typed while the caret is in another block goes to the caret instead of toggling the item back ([#9752](https://github.com/meta/lexical/pull/9752))

  Verify: put the caret in a paragraph, click a check list item's check mark, then type a space; the item stays checked and the space is typed at the caret. With the caret in the item, as when it is reached with the arrow keys, Space still toggles it.

- **@lexical/list**: A touch that starts on a check list item's check mark and moves before lifting, such as a swipe through the list, no longer toggles the item; only a tap does ([#9754](https://github.com/meta/lexical/pull/9754))

  Verify: on a touch screen, swipe from a check mark and lift the finger away from it; the item keeps its state. A tap on the check mark still toggles it.

- **lexical**: Clamp committed selection points when a text node is shrunk ([#9793](https://github.com/meta/lexical/pull/9793))

  Verify: after `spliceText`/`setTextContent` shortens a selected text node, the committed selection sits at the node's new end and a following `splitText` no longer throws in dev.

- **@lexical/code-core**: Enter in a code block keeps the indentation of a line made of plain text nodes, as a code block holds without a highlighter, instead of starting the new line at column 0 ([#9923](https://github.com/meta/lexical/pull/9923))

  Verify: in a code block with no syntax highlighting, type `    run();` and press Enter; the new line starts with the same four spaces. Only the indentation before the caret is copied, so Enter at the start of an indented line no longer doubles the indentation of the line it moves down, on highlighted lines too. Pasted code keeps each line as written, including a paste at the end of an indented highlighted line, which used to add that line's indentation to the first pasted line. As on highlighted lines, the new line after an indented line starts with its indentation, so pressing Enter twice more does not leave the code block until that indentation is deleted.

- **@lexical/code-prism, @lexical/code-shiki**: Code highlight nodes that turn back into text when they leave a code block keep their NodeState, such as `MarkStateExtension` comment ids ([#9503](https://github.com/meta/lexical/pull/9503))

  Verify: turn a code block whose text carries NodeState (comments) into a paragraph and check that the text keeps it.

- **@lexical/code-core, @lexical/code-prism, @lexical/code-shiki**: The code highlighter keeps the NodeState of text inside a code block (comment ids, a suggestion's members) when it tokenizes the block again: a token is split at the boundaries of each node with NodeState, and each part keeps the state of the text it came from, as a copy of the token (text with NodeState that entered the block, by a merge or a collaborator's change, lost it on the next highlight pass). An untouched token of an app's own highlight class keeps its class and fields, and a NodeState value the tokenizer sets on a token stays the tokenizer's ([#9832](https://github.com/meta/lexical/pull/9832))

  Verify: put a text node with a NodeState value inside a code block (or merge a quote whose text has one into it), then make any edit next to the block; the text keeps its value, in its own highlight token.

- **@lexical/code-core**: A tab or line break inside a code block keeps its NodeState (a comment that spans it, say) when the highlighter tokenizes the block again, as the text around it does ([#9855](https://github.com/meta/lexical/pull/9855))

  Verify: put text, a tab and a line break that all have a NodeState value inside a code block, then make any edit next to the block; the tab and the line break keep their value.

- **@lexical/code-core, @lexical/code-prism, @lexical/code-shiki**: The code highlighter writes a token an app's tokenizer makes in place of an old token with the same text and highlight type when it adds to it (the app's own CodeHighlightNode subclass, or a NodeState value the tokenizer sets) and loses nothing of it, one for one, so the tokenizer's class, fields and NodeState are kept beside text with NodeState (a comment, say), where the highlighter kept the old token ([#9862](https://github.com/meta/lexical/pull/9862))

  Verify: with a tokenizer that returns its own CodeHighlightNode subclass, put code highlight tokens as the stock tokenizer makes them, each with a NodeState value, inside a code block, then make any edit next to the block; each token is of the tokenizer's class, and keeps the value of its own text.

- **lexical**: Put the caret back after a collaboration update when it is in a named slot or another editable island ([#9978](https://github.com/meta/lexical/pull/9978))

  Verify: with the caret in a named slot or a `$markSlotEditable` island in Safari, have a collaborator write earlier in the same text, then type; the character goes where the caret was, where it went to the start of the text before.

- **lexical**: Confirming a composition after a format change interrupted it, such as Bold tapped mid-word on iOS, no longer loses the composed word when the browser deletes it before committing it ([#9917](https://github.com/meta/lexical/pull/9917))

  Verify: on iOS 26 with a Japanese Kana keyboard, compose a word, tap a toolbar's Bold, keep composing and confirm; the word stays. A commit without the deletion, as earlier iOS versions sent, still inserts the word once.

- **@lexical/react**: `DraggableBlockPlugin` places a dropped block, and its drop indicator line, from the pointer's position in the viewport (`clientY`) instead of in the page (`pageY`), so a block dropped above the first block lands there when the window is scrolled ([#9959](https://github.com/meta/lexical/pull/9959))

  Verify: scroll the window, then drag a block above the first block; it lands first, and the indicator line shows above it.

- **lexical**: `editor.read(editorState, fn)` reads a given state of the editor, such as an update listener's `editorState` or `prevEditorState`, with the editor active and without flushing, like `editorState.read(fn, {editor})` ([#9941](https://github.com/meta/lexical/pull/9941))

  The overload changes no existing call: its first parameter is an `EditorState`, which no earlier call passes. Only an object typed as `Pick<LexicalEditor, 'read'>` (`LexicalEditor` is exported as a type, not a class to extend) has to accept the new shape.

  Verify: `editor.read()` with an object that is not an `EditorState` from this copy of Lexical (such as a state from a duplicated copy of `lexical`) as its first argument now throws; it used to read the committed state, the wrong document. Any other value that is not a read mode (such as `undefined` forwarded from an optional mode) still reads the committed state, and logs a development warning once.

- **@lexical/eslint-plugin**: Add `@lexical/y-collab-status`, in the recommended config: it reports `configExtension(YCollabExtension, {doc, ...})` without `onYStatus`, which TypeScript accepts (an extension's config is partial) and which throws when the editor is built ([#9925](https://github.com/meta/lexical/pull/9925))

  It suggests `onYStatus: null`. A config without `doc` (an override of a `yCollab(...)` or `createYCollabConfig(...)` dependency), one with a spread, and one that is not an object literal are not reported.

  Verify: an app on `@lexical/y` that lints with the recommended config gets an error at each `configExtension(YCollabExtension, {doc, ...})` that lacks `onYStatus`, and none elsewhere.

- **@lexical/a11y**: `FocusTrapExtension` passes over descendants that can't take focus (hidden, `inert`, in a disabled `<fieldset>`, or a link inside an editor), so Tab no longer gets stuck ([#9782](https://github.com/meta/lexical/pull/9782))

  Verify: Tab, Shift+Tab and the initial focus in trapped dialogs that contain hidden or disabled controls, or an editor with links. A control whose focus handler moves focus back to the previously focused element is now passed over, where Tab used to stay put.

- **lexical, @lexical/html**: `$generateNodesFromDOM` no longer throws `RangeError: Maximum call stack size exceeded` when one block or link of the HTML holds more nodes than a call can take as arguments, such as a `<pre>` of 70,000 lines of plain text or a paragraph or link of that many `<br>`-separated lines. Pasting such HTML into a rich-text editor keeps its formatting instead of falling back to plain text with a console error ([#9957](https://github.com/meta/lexical/pull/9957))

  Verify: import a `<pre>` of 70,000 lines of plain text, and a `<p><a href>` of 70,000 `<br>`-separated lines, with `$generateNodesFromDOM`; each imports every line (inside the link for the second) with no error.

- **lexical**: Keep the spaces around `<strike>`, `<font>`, `<small>`, `<big>`, `<nobr>`, `<dfn>`, `<bdi>`, `<bdo>` and `<data>` when importing HTML, so pasted text such as `is <strike>old</strike> now` no longer becomes `isoldnow` ([#9744](https://github.com/meta/lexical/pull/9744))

  Verify: HTML import of text around these tags, for example pasted email, keeps one space on each side of them. `isInlineDomNode` from `lexical` and `@lexical/utils` now returns `true` for these tags, so `$generateNodesFromDOM` also turns an empty block between two of them into a line break, as it already did between two `<span>`s.

- **@lexical/html**: `$generateNodesFromDOM` keeps the bold, italic, underline and strikethrough of a `<span>` around another `<span>`, as Word for the web writes every run ([#9919](https://github.com/meta/lexical/pull/9919))

  Verify: import `<span style="font-weight: bold"><span>x</span></span>` with `$generateNodesFromDOM`; `x` is bold. An inner element still adds formats without removing the outer ones, as across different tags: `<span style="font-weight: bold"><span style="font-weight: normal">x</span></span>` now gives a bold `x`, like `<b><span style="font-weight: normal">x</span></b>` already did. Every tag's `forChild` now runs for the children of a nested element with the same tag, outermost first, as the legacy import docs describe, so check an application's own `importDOM` conversions whose `forChild` is not idempotent, such as one that toggles bold without checking `hasFormat`.

- **lexical**: `RangeSelection.insertText` keeps text inside an inline element that accepts it at its edge ([#9863](https://github.com/meta/lexical/pull/9863))

  Verify: typing, retyping a selection, or composing at the start or end of a custom inline `ElementNode` that keeps the default `canInsertTextBefore()`/`canInsertTextAfter()`: the text now stays inside the element, as it did before v0.49.0. Return `false` from those methods to keep it outside, as `LinkNode` and `MarkNode` do.

- **lexical**: On iOS, Return after a symbol from the software keyboard's #+= plane (such as `%` or `*`) starts a new paragraph instead of inserting a line break ([#9745](https://github.com/meta/lexical/pull/9745))

  Verify: with the iOS software keyboard, type `10%` and tap Return; a new paragraph starts. Tapping Shift right before Return, or a hardware Shift+Return, still inserts a line break. On a hardware keyboard, holding Shift through other keys and then pressing Enter now starts a paragraph; release Shift and press it again right before Enter for a line break.

- **lexical**: Keep the block cursor inside an element's DOM slot `before` boundary ([#9707](https://github.com/meta/lexical/pull/9707))

  Verify: in an ElementNode whose `getDOMSlot` returns `withBefore(...)`, put the caret after its last block decorator; the block cursor renders before the trailing decoration instead of after it.

- **lexical**: Discard an update that throws also when `onError` rethrows the error, so the next update no longer commits its changes and update tags ([#9509](https://github.com/meta/lexical/pull/9509))

  Verify: with an `onError` that rethrows (the default of `buildEditorFromExtensions`), an `editor.update()` whose callback, nested update, transform or selection change listener throws now leaves the editor at its last committed state, as an `onError` that only reports the error already did, and the next update commits only its own changes. With either kind of `onError`, the failed update is discarded before `onError` runs (a read in `onError` sees the committed state), the updates it queued are dropped with it, an update nested in it reports its error once, and a commit made during it (by `setEditorState`, or by a read that commits) now stays instead of being reverted. When restoring the editor throws too, the caller still gets the error `onError` rethrew.

- **lexical**: A full reconcile no longer changes the textFormat or textStyle of an element the update did not change, so re-rendering every node (such as `MarkStateExtension` applying a new `isMarkIDShown`) no longer makes an edit: no history entry, nothing written to collaborators ([#9553](https://github.com/meta/lexical/pull/9553))

  Verify: in a document whose paragraph's stored textFormat differs from its first text's format (as a headless client writes it), assign a new `isMarkIDShown` and check that the next undo takes back the last edit, not an invisible format change.

- **lexical, @lexical/clipboard**: Stop serializing the textFormat and textStyle of an inline element whose text sits in another element inside it ([#9601](https://github.com/meta/lexical/pull/9601))

  An element persists its textFormat and textStyle only when it has no text to derive them from (#7968), and a reconcile derives them from its first text at any depth. The JSON of an inline element (a link, an autolink, a mark) now follows the same rule: a link whose text sits in a mark no longer writes them, as a link with text of its own already did not. JSON that holds them still reads the same, and a block keeps the direct-children check, so the JSON of a paragraph whose text is all inside links, and of every other node, is unchanged.

  Verify: JSON snapshots of an inline element (a `link`, `autolink` or `mark`, or your own inline `ElementNode`) whose children are all elements no longer hold `textFormat` or `textStyle`.

- **lexical**: Inserting into, splitting, or pressing Enter in a block with tens of thousands of children (past roughly 100,000 to 125,000 on V8's main thread, 65,536 on JavaScriptCore: a paragraph pasted from a text with that many line feeds) no longer throws `RangeError: Maximum call stack size exceeded` ([#9883](https://github.com/meta/lexical/pull/9883))

  Verify: in a paragraph of more than 130,000 text nodes and line breaks, press Enter after its first character, insert a paragraph at its end with `$insertNodes`, and call `$splitNode` on it; each moves the children as it does in a small paragraph, with no error.

- **@lexical/link**: `$toggleLink(url)` inside an autolink makes it a link with that URL: it set the autolink's URL in place, and AutoLink set it back from the text on the next edit (or load), losing the URL the user chose ([#9822](https://github.com/meta/lexical/pull/9822))

  Verify: with `AutoLinkExtension`, select text inside an autolink and call `$toggleLink(url)` (or dispatch `TOGGLE_LINK_COMMAND`) directly; edit the link's text or reload: the link keeps the URL you set and is no longer an autolink, and a screen reader hears no "Link removed". Removing a link (`$toggleLink(null)`) and setting a URL on a regular link are unchanged. (The playground's link editor already replaced the autolink itself, so it shows no difference.)

- **@lexical/list**: A list item outside a check list loses a `checked` value once an update changes the item itself (its format, indent or children; typing in its text does not), as `ListItemNode`'s transform always meant: it tested `getChecked()`, which is undefined there, so a value an update without transforms left (a collaborator's change read in `@lexical/y`) stayed hidden and showed again once the list became a check list ([#9823](https://github.com/meta/lexical/pull/9823))

  Verify: in `@lexical/y`, check an item in a check list and join it with the next while a collaborator turns the list into a numbered list and back into a check list; every client shows the item the same way, and no self-check warning is reported. A check list turned into another list type and back shows its items unchecked, as before.

- **lexical, @lexical/text**: `registerLexicalTextEntity` keeps the NodeState of a text entity (a hashtag, a keyword) that stops matching and becomes text, such as comment ids stored as NodeState, instead of dropping it ([#9713](https://github.com/meta/lexical/pull/9713))

  The NodeState also comes back when that text is made an entity again in the same update, and plain text keeps its NodeState when it becomes an entity (state that `createNode` gives the entity wins). A token or segmented entity that text follows keeps its NodeState as well: it is turned back into text with it, and after twice in one update (or in updates batched into one commit) it is kept (taking the text its match extends into only when that text would merge with it), instead of looping forever. Editing inside a segmented node (typing, or removing a range that starts or ends in it) keeps its NodeState and detail too.

  One case still drops NodeState: typing into a run of repeated characters, when a matcher that looks back into the run makes the run's last existing character an entity (#9725).

  Verify: put a comment (or any NodeState) on a hashtag, type right before it or delete its `#`, and check that its characters keep the comment.

  Verify also: type inside a segmented mention (or delete a range that starts in it) and check that the text left keeps its NodeState and `unmergeable` detail; paste ` #tag` right after a comment and check that the hashtag is not added to the comment.

- **@lexical/text**: `registerLexicalTextEntity` no longer loops forever ("One or more transforms are endlessly triggering additional transforms") when typing splits text that sits between two text nodes of other formats, such as a keyword in plain text between two bold words ([#9713](https://github.com/meta/lexical/pull/9713))

  A match at the start of a text node is now left as text when the text node before it would turn it straight back into text.

  A hashtag or other entity right after text in another format is now turned back into text when typing makes it touch that text (`b#tag`), as a fresh parse would.

  Verify: text entities (hashtags, mentions, keywords) right after text in another format or style, before and after typing next to them.

- **@lexical/y**: Text typed into a code highlight token that a stored format bit covers in part (a bold or italic the highlight ignores) reads as the one node its author shows, so the author's editor matches its document ([#9768](https://github.com/meta/lexical/pull/9768))

  A code highlight node keeps no format bits, but a bit can still be stored over part of one: written while the token was plain text, or by a write from outside the editor. Readers cut the token in two where the stored bits changed, while text typed into it stores the formats the node shows (none), so a fresh read of the document split off the typed text and differed from the author's editor. Readers now read text whose stored formats differ as one node when the nodes built from it show the same formats (a code highlight shows none); the bits stay stored, and text whose class shows them reads as before.

  Verify: store a bold over the second word of a code highlight `alpha beta` from outside the editor, type at the end of the token or at the start of `beta`, and check that the author's editor equals a fresh read of its document and that `beta` is still stored bold.

- **@lexical/y**: A value a client sets on the text it composes as its composition ends no longer lands on another line: where a collaborator replaced the line being composed in with a new line (a change of its block type) and inserted another line after it in the same update, the composing client's read gave its composed node to the line after the new one, and the value landed there. ([#9873](https://github.com/meta/lexical/pull/9873))

  Verify: with two clients, A composes in a paragraph followed by another paragraph; B converts A's paragraph to a heading whose text changes in the same update (for example, an app transform that appends `!`) and inserts a paragraph after it, in one update; A's update ending its composition sets a NodeState value on its node; no client shows the value on the paragraphs after the heading. The node being composed is no longer in the document then (the composition ends without it, see y.md's Limits, Input method composition), so the value is not written.

- **@lexical/y**: Keep the text before the node being composed with an IME in a code line whose token is split into several highlight nodes (for example by comment ids) when a collaborator's change to that line arrives during the composition ([#9580](https://github.com/meta/lexical/pull/9580))

  Verify: in a code block line whose comment token carries a comment on part of it, compose with an IME after the commented part while a collaborator comments or uncomments text in that line: when the composition ends, every client shows the whole line.

- **@lexical/y**: Keep the line being composed with an IME unchanged while collaborators add to it, and show every held change exactly once after composition ends, also after Enter or a paste made while composing ([#9507](https://github.com/meta/lexical/pull/9507))

  Verify: IME composition (Chinese, Japanese or Korean input) in a paragraph a collaborator edits at the same time: the composition is not interrupted, and what they typed, formatted, split or pasted there shows when it ends. Check that a held insert followed by a multi-paragraph paste appears exactly once after composition ends, and that held collaborator inline formatting is visible when composition ends and Enter is pressed in the same update. With BlockIdExtension enabled, pasted lists and their items must agree with the block IDs stored in the document.

- **@lexical/y**: A composition that receives a collaborator's text typed at the same place at the same time goes on after the composer's own text, instead of landing inside the collaborator's word ([#9555](https://github.com/meta/lexical/pull/9555))

  Verify: compose (IME) at the end of text you just typed while a collaborator types a word at the same place, in a change that also deletes other text of the line: the next composed characters follow your text and the collaborator's word stays whole.

- **@lexical/y**: Bind only documents from `createYDoc`, now also exported by `@lexical/y`, so that a document that applies a stored state before the binding attaches no longer deletes formats the binding keeps ([#9510](https://github.com/meta/lexical/pull/9510))

  `YCollabExtension`'s `doc` and `YBinding` take a `YDoc`, the type
  `createYDoc(state?, options?)` returns: a `Y.Doc` with Yjs's format cleanup
  off before anything is applied to it. In a plain `new Y.Doc()` that applied
  a stored state before the editor was bound, the cleanup deleted the format
  items left where text was deleted. Text a collaborator typed there at the
  same time (an agent's edit inside a commented word) then showed without its
  formats on that client and with them on every other, and the deletion
  reached every client. The binding now opens a document with the cleanup on
  read only, with an `UNSUPPORTED_CONFIG_WARNING` (`reason:
  'cleanup-formatting'`).

  Verify: every document you bind comes from `createYDoc` (`createYDoc(stored)`
  where you load a stored state), and the provider gets that same document.
  Code that reads `UNSUPPORTED_CONFIG_WARNING`'s `data.options` checks
  `data.reason === 'repair-transforms'` first.

- **@lexical/y**: Keep a caret in an empty line at the line's start when a collaborator types there, instead of inside their word ([#9549](https://github.com/meta/lexical/pull/9549))

  A caret in an empty line moved after the first character a collaborator
  typed there, and their next characters went after it, so the caret's own
  next key split their word. It now stays at the line's start, as a caret at
  the end of a line with text stays before what a collaborator types after
  it. A range that ends or starts in an empty line no longer grows over text typed there.

  Verify: a caret in an empty line that a collaborator types or writes into
  stays at the line's start (before, it went to the end of a block an agent
  wrote there in one change).

- **@lexical/y**: Refuse a local change that would delete text a collaborator wrote in the line being composed, where the change inserts no character ([#9777](https://github.com/meta/lexical/pull/9777))

  While a composition (IME) holds back a collaborator's change to the line being composed, a local change that moves, replaces or removes what holds that text (moving the list item composed in, unwrapping an inline element around it, moving or replacing a slot's paragraph) and inserts no character (it only moves, deletes or re-keys text) is no longer written: the editor reads the document again, so the change is undone and the collaborator's text stays, and `UNSUPPORTED_EDIT_WARNING` reports it with the new reason `'held-composition'`. The binding stays active. A change that inserts a character (typing, a composition's text, paste) is written as made, so that no typed character is undone; where it also moves or removes the element composed in, the collaborator's held text goes with it, as before.

  Verify: compose with an IME in an inline element inside a list item while a collaborator types into the same line, then move the list item (or unwrap the element) before the composition ends: the move is undone, the collaborator's text is kept on every client, and `UNSUPPORTED_EDIT_WARNING` with `reason: 'held-composition'` is reported once. Typing in the same update as the move is written, every typed character kept.

- **@lexical/y**: While a composition holds a collaborator's change back, a node transform that re-types the text of the line composed in (a code highlighter tokenizing the shown code line again when the composition ends, which makes its text nodes code highlight nodes) is no longer written where the editor shows that line with a type its stored counterpart no longer has: the collaborator had made it another block (a join into a paragraph or list item), and the highlighter's tokens, which keep no format and join NodeState, were stored on that block's text, dropping its formats and spreading comment ids; the line is read again when the hold ends ([#9835](https://github.com/meta/lexical/pull/9835))

  Verify: while a client composes in a code block, have a collaborator press Backspace at the start of that block to join it into a paragraph holding an underlined word and a commented word; when the composition ends, every client and a fresh reader show the paragraph with the underline and the comment on their own words.

- **@lexical/y**: Keep `$initialEditorState` out of a document that already has content when the editor is bound with `YCollabExtension` ([#9508](https://github.com/meta/lexical/pull/9508))

  The binding now starts once the editor has its initial state. On a document
  that already has content (the editor built again on the same document, a
  document loaded from a cache before the editor, `synced: true`), the editor
  shows the document and writes nothing, where a template used to replace the
  shared content or add a copy on every mount. The initial state is only
  written into an empty document, by `initialize()`: clients that initialize a
  new document with the same content at once write it once (when they write
  the same items, as before), now also with `synced: true`, which wrote the
  template as an edit after an empty seed. The same holds for content other
  extensions write while they register, and for a state `HMRExtension`
  restores.

  Verify: another extension's `register` sees the binding before it starts
  (`status` is `'pending'` and `undoManager` is `null` until
  `afterRegistration`), and on dispose the binding stops before the other
  extensions' `register` cleanups run. `YBinding.initialize()` called before
  `start()` runs when the binding starts, instead of writing at once. An editor
  opened on an initialized document whose root is empty shows it empty instead
  of writing an empty paragraph.

- **@lexical/y**: Two clients that initialize a root inside another shared type, or a root that held content before, at the same time write the initial content once, as for a new document ([#9559](https://github.com/meta/lexical/pull/9559))

  Verify: load the same room in two clients whose binding's `root` is a `Y.Node` inside an app map (or whose root was emptied), call `initialize()` on both before they sync, and check that the content shows once.

- **@lexical/y**: Keep the characters a block rewrite leaves unchanged next to a word that was a node of its own in `@lexical/y`, so a collaborator's concurrent edit of that word no longer lands inside the word before it ([#9522](https://github.com/meta/lexical/pull/9522))

  Verify: rewrite a line's children as one plain node with one formatted word changed while a collaborator edits that word; the words around it stay whole on every client.

- **@lexical/y**: Keep an inline element that stays where it was when a write edits the text on both sides of it ([#9777](https://github.com/meta/lexical/pull/9777))

  A write that edits text on both sides of an inline element (a link or other inline container, an inline decorator) and has no record of the update's text edits, such as an app's edit inside a remote read, or a write recovered after an error, deleted that element and made it again from what the editor shows, losing a collaborator's concurrent edit inside it. The element is now kept, and only the text around it is rewritten. Moving an element to another line is still written as a move.

  Verify: while a collaborator types inside an inline element, edit the text before and after it in an app's selection transform during a remote change: the collaborator's text is kept on every client.

- **@lexical/y**: A text node an app or the user inserts with an explicit format while a collaborator's format change to the text being composed is held back keeps that format once the hold ends: it is stored as a run of its own, not inherited from the run the editor goes on showing until then (a new bold node inserted next to text a collaborator just unbolded ended up plain on every client) ([#9815](https://github.com/meta/lexical/pull/9815))

  Verify: while composing in bold text, have a collaborator unbold it; insert a new bold text node next to it, then end the composition; every client and a fresh reader show the new node bold and the collaborator's text plain.

- **@lexical/y**: Keep a link a collaborator removes removed when another collaborator formats text covering it at the same time ([#9601](https://github.com/meta/lexical/pull/9601))

  A format change over a link also sets the link's textFormat (`RangeSelection#formatText`), and the binding stored a link's textFormat and textStyle in the value its text carries: the format change wrote the link's whole value again over its text, and that write brought a concurrently removed link back for everyone. A wrapper's textFormat and textStyle are now stored only when Lexical serializes them (`shouldSerializeTextStyles`): while it holds no text, of its own or inside another element in it (a mark in a link). With text, they follow it, and the author's JSON and a fresh reader's agree.

  Verify: with two clients on a paragraph that holds a link, remove the link on one while the other makes a range covering the whole link code, sync, and check that the link stays removed on both.

- **@lexical/y**: Number the list items of a freshly bound editor right away when the document holds a block with a named slot ([#9573](https://github.com/meta/lexical/pull/9573))

  A list item's `value` is derived from its list's `start` and is not stored:
  the binding numbers the items in an update right after each read. In an
  editor that uses named slots, Lexical re-renders in an update of its own
  whenever the editor's editable state changes, which the binding does after
  a read (it becomes editable once the first read is done, and read only once
  a remote change brings node types it lacks). With that update still
  pending, the numbering waited for the editor to be idle, a microtask later,
  and until then the editor numbered every list item 1 (`getValue()` and
  `<li value>`) and ignored a custom `start`. The numbering now commits that
  update first and runs as soon as the read is done.

  Verify: right after `binding.initialize()` returns (or after a remote change
  is applied), with nothing awaited, the list items of an editor bound to a
  document that holds a slot block read the values a fresh `readYState` of
  the same document reads.

- **@lexical/y**: Text a document shows after integrating an update across a missing one is no longer dropped when its bytes are loaded again. With @y/y 14.0.0-rc.29, a struct that arrives on its own is integrated past an earlier, blocked struct of its client, but `encodeStateAsUpdate` batches them, and a plain decode held the later struct (and anything typed after it) pending. `createYDoc(stored)`, the headless helpers, `migrateYState`, `prepareYRoom`, `sourceView` and `createYQuarantineRecord` now integrate every struct whose dependencies are present, as the encoding document did; a state with nothing pending still loads in one apply. A loaded document can also show a struct the encoding document still held pending (the bytes cannot tell the two apart), placed where it lands once the missing updates arrive; a format opener whose closer is still blocked then runs to the end of the paragraph until the gap heals. Live sync between peers (sync step 2, applied with `Y.applyUpdate`) is unchanged. The repair makes at most 1,024 suffix applies in one load (one can integrate many structs, so only pathological input reaches the budget); past it the rest stays pending, never lost, and integrates when its missing updates arrive. ([#9804](https://github.com/meta/lexical/pull/9804))

  Verify: let a client integrate an update past a missing earlier one of the same writer (the relay drops one update and batches the next two), type after the integrated text, and load `encodeStateAsUpdate` of that client with `createYDoc`: the document shows the text and the typing. Once the missing update arrives, the loaded document and a plain `Y.applyUpdate` load end byte-identical.

- **@lexical/y**: Loading a document no longer opens (or closes) a format on its own while the format's other end stays blocked. The load repair could integrate a lone format item, such as a bold opener whose closer still waits for a missing update, and bold then ran on over text the encoding document, a plain load and the healed document all show plain. The repair now plans its suffixes exactly before applying any and holds back a run that carries only format items while a format item with the same key stays pending, unless content (text, an embed, a node) depends on it; it still recovers all the text it did. A repaired load shows every character a plain load shows, only characters a plain load or the repair without its rules shows, each with the formatting one of them gives it, and each node attribute or NodeState value as one of them has it: when nothing is held back and no entry the document shows is overwritten, that holds as the repair applies, at its old cost; otherwise the load is checked on a copy of the document first, and the repair without its rules, or the plain load itself, is applied when the held plan does not pass. A run that carries text integrates even if a format of its own stays unpaired, so formatting can briefly differ from both a plain load and the healed document until the gap heals. ([#9818](https://github.com/meta/lexical/pull/9818))

  Verify: on a document where an update lost before the next one blocks a format's closer (one update inserts text after the lost text, then formats a range ending at it), load `encodeStateAsUpdate` of a peer that holds that update pending through `createYDoc` or `readYState`: no bold appears where the peer showed none, the text is the peer's, and once the lost update arrives the document is byte-identical to a plain load.

- **@lexical/y**: Check typed text for a lone surrogate half in `@lexical/y` without building a new string where the runtime has `String.prototype.isWellFormed` ([#9718](https://github.com/meta/lexical/pull/9718))

  Verify: typing in a long text node that holds an emoji costs no more than in one without it.

- **@lexical/y**: Write text holding a lone surrogate half in `@lexical/y` like any other text, so a selection set inside an emoji no longer throws and the author shows the same U+FFFD as every other client ([#9714](https://github.com/meta/lexical/pull/9714))

  Verify: set a range selection with one end between the two halves of an emoji (`anchor.set(key, 3, 'text')` in `ab😀cd`) and bold, type or delete; nothing throws, the author, every other client and a reload show the edit applied with U+FFFD in place of each half of the emoji, and undoing it brings the emoji back.

- **@lexical/y**: Keep a line's marker with the line that continues it: where a collaborator replaced a line (a change of its block type, or a new block holding its text) and added a block after it in one update, the new block took the old line's marker, so a client composing in that line saw its composition move to the new block, and ending it re-tokenized that block with its code highlighter (dropping its formats, such as underline) or wrote what it typed there. ([#9860](https://github.com/meta/lexical/pull/9860))

  Accepted limit (DECISIONS.md D118, y.md Limits): where a collaborator replaces a line with a new block holding the same text (or its own nodes with their text changed), or splits it by app code, and adds another line after it in one update, another collaborator's concurrent change of that line's alignment or block type, or a Delete at its end, is now dropped (before, it landed on the added line); no text is lost.

  Verify: with two clients, A composes at the end of a paragraph while B replaces that paragraph with a quote holding its nodes, changes their text in the same update (a transform that upper-cases a quote's text) and adds a code block with underlined text after it; when A's composition ends, the code block keeps its underline on every client, and the text A composed stays in the quote. Enter, Backspace across lines and a range delete across lines store the same as before.

- **@lexical/y**: Leave a line without a marker as it is when a collaborator edits elsewhere in its container, and keep a caret on it ([#9544](https://github.com/meta/lexical/pull/9544))

  A line without a marker (text typed into a block a collaborator removed)
  that a block node follows was given a marker by any Enter in its container,
  so two clients pressing Enter at once added an empty paragraph, and a caret
  on that line went to the end of the line before. Such a line is now left as
  it is by edits elsewhere, as `y.md` describes, and a caret on it stays on it
  when it does get a marker.

  Verify: with a line without a marker before a table (text typed into a
  block a collaborator removed while another appended a table), a
  collaborator's Enter in a line above adds no empty paragraph, and your next
  character on that line stays on it.

- **@lexical/y**: Warnings that open a document read only, and `YHeadlessError`'s `'read-only'` message, say why and what to do ([#9543](https://github.com/meta/lexical/pull/9543))

  Verify: code that compares the `message` of a `@lexical/y` warning or `YHeadlessError` with a fixed string. Compare a warning's `code` and `data`, or a `YHeadlessError`'s `code` and its `warnings`, instead: they did not change.

- **@lexical/y**: `migrateYState` no longer throws `RangeError: Maximum call stack size exceeded` on a document whose root (or any container) holds more than about 122,000 characters and line markers, and a step that throws is reported as a `YMigrationError` whose `cause` is the error it threw ([#9880](https://github.com/meta/lexical/pull/9880))

  Verify: migrate a layout 1 document with more than 130,000 characters of top-level paragraph text with `migrateYState(state, [step1to2, step2to3, step3to4])`; it migrates to layout 4 and reads the same paragraphs.

- **@lexical/y**: Keep the fields a newer version of a node class added when a client with the older class moves the node, or splits its line, in `@lexical/y` ([#9527](https://github.com/meta/lexical/pull/9527))

  Verify: with an older and a newer version of a node class editing one room, a block, list item or inline node the older client moves, or whose line it splits, keeps the fields only the newer class declares, and a list it moves keeps its own fields. The text inside a moved block still loses the text formats and the text-class or link fields the older client does not know. A flat NodeState with no schema, reset on a node stored as its own Y.Node, stays reset for every client.

- **lexical, @lexical/y**: An edit an app's mutation listener makes is stored once, as the editor shows it ([#9797](https://github.com/meta/lexical/pull/9797))

  A mutation listener that edits the document (in an editor with a DOM root) runs while Lexical still notifies the listeners of the commit that triggered it, and Lexical runs the update it makes at once. Once the editor had committed in a task, the binding made that update commit synchronously, inside that notification: its listeners ran before the rest of the outer commit's, which then wrote an older state over it, so the document stored the edit more times than the editor showed it. The binding no longer forces that commit while Lexical notifies a commit's listeners.

  Verify: in an editor with a DOM root, register a TextNode mutation listener that appends a character to the last line a few times; after remote changes, the editor, a fresh reader of the document and every peer show the same number of characters.

- **@lexical/y**: Keep a tab a tab when it was written right next to a tab a collaborator added with one Tab press and then undid, and keep token or segmented text written right before a collaborator's node of the same kind in its mode when they undo theirs ([#9578](https://github.com/meta/lexical/pull/9578))

  Verify: in a shared document, one person presses Tab right next to a tab another person added with one Tab press; when the other person undoes, the first person's tab is still a tab for everyone (not a tab character in the text before it). A link or format a collaborator removes around a tab at the same time stays removed. A stored line where two people's tabs were shown as one tab now shows both tabs.

- **@lexical/y**: A paste over part of a code line (or another line a transform makes again with the pasted text) no longer writes again a character next to the pasted range that equals the last character pasted, which moved a collaborator's concurrent typing there inside the word, or undid their concurrent delete of that character ([#9585](https://github.com/meta/lexical/pull/9585))

  Verify: in a highlighted code block, paste content with several paragraphs over the end of a comment whose last word before the range ends with the same character as the pasted text, while a collaborator types right after that word: on every client the word stays whole and the typed text follows it.

- **@lexical/y**: Store an edit an app makes, in the update of a remote change's read, from a patched `TextNode.prototype.selectionTransform` (which every text class runs), as one from a text class's own `selectionTransform` is: the binding took the patched method for TextNode's own, which does nothing, and wrote nothing, so the edit showed on that client only until the next read ([#9777](https://github.com/meta/lexical/pull/9777))

  Verify: patch `TextNode.prototype.selectionTransform` to type into the text holding the selection while a collaborator's change is read; every client and a fresh reader show what was typed.

- **@lexical/y**: Keep a format change that commits after a collaborator's undo of that format arrived from spreading the format past the run in `@lexical/y` ([#9720](https://github.com/meta/lexical/pull/9720))

  Verify: on `abcdef`, B bolds `bcde`; at a caret after `c`, A turns bold off and types `X` in a normal `editor.update`, and B's undo of the bold arrives before that update commits. After syncing, no client shows bold on `f`, and every client shows what they show when A's update commits first. (Removing part of a comment the same way shows it too; removing bold with the toolbar does not reproduce it.)

- **@lexical/y**: `quiesce()` called again returns the first call's draft, so a retried handoff keeps unwritten text ([#9792](https://github.com/meta/lexical/pull/9792))

  `YBinding.quiesce()` called again (before or after `dispose()`) returns a copy of the first call's result: the same state and the same draft, `differs` included. When the first call refused the editor's batched update (the binding was already read only, or the record stopped admitting writes during the call), that update was its draft with `differs: true`, but the refusal read the document back into the editor and a second call rebuilt the draft from it, without the unwritten text and with `differs: false`: a retried handoff lost what the user typed. Later calls now recompute nothing; what was written to the document after the first call is not in their state. The draft is the editor state's JSON (what a quarantine record stores), kept as text: every result, the first included, is its own copy, parsed again, so it holds only plain JSON values: a `Date` NodeState value is its ISO string, `NaN` or `Infinity` is `null`, a `Map` or `Set` is `{}`, and an `undefined` array entry is `null`. Before draining, `quiesce()` checks that the state that will become the draft serializes as JSON (the pending update's, or with none pending, the shown one): a failure at that preflight (a `BigInt` NodeState value, a cycle, a node's `exportJSON` that throws) throws a `TypeError` naming the cause, without draining or quiescing. If app code produces a non-serializable state during the drain, the final serialization may throw a `TypeError` after local work has been written and the composition has ended, with nothing cached: fix the state and retry `quiesce()`, and don't assume earlier edit callbacks didn't run. A warning handler that calls `quiesce()` while the first call's warnings are delivered gets the first call's result. The first call now runs in one update guard, so `onStatus` reports `readonly` before that call returns (before, it waited for the binding's next warning flush).

  Verify: `onStatus` reports `readonly` before the first `quiesce()` returns. With a batched edit pending on a read-only binding (or one whose layout record turns newer during the call), call `quiesce()`, then call it again, including from an `onWarn` handler for the refusal's `UNSUPPORTED_EDIT_WARNING`: every result's draft holds the unwritten text with `differs: true`. Mutate one result's state bytes and draft: a later call is unchanged. Call `binding.dispose()` and `quiesce()` again: the same result. Apply a later update to the document: a later call's state still equals the first call's. With a Date NodeState value, the first and a repeated draft hold the same ISO string; with a BigInt one, `quiesce()` throws a `TypeError` and the binding stays as it was. Have an update listener set a BigInt NodeState value during the drain: `quiesce()` throws the drained-state `TypeError`, the pending text is stored and nothing is cached; with serializable state, a retry hands off. Apply another replica's update between two calls: their state bytes are equal. Make a node's `exportJSON` throw: `quiesce()` throws a `TypeError` naming that error and changes nothing. With a BigInt NodeState value shown and a pending update that replaces it with `1`, `quiesce()` hands off.

- **@lexical/y**: Keep a range selection when a collaborator's change shortens, splits or replaces the text node it is in ([#9535](https://github.com/meta/lexical/pull/9535))

  A collaborator's delete before the range (as long as the range or longer),
  a format, comment or link starting at the range's start, a link on a word
  before it, or Enter right after it collapsed the selection to a caret on
  the other client, so the next format or comment command applied to nothing.
  Whether the selection is a caret is now decided on what the editor showed
  before the remote change was read, not after the read changed the nodes the
  range is in. A caret the user collapsed is still never widened into a range.

  Verify: a selection that a remote change touches at its edges keeps the
  same text selected.

- **@lexical/y**: Read back what a local update leaves that the document does not store: an emptied token, segmented, code highlight or subclass text node, and a slot set while read only on a node that cannot hold stored slots, stayed on the editing client only, with no warning ([#9790](https://github.com/meta/lexical/pull/9790))

  Verify: empty a token text node with `setTextContent('')` with the selection elsewhere; the editor removes the node after the write, reports `UNSUPPORTED_EDIT_WARNING` with the new `data.reason` `'unstorable'` (`editYState` returns it too), and every client and a fresh reader agree. Code that handles every `YUnsupportedEditData` reason handles the new one.

- **@lexical/y**: An app's edit in a remote change's read is written with the update's own record of what it moved, as a local update is: a move made there no longer rewrites the lines it passed, so a collaborator's characters in them keep their items (they were deleted and written again as the local client's, which could undo a concurrent edit of theirs); development builds report another client's insertions inside the binding's own write transaction, which is unsupported (`RAW_YJS_WRITE_WARNING`, reason `'remote-in-write'`; remote deletions there, and updates applied inside an app's outer transaction, are not detected) ([#9827](https://github.com/meta/lexical/pull/9827))

  Verify: have a collaborator type in a short line, then, from an app's selection transform in a read of another change, move a longer line past it; the collaborator's character keeps its Yjs item on every client and a fresh reader.

- **@lexical/y**: A remote change read next to content that an update tagged `SKIP_COLLAB_TAG` rearranged (a box moved into a box it held, or out of the one that stores it) no longer drops that content from the editor: the whole document is read again instead, with a warning ([#9557](https://github.com/meta/lexical/pull/9557))

  Verify: with the self-check on, move a container into one it held in an update tagged `SKIP_COLLAB_TAG`, have a collaborator insert a block next to it, and check that the editor still shows every block.

- **@lexical/y**: A remote change read into an editor with a root element runs no node transforms when the text it leaves merges under the caret, so the editor keeps showing what the document stores ([#9779](https://github.com/meta/lexical/pull/9779))

  A read can leave two text nodes side by side that Lexical merges at the end of the update (they differ only in what the binding stores for them), and the caret can be in the second one. The merge moved the caret after the binding had counted the read's selection as notified, so Lexical extended the read's commit with the selection change command and ran every node transform over what the read brought: a code highlight outside a code block, for one, became plain text in that editor only, and stayed so, while every other client and a fresh read of the document showed the code highlight. The read's selection now counts as notified as the merge leaves it.

  Verify: with the code highlighter registered, have a collaborator's change leave the caret in text that Lexical merges, and check that a code highlight outside a code block stays a code highlight and the editor equals a fresh read of its document.

- **@lexical/y**: Keep a read-only bound editor showing the document: what a local update changes while the binding is read only is read again, with an `UNSUPPORTED_EDIT_WARNING` ([#9510](https://github.com/meta/lexical/pull/9510))

  Code that edited a read-only bound editor (the binding writes nothing then)
  left it showing content the document does not hold, and a remote change read
  into it later could misplace blocks or hang the tab. A binding read only for
  good (node types it cannot build, an unsupported configuration, a change it
  cannot store) also made the editor editable for a moment whenever the
  layout record changed, and warned again; it now stays read only.

  Verify: code that calls `editor.update()` while the binding's `status` is
  `'readonly'` sees its change undone after the update (the editor reads what
  it changed again, or, once the document cannot be read, shows what it showed
  before), and `onWarn` receives
  `UNSUPPORTED_EDIT_WARNING` (`reason: 'read-only'`) once, unless the binding went
  read only to keep showing a change it cannot store
  (`UNSUPPORTED_SLOTS_WARNING`). Code that handles every `YWarningCode`
  handles the new one.

- **@lexical/y**: A client that is read only (a newer schema or layout, a node type it does not register) no longer stops showing a collaborator's changes after it refuses a local update that removed stored nodes (a table column's cells), and refuses, reads again and warns about an update an app's listener makes while the binding opens the document ([#9552](https://github.com/meta/lexical/pull/9552))

  Verify: open a document a newer schema wrote, run `$deleteTableColumnAtSelection`, then type in that column's cells from another client and check that the read-only client shows the text.

- **@lexical/y**: A write that fails and is recovered no longer deletes and retypes a collaborator's character that the update merged into a neighbouring text node: the recovery rewrites the same update, now with its record of merged nodes, so the character keeps its item where it is stored (a composition's hold that ended, showing a collaborator's typed character as a node of its own that Lexical then merged, and a fault in that write, deleted the collaborator's character and wrote it anew as the local client's) ([#9819](https://github.com/meta/lexical/pull/9819))

  Verify: compose while a collaborator unbolds the text and types in it, insert new nodes from an app's edit in a remote change's read, and make the write of the update that ends the hold fail once; every client and a fresh reader keep the collaborator's character, the same item, once.

- **@lexical/y**: Place what a remote change brings by the blocks around it, so that a client read only for an unregistered node type shows blocks in their order and a read never moves a node inside itself ([#9510](https://github.com/meta/lexical/pull/9510))

  A client read only because the document holds a node type it does not
  register showed a paragraph added after such a node at the top of the
  editor, and kept showing a line merged away next to one. A remote change
  read into an editor that showed an update the binding did not write (one
  tagged `SKIP_COLLAB_TAG`) could move a node inside itself, as a child or as
  a named slot's value, and the tab hung.

  Verify: on a client read only for a node type it does not register, blocks a
  collaborator adds next to such a node show where a fresh load shows them. A
  read that would place a node inside itself warns with
  `RECOVERED_READ_WARNING` and reads the document again instead.

- **@lexical/y**: Stop throwing when an update makes again the nodes of a line holding an inline node whose `isInline()` reads the node's latest version ([#9625](https://github.com/meta/lexical/pull/9625))

  Verify: removing a line's children and appending new ones made from their JSON, in a bound editor, where the line held an inline decorator or element whose class computes `isInline()` from `getLatest()` (as the playground's `EquationNode` does), writes the new line instead of throwing that the node does not exist in the active editor state.

- **@lexical/y**: Keep the unchanged start and end of a line whose text nodes an update makes again with other text, so a collaborator's concurrent edit there stays where it was made ([#9598](https://github.com/meta/lexical/pull/9598))

  Verify: an update that removes a line's text nodes and makes new ones with one word changed (an agent rewriting a block from its JSON, a highlighter making a line's tokens again) writes that word alone (and a word joined to it through an inline node with no space between). A letter a collaborator types into another word of the line at the same time stays in that word, a character a collaborator deletes there stays deleted, and a collaborator's concurrent replacement of a word the update replaced, or edited between two letters or digits, leaves both words whole; an edit at a word's edge or next to punctuation merges as typed text does.

- **@lexical/y**: Keep every unchanged word of a line whose text nodes an update makes again with several words changed, so a collaborator's concurrent delete between two changed words stays deleted ([#9625](https://github.com/meta/lexical/pull/9625))

  Verify: an update that removes a line's text nodes and makes new ones with two or more words changed (an agent rewriting a block from its JSON) writes only the changed words. A word a collaborator deletes between two of them at the same time stays deleted, and shows once when the collaborator undoes the delete; a letter a collaborator types into an unchanged word between them stays in that word.

- **@lexical/y**: A remote change applied while the editor makes a local update no longer loses that update: it is read right after the update has committed and been written, in a commit of its own ([#9784](https://github.com/meta/lexical/pull/9784))

  A provider that applies a remote change to the document from inside `editor.update()` (a synchronous provider between editors on one page, a test, an app calling `Y.applyUpdate` in an update, a command or a listener that also queues an edit) made the binding read the change inside that update: the read replaced the lines it touched with what the document stored, which did not have the update's edits yet, and the commit took a collaborator's tags, so nothing of the update was written. Text typed in that update was lost, in the editor and in the document. Such a change is now read once the update has committed and been written, in a commit of its own tagged as a collaborator's change, right after it.

  Verify: inside `editor.update()`, type text and apply a remote change to the document (`Y.applyUpdate`); after the update the editor and every client show both, and update listeners see the local commit, then the remote one. A remote change applied in an update that changes nothing, or that throws, now shows a microtask after `editor.update()` returns, not when it returns. While a remote change is not read yet, `binding.getCursor()` takes its positions in a Yjs transaction that changes nothing and emits no `update` (the document's transaction observers see it).

- **@lexical/y**: An edit an app's code makes in the update of a remote change's read is stored, and that update runs no node transforms ([#9788](https://github.com/meta/lexical/pull/9788))

  Lexical goes on in the update the binding reads a remote change in, after the read: it runs the selection's `TextNode#selectionTransform` and the updates queued behind the read. An app's code there that edited the document committed its edit in the read's commit, tagged as a remote change, which the binding does not write: the editor showed the edit, and the document, every peer and a fresh reader did not. The binding now writes what differs from what its read left, as a change of this client's that is not in the undo history (while read only, it reads those nodes again). Where a `selectionTransform` moved the caret or set a selection of its own, Lexical also extended the read's commit with `SELECTION_CHANGE_COMMAND` and ran every node transform over what the read brought, unwritten; the command is now dispatched once the read has committed, in an update of its own, as it already was where the read moved the caret.

  Verify: in an editor with a DOM root, an app's `selectionTransform` that edits another paragraph while a remote change is read; the editor, a fresh reader of the document and every peer show the edit. A `SELECTION_CHANGE_COMMAND` handler that runs because a `selectionTransform` moved the caret or set a selection in a read now runs after the read has committed, in an update of its own whose edits are the user's (in the undo history), and node transforms no longer run over a read's changes then.

- **@lexical/y**: Write a block reorder as a move of the block Lexical moved, so that a collaborator's concurrent typing and caret in a block it passes stay in that block ([#9502](https://github.com/meta/lexical/pull/9502))

  Verify: concurrent edits around a dragged block. The blocks it passes keep a collaborator's typing and caret. Text typed in the moved block itself at the same time is lost or lands at its old position, and undoing the move takes back what collaborators typed in the moved block since (the Moves limit in the collaboration docs); this now holds also when the moved block is larger than the blocks it passes.

- **@lexical/y**: A stored line that a node replacement builds as a class that cannot be stored as a line (a container class replacing a quote stored as a line) opens the document read only with `STORAGE_MISMATCH_WARNING` naming the type built, instead of showing edits to it that were never written ([#9912](https://github.com/meta/lexical/pull/9912))

  Verify: An editor that registers `{replace: X, with, withKlass}` whose `with` returns a class that cannot be stored as a line (`describeStorage`), over a document that stores `X` as a line, now binds it read only (`YCollabStatus` problem `storage-mismatch` with `replacement`), and `editYState` and `readYState` refuse it. This includes a replacement written the classic way (static `getType`, `clone`, `importJSON` and a hand-written `exportJSON`, such as a `CustomParagraphNode` replacing `ParagraphNode`), which is stored as a nested node: over a document that stores paragraphs as lines it now opens read only, where it used to write each line it edited as a nested node (two clients doing so at once wrote the content twice). Replacements stored the same way, and those of a format, a group or a nested node, are unaffected. Migrate the stored content before shipping such a replacement: reseed it from its JSON and bump `schemaVersion`.

- **@lexical/y**: A collaborator's removal of a line that another client composes in no longer comes back: where the removal reached the composing client right after the write ending its composition, and a line followed the removed one, the composing client could read the removed line's text into the line after it and store it again, on every client. ([#9872](https://github.com/meta/lexical/pull/9872))

  Verify: with two clients, A composes in a code line; B joins that line into the paragraph before it and appends a code block after it (in one update or two), then, offline, removes the joined paragraph, and B's removal reaches A right after A's write ending its composition; every client and a fresh reader end with the code block alone.

- **@lexical/y**: A binding disposed and started again writes edits inside a container it had read before (a box's text, a table cell's, a layout column's): they showed in the editor and reached no peer. It also shows collaborators' edits there again, and an unregistered node type that was removed while it was stopped no longer leaves it read only (one still in the document reports `UNKNOWN_NODE_TYPES_WARNING` again and keeps it read only). ([#9810](https://github.com/meta/lexical/pull/9810))

  Verify: call `dispose()` and then `start()` on a binding (or remount `YCollabExtension`'s editor with the same binding), type inside a table cell or another container, and check that a second client shows the edit; restart the second client instead and check the same.

- **@lexical/y**: Open a document read only in a client older than the newest app version that wrote to it: `YCollabExtension`, `YBinding` and the `@lexical/y/headless` config take a required `schemaVersion`, and an older client reports `UNSUPPORTED_SCHEMA_WARNING` ([#9510](https://github.com/meta/lexical/pull/9510))

  Each client records its app's `schemaVersion` in the document with its
  first write there (`lexical-y-schema:<n>` on the root, a record that only
  grows and that undo keeps). A client whose `schemaVersion` is lower than
  the highest recorded opens the document read only, on open or the moment a
  newer client's write arrives, and reports `UNSUPPORTED_SCHEMA_WARNING` with
  `{reason: 'newer', found, supported}`; an older `editYState` or
  `readYState` refuses with a `'read-only'` `YHeadlessError` carrying it.
  Clients of an equal or newer version edit as before, keeping the fields
  they do not declare.

  Verify: building `YCollabExtension` without `schemaVersion` throws with the
  fix in its message; pass your app's schema version (start at 1, and bump it
  whenever a node's stored fields or node types change) there, to `new
  YBinding(editor, doc, {schemaVersion})`, and in every headless config. Code
  that handles every `YWarningCode` handles the new one.

- **@lexical/y**: Show one token or segmented text node again after a format that split its stored run is removed, as every other client shows it ([#9736](https://github.com/meta/lexical/pull/9736))

  Verify: in a shared document, let a comment come back on part of a token or segmented node (an undo of its removal on another client) and remove it again: the client that removed it shows one node, as the other clients and a reload do.

- **@lexical/y**: Place an insertion or a deletion of text set with the caret at the end of the node, past the edit or in a later node at a word edge, as without a caret ([#9657](https://github.com/meta/lexical/pull/9657))

  Verify: `node.setTextContent('t1z t3z'); node.selectEnd();` on a node holding `t1z t2z t3z`, while a collaborator deletes `t2z`, shows `t1z t3z` on every client (not `t1z 3z`), and a word the collaborator types after `t2z` stays a word of its own.

- **@lexical/y**: Keep every unchanged word between two changes of text set with `setTextContent`, so a word a collaborator deletes there at the same time stays deleted ([#9667](https://github.com/meta/lexical/pull/9667))

  Verify: a line `t1z t2z t3z t4z t5z t6z t7z` set with `setTextContent` to `t1z n9z t3z t4z t5z t6z n8z` while a collaborator deletes `t5z` shows `t1z n9z t3z t4z t6z n8z` on every client (not `t5z` back), and after the collaborator's undo `t5z` once.

- **@lexical/y**: Place an insertion or a deletion found in text set without a caret at a word edge, so a collaborator's concurrent edit of the same word does not take a letter of the next one ([#9641](https://github.com/meta/lexical/pull/9641))

  Verify: `setTextContent` (or a node's text set whole) that deletes or inserts whole words, with no caret in the node, while a collaborator deletes or edits the same words: `t1z t2z t3z` set to `t1z t3z` while a collaborator deletes `t2z` shows `t1z t3z` on every client, not `t1z 3z`.

- **@lexical/y**: Write what a held line's transforms make once the hold ends, where it stays in that line: where a collaborator changed the block type of a line (or joined it into the line before it) while another client composed in it with an input method, the binding ran the line's transforms again once the line was read as stored, but wrote only what agreed with the update that ended the composition, so a code block a collaborator made stayed untokenized where only the composing client highlights, and an app's transform for headings (bold) did not apply to a line a collaborator made a heading. Now what those transforms make in that line, in place (how its characters are typed, not its text), is written as the composer's own edit, in the composer's undo step; where they would restructure the document, change or move the line's text (move a text node past another, even of equal text), change another block, remove a decorator or a link, or leave a text format no reader shows, nothing is written and the line stays as stored. ([#9889](https://github.com/meta/lexical/pull/9889))

  Where the transforms run again both change the line's text and re-type it (an app's transform that upper-cases text in a heading, beside a hashtag), nothing of the line is written, so a hashtag that was written there before is no longer written.

  Verify: with two clients, A composes a hashtag in a paragraph while B makes it a code block, and only A runs a code highlighter; when A's composition ends, every client shows the line as A's highlighter's tokens (before, as plain text). A composition that ends with no collaborator's change in its line stores the same as before.

- **@lexical/y**: An edit made while a remote change is still unread (an app's mutation listener's, with a provider applying the change inside a local update) is stored where the editor shows it when the local and remote changes deleted overlapping text: it could be stored past the end of the line, as a paragraph the editor did not show. `$resolveCursor` also resolves a position past such text where the editor shows it (it could be one character early). While a remote change is unread, `$resolveCursor` resolves in a Yjs transaction that changes nothing (the document's transaction observers see it), as `getCursor` already takes positions. ([#9826](https://github.com/meta/lexical/pull/9826))

  Verify: give an editor with a DOM root a `TextNode` mutation listener that appends to the last line; offline, delete part of that line on a peer, and delete an overlapping range locally in an update that applies the peer's change (origin `'provider'`); after syncing, the editor, a fresh read of its document and the peer show the same text, with no extra paragraph.

- **@lexical/y**: Store text written beside an inline element the editor does not show (a comment whose text peers deleted concurrently, or whose text has not arrived yet) where the editor shows it: text set on a node next to it landed on the element's other side, and text typed or deleted next to it could be stored one position off ([#9852](https://github.com/meta/lexical/pull/9852))

  Verify: with a comment whose text two collaborators delete at the same time (each half), or whose text has not arrived yet, set the text of the text node right after it (as a composition does), type into it or delete from it, and change its format; every client and a fresh reader show the text and the format where the editing client shows them.

- **@lexical/y**: Stop a format, comment or link from spreading to the end of the document in `@lexical/y` when a collaborator edits inside it while it is undone or its end is deleted ([#9505](https://github.com/meta/lexical/pull/9505))

  Verify: undo a format, a comment or a link, or delete the text at its end, while a collaborator types, pastes or changes a format inside it; on every client, no text past it gets the value.

- **@lexical/y**: One redo restores what an undo removed, also when reading the undo made the editor write again (as can happen while the user composes and a collaborator's change to the composed text is held): that write was a step of its own on the redo stack, so one redo redid only it, and the undone change could be lost ([#9817](https://github.com/meta/lexical/pull/9817))

  Verify: while composing in a text node a collaborator changed (bold removed and a character typed), split the text, type a new character, undo, redo and end the composition; every client shows the character. Undo and redo stacks grow by one step per undo or redo.

- **@lexical/y**: Write a local update still waiting for its commit when a remote change arrives in the same task on the document it was made on, so its edits no longer land at shifted offsets or undo the remote change ([#9523](https://github.com/meta/lexical/pull/9523))

  Verify: with a provider that applies a remote change in the same task as local updates made without `discrete: true` (a server, a test harness that delivers synchronously), the local edits land where they were made, the remote change is kept, and the selection stays where the local updates left it.

- **@lexical/y**: A write made inside an app's transaction that leaves the layout record newer than the binding reads, missing, malformed or (new) older than `MIN_LAYOUT` is no longer stored: an editor update, the binding's undo and redo (queued ones included, and those through `binding.undoManager`), initialization, the recovery of a failed write and pin writes check the record as it is when they write, inside their own transaction (after any `beforeTransaction` listener of the app, which may change it), instead of the status the binding last read; a schema record that a `beforeTransaction` listener makes newer or malformed at a write's start refuses it the same way (main stored such a write) ([#9766](https://github.com/meta/lexical/pull/9766))

  The same refusal applies when the record changes in the transaction for another reason, such as a remote layout change a provider applies while the editor is updating; its `UNSUPPORTED_EDIT_WARNING` message says so instead of naming an app's transaction. Such a refusal is reported with its own reason, `{reason: 'refused-at-write', record: 'layout' | 'schema'}`, not `'read-only'`: the binding may stay active afterwards (when the record is put back), and `'read-only'` keeps meaning an edit refused because the binding is read only.

  Verify: inside `doc.transact`, delete the root's `lexical-y:<n>` records (or add a newer one) and append a paragraph through the editor, or call `binding.undo()`: nothing is stored, and once the transaction ends the binding is read only with `UNSUPPORTED_LAYOUT_WARNING`, as before. Previously the write was stored first. To see the reason, restore the record around the attempted write inside the same transaction (add a newer `lexical-y:<n>`, append through the editor, delete it): the binding reports `UNSUPPORTED_EDIT_WARNING` `{reason: 'refused-at-write', record: 'layout'}` and stays active.

- **@lexical/y**: Refuse a Yjs that lacks the internals `@lexical/y` uses, or a document from a second copy of Yjs, with a typed `YUnsupportedYjsError` before anything is written ([#9607](https://github.com/meta/lexical/pull/9607))

  `@lexical/y` supports exactly one `@y/y` version, its exact peer dependency,
  now also exported as `SUPPORTED_YJS_VERSION`. The exact version is enforced
  by that peer dependency: `@y/y` exposes no version at run time. Package
  managers only warn about an unmet peer dependency (pnpm by default, npm
  with `--legacy-peer-deps`), so an app could still run another `@y/y` and
  misbehave without an error. `createYDoc`, `YBinding` (and so
  `YCollabExtension`) and the headless helpers now check, once per app, that
  the `@y/y` they loaded provides the exports, fields and events the binding
  uses, and that the document comes from that same copy. Otherwise they throw a
  `YUnsupportedYjsError` (`code: UNSUPPORTED_YJS_ERROR`) with
  `data: {supported, found, reason}`, where `reason` is `'changed-internals'`
  or `'other-copy'`. A `@y/y` older than `14.0.0-rc.25` fails earlier, at
  build or load, with a missing `Node` export; `rc.25` to `rc.28` provide
  everything the binding uses and pass the check, so pin the named version.

  Verify: with `@y/y@14.0.0-rc.29` installed once (`npm ls @y/y`), nothing
  changes.

- **@lexical/yjs**: Collaboration v2: a block or text that equals another (table rows or list items with the same content, a text node made again with the same text) no longer leaves an editor showing content in the wrong place, or failing with "Lexical node does not exist", after a collaborator's later edit ([#9584](https://github.com/meta/lexical/pull/9584))

  Verify: with the v2 binding, two or three collaborators insert table rows and columns at the same time in a table whose rows are empty or equal, or edit list items with equal text; once every change is delivered, each editor shows the same document as a fresh reader of it, with no row left without cells.

- **@lexical/list**: Stop writing `value` on every list item, which made Enter near the top of a long list quadratic in Chromium ([#9958](https://github.com/meta/lexical/pull/9958))

  Verify: numbered lists show the same numbers as before (including lists with a `start`, nested lists and the item after them), bullet and check items carry no `value` attribute, and copied or exported HTML still writes `value` on every item, in the same place as before.

  Live list items in the editor no longer carry `value` where the browser's own count shows their number: reading `li.value` from the editor's DOM gives `0` for them, and `li[value]` or `attr(value)` CSS no longer matches. Read the number with `ListItemNode.getValue()`, or from `exportDOM`. Because the browser counts the items it draws, an item hidden with `display: none` (or a list drawn `reversed`) shifts the numbers after it.

- **@lexical/mark**: Text an input method composes over a selection gets the `MarkStateExtension` ids all of the replaced text had, also where the composition writes past the end of a marked run, as text typed over a selection already did ([#9540](https://github.com/meta/lexical/pull/9540))

  Verify: select the commented end of a word and retype it with an input method (or let one autocorrect it into a longer word): every new letter keeps the comment.

- **@lexical/mark**: `MarkStateExtension` keeps the comment ids of text that a block type or list change moves into another block ([#9503](https://github.com/meta/lexical/pull/9503))

  Turning a list item into a paragraph, quote, heading or code block (`$setBlocksType`), or a paragraph into a list item that joins the list above it (`$insertList`), no longer removes comment ids from its text or gives it the ids of a neighbouring item, also when text is typed in the same update.

  Verify: convert commented text between block types and lists, with the caret in it, and check that every character keeps its comment ids. A TextNode that code moves (rather than creates) into the middle of a marked run now keeps exactly its own ids instead of taking the run's.

- **@lexical/markdown, @lexical/mdast**: A code block imported from Markdown holds a `LineBreakNode` per line and a `TabNode` per tab, as one typed or pasted in the editor does, instead of one `TextNode` with `"\n"` in its text ([#9911](https://github.com/meta/lexical/pull/9911))

  Verify: A code block imported with `$convertFromMarkdownString` (`@lexical/markdown` or `@lexical/mdast`) has the same text content and exports the same Markdown as before, but its children are now `TextNode`, `LineBreakNode` and `TabNode` siblings, so its serialized JSON differs, its HTML export has a `<br>` per line where it had a line feed inside one `<span>`, and a `"\r"` directly before a line feed is dropped. Code that read the whole block from `codeNode.getFirstChild().getTextContent()` should read `codeNode.getTextContent()`. Editor states serialized by earlier versions load unchanged, with their single text node. An editor with a code highlighter (`@lexical/code-prism`, `@lexical/code-shiki`) already replaced that node with these on import, and is unaffected.

- **lexical, @lexical/markdown, @lexical/selection**: Markdown export keeps format markers balanced around a space whose formats differ from the text beside it ([#9420](https://github.com/meta/lexical/pull/9420))

  Closing markers such as `**`, `*` or `~~` were dropped, repeated or placed after the space, so `**_a_ [b](u)**` exported as `***a* [**b**](u)`. `$convertSelectionToMarkdownString` also closes every marker when the selection ends inside formatted text. Empty inline code, such as inline code a selection only touches, is left out. Export stays linear in the length of a run of formatted spaces, and `$convertSelectionToMarkdownString` no longer works out the selection's nodes or range again for every node it exports. `LexicalNode.isSelected`, asked repeatedly of a selection that caches its nodes, looks the node up in a cached set of their keys instead of scanning them each time. `$sliceSelectedTextNodeContent` returns a node that no text point is in without working out the selection.

  Verify: Markdown export, including of selections, of text where a space carries different formatting than the words around it.

- **@lexical/markdown**: Markdown export escapes a literal bracket only where it would otherwise start a link, an image, a link reference definition or a check list item, so text such as `[1]`, `done [x]` or `array[0]` exports as typed again ([#9600](https://github.com/meta/lexical/pull/9600))

  Since v0.53.0 every literal `[` and `]` exported as `&#91;` and `&#93;`. Outside a link, a `]` is now escaped only when it is followed by `(`, when it closes a label followed by `:`, or when it closes a `[ ]`, `[x]` or `[]` followed by whitespace, where that label or marker starts a line or follows a block marker such as `- `, `1. ` or `> `. A `[` is escaped only when the label it starts would close at a `]` inside inline code followed by `:`. Import now starts a link at the `[` that really opens its text, and never reads a link whose brackets or parentheses fall inside a code span, so formatting, code spans and earlier brackets before a link on the same line import as they do elsewhere (`[1] **bold** [link](url)` keeps its bold). The text on either side of the bracket is read the way it is exported: across text nodes and inline elements such as comment marks, with links that are not written as `[text](url)` (autolinks, or every link when `LINK` is not among the transformers) read as their text, and a bracket next to a decorator, or next to a node a text match transformer writes in its own syntax, is escaped. Inside link text, matched brackets stay as typed and only unmatched brackets, or a pair followed by `(`, are escaped. Markdown written by v0.53.0 still imports unchanged.

  Verify: Markdown export snapshots of text containing `[` or `]`, and that such text imports again with its formatting and links. Export now also calls each text match transformer's `export` with placeholder callbacks to learn whether it writes a node in its own syntax, so a transformer that keeps state across `export` calls (numbering links, say) should keep `export` free of side effects.

- **@lexical/markdown**: Markdown export escapes a literal `<` or `&` only where it would start markup or a character reference ([#9770](https://github.com/meta/lexical/pull/9770))

  A literal `<` is written as `&#60;` only where a CommonMark reader would otherwise start a tag, a closing tag, a comment, a declaration, a processing instruction, CDATA or an autolink (a letter, `/`, `!` or `?` after it, or an email address up to `>`), and a literal `&` as `&#38;` only where it would start a numeric character reference. Text such as `<3`, `1<2`, `x <- y`, `a <= b` and `Tom &` now exports as typed instead of as `&#60;3` or `Tom &#38;`. Both rules still read on into the text exported after a text node.

  Verify: Markdown export snapshots of text containing `<` or `&`, and any caller that shows or sends the export as plain text rather than through a Markdown reader.

- **@lexical/markdown**: A `QuoteNode` with the `shadowRoot` state exports to Markdown with each of its blocks behind `> `, a blank quote line between two, instead of their inline content run together on one line ([#9913](https://github.com/meta/lexical/pull/9913))

  Verify: `$convertToMarkdownString` of a shadow root quote holding paragraphs `one` and `two` now writes `> one\n> \n> two`, where it wrote `> onetwo`; a list or a heading in it is written as one. A `QuoteNode` without the state exports as before.

  Also, with `shouldMergeAdjacentLines`, `normalizeMarkdown` keeps a bare `>` line inside a quote as a blank quote line instead of merging a `>` into the line before: `> a\n>\n> b` now imports as `quote("a" "\n" "\n" "b")` where it read `quote("a >" "\n" "b")`. A bare `>` outside a quote merges as before.

- **@lexical/markdown**: The markdown shortcuts look the text node up again by its key when their update runs, and skip the shortcut when the editor no longer has that node (the editor read the document again first, as a collaboration binding does when it rebuilds the editor state), where they reported "Lexical node does not exist in active editor state" ([#9868](https://github.com/meta/lexical/pull/9868))

  Verify: with the markdown shortcuts registered, set a new editor state parsed from the current one in an update listener that runs ahead of theirs, right after a keystroke that completes a shortcut (`# `, say); no error is reported, that keystroke's shortcut is skipped, and typing it again in the node the editor read again transforms as before.

- **@lexical/markdown**: Export an inline code span made only of spaces without padding, so it no longer gains two spaces when the Markdown is imported again ([#9488](https://github.com/meta/lexical/pull/9488))

  Verify: Markdown export of inline code whose text is only spaces, such as `` ` ` ``.

- **@lexical/markdown**: Follow CommonMark's Unicode punctuation and whitespace when deciding whether `*`, `_`, `~~` and `==` markers open or close formatting ([#9430](https://github.com/meta/lexical/pull/9430))

  Markdown import and the typing shortcuts now count every character in the Unicode punctuation (P) and symbol (S) categories as punctuation, so an en dash, a curly quote, a currency sign or a symbol such as ✓ or 😀 next to a marker no longer reads as a letter, and `See –**[here](https://example.com)**` imports as a bold link. On import, the backslash, which was missing from its ASCII list, counts too. Whitespace is the Zs category plus tab, line feed, vertical tab, form feed and carriage return, as common CommonMark readers read it, so U+2028, U+2029 and U+FEFF no longer count as whitespace beside a marker, on import or for the typing shortcuts.

  Import also applies emphasis that closes before a later code span ahead of that span, as in `` **a.**&#120;**`c`** ``, so its markers no longer split apart and stay as literal text. A link or other text match that ends before a code span is applied ahead of it, so `[a](b) and [`c`](d)` keeps both links, and one no longer takes part of any code span in the text, not only the first. A delimiter run that an earlier match cuts through now reads as it did in the whole text instead of as one at the edge of a line, so `*)**a*` keeps its literal asterisks. An escaped backtick right before more backticks no longer keeps the rest of that run from opening a code span, so ```x\``bb`x``` imports with code `bb`, as CommonMark reads it. Long lines import faster, since their code spans, emphasis, links and the matches of other text-match transformers whose patterns do not look behind are found once per line rather than again after each match.

  Export of formatting that starts or ends with punctuation right beside a letter, such as plain `foo` then bold `“bar”`, now writes that letter as a numeric character reference (`fo&#111;**“bar”**&#98;az`), so that the formatting survives a round trip through a CommonMark reader. Those references are chosen so that micromark-based readers such as `@lexical/mdast`, which read an emoji or another character outside the Basic Multilingual Plane as a letter, format it the same way, so plain `😀` then bold `“b”` exports as `&#128512;**“b”**`. Characters that are neither punctuation nor whitespace count as letters here, including the variation selector that ends an emoji such as ❤️. A raw backslash that ends text right before a marker or such a reference (text exported with `shouldPreserveNewLines`, or decorator text) now goes out as `&#92;`, so that it does not escape it. With `shouldPreserveNewLines`, backslashes right before a `*`, `_`, `` ` `` or `~` of the text are escaped too, so that they no longer cancel that character's escape. A bare URL, `www.` host or email that GFM readers would link, and that would hold such a reference or take in the markers or code span after it, now has a character of its prefix written as a reference too, so that no reader links it and the formatting and text come through: bold `www.x.co` then `a` exports as `**www&#46;x.co**a`, and plain `see https://x.com/a` then bold `“x”` as `see https&#58;//x.com/&#97;**“x”**`, where a GFM reader used to take the markers into the link. `@lexical/mdast` still links the decoded text.

  Verify: Markdown with a marker between a letter and Unicode punctuation, such as `**“bar”**baz`, now imports with literal asterisks, as CommonMark readers show it, where it used to import as bold; beside CJK characters, as in `**你好。**世界`, it does so only with the `'strict-commonmark'` punctuation mode, since the default CJK-friendly import reads it as bold. The same goes for formatting that starts or ends with an escaped ASCII character right beside a letter, such as `a**\_x**`, since the backslash is punctuation. Lexical exported these shapes for such formatting before, so check stored Markdown that has them. Exported Markdown for such formatting, and for formatting beside a bare URL, now holds the character references described above, so check export snapshots too.

- **@lexical/mdast**: With `exportPunctuation: 'cjk-friendly'` and the GFM extensions, export writes a character beside formatting as typed beside a link's `[` and beside `-`, `.` and `+`, where it wrote a character reference ([#9950](https://github.com/meta/lexical/pull/9950))

  Verify: CJK-friendly export snapshots of GFM Markdown with formatting beside a link's `[` or beside `-`, `.` or `+`, such as `**"다르게"**다.` (formerly `**"다르게"**&#xB2E4;.`), `[世**。**](u)` (formerly `[&#x4E16;**。**](u)`) or `-世**!**` (formerly `-&#x4E16;**!**`). Readers that follow the CJK-friendly amendment read both forms alike.

- **@lexical/mdast**: With `exportPunctuation: 'cjk-friendly'`, a CJK character beside a run with U+0000 at its edge goes out as typed where it would beside a run with other punctuation at its edge, not as a character reference (`**\0**世` and `世**\0**`, formerly `**\0**&#x4E16;` and `&#x4E16;**\0**`) ([#9947](https://github.com/meta/lexical/pull/9947))

  Verify: CJK-friendly export snapshots of formatting with U+0000 at its edge beside a CJK character, which may no longer hold that character's reference.

- **@lexical/mdast**: Write the character references that cmark-gfm (GitHub) needs beside emphasis and strikethrough in a strict Markdown export ([#9983](https://github.com/meta/lexical/pull/9983))

  Verify: With the default `exportPunctuation: 'strict-commonmark'`, strikethrough `a` followed by italic code `b` should export as ``~~&#x61;~~*`b`*`` (before, ``~~a~~*`b`*``, which GitHub renders with literal asterisks, as cmark-gfm reads the `a` beyond the `~~` run), and `©` followed by `_a_` written by an export rule should export as `&#xA9;_a_` (before, `©_a_`, which GitHub renders with literal underscores, as cmark-gfm reads `©` as a letter). Both read back as the same texts and formats. Export `'cjk-friendly'` is unchanged.

- **@lexical/mdast**: Preserve edits to imported autolink literals when exporting Markdown ([#9669](https://github.com/meta/lexical/pull/9669))

  Verify: Import a bare URL with `MdastAutolinkLiteralExtension`, change its destination, label or text formatting, then export and reimport it. The edits should survive. Unchanged bare URLs and email addresses should keep their original syntax. Also check that `**https://a.example**` exports as `[**https://a.example**](https://a.example)`, literal-styled links loaded from JSON without `MdastAutolinkLiteralExtension` export as `<https://a.example>`, and copying `https://one.ex` from `https://one.example` exports as `[https://one.ex](https://one.example)`.

- **@lexical/mdast**: Update `mdast-util-gfm-autolink-literal` to 2.1.2, and with `MdastGfmExtension` or `MdastAutolinkLiteralExtension`, link a `www.` or `http(s)://` URL only where micromark finds one in the Markdown as written, as GitHub does in comments, so a URL typed as text reads back as text ([#9990](https://github.com/meta/lexical/pull/9990))

  Verify: Text `https://x.com` exports as `https\://x.com` and `www.x.com` as `www\.x.com`, as before, and both now read back as text (before, as links). Text `HTTPS://x.com` now exports as `HTTPS\://x.com` in both punctuation modes, since 2.1.2 also escapes `:` after an uppercase `P` or `S`, and reads back as text (before, it exported bare and read back as a link). On import, a URL that an escape or a character reference writes (`&#x77;ww.x.com`, `www&#46;`) now stays text, and so does a `www.` URL right after `.`, `!`, `"` or a code span (`see .www.x.com`, `wow!www.x.com`, `"www.x.com"`), as in GitHub comments (before, the URL linked). A URL that GitHub links but micromark does not find in the source now imports as text too, such as one with a `.` after it (`www._x.com. next`, where GitHub links `www._x.com`) or a `_` after a non-ASCII letter in its domain (`www.café_bar.com`). URLs that micromark finds in the Markdown as written still link, with the characters as written, such as `https://x\.com`. Emails still link where GitHub finds them in the decoded text, so one whose `@` is escaped or written as a reference (`a\@b.co`, `a&#64;b.co`) links, as on GitHub, but a reference before an unescaped `@` still cuts an email short, as before (`a&#98;c@d.co` links `c@d.co`, where GitHub links `abc@d.co`); `mailto:a\@b.co` now links whole (before, only `a@b.co`), and plain `mailto:a@b.co` still links only `a@b.co` (GitHub links it whole). An email inside a URL that stays text links, as on GitHub: `https\://x.com/a@b.co` links `a@b.co`, and `www\.x\@b.co`, the export of text `www.x@b.co`, links as an email. A URL in text that another mdast transform adds before the GFM transform runs no longer links. With `exportPunctuation: 'strict-commonmark'`, Markdown `FTP://a.co/　©_a_` (U+3000 before `©`) imports and exports as `FTP\://a.co/　&#xA9;_a_` (before, unchanged, which cmark-gfm read as one link). The export rule that escaped the `.` of `www.` before any character now comes from the library, with the same output for `www.`. A `.` after a single `w` is no longer escaped: text `new.file` exported as `new\.file` and now exports as `new.file`, which reads back the same. After a code span, a bare literal that follows the first one in the paragraph now exports as `[text](url)` too, because the first one no longer reads back as a link; both read back the same.

- **@lexical/mdast**: Keep a symbol-keyed property that an export rule adds to formatted text ([#9972](https://github.com/meta/lexical/pull/9972))

  Verify: With an export rule for `TextNode` that adds a symbol-keyed property to the `strong` node `context.next()` returns, `$convertToMdast()` should keep that property on the `strong` node (before, the node was built again without it). Such a node is now written on its own, as one with a `data` property already was: bold `ab` carrying the property, followed by bold italic `cd`, exports as `**ab*****cd***` instead of `**ab*cd***`, and both read back as the same text and formats.

- **@lexical/mdast**: Keep a line that starts with four spaces as typed when Enter is pressed at its end, instead of replacing it with an empty code block ([#9741](https://github.com/meta/lexical/pull/9741))

  Verify: with `MdastShortcutsExtension`, type four spaces and a few words, then press Enter; the words stay. A ```` ```js ```` line followed by Enter still starts a code block.

- **@lexical/mdast**: Export an imported autolink literal in resource or autolink form when what is written beside it would change how it reads back ([#9965](https://github.com/meta/lexical/pull/9965))

  Verify: Import `www.example.com` with `MdastAutolinkLiteralExtension`, add bold `y` right after it, and export: it should be `[www.example.com](http://www.example.com)**y**`, which reimports as the same link followed by bold `y` (before, `www.example.com**y**` reimported as a link to `http://www.example.com**y`). The same applies to a letter, code or punctuation the link would run into, and to a letter right before it. Unedited `www.example.com_` should export as `[www.example.com](http://www.example.com)\_` and reimport without a backslash in the link. Literals that read back unchanged, such as `see www.example.com, then` or `(www.example.com)`, should keep their bare form.

  Only the literals from the first one that would read back differently are written in another form; the ones before it keep their bare form, except one that only GFM's transform would link where it is, which is written in another form on its own. GFM starts a `www.` literal only at the start of a line or after whitespace, `*`, `_`, `~`, `(`, `[` or `]`, so typing `.` or `!` right before such a link changes how it is written. If the paragraph, heading or table cell still would not read back as written, every literal in it is. To check them, a paragraph, heading or table cell with such a literal is written again, once or twice, so contributed `toMarkdownExtensions` handlers for its inline content run again each time, and a contributed `root` handler runs inside the package's own, with the state as `this`.

- **@lexical/mdast**: A block shortcut no longer strips the lines after its marker when the text before the caret holds a newline ([#9776](https://github.com/meta/lexical/pull/9776))

  A text node can hold a newline when app code inserts text that contains one (for example `selection.insertText('---\nnotes')`). A space or Enter typed at the end of such a node scanned its whole text as one line: a marker on the first line (`---`, `***`, `___`, `#`, `-`, `1.`, `>` or an empty code fence) was taken as the marker of all of it, so the paragraph became a horizontal rule, an empty heading, list item or quote, and the lines after the marker were deleted. A block marker is now recognized only within one line, so such text stays as it is. Typing a marker on its own line (also after blank lines in the same text node), and Enter with content in a later text node, are unchanged.

  Verify: in an editor with `MdastShortcutsExtension`, insert `---\nnotes` with `selection.insertText`, press Enter, and check that the paragraph still holds `notes`.

- **@lexical/mdast**: `MdastTableExtension` gives a table cell added in the editor (an inserted row, or a cell split from a merged cell) its column's GFM alignment ([#9485](https://github.com/meta/lexical/pull/9485))

  Verify: rows inserted into, and cells unmerged in, tables whose columns are aligned in Markdown. A table that is imported, loaded from a saved editor state, or pasted outside a table keeps the formats it comes with. When a table is pasted into an existing table, the rows the paste adds take their column's alignment, while the pasted cells that land on existing rows keep the formats they come with.

- **@lexical/list, @lexical/mdast**: Keep GFM task items in bullet and number lists in `@lexical/mdast`, using the new `$getTaskListItemChecked` and `$setTaskListItemChecked` from `@lexical/list` ([#9475](https://github.com/meta/lexical/pull/9475))

  Verify: Markdown that mixes plain and task items in one list now imports as a bullet list whose task items have checkboxes, not as a check list; ordered task lists keep their checkboxes and are written with `.`.

- **@lexical/mdast**: Type `---`, `***` or `___` on its own line, then Space or Enter, to insert a horizontal rule with `MdastShortcutsExtension` ([#9484](https://github.com/meta/lexical/pull/9484))

  Verify: with `MdastHorizontalRuleExtension` (part of `MdastCommonMarkExtension`), a line that is only `---`, `***` or `___` becomes a horizontal rule on Space or Enter, with the caret on a new line below; a line with text after the marker, or in a table cell, stays text.

- **@lexical/mdast**: Join touching strikethrough from export rules and inline decorators when exporting Markdown ([#9983](https://github.com/meta/lexical/pull/9983))

  Verify: With an export rule for `TextNode` that adds `data` to each `delete` node `context.next()` returns, strikethrough `a` followed by strikethrough bold `b` should export as `~~a**b**~~` and read back as the same texts and formats (before, `~~a~~~~**b**~~`, which reads back as one strikethrough of `a~~~~` and bold `b`). `$convertToMdast()` still returns two `delete` nodes, and a `delete` handler of your own still gets both.

- **@lexical/mdast**: Typing the closing `__` of a run around one word of ASCII letters, digits and underscores, such as `__init__` or `__main__`, leaves it as typed instead of turning it into a bold word ([#9921](https://github.com/meta/lexical/pull/9921))

  Verify: with `MdastShortcutsExtension`, type `the __init__ file`; the underscores stay. `**init**`, `__two words__` and `_init_` still convert, and Markdown import is unchanged. Only the construct that closes at the caret is checked, so a name inside another construct, such as `*the __init__*`, still loses its underscores when the outer delimiter is typed, as before.

- **@lexical/mdast**: A typed `*`, `**` or `~~` that closes a run opened in the middle of a word no longer converts it, so `2*3*4` and `x*y*z` stay as typed ([#9920](https://github.com/meta/lexical/pull/9920))

  Verify: with `MdastShortcutsExtension`, type `2*3*4`; the asterisks stay. `a *b*`, `(*b*` and `中文*强调*` still convert as before, and Markdown import is unchanged.

- **@lexical/mdast**: With `MdastGfmExtension` or `MdastAutolinkLiteralExtension`, export escapes the `.` of `www.` in text whatever follows it, so the characters after it are read back as typed ([#9956](https://github.com/meta/lexical/pull/9956))

  This holds also where an inline element with no export rule, such as a `MarkNode`, splits the `www`, because text that such an element splits is escaped as one text in general. So `1` before a mark of `. x` is written as `1\. x` instead of starting an ordered list.

  Verify: export snapshots of text with `www.` before the marker of a format or a link, before a non-ASCII character beside formatting, or before punctuation that the export escapes, such as `www\.**x**` (formerly `www.**x**`), `www\.&#x4E16;**!**` (formerly `www.&#x4E16;**!**`, which was read back as a link to `http://www.&#x4E16`, then `;` and `!`) or `www\.\*x` (formerly `www.\*x`). Plain `www.example.com` was written as `www\.example.com` already. A custom `text` handler in `toMarkdownExtensions` now receives adjacent texts that have nothing set but their value as one text, such as plain text that an inline element with no export rule splits, or a text that an export rule returns beside other text, so check its output for such text.

- **lexical**: The reconciler no longer throws `DOMSlot.insertChild: before is not in element` when an update creates an element whose children include a node moved out of the same parent, right where that node was ([#9757](https://github.com/meta/lexical/pull/9757))

  The reconciler reuses the DOM of a node moved to another parent. A new element is built with its children before it is inserted, so when one of those children was the sibling it was to be inserted before, that sibling was already inside the new element. The reconciler now inserts it where the sibling stood. Lexical reported the error and re-rendered the editor. Collaboration reads such updates (a collaborator joining a nested list item into the previous one keeps the keys of the moved text and links), and there the re-render could fail as well, after which the editor no longer followed its document.

  Verify: in an editor with a DOM, in one update move the inline nodes of a paragraph so that a new link takes in the node it was created in front of (for example `x`, a line break, `y`, a link, `w` becomes `x`, the link, a new link holding `w`, the line break), and check that nothing throws and the DOM matches a fresh render.

- **lexical**: A node removed in the same update in which the reconciler builds its parent's DOM anew no longer stays in the editor's DOM map, and its mutation listeners now receive `destroyed` ([#9773](https://github.com/meta/lexical/pull/9773))

  When an element's `updateDOM` returns true, the reconciler builds the element and every child under it anew instead of comparing them with their previous children; the same happens to a node moved into a parent's only-child position out of the subtree of the child it replaces. A child (or a slot value) removed from such a node in that update kept its entry in the editor's DOM map (holding a detached DOM element for as long as the editor lived, one more on every such update) and its mutation listeners never received `destroyed`. The reconciler now destroys the previous children and slot values of a node it builds anew that left the editor state. Removed children are destroyed; nodes that stay are not: a child kept under a rebuilt parent gets a new element and reports `created`, as before, and a node or slot value moved elsewhere (including a slot value moved to another host in the same update) keeps its DOM, except a node that takes a parent's only-child position, which is built anew and reports `created`, as before. Slot containers are handled as before.

  Verify: in an editor with a DOM and a mutation listener, in one update change a list's type (bullet to number) and remove one of its items; the listener receives `destroyed` for the item and `editor.getElementByKey` returns `null` for it.

- **@lexical/rich-text**: Typing after a selected block decorator inserts text immediately after it, including in Firefox and WebKit ([#9845](https://github.com/meta/lexical/pull/9845))

  Verify: Select a horizontal rule by clicking it or arrowing onto it, then type, including an Option-generated character on macOS or an AltGraph character. Text should appear immediately after it, reusing an empty following paragraph or heading or inserting a paragraph before existing text. Cancelled key events, modifier shortcuts, and keyboard input in embedded controls and nested editors should retain their normal behavior.

- **@lexical/markdown**: Round-trip link titles and destinations through Markdown export and import, so the link and the text after it read back intact ([#9464](https://github.com/meta/lexical/pull/9464))

  Verify: Markdown export of links whose title contains a line ending (now `&#10;` or `&#13;`), whose title or URL contains a backtick (now `` \` ``), or whose URL contains an ASCII control character (now written between `<` and `>`). Markdown import of links whose title ends in a backslash: as in CommonMark, a title whose closing delimiter is itself escaped, such as `"C:\"`, no longer closes, so that link now imports as plain text, and an unescaped carriage return in a `<...>` destination no longer reads as a link. A backslash before U+2028 or U+2029 no longer stops a parenthesized title or a `<...>` destination from matching.

- **@lexical/selection**: `$setBlocksType` puts its new block in an empty declared block container whichever end of the selection is in it, so a backward range ending in the container no longer leaves it empty ([#9616](https://github.com/meta/lexical/pull/9616))

  Verify: with `NodeStructureExtension`, select backward from a following paragraph into an empty `children: 'block'` container and convert to a heading: the container holds an empty heading, and the selection still spans from the paragraph into it.

- **@lexical/selection**: `$wrapNodes` over a range across a block decorator (a horizontal rule) in an element that is not a block container returns, and keeps every paragraph ([#9664](https://github.com/meta/lexical/pull/9664))

  Verify: in a box element that declares no structure, holding "aa", "bb", a horizontal rule and "cc", select from inside "bb" to the end of "cc" and wrap in quotes: the call returns, "bb", the rule and "cc" are in quotes, and "aa" is untouched.

- **lexical**: When the shadow root transform wraps the inline children of a shadow root in a paragraph, a caret in the first of them stays where it was, and an element point on the shadow root keeps its place among the regrouped children ([#9918](https://github.com/meta/lexical/pull/9918))

  Verify: make a quote of text a shadow root (`setIsShadowRoot(true)`) with the caret at the end of its text, as an app that turns every pasted `<blockquote>` into a shadow root does; after the update the caret is still at the end of the text, now in a paragraph. A selection at an element offset on the quote between two of its inline children ends at the same gap inside the new paragraph.

- **lexical**: The revert of DOM changes the mutation observer recorded, when it joins a pending update made with `skipTransforms`, runs no node transforms either, unless it applies a change to the text of a TextNode's DOM (spellcheck, autocorrect, an IME) ([#9907](https://github.com/meta/lexical/pull/9907))

  The revert joins the pending state whether a commit, the observer's own callback or `setEditorState` starts it. Before, it ran every node transform over what the skipping update had changed, which no later update transformed back. Collaboration bindings apply remote changes with `skipTransforms` (`@lexical/y`, and `@lexical/yjs` v1 and v2), so a remote change read while the DOM held an unprocessed change (a decorator rendering, for one) was transformed in that editor only. A table, for one, was padded with cells no other client had. Every other update that joins such a pending state (one queued after it in the same task, `registerNodeTransform`'s pass over existing nodes, edits a `SELECTION_CHANGE_COMMAND` handler makes as it commits) runs transforms as before.

  Verify: an update made with `skipTransforms` while the editor's DOM has an element Lexical did not render (append one to the root just before it) runs no node transforms, and the element is removed; the same update without `skipTransforms`, or after a change to a text node's DOM text, runs them.

- **lexical**: Scroll a caret in a named slot or another editable island into view ([#9284](https://github.com/meta/lexical/pull/9284))

  Verify: with the caret in a named slot or a `$markSlotEditable` island, press Enter near the bottom of a scrolling editor; the editor keeps the caret in view.

- **lexical**: A named slot's value moved out of its slot no longer makes the reconciler remove the DOM of the element it moved into ([#9778](https://github.com/meta/lexical/pull/9778))

  When a slot's value moved, in one update, into an element rendered before its old host (as a child or into a slot of that element, which can be new, existing, or built anew because its `updateDOM` returns true), or next to the host in the host's own parent (then that parent lost its DOM: for a top-level host, the editor's root element was removed from the page), while its slot was removed, given another value, or its host was removed, the reconciler had already moved the value's DOM when it cleaned up the old slot, and it removed the value's new parent instead of the old slot container. The element it moved into lost its DOM (the editor state was right, the DOM no longer matched it), and when that element's `updateDOM` returns true, the next update that inserted a node next to it threw `NotFoundError`. Swapping two slot values in one update could also leave one value's DOM outside the editor. The reconciler now keeps the old slot container of a slot value whose DOM it moves and removes that container. Named slots are experimental.

  Verify: in a mounted editor, with an element `R` before an element `A` whose slot `s0` holds `B`, in one update remove the slot and append `B` to `R`; `R`'s DOM stays in the editor and the editor's DOM matches a fresh render.

- **lexical, @lexical/extension, @lexical/list, @lexical/markdown, @lexical/mdast, @lexical/selection, @lexical/utils**: With `NodeStructureExtension`, a node class that declares `children: 'block'` is a block container: structural commands convert, wrap, split and insert blocks inside it instead of replacing or splitting it, and `$isBlockContainer` tells whether a node is one ([#9590](https://github.com/meta/lexical/pull/9590))

  The commands that stopped only at the root or a shadow root now also stop at such a node: `$insertList`, Enter in an empty list item, `$wrapNodes`, `RangeSelection.insertNodes` and `insertParagraph`, `$insertNodeToNearestRoot` and `$insertNodeToNearestRootAtCaret`, and the `@lexical/markdown` and `@lexical/mdast` block shortcuts, and with the selection in an empty one, `$setBlocksType` puts the new block in it. The rule applies wherever node structure is enforced: `NodeStructureExtension` (unless disabled), `registerNodeStructure`, and every `@lexical/y` binding. It is not a selection boundary: select-all, the arrow keys, and Backspace or Delete at its edges behave as before. Classes that declare nothing, and editors that do not enforce node structure, keep the current behavior, with three fixes: `$insertList` no longer replaces an empty container (a shadow root or a declared container) that a range passes over, nor the container of a selected block decorator; `$wrapNodes` on an empty root or shadow root puts the new block in it instead of replacing it (on an empty root it threw); and where node structure is enforced, `$insertList` in a box that also holds a block a list item cannot hold (a quote, another box) turns the paragraph (or heading, or quote) holding the selected text into a list in place, inside the box, instead of dropping the list.

  Verify: declare `children: 'block'` on a callout-like container, run `NodeStructureExtension`, and check that turning one of its paragraphs into a list, a heading via a markdown shortcut, or pasting several paragraphs into one keeps the container and its other blocks.

- **lexical**: `getStyleObjectFromCSS` closes a string or parentheses left open at the end of a style, as CSS does, so `$patchStyleText` on a style such as `font-family: "Arial` no longer writes the patch inside the open string ([#9783](https://github.com/meta/lexical/pull/9783))

  Verify: code that reads parsed styles with an unterminated string or parentheses at the end, which now come back closed (`"Arial` is now `"Arial"`). Such styles also render as the closed value now: `color: rgb(0,0,0 !important` rendered as `rgb(0, 0, 0) !important` and is now not applied, since `!important` is inside the closed `rgb()`. Whitespace before the end of an open string now stays inside it: `font-family: "Arial ` rendered as Arial and is now the family `"Arial "`, and a line break there makes the value invalid. A comment between `/` and `*` now leaves a space (`x//**/*y` is now `x/ *y`).

- **@lexical/table**: Pasting HTML with a table cell made bold, italic, underlined or struck through by its own style no longer removes that format from text inside the cell that already has it, such as `<td style="font-weight: bold"><strong>Total</strong></td>` ([#9916](https://github.com/meta/lexical/pull/9916))

  Verify: paste a table whose `<td style="font-weight: bold">` holds `<b>` or `<strong>` text, or `<td style="font-style: italic">` holds `<em>` text: the text stays bold or italic, as it was in the source.

- **@lexical/table**: Deleting a row no longer drops a merged cell that was changed earlier in the same update ([#9851](https://github.com/meta/lexical/pull/9851))

  `$deleteTableRowAtSelection` trims the row span of a merged cell that reaches past the deleted rows, and moves the cell down when the deleted rows include its first row. It read the cell's row span again after trimming it, and visited a cell spanning several deleted rows once per row. When the cell was already writable in the update (for example, `$mergeCells` and `$deleteTableRowAtSelection` called in one `editor.update`), the trim changed the cell in place: deleting the cell's first row removed the cell and its content instead of moving it, and deleting several rows under it trimmed the span more than once, leaving the table ragged. Each cell is now trimmed once, from the span it had before the delete. Deleting rows in their own update, as the table menu does, already worked and is unchanged.

  Verify: in one `editor.update`, merge B1:B2 of a 2x2 table with `$mergeCells` and delete row 1 with `$deleteTableRowAtSelection`; the table is one row, `A2 | B1 B2`.

- **@lexical/table**: Pad the rows of a table again when an edit removes cells from some of its rows, such as a rich paste over a selection across cells that hold lists, so the table keeps a full grid. Only the rows that lost cells in the edit are padded: rows that gained cells (a column insert, an app's own row padding) and short rows the edit did not touch (a table ragged by collaborators' concurrent row and column inserts) are left to their authors ([#9539](https://github.com/meta/lexical/pull/9539))

  Verify: select from the middle of one cell to the middle of a cell in the next row, in a table whose cells hold lists, paste HTML that holds a list, and check that every row keeps as many cells as the table has columns (the padding cells are appended at the end of the rows that lost cells, as before).

- **@lexical/table**: Plain text pasted into a table selection made right to left or upwards starts at the selection's top-left cell, so it no longer overwrites cells outside the selection ([#9774](https://github.com/meta/lexical/pull/9774))

  A table selection keeps the cell it was started from as its anchor. Pasting plain text (tab- and newline-separated values, as "paste and match style" delivers it) spread the values from that anchor, so a selection made from its right or bottom end put them to the right of or below the selection, over cells it did not hold, and grew the table. The values now start at the top-left cell of the selection's rectangle whichever way it was made, as they already did for a selection made from its top-left cell and as a pasted table does. Pasted content without a table that becomes such a grid (several paragraphs of HTML) is placed the same way. A single value, and a paste into a single selected cell, still go to the cell the selection was started from.

  Verify: in a table, select three cells of a row by dragging from the right one to the left one, paste `X`, tab, `Y`, tab, `Z` as plain text, and check that the three selected cells hold X, Y and Z and the cell to their right keeps its text.

- **@lexical/table**: A table selection on a cell whose row span reaches past the last row no longer throws ([#9781](https://github.com/meta/lexical/pull/9781))

  The table commands keep row spans within the table, but a remote update (for example, one collaborator merging cells down to the last row while another deletes a row) or imported JSON can leave a cell spanning past the last row. Setting a table selection on such a cell threw (`TableSelection.getNodes` read rows that do not exist), so the cell could not be selected, deleted or copied. The rectangle a table selection covers now stops at the table's last row, as the table map and the rendered table already do, and extending or shrinking it with Shift and an arrow key counts only the rows such a cell covers; the cell's row span is not changed (a copy keeps it). Inserting or deleting rows, merging, unmerging and plain-text paste on such a selection still throw (#9759).

  Verify: build a four-row table whose first cell has `rowSpan` 5 (for example in an update with `skipTransforms`, as a remote update applies it), select that cell with `$createTableSelectionFrom`, and call `getNodes()` or press Delete; neither throws.

- **@lexical/table**: The plain text of a table selection that holds a nested table has the nested table's text once, not twice ([#9869](https://github.com/meta/lexical/pull/9869))

  Verify: select a table whose cell holds a nested table and copy or cut it as plain text; the nested cell's text appears once, and the outer cells keep their rows and columns.

- **@lexical/table**: A table selection in a table whose rows have different numbers of cells no longer throws (`Cannot destructure property 'cell' of 'map[i][j]'`), and deleting, copying or pasting it keeps the cells it does not hold ([#9749](https://github.com/meta/lexical/pull/9749))

  Such a ragged table can stay that way after collaborators insert a row and a column at the same time, or after loading JSON that has it. `TableSelection.getNodes()`, aligning a table selection and exporting a table to HTML now skip the grid positions that no cell covers, and a selected row with no cell of its own stays in the copy (a blank line in its plain text) when a later selected row has one, so rows keep their places when it is pasted. Deleting a table selection removes the table only when it holds every cell of the table, not whenever it holds the first and last cells, which also stops a rectangular table from being removed when a cell spanning rows in another column is not selected. A selection with a short first row holds a merged cell further right whole. Pasting a copied ragged selection takes the widest row and leaves a target cell at a position the pasted table has no cell for as it is.

  Verify: in a table with rows of 2, 1, 3 and 2 cells, select from the first cell to the last, press Delete and check that the third cell of the third row keeps its text; copy and paste the selection into another table and check that nothing throws and the rows keep their places.

- **lexical**: `getTextDirection` returns the direction that the browser gives `dir="auto"` ([#9942](https://github.com/meta/lexical/pull/9942))

  It now skips emoji, variation selectors, U+3000, U+FEFF and other characters with no strong direction, reads LRM, RLM and ALM as strong, and treats Arabic-Indic digits as neutral. Letters of all right-to-left scripts count as RTL, including Samaritan, Mandaic, Adlam and Hanifi Rohingya. Text that starts with an emoji followed by Hebrew or Arabic was `'ltr'` and is now `'rtl'`.

  Verify: output that uses `getTextDirection` for text that starts with an emoji, RLM or a digit, and RTL code lines in `@lexical/code` that start with an emoji (`$getCodeLineDirection`, the line start and end keys).

- **@lexical/selection**: `$wrapNodes` keeps a paragraph's nested inline elements (a link inside a comment mark, overlapping marks) and the character limit's `OverflowNode` in the wrapped block, and no longer hangs on a range that starts inside one ([#9618](https://github.com/meta/lexical/pull/9618))

  Verify: `$wrapNodes` on a selection inside an inline element nested in another inline element, or inside an `OverflowNode`, now wraps the whole paragraph with all of its inline content, as it already did for text directly in the paragraph or in one inline element. Before, the paragraph was split around the inner element and the outer one (the mark, the overflow) was dropped, and a range starting there and ending later in the paragraph or in the next one never returned.

- **@lexical/y**: A delete keeps every format item it leaves, so a comment or format a concurrent write or an undo restores ends where it ended instead of running on ([#9679](https://github.com/meta/lexical/pull/9679))

  A document now keeps two format items for each formatted run whose text is deleted; see "Deleted formatted text" in the collaboration docs' Limits.

  Verify: comment a word, type plain text inside it on one client, and on another client that has not seen it delete the word with its neighbours, then the space after; after syncing (and undoing either edit), the comment covers only what it covered, never the following words or line.

- **@lexical/y**: In development builds, the `@y/y` contract check no longer throws `YUnsupportedYjsError` for a `@y/y` that fixes the encoding problem `@lexical/y`'s loaders work around (yjs/yjs#824): it detects the fix, logs a warning that this `@y/y` appears to have it, and lets the binding run, as production builds already did ([#9842](https://github.com/meta/lexical/pull/9842))

  Verify: production builds are unchanged. With the supported `@y/y` 14.0.0-rc.29, development builds behave as before.

- **@lexical/y**: A binding releases, when it stops, the keeps it set again after a clear of its undo history: the containers of text it formatted in a table cell after deleting there are no longer kept for the document's life ([#9698](https://github.com/meta/lexical/pull/9698))

  Verify: in a table cell, delete a character, then bold some text in the same cell, then clear the undo history and stop the binding: no item of the document stays kept, and a collaborator's later delete of the table is collected. While the binding is bound, another undo manager on the document can still undo what it tracked.

- **@lexical/y**: An undo puts a format or comment back only where it was, also after a collaborator deleted or retyped around it, with Yjs's default garbage collection ([#9679](https://github.com/meta/lexical/pull/9679))

  Verify: comment a word on one client, remove the comment on another, undo on the first and then on the second (syncing after each step), with documents made by `createYDoc()`: the comment comes back on that word or nowhere, never over the following paragraphs.

- **@lexical/y**: A page no longer captures another open tab's unsynced edits as its own when the epoch moved ([#9925](https://github.com/meta/lexical/pull/9925))

  `loadYOffline` loads a tab's rows while that tab is still open (so a page shows what another tab holds). With a tab left open offline at an older epoch, every new page bound to those rows, met the room's new epoch and stored a capture of the other tab's edits, again on every page load. `YOfflineLoaded` now says when the unsynced edits loaded are only a live tab's (`unsyncedInLiveTabs`), and the session captures nothing of them on a moved epoch unless the page edits too, removing only the rows it wrote (a store of your own can implement the new optional `YOfflineSlot.discardWritten`; without it the session falls back to `discard()`); that tab captures its own when it learns the epoch moved. Such a page stores no row until its first own edit (which stores the whole document) or its `markSynced()`, so a page that closes, with or without `dispose()`, leaves no copy of the tab's edits to be read as a closed tab's. After a `'moved'`, load the fresh document with the new epoch (`loadYOffline({epoch})`).

  Verify: with a tab left open offline at an older epoch, opening the document in new tabs (once the room has a new epoch) adds no capture; the old tab's edits are captured once, when it reconnects.

- **@lexical/y**: A remote change the binding cannot read while the editor composes no longer leaves the format items the composition's hold kept exempt from garbage collection for the document's lifetime ([#9861](https://github.com/meta/lexical/pull/9861))

  Verify: compose (IME) in a line while a collaborator removes a format in it, make the next remote change fail to read once (the binding recovers and reports `RECOVERED_READ_WARNING`), then collect the document's deleted items: the deleted format items are collected.

- **@lexical/y**: A write that fails part way is recovered from without repeating what it already stored: the rewrite diffs each line against the document instead of writing the recorded keystrokes again ([#9697](https://github.com/meta/lexical/pull/9697))

  Verify: when a local write throws after storing part of a change (reported as `@lexical/y/recovered-write`), every client shows the change once, and the author's editor matches its document.

- **@lexical/y**: A format write never links an item into another container: an editor no longer stops matching its own document after a style change next to a collaborator's run in a table cell ([#9693](https://github.com/meta/lexical/pull/9693))

  Verify: in a document with a table, one client colors the end of a cell's text, clears the color of one character there, then colors a word in the paragraph before the table; after syncing, the other client recolors part of that cell. Both editors keep matching their documents through later edits and syncs, and no `@lexical/y/recovered-write` warning is reported.

- **@lexical/y**: An undo that ends a restored run keeps the document's item list linked: the client that undid no longer holds an item a walk of its list skips, which could make its editor stop matching its document ([#9696](https://github.com/meta/lexical/pull/9696))

  Verify: two clients synced after every step; one deletes two characters of a line, the other comments the end of one line and part of another and bolds part of a third, the first types " new " and deletes part of it, removes the first comment and undoes that. Every item's neighbours link back to it on both clients.

- **@lexical/yjs**: Mark the `yjs` peer dependency of `@lexical/yjs` optional, as `@lexical/react` already does, so apps that use `@lexical/react` without `LexicalCollaborationPlugin` no longer get an unmet required `yjs` peer (or an auto-installed `yjs`) through `@lexical/react`'s dependency on `@lexical/yjs` ([#9931](https://github.com/meta/lexical/pull/9931))

  Verify: in a pnpm app with `autoInstallPeers: false` that depends on `@lexical/react` and not on `yjs`, `pnpm install` reports no missing `yjs` peer; with the default `autoInstallPeers: true`, `yjs` is no longer installed. Apps that use `@lexical/yjs` or `LexicalCollaborationPlugin` still need `yjs` installed, as before.

### Features

- **@lexical/extension, @lexical/html**: Block handles for showing blocks to a model: `$getBlockHandle(node)` gives a block a short opaque handle, the shortest prefix (at least 4 characters, like a short git hash) of a 64-bit hash of its id that no other block's hash starts with, so handles stay short and typo-safe whatever the ids look like, `$getBlockHandles()` gives every block's, and `$resolveBlockHandle(handle, {read})` finds the block again (with `read`, the handles the model was shown, the block it named in that read, while it exists), returning `found`, `not-found`, `ambiguous` (with the candidates' handles) or `invalid` (`too-short` or `malformed`) instead of throwing; `BlockIdHTMLExtension` takes a new `handles` option (default `false`) that, with `export` on, writes `data-block-handle` (`BLOCK_HANDLE_ATTRIBUTE`) instead of `data-block-id` ([#9531](https://github.com/meta/lexical/pull/9531))

  A handle costs about 3 to 4 o200k tokens where a 21-character id costs about 14. Handles are derived from the stored ids and never stored; ids, `$getBlockById`, the `export` option (still a `boolean`) and HTML import are unchanged, and import never reads `data-block-handle`.

- **lexical**: `editorState.toJSON({compact, editor})` exports a state with its editor active, so a node whose `exportJSON` calls `$getEditor()` can, without wrapping the call in a read; `compact` picks the form as the boolean argument does, and the return type follows it ([#9941](https://github.com/meta/lexical/pull/9941))

  The new overloads come before the boolean ones, so `Parameters<EditorState['toJSON']>` and other type helpers still resolve to the boolean signature. Only code that re-declares `toJSON`, such as an object typed as `Pick<EditorState, 'toJSON'>`, has to accept the new shape.

- **@lexical/file**: `serializedDocumentFromEditorState` takes an optional `editor` option, the editor that the editor state belongs to, and serializes the state with that editor active ([#9941](https://github.com/meta/lexical/pull/9941))

- **lexical**: Add `$deepCopy` to copy a node together with its children and slots ([#9936](https://github.com/meta/lexical/pull/9936))

  `$copyNode` copies only the node itself. `$deepCopy(node)` returns a detached
  copy of the node and its whole subtree, named slots included, all with new
  keys. It keeps NodeState, like a Lexical-JSON paste, and leaves out
  descendants that are excluded from clones. Use it for features such as
  "Duplicate block".

- **lexical, @lexical/extension, @lexical/list, @lexical/y**: Add `@lexical/y`, an experimental collaboration binding for Yjs 14 (`@y/y`) that keeps concurrent typing through block splits, joins, retypes and link changes ([#9400](https://github.com/meta/lexical/pull/9400))

  Also new, for packages built on Lexical: `LexicalWarning` and the
  `DEFER_COMPOSITION_MERGE_TAG` update tag in `lexical`, and the
  `repairTransforms` option of `BlockIdExtension` in `@lexical/extension`
  (default `true`, unchanged behavior). In `@lexical/list`, outdenting the only
  or a middle item of a list item that wraps a nested list now keeps what that
  item holds beside the nested list instead of deleting it.

- **@lexical/y**: `YCollabInput`, the input of `createYCollabConfig`: `doc`, `schemaVersion` and `layoutUpgrade` are required and every option with a default is optional, so options a later release adds never break code typed with it. `YCollabConfig` (what `configExtension(YCollabExtension, ...)` takes) keeps its fields, and any field a later release adds to it is optional too ([#9766](https://github.com/meta/lexical/pull/9766))

- **@lexical/y**: Add `@lexical/y/headless`, an experimental server-side API to seed, edit and read `@lexical/y` documents without an editor in the page ([#9437](https://github.com/meta/lexical/pull/9437))

  It exports `seedYState`, `editYState`, `readYState`, `createYWriter`,
  `createYDoc` and `YHeadlessError`.

- **@lexical/y**: Layout migrations for stored documents (experimental): a floor below which the binding is read only, a runner with frozen steps, and the server helpers to migrate a room on load ([#9766](https://github.com/meta/lexical/pull/9766))

  What it adds: `MIN_LAYOUT`, the oldest layout the binding reads (1, so nothing changes for existing documents), with a read-only gate below it (`UNSUPPORTED_LAYOUT_WARNING` `{reason: 'older', found, min, supported, upgrade}` to `onWarn`, once per read-only period); `@lexical/y/migrate`, a runner that migrates a stored state with frozen steps (each naming its execution contract, `v: 1`) and reads a root's layout state (`getYLayoutInfo`: ready, missing, invalid or unsupported), loading only the published steps a document needs on demand (`loadYMigrationSteps(from, to?, {loaders?})`), one per layout (`@lexical/y/migrate/1to2`), checking the result on a copy before anything is written and recording the layout and an epoch (`lexical-y-epoch`, `YMigrationEpoch`: `{v: 1, kind, layout, client, clock, step, revision, schema?}`, unknown fields accepted; another version or a malformed epoch opens the document read only, like a malformed layout record); feature requirements (`lexical-y-require:<feature> = true`: a root that requires a feature this version does not support, or holds a malformed requirement, opens read only, kept and never rewritten, with `UNSUPPORTED_LAYOUT_WARNING` `'requires'`; the runner refuses to migrate such a root, `'unsupported-feature'`); `binding.quiesce()` (returning a `YQuiescedState`) and `onYMigrationEpoch` for handing a replica off and clearing undo; `SEED_LAYOUT`; and `@lexical/y/server`, the pieces a server uses to migrate a room on load and keep stale sessions apart (`prepareYRoom`, which runs every published step by default, `getYGeneration` (a versioned generation), `describeYRoom` and `checkYSession` (a versioned handshake with features and room requirements, seed contracts), `createYSessionCapture` and legacy signals, versioned quarantine records (`createYQuarantineRecord`, a canonical SHA-256 hash and a scoped acknowledgement, `sourceView`), and a Yjs-only `createYDoc` for a relay's documents)

- **@lexical/y**: `createYCollabConfig(input)`, the way to configure `YCollabExtension`: its input requires `layoutUpgrade`, how documents below `MIN_LAYOUT` are upgraded, either `createYServerLayoutUpgrade()` (it takes no options; the document's server migrates them on load; the handle, with `kind` and `handshake({generation, material})`, builds the complete session handshake) or `null` (they stay read only). The editor opens such a document read only either way, and `UNSUPPORTED_LAYOUT_WARNING` `'older'` carries `upgrade` (`'server'` or `'read-only'`); a config without the option also reports `UNSUPPORTED_CONFIG_WARNING` `'missing-layout-upgrade'` ([#9766](https://github.com/meta/lexical/pull/9766))

- **@lexical/y**: `@lexical/y/migrate/2to3`, the frozen layout migration step from layout 2 (and, after `1to2`, layout 1) to layout 3: it rewrites each container's format runs as layout 3's paired runs that show exactly what the document showed before, in place, keeping every content id, marker attribute and flat NodeState item, and checks layout 3's invariants on the result (`checkAfter`) ([#9777](https://github.com/meta/lexical/pull/9777))

- **@lexical/y**: `@lexical/y/migrate/3to4`, the frozen, parameterless layout migration step from layout 3 to layout 4: it rewrites each container's format runs, NodeState values on text included, as layout 4's paired runs that show exactly what the document showed before, in place, keeping every content id, marker attribute and reserved end shape, and checks layout 4's invariants on the result (`checkAfter`). A container that holds no NodeState value on text and already meets layout 4's invariants keeps its bytes ([#9884](https://github.com/meta/lexical/pull/9884))

- **@lexical/y**: `@lexical/y/offline`: a local store for Yjs 14 documents on IndexedDB (`openYOfflineStore`, keyed by a document key and the epoch it was made against, with quota, corruption and refuse-never-evict `limits` as typed results) and an offline session (`attachYOfflineSession`) that stores every edit as it is made, lets it sync at the same epoch, and on a moved epoch (a replaced or upgraded room) freezes and captures it for `recoverYOfflineEdits` and `replayUnsyncedEdits`, behind the stages `'off'`, `'persist'` and `'replay'` ([#9899](https://github.com/meta/lexical/pull/9899))

- **@lexical/y**: A setup API with the choices an app must make required: `createYBinding(editor, {doc, schemaVersion, synced, onStatus})` and `yCollab({...})` (YCollabExtension's `collab` output) return a binding with `markSynced()`, `handshake(generation)`, `history`, `freeze()` and a `status` that carries why it is read only; `Y_DEFAULTS`, `parseYGeneration`, `createYHandshake`, and `describeUnsyncedEdits` on `@lexical/y/headless`. The existing `YBinding` and `createYCollabConfig` keep working ([#9891](https://github.com/meta/lexical/pull/9891))

- **@lexical/y**: Store set-valued NodeState (such as `MarkStateExtension`'s `markIds`) one entry per member in `@lexical/y`, so concurrent additions and removals of different members merge ([#9439](https://github.com/meta/lexical/pull/9439))

- **@lexical/mark**: Add mark flavors: `defineMarkExtension` makes one extension like `MarkStateExtension` per kind of annotation (comments, suggestions, highlights), each on its own NodeState key with its own rendering, config and output; the `$` mark functions take a flavor as an optional first argument, `registerMarkIDsListener` reports the ids that appear in or disappear from the document, and `MarkBaseExtension` is the shared base ([#9496](https://github.com/meta/lexical/pull/9496))

- **@lexical/mark**: Add an `isMarkIDShown` option and output signal to `MarkStateExtension` that chooses which mark ids are rendered, for example to hide resolved comment threads while their ids stay in the document ([#9489](https://github.com/meta/lexical/pull/9489))

- **@lexical/markdown, @lexical/mdast, @lexical/rich-text**: Add `QuoteContainerNode` (experimental), a quote that holds blocks and declares it ([#9913](https://github.com/meta/lexical/pull/9913))

  `QuoteContainerNode` (`@lexical/rich-text`, JSON type `quote-container`) is a `<blockquote>` that holds paragraphs, headings, lists, code and other quotes. Its class declares `children: 'block'` and is always a shadow root, so `BlockIdExtension`, `NodeStructureExtension` and `@lexical/y` treat it as a container with no special case; `@lexical/y` stores it as it stores a table cell, where a `QuoteNode` with the `shadowRoot` state is stored as one line. It extends `QuoteNode`, whose behavior and JSON are unchanged.

  - `@lexical/rich-text`: `QuoteContainerNode`, `$createQuoteContainerNode`, `$isQuoteContainerNode`, `SerializedQuoteContainerNode`, `QuoteContainerExtension` (registers the node), `QuoteContainerReplacementExtension` (replaces `QuoteNode` with it, so `$createQuoteNode()`, `<blockquote>`, Markdown `>` and JSON of type `quote` all build a container) and `QuoteContainerRule` (opt-in `<blockquote>` import rule).
  - `@lexical/markdown`: `QUOTE_CONTAINER`, to use in place of `QUOTE`. `QUOTE` builds a container where `QuoteNode` is replaced, and exports one with every block behind `> `. `QUOTE` and `QUOTE_CONTAINER` now match a bare `>` line too (`regExp` is `/^>(\s|$)/`, was `/^>\s/`): in a container it is the blank line between two paragraphs, and anywhere else it is kept as text, as before. Known limit: `@lexical/markdown` imports only the paragraphs of a quote into a container (`> - item` is read as text); `@lexical/mdast` imports every block. An element transformer's `export` is given a fourth, optional argument, `traverseBlocks`, which exports a node's children as blocks.
  - `@lexical/mdast`: `MdastQuoteContainerExtension`, to import blockquotes as containers. The default blockquote handler and the `> ` shortcut build a container where `QuoteNode` is replaced.

- **@lexical/y**: `YCollabExtension`'s output has a `yStatus` signal (the `YStatus` with its cause, `frozen` included), and a migration receipt has `pendingBytes` ([#9925](https://github.com/meta/lexical/pull/9925))

### Fixes

- **@lexical/y**: Commit a pending editor state that holds nothing to commit before reading a remote change, so the read's update tags can no longer make the next local edit go unwritten ([#9509](https://github.com/meta/lexical/pull/9509))

- **@lexical/y**: Export `YWarningData` in `@lexical/y`'s Flow types, matching the TypeScript ones ([#9538](https://github.com/meta/lexical/pull/9538))

- **@lexical/y**: Keep the fields a newer version of a node class added when a client with the older class edits the node in `@lexical/y` ([#9504](https://github.com/meta/lexical/pull/9504))

  A client writes and deletes only the fields its classes declare in `$config`, with the text formats and NodeState it holds, and keeps every other stored name. A client that does not register a link class (or `LinkNode`) a document uses opens it read only, as it does for every other node type it does not register.

- **lexical, @lexical/text, @lexical/y**: Keep a collaborator's concurrent edits in hashtags and other text entities that grow over the next word or are made again, in `@lexical/y` ([#9483](https://github.com/meta/lexical/pull/9483))

  `registerLexicalTextEntity` now tells `@lexical/y` which characters a grown entity took from the next text node and which node holds a remade entity's text, so those characters keep their identity in the shared document. Without `@lexical/y` it makes the same calls as before and records nothing.

- **@lexical/y**: Open a document read only in `@lexical/y` when a node class throws on its stored content, instead of showing it empty ([#9504](https://github.com/meta/lexical/pull/9504))

  The binding warns `UNKNOWN_NODE_TYPES_WARNING` with the new reason `'unreadable'` (with `types` and `error`), keeps showing the rest of the document, and throws nothing into the provider's `Y.applyUpdate` or from `initialize()`.

- **lexical**: Keep the deprecated unchecked node type arguments in the Flow declarations ([#9529](https://github.com/meta/lexical/pull/9529))

  v0.53.0 removed the unchecked type-argument overloads of `getParent`,
  `getParentOrThrow`, `getParents`, `getPreviousSibling`, `getPreviousSiblings`,
  `getNextSibling`, `getNextSiblings`, `getChildren`, `getFirstChild`,
  `getFirstChildOrThrow`, `getLastChild`, `getLastChildOrThrow`,
  `getChildAtIndex`, `getFirstDescendant`, `getLastDescendant`,
  `getDescendantByIndex`, `$getNodeByKey` and `$getNodeByKeyOrThrow` from the
  TypeScript declarations and from the hand-maintained Flow declarations in the
  same release. TypeScript had shown them as `@deprecated` for several releases
  before that; Flow has no deprecation signal, so a Flow codebase saw no warning
  at all and every call site that passes a type argument stopped checking at
  once, with `nonpolymorphic-type-arg` and the `prop-missing` errors that follow
  it.

  The overloads are back in the Flow declarations only, still `@deprecated` and
  still unchecked casts. TypeScript is unchanged: it has no such overloads, and
  new code in either language should call these methods without a type argument
  and narrow the result with a node guard, as
  [Narrowing traversal results](https://lexical.dev/docs/concepts/traversals#narrowing-traversal-results)
  describes.

  Removal: not scheduled; it needs the remaining Flow call sites to be migrated
  first.

- **@lexical/table**: Building an editor no longer throws `Expected to find TableElement in DOM` when the editor state already holds a table before `TableExtension` registers, for example when an extension listed earlier (such as `YCollabExtension` on a document that holds a table) sets the content in its `register`; the table's selection handling attaches when the table is rendered ([#9501](https://github.com/meta/lexical/pull/9501))

### Performance

- **@lexical/html**: `BlockIdHTMLExtension` no longer runs its export middleware for each exported element while `export` is off: the override is left out of the export session ([#9531](https://github.com/meta/lexical/pull/9531))

- **@lexical/compiler**: Treat module-scope `defineMarkExtension` calls from `@lexical/mark` as side-effect free, so bundles drop the mark flavors they do not use ([#9496](https://github.com/meta/lexical/pull/9496))

- **lexical**: Reconciling a decorator host with named slots no longer rewrites an unchanged `contentEditable` on its slot containers, which in Chrome forced a synchronous style recalculation on every such reconcile ([#9743](https://github.com/meta/lexical/pull/9743))

- **lexical**: A commit no longer computes the whole document's text when no text content listener is registered, which made every update of a large headless editor cost time proportional to the document ([#9548](https://github.com/meta/lexical/pull/9548))

- **@lexical/y**: Local edits in a document with a long history of format changes are faster ([#9806](https://github.com/meta/lexical/pull/9806))

- **@lexical/mdast**: Strict Markdown export is much faster on long paragraphs where the cmark-gfm pass rejects many of the character references it tries, as it judges most attempts without parsing the document again ([#9988](https://github.com/meta/lexical/pull/9988))

- **@lexical/y**: `seedYState` and a client's `initialize()` of a new document write the initial content once instead of twice ([#9909](https://github.com/meta/lexical/pull/9909))

  The bytes are unchanged: the same items, ids, origins, segment and instance keys, and formats as the second write produced.

### Documentation

- **@lexical/y**: The layout policy while `@lexical/y` is experimental: a release may stop reading an older layout (raise `MIN_LAYOUT`), as layout 3's release does for layouts 1 and 2, and rooms stored in it then open read only until their server migrates them with the published steps (`@lexical/y/migrate`), so apps that store rooms plan a server-side migration for such an upgrade (its release notes say when one is needed). What stays: every published step and revision (1to2 and 2to3 included) stays available and its default revision never changes what it writes; a layout above `MIN_LAYOUT` is reached only with an explicit target; and an app that wants a higher floor raises its own (its server stops admitting clients that cannot read the next layout) ([#9839](https://github.com/meta/lexical/pull/9839))

- **@lexical/y**: Say which versions of `@y/websocket` and `@y/protocols` to install with `@lexical/y`, and why the published `@y/websocket-server` does not fit as a relay ([#9534](https://github.com/meta/lexical/pull/9534))

- **@lexical/y**: Servers and relays that hold `@lexical/y` documents create them with `createYDoc` from `@lexical/y/server` (or set `doc.cleanupFormatting = false` on a plain `Doc`): with Yjs's default format cleanup, applying updates deletes format items the clients keep, and loading a 20,000-word layout-3 document takes about 150 ms against 19 ms ([#9800](https://github.com/meta/lexical/pull/9800))

- **@lexical/y**: Narrow a binding warning's `data` with `isYWarning(value, CODE)`: comparing `value.code` after `isYWarning(value)` leaves `data` unknown, because the warning code is open ([#9800](https://github.com/meta/lexical/pull/9800))

- **@lexical/mark**: Describe `MarkStateExtension`, mark flavors and `MarkNode` in the `@lexical/mark` README ([#9536](https://github.com/meta/lexical/pull/9536))

- **lexical, @lexical/markdown, @lexical/mdast, @lexical/plain-text, @lexical/react, @lexical/rich-text, @lexical/table, @lexical/utils**: Point README and source comment links at github.com/meta/lexical after the GitHub org rename ([#9497](https://github.com/meta/lexical/pull/9497))

- **lexical, @lexical/clipboard, @lexical/code-core, @lexical/extension, @lexical/html, @lexical/link, @lexical/list, @lexical/react, @lexical/rich-text, @lexical/table, @lexical/utils, @lexical/yjs**: Drop `@experimental` from APIs that have shipped for several releases with no API change queued: the DOM import pipeline (`DOMImportExtension`, `defineImportRule`, `CoreImportExtension`, the node packages' import rules and schemas, `ClipboardImportExtension` and `ClipboardDOMImportExtension`), `DOMRenderExtension` and its render context, the shadow DOM helpers (`getActiveElement`, `getComposedEventTarget`, `getDOMSelectionRange` and the rest), `setDOMUnmanaged`/`isDOMUnmanaged`, keyboard shortcuts (`KeyboardShortcutsExtension`, `KeyboardShortcut`), `NodeSelectionDataSelectedExtension` and `getRegisteredSubtypeMap`, named slots (`$setSlot`, `$getSlot`, `$removeSlot`, `mountSlotContainer`, `useLexicalSlotRef`, `$dfsWithSlots` and the rest) and `DOMSlot`/`$getDOMSlot`, compact JSON export (`$withCompactExport`, `$isCompactExport`, `$exportNodeJSON`) and the `$config` serialization schema ([#9980](https://github.com/meta/lexical/pull/9980))

### Other

- **lexical, @lexical/clipboard, @lexical/code-prism, @lexical/extension, @lexical/html, @lexical/selection, @lexical/table, @lexical/utils**: Label every dictionary key in the Flow declarations, so they check under Flow's `experimental.require_dictionary_key_label` ([#9843](https://github.com/meta/lexical/pull/9843))

- **lexical, @lexical/list, @lexical/react, @lexical/utils, @lexical/yjs**: Name the parameters of every function type in the Flow declarations, so they check under Flow's `experimental.require_function_type_param_name` ([#9841](https://github.com/meta/lexical/pull/9841))

- **@lexical/internal**: Add the CJK character test that `@lexical/markdown` and `@lexical/mdast` share for CJK-friendly emphasis ([#9735](https://github.com/meta/lexical/pull/9735))

- **@lexical/y**: The binding no longer spreads a list that grows with the document into a call's arguments (the children of an inline element in a line it writes, the runs of text an edit spans), which a large enough document could make throw `RangeError: Maximum call stack size exceeded` (past roughly 100,000 to 125,000 arguments on V8's main thread, 65,536 on JavaScriptCore); a source test keeps such calls out of the package ([#9883](https://github.com/meta/lexical/pull/9883))

- **lexical, @lexical/a11y, @lexical/clipboard, @lexical/code, @lexical/code-core, @lexical/code-prism, @lexical/code-shiki, @lexical/compiler, @lexical/devtools-core, @lexical/dragon, @lexical/eslint-plugin, @lexical/extension, @lexical/fast-check, @lexical/file, @lexical/hashtag, @lexical/headless, @lexical/history, @lexical/html, @lexical/internal, @lexical/link, @lexical/list, @lexical/mark, @lexical/markdown, @lexical/mdast, @lexical/offset, @lexical/overflow, @lexical/plain-text, @lexical/react, @lexical/rich-text, @lexical/selection, @lexical/table, @lexical/tailwind, @lexical/text, @lexical/utils, @lexical/y, @lexical/yjs**: Point package repository, bugs and homepage links at github.com/meta/lexical after the GitHub org rename ([#9498](https://github.com/meta/lexical/pull/9498))

### Contributors

@etrepum, @zurfyx, @vjeux, @Rohan-Dedhia, @rinarakaki, @vishisht31, @SamChou19815, @mayrang, @james-atticus, @mangeshraut712, @emilyhorsman, @fixfon, @kevin9327, @haripetrov-stack, @clean99, @conghuydever, @potatowagon, @Electro-Jam, 0z5a, @vishalhabib99, @sahiee-dev, @fantactuka, @xiezhenjia-meta

### All changes

- [lexical-playground] Chore: Pick a day that has a button in the date picker tests ([#10001](https://github.com/meta/lexical/pull/10001)) mayrang
- build(deps): bump dompurify from 3.4.16 to 3.5.0 ([#9997](https://github.com/meta/lexical/pull/9997)) dependabot[bot]
- build(deps): bump serialize-javascript from 7.0.7 to 7.1.4 ([#9995](https://github.com/meta/lexical/pull/9995)) dependabot[bot]
- build(deps): bump qs from 6.15.3 to 6.17.1 ([#9994](https://github.com/meta/lexical/pull/9994)) dependabot[bot]
- build(deps): bump fast-uri from 3.1.8 to 3.1.9 ([#9993](https://github.com/meta/lexical/pull/9993)) dependabot[bot]
- [lexical-mdast][lexical-website] Bug Fix: Read literal autolinks on import as GitHub comments do ([#9990](https://github.com/meta/lexical/pull/9990)) mayrang
- [lexical-mdast] Chore: Test the text grouping cases of the mdast export that mutants survived ([#9977](https://github.com/meta/lexical/pull/9977)) mayrang
- [lexical-mdast] Bug Fix: Keep the strict export fast on long paragraphs ([#9988](https://github.com/meta/lexical/pull/9988)) mayrang
- [lexical] Bug Fix: Put the caret back after a collaboration update when it is in a named slot or another editable island ([#9978](https://github.com/meta/lexical/pull/9978)) Rin Arakaki
- [lexical-rich-text] Bug Fix: preserve typing after selected block decorators in Firefox and WebKit ([#9904](https://github.com/meta/lexical/pull/9904)) Georgii Dolzhykov
- [lexical-mdast][lexical-website] Bug Fix: Write only the literals from the first one that would read back differently in another form ([#9970](https://github.com/meta/lexical/pull/9970)) mayrang
- [lexical-mdast] Bug Fix: Join touching strikethrough and write the character references cmark-gfm needs in Markdown export ([#9983](https://github.com/meta/lexical/pull/9983)) mayrang
- [lexical] Refactor: Give slot relationships their own CommonAncestorAcrossSlotsResult variants ([#9982](https://github.com/meta/lexical/pull/9982)) Bob Ippolito
- [*] Documentation Update: Promote stable experimental APIs ([#9980](https://github.com/meta/lexical/pull/9980)) Bob Ippolito
- [lexical] Bug Fix: Scroll a caret in a named slot or another editable island into view ([#9284](https://github.com/meta/lexical/pull/9284)) Rin Arakaki
- [lexical][lexical-html] Bug Fix: Import HTML with more nodes in one block than a call takes as arguments ([#9957](https://github.com/meta/lexical/pull/9957)) mayrang
- [lexical][lexical-code-core][lexical-eslint-plugin-internal][lexical-y] Chore: Lint against comparing a node's getType() with a constant ([#9975](https://github.com/meta/lexical/pull/9975)) Bob Ippolito
- [lexical-mdast] Bug Fix: Keep a symbol-keyed property of export rule output when grouping text ([#9972](https://github.com/meta/lexical/pull/9972)) mayrang
- [lexical-list] Bug Fix: Write `li.value` only where the browser's count differs, so Enter near the top of a long list is not quadratic ([#9958](https://github.com/meta/lexical/pull/9958)) Emily Horsman
- [lexical-playground] Bug Fix: Safe clipboard permission query in ContextMenuPlugin ([#9910](https://github.com/meta/lexical/pull/9910)) Vishal Raj
- [lexical-a11y] Bug Fix: Match a roving item by its composed focus target ([#9416](https://github.com/meta/lexical/pull/9416)) Aashish Mahato
- [lexical-playground] Bug Fix: recognize spaced and longer thematic breaks ([#9786](https://github.com/meta/lexical/pull/9786)) Tarun Raj Gaur
- [lexical-react] Bug Fix: Route the time-travel read-only toggle through setEditable ([#9417](https://github.com/meta/lexical/pull/9417)) Aashish Mahato
- [lexical-react][lexical-playground] Bug Fix: DraggableBlockPlugin drops in the wrong position when the window is scrolled ([#9959](https://github.com/meta/lexical/pull/9959)) Vishisht Maroria
- [lexical-website] Documentation Update: Add NodeState application identity example ([#9174](https://github.com/meta/lexical/pull/9174)) McKade Picken
- [lexical-markdown] Chore: Cover backslash emphasis imports and formatted text round trips ([#9414](https://github.com/meta/lexical/pull/9414)) ZedingZhang
- [lexical-mdast] Bug Fix: Write an autolink literal in resource or autolink form when what is beside it would change how it reads back ([#9965](https://github.com/meta/lexical/pull/9965)) mayrang
- [lexical-playground] Bug Fix: Keep the link URL input's selection when a drag leaves it ([#9960](https://github.com/meta/lexical/pull/9960)) Vishisht Maroria
- [lexical-mdast] Bug Fix: Escape the dot of www. so the characters after it import as typed ([#9956](https://github.com/meta/lexical/pull/9956)) mayrang
- [lexical-playground][*] Bug Fix: Build the playground from a checkout whose path needs percent-decoding ([#9415](https://github.com/meta/lexical/pull/9415)) Aashish Mahato
- [lexical-html] Documentation Update: fix dead lexical.dev docs links ([#9935](https://github.com/meta/lexical/pull/9935)) Faris Basha TM
- [lexical-mdast] Bug Fix: Keep edits to imported autolink literals ([#9669](https://github.com/meta/lexical/pull/9669)) clean99
- [lexical-playground] Bug Fix: Target clicked one-character links ([#9881](https://github.com/meta/lexical/pull/9881)) Georgii Dolzhykov
- [lexical][lexical-extension][lexical-yjs][lexical-website] Feature: Add $deepCopy to the public API ([#9936](https://github.com/meta/lexical/pull/9936)) Vishisht Maroria
- [lexical][lexical-code] Bug Fix: Make getTextDirection match the browser's dir="auto" ([#9942](https://github.com/meta/lexical/pull/9942)) Maksim Horbachevsky
- [lexical-playground] Bug Fix: Paste Google Docs date chips as all-day dates ([#9932](https://github.com/meta/lexical/pull/9932)) mayrang
- [lexical-mdast] Bug Fix: Write characters as typed beside GFM syntax punctuation in CJK-friendly export ([#9950](https://github.com/meta/lexical/pull/9950)) mayrang
- [lexical-mdast] Bug Fix: Read U+0000 beyond a run as U+FFFD in CJK-friendly export ([#9947](https://github.com/meta/lexical/pull/9947)) mayrang
- [lexical][lexical-selection] Bug Fix: A style left open at the end no longer swallows the next $patchStyleText ([#9783](https://github.com/meta/lexical/pull/9783)) mayrang
- [lexical-mdast] Chore: Test the cjkFriendly.ts cases that mutants survived ([#9946](https://github.com/meta/lexical/pull/9946)) mayrang
- [*] Refactor: Use explicit active editor when reading or serializing an editor state from listeners ([#9941](https://github.com/meta/lexical/pull/9941)) Bob Ippolito
- [lexical-yjs] Bug Fix: Mark the yjs peer optional, as @lexical/react already does ([#9931](https://github.com/meta/lexical/pull/9931)) xiezhenjia-meta
- [lexical-html][examples] Documentation Update: Fix dead lexical.dev doc links ([#9937](https://github.com/meta/lexical/pull/9937)) Faris Basha TM
- [lexical-playground] Bug Fix: Keep a chip's time when a day is picked ([#9933](https://github.com/meta/lexical/pull/9933)) Gerard Rovira
- [lexical] Bug Fix: Clamp committed selection points when a text node is shrunk ([#9793](https://github.com/meta/lexical/pull/9793)) Rohan Dedhia
- [lexical-list][lexical-mdast] Bug Fix: Keep GFM task items in bullet and number lists ([#9475](https://github.com/meta/lexical/pull/9475)) conghuydever
- [lexical-table] Bug Fix: Pasting a styled table cell no longer removes a format its text already has ([#9916](https://github.com/meta/lexical/pull/9916)) 0z5a
- [lexical-playground] Bug Fix: Keep all-day dates on the same day in every time zone ([#9930](https://github.com/meta/lexical/pull/9930)) mayrang
- [lexical-code-core] Bug Fix: Keep a code line's indentation on Enter when the line holds plain text nodes ([#9923](https://github.com/meta/lexical/pull/9923)) Christopher Chedeau
- [lexical-markdown] Chore: Test the utils.ts cases that mutants survived ([#9926](https://github.com/meta/lexical/pull/9926)) mayrang
- [lexical-mdast] Bug Fix: Leave a typed __init__ as text instead of a bold word ([#9921](https://github.com/meta/lexical/pull/9921)) Christopher Chedeau
- [lexical-mdast] Bug Fix: Leave asterisks typed in the middle of a word as text ([#9920](https://github.com/meta/lexical/pull/9920)) Christopher Chedeau
- [lexical-html] Bug Fix: Keep the formats of a \<span> around another \<span> in $generateNodesFromDOM ([#9919](https://github.com/meta/lexical/pull/9919)) Christopher Chedeau
- [lexical][lexical-rich-text] Bug Fix: Keep the caret in text the shadow root transform wraps in a paragraph ([#9918](https://github.com/meta/lexical/pull/9918)) Christopher Chedeau
- [lexical] Bug Fix: Keep the composed word when Bold interrupts an iOS composition ([#9917](https://github.com/meta/lexical/pull/9917)) Christopher Chedeau
- [lexical-playground] Bug Fix: Write data-lexical-datetime as an ISO string and update it when the date changes ([#9927](https://github.com/meta/lexical/pull/9927)) mayrang
- [lexical-y][lexical-eslint-plugin][lexical-playground][lexical-website] Breaking change: No silent-loss API in @lexical/y (required choices, union results) ([#9925](https://github.com/meta/lexical/pull/9925)) Gerard Rovira
- [lexical-y] Chore: Keep the load-sensitive tests from failing on a loaded machine ([#9928](https://github.com/meta/lexical/pull/9928)) Gerard Rovira
- [lexical-y][lexical-playground][lexical-website] Breaking change: replayUnsyncedEdits and recoverYOfflineEdits take a required leftovers and autoReplay, and write the blocks that are not replayed into the document ([#9924](https://github.com/meta/lexical/pull/9924)) Gerard Rovira
- [lexical-rich-text][lexical-markdown][lexical-mdast][lexical-y][lexical-yjs][lexical-playground][lexical-website] Feature: QuoteContainerNode, a quote that holds blocks and is stored as a container (experimental) ([#9913](https://github.com/meta/lexical/pull/9913)) Gerard Rovira
- [lexical-y][lexical-website] Bug Fix: A stored line that a node replacement builds as a class that cannot be stored as a line opens the document read only instead of losing edits silently ([#9912](https://github.com/meta/lexical/pull/9912)) Gerard Rovira
- [lexical-markdown][lexical-mdast] Bug Fix: A code block imported from Markdown holds LineBreakNodes and TabNodes, not one TextNode with line feeds ([#9911](https://github.com/meta/lexical/pull/9911)) Gerard Rovira
- [lexical-y] Chore: Test concurrent split, join and typing in every block type the catalog builds ([#9905](https://github.com/meta/lexical/pull/9905)) Emily Horsman
- [lexical][lexical-y] Bug Fix: The revert of recorded DOM changes runs no transforms when it joins an update made with skipTransforms, so a collaborator's read no longer pads a table in one editor ([#9907](https://github.com/meta/lexical/pull/9907)) Emily Horsman
- [lexical-y] Refactor: Write a seed once and relabel it to its derived client id ([#9909](https://github.com/meta/lexical/pull/9909)) Emily Horsman
- [lexical-y] Bug Fix: An offline flush() started just before an epoch move resolves only once its edits are stored ([#9903](https://github.com/meta/lexical/pull/9903)) Gerard Rovira
- [lexical-y] Bug Fix: No offline write runs while a moved epoch moves the document's rows into its capture ([#9902](https://github.com/meta/lexical/pull/9902)) Gerard Rovira
- [lexical-y][lexical-playground][lexical-website] Feature: Local persistence and edits that did not sync (@lexical/y/offline) ([#9899](https://github.com/meta/lexical/pull/9899)) Gerard Rovira
- [lexical-y] Bug Fix: A held line's transforms that move a text node past another, even of equal text, are not written in place ([#9897](https://github.com/meta/lexical/pull/9897)) Gerard Rovira
- [lexical-y] Documentation Update: The layout 4 changeset's migration path, and a stale comment in Binding ([#9893](https://github.com/meta/lexical/pull/9893)) Gerard Rovira
- [lexical-y][lexical-playground][lexical-website] Feature: The binding's setup API from the layout 4 spec (section 11, with 11.8), beside the existing one ([#9891](https://github.com/meta/lexical/pull/9891)) Gerard Rovira
- [lexical-y][lexical-website] Documentation Update: The edge a redone format gives text typed next to it (D105) ([#9886](https://github.com/meta/lexical/pull/9886)) Gerard Rovira
- [lexical-y][lexical-website] Bug Fix: Write what a held line's transforms make in that line, in place, instead of only what agrees with the composer's update ([#9889](https://github.com/meta/lexical/pull/9889)) Gerard Rovira
- [lexical-y][lexical-website][lexical-devtools] Breaking change: Store NodeState on text as paired runs (layout 4), with the frozen 3to4 step ([#9884](https://github.com/meta/lexical/pull/9884)) Gerard Rovira
- [lexical-y] Refactor: One owner for Item.keep ([#9888](https://github.com/meta/lexical/pull/9888)) Gerard Rovira
- [lexical-y] Refactor: One shown-items filter for the reader, the writer and the cursor ([#9887](https://github.com/meta/lexical/pull/9887)) Gerard Rovira
- [lexical][lexical-y] Bug Fix: Blocks and containers past a call's argument limit: no content spread into a call, and a main-thread size gate ([#9883](https://github.com/meta/lexical/pull/9883)) Gerard Rovira
- [lexical-a11y][lexical-website] Bug Fix: FocusTrap passes over descendants that can't take focus ([#9782](https://github.com/meta/lexical/pull/9782)) mayrang
- [lexical-table] Bug Fix: Deleting a row no longer drops a merged cell changed earlier in the same update ([#9851](https://github.com/meta/lexical/pull/9851)) Vishal Habib
- [lexical-table] Bug Fix: The plain text of a table selection holds the text of a nested table once ([#9869](https://github.com/meta/lexical/pull/9869)) sahir
- [lexical-y] Bug Fix: Migrate a container of any size without a RangeError, and keep the error a step threw as its cause ([#9880](https://github.com/meta/lexical/pull/9880)) Emily Horsman
- [lexical] Bug Fix: insertText respects canInsertTextBefore/After of inline parents ([#9863](https://github.com/meta/lexical/pull/9863)) James Fitzsimmons
- [lexical-rich-text] Bug Fix: Text typed on a selected block decorator starts a paragraph of its own after it, instead of joining the block after it ([#9876](https://github.com/meta/lexical/pull/9876)) Gerard Rovira
- [lexical-code-prism] Bug Fix: Load the Prism core with a side-effect import again (revert #9858) ([#9877](https://github.com/meta/lexical/pull/9877)) Gerard Rovira
- [lexical-y] Bug Fix: The node being composed stays with its own line where a collaborator replaces that line and inserts another after it ([#9873](https://github.com/meta/lexical/pull/9873)) Gerard Rovira
- [lexical-y] Bug Fix: A read that runs before a remote change is read parses its lines as it reads them, so a collaborator's removal of a line being composed in holds ([#9872](https://github.com/meta/lexical/pull/9872)) Gerard Rovira
- [lexical-rich-text] Bug Fix: Text typed after selecting a horizontal rule no longer jumps to the top of the document ([#9845](https://github.com/meta/lexical/pull/9845)) Brett Humphrey
- [lexical-code-prism] Chore: read the Prism core through its module namespace ([#9858](https://github.com/meta/lexical/pull/9858)) Nenad Božidarević
- [lexical-y] Bug Fix: Keep a line marker with the line that continues the line it ended ([#9860](https://github.com/meta/lexical/pull/9860)) Gerard Rovira
- [lexical-markdown] Bug Fix: The markdown shortcuts look up the text node again when their update runs ([#9868](https://github.com/meta/lexical/pull/9868)) Gerard Rovira
- [lexical-code-core][lexical-code-prism][lexical-code-shiki] Bug Fix: The code highlighter writes an app tokenizer's token over an old token it adds to ([#9862](https://github.com/meta/lexical/pull/9862)) Gerard Rovira
- [lexical-y] Bug Fix: A read recovered while a composition is held releases the format items the hold kept ([#9861](https://github.com/meta/lexical/pull/9861)) Gerard Rovira
- [lexical-y] Chore: Re-measure the randomized lanes' known-open rates on main ([#9859](https://github.com/meta/lexical/pull/9859)) Gerard Rovira
- [lexical-code-core][lexical-code-prism][lexical-code-shiki] Bug Fix: A tab or line break in a code block keeps its NodeState when the block is tokenized again ([#9855](https://github.com/meta/lexical/pull/9855)) Gerard Rovira
- [lexical][lexical-clipboard][lexical-code-prism][lexical-extension][lexical-html][lexical-selection][lexical-table][lexical-utils] Chore: Label dictionary keys in Flow declarations ([#9843](https://github.com/meta/lexical/pull/9843)) Sam Zhou
- [lexical-code-core][lexical-code-prism][lexical-code-shiki][lexical-y][lexical-website] Bug Fix: The code highlighter keeps the NodeState of text inside a code block when it tokenizes the block again ([#9832](https://github.com/meta/lexical/pull/9832)) Gerard Rovira
- [lexical-y][lexical-website] Chore: Guard the self-check's format comparison beside left-out elements; record the in-flight comment delete as an accepted limit ([#9854](https://github.com/meta/lexical/pull/9854)) Gerard Rovira
- [lexical-y] Chore: Pin deletes beside a left-out inline element, check its line's formats, and state main's defects in D116 ([#9853](https://github.com/meta/lexical/pull/9853)) Gerard Rovira
- [lexical-y] Bug Fix: Store text written beside an inline element the editor does not show where the editor shows it ([#9852](https://github.com/meta/lexical/pull/9852)) Gerard Rovira
- [lexical-y][lexical-website] Bug Fix: A code highlighter's re-tokenization of a held code line is not written onto the block a collaborator made of it ([#9835](https://github.com/meta/lexical/pull/9835)) Gerard Rovira
- [lexical][lexical-list][lexical-react][lexical-utils][lexical-yjs] Chore: Name function type parameters in Flow declarations ([#9841](https://github.com/meta/lexical/pull/9841)) Sam Zhou
- [lexical-y] Bug Fix: Detect a @y/y that fixes the loader's encoding problem instead of refusing it ([#9842](https://github.com/meta/lexical/pull/9842)) Gerard Rovira
- [lexical-link] Bug Fix: $toggleLink inside an autolink makes it a link with the URL set ([#9822](https://github.com/meta/lexical/pull/9822)) Gerard Rovira
- [lexical-list] Bug Fix: A list item outside a check list loses a checked value once an update edits it ([#9823](https://github.com/meta/lexical/pull/9823)) Gerard Rovira
- [lexical-y] Chore: Nightly randomized lanes for the composition hold, checked on one tree ([#9844](https://github.com/meta/lexical/pull/9844)) Gerard Rovira
- [lexical-website][lexical-y] Documentation Update: Old layouts may stop being read while @lexical/y is experimental ([#9839](https://github.com/meta/lexical/pull/9839)) Gerard Rovira
- [lexical-website] Chore: Assign new production error codes only when asked to ([#9838](https://github.com/meta/lexical/pull/9838)) Gerard Rovira
- [lexical-y][lexical-website] Bug Fix: Keep a new text node's explicit format when a collaborator's format change to the text composed in is held ([#9815](https://github.com/meta/lexical/pull/9815)) Gerard Rovira
- [lexical-website] Documentation Update: Seal a room before reseeding it, and hand off what clients still hold instead of dropping it ([#9831](https://github.com/meta/lexical/pull/9831)) Gerard Rovira
- [lexical-y] Bug Fix: Split items at what writes deleted again, so an edit beside an unread overlapping delete is stored where the editor shows it ([#9826](https://github.com/meta/lexical/pull/9826)) Gerard Rovira
- [lexical-y][lexical-website] Bug Fix: Never show less, or other view state, than a plain load or the maximal repair when loading ([#9818](https://github.com/meta/lexical/pull/9818)) Gerard Rovira
- [lexical-list] Bug Fix: A swipe that starts on a check mark no longer toggles the item ([#9754](https://github.com/meta/lexical/pull/9754)) Christopher Chedeau
- [lexical-y][lexical-website] Bug Fix: An app's move in a remote change's read keeps a collaborator's characters in the lines it passed ([#9827](https://github.com/meta/lexical/pull/9827)) Gerard Rovira
- [lexical-y] Bug Fix: The recovery of a failed write keeps a collaborator's character the update merged into its neighbour ([#9819](https://github.com/meta/lexical/pull/9819)) Gerard Rovira
- [lexical-devtools] Refactor: keep editor state in the page it came from, not in a store every tab shares ([#9824](https://github.com/meta/lexical/pull/9824)) Sherry
- [lexical-playground][lexical-y] Chore: Rewrite three polynomially backtracking regexes ([#9814](https://github.com/meta/lexical/pull/9814)) Gerard Rovira
- [lexical-y] Bug Fix: One redo restores what an undo removed when reading the undo wrote again ([#9817](https://github.com/meta/lexical/pull/9817)) Gerard Rovira
- [lexical-y][lexical-website] Bug Fix: Read back what a local update leaves that the document does not store ([#9790](https://github.com/meta/lexical/pull/9790)) Gerard Rovira
- [lexical][lexical-y] Bug Fix: Store an edit an app's mutation listener makes once, as the editor shows it ([#9797](https://github.com/meta/lexical/pull/9797)) Gerard Rovira
- [*] Documentation Update: Record that a Flow suppression's statement has to stay on one line for the www sync ([#9567](https://github.com/meta/lexical/pull/9567)) Sherry
- [lexical-y] Refactor: Stop walking to the end of the container to tell whether the format pass's fold reaches a line's end ([#9806](https://github.com/meta/lexical/pull/9806)) Gerard Rovira
- [lexical-y] Bug Fix: A binding started again writes edits inside a container it had read ([#9810](https://github.com/meta/lexical/pull/9810)) Gerard Rovira
- [lexical] Bug Fix: Keep the caret out of a scroll container's scroll-padding when scrolling it into view ([#9753](https://github.com/meta/lexical/pull/9753)) Christopher Chedeau
- [lexical-list] Bug Fix: After a click on a check mark, Space goes to the caret instead of toggling the item back ([#9752](https://github.com/meta/lexical/pull/9752)) Christopher Chedeau
- [lexical-y][lexical-website] Bug Fix: The load repair holds one pending set, not one per suffix ([#9811](https://github.com/meta/lexical/pull/9811)) Gerard Rovira
- [lexical-y][lexical-website] Documentation Update: Narrow warnings with isYWarning(value, CODE); servers and relays create documents with createYDoc ([#9800](https://github.com/meta/lexical/pull/9800)) Gerard Rovira
- [lexical-y] Bug Fix: Loading a document keeps text it showed after integrating an update across a missing one ([#9804](https://github.com/meta/lexical/pull/9804)) Gerard Rovira
- [lexical-y] Bug Fix: quiesce() called again returns the first call's draft, so a retried handoff keeps unwritten text ([#9792](https://github.com/meta/lexical/pull/9792)) Gerard Rovira
- [lexical-y] Breaking change: Pair each format run's end with its opener (layout 3) ([#9777](https://github.com/meta/lexical/pull/9777)) Gerard Rovira
- [lexical-y] Feature: Layout migrations and the permanent upgrade API: @lexical/y/migrate, frozen steps, @lexical/y/server, a required layoutUpgrade, and the never-drop-a-reader policy ([#9766](https://github.com/meta/lexical/pull/9766)) Gerard Rovira
- [lexical-devtools][lexical-internal][lexical-markdown][lexical-mdast][lexical-react][lexical-table][lexical-website] Breaking change: CJK-friendly punctuation mode for Markdown import and export ([#9735](https://github.com/meta/lexical/pull/9735)) Bob Ippolito
- [lexical-y][lexical-website] Bug Fix: Store an edit an app's code makes in the update of a remote change's read, and run no node transforms there ([#9788](https://github.com/meta/lexical/pull/9788)) Gerard Rovira
- [lexical-y] Bug Fix: A remote change applied during a local update no longer loses that update's edits ([#9784](https://github.com/meta/lexical/pull/9784)) Gerard Rovira
- [lexical-markdown] Bug Fix: Escape a literal \< or & only where it would start markup or a character reference ([#9770](https://github.com/meta/lexical/pull/9770)) Gerard Rovira
- [lexical-website] Documentation Update: Describe type-signature breaks in CHANGELOG.md by the call shapes they break, and add the missing v0.48 list Backspace behavior change ([#9728](https://github.com/meta/lexical/pull/9728)) Gerard Rovira
- [lexical-table] Bug Fix: A table selection on a cell whose row span reaches past the last row no longer throws ([#9781](https://github.com/meta/lexical/pull/9781)) Gerard Rovira
- [lexical] Bug Fix: A named slot's value moved out of its slot no longer makes the reconciler remove the DOM of the element it moved into ([#9778](https://github.com/meta/lexical/pull/9778)) Gerard Rovira
- [lexical] Bug Fix: A named slot's value moved out of its slot no longer makes the reconciler remove the DOM of the element it moved into ([#9778](https://github.com/meta/lexical/pull/9778)) Gerard Rovira
- [lexical] Bug Fix: A node removed while the reconciler builds its parent's DOM anew leaves the DOM map and reports destroyed ([#9773](https://github.com/meta/lexical/pull/9773)) Gerard Rovira
- [lexical-table] Bug Fix: Plain text pasted into a table selection made right to left or upwards starts at its top-left cell ([#9774](https://github.com/meta/lexical/pull/9774)) Gerard Rovira
- [lexical-y] Bug Fix: Keep a remote read's commit from running node transforms when its text merges under the caret ([#9779](https://github.com/meta/lexical/pull/9779)) Gerard Rovira
- [lexical-mdast] Bug Fix: A block shortcut no longer strips the lines after its marker when the text holds a newline ([#9776](https://github.com/meta/lexical/pull/9776)) Gerard Rovira
- [lexical-y] Bug Fix: A format bit a code highlight ignores no longer splits it in a read, so text typed into it matches a fresh read ([#9768](https://github.com/meta/lexical/pull/9768)) Gerard Rovira
- [lexical-table] Chore: Give the rectangular table selection sweep a 30 s timeout ([#9769](https://github.com/meta/lexical/pull/9769)) Gerard Rovira
- [lexical][lexical-y] Bug Fix: The reconciler places a new element right when its children include a node moved out of the same parent ([#9757](https://github.com/meta/lexical/pull/9757)) Gerard Rovira
- [lexical-table] Bug Fix: A table selection in a ragged table no longer throws, and deleting or pasting it keeps the cells it does not hold ([#9749](https://github.com/meta/lexical/pull/9749)) Gerard Rovira
- [lexical-playground] Bug Fix: A collapsible container's toggle event no longer throws after the container is removed ([#9761](https://github.com/meta/lexical/pull/9761)) Gerard Rovira
- [lexical-mdast][lexical-website] Bug Fix: Give a new table cell the alignment of its column ([#9485](https://github.com/meta/lexical/pull/9485)) conghuydever
- [lexical-mdast] Feature: Add a horizontal rule shortcut for ---, *** and ___ ([#9484](https://github.com/meta/lexical/pull/9484)) conghuydever
- [lexical][lexical-html][lexical-website] Bug Fix: Keep the spaces around inline tags such as \<strike> and \<font> on HTML import ([#9744](https://github.com/meta/lexical/pull/9744)) Christopher Chedeau
- [lexical] Bug Fix: Start a new paragraph on iOS Return after a symbol from the #+= keyboard plane ([#9745](https://github.com/meta/lexical/pull/9745)) Christopher Chedeau
- [lexical-mdast] Bug Fix: Keep a line indented four spaces as text on Enter ([#9741](https://github.com/meta/lexical/pull/9741)) Christopher Chedeau
- [lexical] Perf: Skip rewriting an unchanged contentEditable on slot containers ([#9743](https://github.com/meta/lexical/pull/9743)) Emily Horsman
- [lexical-y] Bug Fix: The author re-reads adjacent token and segmented text it stores as one run, so its editor matches its document ([#9736](https://github.com/meta/lexical/pull/9736)) Gerard Rovira
- [lexical-markdown] Bug Fix: Follow CommonMark's Unicode punctuation and whitespace for emphasis flanking ([#9430](https://github.com/meta/lexical/pull/9430)) haripetrov-stack
- [lexical-y][lexical-website] Documentation Update: Scope D99, decide D95, record #9589 and the #9725 text entity limit ([#9727](https://github.com/meta/lexical/pull/9727)) Gerard Rovira
- [lexical-mark] Chore: Keep the isMarkIDShown Flow expectation on one line in every formatter ([#9729](https://github.com/meta/lexical/pull/9729)) Gerard Rovira
- [lexical-website][lexical-y] Documentation Update: Record that an undo or redo restoring content inside a container keeps it from garbage collection until reload (D99) ([#9723](https://github.com/meta/lexical/pull/9723)) Monier Ayman
- [lexical-text][lexical-playground] Bug Fix: Text entity transforms settle between text nodes of other formats (re-land of #9686) ([#9713](https://github.com/meta/lexical/pull/9713)) Gerard Rovira
- build(deps): Bump follow-redirects from 1.16.1 to 1.16.2 ([#9711](https://github.com/meta/lexical/pull/9711)) dependabot[bot]
- [lexical-y] Bug Fix: A format removal that commits after a collaborator's undo arrived no longer spreads the format past the run ([#9720](https://github.com/meta/lexical/pull/9720)) Gerard Rovira
- [lexical-y][lexical-website] Chore: Follow-ups to the lone surrogate fix and D98 (review items) ([#9718](https://github.com/meta/lexical/pull/9718)) Gerard Rovira
- [lexical-website][lexical-y] Documentation Update: Record that a Yjs UndoManager destroyed without a clear keeps what its steps protected (D98) ([#9715](https://github.com/meta/lexical/pull/9715)) Gerard Rovira
- [lexical-y][lexical-website] Bug Fix: Write text holding a lone surrogate like any other text, and never throw on it ([#9714](https://github.com/meta/lexical/pull/9714)) Gerard Rovira
- build(deps): Bump actions/setup-node from 6 to 7 in the github-actions group ([#9709](https://github.com/meta/lexical/pull/9709)) dependabot[bot]
- [lexical-playground] Bug Fix: Share history between the image caption and its parent editor ([#9566](https://github.com/meta/lexical/pull/9566)) mayrang
- [lexical] Bug Fix: Keep the block cursor inside the DOMSlot before boundary ([#9707](https://github.com/meta/lexical/pull/9707)) Mangesh Raut
- [lexical-text][lexical-playground] Revert: Text entity transforms settle between text nodes of other formats (#9686) ([#9702](https://github.com/meta/lexical/pull/9702)) Gerard Rovira
- [lexical-text][lexical-playground] Bug Fix: Text entity transforms settle between text nodes of other formats ([#9686](https://github.com/meta/lexical/pull/9686)) Gerard Rovira
- [lexical-y][lexical-website] Bug Fix: A binding releases the keeps it set again after a clear when it stops ([#9698](https://github.com/meta/lexical/pull/9698)) Gerard Rovira
- [lexical-y] Bug Fix: A write recovered from after it failed part way does not repeat what it stored ([#9697](https://github.com/meta/lexical/pull/9697)) Gerard Rovira
- [lexical-y] Bug Fix: An undo that ends a restored run links its null to the items the store holds ([#9696](https://github.com/meta/lexical/pull/9696)) Gerard Rovira
- [lexical-y] Bug Fix: A run ends in its own container, and no item is linked next to an item of another container ([#9693](https://github.com/meta/lexical/pull/9693)) Gerard Rovira
- [lexical-y] Chore: Pin the open undo-restore cases (#9689, #9690) and record the #9671/#9599 rules' trade (D95) ([#9691](https://github.com/meta/lexical/pull/9691)) Gerard Rovira
- [lexical-website][lexical-y] Documentation Update: Check an agent's edit on the current state, then apply it there ([#9688](https://github.com/meta/lexical/pull/9688)) Gerard Rovira
- [lexical-website][lexical-y] Documentation Update: Record the 10/31 decisions on undo presses, list numbering, overlapping formats, rewritten words and provider ordering ([#9685](https://github.com/meta/lexical/pull/9685)) Gerard Rovira
- [lexical-y] Chore: Point the known-failure tests at open issues ([#9684](https://github.com/meta/lexical/pull/9684)) Gerard Rovira
- [lexical-y] Bug Fix: A delete keeps every format item it leaves (D86), and a client keeps its own format items from garbage collection while they are undoable (D88) ([#9679](https://github.com/meta/lexical/pull/9679)) Gerard Rovira
- [lexical-website][lexical-y] Bug Fix: Keep every unchanged word between two changes of text set with setTextContent ([#9667](https://github.com/meta/lexical/pull/9667)) Gerard Rovira
- [lexical-selection] Bug Fix: Wrap a block leaf in an element that is not a block container on its own ([#9664](https://github.com/meta/lexical/pull/9664)) Gerard Rovira
- [lexical][lexical-clipboard][lexical-website][lexical-y] Bug Fix: Keep a link a collaborator removes removed when another collaborator formats text covering it ([#9601](https://github.com/meta/lexical/pull/9601)) Gerard Rovira
- [lexical-website][lexical-y] Bug Fix: Place an edit of set text at a word edge when the caret is past it ([#9657](https://github.com/meta/lexical/pull/9657)) Gerard Rovira
- [lexical-html] Bug Fix: Keep the id of a list item that only wraps a nested list through an HTML round trip ([#9648](https://github.com/meta/lexical/pull/9648)) Gerard Rovira
- [lexical-y] Chore: Time the long remade line tests on the faster of two runs of each length ([#9659](https://github.com/meta/lexical/pull/9659)) Gerard Rovira
- [lexical-website][lexical-y] Documentation Update: Say what the word edit cap of text made again counts, how repeated words are kept, and drop the 30 ms figure ([#9652](https://github.com/meta/lexical/pull/9652)) Gerard Rovira
- [lexical-markdown] Bug Fix: Escape a literal bracket only where it would start a link ([#9600](https://github.com/meta/lexical/pull/9600)) Gerard Rovira
- [lexical-y] Chore: Add exact restored-extent cases for undoing a value's removal, with the ones main fails as expected failures ([#9640](https://github.com/meta/lexical/pull/9640)) Gerard Rovira
- [lexical-website][lexical-y] Bug Fix: Place an insertion or a deletion of text set without a caret at a word edge ([#9641](https://github.com/meta/lexical/pull/9641)) Gerard Rovira
- [lexical-y] Chore: Pin #9632 and the follow-up reply loops in regression tests ([#9642](https://github.com/meta/lexical/pull/9642)) Gerard Rovira
- [lexical-y] Chore: Add the tests of the parked keep-ends pull request, with main's failures as expected failures ([#9631](https://github.com/meta/lexical/pull/9631)) Gerard Rovira
- [lexical-website][lexical-y] Bug Fix: Keep every unchanged word of a line whose text nodes an update makes again with several words changed ([#9625](https://github.com/meta/lexical/pull/9625)) Gerard Rovira
- [lexical-selection][lexical-y] Bug Fix: Keep nested inline elements and OverflowNode in the block $wrapNodes wraps ([#9618](https://github.com/meta/lexical/pull/9618)) Gerard Rovira
- [lexical][lexical-extension][lexical-selection] Bug Fix: Fill an empty declared container in $setBlocksType whichever end of the range is in it ([#9616](https://github.com/meta/lexical/pull/9616)) Gerard Rovira
- [lexical-y] Chore: Type SUPPORTED_YJS_VERSION as a string, and keep the playground's @y/y pin in step ([#9615](https://github.com/meta/lexical/pull/9615)) Gerard Rovira
- [lexical-y] Chore: Vary the inline content of the paragraphs StructuralCommands acts on ([#9613](https://github.com/meta/lexical/pull/9613)) Gerard Rovira
- [lexical-mark][lexical-website] Documentation Update: Bring the collaboration docs up to date with merged @lexical/y ([#9536](https://github.com/meta/lexical/pull/9536)) Gerard Rovira
- [lexical-y] Bug Fix: Keep a range selection when a collaborator's change splits or shortens its text node ([#9535](https://github.com/meta/lexical/pull/9535)) Gerard Rovira
- [lexical][lexical-extension][lexical-list][lexical-markdown][lexical-mdast][lexical-selection][lexical-utils][lexical-website][lexical-y] Feature: Treat a node that declares children: 'block' as a block container for structural commands under NodeStructureExtension ([#9590](https://github.com/meta/lexical/pull/9590)) Gerard Rovira
- [lexical-y][lexical-website] Feature: Refuse to run against a Yjs other than the one @lexical/y supports ([#9607](https://github.com/meta/lexical/pull/9607)) Gerard Rovira
- [lexical-y] Bug Fix: Keep a caret in an empty line at its start when a collaborator types there ([#9549](https://github.com/meta/lexical/pull/9549)) Gerard Rovira
- [lexical-y] Chore: Add undo run-end, own-run restore end and run-sequence cases, with the ones main fails as expected failures ([#9605](https://github.com/meta/lexical/pull/9605)) Gerard Rovira
- [lexical][lexical-mark] Bug Fix: Keep the textFormat and textStyle of elements a full reconcile does not change ([#9553](https://github.com/meta/lexical/pull/9553)) Gerard Rovira
- [lexical-y] Chore: Test that internal writes of node attributes go through Seen ([#9550](https://github.com/meta/lexical/pull/9550)) Gerard Rovira
- [lexical-y] Documentation Update: Add five open questions to the decision register and update the comment-spread row ([#9611](https://github.com/meta/lexical/pull/9611)) Gerard Rovira
- [lexical-website][lexical-y] Bug Fix: Keep the common start and end of a line whose text nodes an update makes again with other text ([#9598](https://github.com/meta/lexical/pull/9598)) Gerard Rovira
- [lexical-website] Documentation Update: Warn next to the @lexical/y setup that initial content must match, and show remote cursors and teardown ([#9546](https://github.com/meta/lexical/pull/9546)) Gerard Rovira
- [lexical-y] Bug Fix: A read never drops a node the document still holds ([#9557](https://github.com/meta/lexical/pull/9557)) Gerard Rovira
- [lexical-y][lexical-website] Bug Fix: Two clients initializing a nested or emptied root write the initial content once ([#9559](https://github.com/meta/lexical/pull/9559)) Gerard Rovira
- [lexical-y] Bug Fix: A read-only client keeps reading remote changes after it refuses a local update ([#9552](https://github.com/meta/lexical/pull/9552)) Gerard Rovira
- [lexical-y] Refactor: Split BlockIdSettler#$placeUnit by the kind of block it settles ([#9542](https://github.com/meta/lexical/pull/9542)) Gerard Rovira
- [lexical-website] Documentation Update: Add the limit of text nodes made again with other text to the @lexical/y docs ([#9556](https://github.com/meta/lexical/pull/9556)) Gerard Rovira
- [lexical-website] Documentation Update: Say which collaboration pages are about @lexical/yjs, and point to the @lexical/y equivalents ([#9547](https://github.com/meta/lexical/pull/9547)) Gerard Rovira
- [lexical-y] Refactor: One ordered lookup for where an item takes its group's fields ([#9554](https://github.com/meta/lexical/pull/9554)) Gerard Rovira
- [lexical-y] Bug Fix: Leave a line without a marker as it is under unrelated edits, and keep a caret on it ([#9544](https://github.com/meta/lexical/pull/9544)) Gerard Rovira
- [lexical-y] Bug Fix: Declare LAYOUT_VERSION as 2 and export YWarningData in the Flow types ([#9538](https://github.com/meta/lexical/pull/9538)) Gerard Rovira
- [lexical-y] Refactor: One module answers what a binding's editor sees of Yjs ([#9533](https://github.com/meta/lexical/pull/9533)) Gerard Rovira
- [lexical-y] Refactor: Name the three questions read only answers ([#9541](https://github.com/meta/lexical/pull/9541)) Gerard Rovira
- [lexical-website] Documentation Update: Say that short pkg.pr.new URLs make npm ls report lexical invalid ([#9551](https://github.com/meta/lexical/pull/9551)) Gerard Rovira
- [lexical-website][lexical-y] Bug Fix: Say why and what to do in the messages of warnings that open a document read only ([#9543](https://github.com/meta/lexical/pull/9543)) Gerard Rovira
- [lexical] Bug Fix: Compute the document's text on commit only when a text content listener is registered ([#9548](https://github.com/meta/lexical/pull/9548)) Gerard Rovira
- [lexical-table][lexical-y] Bug Fix: Pad a table's rows again when an edit removes cells from some of them ([#9539](https://github.com/meta/lexical/pull/9539)) Gerard Rovira
- [lexical-website][lexical-y] Documentation Update: Say which list conversions are moves, and add an undo race and a join race to the @lexical/y limits ([#9569](https://github.com/meta/lexical/pull/9569)) Gerard Rovira
- [lexical-y] Chore: Test contracts over catalogs of node shapes, block id formats and configurations ([#9588](https://github.com/meta/lexical/pull/9588)) Gerard Rovira
- [lexical-y] Documentation Update: Decision register and agent guide for @lexical/y ([#9594](https://github.com/meta/lexical/pull/9594)) Gerard Rovira
- [lexical-mdast][lexical-y] Chore: Give slow tests a timeout that holds under parallel load, and measure the follow-up check's cost against a smaller document ([#9576](https://github.com/meta/lexical/pull/9576)) Gerard Rovira
- [lexical-y] Chore: Cover the schema version gate's remaining paths, and update stale test comments ([#9537](https://github.com/meta/lexical/pull/9537)) Gerard Rovira
- [lexical-y] Bug Fix: Keep a composition going on after the composer's own text when a collaborator's text comes in before it ([#9555](https://github.com/meta/lexical/pull/9555)) Gerard Rovira
- [lexical-y] Bug Fix: Keep a node Lexical keeps apart what it is when it is written next to a collaborator's node that is undone ([#9578](https://github.com/meta/lexical/pull/9578)) Gerard Rovira
- [lexical-y] Bug Fix: Keep the characters next to a paste in a line a transform makes again ([#9585](https://github.com/meta/lexical/pull/9585)) Gerard Rovira
- [lexical-mark] Bug Fix: Give text an input method composes over a selection the ids all of the replaced text had ([#9540](https://github.com/meta/lexical/pull/9540)) Gerard Rovira
- [lexical-y] Chore: Run the fuzz seeds and composition cases whose known failures no longer happen ([#9574](https://github.com/meta/lexical/pull/9574)) Gerard Rovira
- [lexical][lexical-extension][lexical-html][lexical-website][lexical-y] Feature: Block handles, short ids to show blocks to a model ([#9531](https://github.com/meta/lexical/pull/9531)) Gerard Rovira
- [lexical-website][lexical-y] Documentation Update: Make the @lexical/y install steps work today, and say what a relay needs ([#9534](https://github.com/meta/lexical/pull/9534)) Gerard Rovira
- [lexical-yjs] Bug Fix: Map an equal subtree whole when collaboration v2 writes a local change ([#9584](https://github.com/meta/lexical/pull/9584)) Gerard Rovira
- [lexical-website] Documentation Update: Show agent edits by block id on a server that check their targets and edit text in place ([#9545](https://github.com/meta/lexical/pull/9545)) Gerard Rovira
- [lexical-y] Bug Fix: Keep the text before the node being composed in a code token split by comment ids ([#9580](https://github.com/meta/lexical/pull/9580)) Gerard Rovira
- [lexical-y] Bug Fix: Number the list items of a freshly bound editor right away when the document holds a block with a named slot ([#9573](https://github.com/meta/lexical/pull/9573)) Gerard Rovira
- [lexical][lexical-markdown][lexical-selection] Bug Fix: Keep Markdown export's format markers balanced around formatted whitespace, in linear time ([#9420](https://github.com/meta/lexical/pull/9420)) fixfon
- [lexical-playground][lexical-website][lexical-y] Feature: Keep a bound editor showing what the document holds, and open documents a newer app version wrote read only ([#9510](https://github.com/meta/lexical/pull/9510)) Gerard Rovira
- [lexical-playground][lexical-website][lexical-y] Bug Fix: Hold back remote changes to the line being composed until the composition ends ([#9507](https://github.com/meta/lexical/pull/9507)) Gerard Rovira
- [lexical-website][lexical-y] Bug Fix: Keep the fields an older client does not know in a block it moves ([#9527](https://github.com/meta/lexical/pull/9527)) Gerard Rovira
- [lexical-website][lexical-y] Bug Fix: An older client keeps the fields and content it cannot read ([#9504](https://github.com/meta/lexical/pull/9504)) Gerard Rovira
- [lexical-website][lexical-y] Bug Fix: Write a block reorder as a move of the block Lexical moved ([#9502](https://github.com/meta/lexical/pull/9502)) Gerard Rovira
- [lexical-y][lexical-website] Bug Fix: Keep $initialEditorState out of documents that have content ([#9508](https://github.com/meta/lexical/pull/9508)) Gerard Rovira
- [lexical-website][lexical-y] Bug Fix: Stop a format, comment or link from spreading to the end of the document after an undo or delete races an edit inside it ([#9505](https://github.com/meta/lexical/pull/9505)) Gerard Rovira
- [lexical-y] Bug Fix: Keep a rewrite's unchanged characters next to a word that was a node of its own ([#9522](https://github.com/meta/lexical/pull/9522)) Gerard Rovira
- [lexical-compiler][lexical-mark][lexical-website] Feature: mark flavors, one MarkStateExtension per kind of annotation ([#9496](https://github.com/meta/lexical/pull/9496)) Gerard Rovira
- [lexical-y] Bug Fix: Write a local update made before an unread remote change on the document it was made on ([#9523](https://github.com/meta/lexical/pull/9523)) Gerard Rovira
- [lexical][lexical-y] Bug Fix: Discard an update that throws when onError rethrows its error ([#9509](https://github.com/meta/lexical/pull/9509)) Gerard Rovira
- [lexical-code-prism][lexical-code-shiki][lexical-mark][lexical-website][lexical-y] Bug Fix: Keep comment ids and NodeState when a block change moves or re-creates text ([#9503](https://github.com/meta/lexical/pull/9503)) Gerard Rovira
- [lexical-mark][lexical-website] Feature: isMarkIDShown filter for MarkStateExtension ([#9489](https://github.com/meta/lexical/pull/9489)) Gerard Rovira
- [lexical-markdown] Bug Fix: Round-trip link titles and destinations through Markdown ([#9464](https://github.com/meta/lexical/pull/9464)) clean99
- [lexical] Bug Fix: Keep the deprecated unchecked node type arguments in the Flow declarations ([#9529](https://github.com/meta/lexical/pull/9529)) Sherry
- [lexical][lexical-text][lexical-y] Feature: Record text entity grows and remakes as moves and retypes for @lexical/y ([#9483](https://github.com/meta/lexical/pull/9483)) Gerard Rovira
- [lexical-markdown] Bug Fix: Don't pad an inline code span made only of spaces ([#9488](https://github.com/meta/lexical/pull/9488)) kevin
- [lexical-table][lexical-y] Bug Fix: Don't throw when a table exists before its DOM ([#9501](https://github.com/meta/lexical/pull/9501)) Gerard Rovira
- [*] Chore: Point CI, release tooling, docs and links at meta/lexical after the org rename ([#9497](https://github.com/meta/lexical/pull/9497)) Gerard Rovira
- [*] Chore: Point package repository links at meta/lexical after the org rename ([#9498](https://github.com/meta/lexical/pull/9498)) Gerard Rovira
- [lexical-devtools] Bug Fix: Drop the tabs permission so the Chrome Web Store accepts the extension ([#9500](https://github.com/meta/lexical/pull/9500)) Gerard Rovira
- [lexical-website][lexical-y] Feature: Store set-valued NodeState one format per member ([#9439](https://github.com/meta/lexical/pull/9439)) Gerard Rovira
- [lexical-playground] Feature: Collab Y (@lexical/y) mode in the playground, with e2e specs ([#9438](https://github.com/meta/lexical/pull/9438)) Gerard Rovira
- [lexical-devtools][lexical-website][lexical-y] Feature: Experimental server-side editing API (@lexical/y/headless) ([#9437](https://github.com/meta/lexical/pull/9437)) Gerard Rovira
- [lexical][lexical-devtools][lexical-extension][lexical-list][lexical-website][lexical-y][lexical-yjs] Feature: @lexical/y, an experimental Yjs 14 collaboration binding ([#9400](https://github.com/meta/lexical/pull/9400)) Gerard Rovira
- [lexical-website] Documentation Update: Backfill breaking changes, behavior changes and deprecations into CHANGELOG.md for v0.23 to v0.52, add an Upgrading page ([#9359](https://github.com/meta/lexical/pull/9359)) Gerard Rovira

## v0.53.0 (2026-10-28)

### Breaking changes

- **lexical, @lexical/clipboard, @lexical/selection, @lexical/table**: Let mouse drags select across inline decorators; `ElementNode.reconcileObservedMutation` restores the committed children's DOM ([#9329](https://github.com/meta/lexical/pull/9329))

  A drag over an inline decorator (an image, equation or mention) now moves the selection past it, and clicks beside such a decorator at a line break land on the right line.

  Migration: `ElementNode.reconcileObservedMutation` (`@internal`) puts back the DOM of the element's committed children, from the latest reconciled state, rather than the children of the update it is called in. Code that calls it inside an update to render that update's children must place those children's DOM itself, for example from `editor.getElementByKey()`.

  Detect: calls to `reconcileObservedMutation`.

  Codemod: none.

- **@lexical/mdast**: `MdastTableExtension` reads and writes GFM tables, and stores column alignment as the cell paragraphs' format instead of the `mdastTableAlign` NodeState ([#9478](https://github.com/meta/lexical/pull/9478))

  Import pads or truncates body rows to the header row's cell count, reads `\|` and raw `<br>` in cells, and turns column alignment into the element format of each cell's paragraph. Export writes any table as a GFM table: multi-block cells as lines joined by `<br>`, merged and ragged cells padded, blocks with no inline form after the table, and pipes escaped.

  Migration: read and set column alignment through the element format of the paragraphs in the column's cells instead of the `mdastTableAlign` NodeState. Editor states serialized with `mdastTableAlign` lose their column alignment on load; re-import them from Markdown to recover it.

  Detect: uses of `mdastTableAlign`, or stored editor state JSON containing `mdastTableAlign`.

  Codemod: none.

- **@lexical/code-core, @lexical/code-shiki, @lexical/html, @lexical/link, @lexical/list, @lexical/mdast, @lexical/rich-text, @lexical/table**: Remove the extensions deprecated in v0.52.0 and earlier ([#9316](https://github.com/meta/lexical/pull/9316))

  The deprecated import and alias extensions are removed. The `*ImportRules`
  arrays, including `HorizontalRuleImportRules`, stay.

  Migration: replace each removed export with its successor.

  | Removed | Use instead |
  | --- | --- |
  | `CodeImportExtension` (`@lexical/code-core`) | `CodeExtension` |
  | `CodeHighlighterShikiExtension`, `CodeHighlighterShikiConfig` (`@lexical/code-shiki`) | `CodeShikiExtension` with `{tokenizer}` |
  | `HorizontalRuleImportExtension` (`@lexical/html`) | `HorizontalRuleExtension` plus an extension that brings in `CoreImportExtension` |
  | `LinkImportExtension` (`@lexical/link`) | `LinkExtension` |
  | `ListImportExtension` (`@lexical/list`) | `ListExtension` |
  | `RichTextImportExtension` (`@lexical/rich-text`) | `RichTextExtension` |
  | `TableImportExtension` (`@lexical/table`) | `TableExtension` |
  | `MdastImportExtension`, `MdastExportExtension` (`@lexical/mdast`) | `MdastExtension` |
  | `MdastImportExtensionOutput`, `MdastExportExtensionOutput` (`@lexical/mdast`) | `MdastExtensionOutput` |

  Detect: imports of any name in the table above.

  Codemod: none; each is a rename of an import and its use.

- **lexical**: Remove the deprecated unchecked type arguments from node traversal and key lookup ([#9479](https://github.com/meta/lexical/pull/9479))

  The generic overloads that let callers claim an arbitrary node subclass without checking it are removed from TypeScript and Flow. The methods themselves and their runtime behavior are unchanged, and safe generics whose inputs establish the result type remain.

  Migration: remove the explicit type argument and narrow the result with a node guard before using subclass-specific methods.

  ```ts
  // Before
  const parent = node.getParentOrThrow<ListItemNode>();
  // After
  const parent = node.getParentOrThrow();
  if (!$isListItemNode(parent)) {
    return;
  }
  ```

  Detect: an explicit type argument on `getParent`, `getParentOrThrow`, `getPreviousSibling`, `getPreviousSiblings`, `getNextSibling`, `getNextSiblings`, `getChildren`, `getFirstChild`, `getFirstChildOrThrow`, `getLastChild`, `getLastChildOrThrow`, `getChildAtIndex`, `getFirstDescendant`, `getLastDescendant`, `getDescendantByIndex`, `$getNodeByKey` or `$getNodeByKeyOrThrow`; TypeScript reports these as errors after upgrading.

  Codemod: none; each call site needs a guard that fits its context.

### Behavior changes

- **@lexical/link**: `ClickableLinkExtension` accepts `getWindow(editor)`, and a nested editor's links are handled only by that editor ([#9360](https://github.com/meta/lexical/pull/9360))

  `getWindow` lets an editor inside an iframe navigate in its own window, or return `null` to leave the click unhandled. The default is still the global window.

  Verify: clicks on links inside nested editors, which no longer also run the parent editor's handler.

- **@lexical/link**: Open new-tab links from `ClickableLinkPlugin` / `registerClickableLink` without `window.opener` ([#9303](https://github.com/meta/lexical/pull/9303))

  This prevents the opened page from navigating the editor's tab (reverse tabnabbing). Same-tab opens are unchanged.

  Verify: pages opened from editor links that relied on `window.opener`.

- **@lexical/code-core**: Normalize imported code block content to code lines, tabs and line breaks ([#9272](https://github.com/meta/lexical/pull/9272))

  Applies to the experimental HTML import pipeline; nested paragraphs, headings and links inside imported code no longer end up inside a `CodeNode`.

  Verify: HTML import of code blocks that contain paragraphs, headings or links (snapshots of the imported tree change).

- **@lexical/markdown**: Markdown import keeps backslashes in leading code spans and unescapes text only once ([#9396](https://github.com/meta/lexical/pull/9396))

  Verify: Markdown import of text with backslash escapes and inline code.

- **@lexical/markdown**: Markdown export escapes literal text so it does not become HTML, character references or links when parsed again ([#9481](https://github.com/meta/lexical/pull/9481))

  Literal brackets and significant `<` and `&` characters are escaped, using numeric references where that keeps adjacent emphasis intact; ordinary text such as `AT&T` and `a < b` is unchanged. Import decodes backslash escapes and decimal or hexadecimal character references in one pass, and link labels respect escaped brackets and code spans.

  Verify: Markdown export snapshots of text containing `[`, `]`, `<` or `&`.

- **@lexical/mdast**: Keep consecutive and leading line breaks in a Markdown round trip ([#9392](https://github.com/meta/lexical/pull/9392))

  Such breaks now export as hard breaks (`\` and a newline) instead of plain newlines.

  Verify: Markdown export of paragraphs with adjacent or leading line breaks.

- **@lexical/react**: A non-editable `ContentEditable` no longer renders `role="textbox"` or widget-only ARIA attributes ([#9270](https://github.com/meta/lexical/pull/9270))

  Verify: accessibility snapshots and selectors that relied on `role="textbox"` for read-only editors.

- **lexical, @lexical/selection**: Preserve selected text and formatting at range boundaries; `$patchStyleText` styles the selection it is given ([#9261](https://github.com/meta/lexical/pull/9261))

  Equivalent element and text endpoints now select, copy and extract the same text, and `$patchStyleText(selection, patch)` styles `selection` even when another selection is active.

  Verify: code that calls `$patchStyleText` with a selection other than the active one, and tests that assert on text extracted or copied from element-boundary selections.

- **lexical, @lexical/react**: Do not read `Math.random()` while rendering on the server ([#9319](https://github.com/meta/lexical/pull/9319))

  Without a DOM, editor keys and namespaces come from a counter, and `LexicalCollaboration` uses a fixed name and color, so server prerenders (such as Next.js with `cacheComponents`) no longer need a `Suspense` boundary around the composer. Browser behavior is unchanged.

  Verify: server-rendering code that reads `editor.getKey()` or the default namespace, which are now `s1`, `s2`, ... without a DOM.

### Features

- **@lexical/react**: `LexicalAutoEmbedPlugin` accepts `$disableMenuFor` to suppress the embed menu for a matched link ([#9365](https://github.com/meta/lexical/pull/9365))

- **@lexical/extension, @lexical/html**: Experimental `BlockIdExtension` and `BlockIdHTMLExtension` for stable block ids ([#9421](https://github.com/meta/lexical/pull/9421))

  `BlockIdExtension` gives each block an id that survives serialization, reloads, undo/redo, the Lexical clipboard and collaboration, so code outside the editor (an agent, a server pipeline) can address blocks directly. The id is NodeState (`blockIdState`), serialized as `"$": {"blockId": "…"}`. `BlockIdHTMLExtension`, imported from its own entry point `@lexical/html/BlockIdHTMLExtension` (#9474) so that the rest of `@lexical/html` does not pull in the block id implementation, carries the ids through HTML export and import. Both are opt-in; editors that do not register them are unchanged.

- **@lexical/clipboard**: Clipboard import middleware can pass replaced data and selection to `$next(data, selection)` ([#9312](https://github.com/meta/lexical/pull/9312))

  `$next()` with no arguments behaves as before. Passing arguments replaces
  the data and selection for the remaining handlers of that MIME type, for
  example to clean up pasted HTML before Lexical imports it.

- **lexical, @lexical/compiler, @lexical/fast-check, @lexical/mark**: Experimental set-valued NodeState (`arraySetValue`) and `MarkStateExtension` ([#9380](https://github.com/meta/lexical/pull/9380))

  `arraySetValue(item)` declares a state whose value is a frozen, sorted, deduplicated array of strings, and `$setState` keeps such values canonical. `MarkStateExtension` in `@lexical/mark` uses it to store mark ids on the leaves they cover instead of in `MarkNode` wrappers, so overlapping marks need no tree restructuring and ids travel with the text. Existing states and `MarkNode` are unchanged.

- **lexical, @lexical/code-core, @lexical/extension, @lexical/link, @lexical/list, @lexical/mark, @lexical/mdast, @lexical/rich-text, @lexical/table**: Experimental node structure keys in `$config` (`inline`, `children`, `mergeAdjacent`, `derived`) and an opt-in `NodeStructureExtension` ([#9452](https://github.com/meta/lexical/pull/9452))

  Classes can declare what they may hold and when adjacent siblings are the same thing, so importers, serializers and storage layers can read rules that used to live only in transforms. `getDeclaredNodeStructure(klass)` reads the declarations, and `NodeStructureExtension` in `@lexical/extension` enforces them. The built-in nodes declare their structure; behavior without the extension is unchanged.

### Fixes

- **@lexical/react**: `LexicalAutoEmbedPlugin` ignores `parseUrl` results for links that were removed or changed while parsing ([#9331](https://github.com/meta/lexical/pull/9331))

- **lexical**: Preserve sibling links and selections when caret operations move or replace nodes ([#9262](https://github.com/meta/lexical/pull/9262))

- **@lexical/code-prism, @lexical/code-shiki**: Tab no longer throws in a code block whose language the highlighter does not know ([#9472](https://github.com/meta/lexical/pull/9472))

  The highlighters now split such a block into the flat `CodeHighlightNode`, `TabNode` and `LineBreakNode` structure the indentation handlers expect.

- **lexical**: Keep update listeners in commit order when `editor.read()` runs during listener dispatch ([#9335](https://github.com/meta/lexical/pull/9335))

  Collaboration (Yjs) and history no longer receive commits out of order, which could drop content from the shared document.

- **lexical**: Composing text (IME, dead keys) into a `TextNode` subclass keeps its type, key and node state ([#9291](https://github.com/meta/lexical/pull/9291))

- **lexical**: `$getRoot().getTextContent()` and text content listeners honor element `getTextContent()` overrides after reconciliation ([#9260](https://github.com/meta/lexical/pull/9260))

- **@lexical/plain-text, @lexical/rich-text**: Leave a copy, cut or paste inside a decorator's own input to that input ([#9288](https://github.com/meta/lexical/pull/9288))

- **lexical**: The Flow types of `registerEventListener` and `registerEventListeners` no longer depend on a specific DOM libdef ([#9258](https://github.com/meta/lexical/pull/9258))

  Flow projects using the default DOM library definition of Flow 0.333 and later no longer get `cannot-resolve-name` errors.

- **@lexical/rich-text**: Enter in a heading after a line break or an inline decorator splits the heading instead of turning the start into a paragraph ([#9295](https://github.com/meta/lexical/pull/9295))

- **@lexical/history**: An update tagged `HISTORY_PUSH_TAG` always pushes its own undo entry, even when its only dirty leaf is an unchanged `TextNode` ([#9218](https://github.com/meta/lexical/pull/9218))

- **lexical**: Markdown shortcuts no longer leave the closing delimiter behind in editors mounted in an iframe ([#9352](https://github.com/meta/lexical/pull/9352))

- **lexical**: Stop the page jumping when tapping a decorator, such as an image, on iOS ([#9325](https://github.com/meta/lexical/pull/9325))

- **@lexical/table**: Double-tapping an empty table cell on iOS keeps the selection inside the cell ([#9267](https://github.com/meta/lexical/pull/9267))

- **@lexical/rich-text**: Allow native iOS text drops that arrive as `text/plain` files ([#9320](https://github.com/meta/lexical/pull/9320))

  `DRAG_DROP_PASTE` handlers still get the first chance to handle the drop.

- **lexical**: Deleting a line that starts with an inline decorator keeps the line break before it ([#9301](https://github.com/meta/lexical/pull/9301))

- **lexical**: Write the managed line break selectors so jsdom 26 and older can parse them ([#9372](https://github.com/meta/lexical/pull/9372))

- **@lexical/markdown**: Markdown import reads an out-of-range decimal character reference as U+FFFD instead of throwing ([#9388](https://github.com/meta/lexical/pull/9388))

- **@lexical/table**: Leave clicks on a nested editor's table to that editor ([#9356](https://github.com/meta/lexical/pull/9356))

- **lexical**: Setting a NodeState key that is still in `unknownState` drops its JSON copy, so removing the value takes effect ([#9468](https://github.com/meta/lexical/pull/9468))

- **@lexical/utils**: `positionNodeOnRange` no longer loops forever once its root element is detached from the document ([#9358](https://github.com/meta/lexical/pull/9358))

- **@lexical/table**: Table commands repair a ragged table instead of throwing ([#9375](https://github.com/meta/lexical/pull/9375))

  Inserting or deleting rows and columns, merging and unmerging cells, and pasting a table into a table first pad short rows, the same repair the `TableNode` transform does. Collaborative edits applied with `skipTransforms` can leave a table ragged.

- **lexical**: Moving a child into an earlier sibling and inserting into its old parent in one update no longer misorders or rebuilds the DOM ([#9302](https://github.com/meta/lexical/pull/9302))

- **@lexical/list**: Removing a list keeps a caret that was after an inline decorator in place ([#9300](https://github.com/meta/lexical/pull/9300))

- **lexical**: A `SELECTION_CHANGE_COMMAND` listener that restates the selection no longer suppresses the next notification ([#9328](https://github.com/meta/lexical/pull/9328))

- **lexical**: Fix a crash when inserting a paragraph over a range that ends in styled text followed by a link ([#9263](https://github.com/meta/lexical/pull/9263))

- **lexical, @lexical/rich-text**: Keep selections and deletions inside slot boundaries, including slots of the root and nested slots ([#9373](https://github.com/meta/lexical/pull/9373))

- **lexical**: Keep the root text content correct after repeated edits inside slots, and read the DOM caret on keydown ([#9283](https://github.com/meta/lexical/pull/9283))

- **lexical**: Deleting to a soft-wrapped line boundary keeps inline decorators on the neighboring line ([#9321](https://github.com/meta/lexical/pull/9321))

- **lexical**: Keep Chromium spellcheck underlines when the reconciler changes a text node's text ([#9354](https://github.com/meta/lexical/pull/9354))

  The reconciler writes only the changed part of the text to the DOM instead of replacing the whole string.

- **lexical**: The missing node error names the node and explains how to guard a stale node reference ([#9366](https://github.com/meta/lexical/pull/9366))

- **lexical**: Ignore `selectionchange` events from unfocused inputs and textareas, which cleared a focused editor's pending formatting ([#9477](https://github.com/meta/lexical/pull/9477))

- **@lexical/link**: `$toggleLink(null)` no longer throws when the selection only touches a link's edge ([#9412](https://github.com/meta/lexical/pull/9412))

- **@lexical/extension**: `NormalizeTripleClickSelectionExtension` trims a triple-click overselection however late the selection change arrives ([#9317](https://github.com/meta/lexical/pull/9317))

- **@lexical/react**: `LexicalTypeaheadMenuPlugin` ignores an asynchronous `onClose` that finishes after a newer query opened ([#9332](https://github.com/meta/lexical/pull/9332))

- **lexical**: Finish a cancelled IME composition in desktop WebKit, so the next Enter reaches `KEY_ENTER_COMMAND` ([#9362](https://github.com/meta/lexical/pull/9362))

### Performance

- **lexical**: Garbage collection no longer walks a detached subtree once per dirty ancestor ([#9264](https://github.com/meta/lexical/pull/9264))

- **lexical, @lexical/yjs**: Re-create only the children that moved when syncing an element's children to Yjs ([#9349](https://github.com/meta/lexical/pull/9349))

  Siblings keep their Yjs identities, so concurrent edits to them are not lost, and moving one paragraph in a long document no longer re-creates every paragraph in between.

### Other

- **lexical**: The `lexical` package includes CHANGELOG.md, so the release history is available at node_modules/lexical/CHANGELOG.md ([#9357](https://github.com/meta/lexical/pull/9357))

### Contributors

@abhinavs1920, @Tabisharaza, @zurfyx, @etrepum, @maximilliangrand, @mbret, @Vedthakar, @rinarakaki, @vijayojha89, @potatowagon, @ump45nose, @hossiendehghan989, @WeAreResilience, @kevin9327, @unknownhackerworld, @Thanatos9404, @pataar, @followdarko, @badcuban, @justinchen13, @adstep

### All changes

- [lexical][lexical-website] Chore: Changesets-based CHANGELOG with migration notes, plus changesets for everything since v0.52.0 ([#9357](https://github.com/meta/lexical/pull/9357)) Gerard Rovira
- [lexical-markdown] Bug Fix: Preserve literal text and escaped link brackets in Markdown round trips ([#9481](https://github.com/meta/lexical/pull/9481)) Bob Ippolito
- [lexical-html][lexical-website] Breaking change: give BlockIdHTMLExtension its own entry point ([#9474](https://github.com/meta/lexical/pull/9474)) Sherry
- [lexical] Breaking Change: Remove deprecated unchecked node type arguments ([#9479](https://github.com/meta/lexical/pull/9479)) Bob Ippolito
- [scripts] Chore: Map the bare __tests__/utils alias to the index module only ([#9482](https://github.com/meta/lexical/pull/9482)) Gerard Rovira
- [lexical-plain-text][lexical-rich-text] Bug Fix: Leave a copy, cut or paste in a decorator's input to the input ([#9288](https://github.com/meta/lexical/pull/9288)) Rin Arakaki
- build(deps): bump happy-dom from 20.9.0 to 21.0.4 ([#9456](https://github.com/meta/lexical/pull/9456)) dependabot[bot]
- [lexical-mdast][lexical-website] Feature: GFM tables in @lexical/mdast ([#9478](https://github.com/meta/lexical/pull/9478)) Bob Ippolito
- [lexical-code-prism][lexical-code-shiki] Bug Fix: Tab in a code block whose language the highlighter does not know ([#9472](https://github.com/meta/lexical/pull/9472)) Gerard Rovira
- [lexical] Bug Fix: Setting a NodeState key that is still in unknownState no longer leaves the JSON copy behind ([#9468](https://github.com/meta/lexical/pull/9468)) Gerard Rovira
- [lexical] Bug Fix: Ignore text-control selectionchange events ([#9477](https://github.com/meta/lexical/pull/9477)) Bob Ippolito
- [lexical-devtools] Documentation Update: Document Chrome service account key rotation ([#9473](https://github.com/meta/lexical/pull/9473)) Sherry
- [lexical-devtools][lexical-website] Chore: Remove Safari publishing (taken down from the Mac App Store) ([#9457](https://github.com/meta/lexical/pull/9457)) Sherry
- [lexical-devtools] Documentation Update: refresh marketplace access docs and document publishing credentials ([#9330](https://github.com/meta/lexical/pull/9330)) Sherry
- [lexical-extension][lexical-html][lexical-yjs][lexical-website][lexical-devtools] Feature: Stable block ids (BlockIdExtension) ([#9421](https://github.com/meta/lexical/pull/9421)) Gerard Rovira
- [lexical][lexical-compiler][lexical-fast-check][lexical-mark][lexical-website][lexical-yjs] Feature: Experimental MarkStateExtension and set-valued NodeState with arraySetValue ([#9380](https://github.com/meta/lexical/pull/9380)) Gerard Rovira
- [lexical][lexical-code-core][lexical-devtools][lexical-extension][lexical-link][lexical-list][lexical-mark][lexical-mdast][lexical-rich-text][lexical-table][lexical-website] Feature: Experimental node structure in $config (inline, children, mergeAdjacent, derived) and an opt-in NodeStructureExtension ([#9452](https://github.com/meta/lexical/pull/9452)) Gerard Rovira
- [lexical-table][lexical-website] Bug Fix: Table commands throw or misbehave on a ragged table ([#9375](https://github.com/meta/lexical/pull/9375)) Gerard Rovira
- [lexical-link] Bug Fix: Fix $toggleLink(null) crash when the selection touches a link boundary ([#9412](https://github.com/meta/lexical/pull/9412)) Gerard Rovira
- [lexical-history] Bug Fix: HISTORY_PUSH_TAG is ignored when the only dirty leaf is an unchanged TextNode ([#9218](https://github.com/meta/lexical/pull/9218)) ump45nose
- build(deps): bump follow-redirects from 1.16.0 to 1.16.1 ([#9397](https://github.com/meta/lexical/pull/9397)) dependabot[bot]
- build(deps): bump launch-editor from 2.13.2 to 2.14.2 ([#9398](https://github.com/meta/lexical/pull/9398)) dependabot[bot]
- build(deps-dev): bump vite from 8.3.1 to 8.3.3 ([#9399](https://github.com/meta/lexical/pull/9399)) dependabot[bot]
- [lexical-markdown] Bug Fix: Keep backslashes in leading code spans and unescape text only once ([#9396](https://github.com/meta/lexical/pull/9396)) David Billiot
- [lexical] Bug Fix: Finish cancelled desktop WebKit compositions ([#9362](https://github.com/meta/lexical/pull/9362)) Justin Chen
- [lexical-website][ci] Bug Fix: Stop advertising pkg.pr.new yarn commands that install extra copies of lexical ([#9394](https://github.com/meta/lexical/pull/9394)) Gerard Rovira
- [lexical-mdast] Bug Fix: Keep consecutive and leading line breaks in a Markdown round trip ([#9392](https://github.com/meta/lexical/pull/9392)) UNKNOWN H4CK3R
- [lexical-website][ci] Bug Fix: Stop advertising pkg.pr.new pnpm commands that install two copies of lexical ([#9387](https://github.com/meta/lexical/pull/9387)) Gerard Rovira
- [lexical-markdown] Bug Fix: Read an out-of-range decimal character reference as U+FFFD ([#9388](https://github.com/meta/lexical/pull/9388)) kevin
- [lexical][lexical-rich-text][lexical-playground] Bug Fix: Keep selections and deletions inside slot boundaries ([#9373](https://github.com/meta/lexical/pull/9373)) Bob Ippolito
- [lexical-website][ci] Feature: Publish every PR and main commit to pkg.pr.new ([#9385](https://github.com/meta/lexical/pull/9385)) Gerard Rovira
- [lexical-playground] Bug Fix: Declare the playground's missing terser and @lexical/a11y dependencies ([#9384](https://github.com/meta/lexical/pull/9384)) garhinful
- [lexical] Bug Fix: Keep spellcheck underlines when a text node's text changes ([#9354](https://github.com/meta/lexical/pull/9354)) Badcuban
- [lexical-link] Bug Fix: Configure link navigation and isolate nested editors ([#9360](https://github.com/meta/lexical/pull/9360)) Maxim Gagiev
- [lexical-eslint-plugin-internal] Bug Fix: resolve messaging namespaces through imports, assertions and declaration scope ([#9351](https://github.com/meta/lexical/pull/9351)) Sherry
- [lexical-playground] Bug Fix: fix the blank ‘Vertical Align’ menu item in Table Actions menu when width is \< 1100 ([#9346](https://github.com/meta/lexical/pull/9346)) Syed Umar Anis
- [lexical] Bug Fix: Write the managed line break selectors so jsdom 26's nwsapi can parse them ([#9372](https://github.com/meta/lexical/pull/9372)) Gerard Rovira
- [lexical-devtools] Chore: Migrate Chrome publishing and release extensions with npm ([#9369](https://github.com/meta/lexical/pull/9369)) Bob Ippolito
- [lexical-react] Bug Fix: no widget role or widget-only ARIA on a non-editable editor ([#9270](https://github.com/meta/lexical/pull/9270)) Sherry
- [lexical-playground][lexical-website] Chore: Fix automated copyright checks ([#9370](https://github.com/meta/lexical/pull/9370)) xiezhenjia-meta
- [lexical-playground] Feature: Add "Copy as Markdown" to the context menu ([#9367](https://github.com/meta/lexical/pull/9367)) Ivaylo Pavlov
- [lexical] Bug Fix: Explain how to guard a stale node reference in the missing node error ([#9366](https://github.com/meta/lexical/pull/9366)) Yashvardhan Thanvi
- [lexical-playground] Fix context menu icons not rendering ([#9368](https://github.com/meta/lexical/pull/9368)) Ivaylo Pavlov
- [lexical-react][lexical-playground] Feature: Add optional $disableMenuFor prop to LexicalAutoEmbedPlugin ([#9365](https://github.com/meta/lexical/pull/9365)) Abhinav Sharma
- [lexical-utils] Bug Fix: positionNodeOnRange no longer loops when its root element is detached ([#9358](https://github.com/meta/lexical/pull/9358)) Pieter Willekens
- [lexical-table] Bug Fix: Leave clicks on another editor's table to that editor ([#9356](https://github.com/meta/lexical/pull/9356)) Yashvardhan Thanvi
- [lexical-yjs] Bug Fix: Re-create only moved children in syncChildrenFromLexical ([#9349](https://github.com/meta/lexical/pull/9349)) adstep
- [lexical][lexical-playground] Bug Fix: Markdown shortcuts in iframe editors ([#9352](https://github.com/meta/lexical/pull/9352)) Hossein Dehghan
- [lexical][lexical-clipboard][lexical-playground][lexical-selection][lexical-table] Bug Fix: Let mouse drags select across inline decorators ([#9329](https://github.com/meta/lexical/pull/9329)) vijay ojha
- [lexical-yjs][Chore] Change last `Object` to `any` in lexical ([#9353](https://github.com/meta/lexical/pull/9353)) Sam Zhou
- [lexical-eslint-plugin-internal] Chore: lint window messaging channel scoping ([#9339](https://github.com/meta/lexical/pull/9339)) Sherry
- build(deps): bump joi from 17.13.4 to 17.13.8 ([#9343](https://github.com/meta/lexical/pull/9343)) dependabot[bot]
- build(deps): bump compression from 1.8.1 to 1.8.2 ([#9344](https://github.com/meta/lexical/pull/9344)) dependabot[bot]
- build(deps): bump proxy-addr from 2.0.7 to 2.0.8 ([#9345](https://github.com/meta/lexical/pull/9345)) dependabot[bot]
- [lexical][lexical-react][lexical-website] Bug Fix: Keep commit listeners in order when editor.read() is called during listener dispatch ([#9335](https://github.com/meta/lexical/pull/9335)) Ved Thakar
- [lexical-react] Bug Fix: Ignore stale asynchronous typeahead close completions ([#9332](https://github.com/meta/lexical/pull/9332)) TABISH AYUB RAZA
- [lexical-react] Bug Fix: Ignore stale asynchronous auto-embed results ([#9331](https://github.com/meta/lexical/pull/9331)) TABISH AYUB RAZA
- [lexical] Bug Fix: Restore the notified selection when a no-op update is dropped ([#9328](https://github.com/meta/lexical/pull/9328)) Den Ilin
- [lexical][lexical-rich-text] Bug Fix: Stop the page jumping when tapping a decorator on iOS ([#9325](https://github.com/meta/lexical/pull/9325)) Bob Ippolito
- [lexical-playground] Chore: Reduce E2E overhead and move focused coverage to faster suites ([#9322](https://github.com/meta/lexical/pull/9322)) Bob Ippolito
- [lexical-extension][lexical-playground] Bug Fix: trim triple-click overselection however late the selection change arrives ([#9317](https://github.com/meta/lexical/pull/9317)) Bob Ippolito
- [*] Breaking change: Remove extensions deprecated as of v0.52.0 ([#9316](https://github.com/meta/lexical/pull/9316)) Bob Ippolito
- [lexical] Bug Fix: preserve inline decorators across soft-wrap line deletion ([#9321](https://github.com/meta/lexical/pull/9321)) Bob Ippolito
- [lexical-rich-text][lexical-playground] Bug Fix: Allow native iOS text-file drops ([#9320](https://github.com/meta/lexical/pull/9320)) Bob Ippolito
- [lexical][lexical-react] Bug Fix: Don't read Math.random while rendering on the server ([#9319](https://github.com/meta/lexical/pull/9319)) Bob Ippolito
- [lexical-clipboard][lexical-website] Feature: Allow clipboard import middleware to replace data and selection ([#9312](https://github.com/meta/lexical/pull/9312)) Bob Ippolito
- Documentation Update: Describe $config json schemas in the AGENTS.md custom node guide ([#9313](https://github.com/meta/lexical/pull/9313)) Bob Ippolito
- build(deps): bump fast-uri from 3.1.2 to 3.1.8 ([#9315](https://github.com/meta/lexical/pull/9315)) dependabot[bot]
- build(deps): bump undici from 7.27.0 to 7.30.0 ([#9314](https://github.com/meta/lexical/pull/9314)) dependabot[bot]
- build(deps-dev): bump the vitest group across 1 directory with 2 updates ([#9310](https://github.com/meta/lexical/pull/9310)) dependabot[bot]
- [lexical][lexical-playground] Bug Fix: keep root text right after repeated slot edits, and read the DOM caret on keydown ([#9283](https://github.com/meta/lexical/pull/9283)) Rin Arakaki
- build(deps): bump the rollup group across 1 directory with 5 updates ([#9309](https://github.com/meta/lexical/pull/9309)) dependabot[bot]
- build(deps-dev): bump flow-bin from 0.331.0 to 0.333.0 in the flow-and-hermes group ([#9308](https://github.com/meta/lexical/pull/9308)) dependabot[bot]
- build(deps-dev): bump the dev-dependencies group with 16 updates ([#9311](https://github.com/meta/lexical/pull/9311)) dependabot[bot]
- build(deps): bump the docusaurus-and-typedoc group with 2 updates ([#9307](https://github.com/meta/lexical/pull/9307)) dependabot[bot]
- [lexical-link] Bug Fix: open new-tab links without window.opener ([#9303](https://github.com/meta/lexical/pull/9303)) Maxime
- [lexical-rich-text] Bug Fix: Split a heading on Enter after a line break or an inline decorator ([#9295](https://github.com/meta/lexical/pull/9295)) Rin Arakaki
- [lexical] Bug Fix: Keep a TextNode subclass's type, key and node state when composing into it ([#9291](https://github.com/meta/lexical/pull/9291)) Rin Arakaki
- [lexical] Chore: reduce unit test environment overhead ([#9304](https://github.com/meta/lexical/pull/9304)) Bob Ippolito
- [lexical] Bug Fix: preserve custom element text in root cache ([#9260](https://github.com/meta/lexical/pull/9260)) Maxim Gagiev
- [lexical-list] Bug Fix: Keep a caret after an inline decorator when removing a list ([#9300](https://github.com/meta/lexical/pull/9300)) Rin Arakaki
- [lexical] Bug Fix: Keep the line break when deleting a line that starts with an inline decorator ([#9301](https://github.com/meta/lexical/pull/9301)) Rin Arakaki
- [lexical-code-core] Bug Fix: normalize imported code content ([#9272](https://github.com/meta/lexical/pull/9272)) Maxim Gagiev
- [lexical-table] Bug Fix: keep iOS empty-cell double taps inside the cell ([#9267](https://github.com/meta/lexical/pull/9267)) Bob Ippolito
- [lexical] Bug Fix: preserve insertion anchors when moving children across parents ([#9302](https://github.com/meta/lexical/pull/9302)) Bob Ippolito
- build(deps): bump dompurify from 3.4.13 to 3.4.16 ([#9297](https://github.com/meta/lexical/pull/9297)) dependabot[bot]
- [lexical-website] Chore: drop preset-classic to stop installing the unused Algolia search theme ([#9298](https://github.com/meta/lexical/pull/9298)) Bob Ippolito
- lexical extension devtool bugfix ([#9299](https://github.com/meta/lexical/pull/9299)) Sherry
- [lexical-devtools][lexical-website] Chore: Remove Edge extension (taken down from the Edge Add-ons store) ([#9296](https://github.com/meta/lexical/pull/9296)) Gerard Rovira
- [lexical][lexical-selection] Bug Fix: preserve selected text and formatting at range boundaries ([#9261](https://github.com/meta/lexical/pull/9261)) Bob Ippolito
- [lexical] Bug Fix: preserve tree links and selections during caret mutations ([#9262](https://github.com/meta/lexical/pull/9262)) Bob Ippolito
- [lexical] Bug Fix: share selection operations and repair endpoints without direction comparisons ([#9263](https://github.com/meta/lexical/pull/9263)) Bob Ippolito
- [lexical] Refactor: avoid repeated traversal of dirty subtrees during GC ([#9264](https://github.com/meta/lexical/pull/9264)) Bob Ippolito
- [lexical] Bug Fix: Make the registerEventListener Flow options type libdef-independent ([#9258](https://github.com/meta/lexical/pull/9258)) Sherry
- [lexical-website] Documentation Update: webpack and Parcel need an adapter for HMRExtension's hot config ([#9256](https://github.com/meta/lexical/pull/9256)) Sherry
- [lexical-website] Documentation Update: make the create-plugin snippets valid JSX ([#9255](https://github.com/meta/lexical/pull/9255)) Sherry
- [lexical-website] Documentation Update: fix five incorrect snippets and claims in the React plugins guide ([#9254](https://github.com/meta/lexical/pull/9254)) Sherry

## v0.52.0 (2026-09-27)

### Breaking changes

- **lexical, @lexical/table**: `SELECTION_CHANGE_COMMAND` runs before reconciliation ([#9219](https://github.com/meta/lexical/pull/9219))

  The command runs inside the pending update, before DOM
  reconciliation, including automatic `NodeSelection` / `TableSelection`
  notifications. Listener edits join the same commit and inherit its tags; a
  throwing listener can abort the update.

  Detect: `registerCommand(SELECTION_CHANGE_COMMAND, ...)` handlers that
  read the DOM (`getElementByKey`, `getBoundingClientRect`, focus checks,
  floating UI positioning).

  Migration:

  ```ts
  // Before
  editor.registerCommand(SELECTION_CHANGE_COMMAND, () => {
    positionToolbar(editor);
    return false;
  }, COMMAND_PRIORITY_LOW);
  // After
  editor.registerCommand(SELECTION_CHANGE_COMMAND, () => {
    $onUpdate(() => editor.read('latest', () => positionToolbar(editor)));
    return false;
  }, COMMAND_PRIORITY_LOW);
  ```

  Use `registerUpdateListener` for UI that must react to every commit. See
  [Selection change timing](https://lexical.dev/docs/concepts/selection#selection-change-timing).

- **lexical**: `LexicalNode.getCommonAncestor` removed ([#9238](https://github.com/meta/lexical/pull/9238))

  The method is removed. `$getCommonAncestor` is not a drop-in
  replacement: the old method first replaced non-element arguments with
  their parents.

  Detect: `.getCommonAncestor(` calls on nodes.

  Migration:

  ```ts
  // Before
  const ancestor = a.getCommonAncestor(b);
  // After (pass parents of non-element nodes to keep the old behavior)
  const ancestor = $getCommonAncestor(a, b)?.commonAncestor ?? null;
  ```

### Behavior changes

- **lexical, @lexical/html**: HTML export honors `DOMRenderExtension` `$createDOM` overrides ([#9231](https://github.com/meta/lexical/pull/9231))

  Nodes that inherit `LexicalNode.exportDOM` or call
  `super.exportDOM(editor)` export the DOM produced by `$createDOM`
  overrides.

  Detect: `domOverride(...)` configs with `$createDOM` that were meant
  only for the live editor.

  Migration: move export-specific changes to `$exportDOM`, or review the
  HTML now exported.

  Verify: `$generateHtmlFromNodes` and copy as HTML.

### Deprecations

- **@lexical/mdast**: `MdastImportExtension`, `MdastExportExtension` and their output types deprecated ([#9198](https://github.com/meta/lexical/pull/9198))

  Replacement: `MdastExtension` and `MdastExtensionOutput`.

  Removal: no earlier than v0.53.0; [#9316](https://github.com/meta/lexical/pull/9316) removes it after v0.52.0.

### All changes

- lexical Bug Fix Track explicit Shift state for iOS line breaks (#9242) Bob Ippolito
- lexicallexical-headlesslexical-website Documentation Update Rewrite the introduction and modernize the Concepts, Serialization docs and examples (#9249) Bob Ippolito
- lexical-extension Chore Update signals-core to 1.14.4 (#9248) Bob Ippolito
- lexical-playground Chore Harden nested editor selection ownership test (#9243) Bob Ippolito
- lexical Bug Fix Limit handled selection input suppression to macOS Chrome (#9251) Bob Ippolito
- lexical Bug Fix resolve line deletion endpoints inside inline decorators (#9247) Maxim Gagiev
- lexical-website Documentation Update Document ErrorBoundary configuration for PlainTextExtension (#9182) dvd233
- lexical Bug Fix Handle select-all deletion with root slots (#9240) Bob Ippolito
- lexical Breaking change Remove LexicalNode.getCommonAncestor (#9238) mayrang
- lexical-clipboard Bug Fix Keep dragged text when it is dropped on the edge of its own selection (#9241) Alexandre Kohler
- lexical-selectionlexical-utils Bug Fix Preserve selection coverage across mixed typography (#9196) Minwook Shin
- lexical Bug Fix Preserve first block after backward range deletion (#9236) Abdul Azhar Jamesh
- lexicallexical-code-corelexical-playground Bug Fix reveal the caret in code blocks and other containers that scroll sideways (#9215) om singhal
- benchmarks Chore Migrate benchmarks to vitest 5 and add type checking in CI (#9235) Bob Ippolito
- lexicallexical-tablelexical-playgroundlexical-website Breaking Change Standardize selection notification timing (#9219) Bob Ippolito
- lexical-compiler Bug Fix Normalize temporary paths in watcher tests (#9195) Minwook Shin
- lexical-website Documentation Update document the full update-listener payload and the cascade guard (#9227) Sherry
- lexicallexical-html Breaking Change honor createDOM overrides in default DOM export (#9231) Bob Ippolito
- lexical Bug Fix Avoid read-only warnings for commit-time focus commands (#9230) Bob Ippolito
- lexical-website Bug Fix resolve external API links and shorten submodule labels (#9220) Bob Ippolito
- lexical-website Documentation Update point the selection guide at NodeCaret (#9229) Sherry
- lexical-website Documentation Update setEditorState warns and recovers in production, it does not always throw (#9228) Sherry
- lexical-website Documentation Update correct five stale facts in the maintainers guide (#9226) Sherry
- lexical-website Documentation Update fix the collaboration snippets and two stale playground references (#9225) Sherry
- lexical-website Documentation Update correct DOMExportOutput, DOMConversion priority, and the HeadingNode examples (#9223) Sherry
- lexical-website Documentation Update fix seven incorrect API references in the DOM import guide (#9222) Sherry
- lexical-website Documentation Update fix two extension names that do not exist (#9210) Sherry
- lexical-website Documentation Update add HMRExtension and KeyboardShortcutsExtension to the included list (#9213) Sherry
- lexical-website Documentation Update call the system Lexical Extensions, not Lexical Builder (#9212) Sherry
- lexical-website Documentation Update fix the broken snippets in the extensions migration guide (#9211) Sherry
- lexical-website Documentation Update re-sync the TabIndentationExtension snippet with its source (#9209) Sherry
- lexical-website Documentation Update correct four claims in the extension lifecycle guide (#9208) Sherry
- lexical-website Documentation Update fix the test path in the traversals maintenance comment (#9207) Sherry
- lexical-website Documentation Update correct the shadow-DOM support table and two API references (#9206) Sherry
- lexical-website Documentation Update show initialEditorState, not a function passed to createEditor (#9205) Sherry
- lexical-website Documentation Update fix two nodes.mdx snippets that do not compile (#9200) Sherry
- lexical-mdast Feature Unify MdastExtension and inherit export rules (#9198) Bob Ippolito
- lexical-code-corelexical-code-prismlexical-code-shiki Refactor move the duplicated updateCodeGutter into lexicalcode-core (#9164) om singhal
- lexical-website Documentation Update fix syntax errors, outdated APIs, and broken links in Node Transforms guide (#9197) Jaideep krishna A
- lexical-website Bug Fix Include packages in API docs GitHub source links (#9204) Bob Ippolito
- lexical-website Documentation Update node-replacement config uses nodes, not nodes (#9203) Sherry
- lexical-website Documentation Update clone is synthesized for config nodes, and fix a setSomeData typo (#9202) Sherry
- lexical-website Documentation Update useReactDecorators, and the three missing TextNode formats (#9201) Sherry
- lexical-website Documentation Update the deserialization hook is importJSON, not importFromJSON (#9199) Sherry
- lexical-playground Bug Fix Fix Find  Replace offsets across decorators and slots (#9186) Monier Ayman
- lexical Bug Fix recover from an empty editor state instead of throwing (#9183) Sherry
- lexical-website Documentation Update fix insertList argument in the commands guide (#9188) Sherry
- lexical-website Documentation Update seed the editor state with setEditorState, not registerRichText (#9189) Sherry
- lexical-website Documentation Update title the history page after its public API, not useHistory (#9190) Sherry
- lexical-website Documentation Update use the real plugin component names in the editor-state React example (#9191) Sherry
- lexical-website Documentation Update getElementByKey returns a DOM element, not a node (#9192) Sherry
- lexical Refactor Cache writable nodes during pending updates (#9169) Bob Ippolito
- v0.51.0 (#9178) Bob Ippolito
- v0.51.0 Lexical GitHub Actions Bot

## v0.51.0 (2026-09-17)

### Breaking changes

- **all packages**: npm packages are ESM only ([#9127](https://github.com/meta/lexical/pull/9127))

  Every package declares `"type": "module"` and its `exports`
  map has no `require` condition.

  Detect: `require('lexical')` / `require('@lexical/...')` in CommonJS
  code, Node.js older than 20.19, Jest or Metro setups that load Lexical as
  CommonJS.

  Migration: bundlers need no change. On Node.js 20.19+ `require()`
  works; on older Node.js use `await import(...)`, and load dependencies you
  pass to Lexical (`yjs`, `@preact/signals-core`) as ESM too so only one copy
  exists. See the [FAQ](https://lexical.dev/docs/faq) on module formats.

- **lexical**: `exportJSON` may read a stale node ([#8602](https://github.com/meta/lexical/pull/8602))

  Properties declared with `withField` are read directly from
  the instance, so `exportJSON` on a stale reference can write stale values.

  Detect: calls to `node.exportJSON()` on references kept across a
  mutation.

  Migration: call `node.getLatest().exportJSON()`.

- **@lexical/code, @lexical/code-prism**: Prism re-exports removed from `@lexical/code` ([#9141](https://github.com/meta/lexical/pull/9141))

  The deprecated Prism re-exports and the `@lexical/code-prism`
  dependency are removed from `@lexical/code`.

  Detect: imports of `CODE_LANGUAGE_FRIENDLY_NAME_MAP`,
  `CODE_LANGUAGE_MAP`, `getCodeLanguageOptions`, `getCodeLanguages`,
  `getCodeThemeOptions`, `getLanguageFriendlyName`, `normalizeCodeLanguage`,
  `normalizeCodeLang`, `PrismTokenizer`, or `registerCodeHighlighting` from
  `@lexical/code`.

  Migration: add `@lexical/code-prism` and import them from there;
  rename `normalizeCodeLang` to `normalizeCodeLanguage`.

### Deprecations

- **@lexical/react**: `LexicalComposer` deprecated ([#9168](https://github.com/meta/lexical/pull/9168))

  Replacement: `LexicalExtensionComposer`; see [React extensions](https://lexical.dev/docs/extensions/react).

  Removal: not scheduled.

- **lexical, @lexical/clipboard**: The `version` field of serialized nodes and clipboard payloads deprecated ([#8602](https://github.com/meta/lexical/pull/8602))

  Replacement: none; parsing ignores it and a compact export omits it.

  Removal: not scheduled.

### All changes

- build(deps-dev) bump the vitest group across 1 directory with 2 updates (#9157) dependabotbot
- build(deps) bump immutable from 4.3.8 to 4.3.9 (#9175) dependabotbot
- build(deps) bump babelparser from 8.0.0 to 8.0.4 (#9160) dependabotbot
- lexical Feature node JSON serialization schemas, with compact export (#8602) Bob Ippolito
- build(deps) bump date-fns from 4.1.0 to 4.4.0 (#9159) dependabotbot
- build(deps-dev) bump eslint from 10.9.1 to 10.10.0 in the dev-dependencies group across 1 directory (#9158) dependabotbot
- lexical-react Chore Deprecate LexicalComposer in favor of LexicalExtensionComposer (#9168) Sherry
- lexical Bug Fix TextNode setMode, setTextContent and isSimpleText read the latest state (#9162) Leo Camus
- lexical Bug Fix Avoid redundant selection change command (#9163) Sergey Gorbachev
- lexical-extension Refactor publish lexicalextension as subpath exports with compilerlint enforcement (#9161) Bob Ippolito
- build(deps-dev) bump flow-bin from 0.330.0 to 0.331.0 in the flow-and-hermes group (#9156) dependabotbot
- build(deps-dev) bump the dev-dependencies group across 1 directory with 26 updates (#9150) dependabotbot
-  Bug Fix Keep modern Flow variance keywords in the www Flow stubs (#9154) Sherry
- lexical-list Bug Fix indenting between two nested lists no longer converts the second lists type (#9118) om singhal
- build(deps) bump the rollup group across 1 directory with 5 updates (#9144) dependabotbot
- build(deps) bump the shikijs group with 6 updates (#9145) dependabotbot
- build(deps-dev) bump baseline-browser-mapping from 2.10.33 to 2.11.0 (#9139) dependabotbot
- build(deps-dev) bump the flow-and-hermes group with 4 updates (#9143) dependabotbot
- build(deps) bump the docusaurus-and-typedoc group with 13 updates (#9142) dependabotbot
- build(deps-dev) bump vitest from 4.1.8 to 4.1.11 (#9140) dependabotbot
- lexical-code Breaking change drop the deprecated prism re-exports and the lexicalcode-prism dependency (#9141) Bob Ippolito
-  Breaking change Publish ESM only to npm and keep the CommonJS build for www (#9127) Bob Ippolito
- lexical-text Bug Fix a text entity keeps the style and detail of the text it replaces (#9130) om singhal
- lexical-extension Fix use Array.from over iterable spread so extension editors build under loose-mode transpilation (#9134) Sherry
- lexical-playground Bug Fix avoid node selection on CardNode drag release (#9135) KAVYANSH KUMAR
- lexical Bug Fix removeTextFromCaretRange no longer leaves a childless list or table as the roots only child (#9116) om singhal
- lexical-utils Bug Fix notify when selection overlay rectangles are removed (#9117) Mehul Jariwala
- lexical-table Bug Fix mergeCells no longer keeps the empty paragraph of the target cell (#9122) om singhal
- build(deps-dev) bump esbuild from 0.27.7 to 0.28.1 (#9123) dependabotbot
- lexical Fix make the extension Flow types usable (defineExtension was uncallable) (#9132) Sherry
- lexical-markdown Bug Fix text left outside a markdown link keeps its format (#9131) om singhal
- lexical-website Documentation Update document that Lexical is a singleton per app and libraries must declare it as a peer dependency (#9125) Sherry
- lexical-playground Bug Fix clear CardReview CSS placeholders reliably on paste in Safari (#9129) sahir
-  Bug Fix Remove the remaining module-scope side effects that defeat tree-shaking (#9124) Bob Ippolito
- lexicallexical-compiler Bug Fix Let esbuild drop the editor from a createCommand-only production import (#9121) Gerard Rovira
- v0.50.0 (#9110) Bob Ippolito
- v0.50.0 Lexical GitHub Actions Bot

## v0.50.0 (2026-09-02)

### Breaking changes

- **lexical, @lexical/utils, @lexical/selection**: `replace()` no longer moves named slot values ([#8938](https://github.com/meta/lexical/pull/8938))

  Calling `replace()` on a named slot value throws; `$setBlocksType`
  and block converters skip slot values.

  Detect: `replace(` called on nodes that are slot values.

  Migration: use `$setSlot` on the owning host.

- **@lexical/clipboard**: Lexical clipboard JSON uses `excludeFromCopy('clone')` ([#8995](https://github.com/meta/lexical/pull/8995))

  The `application/x-lexical-editor` payload asks
  `excludeFromCopy('clone')` instead of `'html'`.

  Detect: custom `excludeFromCopy(destination)` overrides that branch on
  `'html'`.

  Migration: return the intended value for `'clone'` as well.

- **lexical**: Only `RootListener` and `EditableListener` may return cleanup ([#8990](https://github.com/meta/lexical/pull/8990))

  Returning a function from other listener types is a type
  error (it was never called).

  Detect: type errors on `registerUpdateListener`,
  `registerTextContentListener`, `registerMutationListener` or
  `registerDecoratorListener` callbacks that return a function.

  Migration: remove the returned function and clean up elsewhere.

- **lexical, @lexical/yjs**: New invariants ([#6483](https://github.com/meta/lexical/pull/6483))

  These now throw instead of failing later: an `insertText` anchor that is not
  a text node, an empty `KeyboardShortcutMatch` key, and a `createBindingV2`
  `getXmlText` / `getXmlElement` that returns an un-integrated or misnamed
  type. (Replacing a slot value through the tree API is the `replace()` entry
  above.)

  Detect: `createBindingV2` with custom `getXmlText` / `getXmlElement`; `KeyboardShortcutMatch` objects; `insertText` called on a selection whose anchor is an element.

  Migration: fix the call that now throws; the error names the problem.

  Verify: custom Yjs bindings, keyboard shortcut definitions, and `insertText` callers.

### Behavior changes

- **lexical, @lexical/html**: HTML export emits a terminating managed `<br>` ([#8765](https://github.com/meta/lexical/pull/8765))

  A trailing `LineBreakNode` in a block also exports
  `<br data-lexical-managed-linebreak="true">`.

  Detect: exported HTML fixtures.

  Migration: update fixtures.

  Verify: HTML export of blocks ending in a line break.

- **@lexical/rich-text, @lexical/link**: Rich text and autolink mount an `aria-live` region ([#8908](https://github.com/meta/lexical/pull/8908))

  `HeadingAnnounceExtension` (via `RichTextExtension`) and
  `AutoLinkAnnounceExtension` (via `AutoLinkExtension`) append a live-region
  `<div>` to `document.body` or the configured owner.

  See also [#9071](https://github.com/meta/lexical/pull/9071).

  Detect: `RichTextExtension` or `AutoLinkExtension` users with DOM
  snapshot tests or strict body markup.

  Migration: opt out with
  `configExtension(HeadingAnnounceExtension, {disabled: true})` (and the same
  for `AutoLinkAnnounceExtension`).

  Verify: DOM snapshots; screen reader output.

- **lexical**: Select-all delete and cut remove the blocks ([#8884](https://github.com/meta/lexical/pull/8884))

  Deleting or cutting a whole-document selection removes the
  top-level blocks and leaves a fresh empty paragraph.

  Detect: tests asserting block type after select-all + delete/cut.

  Migration: update expectations.

  Verify: select-all then delete, cut, and paste.

- **lexical**: Formatted paragraphs copy as blocks ([#9059](https://github.com/meta/lexical/pull/9059))

  A fully selected paragraph with alignment, indent, or inline
  style is copied as a block instead of having its children spliced in.

  Detect: clipboard tests involving formatted paragraphs.

  Migration: update expectations.

  Verify: copy/paste of aligned or indented paragraphs.

- **lexical**: `importJSON` applies registered node replacements ([#9061](https://github.com/meta/lexical/pull/9061))

  JSON deserialization constructs the replacement class from
  `nodes: [{replace, with, withKlass}]` and runs its `importJSON`.

  See also [#9090](https://github.com/meta/lexical/pull/9090).

  Detect: editors that configure node replacements and load JSON.

  Migration: None, unless code relied on the original class after load.

  Verify: loading saved documents with node replacements.

- **@lexical/yjs**: Root `textFormat` / `textStyle` are no longer synced ([#8940](https://github.com/meta/lexical/pull/8940))

  Collaboration no longer syncs the root node's `textFormat` and `textStyle`.

  Detect: code that reads the root node's `textFormat` or `textStyle` in a collaborative editor.

  Verify: collaborative documents whose root text format or style was relied on.

- **@lexical/markdown**: Markdown import restructures nested mixed-type lists and keeps fence metadata ([#8283](https://github.com/meta/lexical/pull/8283))

  Markdown import builds a different structure for nested lists that mix
  list types, and stores code fence metadata in a new `mdCodeMeta` node state.

  Detect: code that walks imported list structures or reads code fence info after a Markdown import.

  Migration: None, unless code depends on the old list structure.

  Verify: Markdown import of nested mixed-type lists and of fenced code with metadata.

### Deprecations

- **lexical**: `CAN_UNDO_COMMAND` and `CAN_REDO_COMMAND` deprecated ([#8918](https://github.com/meta/lexical/pull/8918))

  Replacement: the `canUndo` / `canRedo` signals of `HistoryExtension`.

  Removal: not scheduled.

### All changes

- lexical-extensionlexical-react Feature HMR support for extensions (#8959) mayrang
- lexical Bug Fix Preserve pasted blocks after consecutive line breaks (#8890) Wan Xiankai
- lexical Bug Fix collapse to a paragraph on select-all delete of a non-paragraph first block (#8884) Gunjan Jaswal
- lexicallexical-html Bug Fix emit a terminating br so a trailing line break survives HTML export (#8765) Sherry
- lexical-playgroundlexical-react Bug Fix only one collab client bootstraps a nested editors document (#9107) Bob Ippolito
- lexical Performance Skip the sibling walk when no selection point reads the index (#9108) om singhal
- Upgrade to pnpm 11 (#8816) Gerard Rovira
- lexical-yjslexical-react Feature Allow custom Yjs XmlText (#6483) Flvio Carvalho
- lexical-table Bug Fix Fix unreliable text cursor placement when tapping table cells on touch devices (#8827) arman
- Add React MathType example (#8692) culpen90
- lexical-markdownlexical-mdast Bug Fix markdown round trip keeps fenced code and enclosing blocks intact (#9055) Shaurya Singh
- lexical-reactlexical-playground Bug Fix plugins and hooks re-derive when their inputs change (#9051) Shaurya Singh
- lexicallexical-table Bug Fix selection and caret state at block and shadow-root boundaries (#9058) Shaurya Singh
- lexical-tablelexical-playgroundlexical-rich-text Bug Fix table grid indices, cell state and boundary selection (#9054) Shaurya Singh
- lexical-link Bug Fix open middle-clicked links in a new tab (#9078) Nithin
- lexical-yjslexical-react Bug Fix collab sync gaps between the editor state and the yjs doc (#9057) Shaurya Singh
- lexicallexical-htmllexical-clipboard Bug Fix HTML importexport and slot frames carry the whole state (#9052) Shaurya Singh
- lexical-utils Bug Fix Prioritize file transfer over texthtml when pasting browser-copied images (#8699) Vivek Jariwala
- lexical-listlexical-playground Bug Fix keep the focus on the editor when a press lands in a check list items label (#9088) Luan Taraschi
- lexical-rich-text Bug Fix forward dropped files when the drop point has no caret (#9076) Nithin
- lexical-list Bug Fix list operations and DOM importexport keep the nodes own state (#9050) Shaurya Singh
- lexicallexical-rich-textlexical-utils Bug Fix copy and insert keep the original nodes state (#9059) Shaurya Singh
- lexical-playground Bug Fix custom nodes keep the theme classes createDOM applied (#9049) Shaurya Singh
- lexical Bug Fix insertText no longer throws when the caret is inside a segmented TextNode (#9104) om singhal
- lexical-historylexical-utilslexical-playground Bug Fix overlays, hit targets and shared state at the editor boundary (#9053) Shaurya Singh
- lexical-react Bug Fix Only open the auto embed menu when a bare link is pasted (#9091) om singhal
- lexical-list Bug Fix stop throttling rapid mouse clicks on the same checklist checkbox (#9102) No Schmidt
- lexical Bug Fix insertNodes no longer leaves an empty paragraph after a block inserted at the end of a paragraph (#9099) om singhal
- lexical Bug Fix Backspace at a soft line-wrap boundary in Firefox (#9101) Bob Ippolito
- tests Chore silence unnecessary stderr warnings in test-unit (#9098) Bob Ippolito
- lexical-markdown Bug Fix import a link whose URL contains parentheses (#9093) Luan Taraschi
- lexical-playground Bug Fix validateUrl no longer accepts a sentence that merely contains a URL (#9097) om singhal
- lexical-compilerlexical-eslint-plugin-internal Feature inject  PURE  annotations at build time (#9086) Bob Ippolito
- lexical-code-corelexical-code-prismlexical-code-shiki Bug Fix code blocks keep the caret and their own attributes (#9056) Shaurya Singh
- lexical-htmllexical-rich-textlexical-website Docs clarify DOMImportExtension rule evaluation order (#9089) Bob Ippolito
- lexical Feature build the node with create when importing JSON (#9090) Bob Ippolito
- docs clarify vanilla quick start path (#8801) Alex Espinoza
- ci Chore cache Playwrights apt packages and skip WebKit deps on Linux (#9085) Bob Ippolito
- lexical-link Feature Tell screen reader users when typing turns text into a link (#9071) Brett Humphrey
- ci Extract the internal-registry OIDC exchange into a reusable auth action (#9084) Gerard Rovira
- lexical-list Bug Fix remove the stale depth theme class when a list changes depth (#9077) Nithin
- lexical-link Bug Fix read the latest state in LinkNode and AutoLinkNode getters (#9080) Nithin
- lexical-list Feature opt-in Word list paste overlay (#9082) MD Rifat Hossain
- lexical-html Bug Fix reject an empty selector group in parseSelector (#9083) Luan Taraschi
- lexical-utils Bug Fix objectKlassEquals throws on undefined and prototype-less objects (#9079) Nithin
- lexical-table Bug Fix disconnect trackTable MutationObserver in removeListeners (#9074) kaminski-dev
- lexical-markdown Bug Fix dont prefix a newline when a selection starts below the first block (#8960) Luan Taraschi
- lexical-website Documentation Update Add Decorators concept guide (#8696) Ching Wei Kang
- lexical Chore Fix qs package dependency vulnerability (#9072) vijay ojha
- lexical-rich-text Bug Fix extend adjacent node selections with ShiftArrow (#9067) Luan Taraschi
- build(deps) bump mermaid from 11.15.0 to 11.16.1 (#8980) dependabotbot
- lexical Bug Fix restore managed line break in wrapped slot hosts (#9066) Luan Taraschi
- lexicallexical-extensionlexical-playground Refactor Compiled keyboard shortcut dispatch (#8876) mayrang
- lexical-reactlexical-playground Bug Fix restore focus after dragging decorator blocks (#9064) Luan Taraschi
- lexical-rich-textlexical-a11y Feature Announce heading changes by default in rich text (#8908) Brett Humphrey
- lexical-textlexical-marklexical-linklexical-playground Bug Fix inline node transforms keep the node and its DOM in step (#9060) Shaurya Singh
- lexical Bug fix apply nodes replacement for importJSON (#9061) Maksim Horbachevsky
- lexical-table Bug Fix toggleHeaderStyle stays inside TableCellHeaderStates (#9038) Shaurya Singh
- lexical-history Bug Fix SharedHistoryExtension forwards the parent maxDepth (#9044) Shaurya Singh
- lexical-table Bug Fix align every cell a table selection covers, not just the naive rect (#9043) Shaurya Singh
- lexical-playground Bug Fix importing an unparseable data-lexical-datetime no longer breaks serialization (#9047) Shaurya Singh
- lexical-html Bug Fix apply the after() replacement when exportDOM returns a DocumentFragment (#8997) Shaurya Singh
- lexical-playground Bug Fix a closed collapsible container no longer exports as open (#8994) Shaurya Singh
- Breaking Changelexical-clipboard Bug Fix the Lexical clipboard payload asks excludeFromCopy for the clone destination (#8995) Shaurya Singh
- lexical-link Bug Fix AutoLinkNode.insertNewAfter keeps the nodes own properties (#8996) Shaurya Singh
- lexical-playground Bug Fix createMentionNode keeps the display text it is given (#8999) Shaurya Singh
- lexical Bug Fix only root and editable listeners may return a cleanup function (#8990) Shaurya Singh
- lexical Bug Fix EditorState.clone() keeps the parsed flag (#8989) Shaurya Singh
- lexical-link Bug Fix TOGGLELINKCOMMAND object payload no longer discards the configured attributes (#8985) Shaurya Singh
- lexical-playground Bug Fix keep the Excalidraw drawing and its size across a node clone (#8984) Shaurya Singh
- lexical-link Bug Fix toggleLink applies the title attribute for a NodeSelection (#8993) Shaurya Singh
- lexical Bug Fix Dont move the caret past the acceptance boundary for Enter on iOS (#8941) 
- lexical-code-prism Bug Fix read the language maps as own properties (#8981) Luan Taraschi
- lexical-markdown Bug Fix dont emit a dangling closing tag when a selection slices a format to whitespace (#8961) Luan Taraschi
- lexical Bug Fix keep the select-all highlight visible next to boundary decorators (#8931) Bob Ippolito
- lexicallexical-website Documentation Update SKIPDOMSELECTIONTAG is ignored during initial editor state (#8636) spokodev
- lexical-utils Documentation Update describe reverseDfs instead of reverseDfsIterator (#8962) Luan Taraschi
- lexical-selection Bug Fix dont throw reading the parent style of a slot value (#8950) Shaurya Singh
- lexical-yjs Bug Fix Dont sync root textFormattextStyle (#8940) Patrick Moody
- lexical-react Bug Fix Update the typeahead query during IME composition (#8942) 
- scripts Bug Fix wait out minimumReleaseAge boundary in example installs (#8934) Bob Ippolito
- lexical-playground Chore Stabilize the collab dangling-text e2e tests (#8933) Bob Ippolito
- Breaking Changelexicallexical-utilslexical-selectionlexical-website Bug Fix LexicalNode.replace no longer re-homes named slots (#8938) Bob Ippolito
- lexical-website Add opengraph social preview image (#8935) alex-js-ltd
- lexical Deprecate CANUNDOCOMMAND and CANREDOCOMMAND in favour of HistoryExtensions signals (#8918) Shaurya Singh
- lexical Bug Fix make extendCaretToRanges focus a real, flippable position (#8930) Sa-Te
- lexical-list Bug Fix continue split-list numbering from the items value, not its index (#8913) Shaurya Singh
- lexical-rich-text Bug Fix preserve heading format and style when splitting a heading (#8926) Shaurya Singh
- lexical Bug Fix dont create a sibling cycle when splice re-inserts the node after the range (#8916) Shaurya Singh
- lexical Bug Fix keep parent size correct when replace() is passed a sibling (#8917) Shaurya Singh
- lexical-react Bug Fix Recreate decorator portals when the editor root remounts (#8921) alphanull
- lexical-table Bug Fix Import the dir attribute in table importDOM (#8914) Shaurya Singh
- lexical-table Bug Fix step by the visited cells colSpan when walking left to insert a column (#8911) Shaurya Singh
- lexical-selection Bug Fix apply a function-valued style patch only once to an empty element (#8912) Shaurya Singh
- lexical-rich-text Bug Fix Dont deselect a selected node when clicking inside it (#8910) lvaro Tejero-Cantero
- lexical Bug Fix Detect iPadOS desktop-class user agents (#8909) 
- lexical-rich-text Feat add pasteFileContentCheck config to let files win over incidental HTML on paste (#8902) Sa-Te
- lexical-extension Bug Fix Normalize multiple clicks (#8928) Sergey Gorbachev
- lexicallexical-selectionlexical-list Bug Fix Skip named-slot values in block converters, diagnose replace() on a slot value, and delete slot-bearing decorator hosts at the selection boundary (#8905) Bob Ippolito
- lexical-react Bug Fix Use the SSR-safe useLayoutEffect in Placeholder (#8906) Patrick Stillhart
- lexical-selection Bug Fix Handle bare slot values in setBlocksType (#8901) mayrang
- lexical-playground Bug Fix Reset the cached selection format on clear formatting (#8889) Youngjae Kim
- lexical Bug Fix Line breaks in a slot cant be inserted or deleted correctly (#8899) sahir
- lexicallexical-rich-text Bug Fix Show block cursor before block decorators regardless of preceding sibling (#8888) Olivier Chevallier
- lexical Documentation Update Add JSDoc comments to core package exports (#8895) mayrang
- lexical-playground Chore Use ownerDocument and getDocument() for shadow DOM safety (#8878) mayrang
- v0.49.0 (#8893) Bob Ippolito
- v0.49.0 Lexical GitHub Actions Bot

## v0.49.0 (2026-07-29)

### Breaking changes

- **lexical, @lexical/rich-text, @lexical/link, @lexical/mark, @lexical/hashtag, @lexical/table, @lexical/code, @lexical/extension, @lexical/react**: Built-in nodes use `$config()`; static methods not for callers ([#8640](https://github.com/meta/lexical/pull/8640))

  Built-in node classes are ported to `$config()`. Static
  `transform()` is gone from ported classes; static `clone()`,
  `importJSON()` and `importDOM()` have wider types and are not intended to
  be called. `__type` is `readonly`, and constructors need zero-argument
  defaults. `getType()` is unchanged.

  Detect: calls such as `ParagraphNode.clone(`, `TextNode.importJSON(`,
  `HeadingNode.importDOM(`, or `.transform()` on a built-in node class;
  subclasses that call `super` static methods or assign `__type`.

  Migration: use `$cloneWithProperties(node)` instead of `clone`;
  `editor.parseEditorState` or `$generateNodesFromSerializedNodes` (from
  `@lexical/clipboard`) instead of `importJSON`; `$generateNodesFromDOM`
  instead of `importDOM`; extensions or `$transform` in `$config` instead of
  `transform`.

- **lexical**: `LexicalCommand<T>` is invariant in its payload type ([#8877](https://github.com/meta/lexical/pull/8877))

  `LexicalCommand` used to ignore its payload type, so any command was
  assignable to any other. It now carries a brand that makes the payload type
  invariant (in Flow it is an opaque type), so a command is only assignable
  to a `LexicalCommand` of exactly its own payload type. `registerCommand`
  infers its payload type from both the command and the listener, which must
  now agree exactly, narrower or wider. `dispatchCommand`'s payload is
  optional for `void` / `undefined` commands. Runtime behavior is unchanged,
  and no built-in command's payload type changed.

  Detect: TypeScript errors such as `Argument of type
  'LexicalCommand<KeyboardEvent | null>' is not assignable to parameter of
  type 'LexicalCommand<KeyboardEvent>'` after upgrading, from:

  - `registerCommand` listeners whose parameter annotation differs from the
    command's payload, such as
    `editor.registerCommand(KEY_ENTER_COMMAND, (event: KeyboardEvent) => ...)`
    (the payload of `KEY_ENTER_COMMAND` is `KeyboardEvent | null`), or a
    shared handler declared as `(event: KeyboardEvent) => boolean` passed for
    it;
  - helpers, including test utilities, that take a command with a fixed
    payload type, such as
    `function press(command: LexicalCommand<KeyboardEvent>, event: KeyboardEvent)`
    called with `KEY_ENTER_COMMAND`;
  - `LexicalCommand<unknown>` used to mean "any command" (arrays, maps,
    parameters);
  - explicit type arguments on `registerCommand` that do not match the
    command's payload;
  - in Flow, command values written as object literals instead of created
    with `createCommand`.

  Migration: let TypeScript infer the listener's parameter, or annotate it
  with the command's exact payload (`CommandPayloadType<typeof KEY_ENTER_COMMAND>`)
  and handle every case it allows (for `KEY_ENTER_COMMAND`, `null`). Make
  helpers generic over the payload, or give them the exact payload type. Use
  `AnyLexicalCommand` for "any command", and drop explicit generics on
  `registerCommand`.

  ```ts
  // Before
  editor.registerCommand(
    KEY_ENTER_COMMAND,
    (event: KeyboardEvent) => onEnter(event),
    COMMAND_PRIORITY_LOW,
  );
  function press(command: LexicalCommand<KeyboardEvent>, event: KeyboardEvent) {
    editor.dispatchCommand(command, event);
  }
  // After
  editor.registerCommand(
    KEY_ENTER_COMMAND,
    event => (event ? onEnter(event) : false),
    COMMAND_PRIORITY_LOW,
  );
  function press<P>(command: LexicalCommand<P>, payload: P) {
    editor.dispatchCommand(command, payload);
  }
  ```

  Codemod: none.

### Deprecations

- **@lexical/table**: `$createTableSelection` deprecated ([#8855](https://github.com/meta/lexical/pull/8855))

  Replacement: `$createTableSelectionFrom`.

  Removal: not scheduled.

- **@lexical/table**: `TableSelection.getShape()` deprecated ([#8853](https://github.com/meta/lexical/pull/8853))

  Replacement: `$computeTableMap` with `$computeTableCellRectBoundary`.

  Removal: not scheduled.

### All changes

- lexical-markdown Bug Fix Preserve headings when typing list shortcuts (#8879) Steven Dang
- lexical-rich-text Bug Fix Forward editorConfig to QuoteNode.updateDOM (#8882) Sha Halimi
- lexical-table Bug Fix Table alignment fails when selecting in non-TL-BR direction (#8883) sahir
- Breaking Changelexical Chore Remove redundant registerCommandregisterNodeTransform generics (#8877) mayrang
- lexical-html Bug Fix Dispatch unrestricted CSS selector groups (#8873) Madan kumar
- lexical-playground Bug Fix Deterministic history coalescing for flaky webkit undo tests (#8874) Bob Ippolito
- lexical Performance Skip redundant selection restoration in removeTextFromCaretRange (#8872) mayrang
- lexical Refactor Simplify RangeSelection.insertText via removeText decomposition (#8870) mayrang
- lexical-list Chore Remove redundant decorator-adjacent backspace handler (#8871) mayrang
- lexical-table Feature Skip colgroup element in table DOM with undefined col widths (#8850) Zachary Gallafent
- lexical Bug Fix Create selection when clicking between block decorators on Firefox (#8862) mayrang
- fix config() synthesized getType() recurses infinitely when inherited as own static (#8867 follow-up) (#8869) Sherry
- lexicallexical-website Bug Fix Homepage crash from optimized dev build (#8861) Bob Ippolito
- lexical Bug Fix run editor updates dispatched from a read-only context in a fresh writable update (#8863) Sherry
- lexical Feature Editor operation benchmarks (#8856) mayrang
- lexical Chore Migrate LexicalSelection tests to buildEditorFromExtensions (#8865) mayrang
- fix config() synthesized getType() inherited by subclasses causes node-type collision (#8640) (#8867) Sherry
- fix config() auto-synthesized clone() loses properties when called directly (#8640) (#8864) Sherry
- lexical-tablelexical Feature Sticky scrollbar for overflowing tables (#8790) mayrang
- lexical-code-shiki Bug Fix Deduplicate async loads and merge into history (#8854) Alexis
- lexical-table Chore Remove dead code in table command handlers (#8857) mayrang
- lexical-tablelexical-playground Chore Deprecate getShape() and migrate playground (#8853) mayrang
- lexical-list Chore Rename isNestedListNode to isNestedListNode (#8843) Bob Ippolito
- lexical-playground Bug Fix account for sticky toolbar in scroll padding (#8849) Bob Ippolito
- Breaking Changeslexical Refactor Port node classes to the config() protocol (#8640) Bob Ippolito
- lexical-table Chore Deprecate createTableSelection in favor of createTableSelectionFrom (#8855) mayrang
- lexical-table Bug Fix Enable DELETELINECOMMAND in table cells (#8851) mayrang
- lexical Bug Fix Scope bench vitest projects to exclude regular test files (#8852) mayrang
- v0.48.0 (#8847) Bob Ippolito
- v0.48.0 Lexical GitHub Actions Bot

## v0.48.0 (2026-07-16)

### Behavior changes

- **@lexical/list**: Backspace at the start of a top-level list item turns it into a paragraph ([#8829](https://github.com/meta/lexical/pull/8829))

  `registerList` (used by `ListExtension` and `ListPlugin`) now handles
  `KEY_BACKSPACE_COMMAND` at `COMMAND_PRIORITY_BEFORE_EDITOR`, before the
  `@lexical/rich-text` handler. With a collapsed caret at the start of a
  top-level list item, Backspace turns the item into a paragraph, splitting
  the list around it when items follow. Before, Backspace at the start of a
  top-level item joined it to the end of the block above (the previous item,
  or a paragraph before the list); that now takes a second Backspace. Nested
  items were already outdented.
  `ListItemNode.collapseAtStart` changed to match and now returns `boolean`
  instead of `true`. That widened return type is filed here rather than as
  breaking because callers only test the result, and overrides that return
  `true` still type check.

  Verify: Backspace at the start of top-level list items, including tests that
  expect the item to join the block above, and any
  `KEY_BACKSPACE_COMMAND` handler of your own at `COMMAND_PRIORITY_EDITOR` or
  lower that expects to see this keystroke in a list item.

### Deprecations

- **@lexical/extension**: `$applyFormatToDom` deprecated ([#8826](https://github.com/meta/lexical/pull/8826))

  Replacement: `applyFormatToDom` (the function does not need an active editor).

  Removal: not scheduled.

### All changes

- lexical-reactlexical-table Bug Fix Enable table copy in read-only mode (#8845) mayrang
- lexical-extensionlexical-mdastdev-mdast-editor-example Feature Add MdastHtmlExtension and Markdown custom-construct examples (collapsible, kbd, alerts, footnotes) (#8826) Bob Ippolito
- Fix fail closed in LinkNode.sanitizeUrl() on unparseable URLs (XSS) (#8846) xiezhenjia-meta
- lexical Chore Fix serialize-javascript package dependency vulnerability (#8803) vijay ojha
- lexical-react Bug Fix Count block separators in character limit overflow wrapping (#8840) mayrang
- lexical-yjslexical-react Feature Customizable Yjs shared-type root name (#8841) mayrang
- lexical-list Bug Fix Backspace at start of list item outdents or converts to paragraph (#8829) mayrang
- lexical-table Feature Add moveTableRow function  Add missing export for unmergeCellNode (#8833) 
- lexical-link Bug Fix disable link opening for disabled autolink in (#8839) Olivier Chevallier
- lexical-rich-textlexical-plain-text Bug Fix dont cancel dragover for text drags so native drops work again (#8842) Bob Ippolito
- Open playground links in a new tab (#8837) Sherry
- lexical-react Bug Fix Merge adjacent OverflowNodes in useCharacterLimit (#8831) mayrang
- lexical-code-shiki Bug Fix force re-tokenize after async language load (#8830) Olivier Chevallier
- lexical-tablelexical-playground Bug Fix Auto-scroll while drag-selecting cells past the visible edge (#8822) Oleksandr Trukhnii
- lexical-mdastlexical-markdown Bug Fix Roundtrip overlapping inline formats (#8825) Bob Ippolito
- v0.47.0 (#8821) Bob Ippolito
- v0.47.0 Lexical GitHub Actions Bot

## v0.47.0 (2026-07-10)

### Breaking changes

- **@lexical/react, @lexical/devtools-core**: React 18 is the minimum ([#8782](https://github.com/meta/lexical/pull/8782))

  Peer dependencies require `react` and `react-dom` `>=18`.

  Detect: `react` below 18 in your `package.json`.

  Migration: upgrade React to 18 or later.

### Behavior changes

- **lexical**: Segmented `TextNode` switches to `normal` during IME composition ([#8784](https://github.com/meta/lexical/pull/8784))

  Composing in the middle of a segmented `TextNode` keeps the
  node and its DOM, temporarily switching it to `normal` mode until
  composition ends.

  Detect: transforms or overrides that assume a segmented node is always
  in segmented mode (for example mention nodes).

  Migration: handle the transient `normal` mode.

  Verify: IME input inside mentions or other segmented nodes.

### All changes

- lexicallexical-rich-text Bug Fix Fix formatText toggle direction and add SETTEXTFORMATCOMMAND (#8807) mayrang
- scripts Bug Fix Let npm prompt for OTP when publishing bootstrap stubs (#8820) Bob Ippolito
- lexical-playground Bug Fix Clear inline font-size when converting to heading (#8800) mayrang
- lexical-tablelexical-playground Feature setTableRowIsHeader and setTableColumnIsHeader utilities (#8815) mayrang
- lexical-website Documentation Update Rewrite testing guide (#8811) mayrang
- lexical-mdastlexical-rich-text Feature lexicalmdast, a micromarkmdast-based alternative to lexicalmarkdown (#8794) Bob Ippolito
- Make dependency-check resilient to transient registry errors (#8818) Gerard Rovira
- lexical Refactor Move event module globals into per-editor InputState (#8809) mayrang
- lexical Bug Fix getDocument() should fall back to the global document when there is no active editor (#8813) Sherry
-  lexical-playground Bug Fix Keep cell background color modal open on first click (#8806) sahir
- lexical-playground Bug Fix Use consistent default maxWidth for markdown-imported images (#8810) mayrang
- lexical-devtoolslexical-playground Chore Update flow, hermes, and babel packages to latest (#8795) Bob Ippolito
- Add a 7-day pnpm minimumReleaseAge to match the Dependabot cooldown (#8808) Gerard Rovira
- lexical Chore Fix tmp package dependency vulnerability (#8802) vijay ojha
- lexical Chore Add missing Flow type declarations (#8799) mayrang
- lexical-markdown Feature Add generateNodesFromMarkdownString (#8789) mayrang
- lexicallexical-playground Chore Refactor IME composition test infrastructure and add browser-level coverage (#8793) mayrang
- lexical-playground Bug Fix Use viewBox dimensions for unsized Excalidraw output (#8798) mayrang
- lexical-table Bug Fix Export insertTableRowAtNode and insertTableColumnAtNode (#8791) 
- lexical-playgroundlexical-website Feature Add Vercel Analytics and Speed Insights (#8796) Gerard Rovira
- lexicallexical-eslint-plugin Feature Add getDocument() API and Shadow DOM lint enforcement (#8788) mayrang
- scripts Bug Fix strip misplaced pure annotations from prod builds (#8786) Bob Ippolito
- lexical Bug Fix deleteCharacter overwrites X11 PRIMARY selection via Selection.modify (#8774) Bob Ippolito
- lexical-playground Bug Fix Support Unicode URLs in autolink matcher (#8787) mayrang
- lexical-table Feature Spread pasted TSV text across table cells (#8780) mayrang
- Breaking Changelexical Bug Fix Preserve DOM element when composing on segmented TextNode middle (#8784) mayrang
- Breaking Changelexical-reactlexical-devtools-core Chore Drop React 17 support, baseline is now React 18 (#8782) Bob Ippolito
- lexical-playgroundlexical Feature Ruby annotation node with floating editor (#8741) mayrang
- lexical-playground Feature Find and Replace (#8779) mayrang
- lexical-playground Bug Fix restore RTL checkbox position in checklist (#8783) Aldo Ryanda
- lexical-rich-text Bug Fix Stop ArrowUpDown from skipping block decorators (#8775) mayrang
- lexical-playground Bug Fix Convert remaining icon glyphs to mask-image for forced-colors support (#8781) mayrang
- fix(lexical) use extends for type parameter bound in registerEventListeners flow type (#8778) Sherry
- lexical Bug Fix Keep selection inside single-child inline elements (#8772) mayrang
- lexical Feature registerEventListener  registerEventListeners DOM helpers (#8767) Bob Ippolito
- lexical-playground Bug Fix Restore floating toolbar comment icon after mask-image conversion (#8773) mayrang
- lexical Bug Fix Skip ZWSP insertion for format mismatch on Android Chrome (#8769) mayrang
- lexical-a11ylexical-reactlexical-playgroundlexical-website Feature lexicala11y framework-agnostic accessibility helpers  WCAG AA reference adoption (#8591) mayrang
- Add missing copyright headers to 4 source files (#8768) xiezhenjia-meta
- lexical-website Bug Fix Remove horizontal scroll on homepage hero (#8760) Bakhtiyar
- lexical-selection Bug Fix re-resolve detached firstBlock in insert (#8764) Olivier Chevallier
- lexical Modernize InlineFormattableNode Flow stub syntax rejected by fb-www flow strict (#8763) Sherry
- lexical-utils Bug Fix positionNodeOnRange leaking orphan rect nodes when rects shrink (#8762) Durvesh Pilankar
- docs fix duplicated words in comments and docs (#8761) Durvesh Pilankar
- lexical-selection Bug Fix Properly handle block end focus in backward selections during setBlocksType (#8753) Olivier Chevallier
- lexicallexical-extension Bug Fix Align DecoratorTextNode format with TextNode in mixed selections (#8737) sahir
- lexical Bug Fix Clean up trailing shadow root after select-all delete (#8751) mayrang
- lexicallexical-rich-text Bug Fix Place block cursor between decorators and shadow roots (#8758) mayrang
- lexical-playground Bug Fix Deduplicate speech-to-text insertion on Android Chrome (#8759) mayrang
- lexical Bug Fix Prevent deleteLine from removing adjacent block decorators (#8744) mayrang
- build(deps) bump actionscheckout from 6 to 7 in the github-actions group (#8757) dependabotbot
- ci Add internal-registry dependency availability check (#8756) Gerard Rovira
- lexical Bug Fix Prevent text duplication on iOS Safari when formatting during composition (#8755) mayrang
- lexical-codelexical-playground Bug Fix Prevent formatting on TabNode inside code blocks (#8752) mayrang
- lexical Bug Fix Defer onUpdate callbacks during nested commits (#8672) Rohith Matam
- lexical-extensionlexical-playground Chore Some cleanups (#8732) Sergey Gorbachev
- lexical-markdown Bug Fix keep fence-like lines inside a code block as content (#8734) German Jablonski
- v0.46.0 (#8748) Bob Ippolito
- v0.46.0 Lexical GitHub Actions Bot

## v0.46.0 (2026-06-25)

### Breaking changes

- **lexical**: Traversal methods and `$getNodeByKey` return the base node type unless a type argument is written ([#8661](https://github.com/meta/lexical/pull/8661))

  `getParent`, `getChildren`, `getFirstChild`, `getLastChild`,
  `getNextSibling(s)`, `getPreviousSibling(s)`, `getChildAtIndex`,
  `getFirstDescendant`, `getLastDescendant`, `getDescendantByIndex` (and
  their `OrThrow` forms), `$getNodeByKey` and `$getNodeByKeyOrThrow` gained
  a first overload with no type parameter that returns `LexicalNode` (or
  `ElementNode` for `getParent` and `getParentOrThrow`), in TypeScript and
  Flow (where `getParents`, already non-generic in TypeScript, got the same
  overload). The generic overload is kept but deprecated (see Deprecations), and
  TypeScript only picks it when the type argument is written out. A call
  without one used to infer the node type from where its result went; it now
  returns the base type, so code that compiled before can fail to type check.
  Runtime behavior is unchanged.

  Detect: calls to these methods without a type argument whose result goes
  straight to a narrower node type: an annotated variable
  (`const p: ParagraphNode | null = node.getFirstChild()`), a function
  argument (`$styleList(root.getFirstChildOrThrow())`, where `$styleList` is
  a function of yours whose parameter is a `ListNode`), the return value of a function declared to return a node
  subclass, or a property or array of a subclass type
  (`const items: ListItemNode[] = list.getChildren()`). After upgrading,
  TypeScript reports TS2322 (`Type 'LexicalNode | null' is not assignable to
  type ...` or `Type 'LexicalNode[]' is not assignable to type ...`), TS2345
  (`Argument of type 'LexicalNode' is not assignable to parameter of type
  ...`), or, for a return value, TS2740 (`Type 'LexicalNode' is missing the
  following properties from type ...`). Calls that pass a type argument (`getFirstChild<ParagraphNode>()`)
  still compile until v0.53.0, which removes that overload.

  Migration: call the method without a type argument and narrow the result
  with a node guard (`$isListNode`, `$isParagraphNode`, ...) before passing
  it on. Adding a type argument also compiles, but only until v0.53.0.

  ```ts
  // $styleList is your own function: (list: ListNode) => void
  // Before: T was inferred as ListNode from the parameter type
  $styleList(root.getFirstChildOrThrow());
  const node: ParagraphNode | null = $getRoot().getFirstChild();
  // After
  const first = root.getFirstChildOrThrow();
  if ($isListNode(first)) {
    $styleList(first);
  }
  const node = $getRoot().getFirstChild();
  if ($isParagraphNode(node)) {
    // node: ParagraphNode
  }
  ```

  Codemod: none; each call site needs a guard that fits its context.

- **lexical**: `$getNearestNodeFromDOMNode(rootElement)` returns `RootNode` ([#8588](https://github.com/meta/lexical/pull/8588))

  The root element resolves to the `RootNode` instead of `null`
  in `$getNearestNodeFromDOMNode` and `$getNodeFromDOM`.

  Detect: calls to those functions whose result is compared to `null` to
  detect the root element.

  Migration: check `$isRootNode(result)` as well.

- **lexical, @lexical/clipboard, @lexical/html, @lexical/yjs**: Element `NodeSelection` copies include children; Yjs v2 sync signature ([#8603](https://github.com/meta/lexical/pull/8603))

  Copying a `NodeSelection` that contains an `ElementNode`
  includes its children. The experimental `syncLexicalUpdateToYjsV2__EXPERIMENTAL`
  takes a new `dirtyLeaves` argument between `dirtyElements` and
  `normalizedNodes`.

  Detect: copy/cut of selected element nodes; direct calls to
  `syncLexicalUpdateToYjsV2__EXPERIMENTAL`.

  Migration: pass `dirtyLeaves` from the update listener payload.

  Verify: copy/cut of selected element nodes.

- **@lexical/link**: `toggleLink` removed ([#8704](https://github.com/meta/lexical/pull/8704))

  The deprecated `toggleLink` export is removed.

  Detect: `toggleLink` imported from `@lexical/link`.

  Migration: rename to `$toggleLink`; `toggleLink` was an alias of it,
  so arguments and calling context are unchanged.

- **@lexical/list**: `insertList` / `removeList` removed ([#8704](https://github.com/meta/lexical/pull/8704))

  The deprecated `insertList(editor, listType)` and
  `removeList(editor)` exports are removed.

  Detect: `insertList` or `removeList` imported from `@lexical/list`.

  Migration:

  ```ts
  // Before
  insertList(editor, 'bullet');
  removeList(editor);
  // After (or dispatch INSERT_UNORDERED_LIST_COMMAND / REMOVE_LIST_COMMAND)
  editor.update(() => $insertList('bullet'));
  editor.update(() => $removeList());
  ```

- **@lexical/react**: `ContentEditable` `Props` type removed ([#8704](https://github.com/meta/lexical/pull/8704))

  The `Props` type alias exported by
  `@lexical/react/LexicalContentEditable` is removed.

  Detect: `import type {Props} from '@lexical/react/LexicalContentEditable'`.

  Migration: use `ContentEditableProps`.

### Behavior changes

- **lexical**: Managed line breaks are tagged; `insertNodes` keeps a leading linebreak ([#8615](https://github.com/meta/lexical/pull/8615))

  Reconciler-inserted `<br>`s carry
  `data-lexical-managed-linebreak="true"` (on iOS Safari sometimes an `<img>`
  with the same attribute). `RangeSelection.insertNodes` keeps the first
  `LineBreakNode` when inserting inline content before a block.

  Detect: DOM or HTML snapshot tests; code that queries `br` in the
  editor DOM.

  Migration: update snapshots or ignore the attribute.

  Verify: DOM snapshots; inserting content with leading line breaks.

### Deprecations

- **lexical**: Type arguments on node traversal methods deprecated ([#8661](https://github.com/meta/lexical/pull/8661))

  Replacement: call without a type argument and narrow with a type guard such as `$isParagraphNode`. Applies to the traversal methods listed under Breaking changes and to `$getNodeByKey` / `$getNodeByKeyOrThrow`. Calls that relied on an inferred type argument are already broken in this version; see the Breaking changes entry.

  Detect: explicit type arguments on these methods, such as `getParentOrThrow<ListItemNode>()`. Calls without one are covered by the Breaking changes entry.

  Removal: v0.53.0 for TypeScript; [#9479](https://github.com/meta/lexical/pull/9479) removes the generic overloads. The Flow declarations keep them, still deprecated, after [#9529](https://github.com/meta/lexical/pull/9529).

- **@lexical/html, @lexical/rich-text, @lexical/list, @lexical/link, @lexical/table, @lexical/code**: `RichTextImportExtension` and the other per-package DOM import extensions deprecated ([#8662](https://github.com/meta/lexical/pull/8662))

  Replacement: remove them from your dependencies; the node extensions (`RichTextExtension`, `ListExtension`, `LinkExtension`, `TableExtension`, `CodeExtension`, `HorizontalRuleExtension`) register their own DOM import rules. These are experimental APIs.

  Removal: no earlier than v0.53.0; [#9316](https://github.com/meta/lexical/pull/9316) removes it after v0.52.0.

- **lexical**: `removeFromParent` and `isSelectionCapturedInDecoratorInput` deprecated ([#8603](https://github.com/meta/lexical/pull/8603))

  Replacement: `$removeFromParent` and `$isSelectionCapturedInDecoratorInput`.

  Removal: not scheduled.

- **@lexical/react**: `getScrollParent` from `@lexical/react/LexicalTypeaheadMenuPlugin` deprecated ([#8733](https://github.com/meta/lexical/pull/8733))

  Replacement: `getScrollParent` from `@lexical/utils`.

  Removal: not scheduled.

### All changes

- lexical Bug Fix Ignore beforeinput and input events in captured decorators (#8740) Bob Ippolito
- lexical Modernize Flow type-stub syntax rejected by fb-www flow strict (#8742) Sherry
- lexical Bug Fix Refactor class inheritance loops to use an inheritsLoose-safe helper (#8739) Bob Ippolito
- lexical Refactor Improve error messages for invalid node classes and cache getStaticNodeConfig (#8735) Bob Ippolito
- lexical-utilslexical-react Chore Move getScrollParent to lexicalutils (#8733) mayrang
- lexical Feature Support DOM shadow roots via platform selection APIs (#8694) mayrang
- lexical Bug Fix Normalize non-inline nodes when inserting into inline-only parents (#8715) Bob Ippolito
- lexical-utils Add dedupeSelectionRects fix duplicateextra selection rects on WebKit (#7106, #7492) (#8709) Provi
- lexical-markdown Bug Fix Preserve inline formatting when wrapping already-formatted text with matching markers (#8728) Koki Sato
- fix(lexical) guard klass.prototype null check in getStaticNodeConfig (#8726) Sherry
- lexical-plain-textlexical-rich-text Bug Fix Refresh iOS keyboard suggestion bar after Backspace for all locales (#8725) Sergey Gorbachev
- lexical-markdown Bug Fix Inline code spans containing backticks (#8723) Baptiste Jamin
- lexicallexical-rich-textlexical-clipboard Bug Fix Named-slot typing  Backspace  Copy  hydrate paths (#8716) mayrang
- lexical-mark Chore Widen MarkNode method return types to boolean (#8717) Patrick Moody
- lexical-playground Bug Fix Render PageBreakNode as hr so Safari fires beforeinput after paste (#8719) mayrang
-  Refactor Migrate editor.getEditorState().read(...) to editor.read(latest, ...) (#8703) Bob Ippolito
- lexical-reactlexical-playground Refactor Replace react-error-boundary with a self-contained LexicalErrorBoundary (#8720) Bob Ippolito
- lexical-reactlexical-linklexical-historylexical-extension Docs API doc coverage of react exports (#8714) Bob Ippolito
- lexical Bug Fix Insert nodes at the block cursor inside a shadow root (#8708) Bob Ippolito
- lexical-link Bug Fix Preserve LinkNode wrap on copy in FirefoxSafari (#8705) mayrang
- Breaking Changeslexical-linklexical-listlexical-react Chore Remove a subset of v0.32.1-deprecated exports (#8704) Bob Ippolito
- lexical-clipboard Bug Fix Correct type-checking (#8706) Sergey Gorbachev
- Breaking Changeslexicallexical-yjslexical-clipboardlexical-htmllexical-playground Feature Named slots (#8603) mayrang
- lexical-playground Bug Fix Preserve block equation markdown (#8562) Vivek JM
- lexical Bug Fix Recheck text node contents on deletion with composition (#8701) EWS
- lexical Feature Replace LexicalEditor.readPending with editor.read(mode, fn) overload (#8702) Bob Ippolito
- lexical-playground Bug Fix CodeBlock layout-exit e2e expected HTML (#8695) mayrang
- Breaking Changelexical Fix Preserve the first linebreak when passing inline nodes to insertNodes and add data-lexical-managed-linebreak attribute to managed linebreaks (#8615) Sergey Gorbachev
- lexical Chore Remove unused tmp dependency (#8693) Noritaka Kobayashi
- lexical Bug Fix Reuse the empty trailing block when typing at root  last-offset selection (#8686) mayrang
- lexical-markdown Bug Fix code spans should bind tighter than text-match transformers (#8688) Bob Ippolito
- lexical-utilslexical-playground Bug Fix Double paragraph creation when exiting a nested code block (#8684) Sergey Gorbachev
- lexical-rich-textlexical-plain-text Spec hardening call event.preventDefault() in dragover for HTML5 DnD compliance (#8663) sahir
- lexical-react Refactor Use hook syntax in .js.flow files to better declare intent (#8682) Sam Zhou
- lexical-playground Bug Fix clear block alignment and indent with a collapsed selection but not a partial one (#8666) Achal Jhawar
- lexical-list Bug Fix Preserve previous DecoratorNode on Backspace at the start of a top-level list (#8676) mayrang
- lexical-markdown Bug Fix Update ordered list start when typing a marker before it (#8678) mayrang
- lexical Bug Fix Emit COMPOSITIONENDTAG from the Firefox onInput defer branch (#8680) mayrang
-  Chore always use T syntax instead of ArrayT in TypeScript and Flow (#8675) Bob Ippolito
- lexical-table Bug Fix dont throw on stale table node keys in handleTableSelectionChangeCommand (#8674) Bob Ippolito
- ci Bug Fix Fix intermittent EACCES in Windows CI browser tests by pinning Vitest browser port (#8673) Bob Ippolito
- lexicallexical-utilslexical-extensionlexical-playground Feature SelectBlockExtension (#8532) Sergey Gorbachev
- lexical-dragon Bug Fix Handle makeChanges messages and the listener registration race (#8665) Bruno Prieto
- lexical Bug Fix stop infinite-update-loop detector over-firing on bounded activity (fast typing) (#8635) Sherry
- lexical Chore stop using deprecated traversal type parameters in tests (#8667) Bob Ippolito
- Breaking Changes Refactor Register DOMImportExtension rules implicitly via node extensions and make tree-shaking annotations effective (#8662) Bob Ippolito
- Breaking Changelexical Chore deprecate unsafe type parameters on node traversal methods (#8661) Bob Ippolito
- lexical-yjs Bug Fix Yjs desynchronizes after clearing all nodes (#8646) sahir
- lexicallexical-yjs Bug Fix avoid empty-paragraph echo and splice crash on collab undo (#6614) and dont preserve tags on non-dirty update (#8651) 0x1vn
- lexicallexical-react Bug Fix actually route the update-recursion guard through editor.onWarn end-to-end (follow-up to #8644) (#8658) Sherry
- lexical-yjs Bug Fix keep collab cursor at element end when decoding an out-of-range position (#8652) 0x1vn
- lexical-playground Bug Fix Fix the importmap of the esm proof of concept (#8655) Bob Ippolito
- lexical Feature add an onWarn editor hook and route the update-recursion guard through it (#8644) Sherry
- lexicallexical-historylexical-rich-textlexical-plain-text Feature Snapshot history before cutpaste operations (#8649) Bob Ippolito
- examples Chore Replace node-state-style with the dev-examples version (#8647) Bob Ippolito
- lexical-yjslexical-react Feature Render collab cursors via CSS custom Highlight API (#8550) Hamza Khuswan
- lexical-code-corelexical-playground Feature Create paragraph around the code node when navigating with the arrow keys (#8393) Sergey Gorbachev
- lexical Extend the config() protocol with accessor-based nominal typing (#8645) Bob Ippolito
-  Chore require all changes to be backwards compatible (#8634) Sherry
- lexical-playground Chore Remove localhost1235 validation server code from ActionsPlugin (#8639) Bob Ippolito
- lexical Chore cover both devInvariant branches in update-recursion guard test (#8638) Sherry
- lexical-playground Chore De-flake collab Undo with collaboration on e2e test (#8637) Bob Ippolito
-  Bug Fix Surface a clear error when TypeScript (5.2) cant read the package exports (#8628) Bob Ippolito
- lexical Bug Fix use devInvariant for update recursion guard to avoid reporting a recovered condition as an uncaught error (#8631) Sherry
- fix bump astro to 6.1.10 to resolve CVE-2026-45028 (#8566) freddymeta
- build(deps) bump vitest to 4.1.8 in examples (CVE-2026-47429) (#8633) xiezhenjia-meta
- build(deps) bump webpack-dev-server to 5.2.4 (CVE-2026-6402) (#8632) xiezhenjia-meta
- build(deps-dev) bump the dev-dependencies group across 1 directory with 29 updates (#8630) dependabotbot
- build(deps) bump huggingfacetransformers from 4.0.1 to 4.2.0 (#8629) dependabotbot
- build(deps) bump lucide-react from 0.503.0 to 1.17.0 (#8625) dependabotbot
- build(deps) bump shikijslangs from 3.23.0 to 4.2.0 (#8626) dependabotbot
- build(deps) bump yjs from 13.6.30 to 13.6.31 (#8624) dependabotbot
- build(deps) bump shikijsengine-javascript from 4.0.2 to 4.2.0 (#8622) dependabotbot
- build(deps-dev) bump the flow-and-hermes group with 5 updates (#8619) dependabotbot
- build(deps) bump rolluprollup-linux-x64-gnu from 4.52.0 to 4.61.0 (#8621) dependabotbot
- build(deps) bump the docusaurus-and-typedoc group with 2 updates (#8618) dependabotbot
- lexical Refactor assumeEditor now uses devInvariant instead of invariant to warn instead of throwing in prod (#8617) Bob Ippolito
- lexical-yjs Bug Fix Local range selection grows when collaborator  (#8611) sahir
- revert(lexical) remove root-element carveout from #8613 (keep the typing test) (#8616) Sherry
- fix(lexical) reconcile DOM mutations targeting the root element (#8613) Sherry
- lexical-extensionlexical-reactlexical-playground Chore Add Vitest browser-mode tests via the Playwright runner (#8614) Bob Ippolito
- Include editor namespace in infinite-update-loop detector error (#8612) Sherry
- lexical-rich-text Bug Fix Caret stuck when block has no leading or trailing text (#8604) mayrang
- lexical-code-prismlexical-playground Feature Add Go to code language options (#8600) meaqua9420
- lexical-code-shiki Bug Fix Set the unsupported syntax flag only once (#8606) Sergey Gorbachev
- lexical-playground Chore De-flake e2e timing- and history-dependent tests (#8595) Bob Ippolito
- lexical-playgroundlexical-website Feature Non-printing marks (#8592) (#8594) mayrang
- lexical-playground Bug Fix AutocompleteExtension wordlist returns the highest-priority completion (#8599) Bob Ippolito
- ci Bug Fix Trusted-publishing follow-ups (TTY-aware setup script, unify nightly, drop NPMTOKEN) (#8597) Bob Ippolito
- lexical-playground Feature Korean IME autocomplete with composition-idle ghost (#8574) mayrang
- lexical Bug Fix TabNode.setTextContent for Safari IME composition (#8598) mayrang
- lexicallexical-extensionlexical-markdownlexical-playgroundlexical-yjs Bug Fix Linear-time regexes, prototype-pollution guards, and faster CSS parsing (#8593) Bob Ippolito
- ci Refactor Consolidate release workflows  npm trusted publishing (#8587) Bob Ippolito
- Breaking Changelexical Feature Generalize captured selection via setDOMUnmanaged(captureSelection)  root lexicalKey stash (#8588) mayrang
- lexical-playgroundlexical-htmllexical-extension Refactor Migrate playground HTML importexport to the DOMImportExtension pipeline (#8590) Bob Ippolito
- lexical-link Bug Fix Skip link wrapping on paste for non-simple text nodes (#8513) abhishekvishwakarma007
- fix(lexical-html) generateHtmlFromNodes should self-establish active-editor scope (back-compat for #8519) (#8589) Sherry
- lexicallexical-code-corelexical-code-prismlexical-code-shiki Chore Consolidate text tokenization through tokenizeRawText  generateNodesFromRawText (#8579) Bob Ippolito
- lexical-playground Chore Audit and de-flake the e2e suite (remove all flaky tags) (#8585) Bob Ippolito
- build(deps-dev) bump tmp from 0.2.5 to 0.2.6 (#8573) dependabotbot
- v0.45.0 (#8580) Bob Ippolito
- v0.45.0 Lexical GitHub Actions Bot

## v0.45.0 (2026-05-29)

### Breaking changes

- **lexical, @lexical/html, @lexical/selection, @lexical/utils**: `DOMSlot` generalized ([#8519](https://github.com/meta/lexical/pull/8519))

  `DOMSlot` can describe arbitrary DOM containers and
  `DOMRenderExtension` overrides flow through `$getDOMSlot`. `markSelection`
  is rewritten on top of it.

  Detect: overrides of `getDOMSlot`; code that subclasses or constructs
  `ElementDOMSlot`.

  Migration: re-check the types of those overrides; see
  [DOM rendering](https://lexical.dev/docs/serialization/dom-render).

### Behavior changes

- **lexical**: `$getReconciledDirection` walks through shadow roots ([#8479](https://github.com/meta/lexical/pull/8479))

  Elements inside shadow roots (for example table cells) inherit
  direction like other elements.

  Detect: code relying on direction inheritance stopping at tables or
  other shadow roots.

  Verify: RTL content inside tables.

- **lexical, @lexical/rich-text**: Backspace at block start preserves the current block ([#8493](https://github.com/meta/lexical/pull/8493))

  Backspace at the start of a non-empty block after an empty
  block removes the empty block and keeps the current block's type, and a
  first heading is no longer replaced on every Backspace.

  Detect: tests asserting the old merge result or node keys after
  Backspace.

  Migration: update expectations.

  Verify: Backspace at the start of headings, quotes, and list items.

- **lexical**: Selection follows nodes moved between parents ([#8501](https://github.com/meta/lexical/pull/8501))

  `replace`, `insertBefore`, `insertAfter` and other callers that
  move a node adjust the selection to follow it.

  Detect: transforms or update listeners that read selection offsets
  after moving nodes.

  Migration: None, unless code depended on the stale offsets.

  Verify: features that move nodes containing the caret.

- **@lexical/markdown**: Markdown shortcuts fire after IME composition ([#8503](https://github.com/meta/lexical/pull/8503))

  Markdown shortcuts typed through IME composition trigger once
  the composition is committed.

  Detect: markdown shortcuts with CJK input methods.

  Verify: markdown shortcuts with an IME.

- **@lexical/extension, @lexical/rich-text, @lexical/plain-text**: Empty inline elements are removed (`NormalizeInlineElementsExtension`) ([#8497](https://github.com/meta/lexical/pull/8497))

  `registerRichText` / `registerPlainText` register a transform
  that removes empty inline elements such as `LinkNode`.

  Detect: features that intentionally keep empty inline `ElementNode`s.

  Migration: with extensions,
  `configExtension(NormalizeInlineElementsExtension, {disabled: true})`;
  otherwise make the node non-empty or override the behavior.

  Verify: empty links and other inline wrappers.

- **lexical, @lexical/extension, @lexical/rich-text, @lexical/plain-text**: Triple-click normalization moved to `NormalizeTripleClickSelectionExtension` ([#8520](https://github.com/meta/lexical/pull/8520))

  The core editor no longer normalizes triple-click selection;
  rich text and plain text register the new extension.

  Detect: editors that use neither `registerRichText` /
  `registerPlainText` nor the matching extensions.

  Migration: add `NormalizeTripleClickSelectionExtension` from
  `@lexical/extension`.

  Verify: triple-click a paragraph.

### Deprecations

- **@lexical/selection**: `getStyleObjectFromRawCSS` deprecated ([#8447](https://github.com/meta/lexical/pull/8447))

  Replacement: `getStyleObjectFromCSS` (it is an alias).

  Removal: not scheduled.

### All changes

- cilexical Bug Fix Upgrade playwrighttest to 1.60.0 (#8582) Bob Ippolito
- lexical-htmllexical-playground Feature Conditional DOM render overrides (disabledForEditordisabledForSession) (#8575) Bob Ippolito
- fix prevent MOVETOENDMOVETOSTART crash on decorator-only elements (#8577) Sherry
-  Refactor Publish packages from their root directory (#8554) Bob Ippolito
- lexical-website Documentation Tuning HistoryExtension for long sessions (#8546) Bob Ippolito
- lexical-html Feature DOMImportExtension - replacement for importDOM (#8528) Bob Ippolito
- lexical-website Feature Server-rendered Copy page Markdown button (#8570) Bob Ippolito
- ci Use playwright install-deps instead of apt-get (#8572) Bob Ippolito
- lexical-website Bug Fix Fix crash on docserror page from undefined process (#8557) Bob Ippolito
- lexical Bug Fix Correct children fast-path text size for cross-parent-moved elements (#8569) Bob Ippolito
- Breaking Changelexicallexical-htmllexical-selectionlexical-utilslexical-playground Feature Generalize DOMSlot and add DOMRenderExtension override surface (#8519) mayrang
- lexical-playground Bug Fix Build dev playground in development mode (#8565) Bob Ippolito
- lexical Bug Fix Skip reconcileChildren fast path during full reconcile (#8564) Bob Ippolito
- lexicallexical-rich-textlexical-code-core Bug Fix Cursor stuck before leading inline DecoratorNode (#8558) mayrang
- lexical-code-prismlexical-code-shikilexical-playground Feature Allow null Tokenizer.defaultLanguage to preserve markdown  round-trip (#8553) mayrang
- lexical-extensionlexical-playground Feature Insert paragraph on click after the last block (#8549) mayrang
- lexical-playground Bug Fix Normalize collapsible content children (#8539) Rohan Patnaik
- lexical Bug Fix Cache last-child kind for trailing-br reconcile (#8548) mayrang
- lexical-markdown Chore Cover bold italic markdown round trip (#8541) Rohan Patnaik
- lexical-extensionlexical-htmllexical-utilslexical Chore Migrate away from legacy flow syntax (#8547) Sam Zhou
- lexical Feature Detect infinite recursion in update listeners (#8542) mayrang
- lexical-playground Bug Fix EquationNode click  NodeSelection  empty-input Backspace removes (#8534) mayrang
- build(deps) bump serialize-javascript from 6.0.2 to 7.0.4 (#8540) dependabotbot
- lexical-history Feature Add maxDepth option to HistoryExtension (#8537) Bob Ippolito
- lexical Feature ElementNode importexport support for data-lexical-indent (#8536) Bob Ippolito
- lexical-markdown Bug Fix Fix Markdown import with Unicode whitespace (#8535) Rodrigo Lungui
- lexical-website Bug Fix Remove embed1 from non-iframe StackBlitz links (#8531) Bob Ippolito
- lexical Bug Fix handle triple-click overselection in setBlocksType (#8517) Mike Dalessio
- Breaking Changelexicallexical-extensionlexical-rich-textlexical-plain-text Feature Move triple click selection handling to NormalizeTripleClickSelectionExtension (#8520) Bob Ippolito
- lexical-rich-text Bug Fix Insert paragraph on Enter for a block DecoratorNode NodeSelection (#8526) mayrang
- lexical-yjs Chore Fix RenderSnapshot comment typo (#8527) Shaurya Singh
- lexical-playground Bug Fix Fix unawaited playwright promises in e2e test suite (#8521) Bob Ippolito
- ci Chore pin Windows e2e runners to windows-2022 (#8522) Bob Ippolito
- lexicallexical-yjslexical-playground Chore Respect browserslist (#8512) Sergey Gorbachev
- lexical-react Feature optional async onClose for LexicalTypeaheadMenuPlugin (#8489) Abhinav Gautam
- lexical-markdown Bug Fix run element markdown shortcuts on Enter (#8488) Abhinav Gautam
- lexical-website Bug Fix Correct links to included extensions (#8523) duyda
- lexical-code-shikinextjs-code-shiki Bug Fix Externalize shiki dependencies in the published bundle (#8514) Bob Ippolito
- lexical-website Bug Fix Drop Vercel Analytics inject and unwrap chat input from flex parent (#8509) mayrang
- lexical-website Refactor Drop docusaurus-plugin-internaldocs-fb preset (#8516) Gerard Rovira
- ci Refactor Use composite actions to simplify github workflows (#8504) Bob Ippolito
- lexical-extension Bug Fix Set the correct default canIndent (#8510) Sergey Gorbachev
- lexicallexical-listlexical-selectionlexical-link Refactor Centralize replace-area selection mapping  bulk splice (#8505) mayrang
- lexical-table Bug Fix prevent crash when moving selection with arrow key outside of nested table (#8502) Randal
- Breaking Changelexical-extensionlexical-rich-textlexical-plain-text Feature Remove empty inline elements (#8497) Sergey Gorbachev
- Breaking Changelexical-markdown Bug Fix Apply markdown shortcuts on composition-committed triggers (#8503) mayrang
- lexical-playground Chore Drop FIXME #8348 Firefox ArrowDown workaround in Tables.spec.mjs (#8508) Mark Feng
- lexical Perf Children fast path with suffix-incremental cache update in reconcileChildren (#8482) mayrang
- Breaking Changelexical Bug Fix Adjust selection when removeFromParent callers move a node out of its parent (#8501) mayrang
- lexical-playground Bug Fix Set font-size for h2 (#8496) Sergey Gorbachev
- ci Bug Fix Run extended tests on new commits to approved PRs (#8499) Bob Ippolito
- build(deps) bump mermaid from 11.14.0 to 11.15.0 (#8500) dependabotbot
- lexical-website Chore pnpm run update-team-data (#8498) Bob Ippolito
- lexical Bug Fix Handle iOS 10-key Korean IME deleteContentBackward with targetRange (#8475) kotom320
- Breaking Changelexical Bug Fix Backspace at block start preserves the current block (#8493) mayrang
- ci Bug Fix Only cancel in-progress workflows on newer commits (#8494) Bob Ippolito
- exampleslexical-website Feature Add markdown-editor split-view example (#8464) Bob Ippolito
- lexical-table Bug Fix Attach window pointerdown handler when root element is set after register (#8492) Bob Ippolito
- lexical-react Chore Make onOpenEmbedModalForConfig prop optional in LexicalAutoEmbedPlugin (#8485) Sergey Gorbachev
- lexical-code-core Bug Fix detect nested br elements in pasted code (#8487) Danyal Ahmed
- lexical Bug Fix keep caret above the on-screen keyboard after Enter (#8486) jWA
- lexical-playground Fix Prevent auto-zoom when focusing in the editor in iOS Safari (#8480) Sergey Gorbachev
- Breaking Changelexical Bug Fix Include shadow root in getReconciledDirection (#8479) Ibrahim El-bastawisi
- Fix Copyright statement to match OSS automated checkup regex (#8483) Sherry
- lexical Bug Fix Preserve queued updates and tags through setRootElement (#8470) mayrang
- lexical Perf Adopt GenMap copy-on-write for NodeMap and reconciler keyToDOMMap (#8481) mayrang
- lexical-react Bug Fix ExtensionComponent support for output Components with required props (#8472) Bob Ippolito
- lexical-history Feature Add canUndo and canRedo ReadonlySignals to HistoryExtension output (#8465) Bob Ippolito
- lexical Documentation Add TSDoc for LexicalNodeReplacement and withKlass (#8471) Mark Feng
- examples Chore Disable skipLibCheck in react-rich for lib-types regression coverage (#7093) (#8473) Mark Feng
- lexical Refactor Cache RangeSelection.isBackward() result on the instance (#8474) mayrang
- lexical-website Documentation Add missing lexicalreact plugin docs (#8476) abhishekvishwakarma007
- lexical-website Documentation Update Document NodeState in config JSON serialization (#8467) Mark Feng
- lexical Bug Fix Resolve --lexical-indent-base-value via CSS var() instead of pre-computing in JS (#8466) mayrang
- lexical-website Fix copyright statement to pass OSS automated checkup (#8463) Sherry
- build(deps) bump chakra-uireact from 2.10.9 to 3.35.0 (#8457) dependabotbot
- lexicallexical-list Feature Add setFormatFromDOM function and use it to import alignment for ListItem (#8460) Sergey Gorbachev
- examples Docs Add the missing links to the sandbox (#8462) Sergey Gorbachev
- lexical-yjs Bug Fix Handle node state being removed on non-TextNodes in collab v2 (#8461) James Fitzsimmons
- build(deps) bump react-error-boundary from 6.0.0 to 6.1.1 (#8456) dependabotbot
- build(deps) bump react-day-picker from 9.12.0 to 9.14.0 (#8458) dependabotbot
- build(deps-dev) bump typesjsdom from 21.1.6 to 28.0.1 in the dev-dependencies group (#8455) dependabotbot
- build(deps) bump yjs from 13.6.27 to 13.6.30 (#8449) dependabotbot
- build(deps-dev) bump the dev-dependencies group across 1 directory with 30 updates (#8447) dependabotbot
- lexical-playground Bug Fix Convert selection to a code block in place (#8453) mayrang
- lexical-code-corelexical-code-shikilexical-code-prism Feature Outdent space-indented code lines (#8445) mayrang
- build(deps) bump happy-dom from 20.8.9 to 20.9.0 (#8451) dependabotbot
- build(deps) bump floating-uireact from 0.27.16 to 0.27.19 (#8448) dependabotbot
- lexical-rich-text Feature Add EscapeFormatAtBoundaryExtension for opt-in format escape at text node boundaries (#8383) Vishisht Maroria
- lexical-list Feature Add the createListItemNode method to the ListNode and use it for children normalization (#8427) Sergey Gorbachev
- lexical-playground Bug Fix Allow PagesExtension to be disabled by ActionsPlugin (html  markdown mode) (#8444) Bob Ippolito
- lexical-playground Bug Fix Prevent crash importing details with loose body content (#8442) Mark Feng
- lexicallexical-list Bug Fix Reuse DOM when reconciling cross-parent node moves (#8441) mayrang
- lexical-markdown Bug Fix Preserve hard line breaks in default markdown import (#8402) Provi
- lexicallexical-playground Bug Fix Add workarounds for buggy browser behavior around macOS text replacements (#8417) Noah Gregory
- lexical-clipboard Chore Export GetClipboardDataExtension (#8431) Ibrahim El-bastawisi
- lexical-playground Bug Fix Prevent FloatingLinkEditor toolbar from being clipped near the editors bottom edge (#8432) mayrang
- lexical Bug Fix Respect CSS display style in isBlockDomNode and isInlineDomNode (#8428) abhishekvishwakarma007
- lexical-websitelexical-react Documentation Update Clarify editorState null vs undefined and empty-state pitfall (#8429) Mark Feng
- Chore Inline toolbar SVG icons in examples via Vite asset handling (#8430) Mark Feng
- lexical-playground Bug Fix Position FloatingLinkEditor below the entire link for multi-line and decorator-only links (#8419) mayrang
- lexical perf defer DOM Selection property reads in updateDOMSelection (#8422) Royi Hagigi
- lexical-markdown Feature Add convertSelectionToMarkdownString API (#8395) mayrang
- lexical-utils Bug Fix Pass editor context to editorState.read() in markSelection (#8411) Sherry
- lexicallexical-rich-textlexical-list Bug Fix Import dir attribute in importDOM (#8412) mayrang
- lexical Chore Fix path-to-regexp dependency vulnerability (#8415) Vishisht Maroria
- lexical Chore Fix immutable dependency vulnerability  (#8409) Vishisht Maroria
- lexical Chore Fix eslint dependency vulnerability  (#8408) Vishisht Maroria
- examples Chore Merge dev-node-state-style into examplesnode-state-style (#8403) Bob Ippolito
- lexical Chore Fix astro dependency vulnerability  (#8406) Vishisht Maroria
- lexical Chore Fix postcss dependency vulnerability  (#8405) Vishisht Maroria
- lexical Chore Fix dompurify dependency vulnerability  (#8404) Vishisht Maroria
- lexical Chore Fix protobufjs dependency vulnerability  (#8401) Vishisht Maroria
-  Bug Fix Fix release workflows missing rename from release.js to release.mjs (#8400) Bob Ippolito
- v0.44.0 (#8394) Bob Ippolito
- v0.44.0 Lexical GitHub Actions Bot

## v0.44.0 (2026-04-27)

### Behavior changes

- **@lexical/code, @lexical/code-core**: Code block "Enter three times to exit" moved to `CodeExtension` ([#8360](https://github.com/meta/lexical/pull/8360))

  The logic moved from `CodeNode.insertNewAfter` to a
  `KEY_ENTER_COMMAND` listener in `CodeExtension`. Without `CodeExtension`,
  `CodeNode` falls back to a shim with a dev warning (that use is deprecated;
  see Deprecations).

  Detect: `CodeNode` registered in `nodes` without `CodeExtension`.

  Migration: add `CodeExtension` (from `@lexical/code` or
  `@lexical/code-core`) to your extensions.

  Verify: exiting code blocks with Enter; pasting blank lines into code.

### Deprecations

- **lexical, @lexical/offset**: `OffsetView` and `$createOffsetView` deprecated; `$createChildrenArray` moved to `lexical` ([#8350](https://github.com/meta/lexical/pull/8350))

  Replacement: import `$createChildrenArray` from `lexical` (the `@lexical/offset` export is a deprecated alias). `OffsetView` never worked correctly and has no replacement.

  Removal: not scheduled.

- **@lexical/code-shiki**: `CodeHighlighterShikiExtension` and `CodeHighlighterShikiConfig` deprecated ([#8346](https://github.com/meta/lexical/pull/8346))

  Replacement: `CodeShikiExtension` from `@lexical/code-shiki`.

  Removal: no earlier than v0.53.0; [#9316](https://github.com/meta/lexical/pull/9316) removes it after v0.52.0.

- **@lexical/code**: Using `CodeNode` without `CodeExtension` deprecated ([#8360](https://github.com/meta/lexical/pull/8360))

  Replacement: register `CodeExtension`.

  Removal: not scheduled.

- **@lexical/text**: `$findTextIntersectionFromCharacters` deprecated ([#8364](https://github.com/meta/lexical/pull/8364))

  Replacement: none; it never worked correctly.

  Removal: not scheduled.

- **@lexical/selection**: `getStyleObjectFromCSS` moved to `lexical`; `$addNodeStyle` deprecated ([#8372](https://github.com/meta/lexical/pull/8372))

  Replacement: import `getStyleObjectFromCSS` from `lexical`. `$addNodeStyle` is no longer needed: node styles are parsed on demand.

  Removal: not scheduled.

### All changes

- lexical Chore Fix uuid dependency vulnerability  (#8399) Vishisht Maroria
-  Fix Flow type errors in flow definition files (#8396) Sherry
- lexical-extension Bug Fix Use maybeFromEditor in getPeerDependencyFromEditor (#8398) Sherry
- lexical-playground Bug Fix Show floating link editor for single-character links (#8392) mayrang
- lexical-list Bug Fix Toggle checklist items on mobile tap (#8390) jWA
- lexical-playground Refactor Use floating-uireact for FloatingLinkEditorPlugin positioning (#8388) mayrang
- build(deps) bump excalidrawexcalidraw from 0.18.0 to 0.18.1 (#8389) dependabotbot
- lexical-react Bug Fix Fall back to root node in NodeContextMenuPlugin when click target has no Lexical node (#8385) mayrang
- lexical-playground Feature Format HTML conversion with prettier (#8386) Bob Ippolito
- lexical-linklexical-react Feature Allow custom punctuation for AutoLink boundaries (#8378) Agyei Holy
- lexical-list Bug Fix Merge nested list into parent li during HTML export (#8313) Sathvik Veerapaneni
- lexical-clipboardlexical-rich-textlexical-plain-text Bug Fix Drag-and-drop within the same block (#8373) Bob Ippolito
- lexicallexical-utilslexical-list Bug Fix Clean up and test insertNodeToNearestRootAtCaret edge cases (#8384) Bob Ippolito
- lexical-htmllexical-playground Feature Implement a well-defined ordering for DOMRenderExtension overrides and add decorateDOM (#8368) Bob Ippolito
- lexicallexical-code-corelexical-listlexical-tablelexical-yjs Refactor make runtime style updates CSP-safe (#8372) Agyei Holy
- lexical-list Bug Fix Ensure that ListItemNode always has a ListItem parent (#8382) Bob Ippolito
- lexical-markdown Bug Fix Code spans take precedence over inline formatting in shortcuts (#8381) Sherry
- lexical-playground Feature HTML conversion button (#8379) Sergey Gorbachev
- address follow-redirects dependency vulnerability (#8380) vishisht31
- lexical-markdown Bug Fix Escape ordered-list pattern in bullet list item export (#8311) Sathvik Veerapaneni
- lexical Feature COMMANDPRIORITYBEFORE priorities for last-registered-called-first order (#8375) Bob Ippolito
- lexical-react Bug Fix Dont auto-dispose editor from LexicalExtensionEditorComposer (#8377) Bob Ippolito
- lexical-website Bug Fix Fix type checking for lexical-website package (#8371) Bob Ippolito
- lexical-website Bug Fix Fix tailwindcss docusaurus config regression (#8369) Bob Ippolito
- lexicallexical-html Feature Extensible DOM createupdateexport (#8353) Bob Ippolito
- lexical-react Bug Fix Add yjs as optional peer dependency for Yarn PnP compatibility (#8366) Kim Jong Hyen
- lexical-markdown Bug Fix Add undo history entry for markdown shortcut transforms (#8365) Seongyu Kim
- lexical-text Chore Add deprecation notice to findTextIntersectionFromCharacters (#8364) Bob Ippolito
-  Chore Refactor CommonJS scripts to ESM modules (#8355) Bob Ippolito
- Breaking Changelexical-code Bug Fix move code block escape logic to KEYENTERCOMMAND listener (#8360) Anika
- lexicallexical-playground Fix Use the fallback matching for number keys in keyboard shortcuts (#8361) Sergey Gorbachev
- address simple-git dependency vulnerability (#8358) Sherry
- lexical Bug Fix Workaround for synchronous firefox focus edge case behavior (#8356) Bob Ippolito
-  Chore Cache build  playwright before running e2e tests (#8357) Bob Ippolito
- lexical Bug Fix Resolve Firefox arrow key navigation issue in collapsible nodes (#8348) (#8349) Mohmed Ikram
- lexicallexical-extension Chore Remove experimental flag from Extension and NodeState APIs (#8354) Bob Ippolito
- Breaking Changelexical-offsetlexical Chore Deprecate the brokenundocumenteduntested OffsetView and export createChildrenArray from lexical (#8350) Bob Ippolito
- build(deps) bump pnpmaction-setup from 4 to 6 in the github-actions group across 1 directory (#8335) dependabotbot
- lexical-htmllexical-table Feature Inline CSS from style tags (#8326) Tom Sarduy
- lexical-playground Feature Add PagesExtension (#8322) Ibrahim El-bastawisi
- build(deps) bump zustand from 4.5.7 to 5.0.12 (#8340) dependabotbot
- build(deps-dev) bump the dev-dependencies group across 1 directory with 42 updates (#8347) dependabotbot
- lexical-code-prismlexical-code-shikilexical-playground Feature Add CodePrismExtension, CodeShikiExtension, and migrate playground plugins to extensions (#8346) Bob Ippolito
-  Chore Encourage agents to use extensions and config in AGENTS.md (#8341) Bob Ippolito
- build(deps) bump docusaurus from 3.9.2 to 3.10.0, update typedoc, react (#8339) dependabotbot
- build(deps) bump y-websocket from 1.5.4 to 3.0.0 (#8343) dependabotbot
- build(deps) bump semver from 7.7.2 to 7.7.4 (#8338) dependabotbot
- build(deps) bump docusaurusfaster from 3.9.2 to 3.10.0 (#8342) dependabotbot
- chore update stale dev dependencies to resolve Dependabot alerts (#8336) Michael
- chore remove examplefixture lockfiles from git to reduce Dependabot noise (#8334) Michael
- lexical-markdown Bug Fix replace lookbehind assertions for Safari  16.4 compatibility (#8332) Yahid Basha
- lexical-code-shiki Chore Upgrade shiki to 4.0.2 (#8330) Bob Ippolito
- lexical-react Bug Fix Prevent error when editorRef is null (#8329) Jimmy
- lexical-extension Fix Remove JSX dependency from DecoratorTextNode (#8328) Bob Ippolito
-  Security Override yaml to 1.10.3 to fix CVE-2026-33532 (#8324) Sherry
- lexical-playground Collapsible Section Animations (#8323) Ivaylo Pavlov
- Update examples for v0.43.0 (#8321) Bob Ippolito
- lexical-website Feature Add more examples to the demos gallery with local screenshot captures (#8316) Bob Ippolito
- v0.43.0 (#8319) Bob Ippolito
- v0.43.0 Lexical GitHub Actions Bot

## v0.43.0 (2026-04-09)

### Behavior changes

- **@lexical/react**: Nested editors delegate to the parent asynchronously when needed ([#8308](https://github.com/meta/lexical/pull/8308))

  Nested editors use asynchronous parent editor delegation when
  needed, matching behavior before v0.42.0.

  Detect: `LexicalNestedComposer` users whose parent listeners react to
  nested editor events.

  Verify: commands and updates in nested editors.

### All changes

- lexical-link Bug Fix Preserve cursor position when merging adjacent identical links (#8309) Sathvik Veerapaneni
- Breaking Changelexical Bug Fix Use asynchronous parent editor delegation when needed (#8308) Bob Ippolito
-  Chore Upgrade vite to 7.3.2 (#8307) Bob Ippolito
- lexical Chore Upgrade ESLint 8 to ESLint 10 with flat configuration (#8287) Bob Ippolito
- lexical-website Documentation Update clarify Yjs custom node property syncing (#8288) Ved Thakar
- lexical-react Feature Add lexicalreactuseExtensionSignalValue module for reading signals (#8286) Bob Ippolito
- example Feature Add a new agent-example using a local LLM (#8281) Bob Ippolito
- lexical-yjs Feature Add CSS classes to collaboration cursor elements (#8271) Mike Burton
- build(deps) bump lodash-es from 4.17.22 to 4.18.1 (#8279) dependabotbot
- lexical-utilslexical-extension Bug Fix Fix insertNodeIntoLeaf edge case and update preactsignals-core, hermes, and flow related dependencies (#8276) Bob Ippolito
- lexical-website Chore community page updates (#8270) Bob Ippolito
- lexical-markdown Bug Fix Preserve markdown hard line breaks during import when newlines are preserved (#8265) joshjryan
- Bump flow and replace legacy flow syntax with modern ones (#8277) Sam Zhou
- lexical-headless Bug Fix Use window.happyDOM.close() to ensure proper cleanup (#8274) Bob Ippolito
- lexical Fix merge TextNodes when state contains different number of default values (#8273) James Fitzsimmons
- lexical-website Feature ui improvement in the homepage of lexical.dev (#8216) Matheus SantAnna
- build(deps) bump happy-dom from 20.8.8 to 20.8.9 (#8269) dependabotbot
- lexical Fix  Replaced the function insertNodes with insertNodeIntoLeaf for consistent behavior of Decorator Node within MarkNode (#8266) Ajinkya Nikam
- examples Feature Added examples (for the website)  (#8258) Matheus SantAnna
- lexical Fix exclude Android WebView from ISSAFARI browser detection (#8267) K
- lexical-playground Bug Fix Use isExactShortcutMatch for Dvorak keyboard compatibility (#8260) Sathvik Veerapaneni
- build(deps) bump happy-dom from 20.0.11 to 20.8.8 (#8264) dependabotbot
- lexical-table Bug Fix Infer column header state from position during DOM import (#8259) Sathvik Veerapaneni
- lexical-selection Bug Fix Make getSelectionStyleValueForProperty direction-independent (#8261) Sathvik Veerapaneni
- build(deps) bump astro from 5.18.0 to 5.18.1 in scriptstestsintegrationfixtureslexical-esm-astro-react (#8262) dependabotbot
- lexical-code-prismlexical-code-shiki Bug Fix Remove usage of skipTransforms in CodeHighlighterPrism and CodeHighlighterShiki (#8254) Bob Ippolito
-  Chore Update flow-bin to 0.306.0 and add incompatible-variance workaround (#8253) Bob Ippolito
-  Chore Github CI workflows action updates and run with node 24 (#8248) Bob Ippolito
-  Chore Update unit tests with extensions to use explicit resource management (using) (#8243) Bob Ippolito
- examples Chore Update examples for v0.42.0 (#8246) Bob Ippolito
- build(deps) bump next from 15.5.11 to 15.5.14 in scriptstestsintegrationfixtureslexical-esm-nextjs (#8242) dependabotbot
- v0.42.0 (#8245) Bob Ippolito
- v0.42.0 Lexical GitHub Actions Bot

## v0.42.0 (2026-03-19)

### Breaking changes

- **@lexical/react**: `LexicalContextMenuPlugin` removed ([#8199](https://github.com/meta/lexical/pull/8199))

  `@lexical/react/LexicalContextMenuPlugin`, deprecated since v0.32.0, is removed.
  `menuRenderFn` becomes optional on `LexicalTypeaheadMenuPlugin`,
  `LexicalNodeMenuPlugin` and `LexicalAutoEmbedPlugin`; a default renderer is
  used when it is omitted.

  Detect: imports from `@lexical/react/LexicalContextMenuPlugin`.

  Migration: use `LexicalNodeContextMenuPlugin` from
  `@lexical/react/LexicalNodeContextMenuPlugin`. The playground's
  [ContextMenuPlugin](https://github.com/meta/lexical/tree/main/packages/lexical-playground/src/plugins/ContextMenuPlugin)
  is an example.

- **@lexical/code, @lexical/code-prism, @lexical/code-core**: Prism highlighting moved to `@lexical/code-prism` ([#8198](https://github.com/meta/lexical/pull/8198))

  Prism highlighting lives in `@lexical/code-prism`; the Prism
  exports of `@lexical/code` are deprecated re-exports (removed in v0.51.0).

  Detect: imports of `registerCodeHighlighting`, `PrismTokenizer`,
  `getCodeLanguages`, `CODE_LANGUAGE_MAP`, and related helpers from
  `@lexical/code`.

  Migration: add `@lexical/code-prism` and import these from it. See the v0.51.0 entry
  "Prism re-exports removed from `@lexical/code`" for the full list.

- **@lexical/table, @lexical/react**: `hasFitNestedTables` removed ([#8210](https://github.com/meta/lexical/pull/8210))

  The experimental `hasFitNestedTables` option moved to the
  playground.

  Detect: `hasFitNestedTables` passed to `TablePlugin`, `TableExtension`,
  or `registerTablePlugin`.

  Migration: remove the option, or copy the playground implementation.

### Deprecations

- **@lexical/react**: `HorizontalRulePlugin` deprecated ([#8202](https://github.com/meta/lexical/pull/8202))

  Replacement: `HorizontalRuleExtension` from `@lexical/extension`.

  Removal: not scheduled.

### All changes

- lexical-table Bug Fix handle table selections crossing intoout of nested tables (#8234) Randal
- lexical-link Feature  Merge adjacent LinkNodes with identical attributes (#8236) Achal Jhawar
- build(deps) bump next from 15.5.11 to 16.1.7 in scriptstestsintegrationfixtureslexical-esm-nextjs (#8232) dependabotbot
- lexical-rich-text Bug Fix use writable node in HeadingNode.setTag (#8235) Karesansui
- lexical-devtools-core Bug Fix Clean up strict mode useLexicalCommandsLog behavior (#8230) Bob Ippolito
- lexical-playground Chore Remove unused code from playground TablePlugin (#8231) Bob Ippolito
- lexical-extensionlexical-react Feature LexicalExtensionEditorComposer, NestedEditorExtension, and fixed SharedHistoryExtension with playground refactor (#8202) Bob Ippolito
- lexical-codelexical-marklexical-reactlexical-tablelexical-rich-textlexical-link Bug Fix Add and fix afterCloneFrom implementations (#8229) Bob Ippolito
- lexical-playground Bug fix make clear formatting work on multiple paragraphs (#8224) Piotr Dbrowski
- lexical-eslint-plugin Chore update lexicaleslint-plugin for better eslint 9 support, finish jest to vitest migration (#8227) Bob Ippolito
- lexical Fix Fixing cursor position after inline equation, fix block equations (#8228) Ajinkya Nikam
- lexical-link Refactor add afterCloneFrom method to LinkNodeAutoLinkNode (#8226) Sergey Gorbachev
- lexical-list Fix create copies ListNodeListItemNode in split-like operations (#8213) Sergey Gorbachev
- lexical-website Fix Correct the mistake in the argument in the example on the Updates page (#8225) Sergey Gorbachev
- lexical-tablelexical-playground Breaking change Move hasFitNestedTables logic to Playground plugin (#8210) Randal
- lexical Fix Consecutive Linebreak insertion resets selection format (#8222) Ajinkya Nikam
- lexical-markdownlexical-playground Bug Fix Convert tabs in TabNode at import (#8211) Simon
- lexical Feature LexicalEditor RootListener and EditableListener can return unregister callbacks (#8219) Bob Ippolito
- lexicallexical-listlexical-markdown Feature resetOnCopyNode configuration to NodeState and LexicalNode.resetOnCopyNodeFrom hook (#8221) Bob Ippolito
- lexical Bug Fix When the editor starts with an empty list item, pressing ctrlbackspace (deleteWord) should replace the list with a paragraph (#8220) Ajinkya Nikam
- lexical Bug Fix respect CSS scroll-padding in scrollIntoViewIfNeeded (#8218) Takenosuke Nagata
- lexical-utilslexical-playground Feature Add insertNodeIntoLeaf and insert deeply DateTimeNode (#8206) Sergey Gorbachev
- lexical-table Chore add test for mouse leaving browser window during table selection (#8215) Takenosuke Nagata
- lexical-playground Fix use inline style for LayoutContainerNode import (#8214) ByungGyu-Yu
- lexical-website Bug Fix Removed blog route from lexical.dev (#8209) Matheus SantAnna
- lexical-table Refactor Call handleTableSelectionChangeCommand once instead of per-table (#8200) Randal
- lexical-react Revert revert Remove deprecated ContextMenu, consolidate menu rendering with backward-compatible menuRenderFn (#8199) Michael
- lexical-table Bug Fix Prevent single-cell table selection after exiting table selection (#8195) Randal
- lexical-code Breaking Change Extract Prism code highlighting to lexicalcode-prism (with internal module lexicalcode-core to avoid circular import) (#8198) Bob Ippolito
- lexical-table Bug Fix Improve nested table selection by using monolithic pointer event handling (#8193) Randal
- lexical-markdown Bug Fix update backslash escape handling to align with CommonMark (#8192) kimseongyu
- lexical-tablelexical-playground Feature nested tables resize themselves if hasFitNestedTables true (#8183) Randal
- lexical-table Refactor use monolithic listener for table SELECTIONCHANGECOMMAND and deselection handler (#8187) Randal
- lexical Chore Change alias from type to interface for EditorThemeClasses (#8190) Sergey Gorbachev
- lexical-playground Chore Remove legacy-events mode (#8188) Sergey Gorbachev
- lexical-playground Fix add fallback for dimensionless images to prevent collapse (#8186) Sa-Te
- lexical-link Bug Fix Enable autolink matching when it unlinked (#8165) Sergey Gorbachev
- Fix rollup CVE-2026-27606 in example project lockfiles (#8182) Michael
- lexical Chore Fix rollup CVE-2026-27606 across all lockfiles (#8173) Michael
- lexical Security Fix isaacsbrace-expansion vulnerability (CVE-2026-25547) (#8175) Michael
- lexical Chore Fix form-data CVE-2025-7783 in root lockfile (#8174) Michael
- lexical-markdown Fix enforce CommonMark flanking rules for trailing spaces (#8170) Sa-Te
- lexical Security Fix qs vulnerability (CVE-2025-15284) (#8176) Michael
- Fix cross-spawn vulnerability (CVE-2024-21538) by removing child-process-promise (#8177) Michael
- lexical Chore Fix minimatch CVE-2026-26996 in example projects (#8169) Michael
- Update examples for v0.41.0 (#8171) Bob Ippolito
- v0.41.0 (#8166) Bob Ippolito
- v0.41.0 Lexical GitHub Actions Bot

## v0.41.0 (2026-02-25)

### Behavior changes

- **lexical**: `--lexical-indent-base-value` read from the root element ([#8132](https://github.com/meta/lexical/pull/8132))

  The CSS custom property is only read from the editor's root
  element.

  Detect: CSS that sets `--lexical-indent-base-value` on anything other
  than the content editable root.

  Migration: set it on the root element (or a selector matching it).

  Verify: indentation visually.

### All changes

- lexical Bug Fix Move new paragraph outside inline element in insertParagraph (#8158) Achal Jhawar
- lexical-markdown Bug Fix Prevent nesting links creation (#8164) Sergey Gorbachev
- tests Chore Update yaml-language-server in lexical-esm-astro-react integration fixture (#8163) PikkaPikkachu
- lexical Bug Fix Maintain format when replace multiple formatted text nodes with composition text (#8162) kimseongyu
- lexical-markdown Fix Prevent markdown shortcut link transformer from being too greedy (#8161) Bob Ippolito
- feat add focus event option for the checklist extension (#8105) Tulio
- lexical Bug Fix Fix selected text not properly deleted after IME input on Safari (macOS) (#8154) Kawashima Shota (shiba)
-  lexical-core Bug fix support dom selection for elements with slots (#8159) Maksim Horbachevsky
- lexical-rich-text Bug Fix Inherit format and style when inserting tab (#8152) kimseongyu
- lexical-playground Bug Fix Code block formatting in unintended adjacent lines  (#8149) Achal Jhawar
- lexical Bug Fix Do not apply format and style when moving to different node in composition (#8148) kimseongyu
- lexical-history Bug Fix History not record composing character (#8142) Senasiko
- lexical-website Chore Add a website build step to Github Actions in CI (#8146) Bob Ippolito
- docs fix formatting and update browser support table (#8144) IkyssOffc
- lexical-extension Feature Implement DecoratorTextExtension applying format to DecoratorTextNode (#8114) Sergey Gorbachev
- lexical-markdown Feature Support Enter key after  to create code block (#8140) Achal Jhawar
- lexical-link Bug Fix toggleLink removes link when selection is collapsed (#8138) Senasiko
- lexical-website Chore Update supported browsers list to Safari 15, Chrome 86, Firefox 115 (#8141) Bob Ippolito
- lexical-playground Clean up old Table Hover Actions (#8139) Ivaylo Pavlov
- lexical-link Bug Fix Add AutoLinkNode to AutoLinkExtension node dependencies (#8137) Bob Ippolito
- lexical-playground Fix Increase toolbar z-index to prevent content overlap (#8134) Sa-Te
- Breaking Changelexical Bug Fix Fix --lexical-indent-base-value CSS variable override  (#8132) Achal Jhawar
- lexical-code Bug Fix Allow moving caret outside code block (#7918) Simon
- lexical-table Fix Preserve Background Color when pasting table rows inside table. (#8131) Sa-Te
- lexical Bug Fix Do not move anchor when inserting composition start char (#8121) kimseongyu
- lexical-react Annotate deprecated to menuRenderFn  with NodeContext (#8001) Michael
- lexical-playgroundlexical-link Bug Fix Prevent AutoLinkNode from creating extra paragraphs (#8127) Sebastian
- lexical-playground Rearrange table columns (#8063) Ivaylo Pavlov
- lexical-link Bug Fix Prevent AutoLink from linking URLs inside code blocks (#8123) Achal Jhawar
- lexical-extensionlexical-rich-textlexical-react Feature Support configuration of indentable nodes (#8122) Sergey Gorbachev
- lexical Bug Fix Remove empty parent node in nested list (#8118) Senasiko
- lexical-playground tests for ComponentPickerMenuPlugin (#8128) Syed Umar Anis
- lexical-markdown Bug Fix Fix nested fenced code blocks parsing and export (#8116) Abdul Alim
- lexical-list Feature Preserve ordered list numbering when split by blocks or paragraphs (#8092) Sa-Te
- lexical Feature Support legacy align attribute in ParagraphNode importDOM (#8115) Sa-Te
- Fix(table) Support scope attribute in HTML import. (#8094) Sa-Te
- lexical Chore Stabilize playground collab WebKit E2E test waits (#8113) Szymon Rczka
- lexical-tablelexical-playground Feature Implement fit nested tables for nested table pasting (#8097) Randal
- Update examples for v0.40.0 and pnpm (#8110) Bob Ippolito
- lexical Bug Fix Prevent layout thrashing when setting element indent for no indent case (#8111) InanBerkin
- v0.40.0 (#8104) Bob Ippolito
- v0.40.0 Lexical GitHub Actions Bot

## v0.40.0 (2026-02-01)

### Deprecations

- **@lexical/utils**: `$filter` deprecated ([#8106](https://github.com/meta/lexical/pull/8106))

  Replacement: `Array.prototype.filter` or `flatMap`.

  Removal: not scheduled.

### All changes

- lexical Bug Fix Refactor RootNode.cachedText computation for coherency (#8099) Bob Ippolito
- lexical-markdown Bug Fix Replace regex-based format matching with  (#8093) kimseongyu
- Fix(Playground) Prevent code block line wrapping to keep line number (#8087) Sa-Te
- lexical-table Chore Fix test for nested table pasting (#8088) Randal
- lexicallexicaltable Bug Fix Fix inconsistent multi-cell selection in 2x2 tables (#8081) Aldo Lata Soba
- lexical-markdown Bug Fix Fix incorrect format tag placement at link boundaries (#8085) kimseongyu
- lexical-link Bug Fix Toggle links with nested children (#8078) Patrick Moody
- lexical-react Chore Expose onReposition prop on SelectionAlwaysOnDisplay (#8071) Daniel Teo
- lexicallexicaltable Fix CtrlA to select all cells in table with merged cells #8074 (#8076) Aldo Lata Soba
- lexicallexicallink Bug Fix Fix infinite transform loop in AutoLinkPlugin (#8070) Aldo Lata Soba
- lexical-list Bug Fix Treat whitespace-only list items as empty when pressing Enter (#8068) Michael Shafer
- lexical Bug Fix format removed on multi selection after replace (#8069) kimseongyu
- lexicallexicalreact Bug Fix Fix cursor disappearing in Firefox when dragging blocks (#8065) Aldo Lata Soba
- lexical-playground Add button shows the Component Picker (#8066) Ivaylo Pavlov
- lexical-react Bug Fix Clear remote cursor immediately on collaborator refresh (#8062) Aldo Lata Soba
- lexical-playground Column Sort for Basic Table (#8060) Ivaylo Pavlov
- lexical-playground New Table Hover Actions Plugin (#8057) Ivaylo Pavlov
- lexical-playground Draggable handle and dropdown CSS zoom fix (#8052) Ivaylo Pavlov
- docs Documentation Update Fix incorrect and broken links in README (#8055) Haafiz
- lexical-list Bug Fix fix selection issue from list transform on linebreak (#8049) Miklos Ballo
- Allow publish to run on detached head (#8054) Gerard Rovira
- lexical-playground Draggable block handle gliding effect (#8042) Ivaylo Pavlov
- Override workspace with actual version on npm bundle (#8051) Gerard Rovira
- Use PNPM workspace feature for publish (#8050) Gerard Rovira
- lexical-playground Color table resize handle (#8043) Ivaylo Pavlov
- Nightlies fix frozen lockfile (#8048) Gerard Rovira
- Nightlies publish param (#8045) Gerard Rovira
- npm - pnpm (#8035) Gerard Rovira
- README tweaks (#8033) Gerard Rovira
- Agent documentation (#8031) Gerard Rovira
- Chore Update examples for v0.39.0 (#8024) Bob Ippolito
- Chore Add an ignore-previously-published arg to the publish action (#8023) Bob Ippolito
- v0.39.0 (#8021) Bob Ippolito
- v0.39.0 Lexical GitHub Actions Bot

## v0.39.0 (2025-12-11)

### Behavior changes

- **lexical**: ElementNode JSON only includes `textFormat` / `textStyle` when needed ([#7971](https://github.com/meta/lexical/pull/7971))

  These properties are serialized only for an `ElementNode` with
  no direct `TextNode` children that is not a root or shadow root.

  Detect: JSON snapshot tests; code that reads `textFormat` /
  `textStyle` from serialized elements.

  Migration: update fixtures; treat the properties as optional.

  Verify: `editorState.toJSON()` snapshots.

### All changes

- lexical-selection Fix applying styles for empty table cells (#8003) Ivaylo Pavlov
- lexical-playground Shadows when table is scrollable (#8002) Ivaylo Pavlov
- lexical-markflowchore Add flowfix me after flow 0.292.0 was deployed to www. This fixes the  sync between github and www (#8019) Michael
- Doc nit (#8010) Gerard Rovira
- lexical-table Bug Fix include first cell contents in partial backwards table selection (#7998) Patrick Moody
- lexical-website Documentation Update Add missing getDocFromMap fn to docs (#8000) mattcline
- Revert lexical-react lexical-playground Remove old ContextMenu, consolidate LexicalMenu render (#7997) Ivaylo Pavlov
- lexical-website Documentation Update Add ywebsocket-server package dependency (#7996) mattcline
- lexical-yjs Bug fix dont rewrite unchanged non-primitive propertystate values to yjs in collab v2 (#7990) James Fitzsimmons
- lexical-react lexical-playground Remove old ContextMenu, consolidate LexicalMenu render (#7984) Ivaylo Pavlov
- lexical-table Bug Fix ensure colWidths has length equal to number of columns (#7986) James Fitzsimmons
- lexical-react lexical-playground Bug Fix Prevent typeahead menu from closing during IME composition (#7985) (#7987) kykim00
- lexical-table Feature add config for opting in to nested tables (#7983) James Fitzsimmons
- lexical Bug fix dfsCaretIterator should be able to stop at its last descendant (#7978) Nigel Gutzmann
- lexical Chore Update flow-bin (to 0.290.0) and fix incompatible-variance issues (#7975) Daniel Teo
- lexical Feature add commands for beforeinput, input, compositionstartend events (#7964) James Fitzsimmons
- lexical Chore Update flow-bin (to 0.289.0) and LexicalLink Flow types (#7973) Daniel Teo
- lexical-extensionlexical- Bug Fix Defer node class references to potentially work around webpack issues (#7961) Bob Ippolito
- lexical Feature Only serialize ElementNode textFormat and textStyle when necessary (#7971) Bob Ippolito
- lexical-code Bug fix Add editor key in highlighted nodes cache (#7970) Daniel Teo
- examples Chore Update examples for v0.38.2 (#7963) Bob Ippolito
- scripts Allow export-froms in Flow files to be transformed for www build (#7967) Daniel Teo
- v0.38.2 (#7962) Bob Ippolito
- v0.38.2 Lexical GitHub Actions Bot

## v0.38.2 (2025-10-31)

### All changes

- lexical-markdown Code backslash fix (#7958) MarekKuncik
- Update codeowners (#7957) Gerard Rovira
- Update examples for v0.38.1 (#7952) Bob Ippolito
- v0.38.1 (#7951) Bob Ippolito
- v0.38.1 Lexical GitHub Actions Bot

## v0.38.1 (2025-10-27)

### All changes

- v0.38.0 Lexical GitHub Actions Bot

## v0.38.0 (2025-10-27)

### Breaking changes

- **@lexical/code-shiki**: `CodeHighlighterShikiExtension` config flattened ([#7936](https://github.com/meta/lexical/pull/7936))

  Tokenizer options are top-level config keys.

  Detect: `configExtension(CodeHighlighterShikiExtension, {tokenizer: ...})`.

  Migration:

  ```ts
  // Before
  configExtension(CodeHighlighterShikiExtension, {
    tokenizer: {...ShikiTokenizer, defaultTheme: 'github-dark'},
  });
  // After
  configExtension(CodeHighlighterShikiExtension, {defaultTheme: 'github-dark'});
  ```

### Behavior changes

- **lexical**: Static transforms from superclasses always apply ([#7926](https://github.com/meta/lexical/pull/7926))

  Static `transform()` methods and `$config` `$transform` from
  every superclass are registered automatically.

  Detect: subclasses whose transform calls the superclass transform
  manually.

  Migration: remove manual calls to the superclass transform to avoid
  running it twice.

  Verify: transforms of subclassed nodes such as `ListNode` / `ListItemNode`.

- **@lexical/table**: Table selection handler priorities lowered ([#7933](https://github.com/meta/lexical/pull/7933))

  Table selection command listeners use
  `COMMAND_PRIORITY_HIGH` instead of `COMMAND_PRIORITY_CRITICAL`.

  Detect: your own listeners at `COMMAND_PRIORITY_HIGH` for commands that
  `@lexical/table` also handles while a table is selected.

  Migration: None, unless ordering relative to table handlers matters.

  Verify: keyboard handling inside tables.

### All changes

- lexical-list Bug Fix fix pasting checklist from joplin (#7946) Antonella Sgarlatta
- lexical Bug Fix update block cursor if selection has changed (#7947) Maksim Horbachevsky
- lexical-link Feature Enable Selective Removal Within Linked Text (#7944) Christopher Norman
- Fix Log exceptions in clipboard paste handler (fixes #7940) (#7942) Nikhil Sharma
- lexical Bug Fix retain selection during updates on unfocused editor (#7941) Maksim Horbachevsky
- lexical-table Chore Lower table handler command priority (#7933) Patrick Moody
- lexical-linklexical-code-shikiexamples Feature Implement mergeConfig for LinkExtension and flatten config for CodeHighlighterShikiExtension (#7936) Bob Ippolito
- lexical-react Bug Fix Add getServerSnapshot for RSC compatibility (#7935) Elias Rhouzlane
- lexical-website Documentation Update change setText to setTextContent (#7932) bbertold
- lexical-extension Feature Allow nodes config to be deferred for circular dependency reasons (#7930) Bob Ippolito
- lexicallexical-list Bug Fix Apply static transform and config transform from all superclasses (#7926) Bob Ippolito
- lexical-markdown Bug Fix Fix implicit checklist marker export regression (#7928) Bob Ippolito
- lexical-website Chore Update docusuarus and add contributing docs (#7931) Bob Ippolito
- lexical-markdown Bug Fix Prevent Markdown links with empty string link text from being automatically removed (#7923) Adam Bolcsfoldi
- lexical-playground Bug Fix Fix image caption overflow issue (#7920) Ritoban Dutta
- lexical-markdown Fix bugs in normalizeMarkdown (#7812) German Jablonski
- lexical-code Bug Fix Respect RTL when moving to line startend in code blocks (#7921) Shehab
- lexical-yjs Fix skip elements that were added and removed between snapshots (#7922) James Fitzsimmons
- Documentation Chore Update bounty program link in CONTRIBUTING.md (#7915) Mustkeem K
- Update examples for v0.37.0 (#7911) Bob Ippolito
- v0.37.0 (#7910) Bob Ippolito
- v0.37.0 Lexical GitHub Actions Bot

## v0.37.0 (2025-10-11)

### Deprecations

- **@lexical/yjs**: `getAnchorAndFocusCollabNodesForUserState` deprecated ([#7616](https://github.com/meta/lexical/pull/7616))

  Replacement: `$getAnchorAndFocusForUserState`.

  Removal: not scheduled.

### All changes

- lexical-yjs Chore fix imports of Yjs XML types (#7908) James Fitzsimmons
- lexical-react Chore make shouldBootstrapUnsafe prop optional (#7907) James Fitzsimmons
- lexical-playground Bug Fix Export ParagraphNode as div roleparagraph when it contains block DOM (#7906) Bob Ippolito
- lexicallexical-clipboardlexical-htmllexical-selection Feature Add an internal ephemeral node concept (#7904) Bob Ippolito
- lexical-yjslexical-react Feature commands for diffing two yjs snapshots in collab v2 (#7903) James Fitzsimmons
- lexicallexical-clipboardlexical-playground Feature ImageNode caption support for exportDOM and importDOM (#7900) Mehmet Can Ertan
- lexical-rich-text Bug fix updown arrows for node selection (#7902) Maksim Horbachevsky
- lexical-listlexical-markdown Feature Keep list marker for markdown round-trip (#7892) Simon
- lexical-yjslexical-react Feature initial implementation of collab v2 (#7616) James Fitzsimmons
- lexical-react Bug Fix LexicalMenu guard against undefined option when list shrinks (#7899) MRADUL TRIPATHI
- examples Feature sveltekit ssr example (#7879) Bob Ippolito
- Update examples for v0.36.2 (#7896) Bob Ippolito
- v0.36.2 (#7894) Bob Ippolito
- v0.36.2 Lexical GitHub Actions Bot

## v0.36.2 (2025-09-30)

### All changes

- docs Chore Export DOMConversion types so that they are in the docs (#7893) Bob Ippolito
- lexical-markdown Bug Fix Ensure First Match is Used in importTextMatchTransformer (#7890) River
- lexical-react Fix ensure selection listeners cleaned up from original owner document (#7843) James Fitzsimmons
- lexical-clipboard Preventing copying empty string (#7880) Nikhil Sharma
- lexical-website Chore Update to docusaurus v3.9.1 (#7881) Bob Ippolito
- lexical-headlesslexical-html Bug Fix Fix entrypoint for lexicalheadlessdom and generalize generateNodesFromDOM (#7859) Bob Ippolito
- lexical-table Bug Fix Handle accessing table selection following table deletion (#7864) Patrick Moody
- lexical-headless Bug Fix Fix types for lexicalheadlessdom and simplify npmToWwwName workaround (#7873) Bob Ippolito
- Update examples for v0.36.1 (#7872) Bob Ippolito
- lexical-playground Bug Fix Table add-row button no longer hides horizontal scroll (#7847) Nikhil Sharma
- lexical-website Chore add example for how to bootstrap collab ydoc on the server (#7830) James Fitzsimmons
-  Bug Fix devInvariant should warn in prod even if not in codes.json (#7870) Bob Ippolito
- v0.36.1 (#7871) Bob Ippolito
- v0.36.1 Lexical GitHub Actions Bot

## v0.36.1 (2025-09-25)

### All changes

-  Bug Fix Update examples and fix package.json for v0.36.0 (will need a patch release) (#7867) Bob Ippolito
- Make ref optional in ContentEditable flow (#7866) Gerard Rovira
- v0.36.0 (#7861) Bob Ippolito
- lexical Bug Fix account for Apple WebView in setManagedLineBreak (#7854) Matsuoka
- lexical-headless Bug Fix Replace happy-dom with jsdom in www and map react-domclient (#7858) Bob Ippolito
-  Bug Fix npmToWwwName ensures lexical prefix (#7857) Bob Ippolito
- lexical-headless Feature lexicalheadlessdom module for easier SSR (#7833) Bob Ippolito
- lexical Chore Change TabNode.setTextContent invariant to devInvariant (#7855) Aman Harwara
- lexical-extensiondocs Chore Add experimental to extension functions (#7853) Bob Ippolito
- lexicallexical-extension Feature Lexical Extension (#7706) Bob Ippolito
- lexical-react Bug Fix Include react-error-boundary and floating-uireact in WWW bundle (#7852) Bob Ippolito
- lexical-react Bug Fix Add visibility margin to isTriggerVisibleInNearestScrollContainer to prevent popover from wrongfully closing (#7844) David
- lexicallexical-reactlexical-playground Chore Update from React 18 to React 19 (#7802) Bob Ippolito
- lexical-playground Chore remove InlineImageNode and InlineImagePlugun (#7839) Bob Ippolito
-  Bug Fix Relocate internal eslint plugin to packageslexical-eslint-plugin-internal (#7834) Bob Ippolito
- lexical Bug Fix Fix cache coherency issue with RangeSelection#extract (#7836) River
- lexical-clipboard Bug Fix Update Lexical Clipboard with Empty Selection (#7835) River
- lexical-markdown Refactor Remove MarkdownShortcuts.ts Dependency on index.ts (#7832) River
- lexical-react Breaking change enforce use of collab context provider (#7818) James Fitzsimmons
- lexical-yjslexical-playground Breaking change remove clientID from collab context (#7816) James Fitzsimmons
- lexical-clipboard Fix copy correct selection when editor in different windowdocument (#7822) James Fitzsimmons
- lexical Chore Improve error message when a node is registered from a foreign lexical module (#7821) Bob Ippolito
- lexicallexical-selectionlexical-utils Refactor Consolidate ancestor lookup via findMatchingParent (#7814) Chase Naples
- lexical-markdown Update Flow types to match TypeScript (#7813) Daniel Teo
- lexical-website Bug Fix Replace broken algolia search with easyops-cndocusaurus-search-local (#7810) Bob Ippolito
- lexical-list Fix clear li checklist attributes when inserting nested list (#7805) James Fitzsimmons
-  Chore Port scripts unit tests to vitest and fix test include match pattern (#7807) Bob Ippolito
- lexical-react Fix Use explicit key attr in NodeContextMenuPlugin (#7803) Bob Ippolito
- lexical-list Fix updating list type tofrom check type updates child DOM elements (#7800) James Fitzsimmons
- lexical-playground DatetimeNode DOM updates (#7786) Ivaylo Pavlov
- examples Chore Update examples for v0.35.0 (#7799) Bob Ippolito
- lexical-website Chore Update docusaurus-plugin-typedoc (#7766) Bob Ippolito
- v0.35.0 (#7797) Bob Ippolito
- v0.35.0 Lexical GitHub Actions Bot

## v0.36.0 (2025-09-25)

### Breaking changes

- **lexical**: `DecoratorNode.decorate()` is optional and may return `null` ([#7706](https://github.com/meta/lexical/pull/7706))

  `decorate()` is no longer required and its type is
  `decorate(): null | T`.

  Detect: code that calls `node.decorate()` and uses the result without a
  null check.

  Migration: handle `null`.

- **@lexical/react**: `LexicalCollaboration` provider required ([#7818](https://github.com/meta/lexical/pull/7818))

  `CollaborationPlugin` and `useCollaborationContext` require a
  `LexicalCollaboration` provider around the top-level `LexicalComposer`.

  Detect: imports of `CollaborationPlugin` or `useCollaborationContext`.

  Migration:

  ```tsx
  import {LexicalCollaboration} from '@lexical/react/LexicalCollaborationContext';

  <LexicalCollaboration>
    <LexicalComposer initialConfig={initialConfig}>
      <CollaborationPlugin id="lexical-editor" /* ... */ />
    </LexicalComposer>
  </LexicalCollaboration>;
  ```

  Use one provider for the top-level editor only; nested editors share it.

- **@lexical/react, @lexical/yjs**: `clientID` removed from the collaboration context ([#7816](https://github.com/meta/lexical/pull/7816))

  `useCollaborationContext()` no longer returns `clientID`.

  Detect: `clientID` read from `useCollaborationContext()`.

  Migration: look up the document in the context's `yjsDocMap` and read
  its `clientID`, or use another identifier.

### Deprecations

- **@lexical/react**: `HorizontalRuleNode` and `$createHorizontalRuleNode` from `@lexical/react/LexicalHorizontalRuleNode` deprecated ([#7706](https://github.com/meta/lexical/pull/7706))

  Replacement: `HorizontalRuleExtension` from `@lexical/extension`.

  Removal: not scheduled.

### All changes

- lexical-headless Bug Fix Replace happy-dom with jsdom in www and map react-domclient (#7858) Bob Ippolito
-  Bug Fix npmToWwwName ensures lexical prefix (#7857) Bob Ippolito
- lexical-headless Feature lexicalheadlessdom module for easier SSR (#7833) Bob Ippolito
- lexical Chore Change TabNode.setTextContent invariant to devInvariant (#7855) Aman Harwara
- lexical-extensiondocs Chore Add experimental to extension functions (#7853) Bob Ippolito
- lexicallexical-extension Feature Lexical Extension (#7706) Bob Ippolito
- lexical-react Bug Fix Include react-error-boundary and floating-uireact in WWW bundle (#7852) Bob Ippolito
- lexical-react Bug Fix Add visibility margin to isTriggerVisibleInNearestScrollContainer to prevent popover from wrongfully closing (#7844) David
- lexicallexical-reactlexical-playground Chore Update from React 18 to React 19 (#7802) Bob Ippolito
- lexical-playground Chore remove InlineImageNode and InlineImagePlugun (#7839) Bob Ippolito
-  Bug Fix Relocate internal eslint plugin to packageslexical-eslint-plugin-internal (#7834) Bob Ippolito
- lexical Bug Fix Fix cache coherency issue with RangeSelection#extract (#7836) River
- lexical-clipboard Bug Fix Update Lexical Clipboard with Empty Selection (#7835) River
- lexical-markdown Refactor Remove MarkdownShortcuts.ts Dependency on index.ts (#7832) River
- lexical-react Breaking change enforce use of collab context provider (#7818) James Fitzsimmons
- lexical-yjslexical-playground Breaking change remove clientID from collab context (#7816) James Fitzsimmons
- lexical-clipboard Fix copy correct selection when editor in different windowdocument (#7822) James Fitzsimmons
- lexical Chore Improve error message when a node is registered from a foreign lexical module (#7821) Bob Ippolito
- lexicallexical-selectionlexical-utils Refactor Consolidate ancestor lookup via findMatchingParent (#7814) Chase Naples
- lexical-markdown Update Flow types to match TypeScript (#7813) Daniel Teo
- lexical-website Bug Fix Replace broken algolia search with easyops-cndocusaurus-search-local (#7810) Bob Ippolito
- lexical-list Fix clear li checklist attributes when inserting nested list (#7805) James Fitzsimmons
-  Chore Port scripts unit tests to vitest and fix test include match pattern (#7807) Bob Ippolito
- lexical-react Fix Use explicit key attr in NodeContextMenuPlugin (#7803) Bob Ippolito
- lexical-list Fix updating list type tofrom check type updates child DOM elements (#7800) James Fitzsimmons
- lexical-playground DatetimeNode DOM updates (#7786) Ivaylo Pavlov
- examples Chore Update examples for v0.35.0 (#7799) Bob Ippolito
- lexical-website Chore Update docusaurus-plugin-typedoc (#7766) Bob Ippolito
- v0.35.0 (#7797) Bob Ippolito
- v0.35.0 Lexical GitHub Actions Bot

## v0.35.0 (2025-09-04)

### Breaking changes

- **@lexical/selection**: `$isParentElementRTL` needs an active editor ([#7727](https://github.com/meta/lexical/pull/7727))

  `$isParentElementRTL` reads the DOM, so it requires an active
  editor.

  Detect: `$isParentElementRTL(` inside `editorState.read(...)` without an
  `editor` option.

  Migration:

  ```ts
  // Before
  editorState.read(() => $isParentElementRTL(selection));
  // After
  editorState.read(() => $isParentElementRTL(selection), {editor});
  ```

### Behavior changes

- **lexical**: `ltr` / `rtl` theme classes no longer applied ([#7727](https://github.com/meta/lexical/pull/7727))

  The `ltr` and `rtl` theme classes are no longer added to DOM
  elements; the `dir` attribute is used instead.

  Detect: `ltr:` / `rtl:` keys in your `EditorThemeClasses`, and the CSS
  they reference.

  Migration: target the attribute instead, for example
  `[dir='rtl'] { text-align: right; }`.

  Verify: RTL content visually.

- **@lexical/yjs**: `__dir` synced through Yjs again ([#7727](https://github.com/meta/lexical/pull/7727))

  The `ElementNode` `__dir` property is synced, and the value
  stored by documents created before v0.30.0 is applied again.

  Detect: collaborative documents created before v0.30.0.

  Verify: text direction in older collaborative documents.

### All changes

- lexical-history Add Missing Argument for DispatchCommand in UndoRedo Docs Example (#7795) Lithika Damnod
- lexical-markdown Bug Fix Allow any characters in markdown link text (#7735) Simon
- lexical Fix insert into existing paragraph node if selection is on parent element (#7794) James Fitzsimmons
- lexical Chore Update flow-bin to 0.280.0 (#7785) Daniel Teo
- lexical Bug Fix Correct exit direction from decorator nodes in RTL (#7772) Noam Zaks
- lexical-react Fix the context menu event listener element (#7778) Ivaylo Pavlov
- Chore Update flow suppressions to use error code (#7770) Sam Zhou
- lexical-markdown Formatted textmatch fix (#7769) MarekKuncik
- lexical Feature allow ElementNode direction to be overridden (#7727) James Fitzsimmons
- lexicallexical-code Refactor remove unnecessary assertion (#7760) Noritaka Kobayashi
- lexical-playgroundlexical-reactlexical-table Refactor remove unnecessary assertion (#7761) Noritaka Kobayashi
- lexical-code-shiki Refactor remove unnecessary assertion (#7762) Noritaka Kobayashi
- lexical-playground Refactor remove unnecessary await in e2e test (#7759) Noritaka Kobayashi
- lexical-react Bug Fix Add config transform inheritance to LexicalNestedComposer (#7757) Bob Ippolito
- lexical-playgroundexamples Refactor remove redundant fragment (#7755) Noritaka Kobayashi
- Update examples for v0.34.0 (#7747) Bob Ippolito
- v0.34.0 monthly release (#7746) Bob Ippolito
- v0.34.0 Lexical GitHub Actions Bot

## v0.34.0 (2025-08-07)

### All changes

-  Chore Add a post-release action to update the examples (#7744) Bob Ippolito
- lexical-examples  Bug Fix missing dependency lexicalutils at examplesreact-rich-collab (#7743) debuggingfuture (Vincent)
- lexical-playground DateTime Plugin (#7707) Ivaylo Pavlov
- lexical-utils fix Backward selection was not being retained (#7737) Jash Vithlani
- Fix Key Arrow Down Documentation (#7733) zamorai
- lexical-playground Bug Fix include font sizes in pt as well in parseAllowedFontSize (#7719) Harshkumar Metkel
- lexical-react Bug Fix prevent race condition in CollaborationPlugin during rapid mountunmount cycles (#7723) Tobias Andersen
- lexical Bug Fix Clamp DOM selection offsets to valid lexical TextNode offsets in internalResolveSelectionPoint (#7725) Bob Ippolito
- Fix trigger reconcilation on nested read (#7724) Gerard Rovira
- lexical-playgroundBug Fix Image links lose link state when dragged (#7693) Yuncheng Lu
- lexical-websitedocs Documentation Update Fix typo  (#7713) JT
- lexical-react feat Context Menu icons (#7697) Ivaylo Pavlov
- lexical-react Clean up old mouseup events from context menu (#7705) Ivaylo Pavlov
- lexical-codelexical-code-shikilexical-markdownlexical-playgroundlexical-devtools Feature Experimental Shiki support for code highlighting (#7662) jeromew
- lexical-selection Bug Fix Correct backward inversion for RTL (#7686) Noam Zaks
- v0.33.1 (#7684) Bob Ippolito
- v0.33.1 Lexical GitHub Actions Bot

## v0.33.1 (2025-07-10)

### All changes

- Add a setter for the format property on RangeSelection (#5829) Omar A.
- lexical-link Chore Fix test names (#7666) Noam Zaks
- v0.33.0 (#7672) Bob Ippolito
- v0.33.0 Lexical GitHub Actions Bot

## v0.33.0 (2025-07-03)

### Behavior changes

- **lexical**: `$copyNode` calls `afterCloneFrom` ([#7609](https://github.com/meta/lexical/pull/7609))

  `$copyNode(prevNode)` calls `newNode.afterCloneFrom(prevNode)`.

  Detect: custom `afterCloneFrom` overrides that must not run on copies.

  Migration: None in practice.

  Verify: features using `$copyNode`, such as splitting.

- **@lexical/react**: `role` kept on read-only `ContentEditable` ([#7647](https://github.com/meta/lexical/pull/7647))

  The `role` attribute is no longer removed when the editor is
  read-only.

  Detect: CSS or tests that select on `[role]` of the content editable.

  Migration: update selectors or snapshots.

  Verify: read-only editor DOM and accessibility tree.

### Deprecations

- **@lexical/selection**: `$wrapNodes` deprecated ([#7634](https://github.com/meta/lexical/pull/7634))

  Replacement: `$setBlocksType`.

  Removal: not scheduled.

### All changes

- lexical-playground fix close link popup when user clicks out of it (#7670) Achal Jhawar
- lexical-playground Chore Fix AutocompleteNode importDOM warning (#7667) Bob Ippolito
- lexical-react Bug Fix LexicalMenu position menu immediately regression (#7669) Bob Ippolito
- lexical-table Bug Fix Fix table selection for touch devices (#7656) Rickert Mulder
- lexical-clipboard Inherit style when typing after pasting rich text (#7657) Achal Jhawar
- lexical-list Bug Fix Make tap target for checklists bigger so touch inputs register (#7655) Rickert Mulder
- lexical-website Chore Fix typo in transforms (#7664) Noam Zaks
- lexical Bug Fix Workarounds for import json  (#7661) Yuncheng Lu
- lexical-website Documentation Update Update some doc links (#7660) Yuncheng Lu
- lexical-react Bug Fix aria-prohibited-attr violation on LexicalContentEditableElement (#7647) so99ynoodles
- lexical Bug Fix Workarounds in config protocol for loose inheritance (#7659) Bob Ippolito
- lexical-playground lexical-list add ability to change ordered list start number (#7638) Achal Jhawar
- lexical Bug Fix allow same mutation listener fn to be registered to multiple nodes (#7654) James Fitzsimmons
- lexical-playground Bug Fix Allow deleting empty column layouts via backspace  (#7636) Lakshmanshankar C
- lexical-react Bug Fix handle DraggableBlockPlugin in scrollable editors  (#7644) Randal
- lexical-devtools-core Chore add NodeState to TreeView (#7642) Randal
- lexical Bug Fix copy NodeState when splitting text nodes (#7641) Randal
- lexical-table Bug Fix Ignore SELECTIONINSERTCLIPBOARDNODESCOMMAND dispatched from child editors (#7637) Bob Ippolito
- LexicalRefactor Change UnionToIntersection flow type (#7643) Yuncheng Lu
- Feature config protocol  NodeState registrationflattening (#7258) Bob Ippolito
- lexical-headless-test Enhance navigator environment check with object type and structure validation (#7626) 0xobedient
- lexical-react Chore make ref types mutable (#7633) Finlay Smith
- Add in favor for to deprecated tag (#7634) sofiane-dj
- lexical-playground Bug Fix Update alignment state for image selection (#7627) Kiran Dash
- lexical-devtools-core Bug Fix Allow CustomPrintNodeFn to return undefined (#7619) Achal Jhawar
- lexical-codelexical-markdownlexical-playground Feature Add code diff highlighting (#7613) jeromew
- lexical-react Chore Remove confusing return value (#7607) Eliott Vincent
- lexicalBreaking Change Bug Fix Change copyNode to use afterCloneFrom (#7609) Bob Ippolito
- v0.32.1 (#7605) Bob Ippolito
- v0.32.1 Lexical GitHub Actions Bot

## v0.32.1 (2025-06-05)

### All changes

- tests Chore Update table test to use locator API instead of page.evaluate (#7603) Bob Ippolito
- scripts update next version in lexical-esm-nextjs (#7604) Yuncheng Lu
- lexicallexical-selection Bug Fix Treat all TabNode as if they are in token mode (#7602) Bob Ippolito
- Monthly Release v0.32.0 (#7599) Yuncheng Lu
- v0.32.0 Lexical GitHub Actions Bot

## v0.32.0 (2025-06-02)

### Deprecations

- **@lexical/react**: `LexicalContextMenuPlugin` deprecated ([#7509](https://github.com/meta/lexical/pull/7509))

  Replacement: `LexicalNodeContextMenuPlugin`. v0.41.0 also marked its `menuRenderFn` prop deprecated ([#8001](https://github.com/meta/lexical/pull/8001)).

  Removal: v0.42.0 ([#8199](https://github.com/meta/lexical/pull/8199)).

### All changes

- lexical-playgroundlexical-rich-textlexical-websitetestsexamples Chore source command priority from package (#7596) Eliott Vincent
- Lexical Type Add flow export type for LexicalUpdateTags  (#7593) Rabbit
- lexical-code Feature Improve TabIndentOutdent to match VSCode (#7573) jeromew
- lexical-reactlexical-playground Feature allow whitespaces in search keyword in useBasicTypeaheadTriggerMatch  (#7584) Harshkumar Metkel
- lexical-react Bug Fix page freezes when typing a link in an overflow area (#7589) Kamil Pitua
- lexical-playground Refactor simplify ExcalidrawModal (#7590) Georgii Dolzhykov
- lexical-reactlexical-playground FloatingUI Context Menu (#7509) Ivaylo Pavlov
- lexical-link Feature Move URL formatting from #7499 to LinkNode sanitizeUrl (#7585) Bob Ippolito
- lexical-table Bug Fix error when deleting multiple rows with merged row cells (#7582) Kamil Pitua
- lexical-playgroundlexical-list Bug Fix Made checklist icon fully scalable, clickable, and properly spaced at large font sizes (#7558) Shubham Saini
- lexical-selectionlexical-playground Bug Fix unbulleting an image doesnt work #5698 (#7568) Kamil Pitua
- Update Fix docusaurus build by adding removeLegacyPostBuildHeadAttribute flag (#7574) Yuncheng Lu
- lexical-playground Bug Fix Preserve row striping in frozen table columns (#7572) Kiran Dash
- lexical-playground Chore source command priority from package (#7567) Eliott Vincent
- lexical-website Chore fix documentation typos (#7569) Noritaka Kobayashi
- lexical-markdown Bug fix Prevent transform from removing nodes if the replace function returns false (#7564) Rodrigo
- lexicallexical-playground Bug Fix Support Apple Pencil (#7545) Rickert Mulder
- lexical-list Bug Fix Removed the hardcoded checkbox width in checklist onclick helper (#7559) Jash Vithlani
- lexical-code Bug Fix 2 Tabs on single line selection should indent (#7544) jeromew
- lexical-playground Bug Fix Change list, strikethrough and quoteblock shortcuts to match Google Docs for Windows compatibility (#7556) Harshkumar Metkel
- Revert lexical-markdown Bug Fix Link Transformer URL Protocol Han (#7560) Gerard Rovira
- v0.31.2 (#7550) Bob Ippolito
- v0.31.2 Lexical GitHub Actions Bot

## v0.31.2 (2025-05-20)

### All changes

- lexical-markdown Bug fix Do not export auto-link nodes (#7539) Baptiste Jamin
- lexical Bug Fix  Prevent from adding element.style.textAlign when formatType is unset (#7536) Baptiste Jamin
- lexical-code Bug Fix Allow Code Highlighter to be working in headless mode (#7538) Baptiste Jamin
- lexical-website Chore Update docusaurus-plugin-internaldocs-fb and reorg serialization docs (#7533) Bob Ippolito
- lexical-playground Bug Fix Use babel MatchPatterns that work correctly on windows (#7534) Bob Ippolito
- v0.31.1 (#7525) Bob Ippolito
- v0.31.1 Lexical GitHub Actions Bot

## v0.31.1 (2025-05-11)

### All changes

- lexical-reactlexical-playground Bug Fix Make typeahead punctuation configurable allow underscores and dashes in emoji queries  (#7520) Kiran Dash
- lexical-playground Bug Fix capitalize shortcut not working in macos fix (#7508) Harshkumar Metkel
- lexical-rich-text Bug Fix Backspace should only dedent at first descendant of indented block (#7516) Bob Ippolito
- lexicallexical-website Documentation Start on NodeState docs and examples (#7294) Bob Ippolito
- lexical-playground Bug Fix LexicalTypeaheadMenuPlugin Positioning When Scrolled (#7506) AashishRichhariya
- lexical-list Bug Fix Inherit marker styles when indenting list items (#7504) Kiran Dash
- lexical-markdown Bug Fix Link Transformer URL Protocol Handling (#7499) AashishRichhariya
- lexical-table Bug Fix Add missing DOM import for TableNode frozen rows and columns (#7498) Vadim Isakov
- Monthly Release v0.31.0 (#7502) Yuncheng Lu
- v0.31.0 Lexical GitHub Actions Bot

## v0.31.0 (2025-04-24)

### Deprecations

- **lexical**: `KEY_MODIFIER_COMMAND` deprecated ([#7472](https://github.com/meta/lexical/pull/7472))

  Replacement: `KEY_DOWN_COMMAND`, checking the modifier keys on the event.

  Removal: not scheduled.

### All changes

- lexical-reactlexical-table Bug Fix Re-render tables when the hasHorizontalScroll setting is changed (#7488) Bob Ippolito
- lexical-website Documentation Update Add detailed guides for key and clone concepts (#7448) Kiran Dash
- lexical-react Feature make check for entity boundary configurable in LexicalTypeaheadMenuPlugin (#7477) Andrey Tarasevich
- lexical-playground Chore Refactor autolink tests for reliability (#7482) Bob Ippolito
- lexical Chore Update KEYENTERCOMMAND API docs (#7481) Bob Ippolito
- lexical Chore Revert Enter command to use inexact matching (#7479) Daniel Teo
- lexical-playground Chore Disable flaky Can expand table to fit content when pasting table into table in collab (#7478) Bob Ippolito
- lexical-markdown Bug Fix Add import support for backslash escape sequences (#7476) Bob Ippolito
- lexicallexical-playground Chore Deprecate KEYMODIFIERCOMMAND and use KEYDOWNCOMMAND for playground shortcuts (#7472) Bob Ippolito
- lexical Bug Fix exact modifier matching for built-in keyboard shortcuts (#7443) 10tacion
- Chore Update sveltejs dependency (#7471) Garvit Bansal
- lexical-yjslexical Refactor Simplify removeFromParent internal operations (#7453) Kiran Dash
- lexical-playground Bug Fix Stabilize text format dropdown width in toolbar (#7462) Kiran Dash
- lexical-playground Feature Add keyboard shortcut for comments (#7464) Kiran Dash
- lexical Chore Update internalMarkNodeAsDirty TODO comment (#7457) Kiran Dash
- lexical-playground fix clarify EquationComponent inputRef type (#7460) Navid Mafi
- Chore migrate string literals to update tag constants (#7450) Kiran Dash
- lexical-tablelexical-playground Bug Fix Handle backspace deletion of tables with merged cells (#7447) Kiran Dash
- lexical-selection Bug Fix Correct caret movement in vertical-rl writing mode (#7439) Kiran Dash
- lexicallexical-website Feature Document and export common update tags (#7441) Kiran Dash
- lexicallexical-website Feature Improve createCommand developer experience (#7442) Kiran Dash
- v0.30.0 (#7440) Bob Ippolito
- v0.30.0 Lexical GitHub Actions Bot

## v0.30.0 (2025-04-07)

### Behavior changes

- **lexical**: Listeners are always called with the editor they were registered on ([#7378](https://github.com/meta/lexical/pull/7378))

  `updateEditorSync` always uses the correct active editor when
  triggering listeners, which changes how nested editors delegate to listeners
  on a parent editor.

  Detect: listeners on a parent editor that expect the nested editor to be
  active.

  Migration: register the listener on the nested editor too, or check the
  `editor` argument passed to the command listener.

  Verify: commands dispatched inside nested editors.

- **@lexical/markdown**: Markdown import preserves block separation with `shouldPreserveNewLines` ([#7386](https://github.com/meta/lexical/pull/7386))

  With `shouldPreserveNewLines = true`, paragraph merging after
  block elements matches GitHub's behavior.

  Detect: `$convertFromMarkdownString(markdown, transformers, node, true)`.

  Migration: update fixtures.

  Verify: markdown import with lists and paragraphs.

- **@lexical/markdown**: Markdown export encodes leading/trailing whitespace of formatted text ([#7400](https://github.com/meta/lexical/pull/7400))

  Leading or trailing whitespace inside formatted text is exported
  as HTML entities (for example `&#32;`).

  Detect: `$convertToMarkdownString` output fixtures.

  Migration: update fixtures.

  Verify: export of formatted text with edge whitespace.

### Deprecations

- **@lexical/table**: `$insertTableRow`, `$insertTableColumn`, `$deleteTableColumn` and the `__EXPERIMENTAL` table helpers deprecated ([#7415](https://github.com/meta/lexical/pull/7415))

  Replacement: `$insertTableRowAtSelection`, `$insertTableColumnAtSelection`, `$deleteTableRowAtSelection` and `$deleteTableColumnAtSelection`, which support merged cells. `$insertTableRow__EXPERIMENTAL`, `$insertTableColumn__EXPERIMENTAL`, `$deleteTableRow__EXPERIMENTAL` and `$deleteTableColumn__EXPERIMENTAL` are the same functions under their old names.

  Removal: not scheduled.

### All changes

- lexical Feature Add text-transform styles to exported HTML (#7438) Kiran Dash
- Breaking Change Chore Improve spelling consistency across codebase (#7437) Kiran Dash
- lexical-playground Bug Fix Immediate broken image display on load failure (#7431) Kiran Dash
- lexical-list Feature Enforce strict list indentation (#7420) SeungHwan-Lee
- lexical-playground Bug clear formatting should also clear any indentoutdent if applied (#7417) Harshkumar Metkel
- lexical-table Refactor Rename and deprecate some table utils (#7415) Daniel Teo
- lexical-table Feature Improve logic for pasting table into table (#7408) Daniel Teo
- lexical-rich-text Bug Fix Prevent indentation from becoming negative (#7411) Daniel Teo
- lexical Bug Fix Fix forward line deletion when using controlK (#7412) Daniel Teo
- lexical-playground Bug Fix Floating toolbar position for end-aligned text (#7405) Kiran Dash
- lexical Chore Change getTextNodeOffset invariant to warn in prod (error in DEV) (#7397) Bob Ippolito
- lexical-react Feature Add option to disable first item auto-selection in menus (#7404) Kiran Dash
- lexical-devtools-core Bug Fix Update debug view to show KEYESCAPECOMMAND immediately (#7403) Kiran Dash
- Bug Fix Clone a node and use  setSelection instead of assigning dirty to true directly.  (#7401) Yuncheng Lu
- RFClexical-markdown Replace whitespace with code point when the string has leading and trailing whitespaces (#7400) Yuncheng Lu
- lexical-yjs Bug Fix Fix scroll position getting changed when someone else makes a change in collab (#7398) Aman Harwara
- lexical-markdown Bug Fix Prevent Markdown shortcuts from applying to code-formatted text (#7395) Daniel Teo
- lexical-rich-text Bug Fix Fix right and up arrow key navigation with decorator nodes (#7393) Kiran Dash
- lexical-yjs Bug Fix dont sync ElementNode dir property (#7330) James Fitzsimmons
- lexical-linklexical-playground Feature Add support for image links via NodeSelection (#7366) Kiran Dash
- Breaking Changelexical-markdown Bug Fix Preserve paragraph separation after block elements (#7386) Kiran Dash
- lexical-playground Bug Fix Use natural dimensions for inherited image size (#7388) Kiran Dash
- lexical-playground Feature clear blockelement formatting along with textNode (#7384) Harshkumar Metkel
- update codeowners (#7389) Sherry
- Update dependencies vite,babelruntime,prismjs,babelhelpers (#7381) Yuncheng Lu
- Breaking Changelexical Bug Fix Ensure updateEditorSync is always synchronous and use it when triggering listeners (#7378) Bob Ippolito
- lexical-list Bug Fix empty list item type change (#7380) Maksim Horbachevsky
- lexical-playground Chore Remove shared imports from playground (#7368) Bob Ippolito
- tests Update next version (#7374) Yuncheng Lu
- v0.29.0 (#7375) Yuncheng Lu
- v0.29.0 Lexical GitHub Actions Bot

## v0.29.0 (2025-03-24)

### Breaking changes

- **@lexical/react**: `LexicalNestedComposer` no longer sets the nested editor's namespace ([#7357](https://github.com/meta/lexical/pull/7357))

  The nested editor's `namespace` is no longer inherited implicitly, and the new `skipEditableListener` prop controls whether editable state follows the parent. (The `initialNodes` prop is deprecated at the same time; see Deprecations.)

  Detect: nested editors created with `createEditor()` without a `namespace`.

  Migration:

  ```tsx
  // Before
  <LexicalNestedComposer initialEditor={caption} initialNodes={[ImageNode]}>
  // After: configure the nested editor when it is created
  this.__caption = caption || createEditor({namespace: 'MyCaption', nodes: [ImageNode]});
  <LexicalNestedComposer initialEditor={caption}>
  ```

### Behavior changes

- **lexical**: RootNode selected on removal of last child only if there was a selection ([#7351](https://github.com/meta/lexical/pull/7351))

  Removing the last child of the root only creates a selection on
  the `RootNode` if a selection already existed.

  Detect: code that clears the editor and expects a selection afterwards.

  Migration: set the selection explicitly if needed.

  Verify: clearing the editor while it is not focused.

- **@lexical/markdown**: Markdown escaping on import and export ([#7353](https://github.com/meta/lexical/pull/7353))

  Import strips the backslash from escaped characters (`\*`
  becomes `*`); export escapes markdown characters in plain text (`**` becomes
  `\*\*`).

  Detect: `$convertFromMarkdownString` / `$convertToMarkdownString` users
  with stored markdown or snapshot tests.

  Migration: update fixtures; re-check custom transformers.

  Verify: markdown round trips.

- **@lexical/table**: Frozen row/column classes move to the table wrapper ([#7372](https://github.com/meta/lexical/pull/7372))

  The `tableFrozenColumn` and `tableFrozenRow` theme classes are
  set on the scrollable wrapper, not on the `<table>`.

  Detect: CSS such as `table.<frozen class>` or `.<frozen class> > tr`.

  Migration: retarget those selectors to the wrapper element that
  contains the `<table>`.

  Verify: frozen header rows/columns visually.

### Deprecations

- **@lexical/react**: `LexicalNestedComposer` `initialNodes` prop deprecated ([#7357](https://github.com/meta/lexical/pull/7357))

  Replacement: pass `nodes` (and `namespace`) to the nested `createEditor()` call.

  Removal: not scheduled.

### All changes

- Breaking Changelexical-tablelexical-playground Bug Fix Set tableFrozenColumn and tableFrozenRow classes only on the scrollable table wrapper (#7372) Bob Ippolito
- lexical Bug Fix Ignore input event from inside decorators (#7354) Bob Ippolito
- Breaking Changelexical-react Refactor LexicalNestedComposer add skipEditableListener prop and deprecate initialNodes prop and implicit namespace setting (#7357) Bob Ippolito
- lexical-playground Bug Fix Fix equation rendering in Safari (#7362) Kiran Dash
- Update react.md, fix typo (#7365) Bohdan Ptyts
- lexical-table Bug Fix Add fallback selection to InsertTableCommand (#7316) Patrick Moody
- Breaking Changelexical-markdown Feature Support escaping markdown characters (#7353) Alessio Gravili
- lexical-playground Bug Fix Table action menu visibility with cell overflow (#7334) Kiran Dash
- Breaking Changelexical Bug Fix Only select RootNode on removal of last child if there was an existing selection (#7351) Bob Ippolito
- lexical-playground Chore Improve accessibility of DraggableBlockPlugin add block button (#7352) Bob Ippolito
- v0.28.0 (#7348) Bob Ippolito
- v0.28.0 Lexical GitHub Actions Bot

## v0.28.0 (2025-03-18)

### Breaking changes

- **lexical**: Default delete handler for `NodeSelection` ([#7323](https://github.com/meta/lexical/pull/7323))

  The default `KEY_DELETE_COMMAND` / `KEY_BACKSPACE_COMMAND`
  handlers call `DELETE_CHARACTER_COMMAND` for a `NodeSelection`, which calls
  the new `NodeSelection.deleteNodes()`.

  Detect: `$onDelete`-style handlers for `KEY_DELETE_COMMAND` /
  `KEY_BACKSPACE_COMMAND` copied from the playground into decorator
  components.

  Migration: delete those handlers; leaving them in keeps their old bugs.

- **lexical, @lexical/list**: `RootNode` and `ListNode` child rules enforced in `splice` ([#7341](https://github.com/meta/lexical/pull/7341))

  The `RootNode` check that throws for leaf children, and the
  `ListNode` automatic `ListItemNode` wrapping, apply to every insertion
  (`splice`), not just `append`.

  Detect: code that inserts text or inline nodes directly into the root,
  or non-`ListItemNode` children into a `ListNode`, via `insertBefore`,
  `insertAfter`, `replace`, or `splice`.

  Migration: insert valid children (wrap in a `ParagraphNode` /
  `ListItemNode`).

  Verify: paths that build the tree programmatically.

- **@lexical/list**: `ListItemNode` marker styling uses CSS custom properties ([#7325](https://github.com/meta/lexical/pull/7325))

  The text style of a list item is no longer set inline on the
  `<li>`; it is exposed as `--listitem-marker-<property>` custom properties.

  Detect: list markers that should match the item's text color, font, or
  size.

  Migration: add CSS for your list item theme class:

  ```css
  .my-theme__listItem::marker {
    color: var(--listitem-marker-color);
    background-color: var(--listitem-marker-background-color);
    font-family: var(--listitem-marker-font-family);
    font-size: var(--listitem-marker-font-size);
  }
  ```

- **lexical**: `ElementDOMSlot` has a type parameter ([#7336](https://github.com/meta/lexical/pull/7336))

  The internal `getDOMSlot` API's `ElementDOMSlot` gained a type
  parameter for its `element` property.

  Detect: overrides of `getDOMSlot` or uses of `ElementDOMSlot` in types.

  Migration: add or adjust the type argument.

### Behavior changes

- **lexical, @lexical/utils**: `$insertNodeToNearestRoot` / `$splitNodes` respect `canBeEmpty()` ([#7342](https://github.com/meta/lexical/pull/7342))

  Splitting no longer creates an empty `ElementNode` whose
  `canBeEmpty()` returns false (for example `ListNode`).

  Detect: calls to `$insertNodeToNearestRoot` or `$splitNodes` that expect
  an empty split-off node.

  Migration: None, unless code depended on the empty node.

  Verify: inserting block decorators inside lists.

- **@lexical/table**: `TableCellNode.importDOM` handles `<br>` and inline runs like other roots ([#7318](https://github.com/meta/lexical/pull/7318))

  `<br>` in pasted cells becomes `LineBreakNode`, top-level inline
  runs are wrapped in `ParagraphNode`, and a lone `<td><br></td>` becomes an
  empty paragraph.

  Detect: workarounds for table cell HTML import.

  Migration: remove those workarounds.

  Verify: pasting HTML tables.

### All changes

- lexical-website Docs Fix broken links to React Rich Collab Example (#7347) Bob Ippolito
- lexical-playgroundlexical-react Feature Push Draggable Element to Parent (#7338) Stphane
- Breaking Changelexicallexical-utils Bug Fix Handle canBeEmpty in splitNodes (#7342) Bob Ippolito
- Breaking Changelexical-table Bug Fix Table cell line breaks behave differently from the intended HTML behavior. (#7318) SeungHwan-Lee
- Breaking Changelexical Bug Fix Fix bug in transformer loop that would cause nodes not to get reconciled (#7341) Bob Ippolito
- lexical-utils Feature Add type predicate to objectKlassEquals (#7340) wnhlee
- lexical-playground Table actions should clear selection instead of moving it to the beginning (#7337) Bob Ippolito
- Breaking Changelexicallexical-playground Feature Add a default delete handler for NodeSelection (#7323) Bob Ippolito
- Breaking Changelexical-list Bug Fix Move ListItemNode text style inheritance to custom properties and CSS (#7325) Bob Ippolito
- lexical Feature Add mutatedNodes to UpdateListener payload (#7321) Bob Ippolito
- Breaking Changelexicallexical-table Bug Fix Scrollable TableNode updateDOM fixes and getDOMSlot type refactoring (#7336) Bob Ippolito
- lexical-editorBug fix Add LexicalEditor.hasNode to flow typing to match typescript (#7320) Alex Zhang
- lexical-react Chore remove unused dependencies from lexicalreact (#7315) Alessio Gravili
- v0.27.2 (#7314) Bob Ippolito
- v0.27.2 Lexical GitHub Actions Bot

## v0.27.2 (2025-03-11)

### All changes

- lexical-table Bug Fix Fix unintended touch table cell selection when scrolling (#7309) Ibrahim El-bastawisi
- lexical-playground Bug Fix row height resizing for merged cells (#7305) Kiran Dash
- lexical-table Add table cell selection handler for touch devices (#7297) Ibrahim El-bastawisi
- lexical-playground Feature Add touch support for TableCellResizer (#7299) Ibrahim El-bastawisi
- lexical-yjs Bug Fix prevent collab element nodes from removing other nodes from node map (#7295) James Fitzsimmons
- lexical-website Bug Fix Fix vite.config.ts for gallery examples (#7290) Bob Ippolito
- v0.27.1 (#7288) Bob Ippolito
- v0.27.1 Lexical GitHub Actions Bot

## v0.27.1 (2025-03-04)

### All changes

- CI Feature Add a fixer for the no-imports-from-self lint (#7284) Bob Ippolito
- lexical-table Bug Fix Click and drag table selection in Firefox (#7283) Bob Ippolito
- lexical-listlexical Bug Fix Add RTL direction support for list items in output HTML (#7282) Kiran Dash
- v0.27.0 (#7281) Bob Ippolito
- v0.27.0 Lexical GitHub Actions Bot

## v0.27.0 (2025-03-03)

### Behavior changes

- **lexical, @lexical/table**: Lexical handles more arrow-key navigation across element boundaries ([#7270](https://github.com/meta/lexical/pull/7270))

  Arrow key movement of a `RangeSelection` across element
  boundaries is handled by Lexical in more cases instead of by the browser.

  Detect: custom table-like `ElementNode` implementations, or
  `KEY_ARROW_*_COMMAND` handlers that work around browser caret movement.

  Migration: None. Workarounds may now be removable.

  Verify: arrow keys into and out of tables and custom container nodes.

### All changes

- lexical-playgroundlexical-react Feature add HR theme config for selected state (#7279) Rob Hannay
- lexical-utils Bug Fix dont include parents siblings when starting dfs at last child (#7275) James Fitzsimmons
- chore add no-imports-from-self eslint rule to monorepo (#7272) Alessio Gravili
- ci Chore Remove unused GITHUBTOKEN secrets from workflows (#7209) Bob Ippolito
- lexical-playground Bug Fix apply correct column headers when column contains vertically merged cells (#7273) Riley Langbein
-  Chore Refactor sharedinvariant for easier dev debugging (#7269) Bob Ippolito
- Breaking Changeslexical Bug Fix Address deleteLine regression in #7248 (#7270) Bob Ippolito
- lexical Bug Fix invalid import from self (#7271) Alessio Gravili
- v0.26.0 (#7265) Bob Ippolito
- v0.26.0 Lexical GitHub Actions Bot

## v0.26.0 (2025-03-01)

### Breaking changes

- **@lexical/react**: `@lexical/react` default exports removed ([#7219](https://github.com/meta/lexical/pull/7219))

  Default exports deprecated since v0.16.0 are removed; use the
  named exports.

  Detect: default imports from `@lexical/react/LexicalClickableLinkPlugin`,
  `@lexical/react/LexicalErrorBoundary`, `@lexical/react/useLexicalEditable`,
  `@lexical/react/useLexicalSubscription`.

  Migration:

  ```ts
  // Before
  import ClickableLinkPlugin from '@lexical/react/LexicalClickableLinkPlugin';
  import LexicalErrorBoundary from '@lexical/react/LexicalErrorBoundary';
  import useLexicalEditable from '@lexical/react/useLexicalEditable';
  import useLexicalSubscription from '@lexical/react/useLexicalSubscription';
  // After
  import {ClickableLinkPlugin} from '@lexical/react/LexicalClickableLinkPlugin';
  import {LexicalErrorBoundary} from '@lexical/react/LexicalErrorBoundary';
  import {useLexicalEditable} from '@lexical/react/useLexicalEditable';
  import {useLexicalSubscription} from '@lexical/react/useLexicalSubscription';
  ```

- **@lexical/react**: `LexicalTableOfContents` renamed to `LexicalTableOfContentsPlugin` ([#7219](https://github.com/meta/lexical/pull/7219))

  The module `@lexical/react/LexicalTableOfContents` is removed.

  Detect: imports from `'@lexical/react/LexicalTableOfContents'`.

  Migration:

  ```ts
  // Before
  import TableOfContentsPlugin from '@lexical/react/LexicalTableOfContents';
  // After
  import {TableOfContentsPlugin} from '@lexical/react/LexicalTableOfContentsPlugin';
  ```

### Behavior changes

- **lexical, @lexical/list**: `collapseAtStart` continues through non-inline ancestors ([#7248](https://github.com/meta/lexical/pull/7248))

  `collapseAtStart` propagation continues through inline and
  non-inline ancestors while there are no previous siblings, roots, or shadow
  roots. In the playground, `CollapsibleContainerNode` became a shadow root and
  owns `collapseAtStart`.

  Detect: custom `ElementNode` subclasses overriding `collapseAtStart` or
  `isShadowRoot`; code copied from the playground's collapsible nodes.

  Migration: None for most apps. If you copied the playground collapsible
  nodes, make `CollapsibleContainerNode` a shadow root and move
  `collapseAtStart` from the title node to the container node.

  Verify: Backspace at the start of nested lists and collapsible sections.

### Deprecations

- **@lexical/code**: `getFirstCodeNodeOfLine`, `getLastCodeNodeOfLine`, `getStartOfCodeInLine`, `getEndOfCodeInLine` deprecated ([#7135](https://github.com/meta/lexical/pull/7135))

  Replacement: the `$`-prefixed functions of the same names (`$getFirstCodeNodeOfLine`, ...).

  Removal: not scheduled.

- **lexical**: `LexicalNode.getCommonAncestor` deprecated ([#7135](https://github.com/meta/lexical/pull/7135))

  Replacement: `$getCommonAncestor`.

  Removal: v0.52.0 ([#9238](https://github.com/meta/lexical/pull/9238)).

### All changes

- Fix selection shifting when deleting paragraphs on android (#7239) Wayne
- lexicalreact  Bug Fix anchor element not cleanup when component unmount (#7264) Y2
- lexical Bug Fix Point.isBefore could return incorrect result due to normalization (#7256) Bob Ippolito
- lexical Feature add a generic state property to all nodes (#7117) Germn Jabloski
- lexicallexical-mark Bug Fix Identify mark as inline element (#7255) Peter Dekkers
- lexical-playgroundexamples Refactor Unify vite devprodexample configurations (#7208) Bob Ippolito
- lexicallexical-utils Chore Add some missing flow types for NodeCaret and table related functionality (#7253) Bob Ippolito
- lexical-playground Bug Fix Table Action Menu dropdown positioning (#7229) Syed Umar Anis
- fix Add missing flow types for node event plugin (#7252) Maksim Horbachevsky
- lexical fix typo in Caret error msg (#7249) Sherry
- Breaking Changeslexicallexical-listlexical-playground Bug Fix deleteCharacter through ListNode-ListItemNode (#7248) Bob Ippolito
- Update Upgrade docusaurus version (#7244) Yuncheng Lu
- lexical-react fix ensure attributes are set immediately on menu (#7237) Dennis Soehnen
- lexical-table Bug Fix Prevent adjacent cell selection on triple-click (#7213) Kiran Dash
- lexical-list Bullet item color matches text color (#7024) Ivaylo Pavlov
- lexicallexical-code Refactor Use NodeCaret to implement RangeSelection.getNodes() (#7135) Bob Ippolito
- lexical-playground Refactor Image component rerenders on every editor update (#7233) Jash Vithlani
-  Feature Add linter to check that flow types are consistent with typescript types (#7230) Bob Ippolito
- lexical-playground fix hard coded theme classes for table hover actions (#7182) Syed Umar Anis
- lexical-list Bug Fix retain selection styling when exiting nested list (#7225) Divyansh Kumar
- lexicallist Feature export ListNodeTagType (#7228) Dani Guardiola
- lexical-table Docs Fix lexicaltable README.md (#7224) Bob Ippolito
- lexical-yjs Bug Fix Normalize multiple adjacent merge conflicts in one block (#7217) James Fitzsimmons
- Breaking Changelexicalreact Chore Remove deprecated default exports (#7219) Kiran Dash
- v0.25.0 (#7221) Bob Ippolito
- 2024 recap shortcut (#7223) Gerard Rovira
- v0.25.0 Lexical GitHub Actions Bot

## v0.25.0 (2025-02-20)

### Behavior changes

- **lexical, @lexical/link**: `collapseAtStart` is also called on ancestors ([#7180](https://github.com/meta/lexical/pull/7180))

  `ElementNode.collapseAtStart(range)` may be called on parents of
  the anchor's direct parent, so an inline element such as `LinkNode` no
  longer prevents a `ListItemNode` from collapsing.

  Detect: custom `ElementNode` subclasses that override `collapseAtStart`.

  Migration: None, unless the override assumed it was only called for
  the direct parent.

  Verify: Backspace at the start of blocks containing links or other inline elements.

- **lexical**: `deleteCharacter` traverses the node tree ([#7155](https://github.com/meta/lexical/pull/7155))

  `RangeSelection.deleteCharacter` merges blocks and deletes
  decorators by walking the node tree instead of using browser selection
  APIs.

  See also [#7204](https://github.com/meta/lexical/pull/7204).

  Detect: custom handling of `DELETE_CHARACTER_COMMAND` or
  `KEY_BACKSPACE_COMMAND` / `KEY_DELETE_COMMAND` around decorators or shadow
  roots.

  Migration: None. Remove workarounds that are no longer needed.

  Verify: Backspace/Delete next to decorators, tables, and collapsible sections.

- **@lexical/table**: Nested tables are blocked by default ([#7192](https://github.com/meta/lexical/pull/7192))

  Normal UI actions (insert, paste) no longer create a table inside
  a table cell.

  Detect: features that insert or paste tables into table cells.

  Migration: None. From v0.39.0 the `hasNestedTables` option of
  `TablePlugin` / `registerTablePlugin` opts back in (behavior is still
  incomplete).

  Verify: inserting or pasting a table inside a cell.

### All changes

- lexical-playground Refactor Remove redundant Suspense from node decorators (#7215) Kiran Dash
- lexical-playground Bug Fix Optimize table cell resizer event listeners (#7194) Kiran Dash
- lexical-playground Chore Remove insertNodes workaround in ToolbarPlugin (#7206) Bob Ippolito
- Breaking Changelexical-playground Refactor Remove special case for collapsible forward deletion (#7204) Bob Ippolito
- ci Chore Upgrade astro to fix mysterious integration test failure (#7196) Bob Ippolito
- lexical-table Feature Support TableNode.style in createDOM and updateDOM (#7205) Bob Ippolito
- Breaking Changelexicallexical-playground Bug Fix Improve character deletion around shadow roots and decorators (#7155) Bob Ippolito
- lexical Bug Fix Workaround for delete character with emoji grapheme customers that do not include non-BMP code points (#7175) Bob Ippolito
- lexical Bug Fix catch setTimeout wrapped setBaseAndExtent call (#7202) Storm
- Replace substr with substring (#7188) Ivaylo Pavlov
- Breaking Changelexical-table Bug Fix Prevent nested tables (#7192) Kiran Dash
- lexical-table Freeze top row using pure CSS (#7190) Ivaylo Pavlov
- Documentation Update move placeholder examples to ContentEditable  (#7193) Rob Hannay
- Position menu immediately (#7181) Gerard Rovira
- lexical-codelexical-playground Bug Fix Fix selection boundaries in code block (#7187) Kiran Dash
- lexical-react Bug Fix Make typeahead menu respect read-only mode (#7185) Kiran Dash
- lexicallexical-devtools-corelexical-playground Bug Fix fix TextNode importDom highlight formatting (#7186) Kiran Dash
- lexical Bug Fix add missing flow type for getNearestEditorFromDOMNode (#7183) Kiran Dash
- Breaking Changelexicallexical-link Bug Fix Collapse through inline elements in deleteCharacter (#7180) Bob Ippolito
- fix DFS depths when starting from inline node (#7179) Maksim Horbachevsky
- No forward slash in template (#7178) Gerard Rovira
- lexical-react positionMenu on rendering typeahead mentions menu (#7164) Sherry
- lexical-table Bug Fix Ensure rectangular table cell merge behavior (#7161) (#7170) Kiran Dash
- fix dfs traversal from the middle of the tree leaves (#7174) Maksim Horbachevsky
- lexical-table Support first column freeze (#7134) Ivaylo Pavlov
- Update WWW build flag (#7169) Gerard Rovira
- scripts add noEnforceES3 to build script (#7162) Sherry
- lexical Chore Add more tests for RangeSelection.getNodes() (#7152) Bob Ippolito
- fix Replace Twitter with X (#7118) Aaron Dewes
- lexical-website Documentation Update CaretType has sibling and child. (#7159) Benjamin Gudehus
- lexical Bug fix Fixes infinite loop in sibling traversal (#7157) Ivan Suslov
- lexical-table Feature TableCellNode add verticalAlign attribute (#7077) liuwei
- lexicallexical-utilslexical-selectionlexical-table Feature NodeCaret abstraction for traversals and ranges (#7046) Bob Ippolito
- v0.24.0 (#7147) Bob Ippolito
- v0.24.0 Lexical GitHub Actions Bot

## v0.24.0 (2025-02-06)

### Behavior changes

- **lexical**: `editor.focus()` is synchronous inside an update ([#7037](https://github.com/meta/lexical/pull/7037))

  Calling `editor.focus()` from inside an update changes the
  selection synchronously instead of deferring.

  Detect: `editor.focus(` called inside `editor.update(...)`, a command
  listener, or a transform.

  Migration: None, unless code relied on the deferred selection change.

  Verify: selection right after `focus()` inside updates.

- **@lexical/list**: List commands update synchronously inside an update ([#7037](https://github.com/meta/lexical/pull/7037))

  `INSERT_CHECK_LIST_COMMAND`, `INSERT_ORDERED_LIST_COMMAND`,
  `INSERT_UNORDERED_LIST_COMMAND` and `REMOVE_LIST_COMMAND` apply synchronously
  when dispatched from inside an update instead of scheduling a nested update.

  Detect: dispatches of those commands inside `editor.update(...)` or
  command listeners, followed by code that reads the tree.

  Migration: None, unless code relied on the deferred update.

  Verify: list toggling from toolbars and shortcuts.

- **all packages**: CommonJS production builds are minified with terser ([#7047](https://github.com/meta/lexical/pull/7047))

  Production CommonJS builds use terser instead of Closure
  Compiler.

  Detect: code that depends on the exact shape of minified Lexical output.

  Verify: a production build of your app.

### Deprecations

- **@lexical/list**: `insertList` and `removeList` deprecated ([#7037](https://github.com/meta/lexical/pull/7037))

  Replacement: `$insertList` / `$removeList`, called from an update or a command listener.

  Removal: v0.46.0 ([#8704](https://github.com/meta/lexical/pull/8704)).

### All changes

- ci Chore Remove SSHKEY secret (#7143) Bob Ippolito
- bugfix Fix flow typedef for links plugin to include attributes (#7145) Maksim Horbachevsky
- lexical Bug Fix Fix Chrome on android deletion bugs (#7122) Wayne
- lexical-markdown Bug Fix support link and inline code text formats (#7004) Alessio Gravili
- lexical-react Refactor Replace ReactContext with React.Context (#7137) Sam Zhou
- lexicallexical-mark Bug Fix wrapSelectionInMarkNode with element points (#7132) Bob Ippolito
- lexical-playground Fix Replace icon with Twitter with X (#7127) AW
- cleanup size-limit (#7129) Sherry
- workflow Delete size limit report (#7128) Sherry
- workflow disable size-limit job (#7125) Sherry
- Fix ListItemNode serialization throws (#7116) Gerard Rovira
- lexical-mark Feature include inline decorator nodes in marks (#7086) James Fitzsimmons
- lexical-utils Fix Modify reverseDfs to be a right-to-left variant of dfs (#7112) Bob Ippolito
- lexical-utils Feature add reverse dfs iterator (#7107) Nigel Gutzmann
- lexical-playground Bug Fix Ensure Delete Node handles all node types (#7096) mohammed shaheer kp
- Listeners Lexical 3 updates to spelling and grammar - Update listeners.md  (#7100) Adam Pugh
- Lexical Docs 2 updates to spelling README.md (#7102) Adam Pugh
- Selection  Lexical 1 Spelling Update Update selection.md (#7103) Adam Pugh
- Creating a React Plugin 1 Grammar Update - Update createplugin.md (#7104) Adam Pugh
- Working with DOM Events 2 Spelling and Grammar Updates Update dom-ev (#7105) Adam Pugh
- lexical-yjs Bug Fix handle text node being split by Yjs redo (#7098) James Fitzsimmons
- lexical-react Bug Fix Import JSX type from React to prevent Cannot find namespace JSX-error when type-checking with React 19 (#7080) Torleif Berger
- lexical Chore Rename variable and add comments for Safari compositing workaround (#7092) Tetsuya
- Fix Use already defined RegisteredNodes type (#7085) Mateo Vukovi
- playground Bug fix prevent growing whitespaces in markdown table toggle (#7041) Sherry
- Unrevert Breaking Changelexical Bug Fix Commit updates on editor.setRootElement(null) #7023 (#7068) Sherry
- lexical-playground plugins TableOfContent Scroll smooth behaviour A (#7069) mohammed shaheer kp
- lexical-playground Fix Columns Layout Item Overflow (#7066) Ivaylo Pavlov
- Change fork modules to use production only when NODEENV explicitly set to production (#7065) Bob Ippolito
- lexical Bug Fix In the Safari browser, during the compositing event process, the delete key exhibits unexpected behavior. (#7061) CityHunter
- docs Change here link to more descriptive text (#7058) Violet Rosenzweig
- lexical-table Bug Fix Prevent error if pasted table has empty row (#7057) Aman Harwara
- lexical-list Bug Fix Prevent error when calling formatList when selection is at root (#6994) Aman Harwara
- fix iOS Autocorrect strips formatting by reporting wrong dataType (#5789) Brayden
- lexical-yjs Feature Allow passing in custom syncCursorPositions function to collab hook (#7053) Aman Harwara
- fix triple click around inline elements (links) (#7055) Maksim Horbachevsky
- lexical-table Support table alignment (#7044) Ivaylo Pavlov
- Revert Breaking Changelexical Bug Fix Commit updates on editorSetRootElement(null) (#7023) (#7052) Sherry
- lexical Bug Fix Normalize selection after applyDOMRange to account for Firefox differences (#7050) Bob Ippolito
-  Bug Fix Use GITHUBOUTPUT instead of GITHUBENV for size-limit action (#7051) Bob Ippolito
- Breaking Change Chore Use terser for optimizing cjs prod build (#7047) Bob Ippolito
- lexical Bug Fix Handle MutationObserverinput event re-ordering when using contentEditable inside of an iframe (#7045) Bob Ippolito
- Clean up nested editor update (#7039) Ivaylo Pavlov
- Breaking Changelexicallexical-selectionlexical-list Bug Fix Fix infinite loop when splitting invalid ListItemNode (#7037) Bob Ippolito
- v0.23.1 (#7035) Bob Ippolito
- v0.23.1 Lexical GitHub Actions Bot

## v0.23.1 (2025-01-09)

### Behavior changes

- **lexical**: `editor.setRootElement(null)` commits pending updates ([#7023](https://github.com/meta/lexical/pull/7023))

  Pending updates are committed when the root element is set to
  `null`, so update listeners may be called during unmount.

  Detect: tests or code that count update listener calls around
  `setRootElement(null)` or component unmount.

  Migration: None. Adjust expectations on update listener call counts.

  Verify: listener call counts on unmount.

### All changes

- lexical Fix TabNode deserialization regression  (#7031) Bob Ippolito
- lexical-react Feature Merge TabIndentionPlugin and ListMaxIndentLevelPlugin plugins (#7018) Maksim Horbachevsky
- lexical-mark Bug Fix reverse ternary in MarkNode.addID (#7020) James Fitzsimmons
- v0.23.0 (#7017) Bob Ippolito
- v0.23.0 Lexical GitHub Actions Bot

## v0.23.0 (2025-01-04)

### Breaking changes

- **lexical**: ElementNode serializes `textFormat` / `textStyle`; `updateFromJSON` added ([#6970](https://github.com/meta/lexical/pull/6970))

  `SerializedElementNode` gained optional `textFormat` and
  `textStyle` properties, and nodes gained an `updateFromJSON(serializedNode)`
  method that `importJSON` is expected to call.

  Detect: custom `ElementNode` subclasses whose serialized type or instance
  already defines `textFormat` or `textStyle`; custom `TextNode` /
  `ElementNode` subclasses whose `static importJSON` copies base-class fields
  by hand.

  Migration: rename any clashing `textFormat` / `textStyle` property.
  In `static importJSON`, construct the node and return
  `$createMyNode().updateFromJSON(serializedNode)` instead of copying base
  fields. Stop relying on the serialized `version` field.

### All changes

- lexical-playground Fix table hover actions button position (#7011) Ivaylo Pavlov
- lexical Bug Fix Fix registerNodeTransform regression introduced in #6894 (#7016) Bob Ippolito
- lexical-playground Refactor switch headings test file names (#7008) Christian Grngaard
- Breaking Changelexical Feature Add updateFromJSON and move more textFormattextStyle to ElementNode (#6970) Bob Ippolito
- lexical Bug Fix Fix getNodes over-selection (#7006) Bob Ippolito
- test npm upgrade astro (#7001) Sherry
- Documentation Fix typo nest nest-nest in README.md (#7000) Christian Grngaard
- tests npm upgrade next (#6996) Sherry
- lexical Bug Fix Flow is missing some variables and functions (#6977) Simon
- v0.22.0 (#6993) Sherry
- v0.22.0 Lexical GitHub Actions Bot

## v0.22.0 (2024-12-23)

- lexical Fix flow error change this to any (#6992) Sherry
- Refactor exportJSON (#6983) Germn Jabloski
- feature expose forEachSelectedTextNode (#6981) Germn Jabloski
- lexicallexical-table Bug fix TablePlugin  - check is current selection in target table node (#6979) Alex
- Documentationlexical-website Documentation for useLexical node selection hook (#6976) Ajaezo Kingsley
- lexical-table Feature Support google docs colgroup import (via deprecated col width attribute) (#6971) Bob Ippolito
- lexical-markdown Bug Fix preserve the order of markdown tags for markdown combinations, and close the tags when the outmost tag is closed (#5758) yhw5
- lexical-utils Bug Fix Refactor markSelection for getDOMSlot and not using updateDOM (#6961) Bob Ippolito
- lexicallexical-table Bug Fix Allow TableSelection to be preserved during contextmenu events (#6964) Bob Ippolito
- lexical-website Add Discord to the community section of the footer (#6967) Bob Ippolito
- lexicallexical-rich-textlexical-playground Feature Support capitalization format (#6897) Bedru Umer
- lexical-playground Bug Fix Allow scrolling if the table cell content overflows (#6966) Parasaran
- lexical-tablelexical-playground Fix Insertion of multiple rows (#6963) Vinay Kushwaha
- Breaking Changelexical Feature New update tag skip-dom-selection, onUpdate now always called (#6894) Bob Ippolito
- Test234 (#6958) Tranquiliz00
- Revert Test comment for pr testing (#6953) (#6957) bailey-meta
- Revert lexical-onboarding testing sev mitigation (#6952) (#6956) Niels Y.
- Create a test PR (#6955) Tranquiliz00
- Test comment for pr testing (#6953) bailey-meta
- lexical-onboarding testing sev mitigation (#6952) Niels Y.
- lexical-list Revert PR 6912 (#6944) Sherry
- scripts-integration-fixtures Address GitHub detected a vulnerability in the sveltejskit dependency (#6943) Luis Silva
- lexical-table Fix Delete table row in merge cells (#6922) Vinay Kushwaha
- lexical-list Bug Fix Ensure new paragraph node retains selection styling when exiting list (#6917) Aleksandr Lapukin
- lexical-reactBug Fix the location of draggable-block-menu cannot be calculated #6818 (#6915) lin-mt
- lexical-playground Refactor editor styles should in PlaygroundEditorTheme.css (#6934) Syed Umar Anis
- lexical-playground Fix tabs do not show strikethroughunderline (#6811) Oluwasanya Olaoluwa
- Breaking Changelexical-list Fix Preserve original format after indenting list item  (#6912) C.
-  Bug Fix add mergegroup to the tests workflow (#6932) Bob Ippolito
- Update core-tests workflow triggers (#6928) Gerard Rovira
- Doc nits (#6927) Gerard Rovira
- lexical-playground Chore Update Prettier to v3 (#6920) daichan132
- lexical-playground Fix empty layout item causes 100 CPU usage (#6906) Basile Savouret
- lexicallexicalselection Feature Unify selectAll Implementations (#6902) Hadi Elghoul
- lexical-tablelexical-utilslexical-react Bug Fix Enforce table integrity with transforms and move non-React plugin code to lexicaltable (#6914) Bob Ippolito
- lexical-website Fix docsreact next button links to itself (#6911) Oluwasanya Olaoluwa
- Warn about display flex container for the editor (#6901) Maksim Horbachevsky
- lexical-websitelexical-react Documentation Update documentation for LexicalTreeView plugin (#6898) Ajaezo Kingsley
- lexical-link Bug Fix Preserve the startend of the selection for non-text points when creating a LinkNode (#6883) Bob Ippolito
- v0.21.0 (#6896) Sherry
- Documentation Update Add release protocol to maintainers-guide.md (#6895) Sherry
- v0.21.0 Lexical GitHub Actions Bot

## v0.21.0 (2024-12-01)

- Fix selected table colors (#6892) Gerard Rovira
- v0.20.2 (#6891) Sherry
- v0.20.2 Lexical GitHub Actions Bot

## v0.20.2 (2024-11-30)

- lexicallexical-playground Bug Fix Allow setEditorState to work correctly inside of an update (#6876) Bob Ippolito
- lexical-playground Fix CSS property (#6886) Ivaylo Pavlov
- v0.20.1 (#6887) Sherry
- lexical-table Bug Fix Fix scrollable table exportDOM (#6884) Bob Ippolito
- lexical-table Bug Fix Fix table tab navigation (#6880) Bob Ippolito
- lexical-playground Feature Highlight special strings with format (#6860) C.
- lexical-playground Fix Hidden comment button on narrow screens or vertical monitors (#6871) Oluwasanya Olaoluwa
- lexical-table Bug Fix Fix left arrow key handling for table selection (#6875) Bob Ippolito
- positionNodeOnRange fixes (#6873) Gerard Rovira
- Add SelectionAlwaysOnDisplay plugin (#6872) Gerard Rovira
- Allow passing params to run-all (#6874) Gerard Rovira
- lexical-playground Bug Fix Preserve the selection using the link editor from a table (#6865) Bob Ippolito
- lexical-playground Bug Fix autocomplete format before and after insertion (#6845) Bedru Umer
- lexical-utils Bug Fix Add feature detection to calculateZoomLevel (#6864) Bob Ippolito
- Add Documentation for  RootNodes semantic and use case (#6869) C.
- lexical-selection Bug Fix Wrong selection type in setBlocksType (#6867) Simon
- lexical-table Bug Fix get table-cell background selection color from a class (#6658) Hamza
- lexical-table Bug Fix Resolve table selection issue when the mouse crosses over a portal (#6834) Bob Ippolito
- Lexical Chore Update default skipInitialization to false for registerMutationListener (#6857) Fadekemi Adebayo
- tests npm upgrade cross-spawn (#6856) Sherry
- Feature Deprecate nodesOfType function (#6855) Sachin Mahato
- Lexical Bug Fix backspace bug when deleting nodes with canInsertTextAfter set to false (#6268) Dani Lauzurica
- lexical-link Test Appending inline element nodes to ListNode  (#6826) Fadekemi Adebayo
-  Chore npm upgrade cross-spawn (#6848) Sherry
- Table Action Menu - fix UI issue with Merge Cells item (#6830) Syed Umar Anis
- lexical-utils Bug Fix Add missing Flow type declarations (#6841) Hadi Hamid
- lexical-react Fix(lexical-react) ContentEditable props type rename (#6837) (Ivan)
- lexical-link Test  Removing link from node(children) (#6817) Oluwasanya Olaoluwa
- lexical-table Bug Fix Fix down arrow key handling in TableObserver (#6839) Bob Ippolito
- Prevent initial value fn to be called on rerender (#6835) Maksim Horbachevsky
- Link flow types (#6833) Gerard Rovira
- lexical-examples Chore Add DOMExportOutputMap type to the exportMap (#6827) Ajaezo Kingsley
- lexicallexical-table Feature Scrollable tables with experimental getDOMSlot API (#6759) Bob Ippolito
- lexical-rich-textlexical-plain-text workaround for Korean IME issue on iOS (#6819) wnhlee
- Fix Aria attributes for ContentEditable are ignored (#6814) Oluwasanya Olaoluwa
- Mention nodes shouldnt be spellcheckd ) (#6788) Sevki
- lexical-list Bug Fix Handle appending inline element nodes in ListNode.append (#6791) Aman Harwara
- lexical-mark Bug Fix Stop MarkNode ids array deep copy in clone (#6810) Ebad
- v0.20.0 (#6809) Bob Ippolito
- v0.20.0 Lexical GitHub Actions Bot

## v0.20.1 (2024-11-29)

- lexical-table Bug Fix Fix table tab navigation (#6880) Bob Ippolito
- lexical-playground Feature Highlight special strings with format (#6860) C.
- lexical-playground Fix Hidden comment button on narrow screens or vertical monitors (#6871) Oluwasanya Olaoluwa
- lexical-table Bug Fix Fix left arrow key handling for table selection (#6875) Bob Ippolito
- positionNodeOnRange fixes (#6873) Gerard Rovira
- Add SelectionAlwaysOnDisplay plugin (#6872) Gerard Rovira
- Allow passing params to run-all (#6874) Gerard Rovira
- lexical-playground Bug Fix Preserve the selection using the link editor from a table (#6865) Bob Ippolito
- lexical-playground Bug Fix autocomplete format before and after insertion (#6845) Bedru Umer
- lexical-utils Bug Fix Add feature detection to calculateZoomLevel (#6864) Bob Ippolito
- Add Documentation for  RootNodes semantic and use case (#6869) C.
- lexical-selection Bug Fix Wrong selection type in setBlocksType (#6867) Simon
- lexical-table Bug Fix get table-cell background selection color from a class (#6658) Hamza
- lexical-table Bug Fix Resolve table selection issue when the mouse crosses over a portal (#6834) Bob Ippolito
- Lexical Chore Update default skipInitialization to false for registerMutationListener (#6857) Fadekemi Adebayo
- tests npm upgrade cross-spawn (#6856) Sherry
- Feature Deprecate nodesOfType function (#6855) Sachin Mahato
- Lexical Bug Fix backspace bug when deleting nodes with canInsertTextAfter set to false (#6268) Dani Lauzurica
- lexical-link Test Appending inline element nodes to ListNode  (#6826) Fadekemi Adebayo
-  Chore npm upgrade cross-spawn (#6848) Sherry
- Table Action Menu - fix UI issue with Merge Cells item (#6830) Syed Umar Anis
- lexical-utils Bug Fix Add missing Flow type declarations (#6841) Hadi Hamid
- lexical-react Fix(lexical-react) ContentEditable props type rename (#6837) (Ivan)
- lexical-link Test  Removing link from node(children) (#6817) Oluwasanya Olaoluwa
- lexical-table Bug Fix Fix down arrow key handling in TableObserver (#6839) Bob Ippolito
- Prevent initial value fn to be called on rerender (#6835) Maksim Horbachevsky
- Link flow types (#6833) Gerard Rovira
- lexical-examples Chore Add DOMExportOutputMap type to the exportMap (#6827) Ajaezo Kingsley
- lexicallexical-table Feature Scrollable tables with experimental getDOMSlot API (#6759) Bob Ippolito
- lexical-rich-textlexical-plain-text workaround for Korean IME issue on iOS (#6819) wnhlee
- Fix Aria attributes for ContentEditable are ignored (#6814) Oluwasanya Olaoluwa
- Mention nodes shouldnt be spellcheckd ) (#6788) Sevki
- lexical-list Bug Fix Handle appending inline element nodes in ListNode.append (#6791) Aman Harwara
- lexical-mark Bug Fix Stop MarkNode ids array deep copy in clone (#6810) Ebad
- v0.20.0 (#6809) Bob Ippolito
- v0.20.0 Lexical GitHub Actions Bot

## v0.20.0 (2024-11-07)

- Add optional selection argument to getHtmlContent flow type (#6803) Rajiv Anisetti
- Fix importDOM for Layout plugin (#6799) Ivaylo Pavlov
- lexical-playground Feature Add more keyboard shortcuts (#6754) Bedru Umer
- lexical-website Documentation Update Add Documentation for html Property in Lexical Editor Configuration (#6770) Ajaezo Kingsley
- lexical-yjs Bug Fix clean up dangling text after undo in collaboration (#6670) Michael Shafer
- Lexical-website BugFix Change button text colour to improve visibility (#6796) Fadekemi Adebayo
- lexical-markdown Feature add ability to control finding the end of a node matched by TextMatchTransformer (#6681) Alessio Gravili
- lexical-react Bug Fix LexicalTypeaheadMenuPlugin SSR error ReferenceError document is not defined (#6794) Bedru Umer
- lexical-website Chore upgrade to Docusaurus v3.6 - Docusaurus Faster (#6761) Sbastien Lorber
- Bug Fix  ContextMenu Paste option not preserving style  (#6780) C.
- lexical-playground Fix the placement of the fontSize button in the ToolbarPlugin  and hide the vertical scroll (Bug Fix) (#6786) Oluwasanya Olaoluwa
- #6768 fix to avoid infinite markdown shortcut matchers run (#6778) Maksim Horbachevsky
- lexical Feature Add onUpdate function during update with onUpdate (correct baselline) (#6773) Michael Landis
- v0.19.0 (#6774) Sherry
- v0.19.0 Lexical GitHub Actions Bot

## v0.19.0 (2024-10-28)

- lexical Add missing commands to Lexical.js.flow (#6769) Sherry
- lexical-react Feature add attributes in LinkPlugin (#6760) Taro Shono
- lexical-react replace abstract component (#6752) Sherry
- Trust HTML for rich text clipboard (#6755) Gerard Rovira
- lexical-playground Bug Fix Disable editing of Excalidraw Component in Read-Only Mode (#6704) Neysan Foo
- lexical-playground Bug Fix Disable table hover actions in read-only mode (#6706) Neysan Foo
- lexical-table lexical-selection Try to fix calling split on undefined (#6746) Ivaylo Pavlov
- Add ariaErrorMessage and ariaInvalid to Flow type (#6751) EJ Hammond
- lexical-react Feature Add aria-errormessage and aria-invalid support to LexicalContentEditable (#6745) EJ Hammond
- lexical-table Return inserted node from insertTableRowEXPERIMENTAL and insertTableColumnEXPERIMENTAL (#6741) Aman Harwara
- Bug Fix Shiftdown selects an extra subsequent element  for Table selection (#6679) Katsia
- lexical-playground Bug Fix Disable equation editing in read-only mode (#6707) Neysan Foo
- lexical-markdown Feature add ability to hook into the import process for multiline element transformers (#6682) Alessio Gravili
- lexical-playground Bug Fix Disable image and inline focusing, adding caption and editing in read-only mode (#6705) Neysan Foo
- lexical-code Bug Fix Add global type declarations for Prism (#6736) Bob Ippolito
-  Chore Disable react-beta test job for now (#6738) Bob Ippolito
- lexical-playground Table Hover Actions Layout Fixes (#6725) Ivaylo Pavlov
- lexical Bug Fix lines were being deleted with deleteLine (#6719) Taro Shono
- lexical-table Bug Fix colWidths not imported from DOM for TableNode (#6731) cwstra
- Chore add workflow to auto close stale pr based on label (#6732) Sherry
- lexical-playground Bug Fix match toolbar font size input with the rest of toolbar items in Read-Only mode (#6698) Bedru Umer
- lexical-playground Remove unused command (#6726) Ivaylo Pavlov
- fix preserve custom fields in Lexical-Yjs sync (#6724) Vadim Nicolaev
- lexicallexical-listlexical-rich-text Fix Preserve indentation when serializing to and from HTML (#6693) Germn Jabloski
- lexicallexical-list Bug Fix Retain indentation when list format is removed and reapplied (#6684) Sebastian Arrazola
- lexical Bug Fix Insertion into inline ElementNode should not crash (#6703) Bob Ippolito
- lexical-playground Bug Fix Track Resizing Actions for Excalidraw in History Stack (#6696) Neysan Foo
- lexical-playground Bug Fix toolbar font size input keyboard accessibility (#6695) Riley Pearce
- lexical-playground 3 Bug Fixes, 1 UX Improvement All Regarding Excalidraw Node (#6666) Neysan Foo
- lexical Bug Fix TextNode in token mode should not be split by removeText (#6690) Bob Ippolito
- lexical-yjs Bug Fix Add missing setLocalStateField method to ProviderAwareness type (#6683) Vadim Nicolaev
- lexical Bug Fix Fix Table formatting when no TextNodes present (#6675) Katsia
- lexical-tablelexical-playground Bug Fix Make style buttons in toolbar respect table selection (#6678) Katsia
- Support backward selection in rows deletion (#6680) Maksim Horbachevsky
- v0.18.0 (#6676) Sherry
- v0.18.0 Lexical GitHub Actions Bot

## v0.18.0 (2024-09-26)

- lexical-markdown set shouldMergeAdjacentLines default to be false  (#6660) Sherry
- lexical-link Bug Fix Removing a link from descendants (#6656) Sergey Gorbachev
- lexical-playground Bug Fix Correct ExcalidrawNode DOM handling for proper resizing (#6657) neysanfoo
- lexical-markdown Refactor allows omitting certain properties from TextMatchTransformers, adds jsdocs (#6651) Alessio Gravili
- lexical-table Bug Fix Fix crash in deleteCellHandler (#6650) Bob Ippolito
- lexical-playground Bug Fix empty code block not focused (#6649) Sherry
- lexical-markdown shouldMergeAdjacentLines as an option (#6642) Sherry
- lexical-code Bug Fix Annotate lexicalcode as having side-effects for Prism (#6652) Bob Ippolito
- lexical-reactlexical-playground Bug Fix Workaround for yjs disconnect race in React StrictMode (#6644) Bob Ippolito
- Allow exporting a document fragment from the exportDOM function (#6641) Tom Kubt
- Grammar Issue - Repeated Word (#6643) Adam Pugh
- lexical-tablelexical-playground Feature Add column widths to TableNode (#6625) Patrick Moody
- lexical-playgroundExcalidrawNode Bug Fix Preserve Excalidraw image dimensions after resizing (#6634) neysanfoo
- lexical-table  Bug Table formatting and styling not persisting for empty cells (#6626) Katsia
- lexical-markdown Fix normalize markdown in convertFromMarkdownString to comply with CommonMark spec (2nd try) (#6629) Germn Jabloski
- lexical-playground Bug Fix Fix table rowcolumn index when resizing merged cells (#6630) Patrick Moody
- Revert lexical-markdown Fix normalize markdown in convertFromMarkdownString to comply with CommonMark spec (#6608) (#6627) Sherry
- lexical-react Refactor Ensure disconnect is called after connection is established in useYjsCollaboration (#6619) smworld01
- CI tag flaky test (#6620) Sherry
- address micromatch vulnerability (#6616) Sherry
- Bug Fix Fix issue where selecting a cell then dragging outside of table would not select entire table (#6579) Mo
- lexical-markdown Breaking Change rename multilineElement to multiline-element (#6617) Sherry
- lexical Chore Add more helpful invariants to applyNodeReplacement (#6567) Bob Ippolito
- lexical-markdown Fix normalize markdown in convertFromMarkdownString to comply with CommonMark spec (#6608) Germn Jabloski
- Expose getStyleObjectFromCss in lexicalselection (#6612) Melissa Freiser
- lexical-markdown update markdown flow api (#6615) Sherry
- lexical-playground Fix Poll Option not clickable at some place after checked state (#6609) Vinay Kushwaha
- Multiple update tags (#6507) Gerard Rovira
- lexical-codebreaking change Bug Fix explicitly import instead of window. to support code nodes in nodejs (#6562) Nadine Nguyen
- lexical-tablelexical-playground Bug Fix Fix merged cell related edge cases (#6607) Bob Ippolito
- Fix issue where cmdctrl  left arrow after a tab character would cause exception (#6588) Mo
- Address svelte vulnerability (#6603) Sherry
- lexical-markdownbreaking change Feature multiline markdown transformers  mdx support (#6530) Alessio Gravili
- lexical-table Fix Table Cut Event Handling (#6596) Ivaylo Pavlov
- lexicallexical-overflow Refactor simplified removeText and insertText rewrite (part 1) (#6456) Germn Jabloski
- Fix test results CI path on Windows (#6585) Mo
- lexical-listlexical-react Refactor Create registerList Function Separate from React Shared Utils (#6560) River
- lexical-react Fix incorrect addition of empty cells on table paste (#6578) Shubhanker Srivastava
- lexical-table feat Add row striping (#6547) Ivaylo Pavlov
-  Feature Check undeclared dependencies in build (#6574) Bob Ippolito
- lexical-react menu positioning Unrevert PR6510 but with gating (#6566) Sherry
- lexical-table Bug Fix Add lexicalclipboard as a direct dependency of lexicaltable (#6571) Bob Ippolito
- v0.17.1 (#6559) Ivaylo Pavlov
- v0.17.1 Lexical GitHub Actions Bot

## v0.17.1 (2024-08-26)

- lexical-playground Bug Fix fix comment timestamps (#6555) Ira Hopkinson
- lexical Add tests for HTMLConfig (#5507) wnhlee
- lexical-table Bug Fix Append a ParagraphNode to each cell when unmerging (#6556) Minseo Kang
- lexical-table Fix table selection paste as plain text (#6548) Ivaylo Pavlov
- lexical-tablelexical-clipboard Bug Fix Race condition in table CUTCOMMAND (#6550) Bob Ippolito
- lexical-playground Bug Fix Fix firefox e2e test regression in Selection.spec.mjs (#6546) Bob Ippolito
- Bug Fix Fix issue where triple-clicking a cell would dangerously select entire document (#6542) Mo
- lexical-playground Fix in playground show component-menu when scroll (#6510) keiseiTi
- lexical-react Fix multiple node selection deletion (#6538) Ivaylo Pavlov
- lexical-yjs Bug Fix Properly sync when emptying document via undo (#6523) Mo
- lexical-table Stop selecting the whole table after pasting cells (#6539) Ivaylo Pavlov
- lexical-table Fix a number of table Cut command scenarios (#6528) Ivaylo Pavlov
- Chore change className props in TreeView component to optional (#6531) Mingxuan Wang
- lexical-list Bug Fix handle non-integer numbers in setIndent (#6522) jrfitzsimmons
-  Chore Mark additional tests as flaky from #6535 test runs (#6536) Bob Ippolito
- lexical-table Bug Fix Selection in tables with merged cells (#6529) Botho
- Revert Fix OverflowNode configuration (#6535) Bob Ippolito
- lexical-react Fix Fix React.startTransition on Webpack  React 17 (#6517) Turner
- Fix OverflowNode configuration (#6027) Gerard Rovira
- lexical-react remove editorDEPRECATED that has been deprecated for two years (#6494) Bob Ippolito
- lexical Refactor RFC LexicalNode.afterCloneFrom to simplify clone implementation (#6505) Bob Ippolito
- lexicalselection Feature yield target to style patch fn (#6472) Divyansh Kumar
- lexical surface more error details in reconciler (#6511) Sherry
- lexical Bug Fix Fix decorator selection regression with short-circuiting (#6508) Bob Ippolito
- Fix splitText when detached (#6501) Gerard Rovira
- Flow add more HTMLDivElementDOMProps (#6500) Gerard Rovira
- lexical-playground Bug Fix Update tooltip for redo button with correct macOS shortcut (#6497) Bob Ippolito
- lexical Feature Add version identifier to LexicalEditor constructor (#6488) Bob Ippolito
- docs prevent automatic p tag wrapping (#6491) Devy
- Revert lexicalplayground fix block cursor show horizontal (#6490) Bob Ippolito
- When creating a new check list, set the checked value of the list item to false instead of undefined (#5978) Aman Harwara
- lexicalplayground fix block cursor show horizontal (#6486) keiseiTi
- lexical Bug Fix Merge pasted paragraph into empty quote (#6367) wnhlee
- lexical-table Bug Fix Enable observer updates on table elements attributes change (#6479) Evgeny Vorobyev
- v0.17.0 (#6487) Sherry
- v0.17.0 Lexical GitHub Actions Bot

## v0.17.0 (2024-07-31)

- LexicaCI run extended tests for safari in mac-os and chromefirefox in linuxwindows (#6466) Sahejkm
- lexical-table Bug Fix cannot delete content when a table inside selection (#6412) placeba
- LexicalCI Update canary e2e test os (#6465) Sahejkm
- CI tag flaky tests (#6462) Sherry
- lexical Bug Fix Allow getTopLevelElement to return a DecoratorNode (#6458) Bob Ippolito
- CI dont cancel other test runs if e2e flaky job fails (#6460) Sherry
- Flow add tags type to OnChange plugin (#6457) Gerard Rovira
- lexical-rich-text Bug Fix HeadingNode.insertNewAfter (#6435) Germn Jabloski
- lexical-react sync format in flow file (#6448) Sherry
- lexical Bug Fix getCachedTypeToNodeMap should handle a empty and writable EditorState (#6444) Bob Ippolito
- lexical lexical-selection Preserve paragraph styles between lines (#6437) Ivaylo Pavlov
- LexicalGallery Add tableplugin example to gallery (#6447) Sahejkm
- LexicalCI ignore running unitintegeritye2e tests on examples folder code (#6446) Sahejkm
- LexicalGallery Create Simple Tableplugin example (#6445) Sahejkm
- lexicalauto-link Fix auto link crash editor (#6433) Maksym Plavinskyi
- lexicallexical-selection Bug Fix Respect mode when patching text style (#6428) Adrian Busse
- lexical-historylexical-selectionlexical-react Fix #6409 TextNode change detection (#6420) Bob Ippolito
- lexical-playground Refactor run prettier to fix CI (#6436) Germn Jabloski
- fix(LexicalNode) fix inline decorator isSelected (#5948) Xuan
- lexical-playgroundTableCellResizer Bug Fix Register event handlers on root element (#6416) JBWereRuss
- lexical-react update flow typing for draggable block plugin (#6426) Sherry
- docs fix typo in editor.registerCommand() usage (#6429) Yangshun Tay
- fix(docs) correct typo in Lexical collaboration guide (#6421) Francois Polo
- Fix discrete nested updates (#6419) Gerard Rovira
- CI fix build failure on astro integration tests (#6414) wnhlee
- CI run flaky tests on firefox browsers (#6411) Sherry
- CI tag flaky tests (#6405) Sherry
- lexical-reactlexical-playground sync draggable block plugin to www (#6397) Sherry
- Fix transpile nodesOfType (#6408) Gerard Rovira
- Restore registerRootListener null call (#6403) Gerard Rovira
- Add ref to contenteditable (#6381) Gerard Rovira
- lexical Feature registerMutationListener should initialize its existing nodes (#6357) Bob Ippolito
- lexical Feature Implement Editor.read and EditorState.read with editor argument (#6347) Bob Ippolito
- lexical Bug Fix more accurate line break pasting (#6395) Sherry
- lexical-html Feature support pasting empty block nodes (#6392) Sherry
- lexical-playgroundlexical-table Bug Fix Fix Shift Down Arrow regression for table sequence. (#6393) Serey Roth
- Gallery Add option to filter plugins based on tags  (#6391) Sahejkm
- Fix clear rootElement on React (#6389) Gerard Rovira
- CI tag flaky tests (#6388) Sherry
- Prettier sort test attributes (#6384) Gerard Rovira
- Fix integrity test (#6385) Gerard Rovira
- LexicalGallery Convert files to follow typescript (#6383) Sahejkm
- lexicallexical-playground Bug Fix Create line break on paste of content type texthtml (#6376) Janna Wieneke
- examples Chore Use named export of LexicalErrorBoundary in the examples (#6378) Bob Ippolito
- LexicalGallery Add option to search examples in the gallery (#6379) Sahejkm
- lexical-playground Fix Table Hover Actions Noclick Bug (#6375) Ivaylo Pavlov
- Lexical Fix flow errors on syncing build to meta intern (#6373) Sahejkm
- rexical-react Bug Fix Headings inside collapsible sections are lost when Table of Contents is re-initialized (#6371) Katsia
- LexicalGallery Add description in the card, option to render preview card at run time if no image (#6372) Sahejkm
- Lexical Create initial Gallery View with Emoji Plugin Example (#6369) Sahejkm
- CI run e2e flaky tests in a separate job (#6365) Sherry
- Make placeholder accessible (#6171) Gerard Rovira
- lexical-playground Table Hover Action Buttons (#6355) Ivaylo Pavlov
- lexicallexical-table Chore Replace references to old GridSelection with TableSelection (#6366) Bob Ippolito
- lexical-markdown Feature Change Dont trim whitespaces on convertFromMarkdownString (#6360) Sherry
- v0.16.1 (#6363) Ivaylo Pavlov
- v0.16.1 Lexical GitHub Actions Bot

## v0.16.1 (2024-07-01)

- lexical-playgroundlexical-poll Bug Fix Fixes undefined context inside Poll add option (#6361) Roman Lyubimov
- (docs) Add existing history page to navigation (#6359) Oliver Lassen
- Lexical Fix broken sync due to deprecation of ReactDOMComet to ReactDOM (#6358) Sahejkm
- lexical-html Bug Fix Preserve text alignment of nested block elements, when converting HTML to Lexical Nodes (#6340) Zigopis Nikolaos
- Replace await with async in lexical-headlessREADME.md (#6343) Kibaek Kim
- Bug Fix Fix selection when hitting shiftarrowdown into a table. (#6274) Serey Roth
- Update feature request template (#6316) Sherry
- Add impact description to bug report issue template (#6317) Sherry
- lexical-reactlexical-dev-tools-core Bug Fix TreeView selection indicator (#6336) Ira Hopkinson
- lexical Bug Fix Export type EditorUpdateOptions (#6332) Bob Ippolito
- lexical-link Fix bug when cant remove link formatting from autolink (#6306) Maksym Plavinskyi
- lexical Bug Fix Make reconcileParagraphFormat respect editor readonly state (#6295) Aleksandr Lapukin
- LexicalGallery add option to add gallery content in Meta Intern only (#6321) Sahejkm
- Few missing exports that are useful (#6318) Piechota
- LexicalCI Fix issues in afterapproval workflow (#6307) Sahejkm
- LexicalMeta Add meta intern static docs config (#6302) Sahejkm
- lexical-playground Fix bug Insert an image inside another images caption (#6109) (#6230) Maksym Plavinskyi
- CI Only send flaky test notice once (#6298) Sherry
- LexicalUI Gallery Fix meta lexical website intern build errors (#6300) Sahejkm
- CI Comment to look up Flaky test tracker on e2e test failure (#6292) Sherry
- fix yjs collaboration plugin in react strict mode (#6271) Meron Ogbai
- lexicaldevtools Bug Fix Fixed issue when extension devtools panel gets out of sync with background script in Chrome  Edge (#6297) Vlad Fedosov
- lexicalauto-link Fix auto link node escapes on second . (#6146) Maksym Plavinskyi
- lexical-markdown Add test to keep code language (#6259) Vladimir Ivakin
- lexical-playgroundlexical-devtools Fix Add missing explicit devDependencies for vite config (#6291) Bob Ippolito
- LexicalMeta Add dependencies needed to setup lexical-website in m (#6293) Sahejkm
- Upgrade vite version to address vulnerabilities detected by the Open  (#6284) Sahejkm
- LexicalTables Follow up on #6267 handle multi column delete crash on forward selection at end of the table (#6279) Sahejkm
-  Feature Automated nightly releases (#6204) Bob Ippolito
- lexical-selection Fix lost autolink styling (#6275) Maksym Plavinskyi
- Lexical Fix #6221  delete multiple column table crash  (#6267) Sahejkm
- lexical-markdown Bug Fix standardise selection to move to start after markdown toggle  (#6220) Sherry
- lexical-playground CI fix flaky MaxLength emoji e2e test (#6257) Sherry
- LexicalCI Skip extended tests workflow run on multiple approvals (#6265) Sahejkm
- Revert lexical-react Bug Fix checklist cannot be toggled in sub-e (#6264) Gerard Rovira
- lexical-utils Fix mergeRegister should call cleanup functions in reverse order (#6260) Bob Ippolito
- Lexical Fix missing meta copyright headers in files  (#6258) Sahejkm
- docsexamples Update plain text and rich text examples (#6187) Maksym Plavinskyi
- lexical-eslint-plugin Fix Use cjs compatible export from built version (#6252) Bob Ippolito
- Lexical Skip newly added flaky Resize merged cells heightwidth tests for linuxcollabfirefox mode (#6250) Sahejkm
- lexical-playground CI standardise key press delay (#6246) Sherry
- v0.16.0 (#6248) Ivaylo Pavlov
- v0.16.0 Lexical GitHub Actions Bot

## v0.16.0 (2024-06-04)

- lexical-table Bug Fix Change exported table column width (#6243) Alex Reznik
- lexical-table CI Remerge PR 6200 Resizing table with merged cells (#6235) Sherry
- lexical-react Bug Fix checklist cannot be toggled in sub-editors (#6216) Alessio Gravili
- lexical-selection Bug Fix Selection is removed when changing style of 2 different nodes (#6223) Zigopis Nikolaos
- refactor refactored InlineImageNode - spans for correct HTML (#6214) Anthony Bouch
- lexical-playground CI fix flaky collab test (#6240) Sherry
- LexicalCI Fix approval workflow to ignore e2e tests run on labelled PRs again (#6239) Sahejkm
- LexicalCI Add more ism in e2e tests to decrease overall run time (#6237) Sahejkm
-  Fix size-limit report for esm modules (#6234) Bob Ippolito
- Lexical  run tests on approval if there is no extended-tests label manually added (#6198) Sahejkm
- Fix programmatic clipboard copy on non-editable (#6232) Gerard Rovira
- Revert PR 1st causing some new added tests fail in collab mode and webkit mode (#6224) Sahejkm
-  Fix Resolve Windows regression caused by upgrading glob (#6227) Bob Ippolito
- LexicalSize-Checks Measure both cjsesm builds for regression checks (#6219) Sahejkm
- Refactor import paths in LexicalEditorState (#6178) vuki365
- lexical-website Documentation Update Validate stackblitz URLs in documentation (#6215) Bob Ippolito
- lexical-playgroundlexical-table Bug Fix Resizing table with merged cells (#6200) Alex Reznik
- lexical-devtools Documentation Update Added link to the Mac App Store (#6218) Vlad Fedosov
- lexical-devtools Chore Safari App Store review fixes (#6213) Vlad Fedosov
- LexicalCI Add more packages for size limit regressions check (#6209) Sahejkm
- lexical-list Refactor remove unnecessary type casting (#6203) Sherry
- lexical-reactlexical-dev-tools-core Feature Allow TreeView custom print output (#6180) Ira Hopkinson
- lexical-list Bug fix support pasting github checklist  (#6195) Sherry
- lexical-code Refactor remove unnecessary type casting (#6202) Sherry
- Remove noisy running time signal mentioned in #6137 (#6208) Sahejkm
- lexical-listlexical-playground Bug fix support pasting google doc checklist (#6191) Sherry
- LexicalTextNode Refactor remove unnecessary type casting (#6201) Sherry
- lexical-devtools Feature Improved usage and maintenance documentation (#6186) Vlad Fedosov
- lexical Bug Fix mutation listener set for original node should work with the replaced node (#6189) Vlad Fedosov
- Collapsible as div (#6179) Gerard Rovira
- Update CODEOWNERS (#6192) Sahejkm
- lexical-playground Chore add test for pasting over mentions (#6024) Sherry
- Remove emojis from emoticons plugins (#6188) Gerard Rovira
- Revert lexical-plaintext Feature add escape key handler (#6185) Vlad Fedosov
- lexical Bug Fix delete line for selections ending with elements (#6160) Vitali Kozlov
- lexical-dev-tools-core Feature Index tree view cmds (#6182) Sherry
- Lexical use lexical bot for adding label (#6183) Sahejkm
- Lexical Move more tests related to Copy Paste from e2e to unit (#6181) Sahejkm
- Fixed Uncommented Code in Getting Started with React Docs (#6172) Sangram Bahadur
- docs explain installing browsers for e2e tests (#6163) Georgii Dolzhykov
- CI fix status badge (#6170) Sherry
- lexicaldevtools Feature Added full Safari support (#6105) Vlad Fedosov
- lexical-react Bug Fix Use automatic jsx runtime with reactjsx-runtime - react alias in www (#6143) Bob Ippolito
- Lexical Feature Merging PR closes auto-linked issue (#6124) wnhlee
- Lexical Attempt to fix after approval workflow (#6153) Sahejkm
- lexical-markdown Bug Fix add missing shouldPreserveNewLines to markdown flow (#6165) Sherry
- lexical-selection Bug Fix    Fixes text formatting with segmented and token nodes #6059 (#6062) David Lacroix
- lexical-react Feature React 19 unit tests (#6048) Bob Ippolito
- Add tbody and thead tags to TableObserver (#6139) Piechota
- Bug Fix Insert paragraph at tables edge inside a collapsible (#6159) Serey Roth
- Deprecate unused methods on ElementNode (#5782) Georgii Dolzhykov
- Lexical add null check for key undefined before calling toLowerCase function (#6154) Sahejkm
- lexical-playgroundimage-node Bug Fix Load image error UI (#6111) Maksym Plavinskyi
- Lexical Fix meta sync build failing due to recent changes in LexicalErrorBoundary.tsx (#6140) Sahejkm
- Remove legacy-events from mac  linux e2e matrix (#6135) Nicolas Gallagher
- Bug Fix Add check for DecoratorNode for horizontal table navigation. (#6129) Serey Roth
- Fix the label-on-approval workflow (#6136) Nicolas Gallagher
- Lexical Use classic mode for jsx runtime for meta build (#6134) Sahejkm
- Lexical Fix size limit workflow git hub action bot not able to create comment for PRs from fork (#6130) Sahejkm
- fix(lexical) #6132 react build size regression from #6088 (#6133) Vlad Fedosov
- Lexical Add flow for eslint (#6127) Sahejkm
- Lexical Replace code with key to check KeyboardEvents (#6110) Sahejkm
- lexical-markdownlexical-playground Feature Option to include blanklines in markdown render (#6020) Sherry
- lexical-playgroundlexical-reactlexical Feature Theme class added to horizontal rule node (#6090) Dalton
- lexical-react Breaking change Deprecate public default exports (#6088) Bob Ippolito
- Fix Bug - 6000 Changing the font size when inputting does not take  (#6102) pixelbyaj
- Lexical Add label to run e2e tests on approve (#6120) Sahejkm
- lexical-devtools Feature Reflect picker state on inspector button ui (#6077) wnhlee
- Lexical Move some codeblock tests from e2e to unit (#6094) Sahejkm
- Lexical #6097 run extended tests on mergegroup event (#6100) Sahejkm
- fix(lexicaldevtools) Reduce requested permissions as we dont use them atm (#6099) Vlad Fedosov
- fix(lexicalplayground) Emoji menu item not getting targeted styles (#6055) Dalton
- Only run CI e2e tests on approved PRs (#6080) Nicolas Gallagher
- LexicalTable Formatting Copy Paste Move test from e2e to unit as followup on #5855  (#6093) Sahejkm
- lexicalTextNode Feature Add test for #6087 (#6091) wnhlee
- lexical-playground Feature Center TableCellReizer drag zones over the edge of the cell (#6071) apella
- lexical Feature error checking for node key re-use with type mismatch in DEV (#6014) Bob Ippolito
- lexical-playgroundfile Feature Playground link sharing (#6028) Bob Ippolito
- lexicalTextNode Feature improve supporting multiple format on importDOM of TextNode (#6087) wnhlee
- v0.15.0 (#6084) Ivaylo Pavlov
- v0.15.0 Lexical GitHub Actions Bot

## v0.15.0 (2024-05-11)

- feat(examplesreact-rich-collab) Added collaboration focused example (#6043) Vlad Fedosov
- build Refactor move error-codes generation to existing babel plugin (#6005) Bob Ippolito
-  Chore Fix all new lint warnings, plus manual exports clean-up (#5979) Bob Ippolito
- lexical-yjs Bug fix Fix cursor position after undo in collab mode (#6070) Katsiaryna
- lexical-text Bug Fix for handling multiple matches on hashtags (#6056) wnhlee
- Fix #6051 Deprecate keycode to code (#6054) Sahejkm
- Revert importDOM changes from #5951 (#6060) Shubhanker Srivastava
- LeixcalHashtag  Fix prevSibling not getting updated after replacement of match as followup #6053 (#6067) Sahejkm
- lexical-react Fix autolink styles on creation (#6069) Shubhanker Srivastava
- Lexical Update outdated flow file for LexicalMarkdown (#6057) Sahejkm
- Revert #6053 first till proper fix is shipped in #6056 (#6058) Sahejkm
- lexical-tablelexical-playground Bug Fix Table selection stuck  (#6049) Alex Reznik
- fix(lexicaltext) for handling hashtag following multiple invalid matches (#6053) wnhlee
- fix(lexicaldevtools) Fixed NPM buildzip command for Chrome and added builddev steps for Safari (#6052) Vlad Fedosov
- Fix #5703 Infinite loop on hashtag transform (#6045) Sahejkm
- tables Fix font size update in table selection (#6046) Shubhanker Srivastava
- feat(lexicalplaintext) Add escape key handler (#5991) Jeffrey Lu
- Add flow declarations in LexicalDevtoolsCore.js.flow (#6037) Sahejkm
- build Bug Fix ensure unique artifact name for e2e tests (#6035) Bob Ippolito
- Dev warning for failed DOM selection (#6033) Gerard Rovira
- CharacterLimit prefer replace over insertBefore (#6032) Gerard Rovira
- feat(lexicaleslint-plugin) new package with eslint rules for lexical (#5908) Bob Ippolito
- CI Refactor clean up github workflows for cache correctness (#6029) Bob Ippolito
- playground Bug Fix change default dev port to 3000 (#6026) Bob Ippolito
- build Chore Upgrade rollup and vite to latest versions (#6018) Bob Ippolito
- lexical-utils ci fix typing to fix integrity test (#6019) Sherry
- lexical-html Feature Support copy pasting block and inline nodes properly (#5857) Sherry
- chore allow tsc to typecheck tests, fix type issues in those tests (#5982) Bob Ippolito
- lexical-website Bug Fix add allow-popups-to-escape-sandbox to iframe sandbox flags (#5988) Bob Ippolito
- lexicalwebsite Documentation Added FAQ page around Lexical collaborative mode (#5993) Vlad Fedosov
- Fix #5976 Passing an empty ParagraphNode to dfs incorrectly returns content from subsequent paragraphs (#5977) matsuyama-k1
- fix(build) clean up of build-www rewriteImports (follow-up to #5995) (#5999) Bob Ippolito
- Root element count invariant  test (#6003) Gerard Rovira
- Fix add root element count (#6002) Gerard Rovira
- Fix table of contents for headings in tables and collapsible sections (#5946) Katsiaryna
- add flow for devtools (#5998) Acy Watson
- add flow annotations (#5997) Acy Watson
- fix(build) fix build-www rewriteImports to always rewrite flow modules (#5995) Bob Ippolito
- TreeView Minor enhancement Add option to obfuscate text in the TreeView plugin (#5990) Sahejkm
- fix(lexicalplayground) We now skip auto-scrolling on table resize (#5986) Katsiaryna
- Fix #5738 wrong selection on mouse click (#5969) Sahejkm
- refactor cleanup unused react imports in tests files (#5983) Sherry
- Documentation add PR template (#5851) Sherry
- fix(lexicaldevtools) Fixed publish pipeline (#5973) Vlad Fedosov
- fix(lexicaldevtools) Fixed permissions for Edge and improved devtools tab layout (#5972) Vlad Fedosov
- fix(lexicalreactLexicalMenu) Fix check for menu cannot fit on top (#5743) Jingkang Zhang
- feat(lexicalwebsite) Packages documentation automatic generation (#5965) Bob Ippolito
- Fixed the issue of playground crashing when the selected node contain (#5960) Tengfei
- fix use runner.arch in cache keys for github workflows (#5971) Bob Ippolito
- Refactor build scripts and npm package process (#5876) Bob Ippolito
- Refactor table resizer rendering logic (#5957) Alex Reznik
- Fix TableCell child nodes on paste (#5951) Shubhanker Srivastava
- Fix insertText with element selection (#5959) Gerard Rovira
- Revert Revert Fix #5720 update the resolvedOffset correctly on imag   e selection and drag (#5952) (#5955) Gerard Rovira
- Fix failing insertNodes when selection is null (#5956) Gerard Rovira
- Fix insertText outdated selection after node replacement (#5954) Gerard Rovira
- Revert Fix #5720 update the resolvedOffset correctly on image selection and drag (#5952) John Flockton
- Autocomplete Move styling to theme (#5944) Ajay Prakash PP
- fix(lexicaldevtools) Fix of the edge cases with restricted pages in EdgeFF (#5945) Vlad Fedosov
- playground Collapsible Section Fixes (#5935) Ivaylo Pavlov
- fix(lexicalmarkdown) markdown import code block with prefix (#5780) Samuel Richard Magny
- add flow types for LexicalEditorRefPlugin (#5939) Acy Watson
- chore(lexicalhistory) Remove redundant register call (#5932) wnhlee
- fix(lexicaldevtools) Misc fixes before first public release (#5942) Vlad Fedosov
- feat(lexicaldevtools) Added interactive editor picker (#5926) Vlad Fedosov
- Preserve selection in tables with open typeahead menu (#5820) Serey Roth
- Fix selecting table selects an image after (#5917) Katsiaryna
- Add support for PowerShell Syntax Highlighting (#5909) Hansel
- fix build-release regression introduced in #5920 (#5936) Bob Ippolito
- Maintain text decoration styles on paste (#5938) Shubhanker Srivastava
- Fix bug with block decorator nodes erroring on indent (#5923) John Flockton
- feat(lexicaldevtools) Added styling to devtools panel (#5925) (#5929) Vlad Fedosov
-  docs generate packages sidebar from filesystem  group lexicalreact (#5931) Bob Ippolito
- fix(lexicalutils) fix #5918 by re-exporting shared constants with explicit types (#5920) Bob Ippolito
- feat(lexicaldevtools) Publish pipeline added (#5924) Vlad Fedosov
- Add setTimeout for mousemove handler (#5919) Alex Reznik
- feat(lexicaldevtools) Added Edge support (#5915) Vlad Fedosov
- fix(lexical) Fix inserting text from Grammarly when full node is selected with forward selection (#5856) Ruslan Piliuta
- Minor refactor on ListMaxIndentLevelPlugin (#5886) wnhlee
- Add  prefix to updateToolbar on react-rich example (#5887) wnhlee
- Fix copying html table with unequal number of cells in a row (#5824) Katsiaryna
- v0.14.5 (#5907) Acy Watson
- v0.14.5 Lexical GitHub Actions Bot

## v0.14.5 (2024-04-16)

- update lock file (#5904) Acy Watson
- fix(lexicalreact) lexicalreact 0.14.4 brings in lexicaldevtools-core dependency without declaring it (#5902) Vlad Fedosov
- v0.14.4 (#5900) Acy Watson
- v0.14.4 Lexical GitHub Actions Bot

## v0.14.4 (2024-04-16)

- chore(lexicalplayground) Remove unnecessary type assertions from useReport.ts (#5884) wnhlee
- fix(lexical) avoid implicit any type by explicitly setting variable type (#5889) Xuan
- fix(lexical-reactLexicalClearEditorPlugin) Fix #3456 stale selection state after clear format (#5896) Sahejkm
- feat(lexicaldevtools) Extracted storemessaging implementation to the separate packages (#5894) Vlad Fedosov
- Remove a special case in table deleteTextHandler (#5891) Alex Reznik
- Bump publish scripts to v4 (#5817) Ivaylo Pavlov
- docs Fix broken style for node overrides example on docs (#5890) wnhlee
- chore Fix nested typo in README (#5892) Zach Heckert
- docs fix typedoc links and add missing packages (#5850) Bob Ippolito
- feat use devprod conditions instead of webpack in exports (#5858) Bob Ippolito
- fix(playground) wrong logic for FloatingLinkEditorPlugin bad node (#5814) Aron Griffis
- fix #4468 Preserv elemement text align format on new paragraph creation (#5878) Sahejkm
- fix test failing after rebase on bug fix for multiple text nodes styles in a cell node (#5872) Sahejkm
- Fix #5663 styling from td not persisted on copy paste (#5855) Sahejkm
- Replace async arrow with function (#5870) Gerard Rovira
- TextNode support font-weight bold (#5852) Gerard Rovira
- Add missing rewrite of utils import (#5866) John Flockton
- Revert Revert feat(lexicaldevtools) Added TreeView rendering instead of a simple textarea (#5864) John Flockton
- Revert feat(lexicaldevtools) Added TreeView rendering instead of a simple textarea (#5861) John Flockton
- Fix bug with typeahead positioning (#5859) John Flockton
- feat(lexicaldevtools) Added TreeView rendering instead of a simple textarea (#5830) Vlad Fedosov
- fix Clear Formatting (#5849) Manuel Ojeda
- Fix issue with removeing selectionchange correctly (#5848) John Flockton
- Fix #5620 Persist format at paragraph level for new line (#5822) Sahejkm
- Use updated docRoot count in removeRootElementEvents (#5847) John Flockton
- chore upgrade to docusaurus 3 (#5838) Bob Ippolito
- Use unnamed ESM imports for Prism modules (#5828) John Flockton
- fix webpack needs its own export condition (#5833) Bob Ippolito
-  Add missing flow type parameters for insertNewAfter (#5832) Sahejkm
- feat export IS and CAN environment constants from lexicalutils (#5831) Bob Ippolito
- Fix failing WWW build (#5826) John Flockton
- v0.14.3 (#5816) Ivaylo Pavlov
- v0.14.3 Lexical GitHub Actions Bot

## v0.14.3 (2024-04-03)

- fix removed overwrite of copyright (#5811) Sven ani
- remove duplicate list merging (#5810) Sherry
- fix Table selection stuck (#5807) Alex Reznik
- #4618 combine list if next sibling is list node (#5803) Sherry
- docs clarify readupdate language in intro, readme  editor state (#5809) Bob Ippolito
- chore Removed invalid GH action config (#5808) Vlad Fedosov
- feat(lexicaldevtools) Added basic extension scaffolding (#5747) Vlad Fedosov
- Improve table selection and navigation (#5767) Serey Roth
- Fix typo in docs (#5805) John Flockton
- fix avoid auto-embed menu overflowing off right side of page (#5804) wangqi
- Fix #5543 insertText() was inserting Text as child of table node instead of root before tablerow resulting in table node not getting deleted (#5799) Sahejkm
- Editable immediately when adding link from Floating toolbar (#5801) Ivaylo Pavlov
- Quick fix for #5754 Numbered list does not increment in ImageNode caption #5754 (#5798) Sherry
- Node fork modules  moduleResolution bundler (#5774) Bob Ippolito
- Node-aware Context Menu Items (#5791) Ivaylo Pavlov
- Fix #5720 update the resolvedOffset correctly on image selection and drag (#5795) Sahejkm
- fix Address more flaky collab tests (#5788) Bob Ippolito
- fix Update iframes to prevent focus stealing (#5784) Bob Ippolito
- fix restore playground esm build (#5781) Bob Ippolito
- fix Double input of text when composing at TextNode boundaries (#5762) matsuyama-k1
- lexicalplayground Moved Vite config to TS and removed code duplication (#5744) Vlad Fedosov
- Fix selection started from inside of the table (#5766) Alex Reznik
- Respect CSS zoom (#5772) Ebad
- Revert fixed #5233 firefox related issue for backspace deletion  wh (#5776) Gerard Rovira
- Fix clear formatting in table (#5765) Alex Reznik
- Generate default entry in package.json exports last  use .mjs for esm modules (#5737) Bob Ippolito
- Update build script to exclude WWW from ESM modules (#5753) John Flockton
- chore(lexicaltext) Split into several files for better readability and to simplify further expansion (#5718) Vlad Fedosov
- fixed #5233 firefox related issue for backspace deletion  where focus offset is of type element instead of text (#5734) Sahejkm
- Update the publish script channel (#5736) Ivaylo Pavlov
- v0.14.2 (#5735) Ivaylo Pavlov
- v0.14.2 Lexical GitHub Actions Bot

## v0.14.2 (2024-03-18)

- Fix order of exports in lexical-react (#5732) Brian Birtles
- Clean up CHANGELOG (#5730) Ivaylo Pavlov
- v0.14.1 (#5729) Ivaylo Pavlov
- v0.14.1 Lexical GitHub Actions Bot

## v0.14.1 (2024-03-18)

- ESM build (#5618) Bob Ippolito
- Fix height and width parsing in ImportDOM for ExcalidrawNode (#5721) Ivaylo Pavlov
- ImportDOM and ExportDOM for LayoutContainerNode (#5722) Ivaylo Pavlov
- Fix dont call importDOM methods more than once (#5726) Georgii Dolzhykov
- Add test for multiple leading # characters in a hashtag (#5723) wnhlee
- Fix to count tabs as list indentation on importing markdown (#5706) wnhlee
- Update CharacterLimitPlugin to support custom renderer (#5715) wnhlee
- docs Added links to API docs for respective packages (#5719) Vlad Fedosov
- docs Creating a Plugin page  example (#5717) Vlad Fedosov
- Add code snippets for ClearEditorPlugin and MarkdownShortcutPlugin (#5711) Nick
- Send click event in read-only editor (#5714) Ivaylo Pavlov
- Fix deletion issues when using Chromium Android (#5644) Aman Harwara
- Export table row height in JSON (#5696) Ivaylo Pavlov
- Fix Bulleting a Node Selection (#5699) Ivaylo Pavlov
- fix  Typo in the collaboration nodes (#5702) Pranav Bakre
- Fix endless renders with editorRef callback (#5701) wnhlee
- style fix broken eslint check of #5625 (#5694) yf-yang
- Fix forward word deletion destructing element nodes (#5625) Ivaylo Pavlov
- fix(tables) Add missing paragraph node when copying empty cells from external resources (#5670) Simon Pasquereau
- chore(docs) Changed stackblitz.com links to point at this repo (#5685) Vlad Fedosov
- docs Added conceptual view of the Lexical Core Design (#5677) Vlad Fedosov
- Add support for grid selection in text alignment. (#5652) Serey Roth
- docs Added reasoning on why State is necessary (#5678) Vlad Fedosov
- docs Improved Getting Started with React guide (#5676) Vlad Fedosov
- docs add a tip about discrete state update (#5664) Micha Dzienisiewicz
- fix Fix E2E tests in Safari (Webkit) (#5672) Vlad Fedosov
- Configure ESLint enable curly rule, fix on save (#5666) Georgii Dolzhykov
- docs Interactive Vanilla JS example (#5668) Vlad Fedosov
- support multiple windows (#5070) Rob Figueiredo
- docs Added visualization of the Lexical modular architecture (#5667) Vlad Fedosov
- Refactor simplify getFirstDescendant and getLastDescendant (#5665) Georgii Dolzhykov
- Unbullet one list item not the whole list (#5621) Ivaylo Pavlov
- Preserve bullet item indent on newline (#5578) Ivaylo Pavlov
- fix unify class name splittingfiltering with normalizeClassNames (#5649) Bob Ippolito
- Move to native UUID (#5622) Ivaylo Pavlov
- Escape Layout Plugin (#5626) Ivaylo Pavlov
- 0.14 Remove unused canExtractContents (#5628) Ivaylo Pavlov
- Revert Fix hashtag regex blocking transform to heading (#5636) Acy Watson
- Fix hashtag regex blocking transform to heading (#5376) wnhlee
- Fix shiftarrow down selection for tables in sequence. (#5617) Serey Roth
- Revert Fixed position for lexical menu (#5602) (#5614) Gerard Rovira
- fix disable markdown shortcuts for collaboration (#5591) junhsss
- fix Improve performance of updateChildrenListItemValue (#5590) Bob Ippolito
- Fixed position for lexical menu (#5602) Ebad
- Bug Right Align in Toolbar for RTL direction shows Left Align Icon (#5561) Muhammad Fahad
- fix hide Firefoxs text size buttons (#5588) Martin
- IME Input via CDP with latest Playwright (#5584) Ivaylo Pavlov
- Fix list selection when first node followed by an element node (#5583) Ivaylo Pavlov
- fix update docs example (#5586) James Pulec
- Fix Double Deletion on Backspace (#5580) Ivaylo Pavlov
- Fix Poll Node (#5579) Ivaylo Pavlov
- Fix computeTableMap flow (#5574) Gerard Rovira
- Update react documentation (#5568) Pavel Shermayster
- Edit Link modal fix (#5551) Harry Sanders
- Add lexicalhtml to docs (#5557) wnhlee
- Prevent file img conversion (#5563) Gerard Rovira
- Fix add class to elements exported from CodeNode (#5558) wnhlee
- v0.13.1 (#5556) Gerard Rovira
- Fix Flow getCharacterOffsets (#5555) Gerard Rovira
- v0.13.1 Lexical GitHub Actions Bot

## v0.13.1 (2024-01-27)

- Update InlineImageNode.tsx (#5552) lvvl
- docs correct react plugin name (#5554) sj
- Check global.window on DOM availability check (#5547) wnhlee
- Update CODEOWNERS (#5550) Gerard Rovira
- feat Expose getActiveEditor and getActiveEditorState (#5409) yf-yang
- Floating link editor for AutoLinkNode and conversion to LinkNode once modified. (#5536) Harry Sanders
- Add rowcolumn with correct header styles (#5546) Shubhanker Srivastava
- v0.13.0 (#5540) Gerard Rovira
- Add missing flow types (#5542) Gerard Rovira
- v0.13.0 Lexical GitHub Actions Bot

## v0.13.0 (2024-01-24)

- Rename LexicalTableSelection to LexicalTableObserver (#5533) Gerard Rovira
- Move Grid to lexicaltable (#5532) Gerard Rovira
- Remove Grid Nodes (#5531) Gerard Rovira
- Move Grid to lexicaltable (#5528) Gerard Rovira
- Fix and extend README.md documentation links (#5526) Leo
- Combined selection format to ignore empty text nodes (#5521) Gerard Rovira
- Clean up the never implemented Table menu in Toolbar (#5523) Ivaylo Pavlov
- Fixed the toolbar style activation state is incorrect in certain cases (#5126) Warren19
- Fix inserting redundant paragraph on enter in MarkNode (#5418) Drago Strinu
- Bump Node in tests to 18.18.0 (#5513) Ivaylo Pavlov
- Fix AutoLinkPlugin triggers endless transforms (#5404) wnhlee
- Allow setting className for checklist in theme (#5445) Aman Harwara
- fix set button typebutton in TableActionMenuPlugin (#5510) Anthony Bouch
- PR-5 Remove references of PointSelection (#5334) Illia Olenchenko
- Fix CI (#5511) Gerard Rovira
- Fix inserting link open editor in edit mode (#5458) wnhlee
- docs(serialization) add node helpers to ExtendedTextNode example (#5442) Can Rau
- Fix exportTextFormat to keep dollar sign (#5379) wnhlee
- Use correct prop type for children in LexicalComposer (#5503) Paul
- Fix DecoratorNodes being treated as block elements (#5371) Steve Larson
- Replace font size dropdown with font size entry component (#5451) Shubhanker Srivastava
- Adding ability to mount LexicalMenus to arbitrary divs (#5481) Ebad
- Fix escape down for collapsible section when collapsed (#5485) Ivaylo Pavlov
- Fix columns layout update command (#5484) Ivaylo Pavlov
- Fix small issue with DecoratorNode type guards (#5478) John Flockton
- Fix multiline conversion to codeblock (#5472) Shubhanker Srivastava
- Remove depecated usage of checks from Flow types (#5477) John Flockton
- Update Flow version (#5471) John Flockton
- Minor refactoring in LexicalLineBreakNode (#5455) Georgii Dolzhykov
- Minor fix for release script (#5464) Acy Watson
- v0.12.6 (#5463) Acy Watson
- v0.12.6 Lexical GitHub Actions Bot

## v0.12.6 (2024-01-08)

- Fix floating link editor on inline image caption (#5460) wnhlee
- Revert Inserting hyperlink through toolbar doesnt open floating editor in edit mode (#5456) Acy Watson
- Fix TextNode#createDOM types allow editor parameter in subclasses (#5425) Georgii Dolzhykov
- docs fix outdated importDOM types in docs (#5431) Georgii Dolzhykov
- Bug Editing a link and changing selection shows wrong link value (#5352) Syed Umar Anis
- fix Reset compositionKey when backspacing a selection on Android where anchor and focus keys are different (#5389) Aman Harwara
- Bug Fix added a fix for discarding multiple color picker entries on drag (#5335) Bhavya Karia
- Remove duplicated test codes (#5429) wnhlee
- Inserting hyperlink through toolbar doesnt open floating editor in edit mode (#5372) Syed Umar Anis
- fix adding missing argument for sliceSelectedTextContent (#5380) Nadine Nguyen
- Fixed a small typo (#5427) frankdiw
- Fix insertNodes when inserting into inline elements (#5394) Brian Birtles
- Add link to state update blog (#5423) Acy Watson
- canInsertTextAfter exception for composition (#5378) Gerard Rovira
- Fix insert image to new inserted table row in playground report error (#5417) frankdiw
-  Refactored findNearestListItemNode using findMatchingParent (#5419) Ajay Prakash PP
- docs correct custom node examples (#5407) Naseem Ali
- Fixed the error when CollapsibleTitleNode type enter key (#5416) frankdiw
- dropdown text visibility problem fixed for medium and smaller screens (#5382) Recep ifti
- Fix convertFromMarkdownString breakdown due to no parent (#5393) wnhlee
- Fix bug on window.event conflict (#5391) Henry Boisgibault
- Fix typo on test title (#5399) wnhlee
- fix typo Contaner - Container (#5410) Philippe de Reynal
- fix logical error in description of insertBefore parameter (#5400) spirobel
- Featureexcalidraw resize (#5383) Recep ifti
- Flow fix RangeSelection extends (#5377) Gerard Rovira
- Fixed for #5162, The beginning of a TextNode with canInsertTextBefore false in  (#5363) matsuyama-k1
- PR 4 remove GridSelection from lexical core (#5293) Illia Olenchenko
- PR 3 Removed edge-cases of GridSelection (#5291) Illia Olenchenko
- Clear link using key shortcut bug (#5354) Syed Umar Anis
- refactor(playground) kill ts-ignore (#5342) Aron Griffis
- Automatic release on merge (#5347) Acy Watson
- Improve TypeScript types by removing k string any from LexicalNode (#5223) Bob Ippolito
- Support other formats in Collapsible Title (#5328) Ivaylo Pavlov
- docs added exportJSON function to the ExtendedTextNode plugin code (#5338) 
- v0.12.5 (#5343) Acy Watson
- Fix path alias typo (#5340) wnhlee
- v0.12.5 Lexical GitHub Actions Bot

## v0.12.5 (2023-12-06)

- Make subscript and superscript text formats mutually exclusive (#5317) Gry Ogam
- PR 2 5276 PointSelection instead of GridRangeSelections (#5281) Illia Olenchenko
- keep selection style when clicking empty editor (#5292) kyoyoung keum
- Fix insertNodes bugs (#5325) GermanJablo
- PR 1 Swap instance selection for BaseSelection in most cases (#5280) Illia Olenchenko
- selectEndstart as a method of LexicalNode instead of ElementNode (#5205) GermanJablo
- Make insertRangeAfter private (#5323) Gerard Rovira
- Improvements in insertNodes (#5201) GermanJablo
- Export CommandListener Flow (#5315) Gerard Rovira
- Add 2 missing flow exports (#5314) Gerard Rovira
- URL sanitization ClickableLinkPlugin (#5302) Yeison Daza
- fix backspace in Android not deleting first character (#5282) Kiran Dash
- docs improve DecoratorNode docs (#5284) Miroslav Petrov
- Fixing nested collapsible section chevron (#5300) Ebad
- Support HTML export overrides from config for nested editors. (#5267) Acy Watson
- Revert Fix Autolink plugin URL recognition failures (#5275) (#5295) Acy Watson
- Fix Autolink plugin URL recognition failures (#5275) Chinmay Disale
- Move to new Excalidraw APIs for 0.17 update (#5277) Ivaylo Pavlov
- Fix Resolve Cannot read properties of undefined (reading trim) issue in getSelectionStyleValueForProperty (#5271) Yeison Daza
- Fix The number in a numbered list gets duplicated (#5253) trinhvinhtruong96
- Fix Apply background color to multiple selected cells (#5258) Joo Hee Paige Kim
- packagelock (#5247) Gerard Rovira
- v0.12.4 (#5246) Gerard Rovira
- v0.12.4 Lexical GitHub Actions Bot

## v0.12.4 (2023-11-17)

- Fix @lexical/utils import (#5245) Gerard Rovira
- v0.12.3 (#5244) Acy Watson

## v0.12.3 (2023-11-17)

- Its a journey (#5242) Acy Watson
- Fixed column header on merged cells (#5230) Illia Olenchenko
- Remove codeowners to prevent unnecessary pings (#5236) John Flockton
- Fixed delete removing link node text when on linebreak (#5146) Steve Larson
- Fix row deletion if previous row is empty (#5231) Illia Olenchenko
- Remove unnecessary link from README.md (#5232) John Flockton
- chore(deps-dev) bump tough-cookie from 4.1.2 to 4.1.3 (#5134) dependabotbot
- chore(deps) bump sidewayformula from 3.0.0 to 3.0.1 (#5132) dependabotbot
- chore(deps-dev) bump semver from 5.7.1 to 5.7.2 (#5131) dependabotbot
- chore(deps) bump postcss from 8.4.27 to 8.4.31 (#5130) dependabotbot
- chore(deps) bump http-cache-semantics from 4.1.0 to 4.1.1 (#5129) dependabotbot
- chore(deps-dev) bump vite from 2.9.13 to 2.9.16 (#5133) dependabotbot
- Fixes grid selection to be aware of nested tables (#5166) Illia Olenchenko
- Bug Align list item do not change the export DOM (#5160) trinhvinhtruong96
- Fix iconRTL for center alignment (#5227) Ivaylo Pavlov
- refactor(playground) clean up settings (#5225) Aron Griffis
- fix Make autolinks working for formatted text (#5214) Konstantin Kovalev
- Fix touple typo to make it correctly tuple (#5229) Julian French
- Fix lexical-link typo srelrel (#5221) Bob Ippolito
- Fix alignment for links in Toolbar (#5209) Tahir Shakir
- Update Modal.tsx (#5203) Bradley Dirheimer
- fix Heading.insertNewAfter (#5198) GermanJablo
- Link title is correctly applied through the command (#5191) Petyo Ivanov
- Improved LexicalMenu positioning relative to text (#5187) Steve Larson
- fixed issue 5181 where link address is not shown if comment is set in (#5188) Tong Xi
- Fix at() transpilation (#5180) Gerard Rovira
- Fix insertNodes when anchor point is blank TextNode (#5179) Gerard Rovira
- Add playwright-report to gitignore (#5173) GermanJablo
- Fix insertNodes after selection swap (#5175) Gerard Rovira
- Range utils (#5153) Gerard Rovira
- Fix insertNodes and insertParagraph (#5002) GermanJablo
- Add Optional Chaining to isNodePre Method (#5157) Nick J Moss
- Table resize handle getting stuck fix (#5169) Alex Reznik
- Updated package-lock.json versions with npm audit fix. (#5125) Matthew Hutter
- Fix formatting selected table cells (#5168) Tahir Shakir
- Update index.tsx (#5165) Bradley Dirheimer
- Add commandPriority option to LexicalMenu and dependent components (#5123) huw
- chore(deps) bump babeltraverse from 7.18.6 to 7.23.2 (#5155) dependabotbot
- Updated insertTableColumn with batching (#5145) Illia Olenchenko
- Add Columns Layout to Typeahead menu (#5136) Ivaylo Pavlov
- TableResizer cell calculation based on cellspans (#5141) Illia Olenchenko
- Update anchor selection if split by patching style (#5087) Ruslan Piliuta
- chore(deps) bump excalidrawexcalidraw from 0.14.2 to 0.15.3 (#5135) dependabotbot
- Consolidate docs across the repo (#5121) Ivaylo Pavlov
- Fix right click select images (#5056) Ben Carleton
- fix fix android backspace bug (#5077) Cristopher Solis
- fix(lexical-rich-text) correct comment typo (#5116) Xuan
- docs fix typo in decorators.md (#5113) Can Rau
- Fix insertNodes insert position at start of inline ElementNode (#5110) Gerard Rovira
- Revert Fix transferStartingElementPointToTextPoint() #4756  (#5094) John Flockton
- chore add typedefs for collab nodes and remove unused members (#5071) VelociRaptor
- Fix tab replacement composition crash (#5066) Gerard Rovira
- Fix getting style via getSelectionStyleValueForProperty when selection is collapsed (#5082) Ruslan Piliuta
- Set up GA4 for website (#5078) Paul OShannessy
- chore fix typo (#5074) Alessio Gravili
- Fix integrity (#5068) Gerard Rovira
- fix(playground-text-format-toolbar) dont hide toolbar if current node is a paragraph (#4850) Mathieu Mtral
- Fix ToolbarPlugin paste error with start, end format (#5019) Hansu Kim
- Fixfloating formatter #5021 (#5041) Shubham Jadhav
- fix  Add column shortcut gets hidden when mouse leave the table #4857 (#5058) Sathish
- Allow LexicalTypeaheadMenuPlugin to work when inside an iframe (#5044) Lester Tay
- MaxLength handle empty ElementNode (#5029) Gerard Rovira
- Playground embed twitter support x.com (#5060) su
- Port List e2e test to unit tests (#5030) Acy Watson
- Playground refactor component picker plugin (#4836) Georgii Dolzhykov
- Transpile optional catch binding (#5048) Gerard Rovira
- Nit Floating toolbar (#5038) Gerard Rovira
- feat LexicalClickableLinkPlugin should support ctrl click mode #4565 (#4839) Sathish
- fix(Playground) CMD K improvements (#5013) Rajat
- chore fix typo in lexical-utils docs (#5022) Bruno Bonamin
- Update setFloatingElemPositionForLinkEditor.ts (#5028) Bradley Dirheimer
- Update setFloatingElemPosition.ts (#5027) Bradley Dirheimer
- Fix pasting text that ends with an empty paragraph is ignored when the MaxLengthPlugin is enabled (#5020) Hansu Kim
- Fix event handler removal in useDynamicPositioning, remove dupe code (#5024) Georgii Dolzhykov
- fix LinkNode.importDOM should support all node content (#5010) Rajat
- Allow overriding HTML serialization behavior from the editor config. (#4254) Acy Watson
- Fix TextNode override in Serialization  Deserialization doc (#5006) Giacomo Randazzo
- Fix getTableSelectionFromTableElement flow (#5005) Gerard Rovira
- Add highlight to format types (#5001) Gerard Rovira
- Add nodes replacement support for nested composer (#4992) Maksim Horbachevsky
- Remove capital letter mentions (#4991) Acy Watson
- Fix comment plugin selection rect top position (#4988) vonsa
- fix(lexicalhtml) missing lexicalutils dependency (#4984) liuwei

## v0.12.2 (2023-09-08)

- Move isHTMLElement into core (#4977) Gerard Rovira
- 0.12.1 (#4978) Acy Watson

## v0.12.1 (2023-09-07)

- Fix: font colors do not apply to text within table cells (#4934) Tahir Shakir
- fix #4526 (#4910) xyyjk
- fix: dispatching undo & redo states for collaboration; fixing up Point.getNode not a function (#4956) Nadine Nguyen
- Retain TextNode whitespace on export (#4969) Gerard Rovira
- Revert "Fix: fixes regex in YouTube AutoEmbedPlugin (#4916)" (#4966) Ivaylo Pavlov
- Fix: fixes regex in YouTube AutoEmbedPlugin (#4916) Rajat
- refactor: moved functions to `@lexical/utils` (#4923) Rajat
- refactor: remove redundant styles from floating text format plugin (#4938) VelociRaptor
- :bug: Fixed range selection splicing text (#4659) Steve Larson
- Added extra Yjs information to collaboration docs (#4951) Steven Fabre
- fix: disable spellcheck for code format (#4927) VelociRaptor
- Add column layout plugin example (#4937) Maksim Horbachevsky
- docs: fix example in getting-started/react (#4935) Mike
- Fix: MaxLengthPlugin crashes when the limit is reached and enter is pressed (#4871) Hansu Kim
- chore: prefer viewBox to width/height on SVG images (#4921) VelociRaptor
- Adds ElementFormatDropdown to the Toolbar plugin (#4904) itaquito
- Add iOS information to the website (#4899) amyworrall
- fix: Only append fragment when element is HTMLElement (#4490) lsbyerley
- Table unmerge (#4877) Peter Cook Bulukin
- Revert "Updated link markdown regex (#4461)" (#4896) Gerard Rovira
- Add missing flow def (#4889) Maksim Horbachevsky
- Handle undefined rows and columns in table utils after cell merge (#4874) Peter Cook Bulukin
- Updated link markdown regex (#4461) Ronald Langeveld
- Fix: Pressing enter now doesnot delete ImageNode from the ListItemNode (#4866) Takumi Uchida

## v0.12.0 (2023-08-09)

### Breaking Changes

#4818 moves "select all" behavior to the SELECT_ALL command, meaning anyone using setRootElement directly (i.e., not using PlainTextPlugin or RichTextPlugin or their underlying functions) would need to wire up command listeners for SELECT_ALL_COMMAND in order to preserve the default "select all" behavior after this version.

- Extract "select all" behavior to new `SELECT_ALL_COMMAND` (#4818) Chris Montrois
- Paste decorators before empty text nodes (#4672) Steve Larson
- Added "Page Break" to Lexical Playground (#4842) Dias Kappassov
- fix editor ref types and use EditorRefPlugin in the playground (#4852) Anton Kostiuchkov
- Expand react docs (#4845) Acy Watson
- Port lexical.dev to Tailwind (#4827) Awjin
- Stop collapsing non-collapsible whitespace on paste (#4770) Brian Birtles
- feat(playground): add support for collapsed margins in draggable block (#4823) Mathieu Métral
- feat(playground): add support for drop block on empty area (#4811) Mathieu Métral
- docs: remove placeholder property from exampleTheme (#4802) Karam Qaoud%

## v0.11.3 (2023-07-18)

- RFC Add prev editor state for mutation listener (#4796) Maksim Horbachevsky
- Fix  Cant convert paragraph into a header if the first child of the paragraph is a LineBreakNode (#4776) Naveen
- Add setStyle to Flow types (#4780) Acy Watson
- Fix width reflow in columns when resizing tables (#4775) Karam Qaoud
- package.lock (#4769) Gerard Rovira
- Remove duplicate declaration (#4772) Roman Gafiatullin
- fix Return LexicalEditorRefPlugin as valid JSX (#4771) Thomas Sauques
- Update TS to 5.1.x (#4695) Georgii Dolzhykov

## v0.11.2 (2023-07-11)

- Update listeners.md (#4768) mohammadreza490
- Reset editor state when setting null root (#4762) Maksim Horbachevsky
- Flow key down command (#4766) Gerard Rovira
- Fixes broken trunk (#4763) Maksim Horbachevsky
- Fix $transferStartingElementPointToTextPoint() (#4756) amyworrall
- Add video links to Getting Started docs (#4752) Acy Watson
- Fix missing token type (#4751) Maksim Horbachevsky
- Add selection adjustments for node removal (#4745) Maksim Horbachevsky
- Allow preventing text drag (#4749) Maksim Horbachevsky
- Add EditorRef plugin (#4747) Acy Watson
- Fix flowtypes for cut/copy commands (#4746) Maksim Horbachevsky
- Add RangeSelection docs (#4742) Acy Watson
- Fix multi-line token parsing (#4741) Maksim Horbachevsky
- Fix code block export (#4702) Maksim Horbachevsky
- Remove instanceof checks in onPasteForPlainText (#4737) Acy Watson
- Context Menu Options Added (#4713) Shubhankerism
- Show excalidraw edit button (#4731) Ibrahim El-bastawisi
- Fixed drop down buttons to prevent sumbit (#4727) Ou7law007
- Improve md error message (#4710) Acy Watson
- Fix: Use $createListItemNode within importJSON to override on deserialization (#4717) Kazu
- Image resizer fix (#4722) Maksim Horbachevsky
- Keeping local comments and sharedCommentsArray orders in sync (#4721) Ebad
- Table selection keyboard controls (#4689) Maksim Horbachevsky
- correction : line 47 - create -> update (#4704) Abhishek Kumar
- Allow table selection when cells are already selected (#4699) Peter Cook Bulukin
- Swap noopener for noreferrer (#4690) Adam Conrad
- Additional fix for editor._window in lexical-clipboard (#4686) Xinzi Zhou
- Preserving language and indentation of code block when serialized/deserialized (#4682) Ebad
- Remove outdated examples (#4684) John Flockton
- Remove delay from flakey E2E test (#4676) John Flockton
- Fix dropdown menu position in playground when scroll (#4496) Xinyuan Wang
- feat: playground inline image plugin (#4423) Anthony Bouch
- Override selectall on RangeSelection (#4671) Gerard Rovira
- Normalize select all on NodeSelection (#4664) Gerard Rovira
- Add columns next to selection (#4663) Peter Cook Bulukin
- Fix clipboard if content editable is in an iframe. (#4649) Xinzi Zhou
- Fix reconciler recovery listeners (#4654) Maksim Horbachevsky
- Check for specific excluded props (#4655) Maksim Horbachevsky
- Fix ContentEditable Flow types (#4652) Gerard Rovira
- Import alignment for Heading and Blockquote (#4625) Ivaylo Pavlov
- Add missing ExportDOM to CodeNode (#4637) Ivaylo Pavlov
- Add error formating params (#4629) Maksim Horbachevsky
- Add clipboard documentation (#4631) Acy Watson
- Add error formating params (#4627) Maksim Horbachevsky
- Fix issue with syncing yjs changes to Lexical (#4621) Ebad
- fix issue with dead keys (i.e. backticks) when converting markdown (#4620) Michel Bongard
- Don't throw error on format element (#4611) John Flockton
- fix: freeze get style object in DEV env to avoid mutations (#4616) Jatin Ranka
- TextNode docs (#4606) Acy Watson
- Fix iOS newline insertion (#4603) Maksim Horbachevsky
- Add vercel analytics script (#4604) Acy Watson
- mouseenter event typo fix (#4588) raghvendra
- Update nodes.md (#4598) navanshu
- Fix MenuTypeahead position (#4597) Aleksandr Kiliushin
- Fix uuid bug in `AutocompleteNode.clone()` (#4592) Scott Driggers
- use selection from state in insertNodeToNearestRoot and insertNodes (#4570) Calvin Leung
- Allow native shift+arrow selection work over decorator nodes (#4584) John Flockton
- Fix a11y for ContentEditable (#4580) Max Shypko
- Another approach to fixing the className cache (#4582) Acy Watson
- Better Error Message for exportJSON type (#4556) Hao Luo

## 0.11.1 (2023-05-26)

- Fire selection change on decorator delete (#4555) Acy Watson
- Fix flow (#4549) Gerard Rovira
- Add key to portal to avoid decorator component remounting (#4554) Maksim Horbachevsky
- Mutations to respect canInsertBeforeAfter (#4553) Gerard Rovira
- Arrow up selection fix #4536 (#4544) Maksim Horbachevsky
- Max length recalculation. Fix #4542 (#4543) Maksim Horbachevsky
- Fix update-changelog not finishing (#4537) Gerard Rovira

## 0.11.0 (2023-05-23)

- Tame wild white spaces (#4467) Gerard Rovira
- Auto embed fix #4530 (#4535) Maksim Horbachevsky
- Basic Context Menu (behind Switch) (#4285) Tyler Bainbridge
- Allow importing width and height from table cell and DOM nodes (#4521) Kristian Ignatov
- Add HTML deserialization recipe to docs (#4432) Ivaylo Pavlov
- Fix clickable link plugin #4514 (#4519) Maksim Horbachevsky
- Allow arbitrary awareness fields in Collaboration plugin (#4507) Attila
- Make tabs flexible in code (#4520) Gerard Rovira
- Fix GC memory leak (2) (#4513) Gerard Rovira
- Adjust selection after triple click (#4512) Maksim Horbachevsky
- Fix GC memory leak (#4510) Gerard Rovira
- TypeAheadMenu and TableActionMenu rendered off screen fixed. (#4301) Shubhankerism
- Fix Flow types (#4485) Gerard Rovira
- Add texturi-list support in clipboard. (#4478) xinyuan0801
- Sanitize url (#4483) Acy Watson
- exportDOM methods for HeadingNode, QuoteNode (#4445) Ivaylo Pavlov
- Tests for inserting text either side of an inline element (#4346) Jamie Birch
- Improve rect deduplication (#4471) Acy Watson
- Sanitize floatingLinkEditor (#4462) Acy Watson
- Generalize Menu Logic (#4284) Tyler Bainbridge
- Event delegation for NoteEventPlugin (#4424) Maksim Horbachevsky
- Tab support (#4436) Gerard Rovira
- Handle empty element deletion (#4380) Maksim Horbachevsky
- Select all adjustments (#4425) Maksim Horbachevsky
- Add documentation for TabIndentationPlugin (#4453) Filip Palmqvist
- Disable flaky test (#4455) Gerard Rovira
- fix attach event listeners to initial nodes (#4454) Ante Sepic
- Revisit touch devices (#4441) Gerard Rovira
- Allow to pass all possible attributes to a content editable div (#4450) Leks Kazimirchuk
- Fix text click selection on touch devices #3098 (#4395) Ibrahim El-bastawisi
- Updated Toolbar Plugin to Add keyboard shortcut for adding hyperlinks (#4413) AnuragBalhra
- simplify logic for the fix Improve responsiveness of the floating text format toolbar buttons (#4431) Alessio Gravili
- Remove unused styles (#4426) Georgii Dolzhykov
- Fix HistoryPlugin selection out of sync (#4390) Gerard Rovira
- Split test files and skip flaky tests in linux  collab (#4394) Acy Watson
- Optional colrowSpan serialization (#4344) Gerard Rovira
- Fix list merging (#4386) Acy Watson
- Fix markdown list merging (#4387) Acy Watson
- Use provided selection when serializing to HTML (#4392) Acy Watson
- Flow table bg color types (#4400) Gerard Rovira
- Add docs for list package (#4393) Acy Watson
- Make DecoratorBlockNode.isInline return false (#4383) EgonBolton
- Setting initial state of isSmallWidthViewport (#4398) Ebad
- Improve responsiveness of the floating text format toolbar buttons (#4298) Brandon
- Collapsible enhancements (#4257) Maksim Horbachevsky
- Inherit format for text entity node (#4382) Maksim Horbachevsky
- Fall back to url if parser fails (#4364) Acy Watson
- Change MarkNodeclone node arg type to this (#4363) Giovanni Cappellotto
- 0.10.0 (#4349) Acy Watson

## 0.10.0 (2023-04-18)

### Breaking Changes

@lexical/link will now sanitize anchor tag hrefs before rendering them to the DOM. This provides a measure of protection against XSS attacks
that rely on inlining javascript in that attribute. However, it means that links using less common protocols will now be sanitized (converted to about:blank),
which will be a breaking change for any existing links.

Like most other node-based logic in Lexical, the sanitization logic can be overriden by overriding LinkNode using the Node Overrides API and replacing it with a node that implements the sanitizeUrl method differently.

**Fixes CVE-2023-30792**

- Table feature: background color (#4345) Gerard Rovira
- Add @react/LexicalClickableLinkPlugin (#4316) Gerard Rovira
- TablePlugin feature: cell merge (#4343) Gerard Rovira
- Ban javascript URLs in @lexical/link (#4342) Acy Watson
- Table Cell Background Color (#4306) Gerard Rovira
- ExportDOM in Debug Tree View (#4307) Ivaylo Pavlov

## 0.9.2 (2023-04-14)

- Update codes.json (#4320) Gerard Rovira
- Missing table types (#4302) Gerard Rovira
- Fix cursor changing to default when resizing image (#4317) (#4318) Mohit Singh Chauhan
- Persist files and scene state in Excalidraw plugin (#4299) Ivaylo Pavlov
- Fix crash on prettier formatting fail (#4310) Syed Umar Anis
- YouTube embed: use more privacy-friendly youtube-nocookie.com instead of youtube.com (#4282) Alessio Gravili
- Fix flowtypes for insertBefore/after (#4245) Maksim Horbachevsky
- Fix excluded property imports (#4287) Acy Watson
- Allow excluding specific properties from collab syncing via plugin (#4275) Acy Watson
- Update tables.md (#4278) Gerard Rovira
- Refactor Check for mention match function (#4277) Aleksandr Kiliushin
- Replace canExtractContents with ShadowRoot check (#4276) Gerard Rovira
- Ignore script nodes in HTML deserialization (#4249) Acy Watson
- Fix Clear Formatting (Fixes #4188) (#4204) Ivaylo Pavlov
- Add try catch around katex renderer (#4260) John Flockton
- last table row delete throwing error (#4270) Aman Bansal
- Upgrade Flow to 0.2 (#4264) Gerard Rovira
- Cell merge backwards compatiblity 2 (#4268) Gerard Rovira
- Cell merge backwards compatiblity (#4267) Gerard Rovira
- fix get text selectRect error (#4263) yjh
- Loosen node and version types (#4143) John Flockton
- Bugfix: Comment popup closes when cursor hovers over table (#4228) Ben Carleton
- isEditable is true on first render even if editor initiated with false (#4251) Aman Bansal
- Fix TableCellNode import/exportJSON (#4259) Gerard Rovira
- Flow: table missing methods (#4261) Gerard Rovira
- Fix insertTableColumn when rowSpan > 1 (#4258) Gerard Rovira
- Bugfix: Floating tool bar not responsive in tables (#4237) Ben Carleton
- pasting text on input was creating a new paragraph node instead of ad… (#4246) Aman Bansal
- Excalidraw Component fixes (#4252) Ivaylo Pavlov
- Preserve content with merging cells (#4242) Gerard Rovira
- Support select all for node selection (#4233) Maksim Horbachevsky
- Fix TypeaheadMenuPlugin scrollIntoView to not rely on external class (#4238) Dragoș Străinu
- Ignore __indent in list deserialization (#4241) Acy Watson
- Revise Excalidraw dependency (#4234) Gerard Rovira
- Table toolbar foundation (#4182) Gerard Rovira
- Restore MD selection (#4232) Gerard Rovira
- Fixed `aria-label` typo (#4229) Hao Luo
- Export $hasUpdateTag (#4216) Alma Madsen
- Fix incorrect placement of Auto Embed (#4192) wangqi
- Fix bad selection shift at boundary (#4219) Gerard Rovira
- Improve Documentation - multiple modules (#4166) Harry Sanders
- Unmerge cell (#4212) Gerard Rovira
- Only allow numbers in TablePlugin row / column number input (#4201) Alessio Gravili
- Create fragment attached to the doc (#4186) Maksim Horbachevsky
- Add a title to the link node to support titles in markdown (#4161) themagickoala
- Fix table insertion (#4180) Gerard Rovira
- added trash button to floatingLinkEditor plugin to toggle the link to… (#4209) Aman Bansal
- Delete unused LinkPreview.css (#4200) Alessio Gravili
- Use 'padding' shorthand CSS rule (#4198) Alessio Gravili
- Add missing flow file (#4193) Maksim Horbachevsky

## v0.9.1 (2023-03-24)

- Explicit E2E_BROWSER on E2E runs (#4179) Gerard Rovira
- Fix tables Webkit e2e (#4175) Gerard Rovira
- Remove unused convertToMarkdown file (#4169) themagickoala
- Improve markdown transformers (#3886) Godefroy
- Iterate through the live NodeList instead of copying to an array in $generateNodesFromDOM (#4164) Acy Watson
- Bump Excalidraw to v0.14.2 (#4153) Ivaylo Pavlov
- Fix table stealing selectionchange (#4162) Gerard Rovira
- Improve Documentation #2845 - lexical/selection (#4140) Harry Sanders
- UX: Floating link editor: better positioning (#4158) Alessio Gravili
- DecoratorNode not disabling placeholder at root (#4147) Harry Sanders
- Color picker - fixes #4127 (#4146) Harry Sanders
- Validate against infinite loop in ListItemNode.setIndent (#4120) Acy Watson
- Paste merged celled table (#4116) Gerard Rovira
- Add md import/export tests, fix numbered lists pasting (#4123) Maksim Horbachevsky
- Bump webpack from 5.75.0 to 5.76.0 (#4128) dependabot[bot]
- fix: drag-over event on windows (#4125) 子瞻 Luci
- Remove link preview (#4122) John Flockton
- Add a function to create a LinkMatcher based on a RegExp (#3972) Karibash
- Revise padding for smaller res (#4112) Gerard Rovira
- Catch failures in parseEditorState (#4109) Acy Watson
- Improve Documentation #2845 - lexical/list (#4107) Harry Sanders
- Fix tables Collab E2E (#4117) Gerard Rovira
- Fix ShadowRoot + X insertNode (#4115) Gerard Rovira
- Overflow of logos of action items in Lexical Playground (#4096) 7gaurab_khanal
- Remove columns w/ span support (#4093) Gerard Rovira
- Remove rows w/ span support (#4078) Gerard Rovira
- Table insert column w/ span support (#4074) Gerard Rovira
- Table insert row w/ span support (#4063) Gerard Rovira
- Use broader return types in `HorizontalRuleNode` (#4097) Chris Montrois
- Add focus tag to editor.focus (#4092) Dragoș Străinu
- Improve Documentation #2845 - lexical/utils (#4047) Harry Sanders
- Fix toolbars that shouldn't appear in certain cases (#4077) Warren19
- Fixed reference to old `addUpdateListener` method in transforms doc (#4094) Kevin Ansfield
- Pass tags to onChange for LexicalOnChangePlugin (#4091) Dragoș Străinu
- Fix tables E2E (#4090) John Flockton
- Change default indent to 40px (#4025) EgonBolton
- Update CODEOWNERS (#4089) John Flockton
- Updated InsertTableDialog UX (#4082) Brandon
- Export getNearestEditorFromDOMNode (#4079) Gerard Rovira
- Fix unresponsive resize handle in Safari (#4081) Brandon
- Sticky toolbar to assist in editing large content (#4076) Brandon
- Fix table RangeSelection test (#4061) Gerard Rovira
- Trim table e2e assert (#4060) Gerard Rovira

## v0.9.0 (2023-03-08)

- deprecate $wrapNodes (#4059) Acy Watson
- [0.9] Remove experimental flag for setBlockTypes (#4045) John Flockton
- [0.9] Remove experimental flag from content plugins (#4036) John Flockton
- Table - cell merging (#4046) Gerard Rovira
- After removing a ListItemNode, merge its siblings. (#4035) Awjin
- [0.9] Remove experimental flag for copyToClipboard (#4037) John Flockton
- Fix inf loop block cursor (#4049) Gerard Rovira
- Fix type import syntax for CodeHighlightNode (#4053) John Flockton
- Fix list deserialization (#4030) Acy Watson
- Fix EquationNode issues on Android  (#4040) John Flockton
- Styling tweaks to better accommodate long urls (#4041) Brandon
- Add docs for LexicalEditor (#4034) Acy Watson
- Add docs for LexicalNode APIs (#4033) Acy Watson
- Remove remaining deprecated hooks (#3782) John Flockton
- Improved link editor UX (#4026) Brandon
- Add command logging into tree view (#4022) John Flockton
- Deprecate experimental DevTools browser extension (#4023) John Flockton
- Fix Chrome beforeinput race condition on large docs (#4016) Gerard Rovira
- Fix insertNode insertion for inline Elements inside empty Elements (#4018) Gerard Rovira
- fix(lexical-playground): link editor flashs (#4013) 子瞻 Luci
- Reposition Node Menu when Node Changes (#4010) Tyler Bainbridge
- Fix small lint error (#4014) John Flockton
- Check if parent node is root in order to remove it in trimTextContentFromAnchor (#3952) Theodore Nastos
- Fix PollNode copy and paste missing options (#4002) John Flockton
- Fix converting nodes with nested lists (#3821) EgonBolton
- Fix selection on color change (#4004) Konrad Ryczko
- Cleanup excessive use of WebsocketProvider for types (#3979) Maksim Horbachevsky
- Nested composers should initialize with parent editor editable state (#4001) John Flockton
- Adjust playground CSS to fix vertical resize being disabled in select scenarios (#3997) Brandon
- Improve serialization types for element node children (#3990) John Flockton
- Listen to Collapsible Section toggle event (#3983) Ivaylo Pavlov
- Doc: initial execution of listener function (#3991) Gerard Delmàs
- Fix getNodes of RangeSelection (#3966) kosei28
- Account for children text content size in 's  (#3930) Giacomo Randazzo
- Update badge URL in README (#3987) Andrew Doan
- Fix: Floating toolbar flashes on hover over empty lines when the selection is backwards. (#3959) Alessio Gravili
- Bump jest and node versions to accommodate structuredClone (#3969) Acy Watson
- Make one previous node be selected when deleting a block (#3970) Karibash
- Beforeinput prevent default on mismatching targetRanges (#3954) Gerard Rovira
- Trigger  as false when  goes down to 0 (#3943) Diego Esclapez

## v0.8.1 (2023-02-22)

- Clone objects from the CSS cache before mutating them (#3945) Brian Birtles
- added docsfeature-button in lexical playground issue#3918 (#3935) Mohan Sai Potla
- fix: change from  to  (#3942) Asim Kattum Thazha
- Added Chinese character support for native webkit (#3846) Annabelle Almås
- Fix autocapitalization (#3881) Gerard Rovira
- Expand the actionable empty playground editor text area via flex (#3883) Brandon
- Fix toggling styles on collapsed selections with  (#3922) Brian Birtles
- Remove condition for history merge on null prev selection (#3914) Acy Watson
- fix: change tablecell return type for TableCellNode (#3925) Sebastien Ahkrin
- Align types for createEditor APIs (#3928) Acy Watson
- Remove instanceof type checks against HTMLElement and subtypes (#3913) Acy Watson
- Fix small lint error breaking main (#3924) John Flockton
- Update plugins.md (#3926) dimitarbikov
- Added support for Java & C++ (#3884) Vignesh gupta
- Add fixme annotation to flaky collab tests (#3916) Acy Watson
- Playground: fix issue with floating link editor plugin not closing (#3904) Rich
- Further tweaks to format/style selection (#3895) Dominic Gannaway
- Add KEY_DOWN_COMMAND (#3878) Dominic Gannaway
- Remove draggable block plugin on mobile devices (#3875) John Flockton
- Close color pickers on select (#3874) John Flockton
- Fix ContentEditable types for internal use (#3868) John Flockton
- Fix v0.8.9 typo in changelog, should be v0.8.0 (#3869) Joel Besada

## v0.8.0 (2023-02-09)

This release includes some breaking changes, including:
    - Remove of `indentList` and `outdentList` from `@lexical/list`.
    - Refactor of the `LexicalContentEditable` types from `@lexical/react` to make them more accurate with `HTMLDivElement` attributes.

This release adds functionality to apply node transforms to node replacements, it allows users to specify tab indentation sizes, and improved support for tracking the origin of YJS updates for collaborative editing.

- Ensure deletions capture existing formatting (#3867) Dominic Gannaway
- Add style properties to RangeSelection (#3863) Dominic Gannaway
- List indentation simplified (#3809) EgonBolton
- Update ContentEditable types (#3580) John Flockton
- Allow the format property to be omitted (#3812) Karibash
- Allow users to customise the indentation of tabs (#3802) John Flockton
- Apply node transform not only to the original node but also to the overriding node (#3639) mizuno
- feat: set the update tag from yjs based on the origin (#3608) El-Hussein Abdelraouf

## v0.7.9 (2023-02-09)

- Fix bad import into core (#3861) Dominic Gannaway
- Add import/export DOM methods to YouTubeNode and improve EquationNode (#3835) Pervez Ali
- Fix backspace regression (#3862) Dominic Gannaway
- Fix restoreEditorState (#3856) Dominic Gannaway
- Add more configuration for heading in INSERT_TABLE_COMMAND (#3843) Sebastien Ahkrin
- perf(playground): load prettier and its parsers on demand in code block (#3637) Shanmughapriyan

## v0.7.8 (2023-02-08)

- Update transforms.md (#3845) Ben
- Fix over selection (#3838) Dominic Gannaway
- Fix $restoreEditorState (#3842) Dominic Gannaway
- Fix select all + delete behaviour (#3840) Dominic Gannaway
- Fix(#3716,#3815): Prevent layout shift while using typeahead menu (#3826) rettoSea
- Add anchor dirty node check for text length less than 2 chars (#3832) John Flockton
- Fix reconciler bug with handling of text content (#3837) Dominic Gannaway
- Add exportDOM and importDOM for Collapsible Container Plugin (#3827) Ivaylo Pavlov
- Fix pasting top level nodes inline (#3238) Petar Smolic
- Add IS_HIGHLIGHT format to combined formats to properly calculate format (#3822) moy2010
- Add highlight markdown text format shortcut (#3823) moy2010
- Add highlight text node theme class (#3824) moy2010
- add importDom and exportDom method to EquationNode (#3813) Najmus Sakib
- fix: Typo (#3816) Cornelius

## v0.7.7 (2023-02-03)

- Add list-style-position:inside (#3814) John Flockton
- Fix is selected noop (#3805) James Abels
- Add `createParentElementNode` method on LexicalNode to fix copy/paste issues with clipboard (#3800) John Flockton
- Remove innerHTML injection from table selection (#3804) John Flockton
- Better tab handling (#3770) James Abels
- Fix line delete bug in history (#3769) James Abels
- List node export dom with css classes (#3801) Maksim Horbachevsky
- Add highlight TextFormatType (#3583) moy2010
- Add check that target is not the root node (#3797) John Flockton
- Fix $generateJSONFromSelectedNodes with a custom selection passed in (#3749) William Wang
- Improve selection docs (#3798) Dominic Gannaway
- Fix copy paste wrong order in TableOfContents (#3786) Daniel Voigt
- fix(lexical-playground): fix bugs related to ComponentPickerPlugin (#3787) Shota Shimizu
- fix: styling information of paragraph are missing while importing dom (#3771) Rajatava Mukherjee
- Stabilize WeakMap in NodeEventPlugin (#3780) James Abels
- Clean up wonky logic (#3768) Dominic Gannaway
- Remove deprecated modules from core code base (#3729) John Flockton
- Edit CSS to fix marker alignment issue in Safari (#3753) John Flockton
- Move horizontal rule plugin to lexical/react (#3751) John Flockton
- Fix equation transformer in Playground (#3758) Leonardo E. Dominguez
- Fix list normalization on HTML paste. (#3757) Acy Watson
- Remove preventDefault from $copyToClipboardEvent (#3742) John Flockton
- fix(lexical-playground): NewTablePlugin is not draggable (#3747) Shota Shimizu
- Attach checkbox click listeners to editor root element instead of document (#3738) John Flockton
- Update listener in toc (#3726) Stepan Bolotnikov
- Close Excalidraw only on Escape key down (#3737) John Flockton
- fix: type-ahead menu scroll problem (#3672) huang yao
- Tweak CodeNode to allow for overrides (#3731) James Abels
- Discard empty TextNode that can creep into appendJSON (#3695) James Abels
- Add config to updateDOM in ParagraphNode  (#3693) James Abels

## v0.7.6 (2023-01-10)

- Fix typo in LexicalAutoLinkPlugin code example (#3685) Lorenzo
- updated typo (#3697) Christopher Tran
- Add width and height to serialized image nodes (#3684) Ebad
- fix: force to set TextNode's content when compositionKey is invalid (#3679) Conatus
- Fix: convert html 's' tag to node for strickethrough format is missing (#3673) hun
- Fix bug with ArrowDown/ArrowUp in RichTextPlugin (#3676) Dominic Gannaway
- Remove ts-ignore for createContext (#3671) yf-yang
- Fix bug in reconciler sub-tree text content cache (#3669) Dominic Gannaway
- Hide commenting controls on mobile screen sizes (#3667) Dominic Gannaway
- Fix theming docs (#3668) Dominic Gannaway
- update: change character_limit to be passed as a props( maxlength) (#3649) 0x harry
- Add TabIndentationPlugin to playground. (#3632) Acy Watson

## v0.7.5 (2022-12-23)

- selectionChange fix (#3623) Dominic Gannaway
- Add docs for root listener (#3625) Acy Watson
- Add docs re: working with DOM Events (#3624) Acy Watson
- background-repeat: no-repeat; (#3621) Aloento
- Add logic in isSelectionCapturedInDecoratorInput for contentEditables (#3622) Dominic Gannaway
- Fix bug in convertTextFormatElement (#3618) Dominic Gannaway
- Add size limit report (#3600) Maksim Horbachevsky
- Allow focus/blur propagation in useYjsFocusTracking (#3617) Dominic Gannaway
- Add missing changelog for 0.7.4 (#3598) John Flockton
- Fix getSelectedNode logic for forward selection (#3609) moy2010
- Fix typo in documentation (#3614) Jeremy Bernier
- Fix bad rebase (#3607) Dominic Gannaway
- Escape plus signs of the tag in MarkdownImport, fixes #3596 (#3599) Teemu Pöntelin
- Add HTML paste support for checklists (#3579) Acy Watson
- Preserve empty parent during replacement (#3595) Maksim Horbachevsky

## v0.7.4 (2022-12-20)

- Add missing usages of `$applyNodeReplacement` (#3592) John Flockton
- Fix import issue with line break nodes (#3593) John Flockton
- Allow LinkNode to be replaced by custom node, fix bug in #3367 (#3588) Nhan Ho

## v0.7.3 (2022-12-18)

- Fix bold italic exportDOM (#3584) Dominic Gannaway
- Fix copy/paste issue with line breaks within paragraphs  (#3581) John Flockton
- Fix various collaboration cursor bugs (#3582) Dominic Gannaway
- Update PlaygroundEditorTheme.css (#3553) pavan-reddy-28
- More extensive fixes for Lexical in iframes (#3578) Dominic Gannaway

## v0.7.2 (2022-12-17)

- Use the actual node count rather than the dirty node count (#3569) Dominic Gannaway
- Utilize getParentElement internally when traversing up the DOM tree (#3576) Dominic Gannaway
- check read only flag during $setSelection (#3572) yf-yang
- Fix iframe selection issues (#3573) Dominic Gannaway
- Fix left arrow selection on list nodes (#3575) Dominic Gannaway
- fix: deleting forward on the last decorate node (#3568) Oleksii Piatetskyi
- Image gets stuck in resizing state fix (#3562) (#3565) Sharat Chandar M
- Fix flow again (#3566) Acy Watson
- Fix placeholder text for custom Paragraph Nodes (#3557) moy2010
- Disable lint rule in composition test (#3552) Acy Watson
- Add $wrapNodes back to flow (#3551) Acy Watson
- [Playground] Support clicking on links with middle mouse button (#3547) zeitstein
- Fix bug 3535 (#3537) lizhu68
- docs: typo fix (#3544) Bryan Ricker
- Don't throw if getPreviousSiblings can't find a parent (#3543) Acy Watson
- Change mousedown event type to fix selection Chromium bug on Android (#3541) John Flockton
- Various fixes in $wrapNodes (#3234) EgonBolton
- Add missing changelog entry to 0.7 (#3533) Dominic Gannaway
- Remove VERSION (#3531) John Flockton

## v0.7.1 (2022-12-11)

Contains several small bug fixes from the Lexical 0.7.0 release.
- Fix paste for LexicalLinkPlugin (#3528) Dominic Gannaway
- RTL fix for checkbox (#3529) shiva-Aluri
- Add demos section to the navbar (#3507) akmarzhan1
- Fix lexical-offset (#3526) Dominic Gannaway
- Add missing Flow type for indentation plugin (#3527) John Flockton
- Docs: fix "node" type in "Node Overrides" example code (#3525) Chris Montrois
- Fix small Flow error (#3523) John Flockton

## v0.7.0 (2022-12-09)

Lexical 0.7 includes some breaking changes, including:
- Removal of `$cloneContents` from `@lexical/selection`
- Changes to `PlainTextPlugin` and `RichTextPlugin` with regards to how placeholders are handled
- Pressing tab with the `RichTextPlugin` no longer indents by default, use the `LexicalTabIndentationPlugin` for this behavior.
- The unstable helper function `unstable_convertLegacyJSONEditorState` has been removed. This was always meant to be a temporary work-around to allow developers to convert their formats to the new JSON format rather than using the actual editor state internals directly.

Lexical 0.7 includes performance and usability improvements. Notably, Lexical has a new internal architecture that allows for
much better performance with large documents of content. Lexical also now provides a way to handle selection between blocks
of content by providing an emulated cursor (make sure you add a `blockCursor` theme to your editor config to use it).

- Revert "Fix exportJSON return types for ParagraphNode and LineBreakNode" (#3521) John Flockton
- Move default language setting to Tokenizer (#3368) mizuno
- Improve LexicalTreeView around large EditorStates (#3515) Dominic Gannaway
- Improve insertBefore, insertAfter, replace selection restoration logic (#3516) Dominic Gannaway
- ⏸ [0.7] Switch the internal architecture to utilize doubly linked lists (#3480) Dominic Gannaway
- Add missing annotation to internal field of Textnode (#3514) John Flockton
- ⏸ [0.7] Remove indentation keyboard shortcuts in RTE set up (#2855) John Flockton
- Fix dom-less reconciliation (#3506) Maksim Horbachevsky
- ⏸ [0.7] Add block emulated cursors (#3434) Dominic Gannaway
- ⏸ [0.7] Customize Placeholder visibility (#3379) Gerard Rovira
- ⏸ [0.7] Remove IntentionallyMarkedAsDirtyElement from public API (#3422) John Flockton
- ⏸ [0.7] Remove $cloneContents (#3483) Dominic Gannaway
- Update Playwright (#3511) Dominic Gannaway
- Improve Auto Embed (#3505) Tyler Bainbridge
- Skip tab e2e test in webkit (#3512) Dominic Gannaway
- Add poll and speech-to-text plugin examples (#3484) akmarzhan1
- Fix typedef for wrapNodes (#3492) Maksim Horbachevsky

## v0.6.5 (2022-12-05)

- Fix mutation listener for when DOM moves occur (#3493) Dominic Gannaway
- Fix decorator input selection (#3491) Dominic Gannaway
- Inform users that they need to install headless (#3487) Phillip Burch
- Revert changes (#3481) Dominic Gannaway
- Improve selection performance on large updates (#3478) Dominic Gannaway
- Support TypeScript language in code nodes (#3469) Jonas Bengtsson
- Improve element splicing and node removal (#3454) Dominic Gannaway
- Add start and end as format types (#3472) John Flockton
- Fix test for collab (#3471) Dominic Gannaway
- Add e2e test for text replacement (#3470) Dominic Gannaway
- Markdown decorators export fallback to text content (#3464) Maksim Horbachevsky
- Update conditional statement in LexicalAutoFocusPlugin to the same logic as in LexicalSelection (#3466) John Flockton
- Add Node Replacement Docs (#3462) Acy Watson
- Inherit headless flag from parent editor (#3459) Maksim Horbachevsky
- Change heading to paragraph when heading is empty (#3455) John Flockton
- Show caret while drag&drop (#3300) Gerard Rovira
- Fix superscript & subscript not being converted from html string (#3453) Rajatava Mukherjee%

## v0.6.4 (2022-11-29)

- Fix issue with readonly image resizing (#3448) John Flockton
- check CAN_USE_DOM before accessing document (#3444) ProvidenceXz
- Add `type="button"` to <button /> components (#3447) Scott Agirs
- Add horizontal rule plugin (#3446) akmarzhan1
- Add isEditable listener to nested composer (#3445) John Flockton
- Exports serialized node types (#3436) tolkienfan2
- Fix bug in selectPointOnNode (#3443) Dominic Gannaway
- $splitNode & $insertNodeToNearestRoot for root selection (#3442) Maksim Horbachevsky
- Updated exportJSON types (#3231) Matt Reid
- Fix deleting empty paragraphs (#3261) Petar Smolic
- Change command priority in typeahead (#3441) John Flockton
- Fix grammary 2 (#3438) Dominic Gannaway
- Don't unnecessarily mark text nodes as dirty (#3437) John Flockton
- fix: playground bug(floating link editor not closing with 'Escape' key (#2941) Joseph Jang
- Fix a couple of bugs with Headings creation (#3425) John Flockton
- Fix text replacement via insertText (#3429) Dominic Gannaway
- Add link list properties to nodes (#3424) Dominic Gannaway
- Fix browser selection with horizontal rule (#3418) Dominic Gannaway
- add excalidraw plugin example (#3412) akmarzhan1
- Fix $splitNode Flow type (#3411) Gerard Rovira
- Fix insertNodes merging logic (#3413) Dominic Gannaway
- refactor: React composer initialConfig to exported type (#3396) Simon Proper

## v0.6.3 (2022-11-23)

- Apply event propagation between all event types (#3401) Dominic Gannaway
- Fix selection bug in code highlighting transform (#3405) Dominic Gannaway
- Exports SerializedNodes from @lexical/table (#3393) tolkienfan2
- Ensure we do not render br after non inline decorators (#3406) Dominic Gannaway
- Fix collapsible bugs (#3404) Maksim Horbachevsky
- Add more invariants around insertion of text nodes into root (#3399) Dominic Gannaway
- Fix bad selection on $wrapNodes (#3400) Dominic Gannaway
- Fix insertNodes bug around isolated decorators (#3403) Dominic Gannaway
- Fix element indent duplication (#3398) Dominic Gannaway
- Fix bug in scrollIntoViewIfNeeded (#3397) Dominic Gannaway
- Fix md links regexp (#3395) Maksim Horbachevsky
- Add LexicalNodeEventPlugin to @lexical/react (#3392) Dominic Gannaway
- Add rel noopener by default (#3386) Acy Watson
- Fix selection bugs with decorators (#3391) Dominic Gannaway
- Fix experimental tables (#3390) Dominic Gannaway

## v0.6.2 (2022-11-21)

- Validate dragon origin (#3385) Dominic Gannaway
- Remove AutoScrollPlugin and properly fix scrollIntoViewIfNeeded (#3378) Dominic Gannaway
- LinkPlugin to support link paste (#3371) Gerard Rovira
- Add node replacement system to core (#3367) Dominic Gannaway
- Fix prettier & lint (#3377) Gerard Rovira
- add collapsible container plugin example (#3369) akmarzhan1
- add embed plugins (#3363) akmarzhan1
- Add markdown plugin example (#3354) akmarzhan1
- add sticky notes plugin example (#3345) akmarzhan1
- Improve $insertNodeToNearestRoot (#3344) Maksim Horbachevsky
- Add $splitNode & $copyNode (#3342) Maksim Horbachevsky
- feat: make icons and popups dynamic & change file structure (#3336) Adithya Vardhan
- Add table plugin example (#3341) akmarzhan1
- Fix content loss when EditorState + update race condition (#3337) Gerard Rovira
- Filter out mixed files + content copy pasting (#3329) Maksim Horbachevsky
- Bump loader-utils from 2.0.2 to 2.0.3 (#3333) dependabot[bot]
- Bump loader-utils from 2.0.2 to 2.0.3 in /packages/lexical-website (#3334) dependabot[bot]
- Update YJS (#3313) Maksim Horbachevsky
- Update nodes.md (#3332) UncleKhab
- Add list plugin example (#3324) akmarzhan1
- Disable table addons on non-editable (#3317) Gerard Rovira
- Nit FlowFixMe hint (#3310) Gerard Rovira
- feat: Extend support for link target and rel to lexical-react’s AutoLinkPlugin (#3209) Andrew Patton
- docs: set ErrorBoundary props to PlainTextPlugin (#3326) unvalley
- Update collab cursor colors to pass a11y contrast ratio (#3315) Maksim Horbachevsky

## v0.6.0 (2022-10-31)

- [0.6] Make RichTextPlugin ErrorBoundary mandatory (#3295) Gerard Rovira
- Optional decorator nodes selection with keyboard navigation (#3292) Ruslan Piliuta
- Keep selection if state was not cloned (#3294) Maksim Horbachevsky
- Preserve selection for pending state (#3293) Maksim Horbachevsky
- Handle quotes in increment-version changelog (#3291) Gerard Rovira
- v0.5.1-next.2 (#3286) Acy Watson
- filter by branch (#3285) Acy Watson
- Release on matching tag push to main (#3284) Acy Watson
- Drag & drop & paste with precision (#3274) Gerard Rovira
- Fix initial content tables initialization (#3281) Maksim Horbachevsky
- selection.modify to respect ShadowRoot (#3279) Gerard Rovira
- Add root theme class (#3277) Maksim Horbachevsky
- Improve Collab cursor, add custom cursorColor (#3248) Dragoș Străinu
- fix nodesOfType return type (#3262) Acy Watson
- Copy styles to new object when patching (#3273) Acy Watson
- Revert "Select end if root has no children (#3254)" (#3276) Acy Watson
- Fix paste CodeNode leak  and and empty links (#3194) Gerard Rovira
- Use set (#3258) John Flockton
- Do not reconcile terminating linebreak for inline elements (#3268) Maksim Horbachevsky
- Revert "v0.5.1-next.2 (#3269)" (#3272) Acy Watson
- v0.5.1-next.2 (#3269) Acy Watson
- Add inline plugin example for images (#3216) akmarzhan1
- Select end if root has no children (#3254) John Flockton
- Remove isHighlighting flag (#3256) John Flockton
- Allow clearing styles with $patchStyleText (#3247) Brian Birtles
- Improve logistics around table/grid selection (#3251) Tyler Bainbridge
- Fix error boundary fallback (#3249) Maksim Horbachevsky
- Allow skipping auto-scroll action on selection change (#3220) Ruslan Piliuta
- pref(lexical-playground): reduce rendering consumption by creating compositing layers (#3069) 子瞻 Luci
- chore: add new `eslint-plugin` with rule `no-optional-chaining` locally (#3233) Shanmughapriyan S
- Handle left part of match (#3245) Clément Bacouelle
- Expose Tokenizer interface to accept custom tokenizer other than Prism at @lexical/code (#3243) mizuno
- fix list paste issue (#3239) Acy Watson
- Fix typos in Markdown documentation (#3236) Mikko Tirronen
- allow overriding mark node create fn (#3229) Acy Watson
- Add SerializedMarkNode flow type (#3228) Acy Watson
- Handle bad list item children gracefully (#3226) Gerard Rovira
- Memoize ErrorBoundary (#3225) Gerard Rovira
- Fix TableSelection Mouse Up Propagation Bug (#3223) Tyler Bainbridge
- Don't apply element based offsets to text nodes in $patchStyleText (#3126) Brian Birtles
- fix: fixed dual text appearance problem and removed outline scrollbar (#3207) Karam Qaoud
- Safely remove parent elements when deleting at anchor offset 0 (#3213) Tyler Bainbridge
- Allow Block change with GridSelection (#3212) Tyler Bainbridge
- v0.5.1-next.1 (#3205) Acy Watson
- Fix frozen selection (#3204) Acy Watson
- fix: draggable block icon is invisible in read-only mode (#3198) Karam Qaoud
- Fix sample code (lexical-react) (#3206) Yuki Shindo
- chore: optimize svg (#3199) Strek
- Fix $patchStyleText when the selection is anchored to the end of a text node (#3116) Brian Birtles
- releases (#3203) Acy Watson
- v0.5.1-next.0 (#3201) Acy Watson
- fix: play `time travel` after reaching maximum range (#3197) Shanmughapriyan S
- Add type to commands for logging  (#2942) John Flockton
- Built-in Error/SuspenseBoundaries for React DecoratorNodes (#3178) Gerard Rovira
- Add flushSync option to update() (#3119) Maksim Horbachevsky
- nightly and dev releases (#3192) Acy Watson
- Make the ComponentPicker independent of the Toolbar (#3142) EgonBolton
- docs: Fixed broken link (#3190) Simon Proper
- Fix insertNodes when replacing content adjacent to an inline element (#3137) Brian Birtles
- Fix nested editor cut (#3177) Maksim Horbachevsky
- Fix copy-paste CodeBlock with BR (#3174) Gerard Rovira
- TreeView editor basics (#3153) Gerard Rovira
- Remove development notice (#3171) Dominic Gannaway
- Fix flow types for root.select() (#3168) Maksim Horbachevsky
- Fix linting error (#3165) John Flockton
- Check if DOM is accessible when calling `getSelection` (#3162) Lee Sanghyeon
- ref(selection): separate @lexical/selection/index into multiple files (#3145) quochuy
- Ignore empty class names in addClassNamesToElement (#3159) Acy Watson
- remove repeated comments (#3154) Zuckjet
- FF Node/Grid copy-paste support (#3147) Gerard Rovira
- feat: add icons to extension and change build (#3140) Adithya Vardhan
- Add Emoji Picker to Playground (#3122) Tyler Bainbridge
- Ignore mutations which do not have target node (#3120) Ruslan Piliuta
- flow types (#3133) Acy Watson
- support multiple classes (#3134) Acy Watson
- Fix regex (#3132) Tyler Bainbridge
- Fix typeahead ref typedef (#3131) Maksim Horbachevsky
- Add className prop to typeahead plugin (#3124) Acy Watson
- Fix table paste (#3129) Gerard Rovira
- Fix GridSelection comparison (#3118) Gerard Rovira
- [0.6] More Typeahead Changes (#3112) Tyler Bainbridge
- Fix typeahead import (#3117) Maksim Horbachevsky
- Fix npm install on M1 macs (#3114) Nils Tijtgat
- Update createHeadlessEditor to match createEditor typedef (#3111) Maksim Horbachevsky
- fix(lexical-playground): draggable blockplugin uses unexposed apis (#3109) 子瞻 Luci
- Typeaheads: Remove hard-coded "bottom" alignment (Breaking change) (#3104) Tyler Bainbridge
- Typeaheads: Add scroll command and increase priority (#3106) Tyler Bainbridge
- Lower key navigation command priority for Tables (#3107) Tyler Bainbridge
- Fix DOM availability check (#3102) Maksim Horbachevsky
- copyToClipboard to return success (#3105) Gerard Rovira
- chore: add e2e test for draggable-block-plugin (#3090) 子瞻 Luci
- Fix flow for $insertGeneratedNodes (#3101) Gerard Rovira
- Make onClose optional on Flow Types. (#3091) Tyler Bainbridge
- Add collapsible container plugin (#3082) Maksim Horbachevsky
- Double-trigger hack for high-fidelity Node/Grid selection (#3080) Gerard Rovira
- Tweet fallback to text on copy (#3088) Gerard Rovira
- Add logic to catch separators (#3084) John Flockton
- Add open/close callbacks to menu plugins (#3087) Tyler Bainbridge
- Merge markdown E2E tests into one file (#3086) John Flockton
- Add some inline documentation (#3076) Acy Watson
- Removed extra 'is' in line 9 (#3083) Samuel Adeboye Folaranmi
- fix(lexical-playground): read-only mode (#3081) 子瞻 Luci
- Fix Resize and Scroll Issues (#3079) Tyler Bainbridge
- Fix oncall annotation issue missing from some files (#3075) John Flockton
- Add oncall annotation (#3071) John Flockton
- chore(lexical-playground): add resizability back to regular tables (#3068) Yaroslav Kiliba
- Update faq.md (#3070) Yun Feng
- fix(lexical-clipboard): pasting from google docs (#3063) 子瞻 Luci
- Update theming.md (#3067) Christian Owusu
- Update intro.md (#3064) Christian Owusu
- package-lock Gerard Rovira
- v0.5.0 (#3059) Gerard Rovira
- feat: add export/import DOM for horizontal rule node (#3057) Samuel Martineau

## v0.5.0 (2022-09-23)

- feat(lexical-playground): draggable block (#2860) 子瞻 Luci
- Dispatch CAN_{REDO,UNDO}_COMMAND after clearing history (#3056) Wilberto Morales
- Fix Table Deletion (#3053) Tyler Bainbridge
- Remove previousText check (#3052) Tyler Bainbridge
- Improve table selection handling when there are no siblings (#3051) Tyler Bainbridge
- Fix initialEditorState flow (#3048) Gerard Rovira
- Add Selection View in DevTools (#2955) Will
- Fix (Known) Table Bugs (#3000) Tyler Bainbridge
- Revise Vite compression (#3036) Gerard Rovira
- Fix composition text boundary for canInsertTextAfter (#3045) Gerard Rovira
- Fix nested mark creation when wrapping forward selection (#3027) Ken Powers
- Add position property to menus & disable floating link toolbar for autolink nodes (#3035) Tyler Bainbridge
- Update collab docs (#3033) Maksim Horbachevsky
- feat(lexical-react): add initialEditorState for LexicalCollaborationPlugin (#3011) Dragoș Străinu
- [0.5] Remove deprecated initialEditorState from OnChangePlugin (#3031) Gerard Rovira
- [0.5] Remove initialEditorState from  Plain/RichTextPlugin (#3032) Gerard Rovira
- Make  -> isEditable mandatory (#3030) Gerard Rovira
- Add optional cursors container prop for a better positioning in scrollable layouts (#3025) Maksim Horbachevsky
- [0.5] Treat undefined selection the same as null in  (#2948) Acy Watson
- [0.5]  ->  (#3020) Gerard Rovira
- getStyleObjectFromCSS to compute when cache miss (#3024) Gerard Rovira
- [0.5] Revise usage of root node vs shadow (#3022) Gerard Rovira
- Fix code highlighter race condition on transform (#3014) Gerard Rovira
- : Selection-agnostic node insertion with Grid/Node selection support (#2638) Gerard Rovira
- add docs (#3019) Acy Watson
- [0.5] Remove INERT mode (#2421) Gerard Rovira
- [0.5] Correct definition of isTopLevel; introduce DecoratorNode->isInline, ElementNode->isShadowRoot (#3009) Gerard Rovira
- Revert md changes from #3001 (#3015) Maksim Horbachevsky
- add install step (#3008) Acy Watson
- Revise RnageSelection dirty toggle (#3007) Dominic Gannaway
- Trim content for newlines only (#3006) Maksim Horbachevsky
- Fix  flow type (#3005) Gerard Rovira
- Fix bad TypeaheadMenuPlugin prod build (#3003) Gerard Rovira
- Capture pendingDecorators after garbage collecting detached decorators (#2999) Adrien Wald
- ElementNode -> isTopLevel() (#3001) Gerard Rovira
- Rm unused helpers from older markdown code (#2998) Maksim Horbachevsky
- Add DEPRECATED prefix to Grid APIs (#2966) Dominic Gannaway
- [Automated Releases] Add logging and dry run to release script (#2986) Acy Watson
- Fix www exports (#2994) Maksim Horbachevsky
- Fix WWW import rewrite for React (#2996) Gerard Rovira
- Fix insert column header bug (#2995) Tyler Bainbridge
- docs: loadContent clarification (#2989) ly3xqhl8g9
- docs: Fix URL of rich-text and plain-text (#2985) kimulaco
- Fixed exportDOM for paragraph node (#2981) Hafiz
- remove ff merge from release (#2984) Acy Watson
- fix versioning for ff merge (#2983) Acy Watson
- merge from main Acy Watson
- merge from main Acy Watson
- add back config Acy Watson
- add ssh key Acy Watson
- push config (#2979) Acy Watson
- Clean up redundant newlines during pasting (#2969) Maksim Horbachevsky
- config (#2977) Acy Watson
- Improve docs around the React plugins page (#2976) Dominic Gannaway
- install (#2972) Acy Watson
- Update collab errors, related cleanup (#2971) Maksim Horbachevsky
- Automated releases (#2949) Acy Watson
- Add empty comment in front of 'export' in a bundled file (#2970) Maksim Horbachevsky
- Fix bugs with isEditable (#2967) Dominic Gannaway
- allow escaped markdown within TextFormatTransformer (#2964) Christian Ratz
- Fix link breaking when formatting on (#2954) Patrick McCullough
- fix typo on read-mode / edit-mode page (#2962) Christian Ratz
- fix (#2957) Acy Watson
- Add table cell menu back (#2958) Tyler Bainbridge
- fix (#2956) Acy Watson

## 0.4.1 (September 5, 2022)

- Fix breaking bug for `isEditable` mode in editor initialization (#2945) Tim Laubert
- Fix Safari selection highlighting bug (#2943) John Flockton
- Fix Android backspace bug (#2940) Dominic Gannaway

## 0.4.0 (September 3, 2022)

### Breaking Changes

#### Renamed isReadOnly API to isEditable

editor.isReadyOnly -> editor.isEditable()
editor.setReadyOnly -> editor.setEditable()
editor.registerReadOnlyListener -> editor.registerEditableListener()
editor config { readOnly: true } -> { editable: boolean }

https://github.com/meta/lexical/pull/2912

#### Markdown Transformers Require Dependencies

The "dependencies" property is now required for custom markdown Element and TextMatch Transformers. It takes an array of LexicalNode subclasses and
asserts that they're available in the editor when transforms are registered.

https://github.com/meta/lexical/pull/2910

#### Selection Updates when isEditable is false (previous ReadOnly mode)

Lexical will now track and update selection in response to DOM selectionchange events when editor.isEditable is false. This is necessary for enabling some behavior
such as commenting via marks, but may cause other indirect changes such as update listeners firing when they didn't previously.

- Ensure editor states are cloned if read only (#2936) Dominic Gannaway
- Prevent nested editor event duplication (#2935) Dominic Gannaway
- Avoid preventing default for copy events when there is no selection (#2930) Dominic Gannaway
- Non-Editable Mode Playground Improvements (#2927) Acy Watson
- fix: do not import LexicalTypeaheadMenuPlugin from src folder (#2928) Eric Charles
- Change read only mode API to editable mode (#2912) Dominic Gannaway
- Fix typo (#2925) Tjaart van der Walt
- Remove redundant readonly checks. (#2921) Acy Watson
- allow selection in readonly mode (#2920) Acy Watson
- Remove $getEditor (#2919) Dominic Gannaway
- Use window of current default view (#2918) Dominic Gannaway
- Fix bad CSS on content editable container (#2917) Dominic Gannaway
- Ensure we only mutate a non-readonly editor state (#2915) Dominic Gannaway
- Fix failing build (#2916) John Flockton
- Read only validation server (#2899) Dominic Gannaway
- Add serialized node type exports (#2914) Matthew Lin
- Provide markdown plugin node dependencies (#2910) Dominic Gannaway
- Fixed typo (#2908) Heesung Jang
- Add Flow Types for AutoEmbedPlugin and TypeaheadPlugin (#2904) Tyler Bainbridge
- Fix link pasting (#2903) Maksim Horbachevsky
- Attempt transform of NodeSelection to RangeSelection on mouseDown (#2901) Gerard Rovira
- chore: add e2e tests for maxlength plugin (#2478) Adithya Vardhan
- Added sanitizer to FloatingLinkEditor (#2900) Heesung Jang
- Rename website folder (#2902) John Flockton
- remove unnecessary text append (#2898) John Flockton
- Fix Lexical package main entry points (#2897) Dominic Gannaway
- Fix overriding keyboard controls on internal decorator (#2895) Dominic Gannaway
- Allow code highlighting to run without active selection (#2891) Maksim Horbachevsky
- Fix editor content clipping bug (#2890) Dominic Gannaway
- LexicalTypeaheadMenuPlugin - Increase priority for keyboard commands (#2885) Theo Tillberg
- Remove redundant css property (#2888) Adam Kona
- Playground: Fix collab connect/disconnect toggling (#2887) Maksim Horbachevsky
- Improve heuristics around node selection and keyboard navigation (#2884) Dominic Gannaway
- Don't merge history entries from different editors (#2873) Acy Watson
- Exported DEFAULT_TRANSFORMERS array in react LexicalMarkdownShortcutPlugin (#2878) Kevin Ansfield
- Replaced `addTransform` with `registerNodeTransform` in transforms doc (#2882) Kevin Ansfield
- add example for additional nodes in plugin (#2879) Stefan Huber
- add the corresponding import to react doc (#2881) Stefan Huber
- Fix playground visual styling (#2876) Dominic Gannaway
- chore(deps): bump minimist in /packages/lexical-website-new (#2744) dependabot[bot]
- chore(deps): bump terser from 5.14.1 to 5.14.2 (#2869) dependabot[bot]
- Change linebreak node handling in insertNodes (#2857) Acy Watson
- Add some React Docs (#2858) Acy Watson
- fix delete backward bug (#2870) Dominic Gannaway
- add watch mode for auto-gen doc comments in dev (#2859) Acy Watson
- Update package-lock.json (#2866) ＡＮＤＲＩ Ｈ.Ｕ
- Update package-lock.json (#2865) ＡＮＤＲＩ Ｈ.Ｕ
- Fix issue with emoji (#2853) John Flockton
- Adjust Typeahead Styles (#2846) Tyler Bainbridge
- revert inadvertent change (#2849) Acy Watson
- Fix small type issue (#2847) John Flockton
- Wider (#2848) John Flockton
- Add autogenerated TypeDoc docs (#2837) Acy Watson
- fix: set cursor grab when image can be dragged (#2831) 子瞻 Luci
- fix(lexical-playground): two issues with scrolling-related scenarios (#2724) 子瞻 Luci
- fix: add fallback for code formatting (#2833) Adithya Vardhan
- rename local variables (#2840) Acy Watson
- fix broken links in docs (#2839) Reid Barber
- Fixing grammar on RootNode documentation (#2838) Aaron Freeland
- fix: transfer format and indent info on wrap (#2832) Adithya Vardhan
- fixed getStyleObjectFromRawCSS to handle css values with a colon (#2814) Hayden Warmington
- Add Panel to Display Props for DevTools Nodes (#2803) Will

## 0.3.11 (August 12, 2022)

- fix more code imports (#2828) Acy Watson

## 0.3.10 (August 12, 2022)

- Fix Code imports (#2826) Gerard Rovira
- Fix selection#deleteLine (#2813) Maksim Horbachevsky

## 0.3.9 (August 11, 2022)

Most notably:
- Added playground Figma embed and AutoEmbed plugin
- LinkNode target and rel support
- Many bugfixes

Commits:
- No nullish LinkNode props (#2818) Gerard Rovira
- Fix collapsed selection on links (#2817) Gerard Rovira
- prevent button from submitting forms (#2811) Gerard Delmàs
- Fixed flow return type for TableOfContents plugin (#2802) Karam Qaoud
- Update editor-state.md (#2808) William Cary
- Fix nested editors in collab (#2781) Dominic Gannaway
- chore: add some declare global (#2804) 子瞻 Luci
- Fix selection adjustment after text match transformer (#2795) Maksim Horbachevsky
- Inject DevTools Script in Browser Extension (#2778) Will
- Fix inserting nodes next to top level decorators (#2796) Maksim Horbachevsky
- chore(auto-link-plugin): fix invariant message for node registration check (#2790) Eric Charles
- Fixing comments list scrolling issue (#2789) Ebad
- Fix internal build error (#2787) John Flockton
- fix: dropdown icon css (#2786) Adithya Vardhan
- chore: Move useCollaborationContext to dedicated file (#2777) Thomas Sauques
- chore(lexical-playground): typos, improved build (#2780) Yaroslav Kiliba
- make importJSON static in test node (#2784) Acy Watson
- fix(lexical): ts expect error (#2776) 子瞻 Luci
- Fix documentation typos (#2774) Lyle Denman
- fix: Single anchor element per LexicalTypeaheadMenuPlugin instance (#2768) Thomas Sauques
- Node/GridSelection docs (#2773) Gerard Rovira
- Add Figma Embed to Playground (#2705) Tyler Bainbridge
- Selection#formatText to retain selection and handle all text nodes (#2770) Maksim Horbachevsky
- Fixed scrolling bar view (#2772) Karam Qaoud
- Add LexicalAutoEmbedPlugin and (Playground)AutoEmbedPlugin. (#2704) Tyler Bainbridge
- Bug: Undo command after creating a Quote removes text after Quote element (https://github.com/meta/lexical/issues/2750) (#2767) Alexandru Pavaloi
- Handle insertTranspose for beforeinput event (#2764) Maksim Horbachevsky
- Fix selection format for empty paragraphs (#2759) Maksim Horbachevsky
- Remove unused keys from evens and utils (#2763) John Flockton
- chore: fix aria-label typo (#2762) 子瞻 Luci
- feat: Replace select with dropdown for code (#2761) 子瞻 Luci
- Fix typo in community page (#2760) Joshua Chen
- Add initial editor state for collab example (#2749) Maksim Horbachevsky
- Table of contents style improvements (#2743) Karam Qaoud
- Highlight DOM Nodes onHover of Lexical DevTools Node (#2728) Will
- Tighten check on top level decorator nodes (#2746) John Flockton
- Remove unused markdown functions (#2747) John Flockton
- feat: Replace select with dropdown for font size and font family (#2441) Adithya Vardhan
- fix: Verify if there are text nodes before continue (#2616) Nahuel Veron
- Convert pasted Google Docs Title text into a Heading (#2729) Acy Watson
- Remove isCollapsed from selection onClick (#2727) John Flockton
- fix: cross button css in poll node (#2742) Adithya Vardhan
- fix: getTopLevelElement for decoratorNode (#2741) Adithya Vardhan
- fix: `timeoutId` type (#2735) Shanmughapriyan S
- fix: some typo (#2737) 子瞻 Luci
- docs: readme improvements (#2734) GJunior
- Bug: typo in Documentation. It should be ReactNode instead of React (https://github.com/meta/lexical/issues/2731) (#2732) Alexandru Pavaloi
- Added table of contents documentation (#2720) Karam Qaoud
- Fix: Minor Typo on Lexical Playground ActionsPlugin (#2717) Yamil García Hernández
- Excalidraw fixes (#2711) John Flockton
- Resolve selection for orphan selected children (#2677) Gerard Rovira
- feat(lexical-playground): prettier code (#2688) 子瞻 Luci
- Revert "Add E2E test for TableOfContentsPlugin (#2675)" (#2708) Gerard Rovira
- Add E2E test for TableOfContentsPlugin (#2675) Karam Qaoud
- OnChangePlugin ignoreInitialChange -> ignoreHistoryMergeTagChange (#2706) Gerard Rovira
- feat: Link node with target and rel (#2687) Andriy Chemerynskiy
- fix: check if options are empty (#2701) Adithya Vardhan
- Remove coverage reports (#2699) John Flockton
- Make includeHeaders a boolean (#2697) alinamusuroi
- fix(playground): fix rendering Exclidraw (#2694) Bryan
- Collapse and Expand DevTools Tree Nodes (#2679) Will
- fix(lexical-playground): LexicalTypeaheadMenuPlugin import (#2689) Elvin Dzhavadov
- Fix VALID_TWITTER_URL to allow underscores. (#2690) hiraoka
- fix: path to icons (#2683) Adithya Vardhan
- Fixed typo (#2678) SalvadorLekan
- Separate `@lexical/code` into more atomic modules (#2673) John Flockton
- fix(lexical-list): remove list breaks if selection in empty (#2672) 子瞻 Luci
- Conditionally utilize `startTransition` if it's present (#2676) Jack Hanford
- chore(lexical-playground): make directory clear (#2674) 子瞻 Luci

## 0.3.8 (July 20, 2022)

Lots of bug fixes.

Introduces TypeaheadPlugin and associated primitives, which consolidate the implementation of all such functionality (mentions and component picker) and create a base to build similar typeahead functionality from.

Introduces TableOfContents plugin for easier navigation of long-form documents. Available in the playground in the settings menu (bottom-left corner).

Introduces a "clipboard viewer" functionality in the local dev environment. When active, it shows the clipboard content the last time the paste event was fired with the editor focused.

- Remove default styling imports on HTML paste (#2663) Acy Watson
- fix(lexical-playground): code lang display (#2658) 子瞻 Luci
- chore(lexical-playground): remove files that should not be submitted (#2662) 子瞻 Luci
- Selection.extract fix (#2620) Acy Watson
- Specify the return type of getNearestNodeOfType. (#2651) hiraoka
- Autolink default protocol (#2654) Gerard Rovira
- fix(doc): RichTextPlugin placeholder (#2655) unvalley
- fix(lexical): calculate range selection formatting (#2643) 子瞻 Luci
- Add TableOfContentsPlugin (#2634) Karam Qaoud
- Port ASCII State Tree to Browser Extension (#2625) Will
- Fix markdown text matchers during md import (#2644) Maksim Horbachevsky
- fix(lexical): Japanese IME issue (#2623) 子瞻 Luci
- Remove comment box from footer (#2639) John Flockton
- Delete doc from ydocMap on unmount. Fixes init on re-mount (#2637) Maksim Horbachevsky
- feat: new way to delete comments and threads (#2570) Adithya Vardhan
- Lexical Typeaheads (#2534) Tyler Bainbridge
- Add $insertBlockNode (#2633) Gerard Rovira
- Add seperate flag for if script had loaded (#2628) John Flockton
- Fix Chrome types in Lexical DevTools (#2627) John Flockton
- Capture the expected payload type in commands (#2537) Patrik Åkerstrand
- fix unit test warning (#2618) Acy Watson
- fix(lexical-playground): fix toolbar-item button style bug in safari (#2621) 子瞻 Luci
- add docs (#2611) Acy Watson
- Add default value for undefined case in markdown transformers (#2453) Noah Cook
- Add PasteLog Plugin (#2609) Acy Watson
- Fix pasting inline code blocks (#2607) Maksim Horbachevsky

## 0.3.7 (July 6, 2022)

Lots of bug fixes and polish. Notably, the full text of minifed Lexical error codes can now be accessed via the [Lexical website](https://lexical.dev/docs/error?code=2).

- Update Browser Extension's Vite Config (#2540) Will
- fix: import color and vertical align info from html string (#2571) Adithya Vardhan
- Update PollNode.css (#2602) VelociRaptor
- Update package names (#2599) Acy Watson
- Ensure to call existing listeners only (not newly added ones) (#2573) Maksim Horbachevsky
- Added dragend to list of rootElementEvents (#2598) stuartrobinson3007
- Reverse MarkdownExport loop order to take TextMatchTransformers into account first (#2582) Lukas
- Fetch Lexical State Tree in DevTools App (#2510) Will
- chore: use keyboard shortcuts (#2580) Adithya Vardhan
- fix prettier Gerard Rovira
- Replace background images with pseudo classes to display checkboxes in playground (#2567) VelociRaptor
- Customize default focus position (#2591) Gerard Rovira
- Add missing dependencies (#2585) John Flockton
- Website error codes - lexical.dev/error/<code> (#2574) Gerard Rovira
- Use Vite server for E2E tests in CI (Fix windows CI failures) (#2584) Acy Watson
- feat(lexical-playground): copy button for @lexical/code (#2396) 子瞻 Luci
- fix: commenting issue after ts migration (#2558) Adithya Vardhan
- npm run changelog (#2561) Gerard Rovira
- fix: typo edtior to editor (#2560) Florent DUVEAU

## 0.3.6 (June 29, 2022)

lexical & @lexical/ packages:
- fix(lexical): Text with underline format is stripped out on paste (#2555) 子瞻 Luci
- Trigger readonly listener only when value has changed (#2550) Maksim Horbachevsky
- fix(lexical): deselecting a decorator node by clicking (#2554) 子瞻 Luci
- Remove wordwrap for tree view (#2551) John Flockton
- add docs for headless package (#2539) Acy Watson
- Normalize list children (#2509) Acy Watson
- Add ability to set format and detail by string type (#2547) John Flockton
- Pasting multi-line plain text into rich-text mode produces separate paragraphs (#2507) Maksim Horbachevsky
- Revert "Revert "fix: insert text after delete next to inline node (#2530)" (#2544)" (#2549) Gerard Rovira
- Revert "fix: insert text after delete next to inline node (#2530)" (#2544) Gerard Rovira
- fix: insert text after delete next to inline node (#2530) Patrik Åkerstrand
- Fix IME bug in `lexical-history` (#2501) John Flockton
- Export Klass from Lexical root (#2533) John Flockton
- Hide placeholder when readonly (#2511) Gerard Rovira
- remove utility types from all packages (#2529) John Flockton
- Improve markdown newline export/import (#2519) Maksim Horbachevsky
- Revisit formatText node selection (#2524) Gerard Rovira
- Fix $generateHtmlFromNodes to output whole editor contents if selection is null (#2504) yicrotkd
- Remove unnecessary comments (#2505) John Flockton
- fix(lexical): "selection.format" is not set correctly (#2502) 子瞻 Luci
- Fixed getStyleObjectFromRawCSS function to work with unformatted css (#2515) Karam Qaoud
- Fix image copy+paste (#2517) Dominic Gannaway
- Migrate to TS strict mode 6/n  (#2496) John Flockton
- fix(lexical): caret at wrong place when paste (#2465) 子瞻 Luci
- Fix infinite recursion in insertText in RangeSelection (#2490) Patrik Åkerstrand
- Update error message and docs (#2492) John Flockton
- Migrate to TS strict mode 5/n (#2488) John Flockton
- Fix composition bugs affecting intern (#2487) John Flockton
- Fix FF issue with composition (#2486) Dominic Gannaway
- Migrate to TS strict mode 3/n  (#2482) John Flockton
- Fix Flow rewrite imports script (#2477) John Flockton
- Migrate to TS strict mode 2/n (#2469) John Flockton
- Inserting inline elements (#2474) Maksim Horbachevsky
- Fix component/plugin names in get started section (#2472) Aleš Menzel
- Revert "add e2e tests for MaxLength plugin (#2466)" (#2467) Gerard Rovira
- add e2e tests for MaxLength plugin (#2466) Adithya Vardhan
- Fix can format backwards when at first text node boundary (#2445) Gerard Rovira
- Fix button--outline hover color dark mode (#2462) M. Zakiyuddin Munziri
- Migrate to TS strict mode 1/n (#2458) John Flockton
- renamed character styles popup plugin (#2456) Strek

Playground:
- Flower size (#2527) Gerard Rovira
- fix(lexical-playground): Resizing is not consistent on mobile (#2518) 子瞻 Luci
- fix(lexical-playground): Floating toolbar displayed on composition (#2506) 子瞻 Luci
- chore(lexical-playground): remove redundant code (#2497) 子瞻 Luci

Docs:
- add docs for headless package (#2539) Acy Watson
- tiny typo fix (#2514) Hadi El-Yakhni

Infra:
- Update e2e test docs and run-all script (#2522) yicrotkd
- Fix Windows CI Runs (#2513) Acy Watson
- Deploy Lexical prod build to Vercel (#2476) Gerard Rovira
- CI check against prod bundle (#2460) Gerard Rovira
- shared PKG to cleanup (#2463) Gerard Rovira

## 0.3.5 (June 16, 2022)

- Fix bad warnOnlyOnce minification (#2448)
- add missing flow type (#2447)

## 0.3.4 (June 16, 2022)
- Customizable DecoratorBlockNode via theme (#2387)
- initializeEditorState on LexicalComposer (#2425)
- Revert "Prevent dispatching redundant can undo/redo commands (#2394)" (#2440)
- Improve `Spread` type (#2434)
- Improve text mutations around selection format changes (#2433)
- Remove redundant newlines (#2431)
- fix: add styles on copy (#2427)
- Fix exposed private methods (#2429)
- Fix backspace bug with non-RangeSelection (#2416)
- Fix Android backspace bug (#2412)
- Fix orphan list item clipboard bug (#2407)
- Remove default json and node-type from DOM output. (#2404)
- Simplify clickable links checks (#2395)
- Prevent dispatching redundant can undo/redo commands (#2394)
- Editor instance toJSON should call toJSON method on editor state (#2390)

## 0.3.3 (June 9, 2022)

- Add stringified LexicalNodes to clipboard for lossless Lexical <-> Lexical copy and paste. (#2370)
- Fix bad target issue for backspace/delete (#2375)
- Improve nested editor propagation (#2367)
- Fix scrolling issues due to browser rounding bugs (#2350)
- Code cleanup, type definition and docs improvements

Playground
- Autocomplete v2 (#2343)
- Add collaboration support for commenting (#2376)

## 0.3.2 (June 6, 2022)

- added typing for ListItemNode.setChecked, export ListNodeTagType (#2335)
- Fix copy + paste in plain text (#2342)
- Remove process.env (#2338)

## 0.3.1 (June 3, 2022)

- Fix link toggle bug (#2331)
- Enable copy+paste on NodeSelection (#2327)
- Add default exportDOM and importDOM methods (#2324)
- Disable checklist items in readOnly mode (#2321)

## 0.3.0 (June 2, 2022)

> Note: this release contains a number of breaking changes.

### Major Changes
- JSON parsing has changed from previous versions when serializing/parsing EditorState. See https://lexical.dev/docs/concepts/serialization.
- Custom nodes that do not implement `importDOM`/`exportDOM`/`importJSON`/`exportJSON` may trigger a warning in DEV.
- Imports from the Lexical npm packages that were previously default exports are now all named exports.

### All Changes
- Fix various JSON/HTML issues (#2317)
- Add includeHeaders argument to INSERT_TABLE_COMMAND (#2300)
- 02cb62f8 Fix invariant and update codes (#2315)
- 6665c41c Stengthen onClick conditional (#2314)
- 099376fa fix mispositioning of treeview caret (#2309)
- c7191cc7 Remove unstable JSON serialization functions + unify copy+paste to be HTML (#2241)
- 52c3d325 Normalize decorator warnings (#2291)
- 3970b95b Improve DEV warnings for node methods (#2290)
- 048fccab move toggleLink to lexical/link (#2239)
- 6a01a8f3 Revise $hasUpdateTag (#2281)
- 2f78eeb4 Improve scroll plugin (#2282)
- eadd6dba Expose $getUpdateTags and $addUpdateTag (#2279)
- eeccb4dd Improve copy + paste logic (#2276)
- 06cac8e8 Fix bug in $createNodesFromDOM (#2275)
- f6d4fa1a Simplify runtime logic (#2272)
- 62f4052a Fix placeholder race conditions on load (#2270)
- 2ff67df4 Provide legacy editor state JSON conversion (#2269)
- b69f8df5 fix(code-block): move to start/move to end (#2257)
- 65ebc8d9 Rename $rootTextContentCurry -> $rootTextContent (#2018)
- 4e81bd30 Alter sequence for commitPendingUpdates (#2262)
- a0f7c0d2 Fix bug in trimTextContentFromAnchor (#2265)
- 018083f8 Check for frozen selection only on dev env (#2264)
- 82f4365a Move HTML<->Lexical functions to new package, @lexical/html. (#2246)
- e0ad392f Expose $parseSerializedNode (#2253)
- 584b8460 feat: drop down keyboard navigation (#1985)
- 90aad493 Add MaxLengthPlugin (#2254)
- 94673423 Trim surrounding whitespace before applying text formatting during markdown export (#2251)
- 77f1d594 Expose RootNode to be used in node transform (#2243)
- eb411fd7 Rename insert text command (#2242)
- 3b7e6846 Skip underscores for links (non-intraword format) (#2191)
- d411cce8 Add missing types (#2225)
- 8d549259 Support Strikethrough and italic paste from Google Docs (#2220)
- 71824d1b Fix text replacement event handling (#2203)
- 97acadd3 Ensure selection is not prematurely nulled out on blur (#2158)
- 4229de03 Improve useDecorators sequencing (#2200)
- 21a9d456 Adjust selection to be after decorator node when moving selection to the end of decorator/linebreak (#2162)
- 92237d6f add runtime check for list node and list item node (#2196)
- 91ba4725 Remove default exports from synced packages (#2193)
- bf4ed74a Fix Safari IME issues (#2185)
- cfc1cf62 Ensure window.event is valid (#2184)
- ebbedbbc Delete unused variable dfsAncestor (#2173)
- 29bcd493 Add utility types as dep (#2177)
- d83515c4 Update LexicalMarkdownShortcutPlugin.d.ts (#2160)
- bccd5402 Replace element node with list item instead of appending. Fix #2142 (#2146)

## 0.2.9 (May 11, 2022)

- Fix a breaking change to the NPM release (#2144)

## 0.2.8 (May 11, 2022)

- Migrate more packages to TypeScript (#2135)
- Fix several TypeScript type bugs (#2116)
- Fix several Markdown export bugs (#2136m #2137, #2139)

## 0.2.7 (May 9, 2022)

- Fix Firefox composition bug with emojis (#2109)
- Add a cache for selection.getNodes() (#2088)
- remove root style from theme (#2084)
- Fix character styles position + caret color (#2080)
- Remove TextNode __marks (#2022)
- Move isComposing to TextNode (#2032)
- Markdown import/export/shortcuts (#1998)
- Improve Lexical -> HTML and Lexical -> Lexical Copy and Paste Data Model Conversion (#1996)
- Headless editor mode (#2046)
- Checklist support (#2050)
- Type definitions fixes (#2076, #2030, #2023, #2028)
- Adding support for parsed JSON in addition to stringified JSON (#2055)
- Remove root style from theme (#2084)
- Fix character styles position + caret color (#2080)
- Multiple fixes for node insertion and selection
- Documentation updates

## 0.2.5 (April 28, 2022)

- Add TextMarks to TextNode (#1912)
- Fix various collab bugs with lists (#1984)
- Fix cached getTextContent() to reflect new lines (#1993)
- Fix equation node handling on Android (#1968)
- Fix formatting on embeds (#1963)
- Improve multi element indentation - added ElementNode.canIndent (#1982)
- Fix bugs around pressing the enter key in Safari (#1943)
- Fix delete empty lines on tables (#1905)
- Fix copy-paste format loss (#1913)
- Fix memory leak with EditorContext (#1767)
- Fix various selection issues on node boundaries (#1917)
- Fix some .js.flow and d.ts types

## 0.2.4 (April 21, 2022)

- Add subscript/superscript elements to TextNode (#1903)
- Do not reconcile selection during readOnly (#1900)
- Add embed block to playground (#1895)
- Fix list outdent & indent bug (#1883)
- Excalidraw fixes (#1871)
- Updates to type definitions for Flow and TS
- Updates to documentation

## 0.2.3 (April 19, 2022)

- Fix bug in lists causing extra list items to be appended in some cases. (#1802)
- Fix double selection issue in collab (#1856)
- Add KEY_MODIFIER_COMMAND (#1859)
- Fix bug with alignment for root level decorator nodes v2 (#1867)
- Fix issue with inserting paragraphs between text nodes. (#1864)

## 0.2.2 (April 18, 2022)

- Command priorities are now constants exposed by lexical
- More fixes to Android GBoard
- Fixed some any d.ts types

## 0.2.1 (April 14, 2022)

- Fix selection issue with insertNodes
- Fix rich text align for multiple nodes
- Improve CodeBlock selection escaping
- Fix detection of iOS browser
- Fix Ctrl+H Delete backward
- Fix type of children in TypeScript declarations
- Fix android GBoard issues
- Various other fixes and improvements

## 0.2.0 (April 13, 2022)

- Remove DecoratorNode state
- Redefine TS React.Node type
- Add markdown indented list support
- Fix IME issue when applying text format

## 0.1.21 (April 12, 2022)

- Add line numbers in Code Highlight plugin.
- Remove top-level document reference to fix SSR.
- Show highlight language over code block
- Fix bug in RangeSelection.is that was causing incorrect formatting.
- Improve copy/paste for Tables and Lists
- Handle RangeSelection Containing Partial Table Selection

## 0.1.20 (April 7, 2022)

- Fix build issue with @lexical/code
- Add $getNearestBlockElementAncestorOrThrow helper
- Fix issues related to getting the wrong element ancestor in certain rich text features
- Improve table resizing

## 0.1.19 (April 7, 2022)

- Fix import issue in @lexical/list
- Fix incorrect types in @lexical/dragon

## 0.1.18 (April 6, 2022)

- Fix bad build

## 0.1.17 (April 6, 2022)

- Fix some outstanding issues with the textcontent listener and the removal of linebreaks.
- Add useLexicaTextEntity hook for using TextEntity in React.
- Add a warning when cloned nodes might unexpectedly refer to the pending editor state
- Add support for keyboard selection in Tables.
- Rename add* APIs to register* (e.g., addUpdateListener -> registerUpdateListener)
- Deprecate editor prop in Lexical Composer
- Reorganize code, creating several new packages: @lexical/code, rich-text, plain-text, dragon, history, link, overflow, markdown
- Move withSubscription to @lexical/utils
- Move command types out of listener callbacks and makes them an argument to registerCommand
- Add createCommand for better command payload typing
- Rename execCommand to dispatchCommand
- Add id prop to LexicalContentEditable
- Add basic support for copying and pasting tables.
- Various bug fixes and performance improvements

## 0.1.16 (March 17, 2022)

- Fix scrolling regression.
- Add missing dependency in lexical-react.

## 0.1.15 (March 16, 2022)

- Improve composition on Firefox
- Splits helper code into several smaller packages.
- Fixes clipboard behavior on Firefox.
- Fix hashtag with adjacent non-simple text node
- Rename addTransform to addNodeTransform
- Fix copy & paste issue

## 0.1.14 (March 04, 2022)

- Added TableCellHeaderStates to enable table header customization.
- Fixes to composition for WebKit.
- Fixes to HashtagPlugin destroy behavior.
- SSR fixes.

## 0.1.13 (March 02, 2022)

- Moved appropriate NPM peer dependencies to dependencies. I.e. @lexical/clipboard will now be fetched automatically when using @lexical/react.
- Simplified LexicalNestedComposer props to inherit parent when possible.
- SSR fixes.

## 0.1.12 (February 28, 2022)

- Added TypeScript definitions for lexical and @lexical/react
- LexicalComposer and createEditor now take a mandatory onError prop.
- createEditor can now take an optional readOnly prop.
- Moved LexicalEventHelpers to @lexical/clipboard.
- Minor selection fixes.

## 0.1.11 (February 24, 2022)

- Added GridSelection to support table selection. Selection is now `null | RangeSelection | GridSelection | NodeSelection`.
- The editor now natively supports read only mode. Use `editor.setReadOnly(boolean)` and `editor.isReadOnly()` to find the read only mode.
- An additional listener has been added to support listening to readonly changes. Use `editor.registerListener('readonly', value => {... })` to react to read only mode changes.
- The BootstrapPlugin has been removed. Instead now use the `initialEditorState` prop on either the PlainTextPlugin or RichTextPlugin to initialize editor state.

## 0.1.10 (February 22, 2022)

- Added NodeSelection to support multiple non-adjacent node selection. Selection is now `null | RangeSelection | NodeSelection`. Upgrade note: `selection !== null` -> `$isRangeSelection(selection)`.
- HTML to DOM conversion has been to moved to the nodes themselves. Nodes now take an optional `static convertDOM(): DOMConversionMap | null`.
- When onError is not passed to `createEditor({onError})` errors will now throw by default. Also, removed `registerListener('error')`.
- Fixed BootstrapPlugin race condition.

## 0.1.9 (February 18, 2022)

- Added `registerListener('mutation', Class<LexicalNode>, Map<NodeKey, NodeMutation>)` to track created/destroyed nodes. `NodeMutation = 'created' | 'destroyed'`
- Removed `$log()`.
- Moved TableNode/Row/Cell to its own `@lexical/table` package.
- Composition fixes.

## 0.1.8 (February 11, 2022)

- `Lexical{Plain/Rich}TextPlugin` and `DEPRECATED_use{Plain/Rich}TextPlugin` no longer create a ParagraphNode for you. This logic has been decoupled into a separate plugin <BootstrapPlugin />. The Bootstrap plugin also accepts an initialPayloadFn and clearEditorFn for custom initialization (i.e. edit behavior from server data). `<BootstrapPlugin /> <RichTextPlugin .. />`. If you're using the `DEPRECATED_{Plain/Rich}Text` version you may also want to copy-paste this hook and run it before the RichText initialization - https://github.com/meta/lexical/blob/main/packages/lexical/src/__tests__/utils/DEPRECATED__useLexicalBootstrap.js
- Bugfixes.
