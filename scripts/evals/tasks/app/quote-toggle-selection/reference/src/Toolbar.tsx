import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {$createQuoteNode, $isQuoteNode} from '@lexical/rich-text';
import {$getNearestBlockElementAncestorOrThrow} from '@lexical/utils';
import {
  $createParagraphNode,
  $getSelection,
  $isRangeSelection,
  type ElementNode,
  FORMAT_TEXT_COMMAND,
  type RangeSelection,
} from 'lexical';

/**
 * The blocks a selection covers, in order. A block where the selection only
 * touches the start, as a drag or a triple click that ends at the start of
 * the next line does, is not covered.
 */
function $selectedBlocks(selection: RangeSelection): ElementNode[] {
  const [start, end] = selection.isBackward()
    ? [selection.focus, selection.anchor]
    : [selection.anchor, selection.focus];
  const first = $getNearestBlockElementAncestorOrThrow(start.getNode());
  const last = $getNearestBlockElementAncestorOrThrow(end.getNode());
  const endsAtStartOfLast =
    end.offset === 0 &&
    (end.type === 'element' || end.getNode().is(last.getFirstDescendant()));
  const blocks: ElementNode[] = [];
  for (const node of [start.getNode(), ...selection.getNodes()]) {
    const block = $getNearestBlockElementAncestorOrThrow(node);
    if (
      !blocks.some(known => known.is(block)) &&
      !(endsAtStartOfLast && block.is(last) && !block.is(first))
    ) {
      blocks.push(block);
    }
  }
  return blocks;
}

/**
 * Makes the selected blocks a quote, or, when every one of them is already a
 * quote, paragraphs again.
 */
function $toggleQuote(): void {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) {
    return;
  }
  const blocks = $selectedBlocks(selection);
  const allQuotes = blocks.every(block => $isQuoteNode(block));
  for (const block of blocks) {
    if ($isQuoteNode(block) !== !allQuotes) {
      const next = allQuotes ? $createParagraphNode() : $createQuoteNode();
      next.setFormat(block.getFormatType());
      next.setIndent(block.getIndent());
      block.replace(next, true);
    }
  }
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
