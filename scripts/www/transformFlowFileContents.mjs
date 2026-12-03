/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {print, t, transform} from 'flow-transform';
import {createRequire} from 'node:module';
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

// flow-transform's `transform()` parses without a file name, and flow-parser
// only reads TypeScript declaration syntax that Flow syntax lacks (such as a
// destructured parameter in a declared signature, which tsc emits) when the
// file name ends in `.d.ts`. Until `transform()` takes parser options, a
// `.d.ts` file goes through its parse, transform and print steps here, with
// `sourceFilename` passed to the parser.
const requireFromFlowTransform = createRequire(
  createRequire(import.meta.url).resolve('flow-transform/package.json'),
);
const flowEslint = requireFromFlowTransform('flow-eslint');
const {attachComments} = requireFromFlowTransform(
  './dist/transform/comments/comments.js',
);
const {transformAST} = requireFromFlowTransform(
  './dist/transform/transformAST.js',
);

/**
 * `transform()` from flow-transform, with `sourceFilename` given to the parser.
 *
 * @param {string} code
 * @param {any} visitors
 * @param {any} prettierOptions
 * @param {string} sourceFilename
 * @returns {Promise<string>}
 */
async function transformWithFilename(
  code,
  visitors,
  prettierOptions,
  sourceFilename,
) {
  const {ast, scopeManager} = flowEslint.parseForESLint(code, {
    enableExperimentalComponentSyntax: true,
    sourceFilename,
    sourceType: 'module',
  });
  let comments = ast.comments;
  if (ast.docblock != null && ast.docblock.comment === comments[0]) {
    const [first, ...nonDocblockComments] = comments;
    first.placement = 'endOfLine';
    first.leading = true;
    first.trailing = false;
    first.printed = false;
    comments = nonDocblockComments;
  }
  attachComments(comments, ast, code);
  const result = transformAST({ast, code, scopeManager}, visitors);
  if (!result.astWasMutated) {
    return code;
  }
  // For Flow, Prettier prints a trailing comma after a wrapped type argument
  // list unless `trailingComma` is 'none', and TypeScript rejects it (TS1009).
  return print(result.ast, result.mutatedCode, {
    ...prettierOptions,
    trailingComma: 'none',
  });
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
 * @param {{sourceFilename?: string, moduleMappings?: Record<string, string>}} [options]
 *   pass a `sourceFilename` ending in `.d.ts` to transform a TypeScript
 *   declaration file, and `moduleMappings` for specifiers beyond the npm
 *   module names (such as the relative path of another entry point)
 * @returns {Promise<string>} transformed source
 */
export default async function transformFlowFileContents(source, options = {}) {
  const {sourceFilename} = options;
  /** @type {Record<string, string>} */
  const mappings = {...wwwMappings, ...options.moduleMappings};
  const run = sourceFilename
    ? (
        /** @type {string} */ code,
        /** @type {any} */ visitors,
        /** @type {any} */ prettierOptions,
      ) =>
        transformWithFilename(code, visitors, prettierOptions, sourceFilename)
    : transform;
  return unwrapCode(
    await run(
      wrapCode(source),
      // `context` and the visited `node`s are untyped flow-transform AST
      // values (flow-transform ships no TypeScript types), so they are `any`
      // here.
      /** @param {any} context */
      context => ({
        /** @param {any} node */
        ExportAllDeclaration(node) {
          const value = mappings[node.source.value];
          if (value) {
            context.replaceNode(node.source, t.StringLiteral({value}));
          }
        },
        /** @param {any} node */
        ExportNamedDeclaration(node) {
          const exportSource = node.source;
          if (!exportSource) {
            return;
          }
          const value = mappings[exportSource.value];
          if (value) {
            context.replaceNode(node.source, t.StringLiteral({value}));
          }
        },
        /** @param {any} node */
        ImportDeclaration(node) {
          const value = mappings[node.source.value];
          if (value) {
            context.replaceNode(node.source, t.StringLiteral({value}));
          }
        },
        // `import('lexical').LexicalNode`: tsc writes these inline type
        // imports into the .d.ts files it emits.
        /** @param {any} node */
        ImportType(node) {
          const value = mappings[node.source.value];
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
