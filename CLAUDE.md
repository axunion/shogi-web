# Project Rules

## Testing

- `pnpm check` (Biome + `tsc -b`) covers lint and typecheck; `pnpm test` (Vitest) the
  unit tests.
- `e2e/` (Playwright, `pnpm test:e2e`) holds only golden paths worth protecting against
  future regressions — add a spec when one is introduced or changed, not for every UI
  change you happen to verify by hand. Prefer a flow with real evidence it can break
  (a past incident in git history) over one that merely seems important.

Two kinds of checking stay separate here:

- **Structural correctness** — state transitions, notation output, rendered structure —
  belongs in `pnpm test` / `pnpm test:e2e` and runs as part of every verification pass.
- **Subjective judgment** — "does this look right", spacing, color, feel — no assertion
  can reliably check it, and forcing it into a script is slow and still misses what a
  human catches at a glance. This stays a live check at `pnpm dev`; don't try to
  automate it away.

## Product character

- A browser-only shogi game against a local WASM engine (YaneuraOu) or face to face on
  one screen: no server, mobile and desktop layouts, light and dark themes.
- Direction: calm Japanese tone — wood-grain board and pieces, a Mincho display font —
  with console-game feel (moves slide, captures fade, the result arrives as a stamp).
  `docs/ui-design.md` is the source of truth.
- Avoids: hamburger menus, spacing/radius/motion values outside the tokens in
  `src/index.css`, ignoring `prefers-reduced-motion`, tap targets under 44px on touch.

## Project facts

- Test: `pnpm test` (Vitest)
- Typecheck: `pnpm exec tsc -b`
- Lint: `pnpm exec biome check .` (`pnpm check` runs lint and typecheck together)
- E2E: `pnpm test:e2e` (Playwright, Chromium) — engine launch failure on the title
  screen, face-to-face controls, landscape-phone board/stand fit, game and screen
  restore after reload
- Enforced by: lefthook — pre-commit runs Biome with autofix on staged files; pre-push
  runs `pnpm check` and `pnpm test`. CI (`.github/workflows/ci.yml`, on pushes to
  main and pull requests) runs `pnpm check`, `pnpm test`, and `pnpm test:e2e`.
- Tests live in `src/**/*.test.ts` next to the module they cover, and `e2e/*.spec.ts`;
  new tests follow the neighbouring files.
- Risk areas: `src/domain/` — shogi rules, SFEN and notation; a subtle bug allows
  illegal moves or corrupts the kifu. `src/state/` — game store, persistence and
  restore; a bug loses or corrupts a game in progress, and stored data is read back as
  untrusted input. `src/engine/` — USI protocol boundary with the WASM worker and the
  cross-origin isolation the engine needs (`vite.config.ts`, `public/_headers`); a bug
  breaks or stalls the AI opponent.
- Conventions: this file's sections, `docs/ui-design.md` (UI source of truth), design
  tokens in `src/index.css`, `biome.json`, the `gen-domain-test` skill for domain/state
  tests
- External APIs to look up rather than recall: solid-js, @kobalte/core, lucide-solid,
  @mizarjp/yaneuraou.k-p (USI / Emscripten module), Vite, Vitest, Playwright, Biome
  (versions pinned in `package.json`)
- Running the app: `pnpm dev` serves http://localhost:5173 with the COOP/COEP headers
  the engine needs; no seed data or login.

## Workflow

- Every behavior change starts with a test that fails without it; then implement until
  it passes. Before each commit, run the test, typecheck, and lint commands above in
  full, not just the tests near the change, plus E2E when the change touches a flow it
  covers, and commit only when all pass. Fix the cause; never weaken a check or a test's
  intent.
- Before committing anything beyond a trivial change, run the `reviewer` agent without
  asking, telling it the task and, when `/brief` set them, the current milestone's
  done-conditions. Trivial means a typo, a config tweak, or a few lines outside the risk
  areas that change no public interface or rendered screen; when in doubt, it isn't.
  Resolve every blocking finding and re-run reviewer until none remain; answer a finding
  you judge wrong with the reason instead of a change. Weigh non-blocking findings
  yourself.
- When the change touches rendered UI, check it with `/run` while implementing; before
  review, save screenshots of the screens, states, and viewports its visual criteria
  name (agreed in `/brief`, or with the user otherwise), outside the repository, and
  give reviewer the criteria and the paths.
- Long or multi-step tasks: propose `/brief`, which agrees the goal and done-conditions
  and produces a `/goal` condition that runs this loop for each milestone.
- Implementation always stays in this conversation. Use the built-in `Explore` agent for
  codebase search and `researcher` for the external APIs listed above.
