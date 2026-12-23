/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {codeBlock} from '../lib/highlight.mjs';

const COMPONENTS = {
  Callout: "import Callout from '/src/components/Callout.astro'",
  CodeBlock: "import CodeBlock from '/src/components/CodeBlock.astro'",
  ErrorCodePage:
    "import ErrorCodePage from '/src/components/ErrorCodePage.astro'",
  GettingStartedExample:
    "import GettingStartedExample from '@site/src/components/GettingStartedExample'",
  Mermaid: "import Mermaid from '/src/components/Mermaid.astro'",
  Tab: "import Tab from '/src/components/Tab.astro'",
  Tabs: "import Tabs from '/src/components/Tabs.astro'",
  UpdateLifecycle:
    "import UpdateLifecycle from '/src/components/UpdateLifecycle.astro'",
};

/** Imports the components a guide uses, so that guides need no imports. */
export function autoImport({sourceFormat}) {
  if (sourceFormat !== 'mdx') {
    return;
  }
  const used = new Set();
  const collect = node => {
    if (Object.hasOwn(COMPONENTS, node.name ?? '')) {
      used.add(node.name);
    }
  };
  return {
    after(root, ctx) {
      if (used.size === 0) {
        return;
      }
      const value = [...used].map(name => COMPONENTS[name]).join('\n');
      ctx.prependChild(root, {type: 'mdxjsEsm', value});
    },
    mdxJsxFlowElement: collect,
    mdxJsxTextElement: collect,
    name: 'auto-import',
  };
}

const component = (name, attribute, value) => ({
  attributes: [{name: attribute, type: 'mdxJsxAttribute', value}],
  children: [],
  name,
  type: 'mdxJsxFlowElement',
});

/** Colours a fence, or hands a Mermaid one to the component that draws it. */
export const code = {
  code(node, ctx) {
    if (ctx.sourceFormat !== 'mdx') {
      return {
        type: 'html',
        value: codeBlock(node.value, node.lang, node.meta),
      };
    }
    return node.lang === 'mermaid'
      ? component('Mermaid', 'code', node.value)
      : component(
          'CodeBlock',
          'html',
          codeBlock(node.value, node.lang, node.meta),
        );
  },
  name: 'code',
};
