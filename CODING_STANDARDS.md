# Coding standards

Read at review time (the `code-review` skill's Standards axis), on top of `CLAUDE.md`.
These are judgement calls no linter or test can enforce on its own; tooling-enforced
rules (ESLint, Stylelint, tsc) are not repeated here. Each rule names the check the
reviewer looks for in the diff.

## A save in flight blocks every submit path

While a save request is pending, every way to submit that form is blocked: each
`button[type="submit"]` inside it (the 沖煮 / 品鑑 form has two: `#f-save` and the
desktop score panel's) and implicit Enter submission, which follows the first submit
button. A form gains a submit path → the in-flight guard covers it in the same diff.

Check: a test presses submit twice (or two different submit buttons) during one pending
request and sees exactly one request.

Why: 沖煮 / 品鑑 ids come from the server, so a second POST is a second record (#169).

## Navigation and history changes are tested on every entry path

Code that intercepts navigation (`hashchange`, link clicks, `beforeunload`) or calls
`history.pushState` / `replaceState` is tested on each way the user can arrive there:

- an in-app link click (tab bar, back link);
- Back / Forward, where the hash has already changed when the code runs;
- a second navigation while a confirm dialog from the first is still open.

Cancel leaves the history stack with no overwritten and no duplicated entry; confirm
renders the destination even when the hash already equals it (no `hashchange` fires).

Check: tests exist for all three paths, and they assert `location.hash`, the rendered
view and `history.length`.

Why: the 沖煮 / 品鑑 leave prompt took three review rounds, one per path (#169).

## Shared module state is reset where every view mounts

A module-level object that several views keep using across mounts (for example
`adjustState`, mounted by every form through `initAdjustmentWidget`) is reset field by
field in that common init. The view that writes a field relies on the init to clear it,
so the next view starts clean whichever view came before. Objects a view replaces whole
on mount (`state.currentForm`) are outside this rule.

Check: for every field of a shared object the diff writes, find the line in the common
init that resets it, and a test that mounts another view after the writing one and sees
the reset value.

Why: after viewing an old 杯測 cup, `adjustState.legacyCup` stayed set, and the next
new 沖煮 form opened with all 8 rows disabled (#183).

## Work after an `await` belongs to the page that started it

After an `await` the user may be on another page. `local/guard-after-await` (ESLint) stops
`navigate()`, `renderRoute()` and `root.innerHTML =` without a check in between; the reviewer looks
at the rest: writing into a form, mounting a widget, appending to a list, and two overlapping
requests where the older one answers last.

Check: a test leaves the page (or starts a second request) before the first response arrives, and
sees the new page untouched.

Why: PRs #6, #58, #138 and #192 each fixed one more case of this.

## UI changes match the issue's design source and the author's decisions

A diff that changes what the user sees matches the issue's 「設計來源」 line as amended
by the owner's 「作者決定」 comments (convention in `docs/agents/issue-tracker.md`).

Check: open the design source and the 「作者決定」 comments; each visible difference
from them is listed under Deviations in the PR, with the reason.

Why: #173 was first built without the #169 Design artifact; glow, borders and palette
then changed several times, and only the author's comments on the issue kept track.
