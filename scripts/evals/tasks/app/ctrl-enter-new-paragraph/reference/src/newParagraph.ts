import {
  $createParagraphNode,
  $getSelection,
  $isRangeSelection,
  COMMAND_PRIORITY_HIGH,
  defineExtension,
  IS_APPLE,
  KEY_ENTER_COMMAND,
} from 'lexical';

/**
 * Ctrl+Enter (Cmd+Enter on a Mac) starts a new, empty paragraph after the
 * paragraph the caret is in, wherever the caret is in it.
 */
export const NewParagraphShortcutExtension = defineExtension({
  name: 'notes/new-paragraph-shortcut',
  register: editor =>
    editor.registerCommand(
      KEY_ENTER_COMMAND,
      event => {
        if (
          event === null ||
          !(IS_APPLE ? event.metaKey : event.ctrlKey) ||
          event.shiftKey ||
          event.altKey
        ) {
          return false;
        }
        // A command handler runs inside an update: change the editor state
        // here directly, so that the return value tells the truth.
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) {
          return false;
        }
        const block = selection.focus.getNode().getTopLevelElement();
        if (block === null) {
          return false;
        }
        event.preventDefault();
        const paragraph = $createParagraphNode();
        block.insertAfter(paragraph);
        paragraph.select();
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    ),
});
