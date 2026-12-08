"""Membangun PDF berhalaman (A5) berilustrasi dari model konten yang sama dengan EPUB."""
import json, os, re
from reportlab.lib.pagesizes import A5
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (BaseDocTemplate, PageTemplate, Frame, Paragraph, Spacer,
                                Image as RLImage, Table, TableStyle, PageBreak, NextPageTemplate,
                                KeepTogether, Flowable)
from PIL import Image as PILImage

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..'))
IMGDIR = os.path.join(ROOT, 'images')
OUT = os.path.join(ROOT, 'Sejarah-Dunia-dan-Nusantara.pdf')

F = '/usr/share/fonts/truetype/dejavu/'
pdfmetrics.registerFont(TTFont('Serif', F + 'DejaVuSerif.ttf'))
pdfmetrics.registerFont(TTFont('SerifB', F + 'DejaVuSerif-Bold.ttf'))
pdfmetrics.registerFontFamily('Serif', normal='Serif', bold='SerifB', italic='Serif', boldItalic='SerifB')

INK = colors.HexColor('#1c1a17')
SEPIA = colors.HexColor('#8a6a45')
GOLD = colors.HexColor('#b08d3e')
DEEP = colors.HexColor('#1f3a52')
BLUE = colors.HexColor('#24506f')
RUST = colors.HexColor('#7a4a2c')
GREY = colors.HexColor('#6f6353')

PW, PH = A5
MARGIN = 15 * mm
CW = PW - 2 * MARGIN

S = {
    'body': ParagraphStyle('body', fontName='Serif', fontSize=8.9, leading=13.1, alignment=TA_JUSTIFY,
                           spaceAfter=3.0, textColor=INK, firstLineIndent=9),
    'body0': ParagraphStyle('body0', fontName='Serif', fontSize=8.9, leading=13.4, alignment=TA_JUSTIFY,
                            spaceAfter=3.2, textColor=INK),
    'h1': ParagraphStyle('h1', fontName='SerifB', fontSize=17, leading=21, textColor=DEEP,
                         spaceAfter=7, spaceBefore=2),
    'h1c': ParagraphStyle('h1c', fontName='SerifB', fontSize=17, leading=21, textColor=DEEP,
                          spaceAfter=7, alignment=TA_CENTER),
    'h2': ParagraphStyle('h2', fontName='SerifB', fontSize=11.4, leading=14.6, textColor=BLUE,
                         spaceBefore=9, spaceAfter=3.4),
    'h3': ParagraphStyle('h3', fontName='SerifB', fontSize=9.6, leading=12.6, textColor=RUST,
                         spaceBefore=7, spaceAfter=2.4),
    'h4': ParagraphStyle('h4', fontName='SerifB', fontSize=9, leading=12, textColor=colors.HexColor('#4a4a4a'),
                         spaceBefore=5, spaceAfter=1.6),
    'li': ParagraphStyle('li', fontName='Serif', fontSize=8.6, leading=12.2, alignment=TA_JUSTIFY,
                         textColor=INK, leftIndent=11, bulletIndent=3, spaceAfter=1.6),
    'cap': ParagraphStyle('cap', fontName='Serif', fontSize=7.4, leading=10, textColor=GREY,
                          alignment=TA_CENTER, spaceBefore=3, spaceAfter=6),
    'tbl': ParagraphStyle('tbl', fontName='Serif', fontSize=6.9, leading=9.1, textColor=INK),
    'tblh': ParagraphStyle('tblh', fontName='SerifB', fontSize=6.9, leading=9.1, textColor=INK),
}


def fit(path, maxw, maxh):
    w, h = PILImage.open(path).size
    sc = min(maxw / w, maxh / h)
    return w * sc, h * sc


def image_figure(path, caption=None, maxh=95 * mm, maxw=CW):
    w, h = fit(path, maxw, maxh)
    items = [RLImage(path, width=w, height=h, hAlign='CENTER')]
    if caption:
        items.append(Paragraph(caption, S['cap']))
    else:
        items.append(Spacer(1, 4))
    return items


def make_table(rows):
    if not rows:
        return None
    ncol = max(len(r) for r in rows)
    data = [[Paragraph(c or '', S['tblh'] if i == 0 else S['tbl']) for c in r] for i, r in enumerate(rows)]
    widths = []
    for ci in range(ncol):
        lens = [len(r[ci]) for r in rows if ci < len(r)]
        avg = max(1, sum(lens) / max(1, len(lens)))
        widths.append(avg)
    tot = sum(widths)
    widths = [CW * w / tot for w in widths]
    t = Table(data, colWidths=widths, repeatRows=1, hAlign='LEFT')
    t.setStyle(TableStyle([
        ('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor('#c8bda6')),
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#efe6d2')),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LEFTPADDING', (0, 0), (-1, -1), 3), ('RIGHTPADDING', (0, 0), (-1, -1), 3),
        ('TOPPADDING', (0, 0), (-1, -1), 2.4), ('BOTTOMPADDING', (0, 0), (-1, -1), 2.4),
    ]))
    return t


CARD_TITLE = ParagraphStyle('ct', fontName='SerifB', fontSize=9.8, leading=12.6, textColor=DEEP,
                            spaceBefore=1, spaceAfter=2)
CARD_KICK = ParagraphStyle('ck', fontName='SerifB', fontSize=6.2, leading=8, textColor=colors.HexColor('#a8553f'))
CARD_TEXT = ParagraphStyle('cx', fontName='Serif', fontSize=8.1, leading=11.6, textColor=colors.HexColor('#3a342b'))


def concept_box(b):
    w, h = fit(os.path.join(IMGDIR, b['src']), 66 * mm, 42 * mm)
    img = RLImage(os.path.join(IMGDIR, b['src']), width=w, height=h)
    inner = [[Paragraph('PENGERTIAN', CARD_KICK)],
             [Paragraph(esc(b.get('title', '')), CARD_TITLE)],
             [Paragraph(esc(b.get('def', '')), CARD_TEXT)],
             [Spacer(1, 3)],
             [img]]
    cell = Table(inner, colWidths=[CW - 16])
    cell.setStyle(TableStyle([('LEFTPADDING', (0, 0), (-1, -1), 0), ('RIGHTPADDING', (0, 0), (-1, -1), 0),
                              ('TOPPADDING', (0, 0), (-1, -1), 0), ('BOTTOMPADDING', (0, 0), (-1, -1), 1)]))
    box = Table([[cell]], colWidths=[CW])
    box.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#f7f0e0')),
        ('BOX', (0, 0), (-1, -1), 0.5, colors.HexColor('#d8c9a8')),
        ('LINEBEFORE', (0, 0), (0, -1), 2.6, GOLD),
        ('LEFTPADDING', (0, 0), (-1, -1), 7), ('RIGHTPADDING', (0, 0), (-1, -1), 7),
        ('TOPPADDING', (0, 0), (-1, -1), 6), ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
    ]))
    return KeepTogether([box, Spacer(1, 6)])


class HRule(Flowable):
    def __init__(self, width, thickness=1.4, color=GOLD):
        Flowable.__init__(self)
        self.width, self.thickness, self.color = width, thickness, color
        self.height = thickness

    def draw(self):
        self.canv.setStrokeColor(self.color)
        self.canv.setLineWidth(self.thickness)
        x = (CW - self.width) / 2
        self.canv.line(x, 0, x + self.width, 0)


def esc(s):
    return (s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;'))


def flow_blocks(blocks, concept_width=0.74):
    """Alirkan blok konten; judul tidak pernah tertinggal sendirian di dasar halaman."""
    out = []
    i = 0
    n = len(blocks)
    while i < n:
        b = blocks[i]
        k = b['k']
        nxt = blocks[i + 1] if i + 1 < n else None
        if k in ('h2', 'h3') and nxt is not None and nxt['k'] == 'table':
            head = Paragraph(esc(b['t']), S['h2'] if k == 'h2' else S['h3'])
            t = make_table(nxt['rows'])
            if t is not None:
                out.append(KeepTogether([head, Spacer(1, 2), t, Spacer(1, 6)]))
                i += 2
                continue
        if k == 'h2':
            out.append(Paragraph(esc(b['t']), S['h2']))
        elif k == 'h3':
            out.append(Paragraph(esc(b['t']), S['h3']))
        elif k == 'h4':
            out.append(Paragraph(esc(b['t']), S['h4']))
        elif k == 'p':
            out.append(Paragraph(esc(b['t']), S['body']))
        elif k in ('ul', 'ol'):
            for j, it in enumerate(b['items'], 1):
                mark = '•' if k == 'ul' else f'{j}.'
                out.append(Paragraph(f'{mark}&nbsp;&nbsp;{esc(it)}', S['li']))
            out.append(Spacer(1, 2))
        elif k == 'table':
            t = make_table(b['rows'])
            if t is not None:
                out.append(Spacer(1, 2))
                out.append(t)
                out.append(Spacer(1, 6))
        elif k == 'figure':
            out.append(Spacer(1, 2))
            out.append(concept_box(b))
        i += 1
    return out


# ---------------- page furniture ----------------
def deco_frames(canv, doc):
    w, h = canv._pagesize
    canv.saveState()
    canv.setStrokeColor(colors.HexColor('#d9ccb2'))
    canv.setLineWidth(0.6)
    canv.rect(8 * mm, 8 * mm, w - 16 * mm, h - 16 * mm)
    canv.setStrokeColor(colors.HexColor('#e8dcc4'))
    canv.setLineWidth(2.2)
    canv.rect(10.6 * mm, 10.6 * mm, w - 21.2 * mm, h - 21.2 * mm)
    n = canv.getPageNumber()
    if n > 3:
        canv.setFont('Serif', 7.2)
        canv.setFillColor(SEPIA)
        canv.drawCentredString(w / 2, 12.2 * mm, str(n))
    canv.restoreState()


def plain_frame(canv, doc):
    pass


def full_page_image(canv, doc, path):
    """Gambar penuh satu halaman (dipanggil lewat onPage khusus)."""
    canv.saveState()
    w, h = PILImage.open(path).size
    sc = min(PW / w, PH / h)
    canv.drawImage(path, (PW - w * sc) / 2, (PH - h * sc) / 2, w * sc, h * sc)
    canv.restoreState()


def map_page(path, caption):
    """Halaman lanskap berisi satu peta besar."""
    from reportlab.platypus import PageTemplate as _PT  # noqa
    w, h = fit(path, PH - 46 * mm, PW - 26 * mm - 12 * mm)
    img = RLImage(path, width=w, height=h, hAlign='CENTER')
    cap = Paragraph(caption, ParagraphStyle('mc', fontName='Serif', fontSize=8, leading=11,
                                            alignment=TA_CENTER, textColor=GREY))
    return [NextPageTemplate('map'), PageBreak(), img, Spacer(1, 3 * mm), cap,
            NextPageTemplate('text'), PageBreak()]


class Book(BaseDocTemplate):
    def __init__(self, fn):
        BaseDocTemplate.__init__(self, fn, pagesize=A5,
                                 leftMargin=MARGIN, rightMargin=MARGIN,
                                 topMargin=17 * mm, bottomMargin=18 * mm,
                                 title='Sejarah Dunia & Nusantara',
                                 author='Arena', subject='Sejarah dunia dan Nusantara',
                                 lang='id')
        frame = Frame(MARGIN, 18 * mm, CW, PH - 35 * mm, id='normal',
                      leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
        lw, lh = PH, PW
        lframe = Frame(16 * mm, 15 * mm, lw - 32 * mm, lh - 30 * mm, id='land',
                       leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
        self.addPageTemplates([
            PageTemplate(id='text', frames=[frame], onPage=deco_frames),
            PageTemplate(id='map', frames=[lframe], onPage=deco_frames, pagesize=(lw, lh)),
        ])


def normalize(story):
    """Gabungkan deretan PageBreak/NextPageTemplate agar tidak lahir halaman kosong."""
    out, run = [], []
    def flush():
        if not run:
            return
        breaks = [f for f in run if isinstance(f, PageBreak)]
        temps = [f for f in run if isinstance(f, NextPageTemplate)]
        out.extend(temps)
        if breaks:
            out.append(breaks[-1])
        run.clear()
    for f in story:
        if isinstance(f, (PageBreak, NextPageTemplate)):
            run.append(f)
        else:
            flush()
            out.append(f)
    flush()
    # buang PageBreak di awal dokumen
    while out and isinstance(out[0], (PageBreak, NextPageTemplate)):
        out.pop(0) if isinstance(out[0], PageBreak) else None
        if isinstance(out[0], PageBreak):
            out.pop(0)
            break
        break
    return out


def build():
    docs = json.load(open(os.path.join(HERE, 'content.json'), encoding='utf-8'))
    story = []

    # --- cover
    story.append(NextPageTemplate('text'))
    cw_, ch_ = fit(os.path.join(IMGDIR, 'cover.jpg'), CW, PH - 40 * mm)
    story.append(RLImage(os.path.join(IMGDIR, 'cover.jpg'), width=cw_, height=ch_, hAlign='CENTER'))
    story.append(PageBreak())

    # --- title page
    story.append(Spacer(1, 26 * mm))
    story.append(Paragraph('SEJARAH DUNIA', ParagraphStyle('t1', fontName='SerifB', fontSize=25,
                                                           leading=29, alignment=TA_CENTER, textColor=DEEP)))
    story.append(Paragraph('&amp; NUSANTARA', ParagraphStyle('t2', fontName='SerifB', fontSize=25,
                                                             leading=29, alignment=TA_CENTER, textColor=DEEP)))
    story.append(Spacer(1, 5 * mm))
    story.append(Paragraph('Buku Lengkap Peradaban dan Tokoh', S['cap']))
    story.append(Spacer(1, 12 * mm))
    story.append(Paragraph('Edisi berilustrasi — peta, ilustrasi setiap bab,<br/>kartu pengertian, dan 80 profil tokoh',
                           ParagraphStyle('t3', fontName='Serif', fontSize=8.6, leading=13,
                                          alignment=TA_CENTER, textColor=GREY)))
    story.append(PageBreak())

    # --- TOC
    story.append(Paragraph('Daftar Isi', S['h1']))
    cur_part = None
    toc_items = []
    for d in docs:
        if d['type'] == 'part':
            toc_items.append(Paragraph(f"<b>{esc(d['title'])}</b>",
                                       ParagraphStyle('tp', fontName='SerifB', fontSize=8.8, leading=12,
                                                      textColor=DEEP, spaceBefore=5)))
            cur_part = d
        elif d['type'] == 'chapter':
            toc_items.append(Paragraph(esc(d['title']),
                                       ParagraphStyle('tc', fontName='Serif', fontSize=8.2, leading=11.4,
                                                      leftIndent=9, textColor=INK)))
    story.extend(toc_items)

    # --- peta pembuka (halaman penuh)
    for src, cap in [('peta-dunia.jpg', 'Peta Dunia — lima benua peradaban dan jalur pertukaran.'),
                     ('peta-bagian.jpg', 'Empat simpul dunia: Mediterania, Jalur Sutra, Nusantara, Amerika.')]:
        story.extend(map_page(os.path.join(IMGDIR, src), cap))

    story.append(Paragraph('Daftar Peta &amp; Ilustrasi', S['h1']))
    story.append(Paragraph('Tujuh peta tematik, tujuh belas ilustrasi pembuka bab, dan tiga puluh satu kartu pengertian.',
                           S['body0']))
    for line in ['Peta Dunia', 'Peta Bagian', 'Peta Dunia Klasik (Mediterania)', 'Peta Jalur Sutra',
                 'Peta Afrika pra-kolonial', 'Peta Amerika pra-Columbus', 'Peta Nusantara']:
        story.append(Paragraph(f'•&nbsp;&nbsp;{line}', S['li']))
    story.append(Spacer(1, 4))
    story.append(Paragraph('Setiap bab dibuka dengan satu ilustrasi tematik; setiap konsep kunci disertai kartu pengertian.',
                           S['body']))
    story.append(PageBreak())

    MAPS = {
        'bab-04': [('peta-mediterania.jpg', 'Peta dunia klasik: Yunani, Roma, dan jaringan laut Mediterania.')],
        'bab-05': [('peta-sutra.jpg', 'Peta Jalur Sutra: dari Chang’an ke Antiokhia, lewat Asia Tengah.')],
        'bab-09': [('peta-afrika.jpg', 'Peta Afrika pra-kolonial: emas, garam, dan kota-kota tepi Sahara.')],
        'bab-10': [('peta-amerika.jpg', 'Peta Amerika pra-Columbus: Maya, Tenochtitlan, dan jalan Inka.')],
        'bab-11': [('peta-nusantara.jpg', 'Peta Nusantara: jalur rempah, selat, dan pusat kekuasaan maritim.')],
    }
    INTRO = {
        'bagian-i': ('Akar Peradaban', 'Sekitar 10.000 SM – 500 SM',
                     'Dari desa pertama di tepi sungai sampai keruntuhan Zaman Perunggu: ketika manusia menemukan pertanian, tulisan, dan negara.'),
        'bagian-ii': ('Dunia Klasik', '500 SM – 500 M',
                      'Yunani, Roma, Maurya, Han — dan jaringan laut pertama yang menghubungkan Tiongkok, India, Arab, dan Nusantara.'),
        'bagian-iii': ('Abad Pertengahan Global', '500 – 1500',
                       'Bukan zaman kegelapan: dunia Islam, Mongol, Afrika, Amerika, dan kerajaan maritim Nusantara.'),
        'bagian-iv': ('Dunia Modern Awal', '1400 – 1800',
                      'Percetakan, revolusi ilmu, dan pelayaran samudra menggeser pusat kekuatan dunia.'),
        'bagian-v': ('Dunia Modern', '1800 – sekarang',
                     'Mesin uap, imperium, dua perang dunia, dekolonisasi, dan jaringan global yang menyatukan sekaligus membelah.'),
        'bagian-vi': ('Galeri Tokoh', '80 profil',
                      'Delapan puluh orang yang mengubah jalannya sejarah — dari Hammurabi hingga Wangari Maathai.'),
        'bagian-vii': ('Lampiran', 'Rujukan & latihan',
                       'Linimasa global, daftar dinasti, glosarium, panduan menilai sumber, 50 soal, dan bacaan lanjutan.'),
    }

    for d in docs:
        if d['type'] == 'title':
            continue
        if d['type'] == 'part':
            name, years, blurb = INTRO.get(d['id'], ('', '', ''))
            story.append(NextPageTemplate('text'))
            story.append(Spacer(1, 40 * mm))
            story.append(Paragraph(d['numeral'], ParagraphStyle('num', fontName='SerifB', fontSize=40,
                                                                leading=44, alignment=TA_CENTER, textColor=GOLD)))
            story.append(Spacer(1, 4 * mm))
            story.append(Paragraph(esc(name), ParagraphStyle('pn', fontName='SerifB', fontSize=18, leading=22,
                                                              alignment=TA_CENTER, textColor=DEEP)))
            story.append(Spacer(1, 3 * mm))
            story.append(Paragraph(esc(years), ParagraphStyle('py', fontName='SerifB', fontSize=8.4, leading=11,
                                                               alignment=TA_CENTER, textColor=RUST)))
            story.append(Spacer(1, 5 * mm))
            story.append(HRule(58 * mm))
            story.append(Spacer(1, 5 * mm))
            story.append(Paragraph(esc(blurb), ParagraphStyle('pb', fontName='Serif', fontSize=9, leading=14,
                                                               alignment=TA_CENTER, textColor=GREY)))
            lead = d.get('lead', [])
            if lead:
                story.append(Spacer(1, 8 * mm))
                story.append(Paragraph('Bagian ini memuat:', ParagraphStyle(
                    'pl', fontName='SerifB', fontSize=8.4, leading=12, alignment=TA_CENTER, textColor=SEPIA)))
                for b in lead:
                    if b['k'] == 'p':
                        story.append(Paragraph(esc(b['t']), ParagraphStyle(
                            'plp', fontName='Serif', fontSize=7.8, leading=11.4, alignment=TA_CENTER,
                            textColor=GREY, spaceBefore=2)))
                    elif b['k'] in ('ul', 'ol'):
                        for it in b['items']:
                            story.append(Paragraph('•&nbsp;&nbsp;' + esc(it), ParagraphStyle(
                                'pli', fontName='Serif', fontSize=7.8, leading=11.4, alignment=TA_CENTER,
                                textColor=GREY)))
            story.append(PageBreak())
            continue

        if d['type'] == 'section':
            story.append(NextPageTemplate('text'))
            story.append(Paragraph(esc(d['title']), S['h1']))
            story.append(Spacer(1, 3 * mm))
            story.extend(flow_blocks(d['blocks']))
            story.append(PageBreak())
            continue

        if d['id'] in MAPS:
            for src, cap in MAPS[d['id']]:
                story.extend(map_page(os.path.join(IMGDIR, src), cap))

        if d['type'] == 'chapter':
            # ilustrasi pembuka bab di puncak halaman, teks mengalir di bawahnya
            story.append(NextPageTemplate('text'))
            story.append(Spacer(1, 2 * mm))
            story.extend(image_figure(os.path.join(IMGDIR, d['image']), None, maxh=88 * mm))
            story.append(Spacer(1, 3 * mm))
            story.append(Paragraph(esc(d['title']), S['h1']))
            story.append(Spacer(1, 1.5 * mm))
        else:
            story.append(NextPageTemplate('text'))
            story.append(Paragraph(esc(d['title']), S['h1c']))
            story.append(Spacer(1, 3 * mm))

        story.extend(flow_blocks(d['blocks']))
        story.append(PageBreak())

    doc = Book(OUT)
    doc.build(normalize(story))
    print('PDF:', OUT, round(os.path.getsize(OUT) / 1048576, 2), 'MB')
    return OUT


if __name__ == '__main__':
    build()
