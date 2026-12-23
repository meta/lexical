/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {t, transform} from 'flow-transform';
import prettier from 'prettier';

import {packagesManager} from '../shared/packagesManager.mjs';
import npmToWwwName from './npmToWwwName.mjs';

const wwwMappings = Object.fromEntries(
  packagesManager
    .getPublicPackages()
    .flatMap(pkg =>
      pkg.getExportedNpmModuleNames().map(npm => [npm, npmToWwwName(npm)]),
    ),
);

const prettierConfig = prettier
  .resolveConfig(import.meta.filename)
  .then(cfg => cfg || {});

/**
 * Add a statement to the end of the code so the comments don't
 * disappear. This is a workaround for a flow-transform issue.
 *
 * @param {string} code
 */
function wrapCode(code) {
  return [code, 'export {};\n'].join('\n');
}

/**
 * The inverse transform of wrapCode, removes the added statement.
 *
 * @param {string} code
 */
function unwrapCode(code) {
  return code.replace(/\n+export {};\n?$/, '\n');
}

/**
 * It would be nice to use jscodeshift for this but the flow sources are using
 * ast features that are not supported in ast-types (as of 2024-04-11) so it's
 * not possible to traverse the tree and replace the imports & comments.
 *
 * It might be possible going straight to flow-parser, but it was a slew of
 * hardcoded regexps before and now it's at least automated based on the
 * exports.
 *
 * @param {string} source
 * @returns {Promise<string>} transformed source
 */
export default async function transformFlowFileContents(source) {
  return unwrapCode(
    await transform(
      wrapCode(source),
      // `context` and the visited `node`s are untyped flow-transform AST
      // values (flow-transform ships no TypeScript types), so they are `any`
      // here.
      /** @param {any} context */
      context => ({
        /** @param {any} node */
        ExportNamedDeclaration(node) {
          const exportSource = node.source;
          if (!exportSource) {
            return;
          }
          const value = wwwMappings[exportSource.value];
          if (value) {
            context.replaceNode(node.source, t.StringLiteral({value}));
          }
        },
        /** @param {any} node */
        ImportDeclaration(node) {
          const value = wwwMappings[node.source.value];
          if (value) {
            context.replaceNode(node.source, t.StringLiteral({value}));
          }
        },
        /** @param {any} node */
        Program(node) {
          if (
            node.docblock &&
            node.docblock.comment &&
            node.docblock.comment.value.includes('@flow strict')
          ) {
            // This is mutated in-place because I couldn't find a mutation that
            // did not fail for replacing the Program node.
            node.docblock.comment.value = node.docblock.comment.value.replace(
              / \* @flow strict/g,
              ' * @flow strict\n * @generated\n * @oncall lexical_web_text_editor',
            );
            // We need the mutations array to be non-empty, so remove something
            // that is not there. The AST traversals use object identity in a
            // Set so we don't have to worry about some other line changing.
            context.removeComments(t.LineComment({value: ''}));
          }
        },
      }),
      await prettierConfig,
    ),
  );
}
