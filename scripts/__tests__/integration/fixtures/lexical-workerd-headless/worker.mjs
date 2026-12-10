/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {createHeadlessEditor} from '@lexical/headless';
import {withDOM} from '@lexical/headless/dom';
import {$generateHtmlFromNodes, $generateNodesFromDOM} from '@lexical/html';
import {$getRoot, $insertNodes} from 'lexical';

export default {
  async fetch(request) {
    const html = await request.text();
    const editor = createHeadlessEditor({
      onError: error => {
        throw error;
      },
    });
    const output = withDOM(window => {
      editor.update(
        () => {
          const dom = new window.DOMParser().parseFromString(html, 'text/html');
          $getRoot().select();
          $insertNodes($generateNodesFromDOM(editor, dom));
        },
        {discrete: true},
      );
      return editor.read(() => $generateHtmlFromNodes(editor, null));
    });
    return Response.json({
      output,
      windowAfter: 'window' in globalThis,
    });
  },
};
