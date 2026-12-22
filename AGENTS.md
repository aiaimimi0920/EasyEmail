# EasyEmail development instructions

## Scope and precedence

- This file applies to the entire EasyEmail repository.
- Read `docs/DEVELOPMENT_STANDARD.md` before designing or reviewing substantial changes.
- A nested project may add stricter rules, but it must not weaken the repository-wide requirements for new or modified code.
- Machine-readable policy and `scripts/effective-code-lines.mjs` are authoritative when prose and checker behavior differ.

## Web UI source of truth

- The Cloudflare Web application consumes NeuroDesign's React standard implementation `@neuro/ui`, not a recreation of the legacy desktop theme.
- The local design repository is `C:/Users/Public/nas_home/NeuroDesign`. Read its `docs/INTEGRATION.md` and `design-md/neuro/DESIGN.zh-CN.md` before changing shared presentation or interaction.
- Import controls from `@neuro/ui`, load `@neuro/ui/styles.css`, and use `NeuroProvider`. Do not copy library source, deep-import its internals, or maintain a parallel standard-control skin.
- Keep EasyEmail's API calls, permissions, business state, persistence, recovery and mail-specific layout in EasyEmail. Standard components own only generic presentation and interaction.
- From `service/cloudflare`, use npm 11+ and `npm run ui:sync` after design-library changes. Keep `install-links=true`, the lockfile, installed artifacts and host-owned React instances consistent.
- Historical desktop and workbench notes describe their original stage; they do not override this integration. Current scope and verification are recorded in `docs/cloudflare-neuro-ui.md`.
- Use `ConfirmationProvider` and owner-scoped `useConfirmation` for asynchronous business confirmation. Declare the identity/draft scope, await the boolean result and recheck mutable operation guards before continuing. Keep external-link opening in a direct standard-dialog click callback so browser user activation is preserved. Do not reintroduce `window.confirm` or treat Promises as booleans.

## No explanatory UI

- Interfaces must be self-evident through layout, hierarchy, headings, concise control labels, placeholders, and state badges — not explained with prose.
- Do not add introductory paragraphs, usage tutorials, behavioral caveats, or policy recaps under panel/section headings (`<h2>`, `<h3>`), inside dialogs (`description`), or beneath idle inputs and buttons.
- Keep card/button subtitles optional and scannable (short domain/provider tags or concise noun phrases), never multi-clause sentences or internal protocol/architecture jargon.
- Keep empty states factual and brief (e.g., `暂无邮件`, `选择一封邮件`) without instructions telling users where or how to click.
- Surface irreversible-action risks and side effects only at the moment of action inside `ConfirmDialog` or an active high-risk confirmation form, never as permanent background lectures on resting screens.
- Narrow exceptions: active errors/recovery prompts (`Notice role="alert"`, idempotency keys, live state facts) and mandatory external OAuth/legal scope disclosures immediately preceding third-party consent (kept as concise as compliant). See `docs/DEVELOPMENT_STANDARD.md` section 13.

## Effective code lines

- Effective lines exclude blank lines, comment-only lines, and lines wholly inside multiline comments.
- A line containing code plus an inline comment still counts.
- The language-aware checker result wins over manual counting.
- Target about 150 effective lines per file; 100-250 is the recommended range.
- 251-500 lines is acceptable when the file still owns one clear responsibility.
- 501-700 lines is a soft exception requiring a current, exact, independently approved exception record.
- 701-1500 lines is mandatory split territory for new or modified files.
- More than 1500 lines is a hard violation and cannot be waived.
- The policy covers handwritten production code, tests, scripts, styles, UI components, migrations, and executable configuration included by the machine policy.
- Do not game the policy with generated formatting, arbitrary file slicing, forwarding-only fragments, or vague `common`, `utils`, and `helpers` buckets.

## Legacy debt and ratchet

- The baseline records existing oversized files; it does not declare them well-designed.
- An unchanged oversized baseline file may remain temporarily in ratchet mode.
- Do not add a new responsibility to an oversized legacy file. Put the responsibility in a cohesive module, normally at or below 500 effective lines, and leave only minimal wiring in the legacy file.
- A narrow correctness, security, compatibility, or wiring fix may remain in place when extraction would increase risk, but avoid net growth.
- A file at or below 700 lines before a task may not cross above 700 because of that task.
- Once an oversized baseline file changes, it must be reduced to 700 lines or fewer before completion.
- Every new or extracted file must be 700 lines or fewer; 500 remains the normal maximum and about 150 remains the target.

## Split boundaries

- Split by responsibility, dependency direction, state ownership, invariants, or resource lifetime rather than equal line ranges.
- Keep domain types and serialization separate from input parsing and validation when they evolve independently.
- Keep business rules and state transitions separate from network, database, filesystem, process, and provider adapters.
- Keep runtime lifecycle and background worker ownership separate from request handlers.
- Keep UI state/effects separate from reusable presentation components and API adapters.
- Split test fixtures, assertion helpers, and integration harnesses when they have independent ownership.
- Preserve stable public facades when moving internals reduces migration risk.

## Required workflow

1. Measure affected files before designing the change.
2. Identify whether the task adds a responsibility to an existing oversized file.
3. Add characterization or regression tests before moving behavior.
4. Make the smallest responsibility-based extraction that satisfies the task.
5. Run `node --test scripts/tests/effective-code-lines.test.mjs`.
6. Run `node scripts/effective-code-lines.mjs --mode ratchet`.
7. Run the task-relevant build and tests, then inspect `git diff --check` and the scoped Git diff.
8. Batch independent reads, plan module boundaries before coding, and run targeted type and line checks during iteration. Run required full builds once per completed slice. Run `npm run ui:sync` from `service/cloudflare` when the design library changes, before testing its consumers. Verify the current checkout and branch first; never copy a detached checkout's older policy over this file.

## Exceptions

- Exceptions apply only to files with 501-700 effective lines and never to files above 700.
- Each exception must record path, exact effective lines, exact source hash, one cohesive responsibility, why further splitting would be harmful, owner, independent approver, review date, and concrete tests.
- Source changes invalidate the recorded hash and require either reduction to 500 or fewer lines or a freshly reviewed exact exception.
- AI agents must not invent approvers, approvals, dates, hashes, or test results.
- Time pressure, historical size, framework conventions, or difficulty are not valid exception reasons.

## Completion evidence

- Report the checker mode and summary, relevant tests/builds, and any remaining unchanged baseline debt.
- Do not claim the repository is fully strict-clean while `--mode strict` still reports violations.
- The rollback point created before introducing this policy is the annotated tag `stable-20260903-pre-effective-lines-migration`.
