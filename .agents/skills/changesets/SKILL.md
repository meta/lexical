---
name: changesets
description: Use when deciding whether a Lexical change needs a changeset, writing or reviewing an entry, or diagnosing missing package coverage.
---

# Record a change for people upgrading Lexical

1. List the published packages whose behavior, types (including Flow), API
   or shipped docs change. Use their npm names, not their directory names.
   Tests, website, playground, examples and tooling alone need no entry.
2. Use the [format and examples](../../../.changeset/README.md) to choose
   categories and bumps. Check old callers, including inferred type arguments,
   overload order and narrowed or branded types. If a previously valid call
   stops compiling, it's breaking even if the intent was deprecation. Quote
   the error in review and identify the affected call shapes.
3. Run `pnpm run changeset:new -- --category fix --packages @lexical/list --summary "..."`
   with the actual category, names and summary, or write the file by hand.
   Write for the person upgrading, not the author. Include the required
   migration and detection guidance for breaks, replacement and removal
   timing for deprecations, and `Verify:` for changed observable behavior.
   Add missing verification guidance when reviewing. Keep breaking changes
   and deprecations in separate entries and include `Detect:` in both when
   they accompany one another.
4. Run `pnpm run check-changesets` for format and `pnpm run changelog` to
   preview. For committed changes, also run `pnpm run check-changesets -- --base origin/main`
   against an up-to-date base, substituting the actual PR base for a stack.

## The task is complete when

All affected packages are covered and the preview tells users what to do.
If the check flags a change with no user impact, explain why and follow the
[maintainer exemption process](../../../CONTRIBUTING.md#changesets). The
exemption doesn't excuse a malformed file.
