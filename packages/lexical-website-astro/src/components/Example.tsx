/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import BrowserOnly from '@docusaurus/BrowserOnly';
import {LexicalErrorBoundary} from '@lexical/react/LexicalErrorBoundary';
import {
  type ComponentType,
  lazy,
  type LazyExoticComponent,
  Suspense,
} from 'react';

const EXAMPLES: Record<string, LazyExoticComponent<ComponentType>> = {
  'agent-example': lazy(() =>
    import('@examples/agent-example/Editor').then(module => ({
      default: module.Editor,
    })),
  ),
  'react/Editor': lazy(() =>
    import('../examples/react/Editor').then(module => ({
      default: module.Editor,
    })),
  ),
  'react/bold/Editor': lazy(() =>
    import('../examples/react/bold/Editor').then(module => ({
      default: module.Editor,
    })),
  ),
  'react/first/Editor': lazy(() =>
    import('../examples/react/first/Editor').then(module => ({
      default: module.Editor,
    })),
  ),
  'website-chat': lazy(() => import('@examples/website-chat/Editor')),
  'website-notion': lazy(() => import('@examples/website-notion/Editor')),
  'website-rich-input': lazy(
    () => import('@examples/website-rich-input/Editor'),
  ),
  'website-toolbar': lazy(() => import('@examples/website-toolbar/Editor')),
};

interface ExampleProps {
  name: string;
  /** Classes that give the space the editor will take. */
  space: string;
}

/**
 * An editor from `examples/` or `src/examples/`, loaded in the browser when it comes into view.
 * One that fails says so in its place, and the page goes on.
 */
export default function Example({name, space}: ExampleProps) {
  // Something to come into view, and to keep the editor's space.
  const waiting = <div className={space} />;
  const Editor = EXAMPLES[name];
  return (
    <BrowserOnly fallback={waiting}>
      {() => (
        <LexicalErrorBoundary
          fallback={
            <div
              data-example-error={name}
              role="alert"
              className="rounded-lg border border-solid border-red-300 bg-red-50 p-6 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
              <p className="font-semibold">This example failed to load.</p>
              <p className="mt-1 opacity-80">
                The rest of the page still works.
              </p>
            </div>
          }
          onError={error => {
            console.error(`Example "${name}" crashed:`, error);
          }}>
          <Suspense fallback={waiting}>
            <Editor />
          </Suspense>
        </LexicalErrorBoundary>
      )}
    </BrowserOnly>
  );
}
