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
