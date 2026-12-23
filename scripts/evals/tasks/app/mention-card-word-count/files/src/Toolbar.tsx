import {getExtensionDependencyFromEditor} from '@lexical/extension';
import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {$getSelection, $isRangeSelection} from 'lexical';

import {$createMentionNode} from './nodes/MentionNode';
import {PeopleExtension} from './people';

export default function Toolbar() {
  const [editor] = useLexicalComposerContext();
  const mention = (userId: string) => {
    const person = getExtensionDependencyFromEditor(editor, PeopleExtension)
      .config.people[userId];
    if (person === undefined) {
      return;
    }
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        selection.insertNodes([$createMentionNode(userId, person.name)]);
      }
    });
  };
  return (
    <div role="toolbar" aria-label="Comment tools">
      {/* Keeps the caret in the editor while the button is pressed. */}
      <button
        type="button"
        onMouseDown={event => event.preventDefault()}
        onClick={() => mention('ada')}>
        Mention Ada
      </button>
      <button
        type="button"
        onMouseDown={event => event.preventDefault()}
        onClick={() => mention('grace')}>
        Mention Grace
      </button>
    </div>
  );
}
