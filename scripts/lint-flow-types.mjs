/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
// @ts-check

import * as flowParser from 'flow-parser';
import fs from 'fs-extra';
import * as tsMorph from 'ts-morph';
import ts from 'typescript';

import {isMain} from './changesets/repo.mjs';
import {packagesManager} from './shared/packagesManager.mjs';

/** @typedef {import('./shared/PackageMetadata.mjs').PackageMetadata} PackageMetadata */

/**
 * The subset of a flow-estree `Identifier` node that this script reads. The
 * full node is an untyped AST value (flow-estree ships no types), so only the
 * fields consumed when reporting missing TypeScript declarations are described.
 *
 * @typedef {Object} FlowIdentifier
 * @property {string} name
 * @property {{source: string, start: {line: number, column: number}}} loc
 */

const pretty = process.env.CI !== 'true';

/** @type {ts.FormatDiagnosticsHost} */
const diagnosticsHost = {
  getCanonicalFileName: fn => fn,
  getCurrentDirectory: () => './',
  getNewLine: () => '\n',
};

/**
 * Validate that the manually maintained .flow types have the same exports as
 * the corresponding .d.ts types produced by the build.
 *
 * `process.exit(1)` on failure.
 */
function lintFlowTypes() {
  let didError = false;
  const project = new tsMorph.Project({tsConfigFilePath: './tsconfig.json'});
  for (const pkg of packagesManager.getPublicPackages()) {
    didError = lintFlowTypesForPackage(project, pkg) || didError;
  }
  if (didError) {
    process.exit(1);
  }
}

/**
 * Collect the names and identifier nodes of every export declared in a parsed
 * .flow AST, following `export * from` the way the TypeScript side follows it.
 *
 * A barrel that re-exports its entry points by name has to name each one
 * twice, and a name added to an entry point is a name the barrel silently
 * stops having. `@lexical/compiler`'s barrel drifted that way, so the Flow
 * barrels spell it `export *` as their `src/index.ts` does, and this resolves
 * it: `resolve` maps the specifier to the `.js.flow` that declares it, and the
 * names it exports are collected as if written here. Cyclic and unresolvable
 * specifiers are skipped rather than failing, since a barrel may also
 * re-export a package this one does not own.
 *
 * @param {any} flowAst the untyped flow-parser AST of a .flow file
 * @param {(specifier: string, from: string) => string | null} resolve the
 *   .js.flow path a specifier in file `from` names, or null where there is none
 *   to read
 * @param {Set<string>} [seen] the files already walked, for the cycle guard
 * @param {(file: string) => string} [read] reads a resolved .js.flow file
 * @returns {Map<string, FlowIdentifier>}
 */
export function collectFlowExports(
  flowAst,
  resolve = () => null,
  seen = new Set(),
  read = file => fs.readFileSync(file, 'utf-8'),
) {
  /** @type {Map<string, FlowIdentifier>} */
  const exportNames = new Map();
  /** @param {any} node an untyped flow-estree AST node */
  const exportId = node => {
    const identifier =
      node.type === 'Identifier'
        ? node
        : 'id' in node && node.id.type === 'Identifier'
          ? node.id
          : null;
    if (identifier) {
      exportNames.set(identifier.name, identifier);
      return true;
    }
    return false;
  };
  flowParser.SimpleTraverser.traverse(flowAst, {
    /**
     * @param {any} node an untyped flow-estree AST node
     * @param {any} parent the untyped parent AST node, if any
     */
    enter: (node, parent) => {
      if (
        (node.type === 'ExportAllDeclaration' ||
          node.type === 'DeclareExportAllDeclaration') &&
        node.source
      ) {
        if (node.exported) {
          // `export * as name`
          exportId(node.exported);
          return;
        }
        const from = resolve(node.source.value, node.loc.source);
        if (from !== null && !seen.has(from)) {
          seen.add(from);
          const ast = flowParser.parse(read(from), {
            enableExperimentalComponentSyntax: true,
            flow: 'all',
            sourceFilename: from,
            sourceType: 'module',
          });
          for (const [name, id] of collectFlowExports(
            ast,
            resolve,
            seen,
            read,
          )) {
            // Only an explicit re-export can forward a default.
            if (name !== 'default') {
              exportNames.set(name, id);
            }
          }
        }
        return;
      }
      if (
        node.type === 'ExportDefaultDeclaration' ||
        (node.type === 'DeclareExportDeclaration' && node.default)
      ) {
        exportNames.set('default', {loc: node.loc, name: 'default'});
        // The local name or type annotation is not a named export.
        throw flowParser.SimpleTraverser.Skip;
      }
      if (
        parent &&
        (parent.type === 'DeclareExportDeclaration' ||
          parent.type === 'ExportNamedDeclaration')
      ) {
        if (exportId(node)) {
          // ok
        } else if (
          node.type === 'VariableDeclaration' ||
          node.type === 'DeclareVariable'
        ) {
          for (const declaration of node.declarations) {
            if (!exportId(declaration)) {
              // debugger;
            }
          }
        } else if (
          node.type === 'ExportSpecifier' ||
          node.type === 'ExportNamespaceSpecifier'
        ) {
          if (!exportId(node.exported)) {
            // debugger;
          }
        } else {
          // debugger;
        }
      }
    },
    leave: () => {},
  });
  return exportNames;
}

function compareFlowDts(
  /** @type {PackageMetadata} */ pkg,
  /** @type {string} */ flowFilePath,
  /** @type {tsMorph.SourceFile} */ entrypoint,
  /** @type {ts.Diagnostic[]} */ diagnostics,
  /** @type {FlowIdentifier[]} */ flowDiagnostics,
  /** @type {(specifier: string) => string | null} */ resolveFlow = () => null,
) {
  const flowAst = flowParser.parse(fs.readFileSync(flowFilePath, 'utf-8'), {
    enableExperimentalComponentSyntax: true,
    flow: 'all',
    sourceFilename: flowFilePath,
    sourceType: 'module',
  });
  const flowMap = collectFlowExports(
    flowAst,
    resolveFlow,
    new Set([flowFilePath]),
  );
  const symbols = entrypoint.getExportSymbols();
  const tsMap = new Map(symbols.map(sym => [sym.getName(), sym]));
  for (const [name, symbol] of tsMap) {
    if (flowMap.has(name)) {
      continue;
    }
    for (const decl of symbol.getDeclarations()) {
      const start = decl.getStart();
      const end = decl.getEnd();
      diagnostics.push({
        category: ts.DiagnosticCategory.Warning,
        code: Infinity,
        file: entrypoint.compilerNode,
        length: end - start,
        messageText: `Missing flow export for TypeScript export '${name}'`,
        start,
      });
      break;
    }
    // debugger;
  }
  for (const [name, flowToken] of flowMap) {
    if (tsMap.has(name)) {
      continue;
    }
    flowDiagnostics.push(flowToken);
  }
}

function lintFlowTypesForPackage(
  /** @type {tsMorph.Project} */ project,
  /** @type {PackageMetadata} */ pkg,
) {
  const def = pkg.getPackageBuildDefinition({consolidateBrowserSource: true});
  if (def.packageName === 'lexical-eslint-plugin') {
    return false;
  }
  /** @type {ts.Diagnostic[]} */
  const diagnostics = [];
  /** @type {FlowIdentifier[]} */
  const flowDiagnostics = [];
  // Where a barrel says `export * from '@lexical/compiler/SomePass'`, this is
  // what finds the pass's own declarations: the same module list the barrel's
  // entry points come from, keyed by the source file each entry is built from,
  // which is the last segment of the specifier that names it.
  const npmName = pkg.getNpmName();
  const flowBySource = new Map(
    def.modules.map(m => [
      m.sourceFileName.replace(/\.tsx?$/, ''),
      pkg.resolve('flow', `${m.outputFileName}.js.flow`),
    ]),
  );
  const resolveFlow = (/** @type {string} */ specifier) => {
    // Only this package's own entry points: a barrel may also re-export a
    // package this one does not own, whose declarations are not ours to read.
    if (specifier !== npmName && !specifier.startsWith(`${npmName}/`)) {
      return null;
    }
    const subpath = specifier.slice(npmName.length).replace(/^\//, '');
    const resolved = flowBySource.get(subpath === '' ? 'index' : subpath);
    return resolved !== undefined && fs.existsSync(resolved) ? resolved : null;
  };
  for (const {outputFileName, sourceFileName} of def.modules) {
    const entrypoint = project.addSourceFileAtPath(
      pkg.resolve('src', sourceFileName),
    );
    const flowFilePath = pkg.resolve('flow', `${outputFileName}.js.flow`);
    if (!fs.existsSync(flowFilePath)) {
      console.error(`Missing ${flowFilePath}`);
      process.exit(1);
    }
    compareFlowDts(
      pkg,
      flowFilePath,
      entrypoint,
      diagnostics,
      flowDiagnostics,
      resolveFlow,
    );
  }
  if (diagnostics.length > 0 || flowDiagnostics.length > 0) {
    const msg = (
      pretty ? ts.formatDiagnosticsWithColorAndContext : ts.formatDiagnostics
    )(diagnostics, diagnosticsHost);
    if (msg) {
      console.error(msg.replace(/ TSInfinity:/g, ':'));
    }
    const flowMsg = flowDiagnostics
      .map(
        ident =>
          `${ident.loc.source}:${ident.loc.start.line}:${ident.loc.start.column} - warning: Flow export '${ident.name}' does not have a TypeScript declaration`,
      )
      .join('\n');
    if (flowMsg) {
      console.error(flowMsg);
    }
    return true;
  }
  return false;
}

if (isMain(import.meta.url)) {
  lintFlowTypes();
}
