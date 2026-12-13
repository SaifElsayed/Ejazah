# ADR 0030 — The new look: the Claude app's component shapes on the platform's own tokens

**Status:** accepted · **Date:** 2026-12-12 · **Decided by:** the owner, from 2026-12-09 to 2026-12-12, made formal by his «ابدأ ضيف التصميم» of 2026-12-12 · **Amends:** [ADR 0002](0002-arabic-first-rtl-design-system.md), [ADR 0020](0020-design-files-in-the-repository.md) D1, D3 and D7; `docs/design/design.md`, `components.md`, `screens.md`; SRS DEC-130 to DEC-146

## Context

On 2026-12-09 the owner judged the app's look weak and asked for it to be improved a lot. Three whole new
looks with new colours and fonts were rejected the same day. His brief became: the platform's own colours
and fonts, each in its own place; every element where it is today; and the component shapes of the Claude
phone app (buttons, rows, sheets, choices, menus, curves) — «مجرد تغيير اشكال الحاجات بس الالوان هي هي
والحاجات فنفس اماكنها».

The new look was drawn as a mock-up (a Claude artifact, slug `f29bcb44-0ac9-4a12-93a5-ef60b0e32289`)
over four days, 248 frames for both roles, beside today's look for comparison. Its source is
`ejazah-tools\redesign-claude-shapes\` (`tpl.html`'s `.n` rules, `app.js`'s `NEW` and `NO` maps, the frames
marked `nw:1`; `node build.js` writes `out/index.html`). The rule changes it carried are recorded in the
SRS (DEC-130 to DEC-146); this record decides the look only.

## Decision

### D1 — Shapes from the Claude app, values from our tokens

Sizes were measured on the Claude app: the main button 44, a small button 36, a list row 46, the tab bar
58; a small control keeps a 44 touch area. Every card is one size, «A»: padding 12 × 14, title 15, body 13,
avatar 40, search field 40. The next-session card and the cards under it are about a quarter smaller than
the first drawing (day 18, time 15). Sheets have no drag handle: ✕, their «إلغاء» or Android's back closes
them; a tall sheet keeps its title, one summary line and its button fixed, and the rest scrolls (the booking
sheet takes 92 % of the screen). Small menus have a thin edge, a light shadow in light mode, none in dark,
and no appear animation. The tab bar is a floating rounded capsule; its icons are one drawing each, grey
outline when inactive and the same drawing filled green when active; three are drawn for the platform
(«مساران», «اشتراكاتي», «طلابي») in Lucide's stroke, and home is the logo's mark in a circle. Code boxes
have a medium grey 1.5 px border and a green 2 px border on the active box. A focused field has one green
border, nothing around it. A status is a colour and a word, never a dot.

### D2 — One meaning per colour

No new colour is added except one: a lighter red for dark mode only, reaching at least 4.5:1, because the
dark red text read 3.1:1 (the owner's answer of 2026-12-12). Every colour has one meaning:

| Colour | Means                                                                                       |
| ------ | ------------------------------------------------------------------------------------------- |
| Green  | an action, the active or chosen item, the session now, what succeeded                       |
| Gold   | the ijazah and the chain only (the «مُجاز» mark, the ijazah track, the certificate)         |
| Orange | something the user must do, a deadline, an outcome not yet settled that may go against them |
| Red    | an error, a failure, something that will not come back                                      |
| Grey   | information, something settled, empty states, plain notes                                   |

Avatars, list icons, empty-state icons and the bell are grey; large amounts are the text colour; the time
left before a session is grey; green on the homes is kept for the session's moment and the actions.

### D3 — The fonts ship with the app

IBM Plex Sans Arabic, Inter and Amiri Quran, named by the tokens since ADR 0002, are bundled and loaded by
the app; until now it showed the phone's own font.

### D4 — Where the look's source lives

The mock-up is the reference for R1 onward and is copied into the repository by R1 (`docs/design/redesign/`,
the frames as built HTML plus `tpl.html` and `app.js`), so the repository stays the source (ADR 0020 D3).
The 183 boards of ADR 0020 remain the reference for any screen the new look did not draw. A value in the
mock-up reaches the app only through `packages/tokens/tokens.json` and the primitives (ADR 0020 D1,
002 FR-206); the mock-up's CSS is never copied into the app.

### D5 — Requirements still come from the SRS

The mock-up is a drawing, not a requirement source: a behaviour it shows enters the app only through a
recorded decision (the SRS, a spec, a task line). What the owner decided is in DEC-130 to DEC-146.

## Consequences

- R1 builds the tokens, the fonts and the primitives first; the screens follow in later batches, each
  from its frames.
- Today's look is replaced, not kept beside the new one in the app.
- The colour roles are written into `docs/design/design.md`, and a component takes its colour from its
  meaning (`accent`, `warning`, `danger`, …).
- Display counts (how many cards a summary page shows, 20 per load on a full page) are code constants,
  written in `docs/design/screens.md`.
