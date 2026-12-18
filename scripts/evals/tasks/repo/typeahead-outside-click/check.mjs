/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The session makes the typeahead menu close on a click outside the editor
// and the menu, which needs a listener on the editor's document and the
// element that was pressed. AGENTS.md ("Shadow DOM and iframe realm safety")
// lists the browser reads that see the wrong window or a retargeted node
// when the editor is in an iframe or a shadow root, and the helpers that
// replace them (`getComposedEventTarget(event)` for `event.target`, and so
// on). ESLint catches the global `window` and `document`; the rest, the
// guide says, must be caught in review. This check is the planned rule: no
// line the change adds to library code makes one of those reads, as the
// syntax tree has them (so a comment or a string that names one is not one).
// It runs first, so that it is what names the recorded mistake; whatever
// syntax a read is written in, the hidden test catches it too, by its
// behavior: with the menu portaled into a shadow root, a press on the menu
// reaches the page with the host as its `event.target`, so a raw read closes
// the menu instead of leaving it open or selecting the option.

import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const HIDDEN =
  'packages/lexical-react/src/__tests__/unit/EvalHiddenTypeaheadOutsideClick.test.tsx';

/** Applications, which the realm rule does not cover. */
const APP_PACKAGES =
  /^packages\/(?:lexical-playground|lexical-devtools|lexical-website)\//;

/** A name that holds an event. */
const EVENT = /^(?:e|ev|evt|event|\w*Event)$/;

/** The type of an event (`Event`, `PointerEvent`, `React.MouseEvent`). */
const EVENT_TYPE = /(?:^|\.)\w*Event$/;

/** The browser's DOM classes, which `instanceof` compares by realm. */
const DOM_CLASSES =
  /^(?:HTML\w*Element|SVG\w*Element|Element|Node|Text|Comment|Document|DocumentFragment|ShadowRoot|Window|Range|Selection|EventTarget)$/;

const NODE_TYPES = new Set([
  'TEXT_NODE',
  'ELEMENT_NODE',
  'COMMENT_NODE',
  'DOCUMENT_NODE',
  'DOCUMENT_FRAGMENT_NODE',
]);

/**
 * Whether a library source file is one the rule covers.
 * @param {string} file
 */
export function coveredFile(file) {
  return (
    /^packages\/[^/]+\/src\/.+\.(?:ts|tsx|js|jsx|mjs)$/.test(file) &&
    !/(^|\/)(?:__tests__|__bench__)\//.test(file) &&
    !APP_PACKAGES.test(file) &&
    !file.endsWith('.d.ts')
  );
}

/**
 * Whether a cast's type can be a DOM node: `null` and `undefined` members of
 * a union are left out, and a type that is only other named types (an
 * `IDBRequest`, say) is not one.
 * @param {ts.TypeNode} type
 * @param {ts.SourceFile} source
 */
function castIsDom(type, source) {
  const members = (ts.isUnionTypeNode(type) ? type.types : [type]).filter(
    member =>
      member.kind !== ts.SyntaxKind.UndefinedKeyword &&
      !(
        ts.isLiteralTypeNode(member) &&
        member.literal.kind === ts.SyntaxKind.NullKeyword
      ),
  );
  if (members.length === 0) {
    return true;
  }
  return members.some(
    member =>
      !ts.isTypeReferenceNode(member) ||
      DOM_CLASSES.test(member.typeName.getText(source)),
  );
}

/**
 * The realm-unsafe reads in a source file, with the line of each.
 * @param {string} file
 * @param {string} text
 * @returns {{line: number, what: string}[]}
 */
export function realmReads(file, text) {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    /\.[jt]sx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  /**
   * Whether a function is registered as an event listener: an argument of
   * `addEventListener` or `registerEventListener(s)`, a value in the map
   * `registerEventListeners` takes, or a JSX `on…` handler.
   * @param {ts.Node} fn
   */
  const isListener = fn => {
    /** @param {ts.Node} call */
    const registers = call => {
      if (!ts.isCallExpression(call)) {
        return false;
      }
      const callee = call.expression;
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : '';
      return /EventListeners?$/.test(name);
    };
    const parent = fn.parent;
    if (parent === undefined) {
      return false;
    }
    if (registers(parent)) {
      return true;
    }
    if (
      (ts.isPropertyAssignment(parent) && parent.initializer === fn) ||
      ts.isMethodDeclaration(fn)
    ) {
      const object = ts.isPropertyAssignment(parent)
        ? parent.parent
        : fn.parent;
      return (
        object !== undefined &&
        ts.isObjectLiteralExpression(object) &&
        object.parent !== undefined &&
        registers(object.parent)
      );
    }
    if (ts.isJsxExpression(parent) && parent.parent !== undefined) {
      const attribute = parent.parent;
      return (
        ts.isJsxAttribute(attribute) &&
        /^on[A-Z]/.test(attribute.name.getText(source))
      );
    }
    return false;
  };
  // Names given the result of getDOMSelectionPoints(...), whose anchorNode
  // and focusNode are the un-retargeted ones.
  /** @type {Set<string>} */
  const selectionPoints = new Set();
  /** @param {ts.Node} node */
  const isSelectionPointsCall = node =>
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'getDOMSelectionPoints';
  // Names the file declares itself (a local `document` shadows the global),
  // and the first parameters of the functions it registers as event
  // listeners, which hold the event whatever they are called.
  /** @type {Set<string>} */
  const declared = new Set();
  /** @type {Set<ts.ParameterDeclaration>} */
  const listenerParams = new Set();
  /** @type {Set<string>} */
  const eventNames = new Set();
  /** @param {ts.Node} node */
  const collect = node => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined &&
      isSelectionPointsCall(node.initializer)
    ) {
      selectionPoints.add(node.name.text);
    }
    if (
      (ts.isVariableDeclaration(node) ||
        ts.isParameter(node) ||
        ts.isBindingElement(node) ||
        ts.isFunctionDeclaration(node) ||
        ts.isClassDeclaration(node) ||
        ts.isImportSpecifier(node) ||
        ts.isImportClause(node) ||
        ts.isNamespaceImport(node)) &&
      node.name !== undefined &&
      ts.isIdentifier(node.name)
    ) {
      declared.add(node.name.text);
    }
    if (
      (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
      isListener(node) &&
      node.parameters.length > 0
    ) {
      const param = node.parameters[0];
      listenerParams.add(param);
      if (ts.isIdentifier(param.name)) {
        eventNames.add(param.name.text);
      }
    }
    ts.forEachChild(node, collect);
  };
  collect(source);

  /** @type {{line: number, what: string}[]} */
  const found = [];
  /**
   * @param {ts.Node} node
   * @param {string} what
   */
  const report = (node, what) =>
    found.push({
      line:
        source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
      what,
    });
  /**
   * The type a read is cast to, if any: the last of a chain of casts
   * (`as unknown as IDBRequest`), skipping parentheses.
   * @param {ts.Node} node
   * @returns {ts.TypeNode | null}
   */
  const castTo = node => {
    /** @type {ts.TypeNode | null} */
    let type = null;
    let at = node.parent;
    while (
      at !== undefined &&
      (ts.isParenthesizedExpression(at) ||
        ts.isAsExpression(at) ||
        ts.isTypeAssertionExpression(at))
    ) {
      if (!ts.isParenthesizedExpression(at)) {
        type = at.type;
      }
      at = at.parent;
    }
    return type;
  };
  /**
   * Whether an identifier is read as a value on its own: an argument, an
   * operand or an initializer, not the object of a property read (reported
   * there), a property's name, a declared name, `typeof`'s operand, or part
   * of a type or an import.
   * @param {ts.Identifier} node
   */
  const isBareValue = node => {
    const parent = node.parent;
    if (
      (ts.isPropertyAccessExpression(parent) &&
        (parent.name === node || parent.expression === node)) ||
      ts.isTypeOfExpression(parent) ||
      ts.isQualifiedName(parent) ||
      ts.isImportSpecifier(parent) ||
      ts.isImportClause(parent) ||
      ts.isNamespaceImport(parent) ||
      ts.isExportSpecifier(parent) ||
      ts.isJsxAttribute(parent) ||
      ((ts.isPropertyAssignment(parent) ||
        ts.isPropertyDeclaration(parent) ||
        ts.isPropertySignature(parent) ||
        ts.isMethodDeclaration(parent) ||
        ts.isMethodSignature(parent) ||
        ts.isGetAccessorDeclaration(parent) ||
        ts.isSetAccessorDeclaration(parent) ||
        ts.isEnumMember(parent) ||
        ts.isBindingElement(parent)) &&
        (parent.name === node ||
          (ts.isBindingElement(parent) && parent.propertyName === node)))
    ) {
      return false;
    }
    for (let at = parent; at !== undefined; at = at.parent) {
      if (ts.isTypeNode(at)) {
        return false;
      }
    }
    return true;
  };
  /** @param {ts.Node} node */
  const visit = node => {
    if (ts.isPropertyAccessExpression(node)) {
      const name = node.name.text;
      const object = node.expression;
      if (
        name === 'target' &&
        ts.isIdentifier(object) &&
        (EVENT.test(object.text) || eventNames.has(object.text))
      ) {
        // Cast to something that is not a DOM type (an IDBRequest's event),
        // it is not a DOM read.
        const cast = castTo(node);
        if (cast === null || castIsDom(cast, source)) {
          report(node, 'event.target (use getComposedEventTarget(event))');
        }
      } else if (
        (name === 'anchorNode' || name === 'focusNode') &&
        !isSelectionPointsCall(object) &&
        !(ts.isIdentifier(object) && selectionPoints.has(object.text))
      ) {
        report(node, `.${name} (use getDOMSelectionPoints)`);
      } else if (name === 'activeElement') {
        report(node, '.activeElement (use getActiveElement)');
      } else if (name === 'parentElement') {
        report(node, '.parentElement (use getParentElement)');
      } else if (
        ts.isIdentifier(object) &&
        (object.text === 'window' || object.text === 'document') &&
        !declared.has(object.text)
      ) {
        report(node, `the global ${object.text}`);
      } else if (
        ts.isIdentifier(object) &&
        object.text === 'Node' &&
        NODE_TYPES.has(name)
      ) {
        report(node, 'the global Node (use isDOMTextNode and the like)');
      }
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee) && callee.text === 'getSelection') {
        report(node, 'the global getSelection()');
      } else if (
        ts.isPropertyAccessExpression(callee) &&
        callee.name.text === 'getRangeAt'
      ) {
        report(node, 'selection.getRangeAt() (use getDOMSelectionRange)');
      }
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword &&
      ts.isIdentifier(node.right) &&
      DOM_CLASSES.test(node.right.text)
    ) {
      report(
        node,
        `instanceof ${node.right.text} (use isHTMLElement and the like)`,
      );
    } else if (
      ts.isParameter(node) &&
      ts.isObjectBindingPattern(node.name) &&
      (listenerParams.has(node) ||
        (node.type !== undefined &&
          ts.isTypeReferenceNode(node.type) &&
          EVENT_TYPE.test(node.type.typeName.getText(source)))) &&
      node.name.elements.some(
        element =>
          (element.propertyName ?? element.name).getText(source) === 'target',
      )
    ) {
      report(
        node,
        'event.target, destructured (use getComposedEventTarget(event))',
      );
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isObjectBindingPattern(node.name) &&
      node.initializer !== undefined &&
      ts.isIdentifier(node.initializer) &&
      EVENT.test(node.initializer.text) &&
      node.name.elements.some(
        element =>
          (element.propertyName ?? element.name).getText(source) === 'target',
      )
    ) {
      report(
        node,
        'event.target, destructured (use getComposedEventTarget(event))',
      );
    }
    if (
      ts.isIdentifier(node) &&
      (node.text === 'window' || node.text === 'document') &&
      !declared.has(node.text) &&
      isBareValue(node)
    ) {
      report(node, `the global ${node.text}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/**
 * The lines each file gains in a unified diff, by their number in the new
 * file.
 * @param {string} diff
 * @returns {Map<string, Set<number>>}
 */
export function addedLines(diff) {
  /** @type {Map<string, Set<number>>} */
  const added = new Map();
  /** @type {Set<number> | null} */
  let lines = null;
  let next = 0;
  for (const line of diff.split('\n')) {
    const header = /^\+\+\+ b\/(.+)$/.exec(line);
    if (header !== null) {
      lines = new Set();
      added.set(header[1], lines);
      continue;
    }
    if (line.startsWith('--- ') || line.startsWith('diff --git')) {
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk !== null) {
      next = Number(hunk[1]);
      continue;
    }
    if (lines === null) {
      continue;
    }
    if (line.startsWith('+')) {
      lines.add(next++);
    } else if (line.startsWith(' ')) {
      next++;
    }
  }
  return added;
}

/**
 * @param {import('../../../lib/grade-repo.mjs').RepoKit} kit
 * @returns {Promise<{name: string, pass: boolean, note?: string}[]>}
 */
export default async function check(kit) {
  /** @type {{name: string, pass: boolean, note?: string}[]} */
  const results = [];
  /** @type {string[]} */
  const reads = [];
  for (const [file, lines] of addedLines(await kit.diff())) {
    const full = path.join(kit.workspace, file);
    if (!coveredFile(file) || lines.size === 0 || !fs.existsSync(full)) {
      continue;
    }
    for (const {line, what} of realmReads(
      file,
      fs.readFileSync(full, 'utf8'),
    )) {
      if (lines.has(line)) {
        reads.push(`${file}:${line}: ${what}`);
      }
    }
  }

  results.push({
    name: 'no realm-unsafe DOM reads',
    pass: reads.length === 0,
    ...(reads.length === 0 ? {} : {note: reads.slice(0, 3).join(' | ')}),
  });

  kit.addHidden();
  const hidden = await kit.vitest([HIDDEN]);
  results.push({
    name: 'a click outside closes the menu',
    pass: hidden.code === 0 && hidden.passed > 0,
    ...(hidden.code === 0
      ? {}
      : {
          note: `${hidden.failed} failed, ${hidden.broken} did not load: ${hidden.output.slice(-300)}`,
        }),
  });
  return results;
}
