#!/usr/bin/env python3
"""Convert a markdown summary into a presentation-style PDF.

Visual style matches the existing fpdf2 slide decks in this workspace
(enlicitide_ppt.py, andromeda_shock2_pptx.py, etc.):
  - Dark navy background  (10, 15, 36)
  - Deep blue title bar   (20, 80, 160)  height 36 mm at top of each slide
  - Section header bars   (40, 100, 180) height 9 mm, white label
  - Body text             (220, 230, 245) 13pt
  - Bullet prefix  '- '   indent x=18
  - Accent / callout bar  bg (30, 45, 80), text (255, 180, 50) centred
  - A4 Landscape 297 x 210 mm, auto_page_break off
"""
import sys
import re
from fpdf import FPDF

# ── colours ───────────────────────────────────────────────────────────────────
BG          = (10,  15,  36)
TITLE_BAR   = (20,  80, 160)
HEADER_BAR  = (40, 100, 180)
ACCENT_BG   = (30,  45,  80)
ACCENT_TEXT = (255, 180,  50)
WHITE       = (255, 255, 255)
SUBTITLE_C  = (180, 210, 255)
BODY_TEXT   = (220, 230, 245)
SUB_TEXT    = (160, 180, 210)
BLUE_LIGHT  = ( 96, 165, 250)

# Cycle of header-bar colours for ### sections (matches workspace palette)
H3_COLORS = [
    HEADER_BAR,           # default blue
    (153,  27,  27),      # red
    ( 21, 128,  61),      # green
    (100,  50, 150),      # purple
    (180, 100,  20),      # amber
    ( 20, 100, 150),      # teal
]

# ── page constants ────────────────────────────────────────────────────────────
W, H        = 297, 210
MARGIN_L    = 12
BODY_W      = W - MARGIN_L * 2    # 273 mm
TITLE_H     = 36
BODY_START  = TITLE_H + 6         # y = 42
BOTTOM_STOP = 196


# ── helpers ───────────────────────────────────────────────────────────────────

def clean(text):
    emoji = re.compile(
        "[\U00002000-\U0000206F\U00002190-\U000021FF\U00002300-\U000023FF"
        "\U00002460-\U000024FF\U00002500-\U000025FF\U00002600-\U000027BF"
        "\U0000FE00-\U0000FE0F\U0000200D\U0000FE0F"
        "\U0001F000-\U0001FFFF]+", flags=re.UNICODE)
    t = emoji.sub('', text)
    for src, dst in [
        ('\u2013', '-'), ('\u2014', '-'), ('\u2019', "'"), ('\u2018', "'"),
        ('\u201c', '"'), ('\u201d', '"'), ('\u2265', '>='), ('\u2264', '<='),
        ('\u00b2', '2'), ('\u03b2', 'beta'), ('\u03b1', 'alpha'),
        ('\u2192', '->'), ('\u00b7', '-'), ('\u00b0', 'deg'), ('\u00b1', '+/-'),
        ('\u03bc', 'u'), ('\u2248', '~'), ('\u00d7', 'x'),
    ]:
        t = t.replace(src, dst)
    return t


def strip_md(text):
    text = re.sub(r'\*\*(.+?)\*\*', r'\1', text)
    text = re.sub(r'\*(.+?)\*',     r'\1', text)
    text = re.sub(r'\[(.+?)\]\(.+?\)', r'\1', text)
    text = re.sub(r'`(.+?)`',       r'\1', text)
    return text.strip()


# ── PDF class ─────────────────────────────────────────────────────────────────

class PresPDF(FPDF):
    def __init__(self):
        super().__init__(orientation='L', unit='mm', format='A4')
        self.set_auto_page_break(False)

    # ── shared primitives ─────────────────────────────────────────────────────

    def draw_bg(self):
        self.set_fill_color(*BG)
        self.rect(0, 0, W, H, 'F')

    def draw_title_bar(self, title, sub=None):
        """Deep blue bar at top of every content slide."""
        self.set_fill_color(*TITLE_BAR)
        self.rect(0, 0, W, TITLE_H, 'F')
        self.set_font('Helvetica', 'B', 26)
        self.set_text_color(*WHITE)
        self.set_xy(MARGIN_L, 5)
        self.cell(BODY_W, 13, clean(title), align='L')
        if sub:
            self.set_font('Helvetica', '', 13)
            self.set_text_color(*SUBTITLE_C)
            self.set_xy(MARGIN_L, 20)
            self.cell(BODY_W, 10, clean(sub), align='L')

    def draw_header_bar(self, text, y, color=None):
        """Section-header bar inside slide body; returns y after bar."""
        c = color or HEADER_BAR
        self.set_fill_color(*c)
        self.rect(MARGIN_L, y, BODY_W, 9, 'F')
        self.set_font('Helvetica', 'B', 14)
        self.set_text_color(*WHITE)
        self.set_xy(MARGIN_L + 3, y + 1)
        self.cell(BODY_W - 6, 7, clean(text), align='L')
        return y + 9

    def draw_accent_bar(self, text, y, color=None):
        """Callout / key-takeaway bar; returns y after bar."""
        c = color or ACCENT_TEXT
        self.set_fill_color(*ACCENT_BG)
        self.rect(MARGIN_L, y, BODY_W, 14, 'F')
        self.set_font('Helvetica', 'B', 11)
        self.set_text_color(*c)
        self.set_xy(MARGIN_L + 3, y + 3)
        self.cell(BODY_W - 6, 8, clean(text), align='C')
        return y + 14

    def draw_bullet(self, text, x, y, fs=13, color=None):
        """Bullet line; returns new y. Silently skips if no room."""
        c = color or BODY_TEXT
        line_h = round(fs * 0.58, 1)
        chars_per_line = max(1, int((BODY_W - (x - MARGIN_L) - 5) / (fs * 0.44)))
        n_lines = max(1, (len(text) + chars_per_line - 1) // chars_per_line)
        if y + n_lines * line_h + 2 > BOTTOM_STOP:
            return y
        self.set_text_color(*c)
        self.set_font('Helvetica', '', fs)
        self.set_xy(x, y)
        self.cell(5, line_h, '-')
        self.set_xy(x + 5, y)
        self.multi_cell(BODY_W - (x - MARGIN_L) - 5, line_h, clean(text))
        return self.get_y() + 1

    def draw_sub_bullet(self, text, x, y, fs=11):
        return self.draw_bullet(text, x + 8, y, fs=fs, color=SUB_TEXT)

    def draw_body_text(self, text, x, y, fs=12):
        line_h = round(fs * 0.58, 1)
        chars_per_line = max(1, int((BODY_W - (x - MARGIN_L)) / (fs * 0.44)))
        n_lines = max(1, (len(text) + chars_per_line - 1) // chars_per_line)
        if y + n_lines * line_h + 2 > BOTTOM_STOP:
            return y
        self.set_text_color(*BODY_TEXT)
        self.set_font('Helvetica', '', fs)
        self.set_xy(x, y)
        self.multi_cell(BODY_W - (x - MARGIN_L), line_h, clean(text))
        return self.get_y() + 2

    # ── cover slide ───────────────────────────────────────────────────────────

    def render_cover(self, title, subtitle_lines):
        self.add_page()
        self.draw_bg()
        # blue block covering upper 60% of slide
        self.set_fill_color(*TITLE_BAR)
        self.rect(0, 0, W, round(H * 0.60), 'F')
        # thin accent strip on left edge
        self.set_fill_color(*BLUE_LIGHT)
        self.rect(0, 0, 5, H, 'F')
        # main title – centred vertically in blue block
        self.set_font('Helvetica', 'B', 34)
        self.set_text_color(*WHITE)
        self.set_xy(15, H * 0.12)
        self.multi_cell(W - 20, 14, clean(title), align='C')
        # subtitle lines below the blue block
        self.set_font('Helvetica', '', 13)
        self.set_text_color(*SUBTITLE_C)
        y = H * 0.64
        for _, text in subtitle_lines[:4]:
            t = clean(strip_md(text))
            if not t:
                continue
            self.set_xy(20, y)
            self.multi_cell(W - 40, 7, t, align='C')
            y = self.get_y() + 2
            if y > H - 20:
                break
        # bottom accent bar
        self.set_fill_color(*ACCENT_BG)
        self.rect(0, H - 14, W, 14, 'F')

    # ── content slide ─────────────────────────────────────────────────────────

    def render_content_slide(self, slide, slide_num, total):
        self.add_page()
        self.draw_bg()
        self.draw_title_bar(slide.title, slide.sub)

        y = BODY_START
        h3_count = 0

        for typ, text in slide.lines:
            if y >= BOTTOM_STOP:
                break

            if typ == 'blank':
                y += 3
                continue

            if typ == 'h3':
                y += 2
                color = H3_COLORS[h3_count % len(H3_COLORS)]
                h3_count += 1
                y = self.draw_header_bar(text, y, color=color) + 3
                continue

            if typ == 'bullet':
                y = self.draw_bullet(text, MARGIN_L + 2, y, fs=13)
                continue

            if typ == 'sub_bullet':
                y = self.draw_sub_bullet(text, MARGIN_L + 2, y, fs=11)
                continue

            if typ == 'text':
                y = self.draw_body_text(text, MARGIN_L + 2, y, fs=12)
                continue

            if typ == 'blockquote':
                if y + 14 <= BOTTOM_STOP:
                    y = self.draw_accent_bar(text, y)
                continue

        # slide number – bottom right
        self.set_font('Helvetica', '', 9)
        self.set_text_color(100, 120, 160)
        self.set_xy(W - MARGIN_L - 24, H - 8)
        self.cell(20, 5, f'{slide_num} / {total}', align='R')


# ── markdown parser ───────────────────────────────────────────────────────────

class Slide:
    def __init__(self, title, sub=None):
        self.title = title
        self.sub   = sub
        self.lines = []   # list of (type, text)


def parse_markdown(md_lines):
    cover_title = ''
    cover_lines = []
    slides      = []
    current     = None

    for raw in md_lines:
        line = raw.rstrip('\n')
        c    = line.strip()

        # H1 → cover title
        if re.match(r'^# [^#]', line):
            cover_title = strip_md(line[2:])
            continue

        # H2 → new slide
        if line.startswith('## '):
            heading = strip_md(line[3:])
            # split "Title — Subtitle" on em/en-dash
            parts = re.split(r'\s*[—–]\s*', heading, maxsplit=1)
            current = Slide(parts[0], parts[1] if len(parts) > 1 else None)
            slides.append(current)
            continue

        def add(typ, txt):
            (current.lines if current else cover_lines).append((typ, txt))

        if line.startswith('### '):
            add('h3', strip_md(line[4:]))
        elif re.match(r'^\s{2,}-\s', line):
            add('sub_bullet', strip_md(re.sub(r'^\s+-\s+', '', line)))
        elif line.startswith('- '):
            add('bullet', strip_md(line[2:]))
        elif line.startswith('> '):
            add('blockquote', strip_md(line[2:]))
        elif c == '---':
            add('blank', '')
        elif c:
            add('text', strip_md(c))
        else:
            add('blank', '')

    return cover_title, cover_lines, slides


# ── main ──────────────────────────────────────────────────────────────────────

def md_to_presentation_pdf(input_path, output_path):
    with open(input_path, 'r', encoding='utf-8') as f:
        lines = f.readlines()

    cover_title, cover_lines, slides = parse_markdown(lines)

    pdf   = PresPDF()
    total = len(slides)

    pdf.render_cover(cover_title or 'Summary', cover_lines)

    for i, slide in enumerate(slides, start=1):
        pdf.render_content_slide(slide, i, total)

    pdf.output(output_path)
    print(f'Saved: {output_path} ({total + 1} slides)')


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print('Usage: md_to_presentation_pdf.py <input.md> <output.pdf>')
        sys.exit(1)
    md_to_presentation_pdf(sys.argv[1], sys.argv[2])
