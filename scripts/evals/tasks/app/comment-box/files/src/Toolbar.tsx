import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {$getSelection, $isRangeSelection} from 'lexical';

import {$createMentionNode} from './nodes/MentionNode';

export default function Toolbar() {
  const [editor] = useLexicalComposerContext();
  const mentionAda = () => {
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        selection.insertNodes([$createMentionNode('ada')]);
      }
    });
  };
  return (
    <div role="toolbar" aria-label="Comment tools">
      {/* Keeps the caret in the editor while the button is pressed. */}
      <button
        type="button"
        onMouseDown={event => event.preventDefault()}
        onClick={mentionAda}>
        Mention Ada
      </button>
    </div>
  );
}
