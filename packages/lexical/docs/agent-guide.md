# Lexical guide for coding agents

For building an app with `lexical` from npm. It describes the version it ships
with. Lexical is 0.x and changes often, so code from memory is often outdated.
When unsure of a name or signature, read the source: every package ships it, at
`node_modules/lexical/src` and `node_modules/@lexical/*/src`.

## What is current

| For | Use | Instead of |
| --- | --- | --- |
| An editor in React | `LexicalExtensionComposer`, with an extension from `defineExtension` at module scope | `LexicalComposer` (deprecated) |
| A feature | An extension in `dependencies`, such as `RichTextExtension`, or your own with `nodes` and `register` | A React plugin with a `useEffect` |
| A custom node's data | `$config()` with a `nodeSchema` at module scope | Handwritten `getType`, `clone`, `importJSON`, `exportJSON` |
| Extra data on any node | NodeState: `createState`, `$getState`, `$setState` | A field the node's class doesn't declare |
| Importing HTML | `defineImportRule` with `DOMImportExtension` | Static `importDOM()` |
| Reading in an event handler | `editor.read('latest', fn)` | `editor.getEditorState().read(fn)` |

An existing app may use the older APIs. They still work: follow the app, and
don't migrate it unless asked.

## Rules

1. **`$` functions and node methods run only inside** `editor.update()`,
   `editor.read()`, a node transform or a command handler, and synchronously:
   `await` first, then update. Start your own function's name with `$` if it
   needs to be called there.
2. **Command handlers and transforms are already in an update.** Call `$`
   functions directly. A nested `editor.update()` runs later, and
   `editor.read(fn)` forces a commit.
3. **A command handler returns `true` only when it did something.** Then no
   later handler runs, Lexical's own included. For a key, also call
   `event.preventDefault()`, or the browser acts on it too. With nothing to do,
   return `false` and don't call it. `COMMAND_PRIORITY_BEFORE_EDITOR` runs
   before the rich and plain text defaults; go higher only to run before
   another feature.
4. **Don't keep a node after its update**, in React state, a ref or a closure.
   Keep `node.getKey()`, call `$getNodeByKey(key)` in the next update, and
   handle `null`. Keys change on every load, so never save them.
5. **Check a node's type with its guard**, such as `$isTextNode(node)`. Never
   cast it, or compare `getType()`.
6. **`$getSelection()` can be `null`, a range or selected nodes.** A range can
   run backward and cover several blocks, so don't use only its `anchor`.
7. **Change nodes in place.** A new node from `$createTextNode` lacks the old
   one's format, style and state, and `splitText()` returns plain text nodes.
   Copy with `$copyNode(node)`.
8. **Register once and clean up.** Return the unregister function from
   `register` or `useEffect`; combine several with `mergeRegister`.
9. **One copy of `lexical` per app**, with every `@lexical/*` package at the
   same version. A library lists them in `peerDependencies`.

## Wrong and right

All of these type-check.

### A node's fields

```ts
import {
  $create,
  ElementNode,
  type LexicalNode,
  nodeSchema,
  stringValue,
  withField,
} from 'lexical';

// Wrong: the next edit of the node resets __label, and JSON leaves it out.
export class WrongCardNode extends ElementNode {
  __label = '';
  $config() {
    return this.config('wrong-card', {extends: ElementNode});
  }
}

// Right: the schema carries the field through edits, copies and JSON.
const cardSchema = nodeSchema<CardNode>()({
  label: withField(stringValue(), {field: '__label'}),
});
export class CardNode extends ElementNode {
  __label = '';
  $config() {
    return this.config('card', {extends: ElementNode, json: cardSchema});
  }
  getLabel(): string {
    return this.getLatest().__label;
  }
  setLabel(label: string): this {
    const self = this.getWritable();
    self.__label = label;
    return self;
  }
  createDOM(): HTMLElement {
    const dom = document.createElement('section');
    dom.title = this.__label;
    return dom;
  }
  // Update everything createDOM drew. Compare fields: a getter on `prev`
  // returns the new value.
  updateDOM(prev: this, dom: HTMLElement): boolean {
    if (prev.__label !== this.__label) {
      dom.title = this.__label;
    }
    return false;
  }
}
export function $createCardNode(label: string): CardNode {
  return $create(CardNode).setLabel(label);
}
export function $isCardNode(
  node: LexicalNode | null | undefined,
): node is CardNode {
  return node instanceof CardNode;
}
```

### A change from outside an update

```ts
import {$getNodeByKey, type LexicalEditor, type NodeKey} from 'lexical';
import {$isCardNode, type CardNode} from './CardNode';

// Wrong: `card` is from an earlier update and may be gone.
export function renameWrong(editor: LexicalEditor, card: CardNode) {
  editor.update(() => void card.setLabel('New'));
}

// Right
export function rename(editor: LexicalEditor, key: NodeKey) {
  editor.update(() => {
    const card = $getNodeByKey(key);
    if ($isCardNode(card)) {
      card.setLabel('New');
    }
  });
}
```

### A command

```ts
import {
  $getSelection,
  $isRangeSelection,
  COMMAND_PRIORITY_BEFORE_EDITOR,
  defineExtension,
  KEY_ESCAPE_COMMAND,
} from 'lexical';

export const CollapseExtension = defineExtension({
  name: '@my-app/collapse',
  register: editor =>
    editor.registerCommand(
      KEY_ESCAPE_COMMAND,
      event => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection) || selection.isCollapsed()) {
          return false; // Wrong: `true`. It takes Escape from every other handler.
        }
        event.preventDefault();
        // Wrong: editor.update(() => ...). This is already an update.
        selection.focus.set(
          selection.anchor.key,
          selection.anchor.offset,
          selection.anchor.type,
        );
        return true;
      },
      COMMAND_PRIORITY_BEFORE_EDITOR,
    ),
});
```

## Before you finish

- Type-check, and run ESLint with `configs.recommended` from
  `@lexical/eslint-plugin`, which finds `$` functions called in the wrong place.
- Run the feature. An editor from `buildEditorFromExtensions`
  (`@lexical/extension`) works in a plain Node script, and
  `editor.update(fn, {discrete: true})` commits at once. For a custom node,
  edit it twice, then save and load its JSON.

## More

- `node_modules/lexical/README.md` and each package's README
- `node_modules/lexical/CHANGELOG.md`: before an upgrade, apply each
  `Migration:` between the two versions
- https://lexical.dev/llms.txt: an index of the documentation
