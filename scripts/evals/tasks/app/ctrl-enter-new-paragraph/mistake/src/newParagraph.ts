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
        let handled = false;
        editor.update(() => {
          const selection = $getSelection();
          if (!$isRangeSelection(selection)) {
            return;
          }
          const block = selection.focus.getNode().getTopLevelElement();
          if (block === null) {
            return;
          }
          const paragraph = $createParagraphNode();
          block.insertAfter(paragraph);
          paragraph.select();
          handled = true;
        });
        if (handled) {
          event.preventDefault();
        }
        // Not handled: Enter keeps its default.
        return handled;
      },
      COMMAND_PRIORITY_HIGH,
    ),
});
