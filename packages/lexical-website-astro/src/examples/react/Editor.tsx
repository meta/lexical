/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {HistoryExtension} from '@lexical/history';
import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {LexicalExtensionComposer} from '@lexical/react/LexicalExtensionComposer';
import {RichTextExtension} from '@lexical/rich-text';
import {defineExtension, FORMAT_TEXT_COMMAND} from 'lexical';
import {useMemo} from 'react';

function BoldButton() {
  const [editor] = useLexicalComposerContext();
  return (
    <button
      type="button"
      onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold')}>
      Bold
    </button>
  );
}

// [docs:save]
const load = () => localStorage.getItem('text') ?? undefined;
const save = (json: string) => localStorage.setItem('text', json);

export function Editor() {
  const extension = useMemo(
    () =>
      defineExtension({
        $initialEditorState: load(),
        dependencies: [RichTextExtension, HistoryExtension],
        name: 'editor',
        register: editor =>
          editor.registerUpdateListener(({editorState}) => {
            save(JSON.stringify(editorState));
          }),
      }),
    [],
  );
  return (
    <LexicalExtensionComposer extension={extension}>
      <BoldButton />
    </LexicalExtensionComposer>
  );
}
// [/docs:save]
