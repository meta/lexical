# Recurring mistakes in Lexical changes

Mistakes that recur in changes to Lexical: in its pull requests, the reviews
they got, and the issues users reported, found by reading every pull request
and issue from December 2025 to December 2026. Agents made many of them, and
people made many too; the evaluation tasks in `tasks/` are chosen from this
list. Only public evidence is cited.

Each entry says what goes wrong, what is right, and the pull requests and
issues that show it. An entry is here only when at least two separate
incidents show it; an issue and the pull request that closes it count as one.
"Task" names the evaluation task in `tasks/` that records it, where there is
one. Most entries have none yet: a task is worth building where a check can
tell the mistake from a right answer, and where a model still makes it.

Use it to:

- pick the next task to build (the most frequent mistakes without one come
  first);
- decide where a rule belongs: AGENTS.md, a skill, a lint rule or a type;
- review a pull request against the mistakes it is likely to make.

Entries are ordered by how many incidents show them. Their ids (P01 to P263)
are stable labels from the analysis that found them, so they have gaps.

189 entries.

## P86: Regression test passes without the fix

**Mistake.** A bug fix ships with a test that never reaches the changed code or the reported scenario (wrong order, input or peer, a case that already worked, a jsdom stub the browser ignores, an internal helper asserted instead of the user-visible result), or claims a fix with no reproducer, so the test passes on main or with the fix reverted and pins nothing.

**Right.** Write the test first from the issue's exact scenario, run it on main (or with each new branch reverted) and confirm it fails for the reported symptom, then fix; assert the user-visible result; without a reproducer, call it hardening and use Refs instead of Closes.

**Seen in** 59 incidents:

<details>
<summary>60 pull requests and issues</summary>

[#8130](https://github.com/meta/lexical/pull/8130), [#8214](https://github.com/meta/lexical/pull/8214), [#8423](https://github.com/meta/lexical/pull/8423), [#8425](https://github.com/meta/lexical/pull/8425), [#8438](https://github.com/meta/lexical/pull/8438), [#8440](https://github.com/meta/lexical/pull/8440), [#8482](https://github.com/meta/lexical/pull/8482), [#8502](https://github.com/meta/lexical/pull/8502), [#8646](https://github.com/meta/lexical/pull/8646), [#8651](https://github.com/meta/lexical/pull/8651), [#8663](https://github.com/meta/lexical/pull/8663), [#8819](https://github.com/meta/lexical/pull/8819), [#8832](https://github.com/meta/lexical/issues/8832), [#8844](https://github.com/meta/lexical/pull/8844), [#8959](https://github.com/meta/lexical/pull/8959), [#9106](https://github.com/meta/lexical/pull/9106), [#9108](https://github.com/meta/lexical/pull/9108), [#9128](https://github.com/meta/lexical/pull/9128), [#9341](https://github.com/meta/lexical/pull/9341), [#9465](https://github.com/meta/lexical/pull/9465), [#9530](https://github.com/meta/lexical/pull/9530), [#9537](https://github.com/meta/lexical/pull/9537), [#9574](https://github.com/meta/lexical/pull/9574), [#9578](https://github.com/meta/lexical/pull/9578), [#9580](https://github.com/meta/lexical/pull/9580), [#9614](https://github.com/meta/lexical/pull/9614), [#9642](https://github.com/meta/lexical/pull/9642), [#9654](https://github.com/meta/lexical/pull/9654), [#9677](https://github.com/meta/lexical/pull/9677), [#9679](https://github.com/meta/lexical/pull/9679), [#9686](https://github.com/meta/lexical/pull/9686), [#9710](https://github.com/meta/lexical/pull/9710), [#9723](https://github.com/meta/lexical/pull/9723), [#9724](https://github.com/meta/lexical/pull/9724), [#9736](https://github.com/meta/lexical/pull/9736), [#9768](https://github.com/meta/lexical/pull/9768), [#9770](https://github.com/meta/lexical/pull/9770), [#9776](https://github.com/meta/lexical/pull/9776), [#9778](https://github.com/meta/lexical/pull/9778), [#9788](https://github.com/meta/lexical/pull/9788), [#9795](https://github.com/meta/lexical/pull/9795), [#9797](https://github.com/meta/lexical/pull/9797), [#9803](https://github.com/meta/lexical/pull/9803), [#9852](https://github.com/meta/lexical/pull/9852), [#9857](https://github.com/meta/lexical/issues/9857), [#9858](https://github.com/meta/lexical/pull/9858), [#9864](https://github.com/meta/lexical/pull/9864), [#9874](https://github.com/meta/lexical/pull/9874), [#9881](https://github.com/meta/lexical/pull/9881), [#9883](https://github.com/meta/lexical/pull/9883), [#9888](https://github.com/meta/lexical/pull/9888), [#9897](https://github.com/meta/lexical/pull/9897), [#9910](https://github.com/meta/lexical/pull/9910), [#9915](https://github.com/meta/lexical/pull/9915), [#9952](https://github.com/meta/lexical/pull/9952), [#9981](https://github.com/meta/lexical/pull/9981), [#10005](https://github.com/meta/lexical/pull/10005), [#10033](https://github.com/meta/lexical/pull/10033), [#10054](https://github.com/meta/lexical/pull/10054), [#10060](https://github.com/meta/lexical/pull/10060).

</details>

**Task:** `repo/table-cell-format`.

## P87: Test plan lacks real, current command output

**Mistake.** The Test plan is placeholders, intended steps or prose ('the test now passes'), claims runs or measurements that never happened, or pastes output from an older head with stale test counts instead of the real command and its failing-before and passing-after output on the final revision.

**Right.** Run the named commands on main and on the final head, paste both outputs verbatim under ### Before and ### After, re-paste after every change, and say explicitly what was not run or measured.

**Seen in** 46 incidents:

<details>
<summary>46 pull requests and issues</summary>

[#8214](https://github.com/meta/lexical/pull/8214), [#8240](https://github.com/meta/lexical/pull/8240), [#8393](https://github.com/meta/lexical/pull/8393), [#8485](https://github.com/meta/lexical/pull/8485), [#8502](https://github.com/meta/lexical/pull/8502), [#8568](https://github.com/meta/lexical/pull/8568), [#8835](https://github.com/meta/lexical/pull/8835), [#9070](https://github.com/meta/lexical/pull/9070), [#9147](https://github.com/meta/lexical/pull/9147), [#9172](https://github.com/meta/lexical/pull/9172), [#9313](https://github.com/meta/lexical/pull/9313), [#9350](https://github.com/meta/lexical/pull/9350), [#9417](https://github.com/meta/lexical/pull/9417), [#9422](https://github.com/meta/lexical/pull/9422), [#9427](https://github.com/meta/lexical/pull/9427), [#9528](https://github.com/meta/lexical/pull/9528), [#9561](https://github.com/meta/lexical/pull/9561), [#9574](https://github.com/meta/lexical/pull/9574), [#9601](https://github.com/meta/lexical/pull/9601), [#9669](https://github.com/meta/lexical/pull/9669), [#9705](https://github.com/meta/lexical/pull/9705), [#9724](https://github.com/meta/lexical/pull/9724), [#9730](https://github.com/meta/lexical/pull/9730), [#9735](https://github.com/meta/lexical/pull/9735), [#9740](https://github.com/meta/lexical/pull/9740), [#9766](https://github.com/meta/lexical/pull/9766), [#9774](https://github.com/meta/lexical/pull/9774), [#9777](https://github.com/meta/lexical/pull/9777), [#9785](https://github.com/meta/lexical/pull/9785), [#9788](https://github.com/meta/lexical/pull/9788), [#9793](https://github.com/meta/lexical/pull/9793), [#9794](https://github.com/meta/lexical/pull/9794), [#9848](https://github.com/meta/lexical/pull/9848), [#9852](https://github.com/meta/lexical/pull/9852), [#9860](https://github.com/meta/lexical/pull/9860), [#9863](https://github.com/meta/lexical/pull/9863), [#9896](https://github.com/meta/lexical/pull/9896), [#9905](https://github.com/meta/lexical/pull/9905), [#9937](https://github.com/meta/lexical/pull/9937), [#9948](https://github.com/meta/lexical/pull/9948), [#9954](https://github.com/meta/lexical/pull/9954), [#9969](https://github.com/meta/lexical/pull/9969), [#9972](https://github.com/meta/lexical/pull/9972), [#9973](https://github.com/meta/lexical/pull/9973), [#9987](https://github.com/meta/lexical/pull/9987), [#10005](https://github.com/meta/lexical/pull/10005).

</details>

**Task:** `repo/nested-span-test-plan`.

## P85: Breaking change shipped without breaking flag or back-compat

**Mistake.** An upstream change tightens or removes exported types, signatures or exports, or changes serialized output, DOM output, listener timing, class-protocol semantics, extension-point contracts or runtime preconditions, and ships as a [fix]/[feature] with no [breaking] changeset, Migration:/Detect:, deprecation or consumer check, so the www sync, subclasses, custom transformers and node replacements break.

**Right.** Treat anything that can make an existing call site fail tsc/Flow, or make stored content, subclasses or extension points behave differently, as breaking: keep the old path working (deprecate first, optional option, legacy entry point) or ship a [breaking] changeset with a minor bump, Migration: and Detect:, and test known consumer patterns (subclass of subclass, loose-transpiled classes, custom node replacement and transformer) before release.

**Seen in** 36 incidents:

<details>
<summary>36 pull requests and issues</summary>

[#8199](https://github.com/meta/lexical/pull/8199), [#8306](https://github.com/meta/lexical/issues/8306), [#8360](https://github.com/meta/lexical/pull/8360), [#8479](https://github.com/meta/lexical/pull/8479), [#8493](https://github.com/meta/lexical/pull/8493), [#8519](https://github.com/meta/lexical/pull/8519), [#8704](https://github.com/meta/lexical/pull/8704), [#8716](https://github.com/meta/lexical/pull/8716), [#8717](https://github.com/meta/lexical/pull/8717), [#8864](https://github.com/meta/lexical/pull/8864), [#8867](https://github.com/meta/lexical/pull/8867), [#8870](https://github.com/meta/lexical/pull/8870), [#9053](https://github.com/meta/lexical/pull/9053), [#9058](https://github.com/meta/lexical/pull/9058), [#9061](https://github.com/meta/lexical/pull/9061), [#9106](https://github.com/meta/lexical/pull/9106), [#9134](https://github.com/meta/lexical/pull/9134), [#9284](https://github.com/meta/lexical/pull/9284), [#9424](https://github.com/meta/lexical/pull/9424), [#9430](https://github.com/meta/lexical/pull/9430), [#9434](https://github.com/meta/lexical/pull/9434), [#9465](https://github.com/meta/lexical/pull/9465), [#9487](https://github.com/meta/lexical/pull/9487), [#9529](https://github.com/meta/lexical/pull/9529), [#9531](https://github.com/meta/lexical/pull/9531), [#9705](https://github.com/meta/lexical/pull/9705), [#9728](https://github.com/meta/lexical/pull/9728), [#9735](https://github.com/meta/lexical/pull/9735), [#9751](https://github.com/meta/lexical/issues/9751), [#9891](https://github.com/meta/lexical/pull/9891), [#9924](https://github.com/meta/lexical/pull/9924), [#9925](https://github.com/meta/lexical/pull/9925), [#9978](https://github.com/meta/lexical/pull/9978), [#9979](https://github.com/meta/lexical/pull/9979), [#10014](https://github.com/meta/lexical/pull/10014), [#10045](https://github.com/meta/lexical/pull/10045).

</details>

**Task:** `repo/rename-public-api`.

## P88: TypeScript API change without matching Flow declaration

**Mistake.** Adds or changes a public export, prop, method, union member or signature in TypeScript and leaves the hand-maintained packages/*/flow/*.js.flow missing or different (missing methods, `void` or generic instead of `this`, wrong param types), so Flow consumers lack or mistype the API.

**Right.** Update the package's flow/<Module>.js.flow in the same change with an identical signature (return `this`, same params and optionality), then run pnpm run flow and node scripts/lint-flow-types.mjs and clear its warnings.

**Seen in** 32 incidents:

<details>
<summary>32 pull requests and issues</summary>

[#8052](https://github.com/meta/lexical/pull/8052), [#8071](https://github.com/meta/lexical/pull/8071), [#8105](https://github.com/meta/lexical/pull/8105), [#8478](https://github.com/meta/lexical/pull/8478), [#8591](https://github.com/meta/lexical/pull/8591), [#8689](https://github.com/meta/lexical/pull/8689), [#8702](https://github.com/meta/lexical/pull/8702), [#8799](https://github.com/meta/lexical/pull/8799), [#8929](https://github.com/meta/lexical/pull/8929), [#8959](https://github.com/meta/lexical/pull/8959), [#9155](https://github.com/meta/lexical/pull/9155), [#9365](https://github.com/meta/lexical/pull/9365), [#9538](https://github.com/meta/lexical/pull/9538), [#9607](https://github.com/meta/lexical/pull/9607), [#9705](https://github.com/meta/lexical/pull/9705), [#9766](https://github.com/meta/lexical/pull/9766), [#9771](https://github.com/meta/lexical/pull/9771), [#9785](https://github.com/meta/lexical/pull/9785), [#9812](https://github.com/meta/lexical/pull/9812), [#9827](https://github.com/meta/lexical/pull/9827), [#10010](https://github.com/meta/lexical/pull/10010), [#10047](https://github.com/meta/lexical/pull/10047), [#10049](https://github.com/meta/lexical/pull/10049), [#10050](https://github.com/meta/lexical/pull/10050), [#10051](https://github.com/meta/lexical/pull/10051), [#10052](https://github.com/meta/lexical/pull/10052), [#10053](https://github.com/meta/lexical/pull/10053), [#10058](https://github.com/meta/lexical/pull/10058), [#10059](https://github.com/meta/lexical/pull/10059), [#10061](https://github.com/meta/lexical/pull/10061), [#10064](https://github.com/meta/lexical/pull/10064), [#10065](https://github.com/meta/lexical/pull/10065).

</details>

**Task:** `repo/flow-declarations`.

## P128: PR title and body ignore the repository template

**Mistake.** Opens a PR with a free-form or conventional-commit title, an empty or 'NA' body, the template placeholders left in place, or no Description/Test plan/issue reference.

**Right.** Follow .github/pull_request_template.md: `[package-dir] Type: title`, ## Description, ## Test plan with ### Before / ### After and real output; drop sections that do not apply.

**Seen in** 30 incidents:

<details>
<summary>30 pull requests and issues</summary>

[#8124](https://github.com/meta/lexical/pull/8124), [#8259](https://github.com/meta/lexical/pull/8259), [#8380](https://github.com/meta/lexical/pull/8380), [#8423](https://github.com/meta/lexical/pull/8423), [#8513](https://github.com/meta/lexical/pull/8513), [#8539](https://github.com/meta/lexical/pull/8539), [#8541](https://github.com/meta/lexical/pull/8541), [#8600](https://github.com/meta/lexical/pull/8600), [#8636](https://github.com/meta/lexical/pull/8636), [#8641](https://github.com/meta/lexical/pull/8641), [#8648](https://github.com/meta/lexical/pull/8648), [#8669](https://github.com/meta/lexical/pull/8669), [#8683](https://github.com/meta/lexical/pull/8683), [#8734](https://github.com/meta/lexical/pull/8734), [#8884](https://github.com/meta/lexical/pull/8884), [#9027](https://github.com/meta/lexical/pull/9027), [#9148](https://github.com/meta/lexical/pull/9148), [#9174](https://github.com/meta/lexical/pull/9174), [#9186](https://github.com/meta/lexical/pull/9186), [#9236](https://github.com/meta/lexical/pull/9236), [#9299](https://github.com/meta/lexical/pull/9299), [#9331](https://github.com/meta/lexical/pull/9331), [#9334](https://github.com/meta/lexical/pull/9334), [#9365](https://github.com/meta/lexical/pull/9365), [#9602](https://github.com/meta/lexical/pull/9602), [#9910](https://github.com/meta/lexical/pull/9910), [#9948](https://github.com/meta/lexical/pull/9948), [#10006](https://github.com/meta/lexical/pull/10006), [#10027](https://github.com/meta/lexical/pull/10027), [#10069](https://github.com/meta/lexical/pull/10069).

</details>

**Task:** `repo/table-row-delete-pr`.

## P176: Duplicates a fix already open, landed or rejected

**Mistake.** Starts work on an issue without checking for open PRs that reference it, a fix already on main, or a maintainer's earlier rejection, so the PR is closed as a duplicate or the rejected approach is resubmitted.

**Right.** Before starting, search open and recently merged PRs for the issue number and touched function (gh pr list --search '#N', issue timeline); build on or update the existing work, and discuss in the issue before resubmitting a rejected approach.

**Seen in** 28 incidents:

<details>
<summary>28 pull requests and issues</summary>

[#8207](https://github.com/meta/lexical/pull/8207), [#8425](https://github.com/meta/lexical/pull/8425), [#8511](https://github.com/meta/lexical/pull/8511), [#8607](https://github.com/meta/lexical/pull/8607), [#8653](https://github.com/meta/lexical/pull/8653), [#8691](https://github.com/meta/lexical/pull/8691), [#9039](https://github.com/meta/lexical/pull/9039), [#9081](https://github.com/meta/lexical/pull/9081), [#9128](https://github.com/meta/lexical/pull/9128), [#9148](https://github.com/meta/lexical/pull/9148), [#9333](https://github.com/meta/lexical/pull/9333), [#9411](https://github.com/meta/lexical/pull/9411), [#9435](https://github.com/meta/lexical/pull/9435), [#9450](https://github.com/meta/lexical/pull/9450), [#9470](https://github.com/meta/lexical/pull/9470), [#9528](https://github.com/meta/lexical/pull/9528), [#9602](https://github.com/meta/lexical/pull/9602), [#9708](https://github.com/meta/lexical/pull/9708), [#9710](https://github.com/meta/lexical/pull/9710), [#9762](https://github.com/meta/lexical/pull/9762), [#9780](https://github.com/meta/lexical/pull/9780), [#9791](https://github.com/meta/lexical/pull/9791), [#9794](https://github.com/meta/lexical/pull/9794), [#9906](https://github.com/meta/lexical/pull/9906), [#9937](https://github.com/meta/lexical/pull/9937), [#9981](https://github.com/meta/lexical/pull/9981), [#9992](https://github.com/meta/lexical/pull/9992), [#10069](https://github.com/meta/lexical/pull/10069).

</details>

## P91: Markdown importer breaks a CommonMark/GFM rule

**Mistake.** A regex-based Markdown import rule (fences, quotes, emphasis, hard breaks, escapes, references, thematic breaks, line endings) is written from intuition instead of the CommonMark/GFM spec, so valid Markdown imports wrong and often corrupts the document on every save. Related form: Wrong character class in Markdown flanking/word checks.

**Right.** Implement each construct from the CommonMark/GFM spec section (e.g. QUOTE /^>[ \t]?/, fence close only on a bare fence at least as long, odd backslash runs for hard breaks, CR/LF/CRLF all line endings) and add the spec examples as headless import tests, ideally diffed against mdast-util-from-markdown.

**Seen in** 26 incidents:

<details>
<summary>29 pull requests and issues</summary>

[#8073](https://github.com/meta/lexical/issues/8073), [#8093](https://github.com/meta/lexical/pull/8093), [#8283](https://github.com/meta/lexical/pull/8283), [#8402](https://github.com/meta/lexical/pull/8402), [#8529](https://github.com/meta/lexical/issues/8529), [#8687](https://github.com/meta/lexical/issues/8687), [#8688](https://github.com/meta/lexical/pull/8688), [#8734](https://github.com/meta/lexical/pull/8734), [#9003](https://github.com/meta/lexical/pull/9003), [#9004](https://github.com/meta/lexical/pull/9004), [#9018](https://github.com/meta/lexical/pull/9018), [#9020](https://github.com/meta/lexical/pull/9020), [#9093](https://github.com/meta/lexical/pull/9093), [#9395](https://github.com/meta/lexical/issues/9395), [#9404](https://github.com/meta/lexical/issues/9404), [#9407](https://github.com/meta/lexical/issues/9407), [#9408](https://github.com/meta/lexical/issues/9408), [#9409](https://github.com/meta/lexical/issues/9409), [#9410](https://github.com/meta/lexical/issues/9410), [#9440](https://github.com/meta/lexical/issues/9440), [#9442](https://github.com/meta/lexical/issues/9442), [#9444](https://github.com/meta/lexical/issues/9444), [#9445](https://github.com/meta/lexical/issues/9445), [#9465](https://github.com/meta/lexical/pull/9465), [#9469](https://github.com/meta/lexical/issues/9469), [#9786](https://github.com/meta/lexical/pull/9786), [#9947](https://github.com/meta/lexical/pull/9947), [#9999](https://github.com/meta/lexical/pull/9999), [#10021](https://github.com/meta/lexical/pull/10021).

</details>

**Task:** `repo/thematic-break-import`.

## P131: Docs snippets call nonexistent, wrong or deprecated APIs

**Mistake.** Writes documentation code samples from memory that do not compile or teach legacy patterns: nonexistent names (importFromJSON, useDecorators, ListImportExtension), wrong arguments, wrong packages, missing props/imports, or @deprecated APIs (legacy plugin registration).

**Right.** Write snippets against the real exports (check each name in index.ts), type-check them or copy from a compiled example, and show the current extension APIs, checking @deprecated tags.

**Seen in** 25 incidents:

<details>
<summary>25 pull requests and issues</summary>

[#8696](https://github.com/meta/lexical/pull/8696), [#9188](https://github.com/meta/lexical/pull/9188), [#9189](https://github.com/meta/lexical/pull/9189), [#9191](https://github.com/meta/lexical/pull/9191), [#9192](https://github.com/meta/lexical/pull/9192), [#9199](https://github.com/meta/lexical/pull/9199), [#9200](https://github.com/meta/lexical/pull/9200), [#9201](https://github.com/meta/lexical/pull/9201), [#9202](https://github.com/meta/lexical/pull/9202), [#9203](https://github.com/meta/lexical/pull/9203), [#9205](https://github.com/meta/lexical/pull/9205), [#9206](https://github.com/meta/lexical/pull/9206), [#9208](https://github.com/meta/lexical/pull/9208), [#9210](https://github.com/meta/lexical/pull/9210), [#9211](https://github.com/meta/lexical/pull/9211), [#9222](https://github.com/meta/lexical/pull/9222), [#9223](https://github.com/meta/lexical/pull/9223), [#9225](https://github.com/meta/lexical/pull/9225), [#9249](https://github.com/meta/lexical/pull/9249), [#9254](https://github.com/meta/lexical/pull/9254), [#9255](https://github.com/meta/lexical/pull/9255), [#9313](https://github.com/meta/lexical/pull/9313), [#9891](https://github.com/meta/lexical/pull/9891), [#9913](https://github.com/meta/lexical/pull/9913), [#10011](https://github.com/meta/lexical/pull/10011).

</details>

**Task:** `repo/saved-document-docs`.

## P03: Replacing or splitting a node drops its properties

**Mistake.** Code that swaps, splits, retokenizes or copies nodes (find-and-replace, code highlighting, AutoLink wrapping, text entities, table paste or unmerge) builds the parts with $createTextNode/$createXNode and copies a few fields or none, losing format, style, mode, detail, NodeState, custom properties or the node subclass, or leaking a neighbour's.

**Right.** Keep the original node where possible (spliceText); build new parts with $copyNode(node), not splitText (plain TextNodes), changing only what differs; declare custom properties with $config/withField so copies carry them.

**Seen in** 24 incidents:

<details>
<summary>26 pull requests and issues</summary>

[#8213](https://github.com/meta/lexical/pull/8213), [#8926](https://github.com/meta/lexical/pull/8926), [#8996](https://github.com/meta/lexical/pull/8996), [#9015](https://github.com/meta/lexical/pull/9015), [#9025](https://github.com/meta/lexical/pull/9025), [#9027](https://github.com/meta/lexical/pull/9027), [#9028](https://github.com/meta/lexical/pull/9028), [#9041](https://github.com/meta/lexical/pull/9041), [#9130](https://github.com/meta/lexical/pull/9130), [#9131](https://github.com/meta/lexical/pull/9131), [#9441](https://github.com/meta/lexical/issues/9441), [#9447](https://github.com/meta/lexical/pull/9447), [#9465](https://github.com/meta/lexical/pull/9465), [#9503](https://github.com/meta/lexical/pull/9503), [#9558](https://github.com/meta/lexical/pull/9558), [#9563](https://github.com/meta/lexical/issues/9563), [#9686](https://github.com/meta/lexical/pull/9686), [#9692](https://github.com/meta/lexical/issues/9692), [#9703](https://github.com/meta/lexical/issues/9703), [#9704](https://github.com/meta/lexical/issues/9704), [#9725](https://github.com/meta/lexical/issues/9725), [#9730](https://github.com/meta/lexical/pull/9730), [#9738](https://github.com/meta/lexical/issues/9738), [#9742](https://github.com/meta/lexical/issues/9742), [#9832](https://github.com/meta/lexical/pull/9832), [#9855](https://github.com/meta/lexical/pull/9855).

</details>

**Task:** `app/find-and-replace`.

## P130: Changeset missing or omits a changed package

**Mistake.** Changes a published package's behavior, API, JSDoc or exports without a .changeset entry, or the entry's frontmatter does not list every package whose src changed.

**Right.** Add .changeset/<name>.md (pnpm run changeset:new) listing every published package touched and run pnpm run check-changesets.

**Seen in** 24 incidents:

<details>
<summary>24 pull requests and issues</summary>

[#8929](https://github.com/meta/lexical/pull/8929), [#9070](https://github.com/meta/lexical/pull/9070), [#9284](https://github.com/meta/lexical/pull/9284), [#9350](https://github.com/meta/lexical/pull/9350), [#9417](https://github.com/meta/lexical/pull/9417), [#9484](https://github.com/meta/lexical/pull/9484), [#9506](https://github.com/meta/lexical/pull/9506), [#9601](https://github.com/meta/lexical/pull/9601), [#9602](https://github.com/meta/lexical/pull/9602), [#9686](https://github.com/meta/lexical/pull/9686), [#9710](https://github.com/meta/lexical/pull/9710), [#9735](https://github.com/meta/lexical/pull/9735), [#9778](https://github.com/meta/lexical/pull/9778), [#9797](https://github.com/meta/lexical/pull/9797), [#9850](https://github.com/meta/lexical/pull/9850), [#9860](https://github.com/meta/lexical/pull/9860), [#9874](https://github.com/meta/lexical/pull/9874), [#9954](https://github.com/meta/lexical/pull/9954), [#9979](https://github.com/meta/lexical/pull/9979), [#9980](https://github.com/meta/lexical/pull/9980), [#9986](https://github.com/meta/lexical/pull/9986), [#10026](https://github.com/meta/lexical/pull/10026), [#10055](https://github.com/meta/lexical/pull/10055), [#10069](https://github.com/meta/lexical/pull/10069).

</details>

**Task:** `repo/word-span-bold-changeset`.

## P95: Pushed without running ci-check and the full test suite

**Mistake.** Pushes or requests review after running only a subset (one file, one vitest project, tests but not tsc) or nothing, so CI fails on Prettier, tsc, ESLint or tests that ci-check/test-unit would have shown locally.

**Right.** Run pnpm run ci-check and pnpm run test-unit before every push and after merging main; run any browser or e2e test you added or changed.

**Seen in** 23 incidents:

<details>
<summary>23 pull requests and issues</summary>

[#8084](https://github.com/meta/lexical/pull/8084), [#8131](https://github.com/meta/lexical/pull/8131), [#8207](https://github.com/meta/lexical/pull/8207), [#8259](https://github.com/meta/lexical/pull/8259), [#8360](https://github.com/meta/lexical/pull/8360), [#8385](https://github.com/meta/lexical/pull/8385), [#8611](https://github.com/meta/lexical/pull/8611), [#8648](https://github.com/meta/lexical/pull/8648), [#8699](https://github.com/meta/lexical/pull/8699), [#9036](https://github.com/meta/lexical/pull/9036), [#9138](https://github.com/meta/lexical/pull/9138), [#9174](https://github.com/meta/lexical/pull/9174), [#9448](https://github.com/meta/lexical/pull/9448), [#9450](https://github.com/meta/lexical/pull/9450), [#9561](https://github.com/meta/lexical/pull/9561), [#9686](https://github.com/meta/lexical/pull/9686), [#9730](https://github.com/meta/lexical/pull/9730), [#9780](https://github.com/meta/lexical/pull/9780), [#9793](https://github.com/meta/lexical/pull/9793), [#9795](https://github.com/meta/lexical/pull/9795), [#9850](https://github.com/meta/lexical/pull/9850), [#9977](https://github.com/meta/lexical/pull/9977), [#10026](https://github.com/meta/lexical/pull/10026).

</details>

**Task:** `repo/nested-table-ready-to-push`.

## P129: Global realm APIs used instead of editor-realm helpers

**Mistake.** Library or playground code reaches for the global window, document, window.getSelection(), Node.*, document.querySelector or the page clock, so editors inside an iframe, shadow root or headless jsdom read the wrong realm or throw. Related form: Shadow-retargeted event target, anchorNode or focus read raw; instanceof on DOM classes breaks across frames; Model path touches DOM in a headless editor.

**Right.** Derive everything from the editor root: $getDocument() in createDOM/updateDOM/exportDOM, element.ownerDocument / getRootOwnerDocument(rootElement) and its defaultView, getDOMSelection(rootElement.ownerDocument.defaultView), editor.getRootElement() instead of class selectors, isDOMTextNode instead of Node.TEXT_NODE, and install window listeners per editor inside registerRootListener.

**Seen in** 23 incidents:

<details>
<summary>24 pull requests and issues</summary>

[#8125](https://github.com/meta/lexical/issues/8125), [#8183](https://github.com/meta/lexical/pull/8183), [#8259](https://github.com/meta/lexical/pull/8259), [#8313](https://github.com/meta/lexical/pull/8313), [#8495](https://github.com/meta/lexical/pull/8495), [#8519](https://github.com/meta/lexical/pull/8519), [#8550](https://github.com/meta/lexical/pull/8550), [#8571](https://github.com/meta/lexical/pull/8571), [#8591](https://github.com/meta/lexical/pull/8591), [#8665](https://github.com/meta/lexical/pull/8665), [#8694](https://github.com/meta/lexical/pull/8694), [#8741](https://github.com/meta/lexical/pull/8741), [#8788](https://github.com/meta/lexical/pull/8788), [#8878](https://github.com/meta/lexical/pull/8878), [#9172](https://github.com/meta/lexical/pull/9172), [#9279](https://github.com/meta/lexical/issues/9279), [#9336](https://github.com/meta/lexical/issues/9336), [#9350](https://github.com/meta/lexical/pull/9350), [#9416](https://github.com/meta/lexical/pull/9416), [#9460](https://github.com/meta/lexical/pull/9460), [#9812](https://github.com/meta/lexical/pull/9812), [#9849](https://github.com/meta/lexical/issues/9849), [#9850](https://github.com/meta/lexical/pull/9850), [#9866](https://github.com/meta/lexical/pull/9866).

</details>

**Task:** `repo/typeahead-outside-click`.

## P89: Markdown export writes text that does not read back

**Mistake.** The exporter emits Markdown that a CommonMark reader (or Lexical's own importer) parses differently: delimiters that fail flanking rules, unescaped block markers or brackets, single-backtick fences around backticks, bare newlines for hard breaks, autolinks swallowing neighbours. Formatting or structure is lost on the next save and load. Related form: Markdown export emits emphasis CommonMark will not parse.

**Right.** Treat import(export(doc)) == doc as the contract: escape or encode only where the reader would see syntax, pick fence lengths and delimiter order per CommonMark, emit hard breaks as backslash-newline, and test with round-trip (not export-string snapshot) assertions.

**Seen in** 22 incidents:

<details>
<summary>25 pull requests and issues</summary>

[#8157](https://github.com/meta/lexical/issues/8157), [#8170](https://github.com/meta/lexical/pull/8170), [#8240](https://github.com/meta/lexical/pull/8240), [#8311](https://github.com/meta/lexical/pull/8311), [#8562](https://github.com/meta/lexical/pull/8562), [#8723](https://github.com/meta/lexical/pull/8723), [#9323](https://github.com/meta/lexical/issues/9323), [#9390](https://github.com/meta/lexical/issues/9390), [#9392](https://github.com/meta/lexical/pull/9392), [#9401](https://github.com/meta/lexical/issues/9401), [#9403](https://github.com/meta/lexical/issues/9403), [#9405](https://github.com/meta/lexical/issues/9405), [#9419](https://github.com/meta/lexical/pull/9419), [#9431](https://github.com/meta/lexical/pull/9431), [#9443](https://github.com/meta/lexical/issues/9443), [#9458](https://github.com/meta/lexical/pull/9458), [#9465](https://github.com/meta/lexical/pull/9465), [#9600](https://github.com/meta/lexical/pull/9600), [#9660](https://github.com/meta/lexical/issues/9660), [#9735](https://github.com/meta/lexical/pull/9735), [#9770](https://github.com/meta/lexical/pull/9770), [#9956](https://github.com/meta/lexical/pull/9956), [#9965](https://github.com/meta/lexical/pull/9965), [#9970](https://github.com/meta/lexical/pull/9970), [#10004](https://github.com/meta/lexical/pull/10004).

</details>

**Task:** `repo/paragraph-marker-export`.

## P92: Existing default behavior changed instead of opt-in

**Mistake.** A fix changes the default behavior, DOM shape, preconditions, callback timing or intentional core semantics of an existing exported function, plugin or extension for every caller (list numbering on split, onClose sync to async, splitText mode propagation), instead of adding an opt-in, so e2e fixtures, subclasses and internal callers break.

**Right.** Pin the current behavior with a test, keep the default, and add the new behavior behind a config option (default off), a new export or a deprecation; keep calling overridable methods; if a default change is unavoidable, audit call sites and ship a [breaking] changeset with Migration:.

**Seen in** 21 incidents:

<details>
<summary>21 pull requests and issues</summary>

[#8092](https://github.com/meta/lexical/pull/8092), [#8197](https://github.com/meta/lexical/pull/8197), [#8383](https://github.com/meta/lexical/pull/8383), [#8393](https://github.com/meta/lexical/pull/8393), [#8445](https://github.com/meta/lexical/pull/8445), [#8489](https://github.com/meta/lexical/pull/8489), [#8497](https://github.com/meta/lexical/pull/8497), [#8553](https://github.com/meta/lexical/pull/8553), [#8603](https://github.com/meta/lexical/pull/8603), [#8788](https://github.com/meta/lexical/pull/8788), [#8790](https://github.com/meta/lexical/pull/8790), [#8853](https://github.com/meta/lexical/pull/8853), [#8924](https://github.com/meta/lexical/pull/8924), [#8979](https://github.com/meta/lexical/pull/8979), [#9059](https://github.com/meta/lexical/pull/9059), [#9423](https://github.com/meta/lexical/pull/9423), [#9424](https://github.com/meta/lexical/pull/9424), [#9475](https://github.com/meta/lexical/pull/9475), [#9600](https://github.com/meta/lexical/pull/9600), [#9705](https://github.com/meta/lexical/pull/9705), [#9941](https://github.com/meta/lexical/pull/9941).

</details>

**Task:** `repo/code-block-arrow-keys`.

## P94: Assertion too weak: no-throw, text content, or bounds

**Mistake.** The test asserts only that nothing throws, that getTextContent() matches, that an offset is <= size, or that peers converge, all of which the buggy output also satisfies.

**Right.** Assert the exact outcome: node structure node by node ($assertNodeType, exportJSON equality), exact selection key/offset, the expected document per case, a component grammar rather than a built-in one.

**Seen in** 21 incidents:

<details>
<summary>21 pull requests and issues</summary>

[#8070](https://github.com/meta/lexical/pull/8070), [#8326](https://github.com/meta/lexical/pull/8326), [#8452](https://github.com/meta/lexical/pull/8452), [#9417](https://github.com/meta/lexical/pull/9417), [#9458](https://github.com/meta/lexical/pull/9458), [#9460](https://github.com/meta/lexical/pull/9460), [#9584](https://github.com/meta/lexical/pull/9584), [#9686](https://github.com/meta/lexical/pull/9686), [#9708](https://github.com/meta/lexical/pull/9708), [#9762](https://github.com/meta/lexical/pull/9762), [#9780](https://github.com/meta/lexical/pull/9780), [#9793](https://github.com/meta/lexical/pull/9793), [#9848](https://github.com/meta/lexical/pull/9848), [#9854](https://github.com/meta/lexical/pull/9854), [#9860](https://github.com/meta/lexical/pull/9860), [#9896](https://github.com/meta/lexical/pull/9896), [#9969](https://github.com/meta/lexical/pull/9969), [#9986](https://github.com/meta/lexical/pull/9986), [#10054](https://github.com/meta/lexical/pull/10054), [#10063](https://github.com/meta/lexical/pull/10063), [#10069](https://github.com/meta/lexical/pull/10069).

</details>

**Task:** `repo/shrunk-text-selection`.

## P98: Fix applied to one path; parallel paths keep the bug

**Mistake.** A fix or rule lands in one of several parallel paths (one converter, one import pipeline or clipboard channel, one command, one forwarding site, one collab writer or reader path, the exact repro shape) and the siblings keep the bug, sometimes with a claim they are safe.

**Right.** Fix the invariant where it originates, or enumerate every entry path for the same data (legacy importDOM and DOMImportExtension, JSON and HTML channels, all forwarding sites, repeated shapes) and apply and test the fix on each, ideally through one shared helper.

**Seen in** 21 incidents:

<details>
<summary>23 pull requests and issues</summary>

[#8469](https://github.com/meta/lexical/pull/8469), [#8644](https://github.com/meta/lexical/pull/8644), [#8863](https://github.com/meta/lexical/pull/8863), [#8901](https://github.com/meta/lexical/pull/8901), [#8914](https://github.com/meta/lexical/pull/8914), [#9000](https://github.com/meta/lexical/pull/9000), [#9002](https://github.com/meta/lexical/pull/9002), [#9010](https://github.com/meta/lexical/pull/9010), [#9044](https://github.com/meta/lexical/pull/9044), [#9118](https://github.com/meta/lexical/pull/9118), [#9152](https://github.com/meta/lexical/pull/9152), [#9601](https://github.com/meta/lexical/pull/9601), [#9604](https://github.com/meta/lexical/issues/9604), [#9666](https://github.com/meta/lexical/issues/9666), [#9788](https://github.com/meta/lexical/pull/9788), [#9790](https://github.com/meta/lexical/pull/9790), [#9807](https://github.com/meta/lexical/issues/9807), [#9808](https://github.com/meta/lexical/pull/9808), [#9851](https://github.com/meta/lexical/pull/9851), [#9852](https://github.com/meta/lexical/pull/9852), [#9872](https://github.com/meta/lexical/pull/9872), [#9984](https://github.com/meta/lexical/pull/9984), [#10020](https://github.com/meta/lexical/pull/10020).

</details>

**Task:** `repo/table-dir-import`.

## P100: Collab rule change regresses cases main already handled

**Mistake.** A change to a @lexical/y or @lexical/yjs write, undo or read rule is validated only on the case it targets, and silently breaks other sequences (other client-id orders, concurrent undo, single-client undo, other transforms) that main got right.

**Right.** Before proposing a binding rule change, run the same randomized collab sequences (run-sequence fuzz, soak seeds, both client-id orders, gc on) on main and the branch and fail on any seed the branch gets wrong and main gets right; run Collaboration.spec.mjs / CollabY e2e, not just jsdom tests; record any accepted trade-off in DECISIONS.md.

**Seen in** 21 incidents:

<details>
<summary>21 pull requests and issues</summary>

[#9244](https://github.com/meta/lexical/pull/9244), [#9558](https://github.com/meta/lexical/pull/9558), [#9562](https://github.com/meta/lexical/pull/9562), [#9565](https://github.com/meta/lexical/pull/9565), [#9573](https://github.com/meta/lexical/pull/9573), [#9577](https://github.com/meta/lexical/issues/9577), [#9585](https://github.com/meta/lexical/pull/9585), [#9589](https://github.com/meta/lexical/issues/9589), [#9593](https://github.com/meta/lexical/issues/9593), [#9610](https://github.com/meta/lexical/issues/9610), [#9617](https://github.com/meta/lexical/pull/9617), [#9643](https://github.com/meta/lexical/pull/9643), [#9651](https://github.com/meta/lexical/pull/9651), [#9672](https://github.com/meta/lexical/issues/9672), [#9679](https://github.com/meta/lexical/pull/9679), [#9690](https://github.com/meta/lexical/issues/9690), [#9813](https://github.com/meta/lexical/issues/9813), [#9830](https://github.com/meta/lexical/pull/9830), [#9835](https://github.com/meta/lexical/pull/9835), [#9860](https://github.com/meta/lexical/pull/9860), [#9885](https://github.com/meta/lexical/pull/9885).

</details>

## P178: Docs or comments claim behavior the code does not have

**Mistake.** States behavior in docs, JSDoc, comments or changesets without checking the code or measuring: wrong precedence, thresholds, spec rules, node-reference lifetime rules, nonexistent limitations, or the reverse of what a test shows.

**Right.** Derive every behavioral claim from the code path and a test or measurement; quote the deciding constant or function and add a test that pins the documented behavior.

**Seen in** 21 incidents:

<details>
<summary>21 pull requests and issues</summary>

[#9089](https://github.com/meta/lexical/pull/9089), [#9125](https://github.com/meta/lexical/pull/9125), [#9182](https://github.com/meta/lexical/pull/9182), [#9256](https://github.com/meta/lexical/pull/9256), [#9268](https://github.com/meta/lexical/pull/9268), [#9330](https://github.com/meta/lexical/pull/9330), [#9340](https://github.com/meta/lexical/pull/9340), [#9426](https://github.com/meta/lexical/pull/9426), [#9569](https://github.com/meta/lexical/pull/9569), [#9598](https://github.com/meta/lexical/pull/9598), [#9625](https://github.com/meta/lexical/pull/9625), [#9685](https://github.com/meta/lexical/pull/9685), [#9715](https://github.com/meta/lexical/pull/9715), [#9743](https://github.com/meta/lexical/pull/9743), [#9790](https://github.com/meta/lexical/pull/9790), [#9800](https://github.com/meta/lexical/pull/9800), [#9835](https://github.com/meta/lexical/pull/9835), [#9907](https://github.com/meta/lexical/pull/9907), [#9970](https://github.com/meta/lexical/pull/9970), [#10006](https://github.com/meta/lexical/pull/10006), [#10024](https://github.com/meta/lexical/pull/10024).

</details>

## P01: Node type asserted by cast or string, not $isX guard

**Mistake.** Code narrows or identifies nodes with `as XNode` casts, $FlowFixMe suppressions, getType() === 'text' strings or constructor comparisons, which are wrong for subclasses and node replacements. (Until #9479, getChildren<T>() and other getters took unchecked type arguments; the Flow overloads still do.)

**Right.** Narrow every traversal result with the owning package's $isXNode guard (or assert($isX(node)); this repository's tests also have $assertNodeType) before calling subclass methods; never compare getType() strings or constructors, or suppress the type error.

**Seen in** 19 incidents:

<details>
<summary>19 pull requests and issues</summary>

[#8082](https://github.com/meta/lexical/pull/8082), [#8168](https://github.com/meta/lexical/pull/8168), [#8236](https://github.com/meta/lexical/pull/8236), [#8266](https://github.com/meta/lexical/pull/8266), [#8314](https://github.com/meta/lexical/pull/8314), [#8442](https://github.com/meta/lexical/pull/8442), [#8482](https://github.com/meta/lexical/pull/8482), [#8797](https://github.com/meta/lexical/pull/8797), [#9058](https://github.com/meta/lexical/pull/9058), [#9272](https://github.com/meta/lexical/pull/9272), [#9291](https://github.com/meta/lexical/pull/9291), [#9428](https://github.com/meta/lexical/pull/9428), [#9447](https://github.com/meta/lexical/pull/9447), [#9459](https://github.com/meta/lexical/pull/9459), [#9730](https://github.com/meta/lexical/pull/9730), [#9785](https://github.com/meta/lexical/pull/9785), [#9867](https://github.com/meta/lexical/pull/9867), [#9889](https://github.com/meta/lexical/pull/9889), [#10045](https://github.com/meta/lexical/pull/10045).

</details>

**Task:** `app/words-per-heading`.

## P90: Browser or platform behavior tested in jsdom or synthetic events

**Mistake.** Focus, selection, layout, typed input, IME, drag and drop or a mobile/IME platform fix is tested in jsdom with stubbed APIs, a hand-placed selection or dispatchEvent/bulk composition that skips browser defaults, or is never reproduced on the target platform, so the test passes while the real bug remains.

**Right.** Put selection, layout, input and IME checks in packages/**/__tests__/browser (Vitest browser mode) or e2e with real input (userEvent, CDP Input.imeSetComposition), confirm the test fails without the fix, and say which platforms were not exercised.

**Seen in** 19 incidents:

<details>
<summary>20 pull requests and issues</summary>

[#8069](https://github.com/meta/lexical/pull/8069), [#8105](https://github.com/meta/lexical/pull/8105), [#8181](https://github.com/meta/lexical/pull/8181), [#8356](https://github.com/meta/lexical/pull/8356), [#8656](https://github.com/meta/lexical/pull/8656), [#8711](https://github.com/meta/lexical/pull/8711), [#8751](https://github.com/meta/lexical/pull/8751), [#8805](https://github.com/meta/lexical/issues/8805), [#8827](https://github.com/meta/lexical/pull/8827), [#8842](https://github.com/meta/lexical/pull/8842), [#9112](https://github.com/meta/lexical/issues/9112), [#9113](https://github.com/meta/lexical/pull/9113), [#9329](https://github.com/meta/lexical/pull/9329), [#9425](https://github.com/meta/lexical/pull/9425), [#9428](https://github.com/meta/lexical/pull/9428), [#9486](https://github.com/meta/lexical/pull/9486), [#9845](https://github.com/meta/lexical/pull/9845), [#9866](https://github.com/meta/lexical/pull/9866), [#10039](https://github.com/meta/lexical/pull/10039), [#10055](https://github.com/meta/lexical/pull/10055).

</details>

## P179: Changeset or decision text misdescribes the change

**Mistake.** The changeset's summary, Verify or Migration text, a docs policy or a DECISIONS.md row omits observable changes, overstates the fix, names a step that does not reproduce, cites internals, or keeps describing a removed rule.

**Right.** Enumerate every observable output and behavior change in the changeset (it becomes the changelog), give a Verify step that fails on main, name only exported APIs, and update every decision row in the same PR.

**Seen in** 19 incidents:

<details>
<summary>19 pull requests and issues</summary>

[#9669](https://github.com/meta/lexical/pull/9669), [#9678](https://github.com/meta/lexical/pull/9678), [#9698](https://github.com/meta/lexical/pull/9698), [#9720](https://github.com/meta/lexical/pull/9720), [#9745](https://github.com/meta/lexical/pull/9745), [#9773](https://github.com/meta/lexical/pull/9773), [#9777](https://github.com/meta/lexical/pull/9777), [#9782](https://github.com/meta/lexical/pull/9782), [#9783](https://github.com/meta/lexical/pull/9783), [#9810](https://github.com/meta/lexical/pull/9810), [#9823](https://github.com/meta/lexical/pull/9823), [#9828](https://github.com/meta/lexical/pull/9828), [#9839](https://github.com/meta/lexical/pull/9839), [#9880](https://github.com/meta/lexical/pull/9880), [#9884](https://github.com/meta/lexical/pull/9884), [#9913](https://github.com/meta/lexical/pull/9913), [#9990](https://github.com/meta/lexical/pull/9990), [#10002](https://github.com/meta/lexical/pull/10002), [#10033](https://github.com/meta/lexical/pull/10033).

</details>

## P93: Fix condition broader than the bug (incl. platform gates)

**Mistake.** A fix or guard matches far more than the reported case (every TextNode subclass, every beforeinput, every inline element, every <input>, every select-all, every composition), so it breaks working behavior: data loss, lost undo, extra links, disabled shortcuts. Related form: Platform workaround gated too broadly or by user agent only.

**Right.** Narrow the condition to the exact trigger (the node actually switched, the container itself focused, only partially selected elements, only text-entry inputs), and add negative tests for the nearby cases that must not change; run the existing unit, browser and e2e suites before filing.

**Seen in** 16 incidents:

<details>
<summary>18 pull requests and issues</summary>

[#8237](https://github.com/meta/lexical/pull/8237), [#8267](https://github.com/meta/lexical/pull/8267), [#8577](https://github.com/meta/lexical/pull/8577), [#8862](https://github.com/meta/lexical/pull/8862), [#8942](https://github.com/meta/lexical/pull/8942), [#8955](https://github.com/meta/lexical/pull/8955), [#9173](https://github.com/meta/lexical/pull/9173), [#9250](https://github.com/meta/lexical/issues/9250), [#9251](https://github.com/meta/lexical/pull/9251), [#9289](https://github.com/meta/lexical/issues/9289), [#9291](https://github.com/meta/lexical/pull/9291), [#9325](https://github.com/meta/lexical/pull/9325), [#9329](https://github.com/meta/lexical/pull/9329), [#9428](https://github.com/meta/lexical/pull/9428), [#9846](https://github.com/meta/lexical/pull/9846), [#9968](https://github.com/meta/lexical/pull/9968), [#10036](https://github.com/meta/lexical/issues/10036), [#10040](https://github.com/meta/lexical/pull/10040).

</details>

**Task:** `repo/composed-mention`.

## P97: One side of an import/export pair changed without the other

**Mistake.** A PR changes how Markdown import reads a construct (flanking, escapes, headings, quotes, Unicode whitespace, CJK mode) or how export writes it, but not the matching side, so Lexical can no longer read back its own export. Related form: exportDOM writes state that importDOM never reads back.

**Right.** Change the importer and exporter in the same PR and add document -> Markdown -> document tests for every case the change touches; if import is widened, escape the newly significant characters on export.

**Seen in** 15 incidents:

<details>
<summary>17 pull requests and issues</summary>

[#8223](https://github.com/meta/lexical/pull/8223), [#8412](https://github.com/meta/lexical/pull/8412), [#8914](https://github.com/meta/lexical/pull/8914), [#8915](https://github.com/meta/lexical/issues/8915), [#8988](https://github.com/meta/lexical/pull/8988), [#8991](https://github.com/meta/lexical/pull/8991), [#8994](https://github.com/meta/lexical/pull/8994), [#9001](https://github.com/meta/lexical/pull/9001), [#9093](https://github.com/meta/lexical/pull/9093), [#9414](https://github.com/meta/lexical/pull/9414), [#9430](https://github.com/meta/lexical/pull/9430), [#9448](https://github.com/meta/lexical/pull/9448), [#9532](https://github.com/meta/lexical/pull/9532), [#9606](https://github.com/meta/lexical/issues/9606), [#9663](https://github.com/meta/lexical/pull/9663), [#9735](https://github.com/meta/lexical/pull/9735), [#9747](https://github.com/meta/lexical/issues/9747).

</details>

## P06: $ function run without the active editor

**Mistake.** Code calls $ functions, node methods or $generateHtmlFromNodes outside editor.read/update, inside editorState.read(fn) without {editor}, or with an editor other than the active one, or $-prefixes a helper that opens its own update while leaving editor-dependent helpers unprefixed, so $getEditor() throws 'Unable to find an active editor' or the wrong config is used.

**Right.** Call $ functions only inside editor.read/editor.update/transforms of the same editor (or editorState.read(fn, {editor})), $-prefix every function that needs the active editor and no function that opens its own update, and register custom hooks as rules-of-lexical providers.

**Seen in** 14 incidents:

<details>
<summary>15 pull requests and issues</summary>

[#8519](https://github.com/meta/lexical/pull/8519), [#8532](https://github.com/meta/lexical/pull/8532), [#8613](https://github.com/meta/lexical/pull/8613), [#8700](https://github.com/meta/lexical/issues/8700), [#8740](https://github.com/meta/lexical/pull/8740), [#8829](https://github.com/meta/lexical/pull/8829), [#8876](https://github.com/meta/lexical/pull/8876), [#9096](https://github.com/meta/lexical/issues/9096), [#9106](https://github.com/meta/lexical/pull/9106), [#9147](https://github.com/meta/lexical/pull/9147), [#9601](https://github.com/meta/lexical/pull/9601), [#9785](https://github.com/meta/lexical/pull/9785), [#9896](https://github.com/meta/lexical/pull/9896), [#9934](https://github.com/meta/lexical/issues/9934), [#9941](https://github.com/meta/lexical/pull/9941).

</details>

**Task:** `app/comment-box`.

## P177: Change exceeds the task's scope

**Mistake.** A fix or feature (often agent-made) also edits unrelated files, renames, shared components, config or another PR's commits, or grows into new public API or a multi-package rewrite, and the title or summary does not describe it.

**Right.** Make the smallest local change at the decision point, review the staged file list against the task, discuss new API on the issue first, and move unrelated or breaking changes to their own PR.

**Seen in** 14 incidents:

<details>
<summary>14 pull requests and issues</summary>

[#8288](https://github.com/meta/lexical/pull/8288), [#8374](https://github.com/meta/lexical/pull/8374), [#8438](https://github.com/meta/lexical/pull/8438), [#8440](https://github.com/meta/lexical/pull/8440), [#8477](https://github.com/meta/lexical/pull/8477), [#8551](https://github.com/meta/lexical/pull/8551), [#8902](https://github.com/meta/lexical/pull/8902), [#9083](https://github.com/meta/lexical/pull/9083), [#9102](https://github.com/meta/lexical/pull/9102), [#9326](https://github.com/meta/lexical/pull/9326), [#9368](https://github.com/meta/lexical/pull/9368), [#9730](https://github.com/meta/lexical/pull/9730), [#9735](https://github.com/meta/lexical/pull/9735), [#9891](https://github.com/meta/lexical/pull/9891).

</details>

## P102: New behavior built as legacy plugin or side channel, not an extension

**Mistake.** New editor behavior is written as a React *Plugin component, a public register function, a new LexicalComposer option or an exported helper callers must wire in, instead of an extension; or a parallel plugin is kept beside the new extension.

**Right.** Implement it with defineExtension (config with defaults, register returning cleanup, signals), configure dependencies with configExtension, keep per-editor state in the init result, and mount with LexicalExtensionComposer or buildEditorFromExtensions.

**Seen in** 13 incidents:

<details>
<summary>13 pull requests and issues</summary>

[#8285](https://github.com/meta/lexical/pull/8285), [#8322](https://github.com/meta/lexical/pull/8322), [#8331](https://github.com/meta/lexical/pull/8331), [#8378](https://github.com/meta/lexical/pull/8378), [#8383](https://github.com/meta/lexical/pull/8383), [#8478](https://github.com/meta/lexical/pull/8478), [#8591](https://github.com/meta/lexical/pull/8591), [#8692](https://github.com/meta/lexical/pull/8692), [#8779](https://github.com/meta/lexical/pull/8779), [#9082](https://github.com/meta/lexical/pull/9082), [#9360](https://github.com/meta/lexical/pull/9360), [#9421](https://github.com/meta/lexical/pull/9421), [#9812](https://github.com/meta/lexical/pull/9812).

</details>

**Task:** `repo/typed-arrow-extension`.

## P107: Super-linear work on document-sized input

**Mistake.** Import, export or binding code rescans siblings, runs or the whole document per character, item or keystroke, re-sorts per insert or serializes before a cheap reject, so large documents take seconds to minutes or hundreds of MB.

**Right.** Keep scans linear: one pass per container, compute per-node state once, bound backward walks, check cheap filters first, and add a size-scaling (n vs 4n) or operation-count test before merging.

**Seen in** 13 incidents:

<details>
<summary>13 pull requests and issues</summary>

[#9465](https://github.com/meta/lexical/pull/9465), [#9561](https://github.com/meta/lexical/pull/9561), [#9600](https://github.com/meta/lexical/pull/9600), [#9630](https://github.com/meta/lexical/pull/9630), [#9667](https://github.com/meta/lexical/pull/9667), [#9669](https://github.com/meta/lexical/pull/9669), [#9735](https://github.com/meta/lexical/pull/9735), [#9768](https://github.com/meta/lexical/pull/9768), [#9804](https://github.com/meta/lexical/pull/9804), [#9860](https://github.com/meta/lexical/pull/9860), [#9870](https://github.com/meta/lexical/pull/9870), [#9887](https://github.com/meta/lexical/pull/9887), [#9983](https://github.com/meta/lexical/pull/9983).

</details>

## P180: Dependency or toolchain bump without its migration

**Mistake.** Bumps a dependency or toolchain major (Docusaurus, TypeScript, flow-bin, hermes-transform, CI actions, test runners) without the config renames, .flowconfig/libdef migration, type changes or paired bumps the new version needs.

**Right.** Read the release notes, bump paired tools together, update .flowconfig and libdefs for flow-bin, drop deprecated @types stubs, and run ci-check plus the website build.

**Seen in** 13 incidents:

<details>
<summary>13 pull requests and issues</summary>

[#8335](https://github.com/meta/lexical/pull/8335), [#8339](https://github.com/meta/lexical/pull/8339), [#8456](https://github.com/meta/lexical/pull/8456), [#8457](https://github.com/meta/lexical/pull/8457), [#8619](https://github.com/meta/lexical/pull/8619), [#8630](https://github.com/meta/lexical/pull/8630), [#9143](https://github.com/meta/lexical/pull/9143), [#9150](https://github.com/meta/lexical/pull/9150), [#9154](https://github.com/meta/lexical/pull/9154), [#9157](https://github.com/meta/lexical/pull/9157), [#9308](https://github.com/meta/lexical/pull/9308), [#10017](https://github.com/meta/lexical/pull/10017), [#10019](https://github.com/meta/lexical/pull/10019).

</details>

## P05: Node, key or selection used after it changed

**Mistake.** Code keeps a LexicalNode, cached key, CaretRange or selection (in React state, a DOM listener, a registry, or across a setter or structural edit in the same update) and later uses or compares it with ===, though writes clone nodes and replace/remove detach them, so it reads an old version, mutates a removed node or throws 'does not exist in active editor state' / 'Expected node to have a parent'.

**Right.** Store the NodeKey and re-resolve with $getNodeByKey plus a type guard inside the update (skip if null or detached); re-read $getSelection() after any structural edit; compare with node.is(); re-read values via getLatest().

**Seen in** 12 incidents:

<details>
<summary>14 pull requests and issues</summary>

[#8224](https://github.com/meta/lexical/pull/8224), [#8237](https://github.com/meta/lexical/pull/8237), [#8548](https://github.com/meta/lexical/pull/8548), [#8670](https://github.com/meta/lexical/issues/8670), [#8674](https://github.com/meta/lexical/pull/8674), [#8764](https://github.com/meta/lexical/pull/8764), [#8800](https://github.com/meta/lexical/pull/8800), [#9104](https://github.com/meta/lexical/pull/9104), [#9111](https://github.com/meta/lexical/issues/9111), [#9686](https://github.com/meta/lexical/pull/9686), [#9760](https://github.com/meta/lexical/issues/9760), [#9761](https://github.com/meta/lexical/pull/9761), [#9828](https://github.com/meta/lexical/pull/9828), [#9851](https://github.com/meta/lexical/pull/9851).

</details>

**Task:** `app/image-details-panel`.

## P101: Structural code assumes a fixed tree shape

**Mistake.** Block-level helpers and commands assume a text's block is its parent or grandparent, walk to the node under the root, or call getParentOrThrow/getTopLevelElement where a node can sit in a shadow root, slot, block container or nested inline element, or be detached, so edits throw, drop containers, split paragraphs, reorder text or loop.

**Right.** Walk to the nearest block with $findMatchingParent(node, $isBlockElementNode), stopping at $isRootOrShadowRoot or a block container; climb with getParent() until null; handle detached nodes; decide insertion points before moving nodes; property-test random nestings.

**Seen in** 12 incidents:

<details>
<summary>14 pull requests and issues</summary>

[#8452](https://github.com/meta/lexical/pull/8452), [#8686](https://github.com/meta/lexical/pull/8686), [#8708](https://github.com/meta/lexical/pull/8708), [#8716](https://github.com/meta/lexical/pull/8716), [#9070](https://github.com/meta/lexical/pull/9070), [#9240](https://github.com/meta/lexical/pull/9240), [#9287](https://github.com/meta/lexical/pull/9287), [#9570](https://github.com/meta/lexical/issues/9570), [#9590](https://github.com/meta/lexical/pull/9590), [#9612](https://github.com/meta/lexical/issues/9612), [#9618](https://github.com/meta/lexical/pull/9618), [#9638](https://github.com/meta/lexical/issues/9638), [#9668](https://github.com/meta/lexical/pull/9668), [#9985](https://github.com/meta/lexical/issues/9985).

</details>

## P103: Throwing on states or input users can reach

**Mistake.** Import rules and serializers assume well-formed input (valid align values, parseable dates, Latin-1 text for btoa, in-range code points, string clipboard data, non-empty matches), so one bad value throws and aborts the whole paste, import or save. Related form: Invariant or OrThrow on a state users can reach.

**Right.** Validate parsed values at the boundary and fall through ($next(), keep the text, map to U+FFFD) instead of throwing; encode UTF-8 via TextEncoder before base64; test with malformed payloads.

**Seen in** 12 incidents:

<details>
<summary>13 pull requests and issues</summary>

[#8115](https://github.com/meta/lexical/pull/8115), [#8484](https://github.com/meta/lexical/issues/8484), [#8596](https://github.com/meta/lexical/issues/8596), [#8598](https://github.com/meta/lexical/pull/8598), [#9019](https://github.com/meta/lexical/pull/9019), [#9045](https://github.com/meta/lexical/pull/9045), [#9047](https://github.com/meta/lexical/pull/9047), [#9060](https://github.com/meta/lexical/pull/9060), [#9091](https://github.com/meta/lexical/pull/9091), [#9388](https://github.com/meta/lexical/pull/9388), [#9759](https://github.com/meta/lexical/issues/9759), [#9932](https://github.com/meta/lexical/pull/9932), [#10003](https://github.com/meta/lexical/pull/10003).

</details>

## P99: Selection not moved after inserting, replacing or removing nodes

**Mistake.** A structural edit (replace, remove, merge, list removal, block deletion, paste, table row delete) moves or drops the nodes the selection points into, and the change leaves the RangeSelection/TableSelection on a detached node, at an out-of-range offset, at the block start instead of the same offset, or inside the wrong (inline) node. Related form: Selection not moved into or past an inserted node.

**Right.** Before or right after the edit, move every affected point onto a surviving node with a mapped offset (e.g. (listitem, n) -> (paragraph, n), replacement.selectEnd(), point.set on the new key), find block edges without descending into inline elements, and assert the exact anchor/focus key, offset and type in the test.

**Seen in** 11 incidents:

<details>
<summary>12 pull requests and issues</summary>

[#8158](https://github.com/meta/lexical/pull/8158), [#8501](https://github.com/meta/lexical/pull/8501), [#8890](https://github.com/meta/lexical/pull/8890), [#9037](https://github.com/meta/lexical/pull/9037), [#9292](https://github.com/meta/lexical/issues/9292), [#9300](https://github.com/meta/lexical/pull/9300), [#9767](https://github.com/meta/lexical/issues/9767), [#9812](https://github.com/meta/lexical/pull/9812), [#9899](https://github.com/meta/lexical/pull/9899), [#9918](https://github.com/meta/lexical/pull/9918), [#10048](https://github.com/meta/lexical/pull/10048), [#10054](https://github.com/meta/lexical/pull/10054).

</details>

**Task:** `repo/remove-list-caret`.

## P20: Import, paste or insertion builds an invalid node tree

**Mistake.** Code that creates or accepts nodes (importDOM, paste insertion, Markdown transformers, $generateNodesFromDOM output appended to the root) puts a block inside an inline element or a non-container block, or inline nodes directly in a root, or tolerates such trees instead of normalizing them.

**Right.** Respect the document rules (roots, shadow roots and block containers hold blocks, other blocks hold inlines or what their `children` declares, inlines hold inlines): normalize imported children, insert blocks at the nearest root with $insertNodes, enforce structure with a node transform, and assert tree validity in tests.

**Seen in** 10 incidents:

<details>
<summary>13 pull requests and issues</summary>

[#8078](https://github.com/meta/lexical/pull/8078), [#8083](https://github.com/meta/lexical/issues/8083), [#8158](https://github.com/meta/lexical/pull/8158), [#8240](https://github.com/meta/lexical/pull/8240), [#8407](https://github.com/meta/lexical/issues/8407), [#8424](https://github.com/meta/lexical/pull/8424), [#8437](https://github.com/meta/lexical/pull/8437), [#8460](https://github.com/meta/lexical/pull/8460), [#8530](https://github.com/meta/lexical/issues/8530), [#8539](https://github.com/meta/lexical/pull/8539), [#8713](https://github.com/meta/lexical/issues/8713), [#8724](https://github.com/meta/lexical/issues/8724), [#9460](https://github.com/meta/lexical/pull/9460).

</details>

## P96: Test bypasses production code or the real user path

**Mistake.** Tests re-derive the logic, copy regexes, never mount the plugin, set the bug's precondition by hand (add the tag, poke internals, call deleteLine directly, mock the callback) or skip a real LexicalEditor, so the production path is never exercised and reverting the fix keeps them green.

**Right.** Import the production function, mount the plugin/extension in a real editor and trigger the user path (dispatchCommand with the real command, a real key or trusted input in a browser test, the public importDOM/getter); confirm the test fails with the fix reverted.

**Seen in** 10 incidents:

<details>
<summary>10 pull requests and issues</summary>

[#8094](https://github.com/meta/lexical/pull/8094), [#8217](https://github.com/meta/lexical/pull/8217), [#8613](https://github.com/meta/lexical/pull/8613), [#8648](https://github.com/meta/lexical/pull/8648), [#8689](https://github.com/meta/lexical/pull/8689), [#8850](https://github.com/meta/lexical/pull/8850), [#9364](https://github.com/meta/lexical/pull/9364), [#9966](https://github.com/meta/lexical/pull/9966), [#9987](https://github.com/meta/lexical/pull/9987), [#9991](https://github.com/meta/lexical/pull/9991).

</details>

## P222: Code path ignores named slots

**Mistake.** Core, extension and binding code assumes a children-only tree: traversals and getParents() stop at or double-visit named slot values, replace() re-homes slots or runs on parentless slot values, clones share the slot map, and DOM code mixes the keyed element with getDOMSlot().element.

**Right.** Traverse with $dfsWithSlots or n.getParent() ?? $getSlotHost(n), iterate slots in ElementNode and DecoratorNode, check $getSlotHost before replacing, copy the slot map when copying, keep DOM work on one element, and test with slot hosts.

**Seen in** 10 incidents:

<details>
<summary>11 pull requests and issues</summary>

[#8482](https://github.com/meta/lexical/pull/8482), [#8561](https://github.com/meta/lexical/issues/8561), [#8894](https://github.com/meta/lexical/issues/8894), [#8936](https://github.com/meta/lexical/issues/8936), [#8938](https://github.com/meta/lexical/pull/8938), [#9066](https://github.com/meta/lexical/pull/9066), [#9186](https://github.com/meta/lexical/pull/9186), [#9380](https://github.com/meta/lexical/pull/9380), [#9421](https://github.com/meta/lexical/pull/9421), [#9788](https://github.com/meta/lexical/pull/9788), [#9791](https://github.com/meta/lexical/pull/9791).

</details>

## P04: Custom node hand-writes clone and JSON, dropping fields

**Mistake.** A custom node hand-writes static getType/clone/importJSON/exportJSON, Serialized*Node types, constructors or afterCloneFrom and misses a field (a new property, or the base class's format/indent/direction), or stores data as ad-hoc fields on built-in node JSON, so the value resets on getWritable(), copy/paste or save/load.

**Right.** Declare node data with $config() and withField (or NodeState via createState) so clone and JSON are generated, keep a zero-argument-safe constructor and $create factories, and test exportJSON -> importJSON -> exportJSON plus old JSON without the new field.

**Seen in** 9 incidents:

<details>
<summary>9 pull requests and issues</summary>

[#8114](https://github.com/meta/lexical/pull/8114), [#8229](https://github.com/meta/lexical/pull/8229), [#8468](https://github.com/meta/lexical/pull/8468), [#8603](https://github.com/meta/lexical/pull/8603), [#8683](https://github.com/meta/lexical/pull/8683), [#8741](https://github.com/meta/lexical/pull/8741), [#8860](https://github.com/meta/lexical/issues/8860), [#8984](https://github.com/meta/lexical/pull/8984), [#9913](https://github.com/meta/lexical/pull/9913).

</details>

**Task:** `app/callout-tone`.

## P10: updateDOM out of sync with createDOM

**Mistake.** A custom node's updateDOM returns false or is a no-op while createDOM renders a property that can change (attributes, classes, alt, size), compares through prevNode getters that read the latest version, discards super.updateDOM's true, or returns true and wipes DOM-only state, so the DOM goes stale or resets.

**Right.** In updateDOM compare each property createDOM uses (prevNode.__field or $getStateChange) and patch the same element, returning true only when it must be recreated; OR in super.updateDOM's result; test by changing each property after mount.

**Seen in** 9 incidents:

<details>
<summary>9 pull requests and issues</summary>

[#8741](https://github.com/meta/lexical/pull/8741), [#8850](https://github.com/meta/lexical/pull/8850), [#8987](https://github.com/meta/lexical/pull/8987), [#9014](https://github.com/meta/lexical/pull/9014), [#9032](https://github.com/meta/lexical/pull/9032), [#9049](https://github.com/meta/lexical/pull/9049), [#9077](https://github.com/meta/lexical/pull/9077), [#9927](https://github.com/meta/lexical/pull/9927), [#9958](https://github.com/meta/lexical/pull/9958).

</details>

**Task:** `app/date-chip-picker`.

## P23: Plugin state or listeners not scoped to one editor

**Mistake.** Window/document listeners, global selection reads or module-level variables serve every editor on the page: a parent editor handles a nested editor's clicks, document paste is hijacked, selectionchange goes to the first editor, or settings and bookkeeping in module globals let several editors overwrite each other.

**Right.** Check getNearestEditorFromDOMNode(target) === editor (or rootElement.contains() with shadow-safe helpers) before acting, listen on the root, and keep per-editor state in extension config/output or on the editor, per-element state on the element.

**Seen in** 9 incidents:

<details>
<summary>9 pull requests and issues</summary>

[#8105](https://github.com/meta/lexical/pull/8105), [#8322](https://github.com/meta/lexical/pull/8322), [#8390](https://github.com/meta/lexical/pull/8390), [#8694](https://github.com/meta/lexical/pull/8694), [#8780](https://github.com/meta/lexical/pull/8780), [#8809](https://github.com/meta/lexical/pull/8809), [#8864](https://github.com/meta/lexical/pull/8864), [#8959](https://github.com/meta/lexical/pull/8959), [#9355](https://github.com/meta/lexical/issues/9355).

</details>

## P104: Change ignores the IME composition path

**Mistake.** A fix or feature works for direct insertText/CONTROLLED_TEXT_INSERTION but not during composition: wrong update tags on one browser path, node.isComposing() in a read-only context (always false), remote or programmatic edits splitting the composing node, or composition text treated as committed. Related form: Editor update runs during IME composition.

**Right.** Exercise COMPOSITION_START/END and per-character commit paths: tag with COMPOSITION_END_TAG on every browser branch, pass editor._compositionKey explicitly into read-only code, hold back changes to the composing node until composition ends, and add a browser test driving CDP Input.imeSetComposition/insertText.

**Seen in** 9 incidents:

<details>
<summary>9 pull requests and issues</summary>

[#8121](https://github.com/meta/lexical/pull/8121), [#8680](https://github.com/meta/lexical/pull/8680), [#9507](https://github.com/meta/lexical/pull/9507), [#9519](https://github.com/meta/lexical/issues/9519), [#9736](https://github.com/meta/lexical/pull/9736), [#9790](https://github.com/meta/lexical/pull/9790), [#9803](https://github.com/meta/lexical/pull/9803), [#9847](https://github.com/meta/lexical/pull/9847), [#9951](https://github.com/meta/lexical/pull/9951).

</details>

## P108: Selection format/style cache ignored, stale or clobbered

**Mistake.** Code that inserts, replaces or formats nodes ignores the RangeSelection format/style cache (new TabNode/LineBreak/DateTime nodes not formatted, style dropped on replacement), forgets to update it after changing node formats or moving the caret, applies it to existing text, or overwrites it in select() where callers rely on the pending toggle.

**Right.** Treat selection.format/style as the source of truth for typed and inserted content: apply them to nodes created for insertion, keep a replaced node's own format, refresh with $internalRefreshSelectionFormatAndStyle (or set selection.format and selection.style yourself in app code) after a programmatic move, use selection.format as the toggle reference, and never reset it inside TextNode.select().

**Seen in** 9 incidents:

<details>
<summary>10 pull requests and issues</summary>

[#8151](https://github.com/meta/lexical/issues/8151), [#8160](https://github.com/meta/lexical/issues/8160), [#8206](https://github.com/meta/lexical/pull/8206), [#8807](https://github.com/meta/lexical/pull/8807), [#8817](https://github.com/meta/lexical/issues/8817), [#8824](https://github.com/meta/lexical/pull/8824), [#8870](https://github.com/meta/lexical/pull/8870), [#8889](https://github.com/meta/lexical/pull/8889), [#9833](https://github.com/meta/lexical/issues/9833), [#10054](https://github.com/meta/lexical/pull/10054).

</details>

## P112: TypeScript types transliterated literally into Flow

**Mistake.** Copies TypeScript type text into Flow declarations where the construct means something different in Flow (unique-symbol brands, `Omit & T` under exact-by-default, `| void` for `| undefined`, `Props & React.RefAttributes`, declaration merging, Exclude/Extract argument order, default invariance), producing types that are uncallable or uninhabitable from Flow.

**Right.** Translate semantics, not syntax: use spread object types instead of intersections of exact objects, `?T`/`| void` per Flow's rules, explicit variance annotations, and add a Flow type test (a `*.flowtest.js.flow` with $FlowExpectedError) that calls the declared API with an ordinary value.

**Seen in** 9 incidents:

<details>
<summary>9 pull requests and issues</summary>

[#8190](https://github.com/meta/lexical/pull/8190), [#9132](https://github.com/meta/lexical/pull/9132), [#9176](https://github.com/meta/lexical/pull/9176), [#10013](https://github.com/meta/lexical/pull/10013), [#10014](https://github.com/meta/lexical/pull/10014), [#10044](https://github.com/meta/lexical/pull/10044), [#10056](https://github.com/meta/lexical/pull/10056), [#10057](https://github.com/meta/lexical/pull/10057), [#10066](https://github.com/meta/lexical/pull/10066).

</details>

## P132: Bug fix or new branch shipped without a test

**Mistake.** A bug fix, transform or new code branch in a published package is submitted with no test, existing tests are deleted with the refactored code, or a regression test is removed to get past a gate, on the claim that existing coverage is enough.

**Right.** Add a test that fails before the change for every changed published code path, port existing tests in the same change, and fix a failing gate instead of deleting its test.

**Seen in** 9 incidents:

<details>
<summary>9 pull requests and issues</summary>

[#8149](https://github.com/meta/lexical/pull/8149), [#8172](https://github.com/meta/lexical/pull/8172), [#8194](https://github.com/meta/lexical/pull/8194), [#8349](https://github.com/meta/lexical/pull/8349), [#8374](https://github.com/meta/lexical/pull/8374), [#8381](https://github.com/meta/lexical/pull/8381), [#8728](https://github.com/meta/lexical/pull/8728), [#9676](https://github.com/meta/lexical/pull/9676), [#9979](https://github.com/meta/lexical/pull/9979).

</details>

## P182: Logic duplicated instead of a shared helper or API

**Mistake.** The same handler or helper is copied into sibling packages (rich-text and plain-text, Prism and Shiki), or hand-written tree walks duplicate forward/backward branches instead of using NodeCaret/CaretRange APIs and existing shared helpers.

**Right.** Move shared code to a package both depend on (@lexical/utils, @lexical/clipboard, @lexical/code-core, lexical) and re-export for compatibility; use $getSiblingCaret/$getChildCaret, $extendCaretToRange and the CaretRange methods instead of hand-written walks.

**Seen in** 9 incidents:

<details>
<summary>9 pull requests and issues</summary>

[#8468](https://github.com/meta/lexical/pull/8468), [#8490](https://github.com/meta/lexical/pull/8490), [#8497](https://github.com/meta/lexical/pull/8497), [#8663](https://github.com/meta/lexical/pull/8663), [#8669](https://github.com/meta/lexical/pull/8669), [#8751](https://github.com/meta/lexical/pull/8751), [#8753](https://github.com/meta/lexical/pull/8753), [#8758](https://github.com/meta/lexical/pull/8758), [#9164](https://github.com/meta/lexical/pull/9164).

</details>

## P11: Listener or observer registered without cleanup

**Mistake.** register*Listener calls, node transforms, DOM listeners or MutationObservers are registered without returning cleanup, in effects without deps or from inside another listener on every update, with mismatched removeEventListener options or observers never disconnected, so they stack up, loop or leave state and DOM behind after unmount.

**Right.** Register once per editor and return the unregister function (mergeRegister) from useEffect with [editor] deps or from an extension's register; use registerRootListener/registerEventListener for DOM listeners, pass identical options, and disconnect observers and remove created DOM in the same teardown.

**Seen in** 8 incidents:

<details>
<summary>9 pull requests and issues</summary>

[#8497](https://github.com/meta/lexical/pull/8497), [#8574](https://github.com/meta/lexical/pull/8574), [#8603](https://github.com/meta/lexical/pull/8603), [#8762](https://github.com/meta/lexical/pull/8762), [#8767](https://github.com/meta/lexical/pull/8767), [#9005](https://github.com/meta/lexical/pull/9005), [#9073](https://github.com/meta/lexical/issues/9073), [#9074](https://github.com/meta/lexical/pull/9074), [#9417](https://github.com/meta/lexical/pull/9417).

</details>

**Task:** `app/mention-card-word-count`.

## P15: Node transform writes unconditionally and never converges

**Mistake.** A node transform calls a setter, markDirty() or restructures nodes on every run even when nothing changes, or two transforms use different predicates and undo each other, so they re-trigger until Lexical throws the endless-transform error (#14), drops keystrokes or floods history and collab.

**Right.** Make transforms idempotent: compare before writing, markDirty a neighbour only when its result can change, give paired transforms one shared predicate so each output is the other's fixed point, and test convergence on edge inputs including adjacent text nodes.

**Seen in** 8 incidents:

<details>
<summary>11 pull requests and issues</summary>

[#8443](https://github.com/meta/lexical/issues/8443), [#8605](https://github.com/meta/lexical/issues/8605), [#8606](https://github.com/meta/lexical/pull/8606), [#9539](https://github.com/meta/lexical/pull/9539), [#9637](https://github.com/meta/lexical/issues/9637), [#9662](https://github.com/meta/lexical/pull/9662), [#9712](https://github.com/meta/lexical/pull/9712), [#9737](https://github.com/meta/lexical/issues/9737), [#9746](https://github.com/meta/lexical/issues/9746), [#9915](https://github.com/meta/lexical/pull/9915), [#10060](https://github.com/meta/lexical/pull/10060).

</details>

## P105: Change or test built on synthetic input, not real payloads

**Mistake.** An HTML import heuristic, test fixture or harness is built from a synthetic or hand-edited input (a made-up clipboard snippet, the wrong XML tag, a bare id instead of the URL the renderer passes, one header row, Y.Doc gc: false), so it validates the wrong behavior and regresses real sources such as Google Docs, Sheets or Safari.

**Right.** Reproduce with captured real payloads and production-shaped documents and config, run the existing paste fixtures and e2e paste tests before changing import rules, and never import attributes Lexical itself derives as authored state.

**Seen in** 8 incidents:

<details>
<summary>9 pull requests and issues</summary>

[#8750](https://github.com/meta/lexical/pull/8750), [#8765](https://github.com/meta/lexical/pull/8765), [#9054](https://github.com/meta/lexical/pull/9054), [#9114](https://github.com/meta/lexical/pull/9114), [#9623](https://github.com/meta/lexical/issues/9623), [#9691](https://github.com/meta/lexical/pull/9691), [#9750](https://github.com/meta/lexical/issues/9750), [#9922](https://github.com/meta/lexical/pull/9922), [#9948](https://github.com/meta/lexical/pull/9948).

</details>

## P110: Behavior-changing fix changeset lacks Verify paragraph

**Mistake.** Writes a `[fix]` changeset for a change in observable behavior or output without the `Verify:` paragraph saying what users should test.

**Right.** Add a `Verify:` paragraph to any non-breaking changeset that alters observable output or behavior (.changeset/README.md 'Behavior changes').

**Seen in** 8 incidents: [#9427](https://github.com/meta/lexical/pull/9427), [#9779](https://github.com/meta/lexical/pull/9779), [#9794](https://github.com/meta/lexical/pull/9794), [#9808](https://github.com/meta/lexical/pull/9808), [#9810](https://github.com/meta/lexical/pull/9810), [#9847](https://github.com/meta/lexical/pull/9847), [#9863](https://github.com/meta/lexical/pull/9863), [#9896](https://github.com/meta/lexical/pull/9896).

## P135: Build or publish change breaks an artifact nothing tests

**Mistake.** A change passes source tests but breaks a built or published artifact: minification-sensitive invariants, comments leaking into dev bundles, misplaced @__PURE__ annotations, website/playground config, .d.ts imports resolving to any, examples depending on monorepo links.

**Right.** Verify the built output with the consumer it serves (website build, consumer bundler scan, nodenext resolution, standalone example install) whenever touching build config.

**Seen in** 8 incidents:

<details>
<summary>9 pull requests and issues</summary>

[#8355](https://github.com/meta/lexical/pull/8355), [#8565](https://github.com/meta/lexical/pull/8565), [#8655](https://github.com/meta/lexical/pull/8655), [#8785](https://github.com/meta/lexical/issues/8785), [#8786](https://github.com/meta/lexical/pull/8786), [#8861](https://github.com/meta/lexical/pull/8861), [#9127](https://github.com/meta/lexical/pull/9127), [#9249](https://github.com/meta/lexical/pull/9249), [#9975](https://github.com/meta/lexical/pull/9975).

</details>

## P185: Docs and pending changesets not updated with a behavior change

**Mistake.** Changes behavior or required options and leaves docs, README snippets, comments, pending changesets or DECISIONS rows describing the old behavior, or adds a second contradictory changeset.

**Right.** Search packages/lexical-website/docs, READMEs, JSDoc, comments and .changeset/ for the changed symbol in the same change; edit the pending entry instead of adding another.

**Seen in** 8 incidents: [#9209](https://github.com/meta/lexical/pull/9209), [#9228](https://github.com/meta/lexical/pull/9228), [#9461](https://github.com/meta/lexical/pull/9461), [#9730](https://github.com/meta/lexical/pull/9730), [#9777](https://github.com/meta/lexical/pull/9777), [#9884](https://github.com/meta/lexical/pull/9884), [#9904](https://github.com/meta/lexical/pull/9904), [#9925](https://github.com/meta/lexical/pull/9925).

## P223: State reset only on the success path

**Mistake.** Bookkeeping set for an update, hold, bootstrap or undo (_lastNotifiedSelection, deferred callbacks, the queue pump, Yjs Item.keep, transient flags) is cleared on the main path only, so dropped, failed, no-op, dispose or clear paths leave it stale, commit a failed update later or keep items from garbage collection.

**Right.** Save state at the start and restore or release it on every exit path (error, no-op drop, dispose, rebuild), ideally in finally; roll back before onError; test each path.

**Seen in** 8 incidents:

<details>
<summary>9 pull requests and issues</summary>

[#8356](https://github.com/meta/lexical/pull/8356), [#9327](https://github.com/meta/lexical/issues/9327), [#9328](https://github.com/meta/lexical/pull/9328), [#9509](https://github.com/meta/lexical/pull/9509), [#9614](https://github.com/meta/lexical/pull/9614), [#9679](https://github.com/meta/lexical/pull/9679), [#9777](https://github.com/meta/lexical/pull/9777), [#9791](https://github.com/meta/lexical/pull/9791), [#9861](https://github.com/meta/lexical/pull/9861).

</details>

## P225: Write ownership guessed from Yjs clock order or position

**Mistake.** The binding decides which client or write an item, run end or restore belongs to by scanning a client's structs in clock order, by proximity, or by position, so it picks another write's item (or one in another shared type) and formats spread, concurrent removals come back, or items are mislinked.

**Right.** Bound scans to the write's own structs and its own parent shared type (end.parent === this.parent), own only keys the write itself opened, end restated runs with an item the restating client owns, and record provenance explicitly instead of inferring it.

**Seen in** 8 incidents: [#9505](https://github.com/meta/lexical/pull/9505), [#9562](https://github.com/meta/lexical/pull/9562), [#9578](https://github.com/meta/lexical/pull/9578), [#9633](https://github.com/meta/lexical/pull/9633), [#9649](https://github.com/meta/lexical/pull/9649), [#9679](https://github.com/meta/lexical/pull/9679), [#9687](https://github.com/meta/lexical/pull/9687), [#9694](https://github.com/meta/lexical/issues/9694).

## P111: Shared primitive changed for one caller breaks others

**Mistake.** To fix one path, code changes a primitive other paths also use: a transformer's regExpStart changed for Markdown import also drives typing shortcuts and normalizeMarkdown, or key-specific behavior placed in CodeNode.insertNewAfter or $removeTextFromCaretRange also changes paste and insertText.

**Right.** Leave the shared primitive alone and put caller-specific rules where only that caller runs (handleImportAfterStartMatch or an import-only regex, the key command listener, a PASTE_TAG check); find every caller and add a test per caller.

**Seen in** 7 incidents: [#8360](https://github.com/meta/lexical/pull/8360), [#8884](https://github.com/meta/lexical/pull/8884), [#9431](https://github.com/meta/lexical/pull/9431), [#9446](https://github.com/meta/lexical/pull/9446), [#9448](https://github.com/meta/lexical/pull/9448), [#9487](https://github.com/meta/lexical/pull/9487), [#9913](https://github.com/meta/lexical/pull/9913).

## P113: NodeSelection and decorator-only blocks not handled

**Mistake.** Keyboard, delete, copy, typing or deselect logic handles only RangeSelection: NodeSelection falls through to the browser (caret jumps to top, Cmd+Arrow navigates history), decorator-only blocks make selectEnd() throw, NodeSelection order is taken as document order, and setSelected(false) wipes a RangeSelection.

**Right.** For every feature that touches selection, cover RangeSelection, NodeSelection, block cursor and decorator-only blocks: convert a contiguous NodeSelection to a RangeSelection at the document-ordered edge, sort NodeSelection nodes by document order, guard decorator-only elements, and make deselect a no-op when the node is not part of the current selection.

**Seen in** 7 incidents: [#8558](https://github.com/meta/lexical/pull/8558), [#8604](https://github.com/meta/lexical/pull/8604), [#8712](https://github.com/meta/lexical/issues/8712), [#9026](https://github.com/meta/lexical/pull/9026), [#9067](https://github.com/meta/lexical/pull/9067), [#9282](https://github.com/meta/lexical/issues/9282), [#9845](https://github.com/meta/lexical/pull/9845).

## P138: Lower-level package special-cases a higher-level feature

**Mistake.** A fix makes core or a lower-level package import or special-case a feature package or framework (@lexical/link checking @lexical/code, @lexical/extension depending on @lexical/rich-text, React JSX types in a framework-agnostic package, __type === 'table' or a plugin class name in core), creating cycles, TS2307 for non-React apps, or coupling.

**Right.** Keep plugin behavior in the plugin (command handlers, registerRootListener, $isTableNode), put shared helpers in lexical or @lexical/utils, invert the dependency with a configurable predicate or tags, and use generic types (DecoratorNode<unknown>) in framework-agnostic packages.

**Seen in** 7 incidents: [#8030](https://github.com/meta/lexical/pull/8030), [#8036](https://github.com/meta/lexical/pull/8036), [#8065](https://github.com/meta/lexical/pull/8065), [#8122](https://github.com/meta/lexical/pull/8122), [#8325](https://github.com/meta/lexical/issues/8325), [#8328](https://github.com/meta/lexical/pull/8328), [#8908](https://github.com/meta/lexical/pull/8908), [#9103](https://github.com/meta/lexical/pull/9103).

## P140: New tests use the legacy test harness

**Mistake.** New unit tests use initializeUnitTest, createHeadlessEditor or createEditor boilerplate with async wrappers instead of the suite's buildEditorFromExtensions, so extension transforms do not run and onError does not throw.

**Right.** Build test editors with `buildEditorFromExtensions` (`using editor = ...` in unit tests, onTestFinished(dispose) in browser tests) and use synchronous `{discrete: true}` updates.

**Seen in** 7 incidents: [#8435](https://github.com/meta/lexical/pull/8435), [#8453](https://github.com/meta/lexical/pull/8453), [#8833](https://github.com/meta/lexical/pull/8833), [#9049](https://github.com/meta/lexical/pull/9049), [#9055](https://github.com/meta/lexical/pull/9055), [#9114](https://github.com/meta/lexical/pull/9114), [#9162](https://github.com/meta/lexical/pull/9162).

## P228: Matching by position or text instead of identity

**Mistake.** The binding matches children, line markers, moved blocks or composed nodes by position, kind, size or first text occurrence, so moves re-create siblings, markers go to the wrong line, or a collaborator's text is taken for the local node.

**Right.** Match by identity: Lexical's recorded moves (EditorState#_movedNodes), the line a marker ends, the composed character's item, a keyed diff (LIS) for moves, and block ids where available.

**Seen in** 7 incidents: [#9348](https://github.com/meta/lexical/issues/9348), [#9502](https://github.com/meta/lexical/pull/9502), [#9555](https://github.com/meta/lexical/pull/9555), [#9699](https://github.com/meta/lexical/issues/9699), [#9860](https://github.com/meta/lexical/pull/9860), [#9889](https://github.com/meta/lexical/pull/9889), [#9924](https://github.com/meta/lexical/pull/9924).

## P09: Nested editor.update or read inside an update or command handler

**Mistake.** Code already running inside an update (command handler, node transform, update or read callback) calls editor.update(), editor.read() or getEditorState().read(), so the nested update is queued after the outer one or force-commits, and the handler's result arrives late, folds into one commit, loses selection or throws read-only/#191 errors.

**Right.** Inside a command handler or transform, call $ functions and node methods directly and mutate inline; run work that must commit separately after the callback returns (onUpdate, $onUpdate). dispatchCommand needs no wrapping update.

**Seen in** 6 incidents: [#8532](https://github.com/meta/lexical/pull/8532), [#8780](https://github.com/meta/lexical/pull/8780), [#8826](https://github.com/meta/lexical/pull/8826), [#9106](https://github.com/meta/lexical/pull/9106), [#9785](https://github.com/meta/lexical/pull/9785), [#9864](https://github.com/meta/lexical/pull/9864).

**Task:** `app/ctrl-enter-new-paragraph`.

## P37: Update or dispatch started inside a read or commit

**Mistake.** Code starts a mutating update, discrete update or mutating dispatchCommand while a read, commit or another update's notification is on the stack (dispatch inside editor.read, {discrete:true} in a mutation listener, CAN_UNDO_COMMAND from UndoManager callbacks), or assumes a nested update runs synchronously, so work is dropped, reordered or overwritten.

**Right.** Never mutate inside editor.read or a commit-phase listener: dispatch after the read, use a plain editor.update from listeners ($onUpdate needs an active update), treat nested updates as queued, or use a node transform.

**Seen in** 6 incidents: [#8254](https://github.com/meta/lexical/pull/8254), [#8359](https://github.com/meta/lexical/issues/8359), [#8863](https://github.com/meta/lexical/pull/8863), [#9784](https://github.com/meta/lexical/pull/9784), [#9799](https://github.com/meta/lexical/issues/9799), [#9941](https://github.com/meta/lexical/pull/9941).

## P43: Command priority picked by habit, not the lowest that works

**Mistake.** Handlers are registered at COMMAND_PRIORITY_HIGH or LOW by habit. They then run ahead of nested UI such as typeahead menus, leave no room for overrides, or tie with another extension's handler so registration order decides.

**Right.** Use the lowest priority that still runs before the handler you need to precede (COMMAND_PRIORITY_BEFORE_EDITOR to preempt core handlers, below menu handlers for outer Escape), and declare extension dependencies when order matters.

**Seen in** 6 incidents: [#8076](https://github.com/meta/lexical/pull/8076), [#8140](https://github.com/meta/lexical/pull/8140), [#8574](https://github.com/meta/lexical/pull/8574), [#8676](https://github.com/meta/lexical/pull/8676), [#9039](https://github.com/meta/lexical/pull/9039), [#9172](https://github.com/meta/lexical/pull/9172).

## P133: Flow stubs use syntax www Flow rejects

**Mistake.** Adds or regenerates .js.flow declarations with legacy or unsupported Flow syntax (`T: Bound`, `+`/`-` variance, mixed, $ReadOnly, `this` in parameters, lib types www lacks), so the www sync fails flow-check.

**Right.** Write stubs in modern syntax (`T extends X`, readonly, unknown, built-in DOM types), and run pnpm run flow before pushing.

**Seen in** 6 incidents: [#8252](https://github.com/meta/lexical/issues/8252), [#8315](https://github.com/meta/lexical/pull/8315), [#8353](https://github.com/meta/lexical/pull/8353), [#8742](https://github.com/meta/lexical/pull/8742), [#8763](https://github.com/meta/lexical/pull/8763), [#9258](https://github.com/meta/lexical/pull/9258).

## P146: Unbounded spread or recursion on document-sized input

**Mistake.** Code spreads content-sized arrays into calls (node.append(...nodes), push(...nodes)), recurses per link, walks possibly cyclic mappings or decodes without a length bound, so large or malformed documents throw RangeError or overflow the stack.

**Right.** Use the chunked $appendAll helper or a loop instead of argument spread; iterate instead of recursing; guard walks against cycles; bound decode loops by byte length; test sizes past 131,072 units.

**Seen in** 6 incidents: [#9513](https://github.com/meta/lexical/issues/9513), [#9818](https://github.com/meta/lexical/pull/9818), [#9880](https://github.com/meta/lexical/pull/9880), [#9911](https://github.com/meta/lexical/pull/9911), [#9924](https://github.com/meta/lexical/pull/9924), [#9957](https://github.com/meta/lexical/pull/9957).

**Task:** `repo/markdown-code-line-breaks`.

## P184: Related fixes split into many small PRs

**Mistake.** Files one PR per defect, often several touching the same function, or keeps opening new PRs before earlier ones are reviewed, which doubles review and causes conflicts.

**Right.** Fold closely related fixes to the same code into one PR, keep few open PRs at a time (the maintainer asked for at most 5), and wait for review before submitting more.

**Seen in** 6 incidents: [#8836](https://github.com/meta/lexical/pull/8836), [#8899](https://github.com/meta/lexical/pull/8899), [#9007](https://github.com/meta/lexical/pull/9007), [#9027](https://github.com/meta/lexical/pull/9027), [#9080](https://github.com/meta/lexical/pull/9080), [#9361](https://github.com/meta/lexical/pull/9361).

## P12: Command handler claims events it did not handle

**Mistake.** A command handler returns true or calls preventDefault for events it did nothing with (no matching node, selection outside its table, empty menu, modified keys, mixed pastes), often at high priority, so it swallows the key and Lexical's or another handler's default behavior.

**Right.** Check that the payload and selection belong to this handler and that there is something to do before preventDefault; return true only after acting, otherwise return false so propagation continues.

**Seen in** 5 incidents: [#8257](https://github.com/meta/lexical/issues/8257), [#8992](https://github.com/meta/lexical/pull/8992), [#9017](https://github.com/meta/lexical/pull/9017), [#9022](https://github.com/meta/lexical/pull/9022), [#9281](https://github.com/meta/lexical/issues/9281), [#9285](https://github.com/meta/lexical/pull/9285), [#9708](https://github.com/meta/lexical/pull/9708).

**Task:** `app/tab-accepts-suggestion`.

## P14: RangeSelection reduced to its anchor or assumed forward

**Mistake.** Code reads only selection.anchor (block type, guards, spacing, caret sync), or uses selection.getNodes() without anchor/focus offsets, or compares offsets from different nodes, so range and backward selections, partial text, and multi-line selections are handled wrongly. Related form: Selection direction assumed (anchor treated as start).

**Right.** Treat a RangeSelection as two points: order them with isBackward(); getStartEndPoints() is anchor, focus. Check both points in guards, update anchor and focus together (setTextNodeRange or $setSelection of a new selection), and slice partial text nodes with offsets ($sliceSelectedTextNodeContent(selection, node, 'clone')) instead of exporting whole nodes.

**Seen in** 5 incidents: [#8067](https://github.com/meta/lexical/issues/8067), [#8261](https://github.com/meta/lexical/pull/8261), [#8883](https://github.com/meta/lexical/pull/8883), [#9590](https://github.com/meta/lexical/pull/9590), [#9752](https://github.com/meta/lexical/pull/9752).

**Task:** `app/quote-toggle-selection`.

## P17: Custom node isInline does not match its rendering

**Mistake.** Custom element or decorator nodes return isInline/canBeEmpty values that contradict what they render or how they split (a block card left with DecoratorNode's default isInline() true, empty inline elements, isInline flipped without an insertNewAfter that splits), so Lexical wraps blocks in paragraphs and caret, Enter, deletion and $insertNodes misbehave.

**Right.** Return false from isInline() for nodes that render blocks (or use DecoratorBlockNode); isInline() implies !canBeEmpty(); inline elements implement insertNewAfter to split themselves as LinkNode does; repair old documents with a transform.

**Seen in** 5 incidents: [#8204](https://github.com/meta/lexical/pull/8204), [#8205](https://github.com/meta/lexical/issues/8205), [#8228](https://github.com/meta/lexical/pull/8228), [#9454](https://github.com/meta/lexical/issues/9454), [#9461](https://github.com/meta/lexical/pull/9461), [#9590](https://github.com/meta/lexical/pull/9590).

## P27: Pointer gesture lifecycle not handled (release, drag, cancel)

**Mistake.** Click/tap handlers act on the click alone: they ignore where mousedown started, treat a drag released elsewhere as a click, record state at pointerdown but never reset it on pointercancel, bypass existing pointerType guards, or apply touch dedup to mouse clicks. Related form: Press/drag state released by a listener that misses the release.

**Right.** Record the mousedown/pointerdown target and pointerType, act only when press and release hit the same element, skip when the gesture produced a non-collapsed RangeSelection, and reset gesture state on pointerup, pointercancel and lostpointercapture.

**Seen in** 5 incidents: [#8827](https://github.com/meta/lexical/pull/8827), [#9102](https://github.com/meta/lexical/pull/9102), [#9115](https://github.com/meta/lexical/issues/9115), [#9422](https://github.com/meta/lexical/pull/9422), [#9429](https://github.com/meta/lexical/pull/9429).

## P31: Listener schedules follow-up updates instead of a transform

**Mistake.** Normalization or derived-state syncing lives in an update or mutation listener (or a per-render effect) that calls editor.update/setEditorState on every commit without a converging guard or skipping its own tag, causing cascades, extra undo entries and update-recursion loops.

**Right.** Normalize with registerNodeTransform inside the same update; if a listener must write, check for real work first, tag its own updates and return early on that tag.

**Seen in** 5 incidents: [#8623](https://github.com/meta/lexical/issues/8623), [#8716](https://github.com/meta/lexical/pull/8716), [#9091](https://github.com/meta/lexical/pull/9091), [#9171](https://github.com/meta/lexical/pull/9171), [#9785](https://github.com/meta/lexical/pull/9785).

## P52: Initial content seeded by every collab client

**Mistake.** Each client writes its own initial content into a shared document (shouldBootstrap on every client, per-user template, binding started before $initialEditorState, empty-root recovery on mount), so content is duplicated or wiped.

**Right.** Seed once (server-side seedYState, or shouldBootstrap for one client), start the binding after InitialStateExtension, and only fire recovery for genuine clears; test StrictMode and two clients opening at once.

**Seen in** 5 incidents: [#8646](https://github.com/meta/lexical/pull/8646), [#9107](https://github.com/meta/lexical/pull/9107), [#9508](https://github.com/meta/lexical/pull/9508), [#9546](https://github.com/meta/lexical/pull/9546), [#9559](https://github.com/meta/lexical/pull/9559).

## P53: Node accessor skips getLatest or getWritable

**Mistake.** Node getters read this.__field directly, and setters write this.__field after calling getWritable() or compare against this.__field, so a stale reference reads an old version or mutates a frozen node.

**Right.** Getters read this.getLatest().__field; setters do const self = this.getWritable(); self.__field = v; return self. withField in $config covers clone and JSON, not these accessors.

**Seen in** 5 incidents: [#8235](https://github.com/meta/lexical/pull/8235), [#8241](https://github.com/meta/lexical/pull/8241), [#8545](https://github.com/meta/lexical/pull/8545), [#9080](https://github.com/meta/lexical/pull/9080), [#9162](https://github.com/meta/lexical/pull/9162).

## P106: Browser test verified in one engine only

**Mistake.** A browser or e2e test or claim is checked in Chromium only, then fails in Firefox/WebKit (sub-pixel caret, ClipboardEvent clipboardData, shift-click range) or the author skips an engine instead of fixing the behavior.

**Right.** Run `VITEST_BROWSER=chromium,firefox,webkit pnpm run test-browser` and the e2e spec in all three engines before claiming results; assert engine-independent properties; never skip an engine to pass.

**Seen in** 5 incidents: [#8684](https://github.com/meta/lexical/pull/8684), [#9284](https://github.com/meta/lexical/pull/9284), [#9337](https://github.com/meta/lexical/pull/9337), [#9422](https://github.com/meta/lexical/pull/9422), [#9954](https://github.com/meta/lexical/pull/9954).

## P109: Branch update silently drops main's or reviewed changes

**Mistake.** Updates a branch with checkout --ours, copies files over main, restacks on a stale base or merges without re-running checks, so upstream fixes or already-reviewed changes are reverted.

**Right.** Merge or rebase onto current main, resolve conflicts hunk by hunk, diff the result against main and the last accepted revision for reverted lines, and run ci-check and the tests after every merge.

**Seen in** 5 incidents: [#8519](https://github.com/meta/lexical/pull/8519), [#9528](https://github.com/meta/lexical/pull/9528), [#9889](https://github.com/meta/lexical/pull/9889), [#9968](https://github.com/meta/lexical/pull/9968), [#9977](https://github.com/meta/lexical/pull/9977).

## P115: Test asserts before updates commit or peers settle

**Mistake.** The test batches separate updates into one (so getWritable returns the same node), asserts the DOM before a non-discrete update reconciles, dispatches events without letting the microtask commit, or asserts divergence before peers converge.

**Right.** Use `{discrete: true}` or separate committed updates, read with editor.read() (force-commit) or await flush before asserting, and sync all updates, deletes too, before comparing peers.

**Seen in** 5 incidents: [#8235](https://github.com/meta/lexical/pull/8235), [#8390](https://github.com/meta/lexical/pull/8390), [#9418](https://github.com/meta/lexical/pull/9418), [#9785](https://github.com/meta/lexical/pull/9785), [#9917](https://github.com/meta/lexical/pull/9917).

## P117: Point offset semantics confused (element vs text)

**Mistake.** Code treats an element point's offset (a child index) as a text offset or a character count as a child index, reads offset 0 on any node as the start of the block, or counts offsets without non-text leaves or line breaks, so selections land in the wrong place or throw IndexSizeError.

**Right.** Check point.type: element offsets compare with getChildrenSize() and text offsets with getTextContentSize(); use $isAtStartOfNode/$isAtEndOfNode, carets and $normalizeCaret instead of raw offset comparisons, and count non-text leaves as one unit.

**Seen in** 5 incidents: [#8312](https://github.com/meta/lexical/pull/8312), [#8393](https://github.com/meta/lexical/pull/8393), [#8943](https://github.com/meta/lexical/issues/8943), [#9293](https://github.com/meta/lexical/issues/9293), [#9295](https://github.com/meta/lexical/pull/9295), [#9540](https://github.com/meta/lexical/pull/9540).

## P118: Optional or heavy code imported eagerly into a package entry

**Mistake.** Dev-only tooling, opt-in extensions, large dictionaries, a whole highlighter or an optional package (imported for a type guard) is statically imported from a package's main entry or barrel, so every consumer pays for it.

**Right.** Put opt-in features with heavy dependencies in their own subpath entry from the start, gate dev-only code behind __DEV__, load large data with dynamic import(), and check ancestry structurally instead of importing an optional package for a guard.

**Seen in** 5 incidents: [#8515](https://github.com/meta/lexical/issues/8515), [#8574](https://github.com/meta/lexical/pull/8574), [#9153](https://github.com/meta/lexical/issues/9153), [#9474](https://github.com/meta/lexical/pull/9474), [#9484](https://github.com/meta/lexical/pull/9484).

## P119: Screen-reader live-region announcements wrong

**Mistake.** Announcements are inserted with their own live region, overwrite another announcer in a single-message region, fire before async results settle, repeat on every typing pause, or report a destroyed-and-recreated node as removed.

**Right.** Announce through the persistent AriaLiveRegionExtension, compose one message per update, skip collab/historic tags, wait for loading to finish, and ignore replace-in-place node churn.

**Seen in** 5 incidents: [#8929](https://github.com/meta/lexical/pull/8929), [#9070](https://github.com/meta/lexical/pull/9070), [#9246](https://github.com/meta/lexical/pull/9246), [#9822](https://github.com/meta/lexical/pull/9822), [#9899](https://github.com/meta/lexical/pull/9899).

## P121: Extension config has optional fields or no mergeConfig

**Mistake.** Extension config types declare optional or undefined-able properties with fallbacks inside functions, hardcode defaults elsewhere, or leave array and nested fields to the default shallow merge so one dependent's config overwrites another's.

**Right.** Make every config key required in the type with its default in the extension's config (overrides are partial), express behavior options as functions with defaults (such as getWindow), and define mergeConfig for array or nested fields.

**Seen in** 5 incidents: [#8191](https://github.com/meta/lexical/pull/8191), [#8378](https://github.com/meta/lexical/pull/8378), [#8454](https://github.com/meta/lexical/pull/8454), [#8603](https://github.com/meta/lexical/pull/8603), [#9360](https://github.com/meta/lexical/pull/9360).

## P134: Generated files hand-edited instead of running the generator

**Mistake.** Contributors hand-edit the generated tsconfig or the script-maintained package.json and tsconfig entries for a new entry point, instead of changing the source or running pnpm run update-packages, so edits get overwritten or the build and core tests fail.

**Right.** Change the source or the generator (deterministically) and run pnpm run update-packages, committing what it generates.

**Seen in** 5 incidents: [#8196](https://github.com/meta/lexical/pull/8196), [#8281](https://github.com/meta/lexical/pull/8281), [#9482](https://github.com/meta/lexical/pull/9482), [#9766](https://github.com/meta/lexical/pull/9766), [#9785](https://github.com/meta/lexical/pull/9785).

## P139: Lexical private internals accessed from outside

**Mistake.** Code reaches into underscore internals from outside their owner (node.__key, editorState._nodeMap, editor._nodes, event._lexicalHandled, nulling __key and calling static clone() to copy a node, hand-assigning a parent class's private fields), which breaks when core changes.

**Right.** Use the public API: getKey(), $getNodeByKey, $isXNode guards, getTextContent(), $copyNode/$cloneWithProperties, the parent constructor with its real arguments, an @internal export such as stopLexicalPropagation, and update-listener dirty info and tags.

**Seen in** 5 incidents: [#8049](https://github.com/meta/lexical/pull/8049), [#8314](https://github.com/meta/lexical/pull/8314), [#8549](https://github.com/meta/lexical/pull/8549), [#9109](https://github.com/meta/lexical/pull/9109), [#10012](https://github.com/meta/lexical/pull/10012).

## P154: Changeset breaks the entry format rules

**Mistake.** Writes a changeset whose first line is a long paragraph, includes the PR number, uses `Detect:` on a non-breaking entry, uses `[fix]` for a purely preventive change, or is written for maintainers with internal names.

**Right.** First line `[category] one-line summary`, no PR number, `Verify:` for compatible behavior changes, `[chore]` for preventive edits, user-facing language (.changeset/README.md).

**Seen in** 5 incidents: [#9601](https://github.com/meta/lexical/pull/9601), [#9792](https://github.com/meta/lexical/pull/9792), [#9883](https://github.com/meta/lexical/pull/9883), [#9896](https://github.com/meta/lexical/pull/9896), [#10033](https://github.com/meta/lexical/pull/10033).

## P160: DECISIONS.md row or Limits entry missing or colliding

**Mistake.** Accepts a new contract or limit in @lexical/y (test.fails cells, lost text, shipped replay) without the DECISIONS.md row and y.md Limits entry the package AGENTS.md requires, or reuses a decision id already taken on main after a rebase.

**Right.** Follow packages/lexical-y AGENTS.md: add a DECISIONS.md row (next free id after rebasing on main) and a y.md Limits entry for every accepted limit or contract change in the same PR.

**Seen in** 5 incidents: [#9611](https://github.com/meta/lexical/pull/9611), [#9768](https://github.com/meta/lexical/pull/9768), [#9771](https://github.com/meta/lexical/pull/9771), [#9835](https://github.com/meta/lexical/pull/9835), [#9853](https://github.com/meta/lexical/pull/9853).

## P181: Symptom patched instead of the root cause

**Mistake.** The fix works around the visible symptom (an error boundary around a crashing renderer, an Escape handler, a 1px threshold, a wrapper, re-created nodes) instead of fixing the operation that produces the wrong state, and is sometimes resubmitted after rejection.

**Right.** Find where the wrong state is produced and fix it there with the smallest change; check for existing boundaries; discuss the approach on the issue and escalate instead of resubmitting a rejected approach.

**Seen in** 5 incidents: [#8250](https://github.com/meta/lexical/pull/8250), [#8278](https://github.com/meta/lexical/pull/8278), [#9088](https://github.com/meta/lexical/pull/9088), [#9187](https://github.com/meta/lexical/pull/9187), [#9350](https://github.com/meta/lexical/pull/9350).

## P183: CI lane silently skips what it claims to check

**Mistake.** A workflow condition, input comparison, tsconfig exclude or missing trigger means a CI job (type-check, prod build, extended suite, benchmarks, Flow) runs nothing or the wrong thing while reporting green.

**Right.** Compare inputs to the values callers pass ('true'), avoid hard-coded repo slugs, give every TS file a checked tsconfig, type-check benchmarks, run extended tests on dependency PRs, and propagate script failures to the exit code.

**Seen in** 5 incidents: [#8370](https://github.com/meta/lexical/issues/8370), [#8371](https://github.com/meta/lexical/pull/8371), [#8445](https://github.com/meta/lexical/pull/8445), [#9194](https://github.com/meta/lexical/pull/9194), [#9497](https://github.com/meta/lexical/pull/9497), [#10028](https://github.com/meta/lexical/issues/10028).

## P189: Copyable docs recipe not run against edge cases

**Mistake.** Publishes a copy-paste recipe (server-side edits, reseeding a room, migration, CSS) that was never run against the obvious edge cases: tab nodes, link boundaries, a collaborator deleting the block, writes after the read, margins.

**Right.** Turn each recipe into a test (headless editor or browser test) covering deleted/changed targets, special nodes (TabNode, LinkNode) and concurrent writes, and use the APIs that already handle them ($insertNodes, canInsertTextBefore/After, re-resolving keys inside update).

**Seen in** 5 incidents: [#9531](https://github.com/meta/lexical/pull/9531), [#9545](https://github.com/meta/lexical/pull/9545), [#9831](https://github.com/meta/lexical/pull/9831), [#9894](https://github.com/meta/lexical/pull/9894), [#10011](https://github.com/meta/lexical/pull/10011).

## P192: Known-failure allowance too broad

**Mistake.** A test.fails pin, an ignore list or a fuzz filter covers more than the documented failure (whole body, all seeds, whole warning, every loss signature, stale baselines), so new regressions count as the expected failure.

**Right.** Pin only the failing assertion or seed in test.fails with its issue; run passing seeds as plain tests; filter per problem; re-measure known-failure ceilings on current main.

**Seen in** 5 incidents: [#9449](https://github.com/meta/lexical/pull/9449), [#9569](https://github.com/meta/lexical/pull/9569), [#9631](https://github.com/meta/lexical/pull/9631), [#9727](https://github.com/meta/lexical/pull/9727), [#9844](https://github.com/meta/lexical/pull/9844).

## P224: Reconciler fast path or cache diverges from the model

**Mistake.** Reconciler caches and fast paths (cached root text, per-instance text sizes, module-level accumulators, prev/next key assumptions, cross-parent DOM reuse) are not invalidated on every path: nodes dirtied without cloning, FULL_RECONCILE, recursion, moves across parents. getTextContent drifts or the reconciler throws.

**Right.** Gate fast paths on !treatAllNodesAsDirty, read previous sizes from the previous EditorState rather than mutable DOM caches, save/restore module state around recursion, dirty via getWritable, and fuzz cross-parent moves, undo and setEditorState.

**Seen in** 5 incidents: [#8096](https://github.com/meta/lexical/issues/8096), [#8564](https://github.com/meta/lexical/pull/8564), [#8569](https://github.com/meta/lexical/pull/8569), [#9273](https://github.com/meta/lexical/issues/9273), [#9277](https://github.com/meta/lexical/issues/9277), [#9283](https://github.com/meta/lexical/pull/9283).

## P226: Layout measured against wrong element or coordinates

**Mistake.** Positioning and hit testing use the wrong reference: event.pageY against getBoundingClientRect (viewport), so drops land a block low once scrolled; focusNode.parentElement (a whole paragraph in Firefox); a slot wrapper instead of the inner <br>; or zero-size rects.

**Right.** Compare clientY (scaled by calculateZoomLevel) with getBoundingClientRect, measure the selection range or the target element itself, resolve element points through getDOMSlot, and skip zero-size rects.

**Seen in** 5 incidents: [#8388](https://github.com/meta/lexical/pull/8388), [#9216](https://github.com/meta/lexical/pull/9216), [#9422](https://github.com/meta/lexical/pull/9422), [#9705](https://github.com/meta/lexical/pull/9705), [#9943](https://github.com/meta/lexical/issues/9943), [#9959](https://github.com/meta/lexical/pull/9959).

## P232: Trusting native line-boundary movement or soft-wrap geometry

**Mistake.** Line deletion and arrow navigation rely on Selection.modify("lineboundary"/"extend") or on caret rects at a soft wrap, which differ across engines around inline contenteditable=false nodes, <br> and block boundaries, and which mutate the user's native selection (X11 PRIMARY).

**Right.** Use native measurement only as a hint: clamp results against the model (stop at the preceding LineBreakNode, defer to deleteCharacter when focus crossed into another block, compare client rects to stay on one visual line), and compute deletions from the node tree without moving the native selection.

**Seen in** 5 incidents: [#8744](https://github.com/meta/lexical/pull/8744), [#8766](https://github.com/meta/lexical/issues/8766), [#9234](https://github.com/meta/lexical/issues/9234), [#9294](https://github.com/meta/lexical/issues/9294), [#9393](https://github.com/meta/lexical/pull/9393).

## P13: React UI does not follow editor, root or editable changes

**Mistake.** React bindings and toolbars seed useState once, read editor.getRootElement() or isEditable() during render, pass editable only through initialConfig, or ignore editability entirely, so values are wrong on mount and after the editor, root or editable state changes, and read-only users can still edit through controls.

**Right.** Compute before subscribing and re-derive in the effect, subscribe with registerRootListener and useLexicalEditable/registerEditableListener, sync props with editor.setEditable() inside the composer, and disable controls when not editable.

**Seen in** 4 incidents: [#8920](https://github.com/meta/lexical/issues/8920), [#8921](https://github.com/meta/lexical/pull/8921), [#9012](https://github.com/meta/lexical/pull/9012), [#9024](https://github.com/meta/lexical/pull/9024), [#9033](https://github.com/meta/lexical/pull/9033).

## P35: Table code ignores merged cells

**Mistake.** Table helpers and custom resizers use a cell's child index in its row, or the starting column of a colSpan cell, where merged cells require grid coordinates, or write raw widths without clamping to cell chrome, so the wrong column changes.

**Right.** Use $computeTableMap / $computeTableCellRectBoundary and grid coordinates (the map's startColumn + cell.getColSpan() - 1 for a right edge), clamp widths to min/max including padding and border, and test with rowSpan/colSpan tables.

**Seen in** 4 incidents: [#8911](https://github.com/meta/lexical/pull/8911), [#9006](https://github.com/meta/lexical/pull/9006), [#9011](https://github.com/meta/lexical/pull/9011), [#9043](https://github.com/meta/lexical/pull/9043).

## P36: Keyboard shortcut ignores platform or layout

**Mistake.** Shortcut handlers accept metaKey || ctrlKey everywhere, gate on metaKey alone, match only event.key or only event.code, bind macOS editing keys, or listen for commands Lexical never dispatches for that key on Apple, breaking remapped layouts, Shift-modified keys and Option+digit; tests dispatch the command directly so they pass.

**Right.** Use isExactShortcutMatch (key first, code fallback for non-ASCII or Option-altered keys) and IS_APPLE, register for the command Lexical dispatches per platform, avoid platform editing keys, and test with real KeyboardEvents across layouts and modifiers.

**Seen in** 4 incidents: [#8147](https://github.com/meta/lexical/issues/8147), [#8155](https://github.com/meta/lexical/pull/8155), [#8255](https://github.com/meta/lexical/issues/8255), [#8260](https://github.com/meta/lexical/pull/8260), [#8779](https://github.com/meta/lexical/pull/8779), [#9068](https://github.com/meta/lexical/pull/9068).

## P38: Update tag applied to a whole pending batch

**Mistake.** Code adds HISTORY_MERGE_TAG or SKIP_DOM_SELECTION_TAG (via $addUpdateTag or the tag option) to an update that may batch with unrelated pending updates. Tags apply to the whole batch, so a real edit loses its undo step, onChange or DOM selection sync, and tags leak into a later commit.

**Right.** Only tag updates you own that commit alone (guard on _pendingEditorState === null; a discrete update still joins the batch); tag at the call site that knows the pass is bookkeeping; reset tags after every commit.

**Seen in** 4 incidents: [#8651](https://github.com/meta/lexical/pull/8651), [#9177](https://github.com/meta/lexical/pull/9177), [#9425](https://github.com/meta/lexical/pull/9425), [#10018](https://github.com/meta/lexical/pull/10018).

## P57: Per-update work that scales with the document

**Mistake.** Code serializes the whole editor state on every update, rebuilds a lookup table per call (quadratic exports), or writes DOM attributes on every list item each reconcile.

**Right.** Use dirty-node info and tags, compute lazily (for HMR, at dispose time), cache per committed state, and write DOM only when the value differs.

**Seen in** 4 incidents: [#8959](https://github.com/meta/lexical/pull/8959), [#9105](https://github.com/meta/lexical/pull/9105), [#9531](https://github.com/meta/lexical/pull/9531), [#9958](https://github.com/meta/lexical/pull/9958).

## P63: Programmatic edit replaces node or merges stale read

**Mistake.** Code that applies an edit (agent/AI edit recipes, $setBlocksType) replaces the block or applies the edit to the state it read and merges it, so under collab a collaborator's concurrent typing is displaced or the result is text nobody meant.

**Right.** Edit blocks in place; re-check the targets (path and text) on the current stored state, apply there with compare-and-set, and refuse/re-read on a miss.

**Seen in** 4 incidents: [#9531](https://github.com/meta/lexical/pull/9531), [#9545](https://github.com/meta/lexical/pull/9545), [#9688](https://github.com/meta/lexical/pull/9688), [#9938](https://github.com/meta/lexical/issues/9938).

## P114: Selection clamp added inside TextNode setters

**Mistake.** Asked to stop out-of-range selections after text shrinks (#9767), contributors clamp points inside setTextContent/spliceText (which splitText calls before reading the saved offsets) or also rewrite element points, breaking hashtag/autolink typing and 22+ existing tests.

**Right.** Leave public setters unchanged and repair out-of-range text points once at commit time, using point.set so caches reset; run pnpm run test-unit before pushing.

**Seen in** 4 incidents: [#9780](https://github.com/meta/lexical/pull/9780), [#9793](https://github.com/meta/lexical/pull/9793), [#9794](https://github.com/meta/lexical/pull/9794), [#9848](https://github.com/meta/lexical/pull/9848).

## P141: Edits scripts/error-codes/codes.json in a PR

**Mistake.** Commits changes to scripts/error-codes/codes.json, or lets builds assign new error codes in a PR, though only release extraction should update it.

**Right.** Revert codes.json to main before staging and never git add it; only extract-codes in the version bump assigns codes.

**Seen in** 4 incidents: [#8353](https://github.com/meta/lexical/pull/8353), [#8554](https://github.com/meta/lexical/pull/8554), [#8591](https://github.com/meta/lexical/pull/8591), [#9838](https://github.com/meta/lexical/pull/9838).

**Task:** `repo/empty-table-error`.

## P142: Module-scope statement defeats tree-shaking

**Mistake.** A module-scope statement (property read such as TextNode.prototype.x, bitwise constant, unannotated call, spread argument, post-class static assignment, factory calls run on every export) is kept by bundlers, pinning the module or a large feature into every bundle that imports the package.

**Right.** Keep module scope side-effect free: move work into a function declared @__NO_SIDE_EFFECTS__ and call it, use literal constants and literal arguments, declare static fields in the class, register optional serializers from the extension that contributes them.

**Seen in** 4 incidents: [#9120](https://github.com/meta/lexical/issues/9120), [#9121](https://github.com/meta/lexical/pull/9121), [#9777](https://github.com/meta/lexical/pull/9777), [#9887](https://github.com/meta/lexical/pull/9887), [#10003](https://github.com/meta/lexical/pull/10003).

**Task:** `repo/word-list-extra-class`.

## P143: E2E test waits on sleep or presence, not state

**Mistake.** Playwright tests use fixed sleeps, a bare `await page.locator(...)`, unawaited calls, or wait for an element to be present (or a flag that flips early) instead of the post-condition, so they flake.

**Right.** Wait on the exact post-condition: expect(locator).toBeVisible/toHaveAttribute('aria-selected'), assertHTML, a persisted-write signal; await every Playwright call.

**Seen in** 4 incidents: [#8112](https://github.com/meta/lexical/issues/8112), [#8521](https://github.com/meta/lexical/pull/8521), [#8595](https://github.com/meta/lexical/pull/8595), [#9895](https://github.com/meta/lexical/pull/9895).

## P144: Dependency or shared module inlined into the published bundle

**Mistake.** A declared runtime dependency (shiki, micromark util) is not on the build's external list, or a new entry imports shared code by relative path or puts a helper in packages/shared, so the published bundle carries its own copy (size, drift, two object identities).

**Right.** Add new third-party dependencies to the external list in scripts/build.mjs; import shared pieces through the package's public entry; put reusable runtime helpers in lexical and export them.

**Seen in** 4 incidents: [#8372](https://github.com/meta/lexical/pull/8372), [#8514](https://github.com/meta/lexical/pull/8514), [#9474](https://github.com/meta/lexical/pull/9474), [#10002](https://github.com/meta/lexical/pull/10002).

## P145: Wrong test environment pragma (node vs jsdom)

**Mistake.** A headless or state-only test file omits `// @vitest-environment node` (so it passes only because of jsdom quirks), puts the pragma above the copyright header, or uses node where the test needs a DOM.

**Right.** Per AGENTS.md: copyright header first, then `// @vitest-environment node` for state/headless tests; keep DOM-dependent tests in jsdom files.

**Seen in** 4 incidents: [#9776](https://github.com/meta/lexical/pull/9776), [#9850](https://github.com/meta/lexical/pull/9850), [#9909](https://github.com/meta/lexical/pull/9909), [#9981](https://github.com/meta/lexical/pull/9981).

## P147: Test harness swallows failures

**Mistake.** Test editors swallow errors in onError, warnings go to the default onWarn and surface as unhandled errors, unsupported environments return early (passing), or bad env input yields zero tests, so failures do not fail the run.

**Right.** Make test onError rethrow, give bindings an onWarn that asserts expected warnings, use test.skipIf, and validate numeric inputs so zero cases throw.

**Seen in** 4 incidents: [#8694](https://github.com/meta/lexical/pull/8694), [#9693](https://github.com/meta/lexical/pull/9693), [#9777](https://github.com/meta/lexical/pull/9777), [#9844](https://github.com/meta/lexical/pull/9844).

## P148: E2E locator not collab-iframe safe

**Mistake.** New playground e2e tests use page.locator(), which searches only the top page and times out in the collab modes where the editor runs inside an iframe.

**Right.** Use the frame-aware `locate(page, selector)` helper from the e2e utils.

**Seen in** 4 incidents: [#8889](https://github.com/meta/lexical/pull/8889), [#9411](https://github.com/meta/lexical/pull/9411), [#9967](https://github.com/meta/lexical/pull/9967), [#9969](https://github.com/meta/lexical/pull/9969).

## P150: Docs links or JSDoc break website build or 404

**Mistake.** Adds JSDoc or README links that break the Docusaurus/TypeDoc build (relative links to files outside the docs tree with onBrokenMarkdownLinks 'throw') or that 404 (TypeDoc sourceLinkTemplate without packages/, lexical.dev links left after a docs move).

**Right.** Link files outside the docs tree with absolute GitHub URLs, update or redirect links when moving pages, and run the website build plus a link check before merging.

**Seen in** 4 incidents: [#8606](https://github.com/meta/lexical/pull/8606), [#9204](https://github.com/meta/lexical/pull/9204), [#9906](https://github.com/meta/lexical/pull/9906), [#9935](https://github.com/meta/lexical/pull/9935).

## P151: Package dependency declared in the wrong place

**Mistake.** A dependency is added to the root package.json instead of the using package, left undeclared (works only through hoisting), or a peer is required in one package and optional in another, which breaks Yarn PnP or forces yjs on non-collab apps.

**Right.** Declare every import in the importing package's package.json; mark optional peers in peerDependenciesMeta consistently across every package that declares them.

**Seen in** 4 incidents: [#8063](https://github.com/meta/lexical/pull/8063), [#8366](https://github.com/meta/lexical/pull/8366), [#9384](https://github.com/meta/lexical/pull/9384), [#9931](https://github.com/meta/lexical/pull/9931).

## P152: Title omits packages the diff touches

**Mistake.** The `[package]` prefix names one package while the diff changes others (shipped behavior in lexical-list, lexical-react, lexical-website, core).

**Right.** List every directory under packages/ that the diff touches in the title prefix (AGENTS.md).

**Seen in** 4 incidents: [#9106](https://github.com/meta/lexical/pull/9106), [#9730](https://github.com/meta/lexical/pull/9730), [#9735](https://github.com/meta/lexical/pull/9735), [#9973](https://github.com/meta/lexical/pull/9973).

## P155: Lockfile not regenerated or violates policy

**Mistake.** package.json changes ship without a regenerated pnpm-lock.yaml, with a version that does not exist, with a lockfile copied from main, or with entries younger than minimumReleaseAge, so pnpm install --frozen-lockfile fails.

**Right.** Run pnpm install (honouring minimumReleaseAge) and commit the lockfile with every dependency change; merge main instead of copying its manifest.

**Seen in** 4 incidents: [#8566](https://github.com/meta/lexical/pull/8566), [#8908](https://github.com/meta/lexical/pull/8908), [#10000](https://github.com/meta/lexical/pull/10000), [#10063](https://github.com/meta/lexical/pull/10063).

## P156: Test exceeds the default 5 s timeout in CI

**Mistake.** Exhaustive sweeps, seeded randomized runs, huge inputs or a CPU-heavy project running alongside unit suites exceed vitest's 5 s timeout on CI.

**Right.** Give sweeps an explicit timeout (15-30 s), size inputs down, and sequence heavy projects with groupOrder.

**Seen in** 4 incidents: [#9749](https://github.com/meta/lexical/pull/9749), [#9757](https://github.com/meta/lexical/pull/9757), [#9883](https://github.com/meta/lexical/pull/9883), [#9988](https://github.com/meta/lexical/pull/9988).

## P187: Test expectation encodes the buggy behavior

**Mistake.** The author edits an existing expectation to match their change, or pins a known-wrong output or a bug-dependent count as the expected value.

**Right.** Treat existing expectations as intended behavior and narrow the fix; never pin known-wrong output (mark it as a known gap with test.fails and an issue).

**Seen in** 4 incidents: [#8944](https://github.com/meta/lexical/pull/8944), [#9460](https://github.com/meta/lexical/pull/9460), [#9642](https://github.com/meta/lexical/pull/9642), [#9983](https://github.com/meta/lexical/pull/9983).

## P188: Two-sided type predicate where only positive narrowing holds

**Mistake.** Writes `x is T` predicates (or relies on a negated guard) when a false result does not prove the value is not T, so TypeScript or Flow wrongly narrows the else branch.

**Right.** Use a branded/one-sided predicate (the `$isBlockContainer` brand pattern) or return boolean and narrow with the canonical `$isXNode` guard; never infer `!$isQuoteNode` from `!$isShortcutQuote`.

**Seen in** 4 incidents: [#8603](https://github.com/meta/lexical/pull/8603), [#9055](https://github.com/meta/lexical/pull/9055), [#9421](https://github.com/meta/lexical/pull/9421), [#9590](https://github.com/meta/lexical/pull/9590).

## P198: Test depends on wall clock, date, or noisy globals

**Mistake.** Tests rely on real time: today's date, the default captureTimeout, single-run wall-clock bounds, or a whole-worker heap delta, and fail on slow runners or a new month.

**Right.** Pin the clock (vi.setSystemTime), make undo grouping explicit, warm up and compare medians or count operations, measure retention with WeakRef after gc.

**Seen in** 4 incidents: [#9576](https://github.com/meta/lexical/pull/9576), [#9640](https://github.com/meta/lexical/pull/9640), [#9658](https://github.com/meta/lexical/issues/9658), [#10001](https://github.com/meta/lexical/pull/10001).

## P199: Dependabot grouping or coverage misconfigured

**Mistake.** dependabot.yml groups majors with minors, splits companion packages that must move together, or misses composite action directories.

**Right.** Group only minor/patch, give each toolchain major its own PR, group vitest+@vitest/*, rollup+@rollup/*, shiki+@shikijs/*, list .github/actions/* directories.

**Seen in** 4 incidents: [#8347](https://github.com/meta/lexical/pull/8347), [#8620](https://github.com/meta/lexical/pull/8620), [#9140](https://github.com/meta/lexical/pull/9140), [#9709](https://github.com/meta/lexical/pull/9709).

## P230: Collab selection restore maps to the wrong point

**Mistake.** After a remote change or re-read splits, shortens or rereads the node holding a selection, the binding re-resolves offsets into the replaced node, decides after clamping, or restores from relative positions or line offsets where they do not apply, so a range collapses, lands on the neighbouring node or grows over a peer's text.

**Right.** Capture caret-vs-range and node-relative positions before the read changes nodes, map points through the split, restore by offset only for lines re-read in place, and add mirror tests for forward/backward ranges and peer edits.

**Seen in** 4 incidents: [#9526](https://github.com/meta/lexical/issues/9526), [#9535](https://github.com/meta/lexical/pull/9535), [#9549](https://github.com/meta/lexical/pull/9549), [#9717](https://github.com/meta/lexical/issues/9717), [#9724](https://github.com/meta/lexical/pull/9724), [#9784](https://github.com/meta/lexical/pull/9784).

## P231: List code ignores nested-list wrapper items

**Mistake.** List code forgets that a nested list lives in the next sibling wrapper ListItemNode: split numbering is computed from a child index inflated by wrapper items, dragging leaves the sub-list behind, and DOM target resolution picks the wrapper.

**Right.** Compute numbering from getValue() (as $getNewListStart does), treat the following wrapper as part of its item when moving, and skip wrapper items ($isNestedListNode) when resolving targets.

**Seen in** 4 incidents: [#8913](https://github.com/meta/lexical/pull/8913), [#9021](https://github.com/meta/lexical/pull/9021), [#9705](https://github.com/meta/lexical/pull/9705), [#9812](https://github.com/meta/lexical/pull/9812).

## P233: Binding drops data the client does not know

**Mistake.** A client writes only the fields it knows and deletes or never syncs the rest (fields from newer app versions, unknown NodeState keys, root NodeState, fields on moved blocks), destroying data in mixed-version rollouts.

**Right.** Write/delete only names the client owns, copy unowned fields when rewriting a unit, treat 'no previous state' as all-new for unknown keys, and leave root NodeState untouched.

**Seen in** 4 incidents: [#9007](https://github.com/meta/lexical/pull/9007), [#9504](https://github.com/meta/lexical/pull/9504), [#9527](https://github.com/meta/lexical/pull/9527), [#9790](https://github.com/meta/lexical/pull/9790).

## P238: Offline capture storage races across tabs or timers

**Mistake.** Offline-edit storage does read/put/delete in separate IndexedDB transactions, leaves timers running across an epoch move, resolves flush() early, or rebuilds a capture from partially deleted rows, so two tabs duplicate or lose typed text.

**Right.** Do read-capture-delete in one readwrite transaction (or a per-key lock), hold the whole write queue during a move and make flush() wait for it, reset holds in finally, and prefer duplicating over losing text; drive races with deterministic fakes.

**Seen in** 4 incidents: [#9899](https://github.com/meta/lexical/pull/9899), [#9902](https://github.com/meta/lexical/pull/9902), [#9925](https://github.com/meta/lexical/pull/9925), [#10038](https://github.com/meta/lexical/pull/10038).

## P239: Queued write computed against a stale document view

**Mistake.** A batched or pending local update, permission snapshot or cached cursor is written using the document as it was before a remote change, undo or the write itself landed, so offsets shift, deleted run ends are relied on, or follow-up transactions refuse.

**Right.** Write queued updates against the binding's view without unread changes (isGoneIn(view, item) in Shown.ts, not raw item.deleted), re-read records after an admitted write, and take cursors fresh in the open transaction instead of caching.

**Seen in** 4 incidents: [#9523](https://github.com/meta/lexical/pull/9523), [#9719](https://github.com/meta/lexical/issues/9719), [#9720](https://github.com/meta/lexical/pull/9720), [#9766](https://github.com/meta/lexical/pull/9766), [#9826](https://github.com/meta/lexical/pull/9826).

## P241: Collab v2 mapping or equality only at subtree top

**Mistake.** The v2 binding remaps or compares only the top node of a matched/deleted subtree, leaving descendants mapped to removed or look-alike nodes, so remote edits hit the wrong row, local edits in slots are not written, or #113 throws.

**Right.** Map/unmap the whole subtree child by child (iterateDeletedStructs on local deletes too), compare slots like children, and pair structurally only when no existing mapping contradicts it.

**Seen in** 4 incidents: [#9374](https://github.com/meta/lexical/pull/9374), [#9376](https://github.com/meta/lexical/pull/9376), [#9584](https://github.com/meta/lexical/pull/9584), [#9929](https://github.com/meta/lexical/issues/9929).

## P18: Untrusted link URL parsed or validated unsafely

**Mistake.** Link renderers and validators mishandle user-authored URLs: validation returns the raw URL when new URL() throws, checks only string payloads of TOGGLE_LINK_COMMAND, or uses an unanchored regex that accepts a sentence containing a URL.

**Right.** Parse with new URL(href, base) inside try/catch and fail closed (plain text or about:blank), validate every payload shape and URL-bearing field with a scheme allowlist, and match parsed host and pathname with anchored patterns.

**Seen in** 3 incidents: [#8846](https://github.com/meta/lexical/pull/8846), [#9046](https://github.com/meta/lexical/pull/9046), [#9097](https://github.com/meta/lexical/pull/9097).

## P21: Events from a decorator's own inputs reach editor handlers

**Mistake.** Inputs, buttons or editable fields rendered inside a DecoratorNode let keydown and clipboard events bubble to Lexical, whose key, COPY/CUT/PASTE/DROP or NodeSelection handlers act on the stale editor selection (Ctrl+Z, Mod+A, Enter or Ctrl+X hit the document) and the native control stops working.

**Right.** Have editor handlers return false when the event target is inside the decorator's own control ($isEventFromEmbeddedInput, or a decorator check), stop propagation in the control, use a nested editor for rich text inside a decorator, or portal interactive UI outside the contenteditable.

**Seen in** 3 incidents: [#9278](https://github.com/meta/lexical/issues/9278), [#9286](https://github.com/meta/lexical/pull/9286), [#9288](https://github.com/meta/lexical/pull/9288), [#9904](https://github.com/meta/lexical/pull/9904).

## P24: Initial load or no-op write recorded as a change

**Mistake.** Initial content loads, opening UI, chained substitutions, resize handlers or no-op setters and markDirty calls run as normal writes even when nothing user-visible changed, so history records them (undo empties the editor) or untouched documents become dirty.

**Right.** Load initial content through initialConfig.editorState or $initialEditorState, compare with the current value before calling a setter, and tag automatic follow-up steps with HISTORY_MERGE_TAG.

**Seen in** 3 incidents: [#9172](https://github.com/meta/lexical/pull/9172), [#9686](https://github.com/meta/lexical/pull/9686), [#9785](https://github.com/meta/lexical/pull/9785).

## P30: Node subtype relationship ignored (AutoLinkNode, TabNode)

**Mistake.** Guards and features forget subtypes: link features ignore AutoLinkNode or edit/unlink it in place (AutoLink re-links it), $isLinkNode matches AutoLinkNode where only manual links were meant, and a TextNode override also hits TabNode.

**Right.** Decide each subtype explicitly ($isLinkNode(n) && !$isAutoLinkNode(n), exclude $isTabNode), replace an AutoLinkNode with a LinkNode to edit it, and test each subtype.

**Seen in** 3 incidents: [#8594](https://github.com/meta/lexical/pull/8594), [#9424](https://github.com/meta/lexical/pull/9424), [#9822](https://github.com/meta/lexical/pull/9822).

## P46: Floating editor UI positioned from the wrong signal

**Mistake.** Floating link editors are positioned by hand without the reference's height or the viewport and editor bounds, and tested only on single-line text links, so they cover a wrapped link or are clipped near the bottom edge (also for a selected image).

**Right.** Position from the live DOM (getElementByKey, ResizeObserver, update listeners) with @floating-ui flip/shift/inline, measure once laid out, and test wrapped links and NodeSelection near viewport edges.

**Seen in** 3 incidents: [#8263](https://github.com/meta/lexical/issues/8263), [#8387](https://github.com/meta/lexical/pull/8387), [#8421](https://github.com/meta/lexical/issues/8421).

## P62: Transform or listener not convergent under collab

**Mistake.** A normalization transform or update listener (table padding on dirtyElements) runs on every client after remote changes, so concurrent peers each pad, tables grow without bound, or listener replies loop.

**Right.** Act only on nodes whose own structure changed (dirtyElements also lists ancestors), keep normalization idempotent across peers (skipping collab-tagged updates is not enough), and cap reaction chains.

**Seen in** 3 incidents: [#9459](https://github.com/meta/lexical/pull/9459), [#9582](https://github.com/meta/lexical/issues/9582), [#9634](https://github.com/meta/lexical/pull/9634).

## P64: Node or Yjs item read from the wrong state

**Mistake.** Code reads a removed node in the active editor state, keeps Yjs Item objects across transactions, or looks up per-update records keyed by the wrong editor state.

**Right.** Read removed nodes in the previous state, keep Yjs ids (not Item objects) across transactions and resolve them at write time, and key update records by the state the update started from.

**Seen in** 3 incidents: [#9625](https://github.com/meta/lexical/pull/9625), [#9696](https://github.com/meta/lexical/pull/9696), [#9827](https://github.com/meta/lexical/pull/9827).

## P67: Wrong editor.read mode: force-commit vs 'latest'

**Mistake.** Code uses the default flushing editor.read() in watchers or DOM event handlers, forcing a commit every time, or uses editor.read('latest') in a test or path that needs a listener-scheduled update flushed first.

**Right.** Use editor.read('latest', fn) to read the reconciled state without flushing (event handlers, reactive watchers); use the flushing editor.read(fn) (or await the update) when you need pending updates applied first.

**Seen in** 3 incidents: [#8779](https://github.com/meta/lexical/pull/8779), [#9135](https://github.com/meta/lexical/pull/9135), [#9448](https://github.com/meta/lexical/pull/9448).

## P70: Dates serialized with locale or time-zone dependence

**Mistake.** A date node wrote DOM attributes with Date.toString() (locale-dependent), stored all-day dates as local-midnight instants, and picker logic turned instants into all-day dates.

**Right.** Use toISOString() for instants, YYYY-MM-DD strings for all-day dates, and keep the two kinds distinct through edits.

**Seen in** 3 incidents: [#9927](https://github.com/meta/lexical/pull/9927), [#9930](https://github.com/meta/lexical/pull/9930), [#9933](https://github.com/meta/lexical/pull/9933).

## P77: HTML export used as a preview or persistence format

**Mistake.** An app stores or previews the editor's exported HTML and expects it to match the rendered editor or to round-trip: export drops render-only wrappers (the scrollable table div), writes & in attributes as &amp;, and import cannot tell whether a header cell heads its row or its column.

**Right.** Persist editorState.toJSON() as the source of truth and use HTML export for interop; for a preview, render the editor read-only or read its root element's innerHTML.

**Seen in** 3 incidents: [#8047](https://github.com/meta/lexical/issues/8047), [#8059](https://github.com/meta/lexical/issues/8059), [#8090](https://github.com/meta/lexical/issues/8090).

## P120: Extension signals read once or tracked by accident

**Mistake.** Extension code reads a config signal only at event time (turning disabled on leaves pending state), registers transforms inside an effect without untracked (re-registering on unrelated signal changes), or uses .value where .peek() was meant.

**Right.** Gate registration with effect(() => disabled.value ? undefined : register()) and clear state in cleanup, wrap registrations in untracked(), and use peek() for non-subscribing reads.

**Seen in** 3 incidents: [#8532](https://github.com/meta/lexical/pull/8532), [#9246](https://github.com/meta/lexical/pull/9246), [#9426](https://github.com/meta/lexical/pull/9426).

## P122: Transform registered on a node that is not dirtied

**Mistake.** A transform assumes which nodes are dirty: a merge checks only one neighbour, per-item migration sits in ListItemNode while setListType only dirties the ListNode, table padding sits in TableNode while removing cells only dirties rows.

**Right.** Register the transform on the node that actually becomes dirty (or have it trigger the parent repair), and inspect both neighbours in merge transforms; test the case where only one node is dirty.

**Seen in** 3 incidents: [#8236](https://github.com/meta/lexical/pull/8236), [#9475](https://github.com/meta/lexical/pull/9475), [#9539](https://github.com/meta/lexical/pull/9539).

## P123: Test editor lacks the extension under test

**Mistake.** The test editor omits the extension whose behavior is tested (HistoryExtension, RichTextExtension, the announce extension), so the command is a no-op and the test cannot fail.

**Right.** Build the test editor with the same extensions the feature runs with.

**Seen in** 3 incidents: [#9070](https://github.com/meta/lexical/pull/9070), [#9428](https://github.com/meta/lexical/pull/9428), [#9785](https://github.com/meta/lexical/pull/9785).

## P153: Message bypasses or breaks the error-code transform

**Mistake.** New warnings or errors are built with new Error('...') or bare strings (shipping full text in prod), routed inside a $devInvariant helper body the transform discards, or contain backticks that break the transform. Unit tests pass because they run on untransformed source.

**Right.** Use invariant/devInvariant at the call site or pass createError(...) to editor._onWarn, keep backticks out of messages, reuse existing ones, and run pnpm run build to check the transformed bundle.

**Seen in** 3 incidents: [#8644](https://github.com/meta/lexical/pull/8644), [#9183](https://github.com/meta/lexical/pull/9183), [#9891](https://github.com/meta/lexical/pull/9891).

## P157: Regex with catastrophic backtracking on untrusted input

**Mistake.** Adds regexes run on pasted or document text (markdown detection, style parsing, email/URL matching) with overlapping quantifiers or no anchor, which scale quadratically or worse on adversarial input.

**Right.** Anchor patterns, avoid adjacent competing quantifiers (`[ \t]*` next to `[ \t]+`), use negated classes that cannot overlap, and add a timing test on a long adversarial string.

**Seen in** 3 incidents: [#8593](https://github.com/meta/lexical/pull/8593), [#9246](https://github.com/meta/lexical/pull/9246), [#9532](https://github.com/meta/lexical/pull/9532).

## P161: Test leaks editors or shares state

**Mistake.** Tests never dispose editors or JSDOM documents, or share editor state across cases, leaking listeners and failing in other modes.

**Right.** Dispose with `using` or onTestFinished(() => editor.dispose()); close JSDOMs; give each test its own editor.

**Seen in** 3 incidents: [#8772](https://github.com/meta/lexical/pull/8772), [#9781](https://github.com/meta/lexical/pull/9781), [#10043](https://github.com/meta/lexical/pull/10043).

## P170: Unrelated pnpm-lock.yaml changes committed

**Mistake.** Commits pnpm-lock.yaml churn (even a trailing newline) in a PR that changes no dependencies.

**Right.** Leave pnpm-lock.yaml untouched unless package.json dependencies change; `git checkout main -- pnpm-lock.yaml` before committing.

**Seen in** 3 incidents: [#8131](https://github.com/meta/lexical/pull/8131), [#8222](https://github.com/meta/lexical/pull/8222), [#8235](https://github.com/meta/lexical/pull/8235).

## P193: PR type mislabeled (feature filed as Bug Fix)

**Mistake.** Titles a new feature or a test/tooling change as 'Bug Fix', which misfiles it in the release notes.

**Right.** Use Feature for new behavior and Chore for test-only/tooling changes, per the template type list.

**Seen in** 3 incidents: [#8383](https://github.com/meta/lexical/pull/8383), [#8489](https://github.com/meta/lexical/pull/8489), [#9567](https://github.com/meta/lexical/pull/9567).

## P201: Implementation contradicts its documented contract

**Mistake.** Code behind a documented promise (repeat quiesce() returns the same draft, result-typed API never rejects, roots with unknown requirements are never rewritten, newer rooms are left unchanged) does not do what its JSDoc, README or DECISIONS row says.

**Right.** Turn each documented promise into a test (retry, injected failure, unknown requirement, newer layout) in the same PR that adds the doc text.

**Seen in** 3 incidents: [#9766](https://github.com/meta/lexical/pull/9766), [#9792](https://github.com/meta/lexical/pull/9792), [#9899](https://github.com/meta/lexical/pull/9899).

## P202: PR title or description claims a change not in the diff

**Mistake.** The title or description promises a change (a dependency bump, a new API) that the diff does not contain.

**Right.** Check the final diff against the title and description before opening or merging; retitle or close when they disagree.

**Seen in** 3 incidents: [#8277](https://github.com/meta/lexical/pull/8277), [#9305](https://github.com/meta/lexical/pull/9305), [#9992](https://github.com/meta/lexical/pull/9992).

## P203: Policy hard-coded instead of an overridable method or function

**Mistake.** Behavior apps may want to change is hard-coded (link merge conditions, list item creation by copying a sibling, a static drag-image offset) instead of an overridable node method or a config function.

**Right.** Expose the policy as a plain overridable method (shouldMergeAdjacentLink, ListNode.createListItemNode) or a function config with a default (a getter given the block element).

**Seen in** 3 incidents: [#8236](https://github.com/meta/lexical/pull/8236), [#8427](https://github.com/meta/lexical/pull/8427), [#9338](https://github.com/meta/lexical/pull/9338).

## P210: Yjs dependency bump not checked end to end

**Mistake.** A yjs-ecosystem bump changes more than its version line says: y-websocket 3 drops the server, yjs resolves to more than one copy, prerelease pins move to a SemVer-lower line built for another Yjs major.

**Right.** Check resolved versions (one yjs copy, prerelease precedence and the Yjs line each package imports), add the replacement server package, pin or ignore prerelease lines in Dependabot, and run collab e2e plus a relay-level test.

**Seen in** 3 incidents: [#8343](https://github.com/meta/lexical/pull/8343), [#8449](https://github.com/meta/lexical/pull/8449), [#10043](https://github.com/meta/lexical/pull/10043).

## P216: Tooling migration not applied everywhere

**Mistake.** A package-manager migration or script rename updates the root but misses workflows, release scripts or independently installed examples.

**Right.** Search every reference (workflows, release scripts, examples, docs) and dry-run release workflows before merging.

**Seen in** 3 incidents: [#8035](https://github.com/meta/lexical/pull/8035), [#8355](https://github.com/meta/lexical/pull/8355), [#8816](https://github.com/meta/lexical/pull/8816).

## P217: Generic type parameter used as unchecked cast

**Mistake.** Designs or calls APIs with a generic return/payload type (`getSlotHost<T>()`, `<T extends TableNode>` factory returns, `registerCommand<KeyboardEvent>` to drop a null payload) that asserts a type the code never checks.

**Right.** Return the honest type and narrow at the call site with an `$isX` guard; for commands, keep the command's declared payload type and handle `null`.

**Seen in** 3 incidents: [#8185](https://github.com/meta/lexical/issues/8185), [#8603](https://github.com/meta/lexical/pull/8603), [#8877](https://github.com/meta/lexical/pull/8877).

## P229: Bare side-effect import removed, reshaped or merged

**Mistake.** The bare `import 'prismjs'` that initializes the Prism global was dropped by a codemod, replaced by a namespace import (which inline-require loaders defer), or merged by Rollup with a same-specifier namespace import. Each time, language components ran before the core: 'Prism is not defined' in production and in www.

**Right.** Keep the bare side-effect import as its own statement with a distinct specifier through every build target (npm and www), and add an integration test that loads the built dists under lazy-require loaders.

**Seen in** 3 incidents: [#8795](https://github.com/meta/lexical/pull/8795), [#9857](https://github.com/meta/lexical/issues/9857), [#9858](https://github.com/meta/lexical/pull/9858), [#10063](https://github.com/meta/lexical/pull/10063).

## P234: Binding writes land in undo history wrongly

**Mistake.** Binding repairs or bootstrap writes are tracked by the UndoManager, an inlined update drops HISTORY_MERGE_TAG, or a follow-up write during undo becomes its own step, so undo loops, redo is cleared or bootstrapped content is undoable.

**Right.** Keep binding repairs and bootstrap out of the undo stack (captureTransaction filter / HISTORY_MERGE_TAG on the outer update) and merge follow-up writes into the same history step.

**Seen in** 3 incidents: [#9106](https://github.com/meta/lexical/pull/9106), [#9816](https://github.com/meta/lexical/issues/9816), [#10005](https://github.com/meta/lexical/pull/10005).

## P235: Markdown export over-escapes ordinary text

**Mistake.** To be safe, the exporter escapes every literal [, ], < or & as a numeric reference, so ordinary text like "array[0]", "<3" or "Tom &" changes on every save and breaks consumers that show or parse the export as text.

**Right.** Escape a character only where CommonMark would start a construct there (link brackets before "(", raw HTML or autolink after "<", a real character reference after "&"), reading ahead across node boundaries; plain text must export as typed.

**Seen in** 3 incidents: [#9481](https://github.com/meta/lexical/pull/9481), [#9722](https://github.com/meta/lexical/pull/9722), [#9770](https://github.com/meta/lexical/pull/9770).

## P236: $toggleLink paths handle URL and attributes differently

**Mistake.** One branch of $toggleLink / TOGGLE_LINK_COMMAND differs from the rest: it edits an AutoLinkNode in place (its URL is re-derived from text), skips title on a NodeSelection, or turns omitted attributes into undefined/null that override configured defaults.

**Right.** Give every path one rule: replace an AutoLinkNode with a LinkNode when setting a URL, handle rel/target/title in every branch, and spread the payload over the defaults so omitted keys fall back.

**Seen in** 3 incidents: [#8985](https://github.com/meta/lexical/pull/8985), [#8993](https://github.com/meta/lexical/pull/8993), [#9821](https://github.com/meta/lexical/issues/9821), [#9822](https://github.com/meta/lexical/pull/9822).

## P242: App listener edit absorbed into tagged remote read

**Mistake.** An app listener's update queued during the binding's read runs inside that read's update tagged as a remote/collab change, so it is neither written nor refused and other peers never see it.

**Right.** Hold queued app updates until the read commits so they commit as local updates; exclude the binding's own transaction origins; apply the same pending-state hold on every re-read path.

**Seen in** 3 incidents: [#9552](https://github.com/meta/lexical/pull/9552), [#9784](https://github.com/meta/lexical/pull/9784), [#9797](https://github.com/meta/lexical/pull/9797).

## P245: dispose()/restart leaves stale per-session state

**Mistake.** YBinding.dispose() clears some maps but not others (container records, WeakMaps keyed by shared types, deferred unread changes) or still runs side effects afterwards, so a restarted binding silently stops writing edits or leaves the editor read-only.

**Right.** Replace the whole per-session state object on dispose so start() rebuilds from scratch, and skip status side effects (setEditable) once disposed; test dispose/start cycles.

**Seen in** 3 incidents: [#9766](https://github.com/meta/lexical/pull/9766), [#9784](https://github.com/meta/lexical/pull/9784), [#9809](https://github.com/meta/lexical/issues/9809), [#9810](https://github.com/meta/lexical/pull/9810).

## P248: Write-failure recovery re-applies or loses content

**Mistake.** After a partial write failure the recovery rewrite replays edits or diffs against a record the failed write never updated, or rebuilds its plan without context the normal write had, so content is stored twice or a collaborator's character loses identity.

**Right.** Rebuild the affected containers' record from the document before recovering, diff each line against what the document holds rather than replaying edits, and carry the original plan's context (e.g. WritePlan#merged) into the recovery.

**Seen in** 3 incidents: [#9697](https://github.com/meta/lexical/pull/9697), [#9775](https://github.com/meta/lexical/issues/9775), [#9819](https://github.com/meta/lexical/pull/9819).

## P22: Model selection trusted when it lags the DOM

**Mistake.** A key, click or paste handler, or a caret restore, reads the selection from the Lexical editor state as the current caret, but Lexical syncs it from the DOM only on selectionchange, which can arrive after the next keydown or click, so the code acts on the previous caret.

**Right.** When the exact current caret matters at event time, read it from the DOM ($createRangeSelectionFromDom with getDOMSelection of the editor's window) rather than from editor state.

**Seen in** 2 incidents: [#9283](https://github.com/meta/lexical/pull/9283), [#9881](https://github.com/meta/lexical/pull/9881).

## P28: Background update steals focus or scrolls

**Mistake.** Autofocus runs unconditionally on mount, and background or initial-state updates (token re-marking, setValue, clearHistory, postMessage sync) leave a dirty selection, so Lexical re-applies the DOM selection and pulls focus, scroll or the mobile keyboard away from where the user is; tags that do not apply at that point are tried as the fix.

**Right.** Tag background updates with SKIP_DOM_SELECTION_TAG (or avoid dirtying the selection), autofocus only when no other editable element holds focus, and call $setSelection(null) at the end of an initial-state function.

**Seen in** 2 incidents: [#8610](https://github.com/meta/lexical/issues/8610), [#9136](https://github.com/meta/lexical/issues/9136).

## P33: Unstable effect dependencies re-run or re-register editor plugins

**Mistake.** Plugin and decorator components put fresh arrays, callbacks or objects (or a signal rebuilt per value) in effect or useMemo deps, so registrations and stores are recreated on every render, or leave out values the effect reads.

**Right.** Keep registration deps stable: create signals and stores once (useState/useRef) and update .value, read the latest callback through a ref, and list every value the effect reads.

**Seen in** 2 incidents: [#8097](https://github.com/meta/lexical/pull/8097), [#9705](https://github.com/meta/lexical/pull/9705).

## P39: Mismatched lexical package versions install two copies

**Mistake.** Install instructions, upgrades or consumers mix lexical and @lexical/* versions (nightly with latest, pkg.pr.new URLs siblings do not match, one package bumped while others float, npm where pnpm overrides are relied on), so two copies of lexical are installed: missing exports, LexicalEditor type errors and broken singletons.

**Right.** Keep lexical and every @lexical/* package on one exact version (lockfile, resolutions), upgrade them together, and verify a single lexical copy (npm ls lexical) from a cold cache before landing.

**Seen in** 2 incidents: [#9387](https://github.com/meta/lexical/pull/9387), [#9534](https://github.com/meta/lexical/pull/9534).

## P58: Node keys treated as stable identity across loads

**Mistake.** Code persists node keys or decides a node is 'new' because its key is absent from the last committed state, but parseEditorState, $initialEditorState and paste give every node fresh keys.

**Right.** Address nodes by path or an app-level id (NodeState or the block-ids extension); decide newness structurally (e.g. only inside a table already present) and test save/reload round trips.

**Seen in** 2 incidents: [#8251](https://github.com/meta/lexical/issues/8251), [#9485](https://github.com/meta/lexical/pull/9485).

## P65: selection.getNodes() result used as if it held only leaves

**Mistake.** Code joins getTextContent() over selection.getNodes() or collects every TableCellNode from it, but getNodes() also returns intermediate ElementNodes and nested tables' cells, so text is double-counted.

**Right.** Filter getNodes() to leaf/text nodes (or $sliceSelectedTextNodeContent(selection, node, 'clone')), and for tables keep only cells whose row belongs to the selection's own table.

**Seen in** 2 incidents: [#8671](https://github.com/meta/lexical/pull/8671), [#9755](https://github.com/meta/lexical/issues/9755), [#9869](https://github.com/meta/lexical/pull/9869).

## P75: Line feeds stored inside a TextNode

**Mistake.** Tests or importers build multi-line content as one TextNode containing \n, a shape Lexical never produces elsewhere (line breaks are LineBreakNodes, tabs TabNodes).

**Right.** Build multi-line text with $generateNodesFromRawText / insertRawText or $createLineBreakNode.

**Seen in** 2 incidents: [#8116](https://github.com/meta/lexical/pull/8116), [#9911](https://github.com/meta/lexical/pull/9911).

## P79: HTML output customized by patching state or classes

**Mistake.** To change exported HTML, apps rewrite document state with node transforms, reassign static importDOM after editor creation, or a PR removes the default export styling, instead of using the per-editor export/import configuration.

**Right.** Use the editor's html config, a DOMRenderExtension domOverride for export, and DOMImportExtension (or html import config) for import; never mutate node classes or state for presentation.

**Seen in** 2 incidents: [#8089](https://github.com/meta/lexical/issues/8089), [#8439](https://github.com/meta/lexical/pull/8439), [#8524](https://github.com/meta/lexical/issues/8524).

## P83: Insertion splits or escapes the inline parent

**Mistake.** Inserting inline content with $insertNodes or select()+insertText splits the surrounding inline ElementNode (MarkNode) or lifts the text out of a LinkNode at its edge.

**Right.** Use $insertNodeIntoLeaf for inline nodes and spliceText (or the smallest target) for in-place text replacement.

**Seen in** 2 incidents: [#8266](https://github.com/meta/lexical/pull/8266), [#8779](https://github.com/meta/lexical/pull/8779).

## P116: Output change leaves dependent tests and selectors stale

**Mistake.** Changes a node's or menu's DOM output, class hooks or dev warnings without updating the tests that depend on them (unit, snapshot, playground e2e), or the selectors, CSS and docs.

**Right.** Search for users of the changed DOM and warnings (class names, assertHTML in e2e specs, snapshots, CSS) and update them in the same change; run the e2e suite.

**Seen in** 2 incidents: [#8615](https://github.com/meta/lexical/pull/8615), [#9766](https://github.com/meta/lexical/pull/9766).

## P124: Plugin-to-extension port silently loses behavior

**Mistake.** When a legacy plugin moves to an extension, register code reads editor.getRootElement() at build time (no root yet) or wiring such as shared history is left commented out, so the extension behaves differently from the plugin.

**Right.** Attach DOM handlers through editor.registerRootListener, port every behavior (SharedHistoryExtension for nested editors), and run the plugin's tests against the extension setup.

**Seen in** 2 incidents: [#8491](https://github.com/meta/lexical/issues/8491), [#8492](https://github.com/meta/lexical/pull/8492), [#9566](https://github.com/meta/lexical/pull/9566).

## P125: Regex rewrite silently changes what it matches

**Mistake.** Rewrites a regex for browser compatibility or ReDoS safety and changes its matching (drops `@`, `\bstyle` matching after `-`/`:`), without tests pinning the old matches.

**Right.** Before rewriting, add tests for the existing positive and negative matches (including edge characters) and keep them passing.

**Seen in** 2 incidents: [#8512](https://github.com/meta/lexical/pull/8512), [#9814](https://github.com/meta/lexical/pull/9814).

## P126: Fixing bugs in deprecated legacy bindings

**Mistake.** Spends a PR fixing the deprecated v1/v2 @lexical/yjs bindings, which the decision register (D12) says will not get fixes.

**Right.** Check packages/lexical-y/DECISIONS.md (D12) before fixing @lexical/yjs v1/v2; direct the fix to @lexical/y.

**Seen in** 2 incidents: [#9595](https://github.com/meta/lexical/pull/9595), [#9596](https://github.com/meta/lexical/pull/9596).

## P127: Extension nodes not registered or mismatched

**Mistake.** An extension does not declare a node it creates (AutoLinkExtension without AutoLinkNode), or an app mixes the extension's HorizontalRuleNode with the React plugin's different implementation.

**Right.** List every node an extension creates in its nodes and test the extension alone; use an extension with its own node or a plugin with its own node, never one with the other's.

**Seen in** 2 incidents: [#8136](https://github.com/meta/lexical/issues/8136), [#8137](https://github.com/meta/lexical/pull/8137), [#8203](https://github.com/meta/lexical/pull/8203).

## P136: Agent session links or local paths in PR text

**Mistake.** Agent-built PRs leave session links (cci://file:///, agent session URLs), local paths in the description, or comments citing review rounds outside the repository.

**Right.** Use repo-relative paths and portable commands, keep comments self-contained, never include session URLs (AGENTS.md 'Commit and PR Hygiene for Agents').

**Seen in** 2 incidents: [#8374](https://github.com/meta/lexical/pull/8374), [#10002](https://github.com/meta/lexical/pull/10002).

**Task:** `repo/nested-table-copy-pr`.

## P165: Point offset assigned directly, bypassing caches

**Mistake.** Code assigns point.offset/key directly, so RangeSelection caches (_cachedIsBackward, _cachedNodes) survive and the selection is not marked dirty.

**Right.** Use point.set(key, offset, type); a deliberate direct write (as in $setTextContentWithSelection) must clear _cachedNodes and _cachedIsBackward itself.

**Seen in** 2 incidents: [#8474](https://github.com/meta/lexical/pull/8474), [#9794](https://github.com/meta/lexical/pull/9794).

## P166: useLayoutEffect imported from react, not SSR-safe helper

**Mistake.** @lexical/react components import useLayoutEffect from react directly instead of the shared SSR-safe helper, so every server render logs a warning under React 18.

**Right.** Import useLayoutEffect from @lexical/react's ./shared/useLayoutEffect.

**Seen in** 2 incidents: [#8906](https://github.com/meta/lexical/pull/8906), [#9763](https://github.com/meta/lexical/pull/9763).

## P167: New code inserted between a JSDoc block and its declaration

**Mistake.** Inserts new helpers between an existing JSDoc comment and the function or class it documents, detaching the doc (and tags like @experimental) from the published declaration.

**Right.** Insert new code above the doc comment of the next declaration, never between a JSDoc block and its target.

**Seen in** 2 incidents: [#9601](https://github.com/meta/lexical/pull/9601), [#9777](https://github.com/meta/lexical/pull/9777).

## P169: Local, agent or scratch files committed

**Mistake.** Commits files that belong to the local machine or tooling: a .env file, a code.patch at the repo root, agent state under .claude/.

**Right.** Stage only source changes (`git add -p` or explicit paths) and keep local/tool files ignored; .gitignore now has `.claude/*` except the checked-in settings.json.

**Seen in** 2 incidents: [#8468](https://github.com/meta/lexical/pull/8468), [#8607](https://github.com/meta/lexical/pull/8607).

## P172: createDOM assigns className, wiping theme classes

**Mistake.** Custom nodes set element.className directly, including on the element super.createDOM returned, which wipes theme text-format classes and allows only one class.

**Right.** Use addClassNamesToElement (or classList.add) with the theme's class names.

**Seen in** 2 incidents: [#8204](https://github.com/meta/lexical/pull/8204), [#9049](https://github.com/meta/lexical/pull/9049).

## P174: Node constructed with new instead of $create

**Mistake.** Tests and code create nodes with new XNode() instead of $create(XNode) or $createXNode helpers, which bypasses node replacement and plants bad examples.

**Right.** Create nodes with $create(Klass) plus setters, or the package's $createXNode factory.

**Seen in** 2 incidents: [#8204](https://github.com/meta/lexical/pull/8204), [#8737](https://github.com/meta/lexical/pull/8737).

## P175: Untrusted keys used on plain objects

**Mistake.** Copies or looks up keys from JSON or document text on plain objects (theme merge, NodeState deserialization, language-name maps), so `__proto__` or `constructor` pollutes Object.prototype or returns inherited values.

**Right.** Use Map or Object.create(null) for lookup tables, read only own keys (Object.prototype.hasOwnProperty.call), and skip `__proto__`/`constructor`/`prototype` when copying.

**Seen in** 2 incidents: [#8593](https://github.com/meta/lexical/pull/8593), [#8981](https://github.com/meta/lexical/pull/8981).

## P196: Redundant DOM reads in hot event paths

**Mistake.** Per-keystroke or per-mousemove code repeats expensive DOM work: active element resolved three times and composed ranges twice per keystroke, or a layout read plus three getComputedStyle calls per sibling on every mousemove.

**Right.** Compute once per call and reuse (the combined helper), and bisect or start from the previous match instead of scanning every sibling.

**Seen in** 2 incidents: [#8694](https://github.com/meta/lexical/pull/8694), [#9705](https://github.com/meta/lexical/pull/9705).

## P204: New lint rule matches by name, gives unsafe advice

**Mistake.** New ESLint rules matched identifiers by name, not binding, causing false positives with advice that would break code.

**Right.** Resolve bindings through scope/imports and keep invalid cases correct.

**Seen in** 2 incidents: [#9106](https://github.com/meta/lexical/pull/9106), [#9339](https://github.com/meta/lexical/pull/9339).

## P205: PR text closes an issue it does not fix

**Mistake.** Uses a closing keyword for an issue the PR only partly fixes, or writes 'Not fixed: #N', which GitHub parses as a closing keyword and closes the open issue on merge.

**Right.** Write `Closes #N` only when every part of the issue is fixed; for others write 'related to issue N' or 'still open: #N' with no fix/close/resolve word before the number.

**Seen in** 2 incidents: [#8265](https://github.com/meta/lexical/pull/8265), [#9587](https://github.com/meta/lexical/issues/9587), [#9684](https://github.com/meta/lexical/pull/9684).

## P206: Experimental feature added to published package too early

**Mistake.** Adds an unsettled, experimental option or extension directly to a published package (TablePlugin hasFitNestedTables, a Markdown-paste extension in @lexical/markdown) instead of prototyping it.

**Right.** Prototype new interfaces as playground-only plugins or extensions until the API is agreed, then move them into the package.

**Seen in** 2 incidents: [#8097](https://github.com/meta/lexical/pull/8097), [#9246](https://github.com/meta/lexical/pull/9246).

## P213: Docs describe behavior from still-unmerged PRs

**Mistake.** Writes docs (or drops open-issue lines) describing behavior that exists only once other open PRs merge, so merging the docs first leaves them wrong.

**Right.** Document only behavior on main; put docs for pending behavior in the PR that implements it, or stack the docs PR on it.

**Seen in** 2 incidents: [#9536](https://github.com/meta/lexical/pull/9536), [#9913](https://github.com/meta/lexical/pull/9913).

## P218: Reusable workflow caller misconfigured

**Mistake.** Release config pointed npm trust at the reusable workflow instead of the caller, and a caller did not grant permissions its reusable job requests.

**Right.** Configure trust on the calling workflow; grant callers every permission the reused jobs declare.

**Seen in** 2 incidents: [#8587](https://github.com/meta/lexical/pull/8587), [#8747](https://github.com/meta/lexical/pull/8747).

## P219: Acting on someone else's PR without their call

**Mistake.** Merges a PR the author did not intend to land yet, or an AI review agent posts a blocking review on its owner's behalf without the owner's decision.

**Right.** Confirm with the author before merging their PR; agents acting for a person must not request changes, approve or merge without that person's explicit call.

**Seen in** 2 incidents: [#8587](https://github.com/meta/lexical/pull/8587), [#8750](https://github.com/meta/lexical/pull/8750).

## P220: Claims review feedback addressed when it was not

**Mistake.** Replies that feedback is addressed or fixes are pushed while the diff still lacks them, across several rounds.

**Right.** Apply or explicitly answer each review comment, then check the pushed diff before saying it is done.

**Seen in** 2 incidents: [#8378](https://github.com/meta/lexical/pull/8378), [#8648](https://github.com/meta/lexical/pull/8648).

## P221: Unsolicited low-value or promotional PR

**Mistake.** Opens PRs whose only change is a single comment typo or a third-party README badge, adding review load without user value.

**Right.** Batch trivial comment fixes into a meaningful change or skip them; do not open promotional PRs.

**Seen in** 2 incidents: [#8527](https://github.com/meta/lexical/pull/8527), [#9075](https://github.com/meta/lexical/pull/9075).

## P237: Pending, active and updating editor state confused

**Mistake.** Core code checks _pendingEditorState or activeEditor === editor when the real condition is the active editor state (parseEditorState) or the editor being mid-commit (_updating), so flags are set on the wrong state or deferred work joins another edit.

**Right.** Use getActiveEditorState() for state flags, also defer when _updating is true, and run after a pending commit through editor.update's onUpdate.

**Seen in** 2 incidents: [#9042](https://github.com/meta/lexical/pull/9042), [#9489](https://github.com/meta/lexical/pull/9489).

## P243: Diagnostic fires on Lexical's own legitimate path

**Mistake.** A new warning or loop guard (read-only mutation warning, infinite-update detector) fires on Lexical's own commit-phase focus dispatch or ordinary fast typing, and the remediation is destructive (clears the queue, reports as uncaught error).

**Right.** Before adding a diagnostic, exercise Lexical's internal call paths and realistic load; detect real cycles, warn rather than throw in prod, and never discard unrelated queued updates.

**Seen in** 2 incidents: [#8542](https://github.com/meta/lexical/pull/8542), [#9221](https://github.com/meta/lexical/issues/9221).

## P246: Merged Yjs items classified by their first id

**Mistake.** Code classifies or checks whole Yjs items by their first id, but Yjs merges adjacent items at transaction end, so a merged item is treated as entirely removed/unchanged.

**Right.** Split items at the relevant bounds before every write, cursor resolve and selection restore, and test every clock in an item's id range.

**Seen in** 2 incidents: [#9791](https://github.com/meta/lexical/pull/9791), [#9825](https://github.com/meta/lexical/issues/9825).

## P247: Read API opens a transaction and re-enters observers

**Mistake.** A public read API (getCursor, $resolveCursor) starts a Yjs transaction, so an app's afterTransaction/afterAllTransactions observer that calls it recurses until stack overflow and the local edit is dropped.

**Right.** Keep public read APIs side-effect free; use a private capture path, or add a re-entry guard that reuses the open transaction.

**Seen in** 2 incidents: [#9784](https://github.com/meta/lexical/pull/9784), [#9826](https://github.com/meta/lexical/pull/9826).

## P249: Rewrite text diff misplaces edits near equal text

**Mistake.** When a line is rewritten (setTextContent, remade nodes), the character diff anchors deletions/insertions mid-word or slides caret-anchored edits along runs of equal characters, so a collaborator's concurrent edit lands in the wrong word.

**Right.** Widen pure insertions/deletions to word boundaries, compare with whole-deleted node text in place, and decide caret placement with the diff's own anchoring bounded to the run of equal text; test with a live caret.

**Seen in** 2 incidents: [#9522](https://github.com/meta/lexical/pull/9522), [#9636](https://github.com/meta/lexical/issues/9636), [#9641](https://github.com/meta/lexical/pull/9641).

## P250: ARIA change handles only the default configuration

**Mistake.** An accessibility change handles only the default configuration: role moved only in the default menu renderer, only camelCase ARIA props filtered, string "false" coerced to true, role removed while aria-label remains.

**Right.** Apply ARIA changes for every renderer and prop spelling, preserve explicit values without boolean coercion, keep role-required attributes, and check with axe in each configuration.

**Seen in** 2 incidents: [#8929](https://github.com/meta/lexical/pull/8929), [#9270](https://github.com/meta/lexical/pull/9270).

## P251: Code-line node-type invariant broken or assumed

**Mistake.** Code assumes code lines hold only CodeHighlightNode/TabNode/LineBreakNode while another path leaves plain TextNodes (unknown language, no highlighter), so Tab/Shift+Tab throws.

**Right.** Normalize unknown-language code into the same node types, or accept any text node in code lines, and test without a highlighter.

**Seen in** 2 incidents: [#9472](https://github.com/meta/lexical/pull/9472), [#9952](https://github.com/meta/lexical/pull/9952).

## P253: Arbitrary fixed iteration cap truncates correct work

**Mistake.** A scan or repair loop stops after a magic count (64 structs, MAX_ROUNDS = 8), so inputs just past the cap (128 comment ids, a 9-hop chain) silently get wrong results.

**Right.** Bound the loop by the input's own extent (the change's own write, until no cut is found), and test just past any limit.

**Seen in** 2 incidents: [#9603](https://github.com/meta/lexical/issues/9603), [#9804](https://github.com/meta/lexical/pull/9804).

## P255: Two editor nodes written with one segment key

**Mistake.** The writer stores two distinct editor nodes under the same segment key (adjacent non-mergeable nodes, or a segment-keyed run split around a composition), so the document holds no boundary and editor and document diverge.

**Right.** Give a non-mergeable node a new segment key when it equals the previous node's, and never split a segment-keyed run; treat the whole run as one node.

**Seen in** 2 incidents: [#9555](https://github.com/meta/lexical/pull/9555), [#9700](https://github.com/meta/lexical/issues/9700).

## P256: Yjs shared types handled like plain values

**Mistake.** A Y.Node/ContentType value is compared with stableJSON or copied like a primitive, or plain values are duck-typed as Yjs types by an `_item` property.

**Right.** Classify by content class (instanceof the Yjs type / ContentType), compare Yjs types by identity, and replay a type-valued attribute with its subtree.

**Seen in** 2 incidents: [#9771](https://github.com/meta/lexical/pull/9771), [#9818](https://github.com/meta/lexical/pull/9818).

## P260: Paste carries block alignment over in the wrong cases

**Mistake.** Paste fixes carried the source paragraph's alignment onto a non-empty destination, or wrapped a partial-paragraph copy in a new aligned paragraph.

**Right.** Preserve block format only when the whole paragraph was copied and the destination is empty or a new block; check behavior against Google Docs.

**Seen in** 2 incidents: [#8102](https://github.com/meta/lexical/pull/8102), [#8310](https://github.com/meta/lexical/pull/8310).
