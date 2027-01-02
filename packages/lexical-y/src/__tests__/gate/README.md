# The generated-history gate of `@lexical/y`

The gate of record: generated collaborative sessions, each judged by an oracle
and compared, run by run, with the same seeds on a base tree. It is gate 7 of
[ARCHITECTURE.md §6](../../../ARCHITECTURE.md#6-gates-for-every-step). It is
not part of `pnpm run test-unit`: it loads only through
`packages/lexical-y/vitest.gate.config.mts`, which the CLI names.

## Commands

```sh
# A family over a seed range, split over worker processes.
pnpm run test-y-gate run --family gate --seeds 0:20000 --workers 16 --out /tmp/gate-head
pnpm run test-y-gate run --family keptformat --seeds 0:2000 --out /tmp/kf-head
pnpm run test-y-gate run --family nodestate --invariant 1 --seeds 0:2000 --out /tmp/inv-head
pnpm run test-y-gate run --family nohold --seeds 1:20000 --out /tmp/nohold-head

# Two runs over the same seeds, run by run (history by history for nohold).
pnpm run test-y-gate compare /tmp/gate-base /tmp/gate-head [--strict]

pnpm run test-y-gate summary /tmp/gate-head   # summary.txt again
pnpm run test-y-gate cases /tmp/gate-head     # gate-class runs with their reductions
pnpm run test-y-gate replay --seed 849 --config 'gc=false ids=1,2,3 mode=local'
```

`run` writes into its run directory one `sessions-part<N>.jsonl` line per run
(seed x configuration), `failures-part<N>.jsonl` with the full record and the
reduction of each failing run, `summary.json`, `summary.txt`, `tree.txt` (the
commit and any uncommitted change) and each worker's `vitest-part<N>.log`. It
refuses a directory that is not empty. Exit status: 1 when a run has a gate
class or the error-path faults did not fire (for `nohold`: a crash, a history
whose peers differ, or an editor error); 3 when a worker failed; else 0.
`compare` exits 1 when a run gains a gate class, and with `--strict` when any
run changed.

To compare with a base, run the same command in a worktree of the base, with
this tree's gate copied over it so both trees run the same generator:

```sh
git worktree add ../base <base-commit> && (cd ../base && pnpm install)
for p in packages/lexical-y/src/__tests__/gate packages/lexical-y/vitest.gate.config.mts scripts/lexical-y-gate.ts; do
  rm -rf "../base/$p" && cp -R "$p" "../base/$p"
done
(cd ../base && pnpm exec tsx scripts/lexical-y-gate.ts run --family gate --seeds 0:20000 --out /tmp/gate-base)
```

The base needs the binding's test fault hooks (`internal/TestFaults.ts`); on a
base without them no fault fires, and its summary says so.

**The full gate** is four runs on each tree: `gate` on seeds 0 to 19,999
(160,000 runs), `keptformat` and `nodestate --invariant 1` on seeds 0 to 1,999
(16,000 runs each), and `nohold` on seeds 1 to 20,000 (40,000 histories), plus
the standalone repros (`unit/regressions/GeneratedHistoryRepros.test.ts`,
part of the unit suite). For a refactor, every comparison shows zero changed
runs. CI runs a slice of each family on every pull request, the full gate on
main every night against the previous main (`y-gate-nightly.yml`), and the
full gate on a pull request when a maintainer starts `y-gate-pr.yml` with
the head commit they reviewed (it refuses pull requests from forks, whose
code it would run in a run of the default branch: run those locally).

**Other options of `run`:** `--no-shrink` (no reductions), `--detail` (full
records for every run, in `detail-part<N>.jsonl`), `--config '<name>'` (one
configuration), `--recipe <file>` (an explicit recipe for every seed),
`--seed-list a,b,c`, `--verify` (a gate class fails the seed's test),
`--selftest dup|loss|typed|r-dup|r-loss|diverge` (plants a known defect after
the session, to validate the oracle), `--relax-hold` (continue when the hold
does not form), `--no-compose` (no composition, for controls) and `--n5` (the
nodestate family's N5 recipe).

## Session

**Document.** The composed text is the text of an inline container inside a
line, placed in one of six shapes: `sequence` (the line sits directly in the
root), `nested` (inside groups), `slot` (the line is a host's slot value),
`nested-slot` (slot values contain slots of their own), `decorator-slot` (a
decorator with slots, optionally under a host) and `two-roots` (the burst also
touches the second root). The second bound root always exists. Every character
except the composed base text (`abc`, `abcabc`, `aba`, `acbc`) is a unique code
point (U+0100 on), so conservation is checked per character identity.

**Hold.** A composes in a target text node: the container's text 75% of the
time, otherwise the left or right sibling or the lead line. B inserts `R` at a
random offset. The hold is verified (A does not show R; B stores one R) or the
run is a fixture error.

**Burst.** One fifth of seeds are text-only: 1 to 3 of `inside-splice`,
`inside-replace`, `ime-steps`, `sides-splice`, `siblings-set`, `line-text`,
`format`. The rest always include the structural operation
`STRUCT_OPS[(seed / 5) % 21]` (`recipe.ts`), plus up to two random operations;
75% also type at a random position. Second-root operations are added to 10% of
bursts and to every `two-roots` burst.

**Modes.** `local` is one discrete update on A. In `read-edit`, the burst runs
inside `TextNode#selectionTransform` during A's read of C's unrelated edit.

**Error-path testing.** 30% of recipes arm a one-shot writer exception before
mutation, through the binding's test fault hooks (`internal/TestFaults.ts`,
called only in development builds): at the entry of A's k-th `Writer#$run`
(k = 1, 2 or 3), or at the k-th run's first call of `Cursor#insert`,
`Cursor#insertPlain` or `Cursor#delete` while its transaction is unchanged. The recovery write then runs. About 60% of armed
faults fire; `run` fails when at least 20 runs armed one and none fired, which
means the writes no longer reach the hooks. `unit/TestFaults.test.ts` checks
the same in the unit suite.

**Phases.** Edit, then undo and redo under the hold, composition end, an
optional undo and redo afterwards, and a fresh reader.

**Configurations.** gc off and on x client orders [1,2,3] and [3,2,1] x
`local` and `read-edit`: 8 runs per seed.

## Oracle classes

| Class            | Meaning                                                                                                                                                                                                                       | Gate     |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| storage-loss     | R not live exactly once (the same item) on A, B, C or the fresh reader; or a character that is not typed below its requested lower bound in storage                                                                            | 0        |
| typed-loss       | A code point A typed is missing from storage                                                                                                                                                                                  | 0        |
| divergence       | Peers or the fresh reader unequal (A compared after composition end); A's R count differs from storage; a peer's characters differ from storage; or a binding not active                                                       | 0        |
| residual-z       | Rule Z: R lost, the burst added at least one code point, and an element ancestor of the composed text (container, line, groups, slot hosts by host and name) is gone, re-parented, re-slotted or reordered among pre-existing siblings. Sub-class: typing only outside R's line | reported |
| duplication      | R more than once, or a character above its upper bound                                                                                                                                                                        | reported |
| warning-contract | A refusal of a text-only burst; a refusal warning while A shows the exact requested state (keys included); A changed after the edit without a warning; an unexpected warning (self-check, recovered-read, recovered-write without a fault, another unsupported-edit reason) | reported |
| held-format      | The held R is not plain after release                                                                                                                                                                                         | reported |
| editor-error     | The editor threw                                                                                                                                                                                                              | reported |
| fixture-error    | The session could not be set up as its recipe says                                                                                                                                                                            | excluded |

**Requested-edit model.** Text deltas are requested: typed characters must
survive, and deleted text may come back only after a reported refusal.
Structural deltas may be refused, leaving removed characters or lacking added
ones. C's `!` is a peer edit.

**Reduction.** For each failing seed's first failing configuration: drop
operations, then simplify the fault, the post-end undo, depth, extras and slot
depth, the target and the shape, while the primary class persists; at most 60
attempts.

## Families

**`keptformat`** targets formats kept across a held change. The composed text
starts bold; B's held change is `unbold+R` (one update), `unbold-then-R` (two
updates) or `R-only` (a control); the target is always the container's text.
The burst is 1 or 2 of: a genuinely new text node made unmergeable with an
explicit format (`new-bold-after`, `new-bold-before`, `new-italic-after`,
`new-plain-after`), a new bold node in a split of the held run
(`new-bold-between`), and negative controls (`new-bold-after-mergeable`,
`replace-same-text`, `copy-node`, `split-tail`, `inside-splice`). Extra classes,
on every peer and the fresh reader after composition end: `format-new-lost` (a
new node's typed character lacks the node's explicit bold or italic bit) and
`format-old-back` (an old base character or R has the wrong bold bit; skipped
when `copy-node` ran).

**`nodestate`** uses a flat NodeState `tone`. After R is held, B tones the left
sibling, tones then undoes the left or right sibling, or does nothing; A's
burst draws from `tone-right`, `untone-right`, `splice-right`, `set-right`,
typing, IME, `new-line-move`, `rekey-text`, `enter-split` and `line-merge`.
With `--invariant 1` the storage invariant runs after every transaction on
every peer and on the fresh reader: the paired half (every live opener of a
covered key has a live end after it in its container that names it, and every
live end names such an opener; in a root that records layout 4, flat
`s:<key>` is covered too) and the flat half (per character, the value a Yjs
read gives equals the session's expected value). Hits are `invariant-paired`
and `invariant-flat`, reported. `--invariant flat` runs the flat half only.

**`reuse`** reuses temporary nodes inside one update. It is not part of the
gate.

**`nohold`** is judged only by comparison: a paragraph and a code line of
split pieces carry random NodeState values (1 to 4 keys; scalar, object or set
values; flat on the text class, the highlight class, both or neither; names
that collide with ordinary fields), under a code highlighter that keeps the
values or the stock one that drops them, and a peer changes values over random
ranges with no composition and nothing held. Each history's final state on
every peer and a fresh reader must be the same on both trees.

## Files

| File               | Purpose                                                                                        |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| `recipe.ts`        | Seeds to recipes; the operation lists and configurations                                       |
| `nodes.ts`         | The documents' node classes                                                                    |
| `session.ts`       | Documents, network, operations, one session, the oracle's judgement, the reduction             |
| `oracle.ts`        | The requested-edit model, the classes, the storage invariant                                   |
| `faults.ts`        | The one-shot fault, through the binding's test fault hooks                                     |
| `nohold.ts`        | The no-hold family                                                                             |
| `env.ts`           | What a worker runs, from the `GATE_*` environment the CLI sets                                 |
| `Gate.test.ts`     | The Vitest entry: one test per seed                                                            |
| `report.ts`        | Summaries, run-by-run comparison, gate cases, readable records (for the CLI)                   |
| `reproKit.ts`      | The session of the standalone repros                                                           |
