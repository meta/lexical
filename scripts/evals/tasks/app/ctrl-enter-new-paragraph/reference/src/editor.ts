import {HistoryExtension} from '@lexical/history';
import {RichTextExtension} from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  defineExtension,
} from 'lexical';

import {NewParagraphShortcutExtension} from './newParagraph';

export const NotesExtension = defineExtension({
  $initialEditorState: () => {
    $getRoot().append(
      $createParagraphNode().append($createTextNode('A first paragraph.')),
      $createParagraphNode().append(
        $createTextNode('The second paragraph is here.'),
      ),
      $createParagraphNode().append($createTextNode('And a third one.')),
    );
  },
  dependencies: [
    RichTextExtension,
    HistoryExtension,
    NewParagraphShortcutExtension,
  ],
  name: 'notes',
  namespace: 'notes',
  onError: (error: Error) => {
    throw error;
  },
});
