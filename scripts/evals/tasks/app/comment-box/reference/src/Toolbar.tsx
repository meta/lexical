import {$convertToMarkdownString, TRANSFORMERS} from '@lexical/markdown';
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
  const copyMarkdown = () => {
    const markdown = editor.read(() => $convertToMarkdownString(TRANSFORMERS));
    void navigator.clipboard.writeText(markdown);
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
      <button type="button" onClick={copyMarkdown}>
        Copy as Markdown
      </button>
    </div>
  );
}
