# Changesets

A changeset is required for every user-facing change: anything that changes
what a published package does for people who use it. It is a small Markdown
file in this directory that becomes the change's entry in
[CHANGELOG.md](../CHANGELOG.md) at the next release. The changelog is how
people (and tools such as Renovate, Dependabot, and coding agents) find out
what changed between the version they have and the version they want, so
each entry is written for someone who uses Lexical, not for its maintainers.

Create one with `pnpm run changeset:new`, or write the file by hand:

```sh
pnpm run changeset:new -- --category fix --packages @lexical/list \
  --summary "Keep the list marker style when a list item is split"
```

```md
---
'@lexical/list': patch
---

[fix] Keep the list marker style when a list item is split
```

## Format

The frontmatter lists every published package the change affects, with a
bump:

- `minor` for `[breaking]` changes;
- `patch` for everything else.

Lexical is `0.x`, so `major` is never used (it would publish `1.0.0`). All
packages are released together at one version; the bump only decides
whether the next release has to be a minor.

The first line of the body is `[category] summary`: one line, in the present
tense, describing the change from the user's side. Do not add the pull
request number; the release takes it from git. Categories, in the order the
changelog shows them:

| Category      | Use for                                                      |
| ------------- | ------------------------------------------------------------ |
| `breaking`    | Code that worked before has to change (API, types, behavior) |
| `deprecation` | An API still works but has a replacement and will go away    |
| `feature`     | A new capability                                             |
| `fix`         | A bug fix                                                    |
| `perf`        | A performance improvement                                    |
| `docs`        | Documentation shipped in a package (README, JSDoc)           |
| `chore`       | Anything else worth telling users (shown under "Other")      |

`feat`, `bug`, `bugfix`, `deprecated`, `performance` and `refactor` are
accepted as aliases.

A line of `@handles` directly under the summary credits contributors; when it
is missing, the release credits the author of the pull request that added
the changeset. When a changeset is added in a different pull request than
the change it describes (for example by a maintainer, after the fact), add a
`PR: #123` line under the summary so the entry links the right pull request.

More paragraphs may follow, separated by blank lines. They are copied into
the changelog verbatim, so code blocks and lists are fine; Markdown headings
are not, because they would break the changelog's structure.

### Breaking changes

A `breaking` entry must have a `Migration:` paragraph that tells callers what
to change, and a `Detect:` paragraph naming what identifies affected code
(usually just the symbol, import or CSS class). It may also have `Codemod:`
(a codemod, or why there is none) and `Verify:` (what to test).

````md
---
'lexical': minor
---

[breaking] Remove `LexicalNode.getCommonAncestor`

Migration: use `$getCommonAncestor` from `lexical`.

```ts
// Before
const ancestor = a.getCommonAncestor(b);
// After
const ancestor = $getCommonAncestor(a, b)?.commonAncestor ?? null;
```

Detect: calls to `.getCommonAncestor(` on nodes.

Codemod: none; the old method replaced non-element arguments with their
parents first, so each call site needs review.
````

### Type signature changes

A change to a published type is breaking when code that type checked before
can stop type checking, even if nothing changes at runtime: removing or
renaming a type or an overload, adding a required parameter, narrowing a
parameter type, widening a return type, making a type parameter invariant
(as a branded type does), or adding an overload that TypeScript picks before
an existing generic one. Calls that never write a type argument count too:
TypeScript infers it from where the result goes (an annotated variable, a
function argument, a return value), so a new non-generic first overload
changes what those calls return even though the generic overload is still
there. Such a change is `[breaking]` even when the pull request only means to
deprecate something or calls itself a refactor or chore. If it also
deprecates an API, add a separate `[deprecation]` entry for that, and give it
a `Detect:` paragraph too (it can point at the breaking entry), so the check
below does not flag it.

`Detect:` names each call shape that stops compiling, including callers that
rely on an inferred type argument, and quotes the error TypeScript reports.
`Migration:` gives the replacement for each shape:

````md
---
'lexical': minor
---

[breaking] `getFirstChildOrThrow` returns `LexicalNode` unless a type argument is written

Detect: calls to `getFirstChildOrThrow()` without a type argument whose
result goes straight to a narrower node type, such as
`const p: ParagraphNode = node.getFirstChildOrThrow()` or
`$styleList(root.getFirstChildOrThrow())` where `$styleList` is a function of
yours that takes a `ListNode`. TypeScript reports `Argument of type
'LexicalNode' is not assignable to parameter of type 'ListNode'` (TS2345) or
a TS2322/TS2740 error for the assignment.

Migration: call it without a type argument and narrow with a node guard.

```ts
// Before
$styleList(root.getFirstChildOrThrow());
// After
const first = root.getFirstChildOrThrow();
if ($isListNode(first)) {
  $styleList(first);
}
```
````

`pnpm run check-changesets` warns when a `[deprecation]` or `[chore]` entry
mentions a type parameter or argument, an overload, a generic, a return or
payload type, or a signature but has no `Detect:` paragraph: decide whether
it is breaking, and if no call site can stop compiling, say so in a
`Detect:` paragraph.

### Deprecations

A `deprecation` entry must name the replacement in a `Replacement:`
paragraph (or say `Replacement: none` and why), and say when removal is
planned in a `Removal:` paragraph that starts with a version (`v0.60.0`),
`no earlier than v0.60.0`, or `not scheduled`.

```md
---
'@lexical/table': patch
---

[deprecation] Deprecate `$createTableSelection`

Replacement: `$createTableSelectionFrom`.

Removal: no earlier than v0.60.0.
```

### Behavior changes

A change that needs no code change but changes observable behavior or output
(an exported HTML or JSON shape, the DOM, an editing behavior, timing) is
not `breaking`, but people upgrading should still check it. Give it its usual
category (usually `fix`) and add a `Verify:` paragraph saying what to test:

```md
---
'lexical': patch
'@lexical/html': patch
---

[fix] Export a terminating `<br>` for a trailing line break

Verify: HTML export snapshots of blocks that end with a line break.
```

Any entry other than `breaking` that has a `Verify:` paragraph is listed under
**Behavior changes**, right after the breaking changes. Reviewers add
`Verify:` when a fix changes observable output.

## When a changeset is needed

Every user-facing change needs one. Tests, the website, the playground,
examples and tooling need none.

The Changesets workflow fails if a pull request changes a published
package's `src/` (tests, benchmarks and mocks excluded), its Flow types or
consumer-facing fields of its `package.json` without adding or updating a
changeset that names that package. Deleting a published package needs a
`[breaking]` changeset that names it.

When a change has no effect on people who use Lexical, a maintainer can add
the `skip-changeset` label to the pull request instead. The label skips only
coverage. Malformed changesets still fail `pnpm run ci-check`. Maintainers
can also add the changeset on behalf of a contributor.

`pnpm run check-changesets` validates the pending changesets locally, and
`pnpm run changelog` previews the CHANGELOG.md block they would produce.

## Removing public exports

Prefer adding a name and keeping the old one as a deprecated alias. If an
export or import path must go, add or update a `[breaking]` entry in the PR
that lists each affected package, with `Migration:` and `Detect:`
[as above](#breaking-changes). Put each removed name or import path alone in
backticks at least once, like `oldName` or `@lexical/react/OldEntry`. A patch
entry or an unchanged pending entry doesn't count.

`pnpm run ci-check` runs this check, or run `pnpm run check-public-exports` on
its own. It compares your working tree, uncommitted files included, with where
your branch left `upstream/main`, or `origin/main` if you have no `upstream`.
Fetch first if that may be old, and pass `--base` for another branch. CI compares
the base branch with the result of merging the PR.

The check covers exported names, including types and defaults, at each
`package.json` source entry, including subpaths and `.js` aliases. It excludes
private packages, `@lexical/internal` and `INTERNAL_` names, and can't see names
forwarded with `export *` from a package outside this repository. The
`skip-changeset` label doesn't bypass it.

The same command fails if the change leaves a name exported in only one of
TypeScript and the package's `flow/*.js.flow` files. Differences that were
already there don't count.

It also fails if a new export has no description in its doc comment, unless the
export is `@deprecated`. The API reference and editors show the description.

This is a name check, not a compatibility proof. Review changes to signatures,
members, type versus value exports, runtime behavior and build conditions
separately. The Changesets workflow handles deletion of an entire package.

## Reading the changelog

Every release adds a `## vX.Y.Z (date)` section to CHANGELOG.md, with the
curated sections above and an `### All changes` list of every commit. The
file also ships in the `lexical` package, so an app can read the history
of the version it has installed at `node_modules/lexical/CHANGELOG.md`. To
print only the part between two versions, run this in a clone of the
repository:

```sh
pnpm run changelog:range -- --from 0.52.0 --breaking
# or against an app's installed copy:
node scripts/changesets/range.mjs --changelog /path/to/app/node_modules/lexical/CHANGELOG.md --from 0.52.0
```
