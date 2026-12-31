# Node Cloning

Understanding how to properly clone and modify nodes is crucial for working with Lexical. This guide explains the different cloning mechanisms and when to use each one.

## Types of Node Cloning

Lexical provides several ways to clone nodes, each serving a different purpose:

1. `static clone()` - Internal API for state management
2. `$copyNode()` - Public API for creating new nodes
3. `$deepCopy()` - Public API for copying a node together with its subtree
4. `getWritable()` - Public API for node modifications

## The `clone` Method

### What is `clone`?

The `clone` method is a static method that creates the next version of a node. A node that declares [`$config()`](./nodes.mdx) has one synthesized for it and need not implement it — a hand-written `clone` is only required for a node that does not use `$config()`, or whose constructor has required arguments. Either way, it's important to understand that this is an **internal API** used by Lexical's state management system.

```typescript
class MyCustomNode extends ElementNode {
  __someData: string;

  constructor(someData: string, key?: NodeKey) {
    super(key);
    this.__someData = someData;
  }

  static clone(node: MyCustomNode): MyCustomNode {
    // ✅ Correct implementation
    return new MyCustomNode(node.__someData, node.__key);
  }
}
```

### When is `clone` Used?

1. **Internal State Management**
   - Used by Lexical internally
   - Part of the editor's state update system
   - Called by `getWritable()`

2. **Node Mutations**
   ```typescript
   // Example of a node method implementation
   class MyCustomNode extends ElementNode {
     // In the node's schema, so that an edit keeps it: see "Using getWritable".
     __data: string = '';

     setData(data: string): this {
       const self = this.getWritable();
       self.__data = data;
       return self;
     }
   }

   node.setData("new data");
   ```

### When NOT to Use `clone`?

```typescript
// ❌ Never do this
function $duplicateNode(node: MyCustomNode) {
  return MyCustomNode.clone(node); // Don't call clone directly
}
```

## The `afterCloneFrom` Method

### What is `afterCloneFrom`?

`afterCloneFrom(prevNode)` runs on every clone, right after it is constructed,
and copies over whatever the constructor did not. The base implementation
carries the node's links to its parent and siblings and its
[NodeState](./node-state.md), and `ElementNode` and `TextNode` carry their own
built-in properties such as format, style, and indent. A property that is
copied neither by the constructor nor by some `afterCloneFrom` reverts to its
default on the node's next write.

In development, Lexical logs a warning the first time this happens to a class
that uses `$config()`. To keep the value, declare it in the node's schema or use
NodeState. Both carry it across edits and save it to JSON, as
[shown below](#when-you-dont-need-it).

The warning only covers fields whose names start with `__`. It skips a class that
writes its own `clone`, and one that writes or inherits an `afterCloneFrom` from a
custom node or `CodeNode`, since that code may reset a field on purpose.

For a cache that should reset when the node changes, use a `WeakMap` keyed by the
node instead of a field. An edit makes a new version of the node, which has no
entry yet:

```ts
const wordCounts = new WeakMap<TextNode, number>();

function $getWordCount(node: TextNode): number {
  const latest = node.getLatest();
  let count = wordCounts.get(latest);
  if (count === undefined) {
    count = latest.getTextContent().split(/\s+/).filter(Boolean).length;
    wordCounts.set(latest, count);
  }
  return count;
}
```

Call it in `editor.read(fn)`, not in an update or `editor.read('pending', fn)`.
Until an update is committed, more writes reuse the same version. A change inside
a child doesn't always make a new version of its parent, so only cache what comes
from the node itself.

### When you don't need it

With the modern APIs you usually don't write one at all:

- **Serialization schema.** A property declared as a field in a `$config`
  [`json` schema](./nodes.mdx#creating-custom-nodes-with-a-serialization-schema)
  (`withField(stringValue(), {field: '__label'})`) is carried across the
  clone for you, because the schema says where it is stored. Available in
  Lexical v0.51.0 and later.
- **NodeState.** State created with `createState` and stored with `$setState`
  is carried by the base `afterCloneFrom`, so a node whose extra data lives
  only in NodeState needs nothing.

```ts
// At module scope, above the class, so TypeScript checks it against the class
const calloutSchema = nodeSchema<CalloutNode>()({
  label: withField(stringValue(), {field: '__label'}),
});

class CalloutNode extends ElementNode {
  __label: string = '';

  // No afterCloneFrom: `__label` is declared as a field in calloutSchema, so
  // it is carried across every clone.
  $config() {
    return this.config('callout', {extends: ElementNode, json: calloutSchema});
  }
}
```

### When you still need it

Override `afterCloneFrom` for a property that neither of those covers: a
field that isn't in the node's schema, one declared only through accessor
methods (see
[Carrying properties across a clone](../serialization/serialization.md#carrying-properties-across-a-clone)),
or any property of a node written without a schema. Always call
`super.afterCloneFrom(prevNode)` first so the inherited properties and
NodeState are still carried. Your method replaces the copying that the schema
does, so copy every property of the class, including the ones in its schema:

```ts
class MyCustomNode extends ElementNode {
  __data: string = '';

  afterCloneFrom(prevNode: this): void {
    super.afterCloneFrom(prevNode);
    this.__data = prevNode.__data;
  }
}
```

Like `clone`, `afterCloneFrom` is called by Lexical; don't call it yourself
except through `super`.

## Using `$copyNode`

### What is `$copyNode`?

`$copyNode` is the public API for creating a copy of a node with a new key. Use this when you need to create a duplicate node.
By default, all properties and `NodeState` will be copied to the new node, and then `resetOnCopyNodeFrom` will be called to
allow the node to optionally reset certain properties (and NodeState configured with `resetOnCopyNode: true`) to defaults
(such as the checked state of a `ListItemNode`).

```typescript
// ✅ Correct: Using $copyNode
const copy = $copyNode(existingNode);
```

### When to Use `$copyNode`?

1. **Creating Duplicates**
   ```typescript
   // ✅ Correct: Duplicating a node
   const duplicate = $copyNode(originalNode);
   someParent.append(duplicate);
   ```

`$copyNode` is shallow: the copy has no children. To copy a node together
with everything inside it, use [`$deepCopy`](#using-deepcopy).

## Using `$deepCopy`

### What is `$deepCopy`?

`$deepCopy` returns a copy of a node, its children and its named slots,
recursively, all with new keys. It works by serializing the subtree to
Lexical JSON and parsing it back, so the copy keeps everything a Lexical JSON
paste keeps, including [NodeState](./node-state.md). Like `$copyNode`, the
copy is detached and you insert it yourself.

Because the copy is made from JSON, only what the node's `exportJSON` writes
is copied; anything it keeps only in memory is not.

Unlike `$copyNode`, the copy is not reset: `resetOnCopyNodeFrom` is not
called, and NodeState declared with `resetOnCopyNode` keeps its value. A copied
list item stays checked and a copied block keeps its block id, just as it would
when pasted; an extension that needs unique values (such as `BlockIdExtension`)
fixes them when the copy is inserted.

A descendant element whose `excludeFromCopy('clone')` returns `true` is left
out of the copy and its children take its place, the same as when copying to
the clipboard; that element's own NodeState and slots are not copied. The node
you pass in, and the value of each slot, are always copied.

The `RootNode` cannot be copied; to copy a whole document, copy each of the
root's children.

```typescript
// ✅ Correct: Duplicating a block with its content
const duplicate = $deepCopy(paragraph);
paragraph.insertAfter(duplicate);
```

### `$copyNode` or `$deepCopy`?

- Use `$copyNode` when you want the node alone, for example to wrap or
  replace a node and then move its existing children into the new one.
- Use `$deepCopy` when you want an independent duplicate of the whole
  subtree, for example for a "Duplicate block" command.

## Using `getWritable`

### What is `getWritable`?

`getWritable` is an internal API used within node method implementations to get a mutable version of a node. Node consumers should use the node's public methods instead.

```typescript
// ✅ Correct: Implementation of a node method
const myCustomSchema = nodeSchema<MyCustomNode>()({
  data: withField(stringValue(), {field: '__data'}),
});

class MyCustomNode extends ElementNode {
  __data: string = '';

  $config() {
    return this.config('my-custom', {
      extends: ElementNode,
      json: myCustomSchema,
    });
  }

  setData(data: string): this {
    const self = this.getWritable();
    self.__data = data;
    return self;
  }
}

// ✅ Correct: Using the node
const node = new MyCustomNode();
node.setData("new value");
```

## Common Patterns

### Modifying Nodes

```typescript
// ✅ Correct: Modifying a node
function $updateNodeData(node: MyCustomNode, newData: string): MyCustomNode {
  return node.setData(newData);
}

// ❌ Incorrect: Don't clone manually
function $updateNodeDataWrong(node: MyCustomNode, newData: string): MyCustomNode {
  const clone = MyCustomNode.clone(node);
  clone.setData(newData);
  return clone;
}
```

### Copying Nodes

```typescript
// ✅ Correct: Copying a node
function $duplicateNode(node: MyCustomNode): MyCustomNode {
  return $copyNode(node);
}

// ✅ Correct: Copying a node and its children
function $duplicateBlock(node: ElementNode): ElementNode {
  return $deepCopy(node);
}

// ❌ Incorrect: Don't use clone
function $duplicateNodeWrong(node: MyCustomNode): MyCustomNode {
  return node.constructor.clone(node);
}
```

## Performance Considerations

1. **Referential Integrity**
   - `getWritable()` ensures proper EditorState updates with new clones
   - Prevents "orphaned" nodes that won't be rendered

2. **State Management**
   ```typescript
   class MyCustomNode extends ElementNode {
     // In the node's schema, so that an edit keeps it: see "Using getWritable".
     __data: string = '';

     setData(data: string): this {
       const self = this.getWritable();
       self.__data = data; // Properly tracked by editor
       return self;
     }
   }
   ```

## Testing

```typescript
test('node modification', async () => {
  await editor.update(() => {
    const node = new MyCustomNode("test");
    
    node.setData("new data");
    
    // ✅ Correct: Use $copyNode for duplication
    const copy = $copyNode(node);
  });
});
```

## Related Concepts

- [Editor State](editor-state.md) - How cloning affects editor state
- [Nodes](nodes.mdx) - Core concepts about Lexical nodes

## Common Questions

**Q: How do I duplicate a node?**
A: Use `$copyNode(node)` to create a new copy with a new key.

**Q: When should I use clone?**
A: Never directly. Use `$copyNode()` or `getWritable()` instead. 