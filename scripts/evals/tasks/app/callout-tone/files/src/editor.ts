import {buildEditorFromExtensions, defineExtension} from '@lexical/extension';
import {RichTextExtension} from '@lexical/rich-text';

import {CalloutNode} from './nodes/CalloutNode';

export const NotesExtension = defineExtension({
  dependencies: [RichTextExtension],
  name: 'notes',
  nodes: () => [CalloutNode],
});

export function createNotesEditor() {
  return buildEditorFromExtensions(NotesExtension);
}
