---
name: pull-requests
description: Use before committing Lexical changes, writing a pull request title, description or test plan, or reviewing a contribution.
---

# Prepare a Lexical change for review

Use the [PR template](../../../.github/pull_request_template.md) for **every
commit message** and PR. Follow its comments but omit them, empty sections
and placeholders from the result. Keep the evidence with the change.

1. Before a fix, run the new regression test on the broken implementation.
   Save the command, failing assertion and relevant output. If the fix
   already exists, remove only the fix for that check, keeping the new test
   and unrelated changes. See [testing](../testing/SKILL.md).
2. Read the whole diff, including new files. Get an independent review of
   agent-written changes in a fresh session: give the reviewer the request
   and the diff, not the author's conclusions. Verify findings in the source
   or with a reproducer. Resolve confirmed issues and review the final diff
   yourself. If independent review isn't available, say so.
3. Finish generation, ESLint fixes and Prettier before final checks. Run the
   same test again, the affected suites and `pnpm run ci-check`. If a formatter
   or commit hook changes a file, rerun its checks and refresh the evidence.
4. Write the message from the actual results:

   - **Subject:** `[Affected Packages] PR Type: title`. Use one bracket per
     affected directory under `packages/`, like `[lexical][lexical-react]`,
     or `[*]` for repo-wide work. Use a type from the template. Tooling and
     tests alone are `Chore`.
   - **`## Description`**: explain current behavior and what changes. Include
     `Closes #123` only for an actual issue. The optional `## Changeset`
     section doesn't replace the [changeset](../changesets/SKILL.md) file.
   - **`## Test plan`**: under `### Before` and `### After`, paste commands
     and verbatim excerpts from the runs above, not reconstructed output,
     summaries or an earlier run. Without a failing test, show real before
     and after evidence instead. Include screenshots or recordings where
     useful. Name skipped checks, browsers or platforms and why under
     `### After`. Don't claim a check you didn't run.

## Formatting and types

- `pnpm exec eslint --fix <files>` then `pnpm exec prettier --write <files>`
  limit writes to the paths supplied. `pnpm run lint:fix` and
  `pnpm run prettier:fix` write repo-wide. `pnpm run lint` and
  `pnpm run prettier` only check. The [pre-commit hook](../../../.husky/pre-commit)
  runs [automatic fixes](../../../.lintstagedrc.mjs) on staged files.
- `pnpm run flow` is a foreground full check, not a reused server. `pnpm run tsc`
  checks TypeScript. `pnpm run build-types` emits and validates declarations.

## The task is complete when

- The message matches the template, evidence matches the final files, and
  the opener has verified the change. Use `git commit --cleanup=verbatim`
  with a finished message file to preserve Markdown headings.
- All text and evidence are public-safe. Omit private links, session URLs
  and local identifiers. Co-author trailers are fine. Leave session URL
  attribution off as in [settings](../../../.claude/settings.json).
