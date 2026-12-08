# Sejarah Dunia & Nusantara — Buku Lengkap Peradaban dan Tokoh

Buku sejarah lengkap berbahasa Indonesia: 7 bagian, 17 bab, 80 profil tokoh,
linimasa global, daftar dinasti, glosarium, panduan menilai sumber, dan bacaan lanjutan.

## Berkas

| Berkas | Keterangan |
|---|---|
| `SEJARAH-DUNIA-DAN-NUSANTARA.md` | Naskah sumber (Markdown), ±155.000 karakter / ±21.000 kata |
| `SEJARAH-DUNIA-DAN-NUSANTARA.html` | Versi tata letak buku (siap cetak / simpan sebagai PDF) |
| `epub/Sejarah-Dunia-dan-Nusantara.epub` | **EPUB 3 berilustrasi** (3,4 MB) — 7 peta, 17 ilustrasi bab, 31 kartu pengertian, sampul, daftar isi bertingkat |
| `epub/Sejarah-Dunia-dan-Nusantara.pdf` | **PDF berhalaman A5** (6,4 MB, 144 halaman) — peta halaman penuh (lanskap), kotak pengertian, tabel kronologi |
| `epub/images/` | 56 aset JPEG (1.600–2.400 px) — sampul, 7 peta, 17 plate bab, 31 kartu konsep |
| `epub/scripts/` | `content.py` (pengurai naskah → `content.json`), `build_epub.py`, `build_pdf.py` |

## Versi Google Docs

https://docs.google.com/document/d/14gS-QEus6cbI-nM_zAKOYRpvZnXaJq-Z2u1uGXmn57A/edit

Judul, subjudul, bab, sub-bab, tabel kronologi, dan daftar isi sudah ditata sebagai
gaya bawaan Google Docs (TITLE, HEADING 1–3), sehingga daftar isi otomatis bisa
diaktifkan lewat **Insert → Table of contents**.

## Struktur

1. **Bagian I — Akar Peradaban** (13.000 SM – 500 SM): Revolusi Neolitik, keruntuhan Zaman Perunggu.
2. **Bagian II — Dunia Klasik** (500 SM – 500 M): Yunani, Roma, India, Tiongkok, Nusantara awal.
3. **Bagian III — Abad Pertengahan Global** (500 – 1500): Islam, Eropa, Mongol, Afrika, Amerika, Nusantara.
4. **Bagian IV — Dunia Modern Awal** (1400 – 1800): Renaissance, penjelajahan, revolusi ilmu.
5. **Bagian V — Dunia Modern** (1800 – sekarang): revolusi industri, perang dunia, Perang Dingin, Indonesia modern.
6. **Bagian VI — Galeri Tokoh**: 80 profil (Hammurabi s.d. Wangari Maathai).
7. **Bagian VII — Lampiran**: linimasa, dinasti, glosarium, kritik sumber, 50 soal, bacaan.

## Edisi berilustrasi (EPUB & PDF)

Setiap bab dibuka dengan satu plate ilustrasi tematik, lima bab disisipi peta
halaman penuh (Mediterania, Jalur Sutra, Afrika, Amerika, Nusantara), dan 31 istilah
kunci mendapat **kartu pengertian** — gambar motif plus kotak teks definisi.

Membangun ulang dari naskah Markdown:

```bash
python epub/scripts/content.py     # naskah -> content.json
python epub/scripts/build_epub.py  # -> epub/Sejarah-Dunia-dan-Nusantara.epub
python epub/scripts/build_pdf.py   # -> epub/Sejarah-Dunia-dan-Nusantara.pdf (butuh reportlab + Pillow)
```

Aset gambar dibuat dengan Pillow dari data garis pantai Natural Earth (world-atlas);
skrip pembuatnya ada di `/tmp` sesi dan bisa direproduksi dari `content.py` +
`epub/images/`.

## Catatan

Naskah bersifat pengantar dan sengaja menyebut perdebatan (mis. kapan tepatnya
Revolusi Neolitik dimulai, siapa "Bangsa Laut", peristiwa 1965) alih-alih menyajikan
satu versi sebagai kebenaran final.
