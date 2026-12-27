import docx, glob, re, os, json
from docx.table import Table
base={int(os.path.basename(f)[:2]):f for f in glob.glob('/home/claude/tpl/*.docx')}
banned=['Qué incluir','Nota de uso','Uso de la guía','Bloque del formato','[Completar]','Insertar archivo','[número de informe]','Indicación de redacción']
ok=True
for f in sorted(glob.glob('/tmp/docx-out/*.docx')):
    n=int(os.path.basename(f)[:2]); d=docx.Document(f); o=docx.Document(base[n])
    heads=[p.text for p in d.paragraphs if p.style.name.startswith('Heading')]
    oheads=[p.text for p in o.paragraphs if p.style.name.startswith('Heading')]
    # el original tiene "Anexo(s)" como Heading; en el final desaparece solo si no hay anexos (aquí hay anexos)
    levels=[int(p.style.name[-1]) for p in d.paragraphs if p.style.name.startswith('Heading')]
    olevels=[int(p.style.name[-1]) for p in o.paragraphs if p.style.name.startswith('Heading')]
    alltext='\n'.join(p.text for p in d.paragraphs)+'\n'.join(c.text for t in d.tables for r in t.rows for c in r.cells)
    leaks=[b for b in banned if b in alltext]
    # tablas: las del original + 1 de firmas si hay cierre
    firma=any('Cierre institucional' in p.text or True for p in [])  # se valida abajo
    sig_tables=len(d.tables)-len(o.tables)
    # cabeceras de columnas de las cuadrículas coinciden con el original
    def hdr(t): return [c.text for c in t.rows[0].cells]
    isficha0=lambda t: '[Completar]' in [c.text for c in t.rows[0].cells]
    od=[hdr(t) for t in o.tables if '[Completar]' not in [c.text for c in t.rows[0].cells]]
    dd=[hdr(t) for t in d.tables]
    missing=[h for h in od if h not in dd]
    # fichas: mismas etiquetas
    labels=lambda t:[c.text for r in t.rows for c in r.cells[::2]]
    isficha=lambda t: '[Completar]' in [c.text for c in t.rows[0].cells]
    ol=[labels(t) for t in o.tables if isficha(t)]
    dl=[labels(t) for t in d.tables]
    fmiss=[l for l in ol if l not in dl]
    status = (heads==oheads and levels==olevels and not leaks and sig_tables in (0,1) and not missing and not fmiss)
    ok&=status
    print(f"{n:02d}", 'OK ' if status else 'MAL', f"títulos {len(heads)}/{len(oheads)} tablas {len(d.tables)} (orig {len(o.tables)}) firma+{sig_tables} fuga={leaks} colfalta={len(missing)} fichafalta={len(fmiss)}")
    if not status:
        print('   dif títulos:', [h for h in oheads if h not in heads][:5], [h for h in heads if h not in oheads][:5])
print('TODO OK' if ok else 'HAY DIFERENCIAS')
