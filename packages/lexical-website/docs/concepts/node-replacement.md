# Node Replacement

Node Replacement allow you to replace all instances of a given node in your editor with instances of a subclass.

## Use Case

:::note

In earlier versions of this documentation, "Node Replacement" was called "Node Overrides".
We've changed the name to match the terms used in the implementation.

:::

:::tip

If your use case only requires adding ad-hoc data to existing nodes, you may be able to use the [NodeState](node-state.md) API instead of subclassing and node replacement.

:::

Some of the most commonly used Lexical Nodes are owned and maintained by the core library. For example, ParagraphNode, HeadingNode, QuoteNode, List(Item)Node etc - these are all provided by Lexical packages, which provides an easier out-of-the-box experience for some editor features, but makes it difficult to override their behavior. For instance, if you wanted to change the behavior of ListNode, you would typically extend the class and override the methods. However, how would you tell Lexical to use *your* ListNode subclass in `ListExtension` instead of using the core ListNode? That's where Node Replacement can help.


Node Replacement allow you to replace all instances of a given node in your editor with instances of a different node class. This can be done through the `nodes` of an extension:

```ts
const CustomParagraphExtension = defineExtension({
  name: '@my-app/CustomParagraph',
  nodes: () => [
    // Don't forget to register your custom node separately!
    CustomParagraphNode,
    {
      replace: ParagraphNode,
      with: (node: ParagraphNode) => {
        return $createCustomParagraphNode();
      },
      withKlass: CustomParagraphNode,
    },
  ],
});
```
In the snippet above,
- `replace`: Specifies the core node type to be replaced. 
- `with`: Defines a transformation function to replace instances of the original node to the custom node.  
- `withKlass`: This option ensures that behaviors associated with the original node type work seamlessly with the replacement. For instance, node transforms or mutation listeners targeting ParagraphNode will also apply to CustomParagraphNode when withKlass is specified. Without this option, the custom node might not fully integrate with the editor's built-in features, leading to unexpected behavior.

Once this is done, Lexical will replace all ParagraphNode instances with CustomParagraphNode instances. One important use case for this feature is overriding the serialization behavior of core nodes. Check out the full example below.

## Replacing a node and keeping its type

A replacement class usually declares a type of its own (`'custom-paragraph'`), and its nodes serialize with it, so only an editor that registers it can read them. A replacement class may instead keep the type of the class it replaces: its `$config()` names the same type and `extends` that class.

```ts
class BlockListItemNode extends ListItemNode {
  $config() {
    return this.config('listitem', {children: 'block', extends: ListItemNode});
  }
}

const editor = createEditor({
  nodes: [
    ListNode,
    ListItemNode,
    {
      replace: ListItemNode,
      with: (node: ListItemNode) =>
        new BlockListItemNode(node.__value, node.__checked),
      withKlass: BlockListItemNode,
    },
  ],
});
```

It then takes the place of the replaced class under that type, and need not be listed in `nodes` on its own (listing it, or the replaced class, again changes nothing):

- the editor constructs it for `$create`, for the `$create*` factories of the replaced class, and for JSON of that type;
- its own `$config()` declarations and `$transform` apply, and node transforms and mutation listeners registered for the replaced class fire for it;
- its nodes serialize with the shared type, so an editor that does not register the replacement still reads them (as nodes of the replaced class).

This is how an editor opts in to a different shape of a node for all its nodes of that type, as [`ListItemBlocksExtension`](/docs/api/modules/lexical_list#listitemblocksextension) does for list items.

## Replacing TextNode

Replacing `TextNode` turns all of the editor's text into your subclass. Lexical
treats text as plain ("simple") text only when `TextNode.isSimpleText()`
returns true, and by default that is only true for nodes of the `text` type. A
replacement that [keeps that type](#replacing-a-node-and-keeping-its-type) is
therefore already simple text. If your replacement has a type of its own, then
unless it overrides `isSimpleText()`:

- when Lexical normalizes the document, it does not merge adjacent text that
  has the same format, style and NodeState, and it does not remove empty text;
- features that only work in simple text stay off, such as typeahead menus
  (`LexicalTypeaheadMenuPlugin`: mentions, the component picker), hashtags
  (`HashtagPlugin`) and automatic links (`AutoLinkPlugin`).

Override `isSimpleText()` so that such a replacement is simple text in normal
mode, the same way `TextNode` checks for its own `text` type and normal mode:

```ts
class CustomTextNode extends TextNode {
  // ...
  isSimpleText(): boolean {
    // 'custom-text' is the type this class registers
    return this.getType() === 'custom-text' && this.getMode() === 'normal';
  }
}
```

Keep both checks:

- **The type check.** Subclasses of `CustomTextNode` inherit this method. If
  you also have, for example, a hashtag node that extends `CustomTextNode`, it
  must not count as simple text. Otherwise normalization merges it with the
  text next to it, and the merged node takes the type of whichever node comes
  first: text before the hashtag absorbs it, and when the hashtag comes first,
  the text after it becomes part of the hashtag.
- **The mode check.** Without it, token and segmented text, such as mentions,
  would be simple text too: two mentions next to each other would be merged
  into one, and typeahead menus would open inside a mention.

Once your replacement is simple text, normalization merges two neighboring
replacement nodes whenever their mode, format, style and NodeState match, and
the merged node keeps only the surviving node's own fields. If your replacement
stores per-node data in a field of its own, keep that data in
[NodeState](./node-state.md) instead, which normalization compares before
merging, or keep such nodes apart with `toggleUnmergeable()`.

Other `TextNode` subclasses, such as `CodeHighlightNode`, are deliberately not
simple text.

## Node Replacement Example

This example demonstrates using Node Replacement to replace all `ParagraphNode` with a `CustomParagraphNode` that overrides `createDOM`.

[![Open in StackBlitz](https://developer.stackblitz.com/img/open_in_stackblitz.svg)](https://stackblitz.com/github/meta/lexical/tree/main/examples/node-replacement?file=src/main.tsx)

<iframe width="100%" height="600" src="https://stackblitz.com/github/meta/lexical/tree/main/examples/node-replacement?embed=1&file=src%2FApp.tsx&terminalHeight=0&ctl=1&showSidebar=0&devtoolsheight=0&view=preview" sandbox="allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-presentation allow-same-origin allow-scripts" title="Node Replacement Example"></iframe>
