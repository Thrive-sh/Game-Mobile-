"""Membangun EPUB 3 berilustrasi dari model konten."""
import json, os, re, zipfile, html, uuid, datetime

HERE = os.path.dirname(__file__)
ROOT = os.path.abspath(os.path.join(HERE, '..'))
IMGDIR = os.path.join(ROOT, 'images')
OUT = os.path.join(ROOT, 'Sejarah-Dunia-dan-Nusantara.epub')

TITLE = 'Sejarah Dunia & Nusantara'
SUBTITLE = 'Buku Lengkap Peradaban dan Tokoh'
AUTHOR = 'Disusun untuk pembaca Indonesia'
BOOKID = 'urn:uuid:' + str(uuid.uuid5(uuid.NAMESPACE_URL, 'sejarah-dunia-nusantara-2026'))

MAP_PLACEMENT = {
    'bab-04': [('peta-mediterania.jpg', 'Peta dunia klasik: Yunani, Roma, dan jaringan laut Mediterania')],
    'bab-05': [('peta-sutra.jpg', 'Peta Jalur Sutra: dari Chang’an ke Antiokhia, lewat Asia Tengah')],
    'bab-09': [('peta-afrika.jpg', 'Peta Afrika pra-kolonial: emas, garam, dan kota-kota tepi Sahara')],
    'bab-10': [('peta-amerika.jpg', 'Peta Amerika pra-Columbus: Maya, Tenochtitlan, dan jalan Inka')],
    'bab-11': [('peta-nusantara.jpg', 'Peta Nusantara: jalur rempah, selat, dan pusat kekuasaan maritim')],
}

PART_INTRO = {
    'bagian-i': ('Akar Peradaban', 'Sekitar 10.000 SM – 500 SM',
                 'Dari desa pertama di tepi sungai sampai keruntuhan Zaman Perunggu: ketika manusia menemukan pertanian, tulisan, dan negara.'),
    'bagian-ii': ('Dunia Klasik', '500 SM – 500 M',
                  'Yunani, Roma, Maurya, Han — dan jaringan laut pertama yang menghubungkan Tiongkok, India, Arab, dan Nusantara.'),
    'bagian-iii': ('Abad Pertengahan Global', '500 – 1500',
                   'Bukan "zaman kegelapan": dunia Islam, Mongol, Afrika, Amerika, dan kerajaan-kerajaan maritim Nusantara.'),
    'bagian-iv': ('Dunia Modern Awal', '1400 – 1800',
                  'Percetakan, revolusi ilmu, dan pelayaran samudra menggeser pusat kekuatan dunia.'),
    'bagian-v': ('Dunia Modern', '1800 – sekarang',
                 'Mesin uap, imperium, dua perang dunia, dekolonisasi, dan jaringan global yang menyatukan sekaligus membelah.'),
    'bagian-vi': ('Galeri Tokoh', '80 profil',
                  'Delapan puluh orang yang mengubah jalannya sejarah — dari Hammurabi hingga Wangari Maathai.'),
    'bagian-vii': ('Lampiran', 'Rujukan & latihan',
                   'Linimasa global, daftar dinasti, glosarium, panduan menilai sumber, 50 soal, dan bacaan lanjutan.'),
}

CSS = """
@charset "utf-8";
html, body { margin: 0; padding: 0; }
body { font-family: "Georgia", "DejaVu Serif", serif; line-height: 1.55; color: #1c1a17;
       padding: 0 4%; text-align: left; }
h1, h2, h3, h4 { font-family: "Georgia", "DejaVu Serif", serif; line-height: 1.22; }
h1 { font-size: 1.55em; margin: 1.1em 0 .35em; color: #1f3a52; }
h2 { font-size: 1.22em; margin: 1.3em 0 .3em; color: #24506f; }
h3 { font-size: 1.04em; margin: 1.25em 0 .25em; color: #7a4a2c; letter-spacing: .02em; }
h4 { font-size: .98em; margin: 1em 0 .2em; color: #4a4a4a; }
p { margin: 0 0 .72em; text-indent: 1.1em; }
p.first, li p { text-indent: 0; }
ul, ol { margin: .2em 0 .9em 1.15em; padding: 0; }
li { margin: 0 0 .32em; text-indent: 0; }
figure { margin: 1.1em 0 1.3em; text-align: center; page-break-inside: avoid; break-inside: avoid; }
figure img { max-width: 100%; height: auto; }
figcaption { font-size: .8em; color: #6f6353; margin-top: .45em; font-style: italic; text-align: center; }
figure.plate { margin: 0 0 1.4em; }
figure.plate img { width: 100%; }
figure.map img { border: 1px solid #c8bda6; }
aside.card { margin: 1.2em 0 1.4em; padding: .9em 1em .5em; background: #f7f0e0;
  border: 1px solid #d8c9a8; border-left: 4px solid #b08d3e; page-break-inside: avoid; break-inside: avoid; }
aside.card .card-kicker { font-size: .62em; letter-spacing: .18em; text-transform: uppercase;
  color: #a8553f; margin: 0 0 .25em; text-indent: 0; font-weight: bold; }
aside.card .card-title { font-size: 1.06em; font-weight: bold; color: #1f3a52; margin: 0 0 .3em; text-indent: 0; line-height: 1.3; }
aside.card .card-text { font-size: .85em; line-height: 1.45; color: #3a342b; margin: 0 0 .5em; text-indent: 0; }
figure.concept-card { margin: .3em 0 0; }
figure.concept-card img { width: 100%; max-width: 300px; }
table { width: 100%; border-collapse: collapse; margin: .8em 0 1.2em; font-size: .78em; }
th, td { border: 1px solid #c8bda6; padding: .32em .42em; vertical-align: top; text-align: left; }
th { background: #efe6d2; font-weight: bold; }
tbody tr:nth-child(even) { background: #f8f4ea; }
/* cover & title */
body.cover { margin: 0; padding: 0; text-align: center; }
body.cover img { width: 100%; height: 100%; }
div.titlepage { text-align: center; margin-top: 18%; }
div.titlepage .booktitle { font-size: 2.1em; letter-spacing: .06em; color: #1f3a52; font-weight: bold; line-height: 1.15; }
div.titlepage .sub { font-size: 1.1em; color: #5b4f3d; margin-top: .6em; }
div.titlepage .rule { width: 42%; margin: 1.6em auto; border: 0; border-top: 2px solid #b08d3e; }
div.titlepage .blurb { font-size: .92em; color: #6f6353; margin: 1.2em 12% 0; line-height: 1.5; }
div.titlepage .meta { font-size: .8em; color: #8b7d66; margin-top: 2.4em; letter-spacing: .04em; }
/* part pages */
body.part { text-align: center; }
div.partcard { margin-top: 14%; }
div.partcard .numeral { font-size: 3.4em; color: #b08d3e; letter-spacing: .1em; font-weight: bold; }
div.partcard .ptitle { font-size: 1.7em; color: #1f3a52; margin: .1em 0 .2em; line-height: 1.2; font-weight: bold; }
div.partcard .pyears { font-size: .92em; letter-spacing: .16em; color: #7a4a2c; text-transform: uppercase; }
div.partcard .pblurb { font-size: .95em; color: #5b4f3d; margin: 1.6em 10% 0; line-height: 1.55; font-style: italic; }
div.partcard hr { width: 38%; margin: 1.5em auto; border: 0; border-top: 2px solid #b08d3e; }
/* nav & toc */
nav ol { list-style: none; margin-left: 0; padding-left: 0; }
nav ol ol { padding-left: 1.1em; }
nav li { margin: .3em 0; }
nav a { text-decoration: none; color: #1c1a17; }
nav .chapter a { font-size: .98em; }
nav .part > a { font-weight: bold; color: #1f3a52; font-size: 1.02em; }
div.toc h2 { margin-top: 0; }
div.toc ul { list-style: none; margin-left: 0; padding-left: 0; }
div.toc ul ul { padding-left: 1.2em; }
div.toc li { margin: .28em 0; }
div.toc li.part { margin-top: .9em; font-weight: bold; color: #1f3a52; }
div.toc a { text-decoration: none; color: #1c1a17; }
.small { font-size: .85em; color: #6f6353; }
"""

XHTML = """<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="id" xml:lang="id">
<head>
<meta charset="utf-8"/>
<title>{title}</title>
<link rel="stylesheet" type="text/css" href="styles.css"/>
</head>
<body class="{cls}">
{body}
</body>
</html>
"""


def mk(title, cls, body):
    return XHTML.format(title=esc(title), cls=cls, body=body)


def esc(s):
    return html.escape(s, quote=False)


def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')


def render_blocks(blocks, chapter_title):
    out = []
    for b in blocks:
        k = b['k']
        if k == 'h2':
            out.append(f"<h2>{esc(b['t'])}</h2>")
        elif k == 'h3':
            out.append(f"<h3>{esc(b['t'])}</h3>")
        elif k == 'h4':
            out.append(f"<h4>{esc(b['t'])}</h4>")
        elif k == 'p':
            out.append(f"<p>{esc(b['t'])}</p>")
        elif k == 'ul':
            items = ''.join(f"<li>{esc(x)}</li>" for x in b['items'])
            out.append(f"<ul>{items}</ul>")
        elif k == 'ol':
            items = ''.join(f"<li>{esc(x)}</li>" for x in b['items'])
            out.append(f"<ol>{items}</ol>")
        elif k == 'table':
            rows = b['rows']
            if not rows:
                continue
            head = ''.join(f"<th>{esc(c)}</th>" for c in rows[0])
            body = ''.join('<tr>' + ''.join(f"<td>{esc(c)}</td>" for c in r) + '</tr>' for r in rows[1:])
            out.append(f"<table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>")
        elif k == 'figure':
            src = b['src']
            alt = b.get('alt', 'Kartu konsep')
            title_ = b.get('title', 'Pengertian')
            def_ = b.get('def', '')
            out.append(
                f'<aside class="card" epub:type="sidebar">'
                f'<p class="card-kicker">Pengertian</p>'
                f'<p class="card-title">{esc(title_)}</p>'
                f'<p class="card-text">{esc(def_)}</p>'
                f'<figure class="concept-card"><img src="images/{src}" alt="{esc(alt)}"/></figure>'
                f'</aside>')
    return '\n'.join(out)


def build():
    docs = json.load(open(os.path.join(HERE, 'content.json'), encoding='utf-8'))
    files = {}   # name -> bytes/str

    # ---- front matter: cover, title page, peta pembuka, daftar ilustrasi
    files['cover.xhtml'] = mk('Sampul', 'cover',
        body='<div><img src="images/cover.jpg" alt="Sampul: Sejarah Dunia &amp; Nusantara"/></div>')

    title_body = f"""
<div class="titlepage">
  <div class="booktitle">SEJARAH DUNIA<br/>&amp; NUSANTARA</div>
  <div class="sub">{esc(SUBTITLE)}</div>
  <hr class="rule"/>
  <div class="blurb">Dari kota-kota pertama di Mesopotamia hingga jaringan internet global —
  dilengkapi peta, ilustrasi setiap bab, kartu pengertian, dan 80 profil tokoh.</div>
  <div class="meta">EDISI BERILUSTRASI · 7 PETA · 17 ILUSTRASI BAB · 31 KARTU PENGERTIAN</div>
</div>"""
    files['judul.xhtml'] = mk('Halaman Judul', 'frontmatter', title_body)

    # peta pembuka
    maps_front = [
        ('peta-dunia.jpg', 'Peta dunia: lima benua peradaban dan jalur pertukaran sepanjang sejarah.'),
        ('peta-bagian.jpg', 'Empat simpul dunia yang dibahas dalam buku ini: Mediterania, Jalur Sutra, Nusantara, dan Amerika.'),
    ]
    body = ['<h1>Peta Pembuka</h1>',
            '<p class="first">Sebelum membaca, lihat dulu peta besar ini. Sejarah yang diceritakan buku ini bergerak di antara empat simpul: '
            'Mediterania (Yunani–Roma–Islam awal), Jalur Sutra (Tiongkok–Asia Tengah–Persia), Nusantara (Selat Malaka–Maluku), '
            'dan Amerika pra-Columbus. Setiap bab akan kembali ke salah satu simpul ini.</p>']
    for src, cap in maps_front:
        body.append(f'<figure class="map"><img src="images/{src}" alt="{esc(cap)}"/><figcaption>{esc(cap)}</figcaption></figure>')
    files['peta-pembuka.xhtml'] = mk('Peta Pembuka', 'frontmatter', '\n'.join(body))

    # daftar ilustrasi
    plates = [(f'bab-{n:02d}.jpg', d['title']) for d, n in
              [(d, d.get('num')) for d in docs if d['type'] == 'chapter']]
    ill = ['<h1>Daftar Peta &amp; Ilustrasi</h1>',
           '<p class="first">Buku ini memuat tujuh peta tematik, tujuh belas ilustrasi pembuka bab, dan tiga puluh satu kartu pengertian konsep kunci.</p>',
           '<h2>Peta</h2><ul>']
    map_list = [
        ('peta-dunia.jpg', 'Peta Dunia — lima benua peradaban'),
        ('peta-bagian.jpg', 'Peta Bagian — empat simpul dunia'),
        ('peta-mediterania.jpg', 'Peta Dunia Klasik — Mediterania'),
        ('peta-sutra.jpg', 'Peta Jalur Sutra'),
        ('peta-afrika.jpg', 'Peta Afrika pra-kolonial'),
        ('peta-amerika.jpg', 'Peta Amerika pra-Columbus'),
        ('peta-nusantara.jpg', 'Peta Nusantara'),
    ]
    for _, cap in map_list:
        ill.append(f'<li>{esc(cap)}</li>')
    ill.append('</ul><h2>Ilustrasi Pembuka Bab</h2><ul>')
    for _, t in plates:
        ill.append(f'<li>{esc(t)}</li>')
    ill.append('</ul><h2>Kartu Pengertian</h2><ul>')
    concepts = sorted([f for f in os.listdir(IMGDIR) if f.startswith('konsep-')])
    for f in concepts:
        name = f.replace('konsep-', '').replace('.jpg', '').replace('-', ' ').title()
        ill.append(f'<li>{esc(name)}</li>')
    ill.append('</ul>')
    files['daftar-ilustrasi.xhtml'] = mk('Daftar Peta & Ilustrasi', 'frontmatter', '\n'.join(ill))

    # ---- nav
    nav_items = []
    # struktur: parts -> chapters
    structure = []
    for d in docs:
        if d['type'] == 'part':
            structure.append({'doc': d, 'chapters': []})
        elif structure and d['type'] in ('chapter', 'section', 'appendix'):
            structure[-1]['chapters'].append(d)

    nav = ['<nav epub:type="toc" id="toc"><h1>Daftar Isi</h1><ol>',
           '<li><a href="peta-pembuka.xhtml">Peta Pembuka</a></li>',
           '<li><a href="daftar-ilustrasi.xhtml">Daftar Peta &amp; Ilustrasi</a></li>']
    toc_html = ['<div class="toc"><h2>Daftar Isi</h2><ul>',
                '<li><a href="peta-pembuka.xhtml">Peta Pembuka</a></li>',
                '<li><a href="daftar-ilustrasi.xhtml">Daftar Peta &amp; Ilustrasi</a></li>']
    for s in structure:
        pd = s['doc']
        nav.append(f'<li class="part"><a href="{pd["id"]}.xhtml">{esc(pd["title"])}</a>')
        toc_html.append(f'<li class="part"><a href="{pd["id"]}.xhtml">{esc(pd["title"])}</a>')
        if s['chapters']:
            nav.append('<ol>')
            toc_html.append('<ul>')
            for c in s['chapters']:
                nav.append(f'<li class="chapter"><a href="{c["id"]}.xhtml">{esc(c["title"])}</a></li>')
                toc_html.append(f'<li><a href="{c["id"]}.xhtml">{esc(c["title"])}</a></li>')
            nav.append('</ol>')
            toc_html.append('</ul>')
        nav.append('</li>')
        toc_html.append('</li>')
    nav.append('</ol></nav>')
    toc_html.append('</ul></div>')

    # also a visible TOC page
    files['daftar-isi.xhtml'] = mk('Daftar Isi', 'frontmatter', '\n'.join(toc_html))

    # ---- documents
    for d in docs:
        if d['type'] == 'title':
            continue
        if d['type'] == 'part':
            name, years, blurb = PART_INTRO.get(d['id'], ('', '', ''))
            body = [f"""<div class="partcard">
  <div class="numeral">{esc(d['numeral'])}</div>
  <div class="ptitle">{esc(name)}</div>
  <div class="pyears">{esc(years)}</div>
  <hr/>
  <div class="pblurb">{esc(blurb)}</div>
</div>"""]
            # blocks of part pages contain the timeline line + intro paragraph
            rest = render_blocks(list(d.get('lead', [])) + [b for b in d['blocks'] if b['k'] not in ('h2',)], d['title'])
            if rest.strip():
                body.append(f'<div class="small">{rest}</div>')
            files[f"{d['id']}.xhtml"] = mk(d['title'], 'part', '\n'.join(body))
        elif d['type'] == 'section':
            body = [f'<h1>{esc(d["title"])}</h1>', render_blocks(d['blocks'], d['title'])]
            files[f"{d['id']}.xhtml"] = mk(d['title'], 'chapter', '\n'.join(body))
        else:
            body = []
            if d['type'] == 'chapter':
                body.append(f'<figure class="plate"><img src="images/{d["image"]}" alt="Ilustrasi pembuka {esc(d["title"])}"/></figure>')
            body.append(f'<h1>{esc(d["title"])}</h1>')
            if d['type'] == 'chapter':
                for src, cap in MAP_PLACEMENT.get(d['id'], []):
                    body.append(f'<figure class="map"><img src="images/{src}" alt="{esc(cap)}"/><figcaption>{esc(cap)}</figcaption></figure>')
            body.append(render_blocks(d['blocks'], d['title']))
            files[f"{d['id']}.xhtml"] = mk(d['title'], 'chapter', '\n'.join(body))

    files['nav.xhtml'] = mk('Daftar Isi', 'frontmatter', '\n'.join(nav)).replace(
        '<body class="frontmatter">', '<body class="frontmatter">', 1)
    files['styles.css'] = CSS

    # ---- ncx
    points = []
    counter = [0]
    def add_point(label, src, level):
        counter[0] += 1
        n = counter[0]
        points.append(f"""<navPoint id="np{n}" playOrder="{n}"><navLabel><text>{esc(label)}</text></navLabel><content src="{src}"/></navPoint>""")
    add_point('Peta Pembuka', 'peta-pembuka.xhtml', 1)
    add_point('Daftar Peta & Ilustrasi', 'daftar-ilustrasi.xhtml', 1)
    add_point('Daftar Isi', 'daftar-isi.xhtml', 1)
    for s in structure:
        add_point(s['doc']['title'], s['doc']['id'] + '.xhtml', 1)
        for c in s['chapters']:
            add_point(c['title'], c['id'] + '.xhtml', 2)
    ncx = f"""<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head><meta name="dtb:uid" content="{BOOKID}"/><meta name="dtb:depth" content="2"/>
<meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head>
<docTitle><text>{esc(TITLE)}</text></docTitle>
<navMap>{''.join(points)}</navMap></ncx>"""
    files['toc.ncx'] = ncx

    # ---- opf
    imgs = sorted(os.listdir(IMGDIR))
    manifest = ['<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
                '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
                '<item id="css" href="styles.css" media-type="text/css"/>']
    for f in sorted(files):
        if f.endswith('.xhtml') and f != 'nav.xhtml':
            manifest.append(f'<item id="{f[:-6]}" href="{f}" media-type="application/xhtml+xml"/>')
    for i, f in enumerate(imgs):
        manifest.append(f'<item id="img{i:02d}" href="images/{f}" media-type="image/jpeg"/>')
    manifest.append('<item id="cover-image" href="images/cover.jpg" media-type="image/jpeg" properties="cover-image"/>')
    spine = ['<itemref idref="cover"/>', '<itemref idref="judul"/>',
             '<itemref idref="nav" linear="no"/>',
             '<itemref idref="daftar-isi"/>', '<itemref idref="peta-pembuka"/>', '<itemref idref="daftar-ilustrasi"/>']
    for d in docs:
        if d['type'] == 'title':
            continue
        spine.append(f'<itemref idref="{d["id"]}"/>')
    now = datetime.datetime.utcnow().strftime('%Y-%m-%dT%H:%M:%SZ')
    opf = f"""<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">{BOOKID}</dc:identifier>
<dc:title>{esc(TITLE)} — {esc(SUBTITLE)}</dc:title>
<dc:creator>{esc(AUTHOR)}</dc:creator>
<dc:language>id</dc:language>
<dc:publisher>Arena</dc:publisher>
<dc:date>2026-12-08</dc:date>
<dc:subject>Sejarah dunia</dc:subject>
<dc:subject>Sejarah Indonesia</dc:subject>
<dc:description>Buku sejarah lengkap berbahasa Indonesia, dilengkapi peta, ilustrasi bab, kartu pengertian, 80 profil tokoh, linimasa, glosarium, dan panduan menilai sumber.</dc:description>
<meta property="dcterms:modified">{now}</meta>
<meta name="cover" content="cover-image"/>
</metadata>
<manifest>{''.join(manifest)}</manifest>
<spine toc="ncx">{''.join(spine)}</spine>
</package>"""
    files['content.opf'] = opf
    files['mimetype'] = 'application/epub+zip'
    files['META-INF/container.xml'] = """<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"""

    # ---- write zip
    if os.path.exists(OUT):
        os.remove(OUT)
    with zipfile.ZipFile(OUT, 'w') as z:
        z.writestr(zipfile.ZipInfo('mimetype'), 'application/epub+zip', compress_type=zipfile.ZIP_STORED)
        for name, data in files.items():
            if name == 'mimetype':
                continue
            z.writestr(name, data, compress_type=zipfile.ZIP_DEFLATED)
        for f in imgs:
            z.write(os.path.join(IMGDIR, f), f'images/{f}', compress_type=zipfile.ZIP_DEFLATED)
    size = os.path.getsize(OUT)
    print('EPUB:', OUT, round(size / 1048576, 2), 'MB', '| docs', len(docs), '| images', len(imgs))
    return OUT


if __name__ == '__main__':
    build()
