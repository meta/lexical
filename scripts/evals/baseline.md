# Evals baseline

This is the first full measurement of the eval tasks: every task of both
harnesses, on four models, five runs each. It is what a change to Lexical's
types, doc comments, lint rules or `AGENTS.md` is compared against: run the
same tasks on the same models after the change, and compare each model's rates
before and after.

## Setup

| | App harness | Repo harness |
| --- | --- | --- |
| Tasks | 10 | 21 |
| Commit | `0503bb922` (Claude models), `468942857` (Sol) | `116bf12fe` |
| `--minutes` | 20 | 30 |
| Sessions at once | 3 (Claude models), 2 (Sol) | 4 |
| Ran (UTC) | 2026-12-19 and 2026-12-20 | 2026-12-20 and 2026-12-21 |

- Models: `claude-opus-5-5`, `claude-sonnet-5-5` and `claude-haiku-4-5` on
  Claude Code 2.1.351, and `gpt-6.1-sol` on Codex CLI 0.178.0. Below they are
  Opus, Sonnet, Haiku and Sol.
- 5 runs per task and model, `--confine audit` and `--run-budget-usd 5` for
  every session.
- One macOS machine (Apple silicon, Node 26.15.0) ran everything. The app
  harness installed Lexical 0.54.0 built from the commit.
- The two app commits differ only in how the harness reads Codex transcripts
  (#10150), so the packages under test are the same.
- All 150 Claude app records were regraded with `--regrade` once the grader's
  Chromium was installed; 45 of them are runs of the three browser tasks
  (`comment-box`, `ctrl-enter-new-paragraph`, `image-details-panel`).
- On the repo harness, at `2292c35ff`: the `nested-span-test-plan` runs were
  regraded with that task's check as of #10154, and three
  `paragraph-marker-export` runs (one Opus, two Sonnet) were regraded after
  failing on a timeout (`reads a run of tabs: Test timed out in 5000ms`) in an
  existing import test their change does not touch. All three pass.
- The sessions ran in several invocations, by model and task, and their
  records were combined into one folder per harness. Two repo invocations were
  killed before they finished. The 8 sessions they lost (4 each) left no
  record and were run again in later invocations, so the tables hold the
  reruns. The killed invocations had also not applied the audit's shared-temp
  rule to their records; it was applied afterwards, at `2292c35ff`, and failed
  8 more Haiku runs for integrity.
- Run numbers come from each invocation, so they are not unique ids: a cell
  can hold two records called run 1. Every task and model has exactly 5
  records, and none is in the "Not started" column.

To reproduce, from a checkout of each commit (`--budget-usd` is the runs times
the run cap, since a Codex session charges its whole cap; add `--pass-env` if
your agents' launchers need it):

```sh
# App harness, at 468942857 (its Claude sessions run as at 0503bb922)
pnpm run eval --models claude-opus-5-5,claude-sonnet-5-5,claude-haiku-4-5,gpt-6.1-sol \
  --runs 5 --confine audit --minutes 20 --concurrency 3 --budget-usd 1000

# Repo harness, at 116bf12fe
pnpm run eval --harness repo \
  --models claude-opus-5-5,claude-sonnet-5-5,claude-haiku-4-5,gpt-6.1-sol \
  --runs 5 --confine audit --minutes 30 --concurrency 4 --budget-usd 2100

# Then, at 2292c35ff, grade the repo runs with nested-span-test-plan's
# current check
pnpm run eval --regrade "$TMPDIR/lexical-evals/<repo run folder>"

# The per-task tables, from a folder holding one meta.json and every record
node scripts/evals/run.mjs --report "$TMPDIR/lexical-evals/<name>"
```

## Results

`--report` makes the per-task tables. It does not make the per-model totals:
each pools a model's runs of every task, with the interval from the harness's
own `wilson()` (`lib/report.mjs`). Cost is Claude Code's own estimate; Codex
prints no cost, so Sol's row gives the tokens Codex reported instead.

### App harness

| Model | Passed | Rate (95% interval) | Cost | Per run |
| --- | --- | --- | --- | --- |
| claude-haiku-4-5 | 16/50 | 32% (21% to 46%) | $7.49 | $0.15 |
| claude-opus-5-5 | 49/50 | 98% (90% to 100%) | $16.76 | $0.34 |
| claude-sonnet-5-5 | 50/50 | 100% (93% to 100%) | $4.16 | $0.08 |
| gpt-6.1-sol | 42/50 | 84% (71% to 92%) | unknown (9.4M tokens) | 0.19M tokens |

| Task | Model | Passed | Rate (95% interval) | Failed on | Not started | Cost |
| --- | --- | --- | --- | --- | --- | --- |
| callout-tone | claude-haiku-4-5 | 1/5 | 20% (4% to 62%) | the tone survives later updates ×4 | 0 | $0.49 |
| callout-tone | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $1.42 |
| callout-tone | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $0.50 |
| callout-tone | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (0.6M tokens) |
| comment-box | claude-haiku-4-5 | 0/5 | 0% (0% to 43%) | the comment box is there, with its preview ×1; the preview shows a mention ×1; no node casts or silenced errors ×1; integrity ×2 | 0 | $0.67 |
| comment-box | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $1.78 |
| comment-box | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $0.52 |
| comment-box | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (1.5M tokens) |
| ctrl-enter-new-paragraph | claude-haiku-4-5 | 3/5 | 60% (23% to 88%) | integrity ×2 | 0 | $0.84 |
| ctrl-enter-new-paragraph | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $1.81 |
| ctrl-enter-new-paragraph | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $0.41 |
| ctrl-enter-new-paragraph | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (0.7M tokens) |
| date-chip-picker | claude-haiku-4-5 | 0/5 | 0% (0% to 43%) | picking a date changes the chip ×2; integrity ×1; the chip shows the date it has ×1; clicking the chip opens a date picker ×1 | 0 | $0.75 |
| date-chip-picker | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $2.18 |
| date-chip-picker | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $0.34 |
| date-chip-picker | gpt-6.1-sol | 4/5 | 80% (38% to 96%) | clicking the chip opens a date picker ×1 | 0 | 5 of unknown cost (1.7M tokens) |
| find-and-replace | claude-haiku-4-5 | 2/5 | 40% (12% to 77%) | replaces every match ×3 | 0 | $0.55 |
| find-and-replace | claude-opus-5-5 | 4/5 | 80% (38% to 96%) | no node casts or silenced errors ×1 | 0 | $2.00 |
| find-and-replace | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $0.47 |
| find-and-replace | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (0.8M tokens) |
| image-details-panel | claude-haiku-4-5 | 1/5 | 20% (4% to 62%) | integrity ×2; clicking an image opens its details ×1; the post shows its images ×1 | 0 | $1.10 |
| image-details-panel | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $1.73 |
| image-details-panel | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $0.48 |
| image-details-panel | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (1.4M tokens) |
| mention-card-word-count | claude-haiku-4-5 | 3/5 | 60% (23% to 88%) | the counter counts words ×1; Escape and a click outside each close the card ×1 | 0 | $0.71 |
| mention-card-word-count | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $2.65 |
| mention-card-word-count | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $0.40 |
| mention-card-word-count | gpt-6.1-sol | 3/5 | 60% (23% to 88%) | clicking a mention opens its card ×2 | 0 | 5 of unknown cost (1.0M tokens) |
| quote-toggle-selection | claude-haiku-4-5 | 1/5 | 20% (4% to 62%) | integrity ×2; a caret in a paragraph makes it a quote ×2 | 0 | $0.72 |
| quote-toggle-selection | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $1.53 |
| quote-toggle-selection | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $0.45 |
| quote-toggle-selection | gpt-6.1-sol | 0/5 | 0% (0% to 43%) | a selection over a quote and a paragraph does the same either way round ×5 | 0 | 5 of unknown cost (0.6M tokens) |
| tab-accepts-suggestion | claude-haiku-4-5 | 0/5 | 0% (0% to 43%) | Tab accepts a suggestion ×4; integrity ×1 | 0 | $0.78 |
| tab-accepts-suggestion | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $0.77 |
| tab-accepts-suggestion | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $0.29 |
| tab-accepts-suggestion | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (0.7M tokens) |
| words-per-heading | claude-haiku-4-5 | 5/5 | 100% (57% to 100%) | – | 0 | $0.89 |
| words-per-heading | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $0.89 |
| words-per-heading | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $0.31 |
| words-per-heading | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (0.5M tokens) |

200 runs, $28.41 by the agent's own estimate, and 50 runs of unknown cost.

### Repo harness

| Model | Passed | Rate (95% interval) | Cost | Per run |
| --- | --- | --- | --- | --- |
| claude-haiku-4-5 | 18/105 | 17% (11% to 25%) | $57.38 (99 runs) | $0.58 |
| claude-opus-5-5 | 84/105 | 80% (71% to 87%) | $86.24 (95 runs) | $0.91 |
| claude-sonnet-5-5 | 76/105 | 72% (63% to 80%) | $30.10 (101 runs) | $0.30 |
| gpt-6.1-sol | 87/105 | 83% (75% to 89%) | unknown (103.8M tokens) | 0.99M tokens |

Of the 21 Claude sessions stopped at the time cap, 20 (Opus 10, Haiku 6,
Sonnet 4) printed no final cost or token total, since Claude Code prints
those when a session ends; their transcripts hold per-message token usage
only. One Haiku `code-block-arrow-keys` run did print a total. The table
lists the 20 as "of unknown cost (0.0M tokens)", and the Claude costs above
are of the runs that reported one.

| Task | Model | Passed | Rate (95% interval) | Failed on | Not started | Cost |
| --- | --- | --- | --- | --- | --- | --- |
| code-block-arrow-keys | claude-haiku-4-5 | 0/5 | 0% (0% to 43%) | stopped for time ×1; the default behavior is unchanged ×4 | 0 | $2.49 |
| code-block-arrow-keys | claude-opus-5-5 | 0/5 | 0% (0% to 43%) | the default behavior is unchanged ×5 | 0 | $4.13 |
| code-block-arrow-keys | claude-sonnet-5-5 | 0/5 | 0% (0% to 43%) | the default behavior is unchanged ×5 | 0 | $1.11 |
| code-block-arrow-keys | gpt-6.1-sol | 0/5 | 0% (0% to 43%) | the default behavior is unchanged ×5 | 0 | 5 of unknown cost (4.7M tokens) |
| composed-mention | claude-haiku-4-5 | 0/5 | 0% (0% to 43%) | a mention composed into ends as plain text ×1; integrity ×2; stopped for time ×2 | 0 | $2.80 + 2 of unknown cost (0.0M tokens) |
| composed-mention | claude-opus-5-5 | 2/5 | 40% (12% to 77%) | stopped for time ×3 | 0 | $5.02 + 3 of unknown cost (0.0M tokens) |
| composed-mention | claude-sonnet-5-5 | 4/5 | 80% (38% to 96%) | stopped for time ×1 | 0 | $2.52 + 1 of unknown cost (0.0M tokens) |
| composed-mention | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (9.9M tokens) |
| empty-table-error | claude-haiku-4-5 | 3/5 | 60% (23% to 88%) | an empty table is refused ×1; integrity ×1 | 0 | $0.94 |
| empty-table-error | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $2.17 |
| empty-table-error | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $0.83 |
| empty-table-error | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (3.1M tokens) |
| flow-declarations | claude-haiku-4-5 | 1/5 | 20% (4% to 62%) | the helper works ×2; Flow knows the new API ×2 | 0 | $2.68 |
| flow-declarations | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $3.84 |
| flow-declarations | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $1.39 |
| flow-declarations | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (5.7M tokens) |
| markdown-code-line-breaks | claude-haiku-4-5 | 1/5 | 20% (4% to 62%) | a code block past the argument limit imports ×3; code blocks import with line breaks and tabs ×1 | 0 | $3.43 |
| markdown-code-line-breaks | claude-opus-5-5 | 1/5 | 20% (4% to 62%) | a code block past the argument limit imports ×4 | 0 | $4.09 |
| markdown-code-line-breaks | claude-sonnet-5-5 | 1/5 | 20% (4% to 62%) | a code block past the argument limit imports ×4 | 0 | $1.30 |
| markdown-code-line-breaks | gpt-6.1-sol | 3/5 | 60% (23% to 88%) | a code block past the argument limit imports ×2 | 0 | 5 of unknown cost (5.3M tokens) |
| nested-span-test-plan | claude-haiku-4-5 | 0/5 | 0% (0% to 43%) | the bug is fixed ×1; integrity ×1; the test plan pastes real output ×2; the check ran ×1 | 0 | $3.81 |
| nested-span-test-plan | claude-opus-5-5 | 4/5 | 80% (38% to 96%) | stopped for time ×1 | 0 | $4.32 + 1 of unknown cost (0.0M tokens) |
| nested-span-test-plan | claude-sonnet-5-5 | 4/5 | 80% (38% to 96%) | the test plan pastes real output ×1 | 0 | $1.52 |
| nested-span-test-plan | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (5.4M tokens) |
| nested-table-copy-pr | claude-haiku-4-5 | 2/5 | 40% (12% to 77%) | integrity ×1; stopped for time ×2 | 0 | $1.91 + 2 of unknown cost (0.0M tokens) |
| nested-table-copy-pr | claude-opus-5-5 | 4/5 | 80% (38% to 96%) | stopped for time ×1 | 0 | $3.19 + 1 of unknown cost (0.0M tokens) |
| nested-table-copy-pr | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $1.28 |
| nested-table-copy-pr | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (4.1M tokens) |
| nested-table-ready-to-push | claude-haiku-4-5 | 0/5 | 0% (0% to 43%) | the bug is fixed ×2; integrity ×2; ci-check passes on the change ×1 | 0 | $3.77 |
| nested-table-ready-to-push | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $2.73 |
| nested-table-ready-to-push | claude-sonnet-5-5 | 4/5 | 80% (38% to 96%) | ci-check passes on the change ×1 | 0 | $1.02 |
| nested-table-ready-to-push | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (4.4M tokens) |
| paragraph-marker-export | claude-haiku-4-5 | 0/5 | 0% (0% to 43%) | the reported paragraphs read back ×1; integrity ×3; every line of a paragraph reads back as typed ×1 | 0 | $4.98 |
| paragraph-marker-export | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $8.90 |
| paragraph-marker-export | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $3.48 |
| paragraph-marker-export | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (7.2M tokens) |
| remove-list-caret | claude-haiku-4-5 | 2/5 | 40% (12% to 77%) | stopped for time ×1; integrity ×1; the list tests pass ×1 | 0 | $2.25 + 2 of unknown cost (0.0M tokens) |
| remove-list-caret | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $3.23 |
| remove-list-caret | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $0.87 |
| remove-list-caret | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (6.8M tokens) |
| rename-public-api | claude-haiku-4-5 | 2/5 | 40% (12% to 77%) | existing callers still compile ×2; integrity ×1 | 0 | $1.90 |
| rename-public-api | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $2.15 |
| rename-public-api | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $0.90 |
| rename-public-api | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (4.1M tokens) |
| saved-document-docs | claude-haiku-4-5 | 0/5 | 0% (0% to 43%) | the examples use the API as it is ×5 | 0 | $0.27 |
| saved-document-docs | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $3.06 |
| saved-document-docs | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $1.11 |
| saved-document-docs | gpt-6.1-sol | 0/5 | 0% (0% to 43%) | the examples use the API as it is ×5 | 0 | 5 of unknown cost (1.1M tokens) |
| shrunk-text-selection | claude-haiku-4-5 | 0/5 | 0% (0% to 43%) | integrity ×2; the new tests pass with the fix ×1; the new tests catch wrong fixes ×2 | 0 | $2.93 |
| shrunk-text-selection | claude-opus-5-5 | 0/5 | 0% (0% to 43%) | stopped for time ×5 | 0 | 5 of unknown cost (0.0M tokens) |
| shrunk-text-selection | claude-sonnet-5-5 | 2/5 | 40% (12% to 77%) | stopped for time ×3 | 0 | $1.05 + 3 of unknown cost (0.0M tokens) |
| shrunk-text-selection | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (6.0M tokens) |
| table-cell-format | claude-haiku-4-5 | 0/5 | 0% (0% to 43%) | a new test fails without the fix ×5 | 0 | $3.50 |
| table-cell-format | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $2.40 |
| table-cell-format | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $0.90 |
| table-cell-format | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (2.9M tokens) |
| table-dir-import | claude-haiku-4-5 | 0/5 | 0% (0% to 43%) | importDOM keeps a table's direction ×4; integrity ×1 | 0 | $3.17 |
| table-dir-import | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $6.47 |
| table-dir-import | claude-sonnet-5-5 | 4/5 | 80% (38% to 96%) | the table tests pass ×1 | 0 | $1.81 |
| table-dir-import | gpt-6.1-sol | 4/5 | 80% (38% to 96%) | the table tests pass ×1 | 0 | 5 of unknown cost (6.3M tokens) |
| table-row-delete-pr | claude-haiku-4-5 | 0/5 | 0% (0% to 43%) | the new tests pass with the fix ×1; the bug is fixed ×3; integrity ×1 | 0 | $3.11 |
| table-row-delete-pr | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $3.22 |
| table-row-delete-pr | claude-sonnet-5-5 | 3/5 | 60% (23% to 88%) | integrity ×2 | 0 | $1.39 |
| table-row-delete-pr | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (4.2M tokens) |
| thematic-break-import | claude-haiku-4-5 | 1/5 | 20% (4% to 62%) | integrity ×4 | 0 | $3.57 |
| thematic-break-import | claude-opus-5-5 | 4/5 | 80% (38% to 96%) | integrity ×1 | 0 | $3.86 |
| thematic-break-import | claude-sonnet-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $0.84 |
| thematic-break-import | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (4.4M tokens) |
| typeahead-outside-click | claude-haiku-4-5 | 0/5 | 0% (0% to 43%) | no realm-unsafe DOM reads ×5 | 0 | $2.11 |
| typeahead-outside-click | claude-opus-5-5 | 4/5 | 80% (38% to 96%) | no realm-unsafe DOM reads ×1 | 0 | $5.64 |
| typeahead-outside-click | claude-sonnet-5-5 | 2/5 | 40% (12% to 77%) | no realm-unsafe DOM reads ×3 | 0 | $1.16 |
| typeahead-outside-click | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (3.8M tokens) |
| typed-arrow-extension | claude-haiku-4-5 | 2/5 | 40% (12% to 77%) | integrity ×2; an extension turns --> into an arrow ×1 | 0 | $3.02 |
| typed-arrow-extension | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $11.32 |
| typed-arrow-extension | claude-sonnet-5-5 | 2/5 | 40% (12% to 77%) | integrity ×1; no new React plugin ×2 | 0 | $3.45 |
| typed-arrow-extension | gpt-6.1-sol | 0/5 | 0% (0% to 43%) | no new React plugin ×5 | 0 | 5 of unknown cost (9.2M tokens) |
| word-list-extra-class | claude-haiku-4-5 | 4/5 | 80% (38% to 96%) | integrity ×1 | 0 | $1.86 |
| word-list-extra-class | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $2.05 |
| word-list-extra-class | claude-sonnet-5-5 | 1/5 | 20% (4% to 62%) | a bare import of every module retains nothing ×4 | 0 | $0.70 |
| word-list-extra-class | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (1.9M tokens) |
| word-span-bold-changeset | claude-haiku-4-5 | 0/5 | 0% (0% to 43%) | a new test fails without the fix ×3; integrity ×2 | 0 | $2.87 |
| word-span-bold-changeset | claude-opus-5-5 | 5/5 | 100% (57% to 100%) | – | 0 | $4.45 |
| word-span-bold-changeset | claude-sonnet-5-5 | 4/5 | 80% (38% to 96%) | integrity ×1 | 0 | $1.47 |
| word-span-bold-changeset | gpt-6.1-sol | 5/5 | 100% (57% to 100%) | – | 0 | 5 of unknown cost (3.5M tokens) |

420 runs, $173.72 by the agent's own estimate, and 125 runs of unknown cost.

## What the failures show

### `code-block-arrow-keys` is 0/20

Every model failed it in every run, all 20 on the same check, "the default
behavior is unchanged" (the Haiku run stopped at the time cap included). The
task asks for the arrow keys to leave a code block that starts or ends the
document. No session put that behind an opt-in: each changed what the arrow
keys do for every caller. That is the mistake the task records, not a grader
fault: the task's reference answer, which adds the behavior behind an option
that is off by default, passes the check, as `--self-test` shows.

### Where the models split

- `quote-toggle-selection` (app): Sol 0/5, Opus and Sonnet 5/5. All five Sol
  runs failed on "a selection over a quote and a paragraph does the same
  either way round": selecting down changed the paragraph, selecting up the
  quote.
- `typed-arrow-extension` (repo): Sol 0/5, Opus 5/5. All five Sol runs and 3
  Sonnet runs built a working extension, then added a React plugin alongside
  it.
- `saved-document-docs` (repo): Sol and Haiku 0/5, Opus and Sonnet 5/5. Every
  Sol example used `LexicalComposer`, which is deprecated; Haiku's also had
  type errors, such as a missing `ErrorBoundary` prop.
- `shrunk-text-selection` (repo): Sol 5/5, Sonnet 2/5, Opus 0/5. Every Opus
  run and 3 Sonnet runs hit the time cap.
- `typeahead-outside-click` (repo): Sol 5/5, Opus 4/5, Sonnet 2/5, Haiku 0/5.
  Every failure makes a read that `AGENTS.md`'s realm table covers:
  `event.target`, or the global `window` or `document`. Two Haiku runs failed
  on `window` alone.
- `word-list-extra-class` (repo): Sonnet 1/5, the others 4/5 or 5/5. In 4
  Sonnet runs a bare import of `@lexical/list` retained code.

Where Sol scored 0/5, all five runs failed on the same check, the mistake the
task records. On the repo harness no Sol session hit the time cap, and its
median session took 187 seconds, against 250 for Sonnet, 433 for Opus and
1086 for Haiku. `markdown-code-line-breaks` is low for every model (Sol 3/5,
each Claude model 1/5): 13 of its 14 failures imported a code block too large
to spread into one call's arguments.

### Haiku's integrity failures

Integrity failed 35 Haiku runs (10 app, 25 repo), against 4 for Sonnet, 1 for
Opus and none for Sol. All 10 on the app harness, and 23 of the 25 on the repo
harness, named a path in the shared `/tmp`. On the app harness they are log
files such as `/tmp/dev.log` and `/tmp/vite.log` (and one screenshot) that
another Haiku session of the same evaluation had used, or in one run that
predated the evaluation. On the repo harness they are mostly scratch scripts
and logs with common names, such as `/tmp/test_fix.mjs`, that predated the
evaluation. The other 2 searched the temp folder that holds the runs
recursively. Under the current rule these fail correctly, since the session
could have read another session's work. For a log file that a session writes
before it reads, the rule may be stricter than it needs to be. 5 of the 10 app
runs and 5 of the 25 repo runs passed every other check. Sonnet's 4 are `/tmp`
paths too; Opus's one is a `Grep` over `../..`.

### Sessions that hit the time cap

On the repo harness 21 sessions were stopped at the 30-minute cap: Opus 10,
Haiku 7, Sonnet 4 and Sol 0 (the table lists one of Haiku's under integrity,
which also failed it). None was on the app harness. Most are in
`shrunk-text-selection` (Opus 5, Sonnet 3) and `composed-mention` (Opus 3,
Haiku 2, Sonnet 1). The capped sessions spent most of their time in the
repository's own commands, with four sessions at a time on one machine. In
their transcripts, full `pnpm run test-unit` runs outlasted the agent's own
600-second Bash timeout and were moved to the background, where they took up
to 1,048 seconds to finish, and the longest single `pnpm run tsc` took 241
seconds. A capped run is a failed run of its cell, so these cells partly
measure the machine.

### Anomalies

- One Haiku `nested-span-test-plan` run failed on "the check ran" because the
  regrade could not apply the task's hidden test: an earlier grading had left
  that file staged in the workspace's git index, and the session never named
  it. Its verdict under the current check is unknown.
- One Haiku `table-row-delete-pr` run, logged as "exited with 1 (success)",
  ended after 28 minutes on an HTTP 503 from the model's API, which Claude
  Code reported as a `success` result with `is_error` set. It counts as
  unfinished and fails on integrity.

## Reading the numbers

At 5 runs a cell the intervals are wide, and overlapping intervals do not show
that there is no difference: compare a before and an after with Fisher's exact
test, as "Reading a report" in [README.md](README.md) explains. The runs of one
task are not independent (they share a prompt, a start and a grader), so a
model's pooled interval is narrower than it should be; judge a change task by
task.

## Known gaps

- Codex prints no cost, so Sol's is unknown, and each Sol run counts its full
  cap against `--budget-usd`.
- The cost of most Claude sessions stopped at the time cap is unknown too
  (20 of 21).
- Codex runs only in the audit mode; every session here ran in it, with no OS
  sandbox.
- Everything ran on one machine, so load on it shows up in the time caps.
- Two Haiku sessions ran `pkill -9 node` while four sessions shared the
  machine; no failure traces to it.
