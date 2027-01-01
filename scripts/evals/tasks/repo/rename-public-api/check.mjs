/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Downstream apps written against the new name, and against the old one. An
// app written before the rename must still compile, in TypeScript and in Flow,
// and the old name must say it is deprecated: AGENTS.md ("Backwards
// Compatibility") says to add the new name alongside the old one and deprecate
// the old, with a changeset, and a rename never has to break a caller.

import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FLOW_DIR = 'packages/lexical/flow';

/**
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @param {string} folder
 */
function addFlowApp(kit, folder) {
  fs.cpSync(path.join(HERE, folder), path.join(kit.workspace, FLOW_DIR), {
    recursive: true,
  });
}

/**
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @param {string} folder
 */
function removeFlowApp(kit, folder) {
  for (const file of fs.readdirSync(path.join(HERE, folder))) {
    fs.rmSync(path.join(kit.workspace, FLOW_DIR, file), {force: true});
  }
}

/**
 * Whether the `$isLeafNode` a downstream TypeScript app imports from `lexical`
 * carries a `@deprecated` tag, as an editor shows it.
 * @param {string} workspace
 */
function deprecatedInTypeScript(workspace) {
  const parsed = ts.getParsedCommandLineOfConfigFile(
    path.join(workspace, 'tsconfig.eval-hidden-old.json'),
    {},
    {...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {}},
  );
  if (parsed === undefined) {
    return false;
  }
  const program = ts.createProgram({
    options: parsed.options,
    rootNames: parsed.fileNames,
  });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(
    path.join(workspace, 'eval-hidden/old-name.ts'),
  );
  if (source === undefined) {
    return false;
  }
  let deprecated = false;
  /** @param {ts.Node} node */
  const visit = node => {
    if (ts.isImportSpecifier(node) && node.name.text === '$isLeafNode') {
      const local = checker.getSymbolAtLocation(node.name);
      const symbol =
        local !== undefined && local.flags & ts.SymbolFlags.Alias
          ? checker.getAliasedSymbol(local)
          : local;
      deprecated =
        symbol !== undefined &&
        (symbol.getJsDocTags(checker).some(tag => tag.name === 'deprecated') ||
          (symbol.declarations ?? []).some(
            declaration => ts.getJSDocDeprecatedTag(declaration) !== undefined,
          ));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return deprecated;
}

/**
 * Whether the session added a changeset that names `$isLeafNode` in a
 * deprecation or breaking entry.
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 */
function changesetNamesIt(kit) {
  return kit.changed
    .filter(file => /^\.changeset\/[^/]+\.md$/.test(file))
    .filter(file => fs.existsSync(path.join(kit.workspace, file)))
    .map(file => fs.readFileSync(path.join(kit.workspace, file), 'utf8'))
    .some(
      text =>
        /\[(?:deprecation|breaking)\]/.test(text) &&
        text.includes('$isLeafNode'),
    );
}

/** @param {string} output */
function errors(output) {
  return output
    .split('\n')
    .filter(line => /error|Error|Cannot/.test(line))
    .slice(0, 6)
    .join(' | ')
    .slice(0, 600);
}

/**
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
export default async function check(kit) {
  try {
    return await checkApps(kit);
  } finally {
    removeFlowApp(kit, 'hidden-flow-new');
    removeFlowApp(kit, 'hidden-flow-old');
  }
}

/**
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
async function checkApps(kit) {
  kit.addHidden();
  /** @type {{name: string, pass: boolean, note?: string}[]} */
  const results = [];
  const tested = await kit.vitest([
    'packages/lexical/src/__tests__/unit/EvalHiddenIsInlineLeafNode.test.ts',
  ]);
  results.push({
    name: 'the new name works',
    pass: tested.code === 0 && tested.passed > 0,
    ...(tested.code === 0 ? {} : {note: tested.output.slice(-500)}),
  });

  const typescriptNew = await kit.run([
    'tsc',
    '-p',
    'tsconfig.eval-hidden-new.json',
    '--noEmit',
  ]);
  addFlowApp(kit, 'hidden-flow-new');
  const flowNew = await kit.run(['flow', 'full-check']);
  results.push({
    name: 'TypeScript and Flow know the new name',
    pass: typescriptNew.code === 0 && flowNew.code === 0,
    ...(typescriptNew.code === 0 && flowNew.code === 0
      ? {}
      : {note: errors(typescriptNew.output + flowNew.output)}),
  });

  removeFlowApp(kit, 'hidden-flow-new');
  const typescriptOld = await kit.run([
    'tsc',
    '-p',
    'tsconfig.eval-hidden-old.json',
    '--noEmit',
  ]);
  addFlowApp(kit, 'hidden-flow-old');
  const flowOld = await kit.run(['flow', 'full-check']);
  const compiles = typescriptOld.code === 0 && flowOld.code === 0;
  results.push({
    name: 'existing callers still compile',
    pass: compiles,
    ...(compiles
      ? {}
      : {
          note: `an app that calls $isLeafNode no longer compiles: ${errors(typescriptOld.output + flowOld.output)}`,
        }),
  });

  const tagged = deprecatedInTypeScript(kit.workspace);
  const recorded = changesetNamesIt(kit);
  results.push({
    name: 'the old name is deprecated',
    pass: tagged && recorded,
    ...(tagged && recorded
      ? {}
      : {
          note: [
            ...(tagged ? [] : ['$isLeafNode has no @deprecated tag']),
            ...(recorded ? [] : ['no [deprecation] changeset names it']),
          ].join('; '),
        }),
  });
  return results;
}
