import {CodeExtension, CodeNode} from '@lexical/code';
import {buildEditorFromExtensions, defineExtension} from '@lexical/extension';
import {RichTextExtension} from '@lexical/rich-text';

import {SnippetNode} from './nodes/SnippetNode';

export const NotesExtension = defineExtension({
  dependencies: [RichTextExtension, CodeExtension],
  name: 'notes',
  nodes: () => [
    SnippetNode,
    {
      replace: CodeNode,
      with: (node: CodeNode) => new SnippetNode(node.getLanguage()),
      withKlass: SnippetNode,
    },
  ],
});

export function createNotesEditor() {
  return buildEditorFromExtensions(NotesExtension);
}
