# ADR 0002 — Arabic-first, RTL-default design system

**Status:** accepted

**Amended 2026-12-12 ([ADR 0030](0030-the-new-look.md)).** The type ramp is now shipped with the app: IBM Plex Sans Arabic, Inter and Amiri Quran are bundled and loaded (until then the phone showed its own font). The component shapes follow the Claude phone app on these tokens, each colour has one meaning, and dark mode gains one lighter red (ADR 0030 D1–D3).

## Context
The audience reads Arabic. Treating RTL as a mirror of an LTR design produces
cramped type, wrong-side affordances and broken numerals.

## Decision
Arabic is the source locale and RTL is the default direction. Tokens carry an
Arabic type ramp with its own line heights, plus a separate Quranic face for
ayah text. Layout code uses start and end helpers rather than left and right.

## Consequences
- English is a translation, and is allowed to look like one.
- Every primitive is verified in both directions before it ships.
