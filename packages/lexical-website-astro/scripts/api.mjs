/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// Turns the public packages' types and doc comments into one data file for the
// API reference: a page for every module and one for every export.

import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import * as prettier from 'prettier';
import {
  Application,
  ReferenceReflection,
  Reflection,
  ReflectionKind as Kind,
  ReflectionType,
} from 'typedoc';

import {packagesManager} from '../../../scripts/shared/packagesManager.mjs';
import {externalSymbolLinkMappings} from '../../lexical-website/src/plugins/lexical-typedoc-plugin-external-links/index.mjs';

const require = createRequire(import.meta.url);
const REPO = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);

const KINDS = {
  [Kind.Class]: 'class',
  [Kind.Enum]: 'enum',
  [Kind.Function]: 'function',
  [Kind.Interface]: 'interface',
  [Kind.TypeAlias]: 'type',
  [Kind.Variable]: 'variable',
};
const VALUES = Kind.FunctionOrMethod | Kind.Variable;

/** Tags with a place of their own on a page. */
const PLACED_TAGS = ['@category', '@group', '@param', '@returns', '@typeParam'];

const plugin = name =>
  path.join(REPO, 'packages/lexical-website/src/plugins', name, 'index.mjs');

/** `(a: string, ...rest: any[])`: TypeDoc leaves out the `...` and the `?`. */
const parameterList = ({parameters = []}) =>
  `(${parameters
    .map(
      parameter =>
        `${parameter.flags.isRest ? '...' : ''}${nameOf(parameter)}${
          isOptional(parameter) && !parameter.flags.isRest ? '?' : ''
        }: ${parameter.type ?? 'any'}`,
    )
    .join(', ')})`;
const nameOf = parameter =>
  parameter.name === '__namedParameters' ? 'options' : parameter.name;
const isOptional = parameter =>
  parameter.flags.isOptional || Boolean(parameter.defaultValue);
/** `text/html` has to be quoted, and `[Symbol.iterator]` not. */
const keyOf = ({flags, name}) =>
  (flags.isReadonly ? 'readonly ' : '') +
  (/^(?:[\w$]+|\[.*\])$/.test(name) ? name : `'${name}'`) +
  (flags.isOptional ? '?' : '');
const typeParameters = list =>
  list?.length
    ? `<${list
        .map(
          ({name, type, default: fallback}) =>
            name +
            (type ? ` extends ${type}` : '') +
            (fallback ? ` = ${fallback}` : ''),
        )
        .join(', ')}>`
    : '';
const signatureText = (name, signature, separator = ': ') =>
  name +
  typeParameters(signature.typeParameters) +
  parameterList(signature) +
  separator +
  (signature.type ?? 'void');
const indexText = signature =>
  `[${signature.parameters
    .map(({name, type}) => `${name}: ${type}`)
    .join(', ')}]: ${signature.type}`;

// The type of a function, or of an object, written where it is used. TypeDoc
// also leaves out the `new` of a constructor's.
ReflectionType.prototype.getTypeString = function () {
  const {
    children = [],
    indexSignatures = [],
    signatures = [],
  } = this.declaration;
  const word = signature =>
    signature.kindOf(Kind.ConstructorSignature) ? 'new ' : '';
  if (
    signatures.length === 1 &&
    children.length + indexSignatures.length === 0
  ) {
    return signatureText(word(signatures[0]), signatures[0], ' => ');
  }
  const parts = [
    ...signatures.map(signature => signatureText(word(signature), signature)),
    ...children.flatMap(child =>
      child.signatures
        ? child.signatures.map(signature =>
            signatureText(keyOf(child), signature),
          )
        : `${keyOf(child)}: ${child.type}`,
    ),
    ...indexSignatures.map(indexText),
  ];
  return parts.length === 0 ? '{}' : `{ ${parts.join('; ')} }`;
};

async function convert() {
  const app = await Application.bootstrapWithPlugins({
    disableGit: true,
    entryPoints: packagesManager
      .getPublicPackages()
      .flatMap(pkg =>
        pkg
          .getExportedNpmModuleEntries()
          .map(entry => pkg.resolve('src', entry.sourceFileName)),
      ),
    excludeInternal: true,
    externalSymbolLinkMappings,
    gitRevision: 'main',
    logLevel: 'Error',
    plugin: [
      plugin('lexical-typedoc-plugin-external-links'),
      require.resolve('typedoc-plugin-no-inherit'),
      plugin('lexical-typedoc-plugin-module-name'),
      plugin('lexical-typedoc-plugin-api-groups'),
      plugin('lexical-typedoc-plugin-command-group'),
      require.resolve('typedoc-plugin-rename-defaults'),
    ],
    skipErrorChecking: true,
    sourceLinkTemplate:
      'https://github.com/meta/lexical/tree/{gitRevision}/packages/{path}#L{line}',
    tsconfig: path.join(REPO, 'tsconfig.build.json'),
  });
  const project = await app.convert();
  if (project === undefined) {
    throw new Error('TypeDoc could not read the public packages');
  }
  // TypeDoc gives a file's license to the first export below it.
  for (const reflection of Object.values(project.reflections)) {
    if (reflection.comment?.summary[0]?.text.startsWith('Copyright (c) Meta')) {
      reflection.comment = undefined;
    }
  }
  return project;
}

/** `@lexical/react/LexicalComposer` -> `lexical_react_LexicalComposer`, as the URLs always had it. */
const slugOf = name =>
  name.replace(/(?:@lexical\/(?:react\/)?[^/]+|lexical)/, found =>
    found.replace(/^@/, '').replaceAll('/', '_'),
  );
const moduleUrl = name => `/docs/api/modules/${slugOf(name)}`;

const target = reflection =>
  reflection instanceof ReferenceReflection
    ? reflection.getTargetReflectionDeep()
    : reflection;

/**
 * Where each reflection is documented.
 * @param {import('typedoc').ProjectReflection} project
 */
function links(project) {
  // `EventHandler` and `eventHandler` would be one file on some disks: the
  // type of such a pair gets a suffix.
  const valueNames = new Set(
    project.children.flatMap(module =>
      (module.children ?? [])
        .filter(child => child.kindOf(VALUES))
        .map(child => `${module.name}/${child.name.toLowerCase()}`),
    ),
  );
  const pageUrl = item => {
    const clash =
      !item.kindOf(VALUES) &&
      valueNames.has(`${item.parent.name}/${item.name.toLowerCase()}`);
    return `${moduleUrl(item.parent.name)}/${item.name}${clash ? '-type' : ''}`;
  };
  const url = reflection => {
    const item = target(reflection);
    if (!item) {
      return null;
    }
    if (item.kindOf(Kind.Module)) {
      return moduleUrl(item.name);
    }
    let top = item;
    while (top.parent && !top.parent.kindOf(Kind.Module)) {
      if (top.parent.isProject()) {
        return null;
      }
      top = top.parent;
    }
    if (!top.parent) {
      return null;
    }
    if (item === top || item.kindOf(Kind.CallSignature)) {
      return pageUrl(top);
    }
    const member = item.kindOf(Kind.SomeSignature) ? item.parent : item;
    // What is deeper than a member, like a property of a parameter's type, has
    // no anchor of its own.
    return member.parent === top && member.name !== '__type'
      ? `${pageUrl(top)}#${member.name}`
      : pageUrl(top);
  };
  return {pageUrl, url};
}

/**
 * The API reference as data. Every `doc`, `summary` and `md` is Markdown.
 * @returns {Promise<{modules: object[], entries: object[]}>}
 */
export async function apiData() {
  const project = await convert();
  const {pageUrl, url} = links(project);

  const markdown = parts =>
    (parts ?? [])
      .map(part => {
        if (part.kind !== 'inline-tag') {
          return part.text;
        }
        const href =
          typeof part.target === 'string'
            ? part.target
            : part.target instanceof Reflection
              ? url(part.target)
              : null;
        const text =
          part.text.replace(/^(?:lexical|@lexical\/[^!]+)!/, '') || part.text;
        const code = text.includes('`') ? text : `\`${text}\``;
        return href ? `[${code}](${href})` : code;
      })
      .join('')
      .trim();
  const firstParagraph = text => text.split(/\n\s*\n/)[0].replace(/\s+/g, ' ');
  const tagsOf = comment => [
    // TypeDoc keeps a tag that has no text of its own apart.
    ...(comment?.hasModifier('@experimental')
      ? [{md: '', tag: 'experimental'}]
      : []),
    ...(comment?.blockTags ?? [])
      .filter(tag => !PLACED_TAGS.includes(tag.tag))
      .map(tag => ({md: markdown(tag.content), tag: tag.tag.slice(1)})),
  ];
  const returnsOf = comment => markdown(comment?.getTag?.('@returns')?.content);
  const sourceOf = reflection => reflection.sources?.[0]?.url;

  const format = async code => {
    try {
      const text = await prettier.format(code, {
        parser: 'typescript',
        printWidth: 76,
        singleQuote: true,
      });
      return text.trim();
    } catch {
      // Not a declaration on its own: shown as TypeDoc prints it.
      return code;
    }
  };
  /**
   * What is documented inside of a type: the properties of an object, the
   * parameters of a callback, the options of a union.
   */
  const fieldsIn = (type, prefix = '') => {
    if (type instanceof ReflectionType) {
      const {children = [], signatures = []} = type.declaration;
      return [
        ...children.flatMap(child => {
          const name = prefix ? `${prefix}.${child.name}` : child.name;
          const comment = child.signatures?.[0].comment ?? child.comment;
          const doc = [
            comment?.hasModifier('@experimental') && 'Experimental.',
            markdown(comment?.summary),
          ]
            .filter(Boolean)
            .join(' ');
          const field = {
            doc,
            name,
            optional: child.flags.isOptional,
            type: child.signatures
              ? signatureText('', child.signatures[0], ' => ')
              : String(child.type),
          };
          return [...(doc ? [field] : []), ...fieldsIn(child.type, name)];
        }),
        ...signatures.flatMap(signature =>
          parametersOf(signature)
            .filter(({doc}) => doc)
            .map(field => ({...field, name: `${prefix}(${field.name})`})),
        ),
      ];
    }
    const inner = type?.types ?? type?.typeArguments ?? [type?.elementType];
    return inner.flatMap((part, index) => {
      const doc = markdown(type?.elementSummaries?.[index]);
      return [
        ...(doc ? [{doc, name: String(part), type: ''}] : []),
        ...(part ? fieldsIn(part, prefix) : []),
      ];
    });
  };
  /** Every property of an object type, documented or not. */
  const keysIn = type =>
    type instanceof ReflectionType
      ? (type.declaration.children ?? []).flatMap(child => [
          child.name,
          ...keysIn(child.type),
        ])
      : (type?.types ?? type?.typeArguments ?? []).flatMap(keysIn);
  const parametersOf = signature =>
    (signature.parameters ?? []).flatMap(parameter => {
      const name = nameOf(parameter);
      const fields = fieldsIn(parameter.type, name);
      return [
        {
          default: parameter.defaultValue || undefined,
          doc: markdown(parameter.comment?.summary),
          name,
          optional: isOptional(parameter),
          // Its properties follow, each on its own.
          type:
            fields.length > 0 && parameter.type?.declaration?.children
              ? 'object'
              : String(parameter.type ?? 'any'),
        },
        ...fields,
      ];
    });
  /**
   * @param signature
   * @param {string} code
   * @param [shared] the comment on all of its overloads, shown above them
   */
  const describeSignature = (signature, code, shared) => {
    const own = signature.comment === shared ? undefined : signature.comment;
    return {
      code,
      doc: markdown(own?.summary),
      params: parametersOf(signature).map(parameter => ({
        ...parameter,
        doc:
          parameter.doc ||
          markdown(
            shared?.blockTags.find(
              ({name, tag}) => tag === '@param' && name === parameter.name,
            )?.content,
          ),
      })),
      returns: {
        doc: returnsOf(own) || returnsOf(shared),
        type: String(signature.type ?? 'void'),
      },
      tags: tagsOf(own),
    };
  };
  const signaturesOf = (name, list, shared) =>
    Promise.all(
      list.map(async signature =>
        describeSignature(
          signature,
          await format(`function ${signatureText(name, signature)};`),
          shared,
        ),
      ),
    );

  const MEMBER_KINDS = ['constructor', 'property', 'accessor', 'method'];
  /** The code of a member has the types of its parameters: list the documented. */
  const documented = ({returns, ...signature}) => ({
    ...signature,
    params: signature.params.filter(({doc}) => doc),
    returns: returns?.doc ? {doc: returns.doc} : undefined,
  });
  const describeMember = member => {
    const kind = member.kindOf(Kind.Constructor)
      ? 'constructor'
      : member.signatures
        ? 'method'
        : member.getSignature || member.setSignature
          ? 'accessor'
          : 'property';
    const about = {
      doc: member.signatures ? markdown(member.comment?.summary) : '',
      kind,
      name: member.name,
      source: sourceOf(member),
      static: Boolean(member.flags.isStatic),
    };
    if (member.signatures) {
      return {
        ...about,
        signatures: member.signatures.map(signature =>
          documented(
            describeSignature(
              signature,
              signatureText(
                kind === 'constructor'
                  ? `new ${member.parent.name}`
                  : keyOf(member),
                kind === 'constructor'
                  ? {parameters: signature.parameters, type: signature.type}
                  : signature,
              ),
              member.comment,
            ),
          ),
        ),
      };
    }
    const type =
      member.getSignature?.type ??
      member.setSignature?.parameters[0].type ??
      member.type;
    const {comment} = member.getSignature ?? member.setSignature ?? member;
    const callback =
      type instanceof ReflectionType &&
      type.declaration.signatures?.length === 1
        ? type.declaration.signatures[0]
        : undefined;
    const own = {
      code: `${member.getSignature && !member.setSignature ? 'readonly ' : ''}${keyOf(member)}: ${type ?? 'unknown'}`,
      doc: markdown(comment?.summary),
      params: callback ? parametersOf(callback) : fieldsIn(type),
      returns: {doc: returnsOf(comment) || returnsOf(callback?.comment)},
      tags: tagsOf(comment),
    };
    return {...about, signatures: [documented(own)]};
  };
  /** An anchor is the member's name; a static twin's has a number. */
  const withIds = members => {
    const counts = new Map();
    return members.map(member => {
      const count = counts.get(member.name) ?? 0;
      counts.set(member.name, count + 1);
      return {
        ...member,
        id: count === 0 ? member.name : `${member.name}-${count}`,
      };
    });
  };
  const listMembers = item => [
    ...(item.children ?? [])
      .filter(member => !member.flags.isPrivate)
      .map(describeMember)
      .sort(
        (a, b) => MEMBER_KINDS.indexOf(a.kind) - MEMBER_KINDS.indexOf(b.kind),
      ),
    ...(item.indexSignatures ?? []).map(signature => ({
      doc: '',
      isIndex: true,
      kind: 'property',
      name: `[${signature.parameters[0].name}]`,
      signatures: [
        {
          code: indexText(signature),
          doc: markdown(signature.comment?.summary),
          params: [],
          tags: tagsOf(signature.comment),
        },
      ],
      source: sourceOf(signature) ?? sourceOf(item),
      static: false,
    })),
  ];

  const describe = async (module, group, item) => {
    const kind = KINDS[item.kind];
    const inType =
      item.type instanceof ReflectionType
        ? item.type.declaration.signatures
        : undefined;
    const signatures =
      kind === 'function'
        ? item.signatures
        : kind === 'variable'
          ? inType
          : undefined;
    // What is said about the whole. Overloads have comments of their own.
    const comment =
      item.comment ??
      (signatures?.length === 1 ? signatures[0].comment : undefined);
    const doc = markdown(comment?.summary);
    const entry = {
      doc,
      group: group.title,
      kind,
      module: module.name,
      name: item.name,
      source: sourceOf(item),
      summary: firstParagraph(
        doc || markdown(signatures?.[0].comment?.summary),
      ),
      tags: tagsOf(comment),
      url: pageUrl(item),
    };
    if (keysIn(item.type).length > 0) {
      entry.keys = keysIn(item.type);
    }
    if (signatures) {
      entry.signatures = await signaturesOf(item.name, signatures, comment);
    } else if (kind === 'variable') {
      entry.code = await format(`const ${item.name}: ${item.type};`);
      entry.fields = fieldsIn(item.type);
      entry.returns = {doc: returnsOf(comment)};
    } else if (kind === 'type' && item.type) {
      entry.fields = fieldsIn(item.type);
      entry.returns = {
        doc: returnsOf(comment) || returnsOf(inType?.[0].comment),
      };
      entry.code = await format(
        `type ${item.name}${typeParameters(item.typeParameters)} = ${item.type};`,
      );
    } else {
      const list = (word, types) =>
        types?.length ? ` ${word} ${types.join(', ')}` : '';
      entry.code =
        `${kind} ${item.name}${typeParameters(item.typeParameters)}` +
        list('extends', item.extendedTypes) +
        // A class whose type alone is exported reads as an interface.
        list(
          kind === 'class' ? 'implements' : 'extends',
          item.implementedTypes,
        ) +
        // An interface of something that can be called.
        (item.signatures?.length
          ? ` {\n${item.signatures.map(signature => `  ${signatureText('', signature)};\n`).join('')}}`
          : '');
      entry.members = withIds(listMembers(item));
    }
    return entry;
  };

  const modules = [];
  const entries = [];
  for (const module of project.children.filter(child =>
    child.kindOf(Kind.Module),
  )) {
    const own = new Set(module.children);
    const groups = [];
    for (const group of module.groups ?? []) {
      const items = [];
      for (const child of group.children.filter(item => own.has(item))) {
        const item = target(child);
        if (!item || KINDS[item.kind] === undefined) {
          continue;
        }
        if (child !== item) {
          // Another module's export: listed here, documented there.
          const comment = item.signatures?.[0]?.comment ?? item.comment;
          items.push({
            name: child.name,
            summary: firstParagraph(markdown(comment?.summary)),
            url: url(item),
          });
          continue;
        }
        const entry = await describe(module, group, item);
        entries.push(entry);
        items.push({name: entry.name, summary: entry.summary, url: entry.url});
      }
      if (items.length > 0) {
        groups.push({
          doc: markdown(group.description),
          items,
          title: group.title,
        });
      }
    }
    modules.push({
      doc: markdown(module.comment?.summary),
      groups,
      name: module.name,
      package: module.name
        .split('/')
        .slice(0, module.name.startsWith('@') ? 2 : 1)
        .join('/'),
      slug: slugOf(module.name),
      url: moduleUrl(module.name),
    });
  }
  addGroupIds(modules, entries);
  return {entries, modules};
}

const slugify = text =>
  text
    .toLowerCase()
    .replace(/[^\w\- ]/g, '')
    .replaceAll(' ', '-');

/**
 * A group's anchor is its title, unless that is the old anchor of an export or
 * of a member of one.
 */
function addGroupIds(modules, entries) {
  for (const {groups, name: moduleName} of modules) {
    const names = new Set(
      [
        ...groups.flatMap(({items}) => items),
        ...entries
          .filter(({module}) => module === moduleName)
          .flatMap(({members = []}) => members),
      ].map(({name}) => slugify(name)),
    );
    for (const group of groups) {
      const slug = slugify(group.title);
      group.id = names.has(slug) ? `${slug}_1` : slug;
    }
  }
}

const KIND_ORDER = ['class', 'interface', 'type', 'variable', 'function'];

/**
 * The old site had one page for a module, with an anchor for everything in it
 * (`/docs/api/modules/lexical#createeditor`). Where each of them is now, by
 * module page. Of several members with one name the first on that page had the
 * plain anchor, and the others a number after it: `clone`, `clone-1`.
 * @param {Awaited<ReturnType<typeof apiData>>} api
 * @returns {Record<string, Record<string, string>>}
 */
export function oldAnchors({entries, modules}) {
  const byModule = Map.groupBy(
    entries.toSorted(
      (a, b) =>
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
        a.name.localeCompare(b.name),
    ),
    entry => entry.module,
  );
  return Object.fromEntries(
    modules.map(({groups, name: moduleName, url}) => {
      const anchors = new Map();
      const counts = new Map();
      // The one member named only by a sign, `$`, had `_`.
      const anchorOf = name => slugify(name) || '_';
      const add = (name, place) => {
        const slug = anchorOf(name);
        const count = counts.get(slug) ?? 0;
        counts.set(slug, count + 1);
        anchors.set(count === 0 ? slug : `${slug}-${count}`, place);
      };
      // Names that nothing above has: a parameter's, or a link to what another
      // module documents.
      const others = [];
      // Then the properties of an exported object or a type, for what no
      // description has.
      const keys = [];
      for (const entry of byModule.get(moduleName) ?? []) {
        const describe = (place, signatures) =>
          others.push(
            ...signatures.flatMap(({params}) =>
              params.map(({name}) => [name, place]),
            ),
          );
        add(entry.name, entry.url);
        describe(entry.url, entry.signatures ?? []);
        others.push(...(entry.fields ?? []).map(({name}) => [name, entry.url]));
        keys.push(...(entry.keys ?? []).map(name => [name, entry.url]));
        for (const {id, isIndex, name, signatures} of entry.members ?? []) {
          if (isIndex) {
            continue; // An index signature had none.
          }
          const place = `${entry.url}#${id}`;
          add(name, place);
          describe(place, signatures);
        }
      }
      for (const {name, url: place} of groups.flatMap(({items}) => items)) {
        others.push([name, place]);
      }
      for (const [name, place] of [...others, ...keys]) {
        if (!anchors.has(anchorOf(name))) {
          anchors.set(anchorOf(name), place);
        }
      }
      return [url, Object.fromEntries(anchors)];
    }),
  );
}
