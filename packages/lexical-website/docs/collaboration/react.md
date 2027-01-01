---
sidebar_position: 1
---

# React

:::note

This page uses `@lexical/yjs`, the Yjs 13 binding. For a new editor on Yjs
14, see [Yjs 14 (`@lexical/y`)](./y.md): a separate binding with its own
document layout, set up as an extension (`YCollabExtension`) rather than
with `LexicalCollaborationPlugin`. A document uses one binding or the other.

:::

Lexical provides `LexicalCollaborationPlugin` and `useCollaborationContext` hook within `@lexical/react` to accelerate creation of the collaborative React backed editors.
This is on top of the Yjs bindings provided by `@lexical/yjs`.


:::tip

Clone [Lexical GitHub repo](https://github.com/meta/lexical), run `pnpm i && pnpm run start` and open [`http://localhost:3000/split/?isCollab=true`](http://localhost:3000/split/?isCollab=true) to launch playground in collaborative mode.

:::

## Getting started

This guide is based on [examples/react-rich](https://github.com/meta/lexical/tree/main/examples/react-rich) example.

**Install minimal set of the required dependencies:**
```bash
$ npm i -S @lexical/react @lexical/yjs lexical react react-dom y-websocket yjs
```

:::note

`y-websocket` is the only officially supported Yjs connection provider at this point. Although other providers may work just fine.

:::

**Get WebSocket server running:**

This allows different browser windows and different browsers to find each other and sync Lexical state. On top of this `YPERSISTENCE` allows you to save Yjs documents in between server restarts so clients can simply reconnect and keep editing.

```bash
$ HOST=localhost PORT=1234 YPERSISTENCE=./yjs-wss-db npx y-websocket
```

**Get basic collaborative Lexical setup:**

```tsx
import { useCallback } from 'react';

import {$getRoot, $createParagraphNode, $createTextNode} from 'lexical';
import {LexicalCollaboration} from '@lexical/react/LexicalCollaborationContext';
import {LexicalComposer} from '@lexical/react/LexicalComposer';
import {ContentEditable} from '@lexical/react/LexicalContentEditable';
import {LexicalErrorBoundary} from '@lexical/react/LexicalErrorBoundary';
import {RichTextPlugin} from '@lexical/react/LexicalRichTextPlugin';
import {CollaborationPlugin} from '@lexical/react/LexicalCollaborationPlugin';
import * as Y from 'yjs';
import {$initialEditorState} from './initialEditorState';
import {WebsocketProvider} from 'y-websocket';

function Editor() {
  const initialConfig = {
    // NOTE: This is critical for collaboration plugin to set editor state to null. It
    // would indicate that the editor should not try to set any default state
    // (not even empty one), and let collaboration plugin do it instead
    editorState: null,
    namespace: 'Demo',
    nodes: [],
    onError: (error: Error) => {
      throw error;
    },
    theme: {},
  };

  const getDocFromMap = (id: string, yjsDocMap: Map<string, Y.Doc>): Y.Doc => {
    let doc = yjsDocMap.get(id);
  
    if (doc === undefined) {
      doc = new Y.Doc();
      yjsDocMap.set(id, doc);
    } else {
      doc.load();
    }

    return doc;
  }

  const providerFactory = useCallback(
    (id: string, yjsDocMap: Map<string, Y.Doc>) => {
      const doc = getDocFromMap(id, yjsDocMap);

      return new WebsocketProvider('ws://localhost:1234', id, doc, {
        connect: false,
      });
    }, [],
  );

  return (
    <LexicalCollaboration>
      <LexicalComposer initialConfig={initialConfig}>
        <RichTextPlugin
          contentEditable={<ContentEditable className="editor-input" />}
          placeholder={<div className="editor-placeholder">Enter some rich text...</div>}
          ErrorBoundary={LexicalErrorBoundary}
        />
        <CollaborationPlugin
          id="lexical/react-rich-collab"
          providerFactory={providerFactory}
          shouldBootstrap={true}
        />
      </LexicalComposer>
    </LexicalCollaboration>
  );
}
```

**Initial editor content:**

Both collaboration plugins read existing content when they mount, even if the provider has already synced. Leave `editorState: null` so the shared document supplies the initial content.

If you wire up a v1 binding without React, call `syncYjsStateToLexical(binding, provider)` from `@lexical/yjs` once, right after registering the `observeDeep` listener, whether or not the provider has connected yet. An empty shared root leaves the editor untouched. Use `syncYjsChangesToLexical` for subsequent changes.

Before bootstrapping, pass the shared Yjs root to `hasYjsRootContent`. It counts named slots as content even when the root has no ordinary children. A v1 binding wraps the shared root, while a v2 binding exposes it directly:

```ts
import {hasYjsRootContent} from '@lexical/yjs';

hasYjsRootContent(v1Binding.root.getSharedType());
hasYjsRootContent(v2Binding.root);
```

In a production environment, you should bootstrap the editor's initial content on the server. If bootstrapping was left to the client and two clients connected at the same time, they could both try to initialize the content resulting in document corruption.

Using the `withHeadlessCollaborationEditor` function from the [FAQ](faq.md) page, you can create a bootstrapped `Y.Doc` with the following:

```tsx
import type {CreateEditorArgs} from 'lexical';

import {$getRoot, $createParagraphNode} from 'lexical';
import {Doc} from 'yjs';

import {withHeadlessCollaborationEditor} from './createHeadlessCollaborativeEditor';

function createBootstrappedYDoc(nodes: CreateEditorArgs['nodes']): Doc {
  return withHeadlessCollaborationEditor(nodes, (editor, binding) => {
    editor.update(() => {
      $getRoot().append($createParagraphNode());
    }, {discrete: true});
    // binding.doc is the Doc the editor synced into
    return binding.doc;
  });
}
```

If you're simply following the above example to play around in a local dev environment, then you can add the following props to `CollaborationPlugin` to initialize the editor state client-side:

```tsx
// Dev-testing only, do not use in real-world cases.
initialEditorState={$initialEditorState}
shouldBootstrap={true}
```

## See it in action

Source code: [examples/react-rich-collab](https://github.com/meta/lexical/tree/main/examples/react-rich-collab)

<iframe width="100%" height="600" src="https://stackblitz.com/github/meta/lexical/tree/main/examples/react-rich-collab?embed=1&file=src%2FApp.tsx&terminalHeight=0&ctl=1&showSidebar=0&devtoolsheight=0&view=preview" sandbox="allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-presentation allow-same-origin allow-scripts"></iframe>

## Sharing one Yjs document between editors

By default a binding uses the `XmlText` shared type named `root` on the Yjs
`Doc`, so each editor needs its own document. Two options let several editors
live in one document instead, which is what applications like collaborative
sticky notes or comment threads usually want:

- `rootName` picks a different top-level shared type, one per editor:

```jsx
<CollaborationPlugin
  id={`note-${noteId}`}
  providerFactory={providerFactory}
  rootName={`note-${noteId}`}
  shouldBootstrap={true}
/>
```

- `getXmlText` resolves the root yourself, for roots that are not top-level
  shared types (for example an `XmlText` stored in a `Y.Map`). It takes
  precedence over `rootName`:

```jsx
const getXmlText = useCallback(
  (doc) => doc.getMap('notes').get(noteId),
  [noteId],
);

<CollaborationPlugin
  id={`note-${noteId}`}
  providerFactory={providerFactory}
  getXmlText={getXmlText}
  shouldBootstrap={true}
/>
```

Give each editor its own `id`, as above: the `id` keys the document map and the
remote-cursor highlight registry, both of which are shared across the page, so
two editors mounted under one `id` overwrite each other's entries.

Both options are also available on `createYjsBinding` for non-React usage.

:::warning

The root is chosen when the binding is created, and a mounted editor cannot be
repointed at another root: changing `rootName` or `getXmlText` afterwards has no
effect. To switch documents, remount the **editor** — put a `key` that changes
with the document on the component that owns the `LexicalComposer`. Remounting
only the plugin is not enough: the editor would keep the previous document's
content and write it into the newly selected root.

:::

`getXmlText` runs while the binding is constructed, before the provider has
synced, so it has to resolve the root from whatever the local `Doc` holds at
that moment — reaching into a `Y.Array` that the server has not sent yet throws.
Either mount the editor only once the note exists locally, or have the callback
create the missing shared type. Write it to be idempotent: it can run more than
once for one editor (React StrictMode double-invokes render, and a remount
builds a new binding), and a callback that unconditionally stores a new
`XmlText` would throw away what the previous call stored.

The returned `XmlText` is checked to be an `XmlText` that is integrated into the
document; that it is not already driving another live binding is yours to
guarantee, since a second binding over one root takes over the collab nodes
cached on its shared types.

The experimental `CollaborationPluginV2__EXPERIMENTAL` (and
`createBindingV2__EXPERIMENTAL`) take the same two options, except that its
root is an `XmlElement`, so the callback is named `getXmlElement`. Create that
element as `new Y.XmlElement()` without a `nodeName`, which is how the root is
recognized.

## Building collaborative plugins

[Lexical Playground](https://playground.lexical.dev/) features set of the collaboration enabled plugins that integrate with primary document via `useCollaborationContext()` hook. Notable mentions:

- [`CommentPlugin`](https://github.com/meta/lexical/tree/main/packages/lexical-playground/src/plugins/CommentPlugin) - features use of the separate provider and Yjs room to sync comments.
- [`ImageComponent`](https://github.com/meta/lexical/blob/main/packages/lexical-playground/src/nodes/ImageComponent.tsx) - features use of the `LexicalExtensionEditorComposer` for its nested caption editor.
- [`PollOptionComponent`](https://github.com/meta/lexical/blob/main/packages/lexical-playground/src/nodes/PollComponent.tsx) - showcases poll implementation using `name` from the collaboration context.
- [`StickyComponent`](https://github.com/meta/lexical/blob/main/packages/lexical-playground/src/nodes/StickyComponent.tsx) - features use of the `LexicalExtensionEditorComposer` for its nested editor as well as sticky note position real-time sync.

:::note

While these "playground" plugins aren't production ready - they serve as a great example of collaborative Lexical capabilities as well as provide a good starting point.

:::

## Custom node property syncing

`@lexical/yjs` syncs custom node properties by constructing a fresh node instance and inspecting its **own enumerable properties**. This means every property that should be synced across peers must be assigned in the constructor, even if the initial value is `undefined`.

:::warning

Declaring a class property with TypeScript's optional syntax (`foo?: Type`) does **not** guarantee the property exists as an own enumerable property on the instance. Under TypeScript's default compilation settings (target < ES2022 without `useDefineForClassFields`), such declarations produce no initialization code.

:::

### What to do

Always initialize every node property in the constructor. Conditional initialization such as `if (someValue !== undefined) this.__someValue = someValue` is not enough, because the default construction path still needs to create the property.

For example:

```ts
// ✅ Correct — property is guaranteed to be an own property
class MyNode extends ElementNode {
  __someValue: string | undefined;

  constructor(someValue?: string, key?: NodeKey) {
    super(key);
    this.__someValue = someValue; // explicitly initialized
  }
}
```

```ts
// ❌ Incorrect — property may not exist as an own property
class MyNode extends ElementNode {
  __someValue?: string; // optional syntax without initialization

  constructor(key?: NodeKey) {
    super(key);
    // __someValue is never assigned → won't be synced via yjs
  }
}
```

If you use [`NodeState`](../concepts/node-state.md) for your custom properties, this concern does not apply. `NodeState` values are synced correctly without relying on constructor-created enumerable properties.

## List items that hold blocks

An editor with `ListItemBlocksExtension` (`@lexical/list`) has list items
that hold blocks: `li > paragraph block*`, the item's text in its first
paragraph (its head). An editor without it has list items that hold their
text directly: `li > inline*`. Collaboration v1 and v2 let both kinds of
client share one document, and open every document written before the
extension existed, with no migration:

- **Plain items are stored alike.** A client with the extension stores the
  head paragraph's content as the item's own content, which is exactly how a
  client without it stores an item's text. Opening an existing document
  writes nothing, editing an item writes only that edit, and an item's
  concurrent edits from either kind of client are kept. The same holds for
  any node class that declares a `head` in `$config`.
- **Blocks after the head are stored after the item's text,** as children of
  the item's shared type. A client without the extension reads them as
  blocks inside the item's text and does not keep them that way: with
  `NodeStructureExtension` it flattens them as soon as it edits the item (a
  paragraph joins the text as a new line, other blocks move out of the
  list), and a v2 client unwraps a paragraph when it reads one. So blocks in
  items are gated per document. Until you mark a document with
  `allowListItemBlocks__EXPERIMENTAL(root)`, a client with the extension
  stores no new block in an item. A block added to an item is handled as an
  item without blocks handles it: a paragraph right after the item's text
  joins it as a new line, and any other block moves out of the list, after
  the item. Blocks the document already holds in an item are read and left
  alone. A line of the item's text that follows a block (see below) and could
  no longer be stored as one, because that block is removed or the line gets
  an alignment of its own, is handled the same way: it joins the item's
  text, or moves out of the list. The join replaces the block with a line
  break in place, so a collaborator's typing in the line at the same moment
  is kept where it was typed (two clients that both remove the block leave
  an extra line break). The move copies the line's text, since Yjs has no
  move, so it is unsafe when anyone edits the line at the same moment:
  typing in a line that is moved out of the list is lost in v2 (in v1 it is
  left in the item as a line of its own). This needs a document not marked
  for blocks in items that holds text after a block in an item, which only
  clients without the extension write; the clients always converge.

Mark a document once every client that opens it registers
`ListItemBlocksExtension`. `root` is the binding's root shared type: the
`XmlText` of a v1 binding (`binding.root.getSharedType()`), the `XmlElement`
of a v2 binding (`binding.root`). The mark is one Yjs write.
`areListItemBlocksAllowed__EXPERIMENTAL(root)` reads it.

The gate belongs to the binding. Call
`destroyBinding__EXPERIMENTAL(binding)` when a binding is no longer synced
(the React collaboration plugins do; v1's `binding.root.destroy(binding)`
does too); otherwise the editor keeps moving blocks out of its list items
after collaboration ends. To use a binding again after that (a remount, as
React's StrictMode does in development), call
`registerBinding__EXPERIMENTAL(binding)` before the editor's next update; the
React collaboration plugins do it when they mount. Creating a binding
registers it and rewrites nothing an editor already holds.

```ts
import {allowListItemBlocks__EXPERIMENTAL} from '@lexical/yjs';

// Every client of this document now has ListItemBlocksExtension.
allowListItemBlocks__EXPERIMENTAL(binding.root.getSharedType()); // v1
allowListItemBlocks__EXPERIMENTAL(binding.root); // v2
```

How a client with the extension reads an item: an item whose only child is
a nested list has no head; an item whose first child is a stored paragraph
reads that paragraph as its head; otherwise the inline content before the
first block (possibly none) is the head. Inline content after a block, which
a client without the extension can write, reads as another paragraph and is
edited in place. An empty head followed by a paragraph is stored as an empty
paragraph of its own, so that it does not read back as that paragraph.

In collab v1, text a collaborator types at the very end of an item's text
while another adds the item's first block at that place can be ordered after
the block. It is kept, as a line of the item after the block.

Collab v1 and v2 have no move, which bounds what concurrent edits keep in
items that hold blocks:

- **Unsafe: turning an item that holds blocks into other blocks while a
  collaborator edits its blocks.** Removing the list (`$removeList`) or
  making the item's text a heading (`$setBlocksType`) re-creates the item's
  text and every block after it outside the list, so whatever a collaborator
  types in those blocks at the same moment is lost. Items without blocks
  lose typing in their text the same way, but an item that holds blocks puts
  far more content at risk.
- **Removing a block loses typing in it (delete wins).** Enter or Backspace
  in an item's empty last block removes that block, so a collaborator's
  typing in it at the same moment is lost, as when any block is removed while
  someone types in it.
- **Removing an item's block keeps blocks a collaborator adds.** An item is
  never removed because its blocks are, so a heading a collaborator appends
  while another removes the item's last block is kept.

The clients converge in every case.

Why not convert the document instead: rewriting every item as
`li > paragraph` would copy the text of items nobody edited (losing a peer's
concurrent typing in them), and clients without the extension would then
see a paragraph in every item and flatten it back, so the two kinds of
client would rewrite each other's items. Storing the head as the item's own
content needs no conversion and no coordination for plain items, and the
per-document mark makes blocks in items an explicit decision.

The experimental `@lexical/y` binding stores list items that hold blocks in
its own format: see [its documentation](./y.md).

## Yjs providers

Setting up the communication between clients, managing awareness information, and storing shared data for offline usage is quite a hassle. Providers manage all that for you and are the perfect starting point for your collaborative app.

See [Yjs Website](https://docs.yjs.dev/ecosystem/connection-provider) for the list of the officially endorsed providers. Although it's not an exhaustive one.
