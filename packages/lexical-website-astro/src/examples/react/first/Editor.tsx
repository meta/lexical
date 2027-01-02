/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {HistoryExtension} from '@lexical/history';
import {LexicalExtensionComposer} from '@lexical/react/LexicalExtensionComposer';
import {RichTextExtension} from '@lexical/rich-text';
import {defineExtension} from 'lexical';

const extension = defineExtension({
  dependencies: [RichTextExtension, HistoryExtension],
  name: 'editor',
});

export function Editor() {
  return <LexicalExtensionComposer extension={extension} />;
}
