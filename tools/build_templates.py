#!/usr/bin/env python3
"""Lee los 15 Word base y genera backend/templates/templates.json y copia los .docx.
Uso: python3 tools/build_templates.py <carpeta con los .docx>"""
import json, re, shutil, sys, glob, os, unicodedata
import docx
from docx.table import Table
from docx.text.paragraph import Paragraph

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), '..', 'backend', 'templates')
IDS = {1:'regimen-visitas-evaluacion',2:'variacion-tenencia-evaluacion',3:'tenencia-exhorto',4:'adopcion-evaluacion',
 5:'suspension-patria-potestad',6:'disposicion-bienes-menores',7:'conciliacion-variacion-tenencia',8:'conciliacion-regimen-visitas',
 9:'regimen-visitas-razon',10:'seguimiento-caso',11:'infraccion-sin-savry',12:'infraccion-con-savry',13:'violencia-familiar-exhorto',
 14:'tutelar-informe-tecnico',15:'apoyos-salvaguardias'}
ALIAS = {1:['visitas','tenencia compartida','evaluación de visitas','rdv'],2:['cambio de tenencia','variar tenencia','vt'],3:['tenencia exhorto','exhorto tenencia'],
 4:['adopción','adopcion','menor adoptable'],5:['patria potestad','suspensión','ppp'],6:['bienes','menores bienes','venta de inmueble','disposición de bienes'],
 7:['acuerdo tenencia','conciliar tenencia'],8:['acuerdo visitas','conciliar visitas'],9:['razón','razon','constancia de visita','informe breve'],
 10:['seguimiento','anexos','fotos','monitoreo'],11:['infractor','adolescente infractor','informe social'],12:['savry','riesgo adolescente'],
 13:['violencia','violencia familiar','exhorto violencia','medidas de protección'],14:['tutelar','tutela','informe técnico'],15:['apoyos','salvaguardias','capacidad jurídica','discapacidad']}

def table_spec(tb):
    rows = [[c.text.strip() for c in r.cells] for r in tb.rows]
    ficha = all(all(v in ('[Completar]', '') for v in r[1::2]) and len(r) % 2 == 0 for r in rows)
    if ficha:
        fields = []
        for r in rows:
            for i in range(0, len(r), 2):
                if r[i] and r[i] not in [f['label'] for f in fields]:
                    plain = unicodedata.normalize('NFKD', r[i].lower().replace('n.º', 'numero').replace('nº', 'numero')).encode('ascii', 'ignore').decode()
                    key = re.sub(r'[^a-z0-9]+', '_', plain).strip('_')[:40] or f'campo{len(fields)+1}'
                    base, n = key, 2
                    while key in [f['key'] for f in fields]: key = f'{base}_{n}'; n += 1
                    fields.append({'key': key, 'label': r[i]})
        return {'kind': 'ficha', 'columns': len(rows[0]), 'rows': rows, 'fields': fields}
    return {'kind': 'grid', 'columns': rows[0], 'blankRows': len(rows) - 1}

def parse(path, n):
    d = docx.Document(path); t = {'id': IDS[n], 'version': '1.0', 'number': n, 'aliases': ALIAS[n], 'sections': [], 'notes': []}
    cur = None; seen = set()
    def new(title, level, kind):
        nonlocal cur
        plain = unicodedata.normalize('NFKD', title.lower()).encode('ascii', 'ignore').decode()
        base = re.sub(r'[^a-z0-9]+', '-', re.sub(r'^[ivxl]+\.\s*|^\d+(\.\d+)*\.?\s*', '', plain)).strip('-')[:40] or 's'
        sid, k = base, 2
        while sid in seen: sid = f'{base}-{k}'; k += 1
        seen.add(sid)
        cur = {'id': sid, 'title': title, 'level': level, 'kind': kind, 'hint': '', 'table': None, 'fields': [], 'attach': False}
        t['sections'].append(cur)
    for el in d.element.body.iterchildren():
        if el.tag.endswith('}p'):
            p = Paragraph(el, d); tx = p.text.strip(); st = p.style.name
            if st == 'Insertar archivo adjunto':
                if cur is not None: cur['attach'] = True
                continue
            if not tx: continue
            if st == 'Title': t['title'] = tx
            elif st == 'Subtitle': t['name'] = tx
            elif st == 'Nota de uso': t['notes'].append(tx)
            elif st.startswith('Heading'): new(tx, int(st[-1]), 'section')
            elif st == 'Rótulo de formato': new(tx.split('—')[-1].strip(), 0, 'block')
            elif st == 'Indicación de redacción':
                if cur is None: new('Encabezado', 0, 'block')
                cur['hint'] = re.sub(r'^Qué incluir\.\s*', '', tx)
            elif st == 'Campo del formato':
                if cur is None: new('Encabezado', 0, 'block')
                cur['fields'].append(tx)
                if tx.startswith('Anexo ['): cur['attach'] = True
            else:
                if cur is not None and 'adjunto' in tx.lower(): cur['attach'] = True
        elif el.tag.endswith('}tbl'):
            if cur is None: new('Encabezado', 0, 'block')
            cur['table'] = table_spec(Table(el, d))
    for i, sec in enumerate(t['sections']):
        nxt = t['sections'][i + 1] if i + 1 < len(t['sections']) else None
        sec['container'] = (not sec['hint'] and not sec['table'] and not sec['fields'] and nxt is not None and nxt['level'] > sec['level'] > 0)
    return t

if __name__ == '__main__':
    os.makedirs(os.path.join(OUT, 'docx'), exist_ok=True)
    cat = []
    for f in sorted(glob.glob(os.path.join(SRC, '*.docx'))):
        n = int(os.path.basename(f)[:2]); t = parse(f, n); cat.append(t)
        shutil.copy(f, os.path.join(OUT, 'docx', t['id'] + '.docx'))
    json.dump(cat, open(os.path.join(OUT, 'templates.json'), 'w'), ensure_ascii=False, indent=1)
    print(len(cat), 'plantillas')
