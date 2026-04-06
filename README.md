# summary-cli

A CLI tool that runs two independent pipelines on any PDF, YouTube video, or podcast URL — producing a summary presentation and a critical-thinking analysis, both sent to Readwise Reader.

## Install

```bash
cd /Users/home/projects/summary-cli
npm link
```

## Usage

```bash
summary-cli --pdf <path/to/file.pdf>
summary-cli --url <youtube-or-podcast-url>
summary-cli --url <url> --title "My Title" --model gemini-2.5-pro
```

## What it does

Every run produces **two PDFs**, both emailed to `amornj@library.readwise.io`.

### Pipeline 1 — Summary

```
source → AI summary (markdown) → Obsidian journal → presentation PDF → Reader
```

- Extracts text from the source (pdftotext / yt-dlp)
- Generates a structured markdown summary via AI model
- Saves markdown to `/Users/home/projects/obsidian/journal/YYYY-MM-DD_Title.md`
- Converts to a landscape presentation-style PDF (dark navy, slide-per-section)
- Emails with subject `[Summary] Title`

### Pipeline 2 — Idea-loop

```
source (original, not the summary) → idea-loop strategy → simple PDF → Reader
```

- Feeds the **raw source** directly into `idea-loop strategy`
- Converts output to a simple A4 PDF
- Emails with subject `[Idea Loop] Title`

The two pipelines are fully independent — the idea-loop pass never sees the summary markdown.

## Options

| Flag | Description |
|---|---|
| `--pdf <path>` | Extract text from a local PDF |
| `--url <url>` | YouTube video or podcast/audio URL |
| `--title <text>` | Override the output title |
| `--model <name>` | Model alias (default: `gemini-3.1-pro-preview`) |
| `--help` | Show help |

### Model aliases

| Alias | Model |
|---|---|
| `opus` | claude-opus-4-6 |
| `sonnet-4.6` | claude-sonnet-4-6 |
| `gemini-3.1-pro-preview` | gemini-3.1-pro-preview (default) |
| `gemini-2.5-pro` | gemini-2.5-pro |
| `gemini-2.5-flash` | gemini-2.5-flash |

## Project structure

```
summary-cli/
  src/
    cli.js                      # main CLI entry point
  scripts/
    md_to_presentation_pdf.py   # landscape presentation PDF generator (fpdf2)
  package.json
```

The simple PDF (Pipeline 2) uses the shared `md_to_pdf.py` from `~/.openclaw/workspace/`.
