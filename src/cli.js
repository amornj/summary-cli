#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { execFileSync, spawnSync } from 'node:child_process';

const VERSION = '0.1.0';

const MODEL_ALIASES = {
  opus: 'anthropic/claude-opus-4-6',
  'sonnet-4.6': 'anthropic/claude-sonnet-4-6',
  'gemini-3.1-pro-preview': 'google/gemini-3.1-pro-preview',
  'gemini-3.1-pro': 'google/gemini-3.1-pro-preview',
  'gemini-2.5-pro': 'google/gemini-2.5-pro',
  'gemini-2.5-flash': 'google/gemini-2.5-flash',
};

const DEFAULTS = {
  model: 'gemini-3.1-pro-preview',
  obsidianPath: '/Users/home/projects/obsidian/journal',
};

const READER_EMAIL = 'amornj@library.readwise.io';
const MD_TO_PDF = '/Users/home/.openclaw/workspace/md_to_pdf.py';
const MD_TO_PRES_PDF = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'scripts', 'md_to_presentation_pdf.py');
const YT_DLP = '/Library/Frameworks/Python.framework/Versions/3.13/bin/yt-dlp';

// ── helpers ──────────────────────────────────────────────────────────────────

function resolveModel(model) {
  return MODEL_ALIASES[model] || model;
}

function sanitize(text) {
  return String(text || '').replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();
}

function datestamp() {
  return new Date().toISOString().slice(0, 10);
}

function printHelp() {
  console.log(`summary-cli v${VERSION}

Usage:
  summary-cli --pdf <path>
  summary-cli --url <youtube-or-podcast-url>

Inputs:
  --pdf <path>      Extract text from a PDF file
  --url <url>       YouTube video or podcast URL

Options:
  --title <text>    Override the output title
  --model <name>    Model alias (default: ${DEFAULTS.model})
  --help            Show this help

Available model aliases:
  ${Object.keys(MODEL_ALIASES).join(', ')}

What it does (two independent pipelines):
  1. Summary pipeline:
       source → AI summary (markdown) → save to Obsidian → presentation PDF → email Reader
  2. Idea-loop pipeline:
       source (original) → idea-loop strategy → simple PDF → email Reader
`);
}

// ── source loading ────────────────────────────────────────────────────────────

function extractPdfText(pdfPath) {
  try {
    return execFileSync('pdftotext', [pdfPath, '-'], {
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
    });
  } catch (err) {
    return `[PDF SOURCE]\n${pdfPath}\n\nExtraction failed: ${err.message}`;
  }
}

function cleanVtt(vttText) {
  const lines = vttText.split(/\r?\n/);
  const out = [];
  const seen = new Set();
  for (let line of lines) {
    line = line.trim();
    if (!line || line.startsWith('WEBVTT') || line.startsWith('Kind:') ||
        line.startsWith('Language:') || line.includes('-->')) continue;
    line = line.replace(/<[^>]+>/g, '')
               .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
               .replace(/\s+/g, ' ').trim();
    if (!line || seen.has(line)) continue;
    seen.add(line);
    out.push(line);
  }
  return out.join('\n');
}

function loadMediaSource(url, label) {
  const ytArgsBase = ['--js-runtimes', 'node'];
  const tmpBase = path.join('/tmp', `summary-cli-${Date.now()}`);
  try {
    const metaJson = execFileSync(
      YT_DLP,
      [...ytArgsBase, '--dump-json', '--skip-download', url],
      { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }
    );
    const meta = JSON.parse(metaJson);
    execFileSync(
      YT_DLP,
      [...ytArgsBase, '--write-auto-sub', '--sub-lang', 'en', '--skip-download',
       '--sub-format', 'vtt', '-o', tmpBase, url],
      { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }
    );
    const vttPath = `${tmpBase}.en.vtt`;
    const transcript = fs.existsSync(vttPath) ? cleanVtt(fs.readFileSync(vttPath, 'utf8')) : '';
    const text = [
      `[${label} SOURCE]`,
      `Title: ${meta.title || ''}`,
      `Channel: ${meta.channel || meta.uploader || ''}`,
      `Duration: ${meta.duration_string || meta.duration || ''}`,
      `URL: ${url}`,
      '',
      'Description:',
      (meta.description || '').slice(0, 4000),
      '',
      'Transcript:',
      transcript.slice(0, 20000),
    ].join('\n');
    return { text, meta, title: meta.title || '' };
  } catch (err) {
    return {
      text: `[${label} SOURCE]\nURL: ${url}\n\nExtraction failed: ${err.message}`,
      meta: null,
      title: '',
    };
  }
}

function isYouTubeUrl(url) { return /youtube\.com|youtu\.be/.test(url); }
function isPodcastUrl(url) { return /spotify\.com|podcasts\.apple\.com|apple\.com\/.*podcast|rss|feed|substack\.com/.test(url); }

function loadSource(opts) {
  if (opts.pdf) {
    const text = extractPdfText(opts.pdf);
    const title = path.basename(opts.pdf, path.extname(opts.pdf));
    return { text, sourceType: 'pdf', title };
  }
  if (opts.url) {
    if (isYouTubeUrl(opts.url)) {
      const src = loadMediaSource(opts.url, 'YOUTUBE');
      return { text: src.text, sourceType: 'youtube', title: src.title };
    }
    if (isPodcastUrl(opts.url)) {
      const src = loadMediaSource(opts.url, 'PODCAST');
      return { text: src.text, sourceType: 'podcast', title: src.title };
    }
    // generic URL — treat as podcast-style
    const src = loadMediaSource(opts.url, 'AUDIO');
    return { text: src.text, sourceType: 'audio', title: src.title };
  }
  return null;
}

// ── model call ────────────────────────────────────────────────────────────────

function callModel(prompt, opts) {
  const model = resolveModel(opts.model);
  const attempts = [
    () => spawnSync('acpx', ['exec', '--model', model], {
      input: prompt, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024,
    }),
    () => (model.startsWith('anthropic/') || opts.model.includes('opus') || opts.model.includes('sonnet'))
      ? spawnSync('claude', ['--print', '--permission-mode', 'bypassPermissions'], {
          input: prompt, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024,
        })
      : null,
    () => spawnSync('gemini', ['-p', prompt], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }),
  ];
  for (const run of attempts) {
    const res = run();
    if (!res) continue;
    if (res.status === 0 && res.stdout?.trim()) {
      return res.stdout.trim().replace(/^MCP issues detected\..*?(\n|$)/gm, '').trim();
    }
  }
  return null;
}

// ── summary pipeline ──────────────────────────────────────────────────────────

function buildSummaryPrompt(sourceText, sourceType) {
  const sourceLabel = sourceType === 'youtube' ? 'YouTube video'
    : sourceType === 'podcast' ? 'podcast episode'
    : sourceType === 'pdf' ? 'PDF document'
    : 'source';

  return `You are a precise summarizer. Summarize the following ${sourceLabel} into clean, structured markdown.

Requirements:
- Start with a single H1 title (# Title)
- Use H2 sections (## Section Name) for each major topic
- Use bullet points for key points within sections
- Be concise but complete — capture every important claim, finding, or argument
- Do not editorialize; report what the source says
- Do not add commentary or caveats about the summarization process
- Output markdown only

Source:
${sourceText.slice(0, 20000)}`;
}

function generateSummary(sourceText, sourceType, opts) {
  console.error('Generating summary...');
  const prompt = buildSummaryPrompt(sourceText, sourceType);
  const result = callModel(prompt, opts);
  if (result) return result;
  // minimal fallback
  return `# Summary\n\nModel call failed. Source excerpt:\n\n${sourceText.slice(0, 500)}`;
}

function saveObsidian(markdown, title, obsidianPath) {
  fs.mkdirSync(obsidianPath, { recursive: true });
  const safe = sanitize(title);
  const filename = `${datestamp()}_${safe || 'summary'}.md`;
  const outPath = path.join(obsidianPath, filename);
  fs.writeFileSync(outPath, markdown, 'utf8');
  return outPath;
}

function makePresentationPdf(mdPath, pdfPath) {
  try {
    execFileSync('python3', [MD_TO_PRES_PDF, mdPath, pdfPath], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// ── idea-loop pipeline ────────────────────────────────────────────────────────

function runIdeaLoop(sourceText, opts) {
  console.error('Running idea-loop strategy...');
  const model = resolveModel(opts.model);
  const ideaLoopBin = 'idea-loop';
  const args = ['strategy', '--stdin', '--model', opts.model || DEFAULTS.model];

  const res = spawnSync(ideaLoopBin, args, {
    input: sourceText,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });

  if (res.status === 0 && res.stdout?.trim()) {
    return res.stdout.trim();
  }

  // fallback: call model directly with idea-loop strategy prompt
  console.error('idea-loop CLI failed, falling back to direct model call...');
  const prompt = buildIdeaLoopFallbackPrompt(sourceText);
  const result = callModel(prompt, opts);
  return result || `# Idea Loop — Strategy\n\nBoth idea-loop CLI and model fallback failed.\n\nSource excerpt:\n\n${sourceText.slice(0, 500)}`;
}

function buildIdeaLoopFallbackPrompt(sourceText) {
  return `You are running idea-loop in strategy mode.

Run the loop as an actual critical-thinking machine:
- Feynman = explain the topic simply and accurately
- Socrates / grill-me = question assumptions, weak inferences, hidden leaps, and missing evidence
- Chomsky = step outside the claim and map the hidden system shaping it
- Musk subtraction / first principles = remove conventions and assumptions until only essentials remain

Use this output schema:
1. Raw Situation
2. What Problem Are You Actually Trying to Solve?
3. Feynman Model
4. Socratic Pressure Test
5. Chomsky Structural Analysis
6. Musk Subtraction Test
7. Minimal Operating Plan
8. Stronger / More Robust Plan
9. What Not to Do
10. Clearest Next Move

Return markdown only.

Source input:
${sourceText.slice(0, 18000)}`;
}

function makeSimplePdf(mdPath, pdfPath) {
  try {
    execFileSync('python3', [MD_TO_PDF, mdPath, pdfPath], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// ── email ─────────────────────────────────────────────────────────────────────

function sendToReader(pdfPath, subject, bodyNote) {
  try {
    execFileSync(
      'gog',
      ['gmail', 'send',
       '--account', 'amornj@gmail.com',
       '--to', READER_EMAIL,
       '--subject', subject,
       '--body-file', '-',
       '--attach', pdfPath],
      {
        input: `${bodyNote}\n`,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      }
    );
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// ── arg parsing ───────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const args = [...argv];
  const opts = { model: DEFAULTS.model };

  while (args.length) {
    const token = args.shift();
    if (!token) continue;
    if (token === '--help' || token === '-h') { opts.help = true; continue; }
    const next = () => {
      const v = args.shift();
      if (!v) throw new Error(`Missing value for ${token}`);
      return v;
    };
    if (token === '--pdf') { opts.pdf = next(); continue; }
    if (token === '--url' || token === '--URL') { opts.url = next(); continue; }
    if (token === '--title') { opts.title = next(); continue; }
    if (token === '--model') { opts.model = next(); continue; }
    // bare URL
    if (/^https?:\/\//.test(token)) { opts.url = token; continue; }
  }

  return opts;
}

// ── main ──────────────────────────────────────────────────────────────────────

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.help) {
    printHelp();
    return;
  }

  if (!opts.pdf && !opts.url) {
    printHelp();
    process.exitCode = 1;
    return;
  }

  // ── 1. Load source ──────────────────────────────────────────────────────────
  console.error('Loading source...');
  const source = loadSource(opts);
  if (!source || !source.text.trim()) {
    console.error('Error: could not load source text.');
    process.exitCode = 1;
    return;
  }

  const title = opts.title || source.title || 'Summary';
  const safeTitle = sanitize(title);
  const tmpDir = '/tmp';

  console.error(`Source type: ${source.sourceType}`);
  console.error(`Title: ${title}`);

  // ── PIPELINE 1: Summary ─────────────────────────────────────────────────────

  // 2. Generate summary markdown
  const summaryMarkdown = generateSummary(source.text, source.sourceType, opts);

  // 3. Save to Obsidian
  const obsidianPath = saveObsidian(summaryMarkdown, title, DEFAULTS.obsidianPath);
  console.error(`Saved to Obsidian: ${obsidianPath}`);

  // 4. Convert summary → presentation PDF
  const summaryMdPath = path.join(tmpDir, `${safeTitle}-summary.md`);
  const summaryPdfPath = path.join(tmpDir, `${safeTitle}-summary-presentation.pdf`);
  fs.writeFileSync(summaryMdPath, summaryMarkdown, 'utf8');

  console.error('Creating presentation PDF...');
  const presResult = makePresentationPdf(summaryMdPath, summaryPdfPath);
  if (!presResult.ok) {
    console.error(`Warning: presentation PDF failed: ${presResult.error}`);
  }

  // 5. Send presentation PDF to Reader
  if (presResult.ok) {
    console.error('Sending presentation PDF to Reader...');
    const sendResult = sendToReader(
      summaryPdfPath,
      `[Summary] ${title}`,
      `Summary presentation for: ${title}`
    );
    if (sendResult.ok) {
      console.error(`Sent presentation PDF: ${summaryPdfPath}`);
    } else {
      console.error(`Warning: email failed: ${sendResult.error}`);
    }
  }

  // ── PIPELINE 2: Idea-loop (uses original source, not summary) ──────────────

  // 6. Run idea-loop strategy on original source text
  const ideaLoopOutput = runIdeaLoop(source.text, opts);

  // 7. Convert idea-loop output → simple PDF
  const ideaMdPath = path.join(tmpDir, `${safeTitle}-idea-loop.md`);
  const ideaPdfPath = path.join(tmpDir, `${safeTitle}-idea-loop.pdf`);
  fs.writeFileSync(ideaMdPath, ideaLoopOutput, 'utf8');

  console.error('Creating idea-loop PDF...');
  const simpleResult = makeSimplePdf(ideaMdPath, ideaPdfPath);
  if (!simpleResult.ok) {
    console.error(`Warning: idea-loop PDF failed: ${simpleResult.error}`);
  }

  // 8. Send idea-loop PDF to Reader
  if (simpleResult.ok) {
    console.error('Sending idea-loop PDF to Reader...');
    const sendResult = sendToReader(
      ideaPdfPath,
      `[Idea Loop] ${title}`,
      `Idea-loop strategy analysis for: ${title}`
    );
    if (sendResult.ok) {
      console.error(`Sent idea-loop PDF: ${ideaPdfPath}`);
    } else {
      console.error(`Warning: email failed: ${sendResult.error}`);
    }
  }

  // ── Done ────────────────────────────────────────────────────────────────────
  console.error('');
  console.error('Done.');
  console.error(`  Obsidian note:      ${obsidianPath}`);
  if (presResult.ok)  console.error(`  Presentation PDF:  ${summaryPdfPath}`);
  if (simpleResult.ok) console.error(`  Idea-loop PDF:     ${ideaPdfPath}`);
  console.error(`  Both sent to:      ${READER_EMAIL}`);
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
