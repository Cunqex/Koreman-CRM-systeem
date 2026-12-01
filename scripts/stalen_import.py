"""Leest de Koreman-stalenlijst (Excel) uit.

Gebruik:
    python3 scripts/stalen_import.py <stalenlijst.xlsx> <uitvoer.json> [--photos <map>]

- Rijen uit het tabblad "Stalenlijst" -> JSON-array voor public.sync_samples().
- Met --photos worden de foto's die *in de cellen* staan (kolom Foto voorkant /
  Foto achterkant) verkleind en opgeslagen als <staal-nr>-voor.jpg /
  <staal-nr>-achter.jpg. In de JSON komt dan het pad stalen/<bestand>.
"""
import datetime as dt
import io
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

import openpyxl

NS = {
    'm': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
    'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    'rel': 'http://schemas.openxmlformats.org/package/2006/relationships',
    'rv': 'http://schemas.microsoft.com/office/spreadsheetml/2017/richdata',
    'rvr': 'http://schemas.microsoft.com/office/spreadsheetml/2022/richvaluerel',
    'xlrd': 'http://schemas.microsoft.com/office/spreadsheetml/2017/richdata',
}
SHEET = 'Stalenlijst'
HEADER_ROW = 4
COLS = {
    'sample_no': 'Staal-nr', 'front': 'Foto voorkant', 'back': 'Foto achterkant',
    'design': 'Design', 'collection': 'Collectie', 'color': 'Kleur',
    'size_cm': 'Afmeting (cm)', 'price': 'Prijs / m²', 'material': 'Materiaal',
    'quality': 'Kwaliteit', 'quantity': 'Aantal', 'status': 'Status',
    'holder': 'In bezit van', 'holder_type': 'Type relatie',
    'lent_at': 'Uitgeleend op', 'return_expected': 'Retour verwacht',
    'notes': 'Opmerkingen', 'key': 'sleutel',
}


def text(v):
    if v is None:
        return ''
    if isinstance(v, (dt.datetime, dt.date)):
        return v.strftime('%Y-%m-%d')
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    s = str(v).replace('\xa0', ' ').strip()
    return '' if s.startswith('#') and s.endswith('!') else s


def date(v):
    if isinstance(v, dt.datetime):
        return v.date().isoformat() if v.year > 1900 else ''
    if isinstance(v, dt.date):
        return v.isoformat()
    return ''


def cell_images(path, sheet_name):
    """{'B5': 'xl/media/image1.jpeg', ...} voor afbeeldingen in cellen."""
    z = zipfile.ZipFile(path)
    names = set(z.namelist())
    if 'xl/richData/rdrichvalue.xml' not in names:
        return z, {}

    wb = ET.fromstring(z.read('xl/workbook.xml'))
    wb_rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
    rid = next(s.get(f"{{{NS['r']}}}id") for s in wb.find('m:sheets', NS) if s.get('name') == sheet_name)
    target = next(r.get('Target') for r in wb_rels if r.get('Id') == rid)
    sheet = ET.fromstring(z.read('xl/' + target.lstrip('/').removeprefix('xl/')))

    meta = ET.fromstring(z.read('xl/metadata.xml'))
    future = [bk.find('.//xlrd:rvb', NS).get('i') for bk in meta.find('m:futureMetadata', NS).findall('m:bk', NS)]
    value_meta = [int(bk.find('m:rc', NS).get('v')) for bk in meta.find('m:valueMetadata', NS).findall('m:bk', NS)]

    rich = ET.fromstring(z.read('xl/richData/rdrichvalue.xml'))
    rich_values = [int(rv.find('rv:v', NS).text) for rv in rich.findall('rv:rv', NS)]
    rel_ids = [rel.get(f"{{{NS['r']}}}id") for rel in ET.fromstring(z.read('xl/richData/richValueRel.xml'))]
    rels = {r.get('Id'): r.get('Target') for r in ET.fromstring(z.read('xl/richData/_rels/richValueRel.xml.rels'))}

    out = {}
    for c in sheet.iter(f"{{{NS['m']}}}c"):
        vm = c.get('vm')
        if not vm:
            continue
        rv_index = int(future[value_meta[int(vm) - 1]])
        rel_index = rich_values[rv_index]
        media = rels[rel_ids[rel_index]]
        out[c.get('r')] = 'xl/' + media.replace('../', '')
    return z, out


def main():
    src, dst = sys.argv[1], sys.argv[2]
    photo_dir = Path(sys.argv[sys.argv.index('--photos') + 1]) if '--photos' in sys.argv else None

    ws = openpyxl.load_workbook(src, data_only=True)[SHEET]
    header = [text(c.value) for c in ws[HEADER_ROW]]
    col = {k: header.index(v) for k, v in COLS.items() if v in header}
    letter = {k: openpyxl.utils.get_column_letter(i + 1) for k, i in col.items()}

    z, images = cell_images(src, SHEET) if photo_dir else (None, {})
    if photo_dir:
        from PIL import Image, ImageOps
        photo_dir.mkdir(parents=True, exist_ok=True)

    rows, seen = [], set()
    for r_idx, row in enumerate(ws.iter_rows(min_row=HEADER_ROW + 1, values_only=True), start=HEADER_ROW + 1):
        get = lambda k: row[col[k]] if k in col else None
        sample_no = text(get('sample_no')) or text(get('key'))
        if not sample_no or not (text(get('design')) or text(get('holder'))):
            continue
        if sample_no in seen:
            print(f'let op: dubbel staalnummer {sample_no} (rij {r_idx}), overgeslagen', file=sys.stderr)
            continue
        seen.add(sample_no)

        item = {
            'sample_no': sample_no,
            'design': text(get('design')), 'collection': text(get('collection')),
            'color': text(get('color')), 'size_cm': text(get('size_cm')),
            'price': text(get('price')), 'material': text(get('material')),
            'quality': text(get('quality')), 'quantity': text(get('quantity')) or '1',
            'status': text(get('status')), 'holder': text(get('holder')),
            'holder_type': text(get('holder_type')),
            'lent_at': date(get('lent_at')), 'return_expected': date(get('return_expected')),
            'notes': text(get('notes')), 'sheet_row': r_idx,
        }

        for side, key in (('voor', 'front'), ('achter', 'back')):
            media = images.get(f'{letter.get(key)}{r_idx}')
            if not media:
                continue
            safe = re.sub(r'[^A-Za-z0-9_-]+', '-', sample_no)
            name = f'{safe}-{side}.jpg'
            img = ImageOps.exif_transpose(Image.open(io.BytesIO(z.read(media)))).convert('RGB')
            img.thumbnail((1000, 1000))
            img.save(photo_dir / name, 'JPEG', quality=80, optimize=True, progressive=True)
            item[f'photo_{key}'] = f'stalen/{name}'

        rows.append(item)

    Path(dst).write_text(json.dumps(rows, ensure_ascii=False, indent=1))
    with_photo = sum(1 for r in rows if r.get('photo_front') or r.get('photo_back'))
    print(f'{len(rows)} stalen, {with_photo} met foto -> {dst}')


if __name__ == '__main__':
    main()
