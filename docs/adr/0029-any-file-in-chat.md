# ADR 0029 — Any file in an enrollment's chat

**Status:** accepted · **Date:** 2026-12-08 · **Decided by:** the owner, 2026-12-08 («ايا كان»; «انه يبعت اي حاجة ويكون
ليها حجم»; «موافق على خطة يوم»; «موافق على الكل» on the batch's conflict check) · **Amends:** constitution R-SEC-4 and
R-SEC-5, SRS FR-SESS-7, FR-SESS-8, FR-SESS-13, §7 and RISK-02, ERD §15 rule 47 · **Rests on:** SRS DEC-129;
`specs/004-sessions/tasks.md` T086 to T089

## Context

R-SEC-5 refused every image in chat, by extension or by content, and decision 12 of `specs/004-sessions/plan.md` let a
party send a PDF or UTF-8 text only. The owner lifted both: a party may send any file, limited by its size alone.

The constitution's Governance asks that an amendment removing a prohibition records what replaces its protection.

## Decision

**Lifted.** R-SEC-5 (its id retained, marked superseded), FR-SESS-8's refusal of images, and plan decision 12.

**What replaces it:**

| Danger | What holds it now |
|---|---|
| A file that runs in a browser (HTML, SVG, a script) | The content decides the type. Every type but PDF, JPEG and PNG is stored and served as `application/octet-stream`, a download, whatever its name (R-SEC-4 as amended) |
| A photo that tells where its sender lives | A JPEG or PNG is re-encoded without its metadata before it is stored, and refused when it cannot be read |
| A file reaching a stranger | Unchanged: the two parties of one enrollment, of one gender by the server's records; a private key and a signed link that expires (R-SEC-3) |
| An unwanted image, or a harmful file | The report (ADR 0015). Inside that open report or dispute the administrator may now open the file, one audit entry per opening (FR-SESS-13 as amended) |
| A gap found after the launch | The attachments switch, `chat_attachments_enabled`: off, the server takes no new file at once, with no release |
| A server filled with files | Unchanged: `upload_max_bytes`, `rate_limit_upload`; a photo takes its turn in the process's one image line |

## Consequences

- **Accepted.** A document with macros, or a malicious program, can be sent between two parties: it is handed over as a
  download, never opened by the platform. A HEIC or WebP photo and a video keep their metadata, the place included; a
  photo taken by the app's own camera button is a JPEG and is always cleaned. There is no block between users: the chat
  belongs to an enrollment, and the report answers it («احنا عندنا بداله الابلاغ لان احنا مش شات عام ده شات تبع
  اشتراك»; ADR 0015).
- **Data.** `chat_messages.attachment_mime` admits `image/jpeg`, `image/png` and `application/octet-stream`; `text/plain`
  stays for the rows older than this decision.
- **Left for v1.1.** Choosing which types may be sent; a photo drawn inside the conversation.
- **Version.** The constitution's version line is left to the integration's version pass (`tracks-coordination.md` §3).
