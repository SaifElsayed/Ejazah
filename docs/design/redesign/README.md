# docs/design/redesign

The new look (ADR 0030): the mock-up drawn from 2026-12-09 to 2026-12-12, copied here by
`specs/002-identity/tasks.md` T199 so that the repository stays the source (ADR 0020 D3, ADR 0030 D4).
It is the reference for every screen it draws; `../frames/` stays the reference for the rest.

| File               | What                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `index.html`       | The built frames: 248, both roles, the new look beside today's. Open it in a browser.                                    |
| `cert-preview.png` | The certificate preview `index.html` shows.                                                                              |
| `tpl.html`         | The page and the new look's rules (the `.n` rules); `index.html` is built from it.                                       |
| `app.js`           | The frames: every screen, its states and its frame name (the `NEW` and `NO` maps; `nw:1` marks a frame of the new look). |

The mock-up is the Claude artifact with the slug `f29bcb44-0ac9-4a12-93a5-ef60b0e32289`. Its source is
`ejazah-tools\redesign-claude-shapes\` on the owner's machine (`tpl.html`, `app.js`, `build.js`,
`ds/ijazah/`). To rebuild `index.html`, run there:

```bash
node build.js        # writes out/index.html from tpl.html, app.js and ds/ijazah/
```

then copy `out/index.html`, `out/cert-preview.png`, `tpl.html` and `app.js` here again.

Two differences from the source, both from T199:

- A frame's name says «حلقة» where the source says «جلسة» (every form: «الجلسة», «جلسات», «الجلسات»),
  in `app.js` and in the copy of it inside `index.html` (nine names, the same in both). Frame names are
  names, not words of the app (SRS DEC-130). The words drawn inside the frames are the mock-up's, as drawn.
- Nothing else is changed.

A value in the mock-up reaches the app only through `packages/tokens/tokens.json` and the primitives
(ADR 0020 D1, ADR 0030 D4); its CSS is never copied into the app. The mock-up is a drawing, not a
requirement source (ADR 0030 D5): a behaviour it shows enters the app only through a recorded decision.

Like `../frames/`, these files are design assets, not source: `eslint.config.js` does not read
`docs/**`, and `source/tools/lint.js` reads `../frames/` only.
