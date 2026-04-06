# CLAUDE.md

## Project

`summary-cli` is a CLI tool that runs two independent pipelines on a source (PDF, YouTube, podcast) and delivers two PDFs to Readwise Reader.

## Two pipelines — keep them independent

### Pipeline 1: Summary
```
source → AI summary markdown → Obsidian journal → presentation PDF → Reader
```

### Pipeline 2: Idea-loop
```
source (original) → idea-loop strategy → simple PDF → Reader
```

**Critical rule**: Pipeline 2 must use the raw source text, never the summary markdown. This is the most important invariant in the codebase.

## Entry point

- `src/cli.js` — single-file CLI, ESM, no dependencies beyond Node built-ins

## Key constants (src/cli.js)

- `READER_EMAIL` — `amornj@library.readwise.io`
- `MD_TO_PDF` — `~/.openclaw/workspace/md_to_pdf.py` (simple A4 PDF, shared with idea-loop)
- `MD_TO_PRES_PDF` — `scripts/md_to_presentation_pdf.py` (presentation-style PDF, bundled here)
- `DEFAULTS.obsidianPath` — `/Users/home/projects/obsidian/journal`
- `DEFAULTS.model` — `gemini-3.1-pro-preview`

## Presentation PDF style

`scripts/md_to_presentation_pdf.py` uses fpdf2 with the same visual language as the existing workspace slide decks (`enlicitide_ppt.py`, `andromeda_shock2_pptx.py`):

- Dark navy background `(10, 15, 36)`
- Deep blue title bar `(20, 80, 160)`, height 36 mm
- Coloured section header bars (9 mm) for `###` headings, cycling palette
- Body text `(220, 230, 245)` at 13pt, bullet prefix `- `
- Accent/callout bar for `>` blockquotes: bg `(30, 45, 80)`, text `(255, 180, 50)`
- A4 landscape 297 × 210 mm, `set_auto_page_break(False)`

Do not change the colour palette without checking against the existing workspace decks.

## Model call chain

`acpx exec --model <model>` → `claude --print --permission-mode bypassPermissions` → `gemini -p`

First successful stdout wins. Same chain as `idea-loop`.

## Source loading

- PDF: `pdftotext <path> -` (poppler)
- YouTube / podcast: `yt-dlp --write-auto-sub --sub-lang en` + VTT cleaning
- Generic URL: treated as audio/media via yt-dlp

## Style

- Keep it simple and direct — no unnecessary abstraction
- Single-file CLI; only split if the file becomes unmanageable
- Optimize for practical use by Amornj
