#!/usr/bin/env python3
"""
Convert NTSA Compliance HTML documents into high-resolution, beautifully styled Microsoft Word (.docx) files.
"""

import os
import sys
import re
from bs4 import BeautifulSoup, NavigableString, Tag
import docx
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
from docx.enum.section import WD_ORIENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

# Color palette (Legal Luxury Navy & Gold)
NAVY = RGBColor(11, 37, 69)       # #0B2545
MID_BLUE = RGBColor(30, 58, 138)   # #1E3A8A
DARK_SLATE = RGBColor(30, 41, 59)  # #1E293B
GOLD = RGBColor(212, 175, 55)      # #D4AF37
EMERALD = RGBColor(22, 101, 52)    # #166534
GRAY_TEXT = RGBColor(71, 85, 105)  # #475569
BORDER_GRAY = "CBD5E1"
BG_LIGHT_GRAY = "F8FAFC"
BG_NAVY = "0B2545"

def set_cell_background(cell, color_hex):
    """Set background color of a table cell."""
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement('w:shd')
    shd.set(qn('w:val'), 'clear')
    shd.set(qn('w:color'), 'auto')
    shd.set(qn('w:fill'), color_hex)
    tcPr.append(shd)

def set_cell_margins(cell, top=100, bottom=100, left=150, right=150):
    """Set inner margins (padding) of a cell in dxa (1 pt = 20 dxa)."""
    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = OxmlElement('w:tcMar')
    for m, val in [('w:top', top), ('w:bottom', bottom), ('w:left', left), ('w:right', right)]:
        node = OxmlElement(m)
        node.set(qn('w:w'), str(val))
        node.set(qn('w:type'), 'dxa')
        tcMar.append(node)
    tcPr.append(tcMar)

def set_cell_border(cell, **kwargs):
    """
    Set cell borders.
    kwargs: top, bottom, left, right
    values: dict(sz=12, val='single', color='0B2545', space='0')
    """
    tcPr = cell._tc.get_or_add_tcPr()
    tcBorders = OxmlElement('w:tcBorders')
    for edge in ('top', 'left', 'bottom', 'right'):
        edge_data = kwargs.get(edge)
        if edge_data:
            tag = 'w:{}'.format(edge)
            element = OxmlElement(tag)
            element.set(qn('w:val'), edge_data.get('val', 'single'))
            element.set(qn('w:sz'), str(edge_data.get('sz', 4)))
            element.set(qn('w:space'), '0')
            element.set(qn('w:color'), edge_data.get('color', 'auto'))
            tcBorders.append(element)
    tcPr.append(tcBorders)

def add_styled_paragraph(doc, text="", style=None, space_after=4, space_before=0, line_spacing=1.15, align=WD_ALIGN_PARAGRAPH.LEFT):
    p = doc.add_paragraph(style=style)
    p.paragraph_format.space_after = Pt(space_after)
    p.paragraph_format.space_before = Pt(space_before)
    p.paragraph_format.line_spacing = line_spacing
    p.alignment = align
    return p

def format_inline(parent_p, node, default_font_size=Pt(10), default_color=DARK_SLATE, is_bold=False, is_italic=False):
    """Recursively process inline elements (strong, em, u, span, text)."""
    if isinstance(node, NavigableString):
        text = str(node)
        if not text:
            return
        run = parent_p.add_run(text)
        run.font.name = 'Times New Roman'
        run.font.size = default_font_size
        run.font.color.rgb = default_color
        run.bold = is_bold
        run.italic = is_italic
        return

    if not isinstance(node, Tag):
        return

    tag_name = node.name.lower()
    cur_bold = is_bold or (tag_name in ['strong', 'b'])
    cur_italic = is_italic or (tag_name in ['em', 'i'])
    cur_color = default_color

    # Color detection from inline style
    style_attr = node.get('style', '')
    if 'color:' in style_attr:
        if '#0b2545' in style_attr.lower():
            cur_color = NAVY
        elif '#1e3a8a' in style_attr.lower():
            cur_color = MID_BLUE
        elif '#166534' in style_attr.lower() or 'green' in style_attr.lower():
            cur_color = EMERALD
        elif '#d4af37' in style_attr.lower() or 'gold' in style_attr.lower():
            cur_color = GOLD
        elif '#64748b' in style_attr.lower() or '#475569' in style_attr.lower():
            cur_color = GRAY_TEXT

    # Badge detection
    classes = node.get('class', [])
    if 'badge-success' in classes or 'badge-approved' in classes:
        cur_bold = True
        cur_color = EMERALD
    elif 'badge-pending' in classes:
        cur_bold = True
        cur_color = RGBColor(133, 77, 14)

    if tag_name == 'br':
        parent_p.add_run('\n')
        return

    for child in node.children:
        format_inline(parent_p, child, default_font_size, cur_color, cur_bold, cur_italic)

def convert_html_to_docx(html_path, docx_path):
    print(f"Processing: {html_path} -> {docx_path}")
    with open(html_path, 'r', encoding='utf-8', errors='ignore') as f:
        html_content = f.read()

    soup = BeautifulSoup(html_content, 'html.parser')
    doc = docx.Document()

    # Detect orientation from @page in style
    is_landscape = False
    style_tag = soup.find('style')
    if style_tag and 'size: A4 landscape' in style_tag.text:
        is_landscape = True

    section = doc.sections[0]
    if is_landscape:
        section.orientation = WD_ORIENT.LANDSCAPE
        section.page_width = Inches(11.69)
        section.page_height = Inches(8.27)
        section.top_margin = Inches(0.5)
        section.bottom_margin = Inches(0.5)
        section.left_margin = Inches(0.5)
        section.right_margin = Inches(0.5)
    else:
        section.orientation = WD_ORIENT.PORTRAIT
        section.page_width = Inches(8.27)
        section.page_height = Inches(11.69)
        section.top_margin = Inches(0.7)
        section.bottom_margin = Inches(0.7)
        section.left_margin = Inches(0.7)
        section.right_margin = Inches(0.7)

    # Document Header & Footer
    header = section.header
    header_p = header.paragraphs[0]
    header_p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    doc_title = soup.title.string.strip() if soup.title else "CABI FAST AFRICA LIMITED | NTSA COMPLIANCE"
    h_run = header_p.add_run(f"CABI FAST AFRICA LIMITED | {doc_title[:55]}")
    h_run.font.name = 'Times New Roman'
    h_run.font.size = Pt(8)
    h_run.font.color.rgb = GRAY_TEXT

    footer = section.footer
    footer_p = footer.paragraphs[0]
    footer_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    f_run = footer_p.add_run("Official Statutory Filing Copy — Mwangi Mungai Law Advocates Endorsed")
    f_run.font.name = 'Times New Roman'
    f_run.font.size = Pt(8)
    f_run.font.color.rgb = GRAY_TEXT

    body = soup.find('body')
    if not body:
        body = soup

    def process_container(container, target_doc):
        for elem in container.children:
            if isinstance(elem, NavigableString):
                text = str(elem).strip()
                if text:
                    p = add_styled_paragraph(target_doc, space_after=4)
                    format_inline(p, elem)
                continue

            if not isinstance(elem, Tag):
                continue

            tag_name = elem.name.lower()

            # Page break
            if 'page-break' in elem.get('class', []) or 'page-break-before: always' in elem.get('style', ''):
                target_doc.add_page_break()
                continue

            # Headings
            if tag_name == 'h1':
                p = add_styled_paragraph(target_doc, space_before=10, space_after=4, align=WD_ALIGN_PARAGRAPH.CENTER)
                p.paragraph_format.keep_with_next = True
                format_inline(p, elem, default_font_size=Pt(14), default_color=NAVY, is_bold=True)
                continue

            if tag_name == 'h2':
                p = add_styled_paragraph(target_doc, space_before=8, space_after=3, align=WD_ALIGN_PARAGRAPH.LEFT)
                p.paragraph_format.keep_with_next = True
                format_inline(p, elem, default_font_size=Pt(11.5), default_color=MID_BLUE, is_bold=True)
                continue

            if tag_name == 'h3':
                p = add_styled_paragraph(target_doc, space_before=6, space_after=2, align=WD_ALIGN_PARAGRAPH.LEFT)
                p.paragraph_format.keep_with_next = True
                format_inline(p, elem, default_font_size=Pt(10.5), default_color=NAVY, is_bold=True)
                continue

            if tag_name == 'h4':
                p = add_styled_paragraph(target_doc, space_before=4, space_after=2, align=WD_ALIGN_PARAGRAPH.LEFT)
                p.paragraph_format.keep_with_next = True
                format_inline(p, elem, default_font_size=Pt(10), default_color=DARK_SLATE, is_bold=True)
                continue

            # Paragraphs
            if tag_name == 'p':
                align = WD_ALIGN_PARAGRAPH.LEFT
                align_style = elem.get('style', '')
                if 'text-align: center' in align_style or 'center' in elem.get('class', []):
                    align = WD_ALIGN_PARAGRAPH.CENTER
                elif 'text-align: right' in align_style:
                    align = WD_ALIGN_PARAGRAPH.RIGHT
                elif 'text-align: justify' in align_style:
                    align = WD_ALIGN_PARAGRAPH.JUSTIFY

                p = add_styled_paragraph(target_doc, space_after=4, align=align)
                format_inline(p, elem, default_font_size=Pt(9.5 if is_landscape else 10), default_color=DARK_SLATE)
                continue

            # Lists
            if tag_name in ['ul', 'ol']:
                idx = 1
                for li in elem.find_all('li', recursive=False):
                    p = add_styled_paragraph(target_doc, space_after=2, align=WD_ALIGN_PARAGRAPH.LEFT)
                    p.paragraph_format.left_indent = Inches(0.25)
                    bullet = f"{idx}. " if tag_name == 'ol' else "• "
                    r = p.add_run(bullet)
                    r.font.name = 'Times New Roman'
                    r.font.size = Pt(10)
                    r.font.bold = True
                    r.font.color.rgb = NAVY
                    format_inline(p, li, default_font_size=Pt(10), default_color=DARK_SLATE)
                    idx += 1
                continue

            # Tables
            if tag_name == 'table':
                rows = elem.find_all('tr')
                if not rows:
                    continue

                max_cols = max(len(tr.find_all(['th', 'td'])) for tr in rows)
                if max_cols == 0:
                    continue

                table = target_doc.add_table(rows=len(rows), cols=max_cols)
                table.alignment = WD_TABLE_ALIGNMENT.CENTER
                table.autofit = False

                for row_idx, tr in enumerate(rows):
                    cells = tr.find_all(['th', 'td'])
                    is_header_row = (row_idx == 0 and tr.find('th') is not None) or bool(tr.find('th'))
                    table_row = table.rows[row_idx]

                    for col_idx, cell_node in enumerate(cells):
                        if col_idx >= max_cols:
                            break
                        docx_cell = table_row.cells[col_idx]
                        docx_cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER

                        # Set cell styling
                        if is_header_row:
                            set_cell_background(docx_cell, BG_NAVY)
                            set_cell_margins(docx_cell, top=80, bottom=80, left=100, right=100)
                            set_cell_border(docx_cell,
                                bottom=dict(sz=6, color='0B2545'),
                                top=dict(sz=6, color='0B2545'),
                                left=dict(sz=4, color='CBD5E1'),
                                right=dict(sz=4, color='CBD5E1'))
                            p = docx_cell.paragraphs[0]
                            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                            format_inline(p, cell_node, default_font_size=Pt(8.5 if is_landscape else 9), default_color=RGBColor(255, 255, 255), is_bold=True)
                        else:
                            bg_color = BG_LIGHT_GRAY if (row_idx % 2 == 1) else "FFFFFF"
                            set_cell_background(docx_cell, bg_color)
                            set_cell_margins(docx_cell, top=60, bottom=60, left=80, right=80)
                            set_cell_border(docx_cell,
                                bottom=dict(sz=4, color='CBD5E1'),
                                top=dict(sz=4, color='CBD5E1'),
                                left=dict(sz=4, color='CBD5E1'),
                                right=dict(sz=4, color='CBD5E1'))
                            p = docx_cell.paragraphs[0]
                            p.alignment = WD_ALIGN_PARAGRAPH.LEFT
                            format_inline(p, cell_node, default_font_size=Pt(7.5 if is_landscape else 9), default_color=DARK_SLATE)
                target_doc.add_paragraph().paragraph_format.space_after = Pt(4)
                continue

            # Special Styled Boxes (Stamp box, Legal Header Box, Header Banner)
            classes = elem.get('class', [])
            is_special_box = any(c in classes for c in ['legal-header-box', 'header-banner', 'stamp-box', 'law-firm-footer', 'exec-box'])
            if is_special_box:
                tbl = target_doc.add_table(rows=1, cols=1)
                tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
                cell = tbl.cell(0, 0)
                set_cell_background(cell, BG_LIGHT_GRAY)
                set_cell_margins(cell, top=140, bottom=140, left=180, right=180)
                set_cell_border(cell,
                    top=dict(sz=10, color='0B2545'),
                    bottom=dict(sz=10, color='0B2545'),
                    left=dict(sz=10, color='0B2545'),
                    right=dict(sz=10, color='0B2545'))
                # Clear empty default paragraph
                p0 = cell.paragraphs[0]
                first = True
                for child in elem.children:
                    if isinstance(child, NavigableString):
                        t = str(child).strip()
                        if t:
                            p = p0 if first else cell.add_paragraph()
                            first = False
                            p.paragraph_format.space_after = Pt(2)
                            p.paragraph_format.line_spacing = 1.15
                            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                            format_inline(p, child, default_font_size=Pt(9.5), default_color=NAVY, is_bold=True)
                    elif isinstance(child, Tag):
                        p = p0 if first else cell.add_paragraph()
                        first = False
                        p.paragraph_format.space_after = Pt(2)
                        p.paragraph_format.line_spacing = 1.15
                        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                        format_inline(p, child, default_font_size=Pt(9.5), default_color=NAVY)
                target_doc.add_paragraph().paragraph_format.space_after = Pt(4)
                continue

            # General Div / Section
            process_container(elem, target_doc)

    process_container(body, doc)
    doc.save(docx_path)
    file_size_kb = os.path.getsize(docx_path) / 1024
    print(f"SUCCESS: Saved {docx_path} ({file_size_kb:.1f} KB)")

def main():
    import glob
    html_files = sorted(glob.glob("compliance/ntsa/**/*.html", recursive=True))
    print(f"Found {len(html_files)} HTML files to convert.")

    converted = 0
    for hf in html_files:
        # Ignore manifest html if generated
        docx_path = os.path.splitext(hf)[0] + ".docx"
        try:
            convert_html_to_docx(hf, docx_path)
            converted += 1
        except Exception as e:
            print(f"ERROR converting {hf}: {e}", file=sys.stderr)
            import traceback
            traceback.print_exc()

    print(f"\nFinished converting {converted}/{len(html_files)} files to .docx.")

if __name__ == '__main__':
    main()
