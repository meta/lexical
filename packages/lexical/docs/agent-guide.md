# Lexical for coding agents

## 1. Declare a custom node's fields in a schema

Otherwise the next edit of the node resets them, and saving drops them. The
schema does cloning, copying and JSON, so don't write a constructor, `clone`,
`importJSON` or `exportJSON`. Other values: `numberValue`, `booleanValue`,
`enumValue`, `arrayValue`, `objectValue`. Replace arrays and objects; never
change them in place.

```ts
import {$create, nodeSchema, ParagraphNode, stringValue, withField} from 'lexical';

const cardSchema = nodeSchema<CardNode>()({
  label: withField(stringValue(), {field: '__label'}),
});

export class CardNode extends ParagraphNode {
  __label: string = '';
  $config() {
    return this.config('card', {extends: ParagraphNode, json: cardSchema});
  }
  getLabel(): string {
    return this.getLatest().__label;
  }
  setLabel(label: string): this {
    const self = this.getWritable();
    self.__label = label;
    return self;
  }
}

export function $createCardNode(label = ''): CardNode {
  return $create(CardNode).setLabel(label);
}
```

## 2. Pass `{editor}` when a listener reads the state

Without it, a node that looks up its editor throws.

```ts
import {$getRoot, defineExtension} from 'lexical';

export const LogExtension = defineExtension({
  name: '@my-app/log',
  register: editor =>
    editor.registerUpdateListener(({editorState}) => {
      console.log(
        editorState.read(() => $getRoot().getTextContent(), {editor}),
      );
    }),
});
```
