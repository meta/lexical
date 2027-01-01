import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {$createQuoteNode, $isQuoteNode} from '@lexical/rich-text';
import {$setBlocksType} from '@lexical/selection';
import {
  $createParagraphNode,
  $getSelection,
  $isRangeSelection,
  FORMAT_TEXT_COMMAND,
} from 'lexical';

/**
 * Makes the selected blocks a quote, or, when the selection is in a quote,
 * paragraphs again.
 */
function $toggleQuote(): void {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) {
    return;
  }
  const block = selection.anchor.getNode().getTopLevelElementOrThrow();
  $setBlocksType(selection, () =>
    $isQuoteNode(block) ? $createParagraphNode() : $createQuoteNode(),
  );
}

export default function Toolbar() {
  const [editor] = useLexicalComposerContext();
  return (
    <div role="toolbar" aria-label="Formatting">
      {/* Each button keeps the selection in the editor while it is pressed. */}
      <button
        type="button"
        onMouseDown={event => event.preventDefault()}
        onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold')}>
        Bold
      </button>
      <button
        type="button"
        onMouseDown={event => event.preventDefault()}
        onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'italic')}>
        Italic
      </button>
      <button
        type="button"
        onMouseDown={event => event.preventDefault()}
        onClick={() => editor.update($toggleQuote)}>
        Quote
      </button>
    </div>
  );
}
