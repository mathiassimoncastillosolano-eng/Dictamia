import re, sys, json, time
from playwright.sync_api import sync_playwright, expect
import os; os.makedirs('/tmp/e2e-out', exist_ok=True)
URL='http://localhost:4173'
ARGS=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']
res=[]
def ok(name, cond, extra=''):
    res.append((name, bool(cond))); print(('OK  ' if cond else 'FALLA'), name, extra)

def overflow(page): return page.evaluate("document.documentElement.scrollWidth - window.innerWidth")

def run(p, label, size, shots):
    b=p.chromium.launch(args=ARGS); ctx=b.new_context(viewport=size, accept_downloads=True, permissions=['microphone'])
    page=ctx.new_page(); errors=[]
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type=='error' else None)
    page.goto(URL); expect(page.get_by_role('heading',name='Inicia sesión')).to_be_visible()
    ok(f'[{label}] sin desbordamiento horizontal en login', overflow(page)<=1, overflow(page))
    page.wait_for_timeout(1300); page.screenshot(path=f'/tmp/e2e-out/{label}-1-login.png')
    page.get_by_label('Correo').fill('ana@x.pe'); page.get_by_label('Contraseña').fill('mala'); page.get_by_role('button',name='Entrar').click()
    expect(page.get_by_role('alert')).to_contain_text('incorrectos')
    page.get_by_label('Contraseña').fill('clave-de-prueba-1'); page.get_by_role('button',name='Entrar').click()
    expect(page.get_by_role('heading',name='¿Qué haremos hoy?')).to_be_visible()
    ok(f'[{label}] login con cookie de sesión', any(c['name']=='dictamia_session' and c['httpOnly'] for c in ctx.cookies()))
    ok(f'[{label}] el secreto no está en el bundle', 'sk-test' not in page.content() and 'APP_TOKEN' not in page.content())
    page.wait_for_timeout(1300); page.screenshot(path=f'/tmp/e2e-out/{label}-1b-home.png')
    page.get_by_role('button',name='Nuevo informe').click()
    page.wait_for_selector('#case, #alias')
    if page.locator('#case').count(): page.locator('#case').select_option('new')
    page.get_by_label(re.compile('Nombre corto')).fill('Caso e2e'); page.get_by_label('N.º de expediente').fill('555-2026')
    page.get_by_role('button',name='Continuar').click()
    page.get_by_role('searchbox').fill('razón'); 
    expect(page.get_by_role('radio').first).to_be_attached()
    page.locator('label.opt', has_text='Razón de informe').click()
    ok(f'[{label}] búsqueda con tilde encuentra «Razón de informe»', page.get_by_role('radio').count()>=1)
    page.wait_for_timeout(1300); page.screenshot(path=f'/tmp/e2e-out/{label}-2-selector.png'); ok(f'[{label}] selector sin desbordamiento', overflow(page)<=1, overflow(page))
    page.get_by_role('button',name='Continuar').click()
    page.get_by_role('button',name='Trabajé acompañada').click(); page.get_by_role('button',name='Agregar profesional').click(); page.wait_for_timeout(1300); page.screenshot(path=f'/tmp/e2e-out/{label}-2b-participacion.png', full_page=True)
    page.get_by_role('button',name='Trabajé sola').click()
    page.get_by_label('Tu nombre (firma el informe)').fill('Ana Prueba'); page.get_by_role('button',name='Empezar').click()
    expect(page.get_by_role('heading',name='Cuenta la visita')).to_be_visible()
    # micrófono real (dispositivo falso) + guía abierta durante la grabación
    page.get_by_role('button',name='Grabar').click(); page.wait_for_timeout(1800)
    page.get_by_role('button',name='Ver guía de dictado').click()
    ok(f'[{label}] la guía se abre grabando y la grabación sigue', page.get_by_role('button',name=re.compile('Detener')).is_visible() and page.get_by_role('complementary').is_visible())
    page.wait_for_timeout(1300); page.screenshot(path=f'/tmp/e2e-out/{label}-3-dictado.png'); ok(f'[{label}] dictado sin desbordamiento', overflow(page)<=1, overflow(page))
    page.get_by_role('button',name=re.compile('Detener')).click()
    box=page.get_by_label(re.compile('Fragmento 1'))
    expect(box).to_have_value(re.compile('régimen de visitas'), timeout=15000)
    ok(f'[{label}] audio real → backend Go → transcripción', True, box.input_value()[:50])
    box.fill(box.input_value()+' Corrección manual.')
    page.get_by_role('button',name='Continuar').click()
    expect(page.get_by_role('heading',name='Unas preguntas sobre el caso')).to_be_visible(timeout=15000)
    page.get_by_label('¿En qué fecha se realizó la visita?').fill('12 de marzo')
    page.wait_for_timeout(1300); page.screenshot(path=f'/tmp/e2e-out/{label}-4-preguntas.png')
    page.get_by_role('button',name='Generar informe').click()
    expect(page.get_by_role('heading',name='Revisa tu informe')).to_be_visible(timeout=20000)
    page.wait_for_timeout(1300); page.screenshot(path=f'/tmp/e2e-out/{label}-5-revision.png', full_page=True); ok(f'[{label}] revisión sin desbordamiento', overflow(page)<=1, overflow(page))
    mark=page.get_by_role('button',name='Marcar como revisado'); ok(f'[{label}] revisar bloqueado con pendientes', mark.is_disabled())
    page.get_by_label('N.º de informe').fill('55-2026')
    for c in page.get_by_label('Pendientes').get_by_role('checkbox').all():
        if not c.is_checked(): c.check()
    ok(f'[{label}] sin pendientes se puede revisar', mark.is_enabled()); mark.click()
    with page.expect_download() as d: page.get_by_role('button',name='Descargar final').click()
    path=f'/tmp/e2e-out/{label}-final.docx'; d.value.save_as(path)
    ok(f'[{label}] Word final descargado', d.value.suggested_filename=='regimen-visitas-razon.docx', d.value.suggested_filename)
    # teclado y foco visible
    for _ in range(3): page.keyboard.press('Tab')
    focus=page.evaluate("(()=>{const e=document.activeElement;const s=getComputedStyle(e);return [e.tagName,s.outlineStyle,s.outlineWidth,s.boxShadow]})()")
    ok(f'[{label}] el foco con teclado es visible', focus[0]!='BODY' and (focus[1]!='none' or focus[3]!='none'), focus)
    # recarga: el informe se recupera
    page.reload(); expect(page.get_by_role('heading',name='¿Qué haremos hoy?')).to_be_visible(timeout=15000)
    page.get_by_role('button',name=re.compile('Caso e2e')).first.click(); expect(page.get_by_role('heading',name='Revisa tu informe')).to_be_visible()
    ok(f'[{label}] recargar conserva el informe', page.get_by_label('N.º de informe').input_value()=='55-2026')
    real=[e for e in errors if 'ERR_NAME_NOT_RESOLVED' not in e and '401' not in e]
    ok(f'[{label}] sin errores de JavaScript ni de consola (salvo fuentes sin internet y los 401 esperados)', not real, real[:3])
    b.close()

with sync_playwright() as p:
    run(p,'desktop',{'width':1280,'height':800},True)
    run(p,'movil',{'width':390,'height':844},True)
bad=[n for n,c in res if not c]
print('\nRESUMEN:', len(res)-len(bad),'de',len(res),'verificaciones correctas'); print('FALLAN:',bad)
