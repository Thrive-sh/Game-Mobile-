"""Parse naskah Markdown menjadi model konten terstruktur untuk EPUB dan PDF."""
import re, json, os

SRC = os.path.join(os.path.dirname(__file__), '..', '..', 'SEJARAH-DUNIA-DAN-NUSANTARA.md')

def inline(s):
    s = s.replace('**', '').replace('`', '')
    s = re.sub(r'(?<!\*)\*(?!\*)', '', s)
    return s.strip()

def parse():
    raw = open(SRC, encoding='utf-8').read().split('\n')
    i, blocks = 0, []
    while i < len(raw):
        line = raw[i]
        st = line.strip()
        if st.startswith('|'):
            rows = []
            while i < len(raw) and raw[i].strip().startswith('|'):
                cells = [c.strip() for c in raw[i].strip().strip('|').split('|')]
                if not all(re.fullmatch(r':?-{2,}:?', c) for c in cells if c):
                    rows.append([inline(c) for c in cells])
                i += 1
            blocks.append({'k': 'table', 'rows': rows})
            continue
        m = re.match(r'^(#{1,4})\s+(.*)$', st)
        if m:
            blocks.append({'k': f"h{len(m.group(1))}", 't': inline(m.group(2))})
            i += 1
            continue
        if st == '---':
            i += 1
            continue
        if st.startswith('- '):
            items = []
            while i < len(raw) and raw[i].strip().startswith('- '):
                items.append(inline(raw[i].strip()[2:]))
                i += 1
            blocks.append({'k': 'ul', 'items': items})
            continue
        if re.match(r'^\d+\.\s', st):
            items = []
            while i < len(raw) and re.match(r'^\d+\.\s', raw[i].strip()):
                items.append(inline(re.sub(r'^\d+\.\s+', '', raw[i].strip())))
                i += 1
            blocks.append({'k': 'ol', 'items': items})
            continue
        if not st:
            i += 1
            continue
        blocks.append({'k': 'p', 't': inline(st)})
        i += 1
    return blocks


PARTS = ['BAGIAN I', 'BAGIAN II', 'BAGIAN III', 'BAGIAN IV', 'BAGIAN V', 'BAGIAN VI', 'BAGIAN VII']


def documents(blocks):
    """Pecah blok menjadi dokumen: bagian, bab, dan lampiran."""
    docs = []
    title = blocks[0]['t']
    docs.append({'id': 'judul', 'type': 'title', 'title': title,
                 'blocks': blocks[1:6]})
    # buang blok pembuka yang sudah dipakai
    rest = blocks[6:]

    cur = None
    for b in rest:
        if b['k'] == 'h1':
            t = b['t']
            if t.startswith('BAGIAN'):
                numeral = re.match(r'BAGIAN\s+([IVX]+)', t).group(1)
                cur = {'id': 'bagian-' + numeral.lower(), 'type': 'part',
                       'title': t, 'blocks': [], 'numeral': numeral}
                docs.append(cur)
            elif t.startswith('Bab '):
                n = int(re.findall(r'\d+', t)[0])
                cur = {'id': f'bab-{n:02d}', 'type': 'chapter', 'num': n, 'title': t,
                       'blocks': [], 'image': f'bab-{n:02d}.jpg'}
                docs.append(cur)
            elif t.startswith('Lampiran'):
                slug = re.sub(r'[^0-9]+', '-', t.split('—')[0]).strip('-').lower()
                cur = {'id': 'lampiran-' + slug, 'type': 'appendix', 'title': t,
                       'blocks': [], 'image': None}
                docs.append(cur)
            elif t.startswith('Galeri'):
                cur = {'id': 'galeri', 'type': 'appendix', 'title': t, 'blocks': []}
                docs.append(cur)
            else:
                cur = {'id': 'catatan-akhir', 'type': 'appendix', 'title': t, 'blocks': []}
                docs.append(cur)
        elif cur is not None:
            cur['blocks'].append(b)
    return docs


# slug konsep -> (id dokumen, potongan teks pemicu)
CONCEPT_PLACEMENT = {
    'neolitik': ('bab-01', 'Pertanian bukan penemuan tunggal'),
    'surplus': ('bab-01', 'Dari surplus lahir semua institusi'),
    'cuneiform': ('bab-01', 'Mesir (Sungai Nil'),
    'polis': ('bab-03', 'Yunani kuno bukan satu negara'),
    'demokrasi': ('bab-03', 'Namun demokrasi Athena memiliki batas'),
    'helenisme': ('bab-03', 'Aleksander dari Makedonia'),
    'pax-romana': ('bab-04', 'Dua abad setelah Augustus'),
    'hukum-romawi': ('bab-04', 'Hukum Romawi adalah fondasi'),
    'jalur-sutra': ('bab-05', 'Masa Han juga merupakan masa ketika'),
    'buddhisme': ('bab-05', 'Di India, Siddhartha Gautama'),
    'islam': ('bab-06', 'Mekah pada abad ke-7'),
    'bait-al-hikmah': ('bab-06', 'Dari 750 hingga 1258'),
    'feodalisme': ('bab-07', 'Feodalisme adalah sistem sosial'),
    'wabah-hitam': ('bab-07', 'Pada 1347, kapal-kapal dagang'),
    'pax-mongolica': ('bab-08', 'Mongol dikenal karena kekejaman'),
    'trans-sahara': ('bab-09', 'Di Afrika Barat, kekayaan datang'),
    'quipu': ('bab-10', 'Di Andes, Kekaisaran Inka'),
    'nagarakretagama': ('bab-11', 'Setelah Sriwijaya melemah'),
    'sum-palapa': ('bab-11', 'Setelah Sriwijaya melemah'),
    'renaisans': ('bab-12', 'Renaissance ("kelahiran kembali")'),
    'percetakan': ('bab-12', 'Penemuan Johannes Gutenberg'),
    'columbian-exchange': ('bab-13', 'Pada 1492, Christopher Columbus'),
    'heliosentrisme': ('bab-14', 'Pada 1543, Copernicus'),
    'pencerahan': ('bab-14', 'Revolusi ilmu melahirkan Pencerahan'),
    'revolusi-industri': ('bab-15', 'Revolusi Industri dimulai di Inggris'),
    'imperialisme': ('bab-16', 'Pada 1800, imperium-imperium Eropa'),
    'nasionalisme': ('bab-16', 'Imperialisme melahirkan perlawanan'),
    'holocaust': ('bab-16', 'Perang Dunia II (1939–1945)'),
    'perang-dingin': ('bab-17', 'Setelah 1945, dunia terbelah'),
    'dekolonisasi': ('bab-17', 'Pada saat yang sama, dekolonisasi'),
    'globalisasi': ('bab-17', 'Abad ke-21 membawa tantangan baru'),
}


def attach_concepts(docs):
    byid = {d['id']: d for d in docs}
    for slug, (docid, needle) in CONCEPT_PLACEMENT.items():
        d = byid.get(docid)
        if not d:
            continue
        for idx, b in enumerate(d['blocks']):
            if b['k'] == 'p' and needle in b['t']:
                title_, def_ = concept_titles().get(slug, (slug.replace('-', ' ').title(), ''))
                d['blocks'].insert(idx + 1, {'k': 'figure', 'src': f'konsep-{slug}.jpg',
                                             'cls': 'concept-card',
                                             'alt': f'Kartu pengertian: {title_}',
                                             'title': title_, 'def': def_})
                break
        else:
            print('WARN concept not placed:', slug, 'in', docid)
    return docs


def split_sections(docs):
    """Bagian VI (Galeri) dan VII (Lampiran) punya sub-bab h2 -> jadikan dokumen sendiri."""
    for d in docs:
        if d['type'] != 'part':
            continue
        blocks = d['blocks']
        if not any(b['k'] == 'h2' for b in blocks):
            continue
        lead, sections, cur = [], [], None
        for b in blocks:
            if b['k'] == 'h2':
                cur = {'id': None, 'title': b['t'], 'blocks': []}
                sections.append(cur)
            elif cur is None:
                lead.append(b)
            else:
                cur['blocks'].append(b)
        for i, sec in enumerate(sections, 1):
            m = re.match(r'([A-Z])\.\s', sec['title'])
            tag = m.group(1).lower() if m else f"s{i}"
            sec['id'] = f"{d['id']}-{tag}"
            sec['type'] = 'section'
        d['lead'] = lead
        d['sections'] = sections
        d['blocks'] = []
    return docs


def order(docs):
    """Urutan akhir: dokumen + sub-bagian tepat setelah induknya."""
    out = []
    for d in docs:
        out.append(d)
        out.extend(d.get('sections', []))
    return out


def concept_titles():
    """Peta slug -> (judul, definisi ringkas) dari skrip aset gambar."""
    import sys
    sys.path.insert(0, '/tmp')
    try:
        import build_images as B
        return {c[0]: (c[1], c[2]) for c in B.CONCEPTS}
    except Exception as e:
        print('WARN concept_titles:', e)
        return {}


if __name__ == '__main__':
    blocks = parse()
    docs = order(split_sections(attach_concepts(documents(blocks))))
    out = os.path.join(os.path.dirname(__file__), 'content.json')
    json.dump(docs, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('docs', len(docs), 'blocks', sum(len(d['blocks']) for d in docs))
    for d in docs:
        print(' ', d['id'], '|', d['type'], '|', d['title'], '|', len(d['blocks']))
