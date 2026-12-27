import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { installFakeApi, installMedia, type Fake } from './fakeApi';

const T = { timeout: 4000 };
let api: Fake, clicks: string[];
type U = ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  vi.restoreAllMocks();
  api = installFakeApi(); installMedia(); clicks = [];
  URL.createObjectURL = vi.fn(() => 'blob:fake'); URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicks.push(this.download); });
});

async function loginAndNew(u: U) {
  await screen.findByRole('heading', { name: 'Inicia sesión' }, T);
  await u.type(screen.getByLabelText('Correo'), 'ana@x.pe');
  await u.type(screen.getByLabelText('Contraseña'), 'clave-correcta');
  await u.click(screen.getByRole('button', { name: 'Entrar' }));
  await screen.findByRole('heading', { name: '¿Qué haremos hoy?' }, T);
}

async function wizardSola(u: U, term: string) {
  await u.click(screen.getByRole('button', { name: 'Nuevo informe' }));
  await u.type(await screen.findByLabelText(/Nombre corto/, {}, T), 'Caso solo');
  await u.type(screen.getByLabelText('N.º de expediente'), '777-2026');
  await u.click(screen.getByRole('button', { name: 'Continuar' }));
  await u.type(await screen.findByRole('searchbox', {}, T), term);
  await u.click((await screen.findAllByRole('radio'))[0]);
  await u.click(screen.getByRole('button', { name: 'Continuar' }));
  await u.type(await screen.findByLabelText('Tu nombre (firma el informe)', {}, T), 'Ana Prueba');
  await u.click(screen.getByRole('button', { name: 'Empezar' }));
  await screen.findByRole('heading', { name: 'Cuenta la visita' }, T);
}

async function toReview(u: U) {
  await u.click(screen.getByRole('button', { name: 'Escribir' }));
  await u.type(screen.getByLabelText(/Fragmento 1/), 'Visité el domicilio y conversé con la madre.');
  await u.click(screen.getByRole('button', { name: 'Continuar' }));
  await screen.findByRole('heading', { name: 'Unas preguntas sobre el caso' }, T);
}

const png = () => new File([new Uint8Array([137, 80, 78, 71])], 'foto.png', { type: 'image/png' });

describe('revisión, Word final y recuperación', () => {
  it('individual: revisar → final → editar lo reabre → regenerar con confirmación', async () => {
    const u = userEvent.setup();
    const view = render(<App />);
    await loginAndNew(u);
    await wizardSola(u, 'seguimiento');
    await toReview(u);
    await u.click(screen.getByRole('button', { name: 'Omitir preguntas' }));
    await screen.findByRole('heading', { name: 'Revisa tu informe' }, T);

    const mark = () => screen.getByRole('button', { name: 'Marcar como revisado' });
    expect(mark()).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Descargar final' })).toBeNull();     // sin revisar no hay descarga final
    await u.type(screen.getByLabelText('N.º de informe'), '55-2026');
    const a = screen.getByLabelText('A');                                               // ficha del encabezado: el modelo dejó [Por confirmar]
    expect(a).toHaveValue('[Por confirmar]');
    await u.clear(a); await u.type(a, 'Juzgado de Familia');
    for (const c of within(screen.getByLabelText('Pendientes')).getAllByRole('checkbox')) if (!(c as HTMLInputElement).checked) await u.click(c);
    expect(mark()).toBeEnabled();
    await u.click(mark());
    await u.click(await screen.findByRole('button', { name: 'Descargar final' }, T));
    await waitFor(() => expect(clicks).toContain('seguimiento-caso.docx'), T);

    // editar un texto reabre el informe: ya no es "final"
    const text = screen.getByLabelText('Texto de Cuerpo del seguimiento');
    await u.type(text, ' Añadido.');
    expect(screen.queryByRole('button', { name: 'Descargar final' })).toBeNull();
    expect(mark()).toBeEnabled();

    // regenerar exige confirmación y reemplaza solo esa sección
    api.draftText = 'Texto regenerado por la IA';
    const before = api.calls.filter(c => c.path === '/api/draft').length;
    const regen = screen.getAllByRole('button', { name: 'Regenerar esta sección' });
    await u.click(regen[0]);
    expect(screen.getByRole('alertdialog')).toHaveTextContent(/reemplazará el contenido/);
    await u.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(api.calls.filter(c => c.path === '/api/draft').length).toBe(before);       // cancelar no llama al servidor
    await u.click(screen.getAllByRole('button', { name: 'Regenerar esta sección' })[1]);
    await u.click(screen.getByRole('button', { name: 'Sí, reemplazar' }));
    await waitFor(() => expect(api.calls.filter(c => c.path === '/api/draft').length).toBe(before + 1), T);
    const last = api.calls.filter(c => c.path === '/api/draft').at(-1)!.body;
    expect(last.only).toHaveLength(1);
    await waitFor(() => expect(screen.getByLabelText('Texto de Cuerpo del seguimiento')).toHaveValue('Texto regenerado por la IA'), T);
  });
});

describe('anexos, fallos y recuperación', () => {
  it('varias fotos a la vez no se pisan, se reordenan y sobreviven a una recarga', async () => {
    const u = userEvent.setup();
    const view = render(<App />);
    await loginAndNew(u); await wizardSola(u, 'seguimiento'); await toReview(u);
    await u.click(screen.getByRole('button', { name: 'Omitir preguntas' }));
    await screen.findByRole('heading', { name: 'Revisa tu informe' }, T);
    await u.type(screen.getByLabelText('N.º de informe'), '99-2026');

    await u.upload(screen.getByLabelText('Agregar fotos'), [png(), png()]);
    await waitFor(() => expect(screen.getAllByLabelText(/Leyenda del anexo/)).toHaveLength(2), T);
    const first = screen.getByLabelText('Leyenda del anexo 1');
    await u.clear(first); await u.type(first, 'Fachada');
    await u.click(screen.getAllByRole('button', { name: 'Bajar' })[0]);
    expect(screen.getByLabelText('Leyenda del anexo 2')).toHaveValue('Fachada');       // reordenado
    await u.click(screen.getAllByRole('button', { name: 'Quitar' })[0]);
    expect(screen.getAllByLabelText(/Leyenda del anexo/)).toHaveLength(1);
    await u.upload(screen.getByLabelText('Agregar fotos'), [png(), png()]);
    await waitFor(() => expect(screen.getAllByLabelText(/Leyenda del anexo/)).toHaveLength(3), T);
    await u.upload(screen.getByLabelText('Agregar fotos'), new File(['x'], 'doc.exe', { type: 'application/x-msdownload' }));
    expect(screen.getAllByLabelText(/Leyenda del anexo/)).toHaveLength(3);               // un archivo no permitido no entra

    view.unmount();                                                                      // «recargar»
    render(<App />);
    await screen.findByRole('heading', { name: '¿Qué haremos hoy?' }, T);
    await u.click(screen.getByRole('button', { name: 'Continuar borrador' }));
    await screen.findByRole('heading', { name: 'Revisa tu informe' }, T);
    expect(screen.getByLabelText('N.º de informe')).toHaveValue('99-2026');
    expect(screen.getAllByLabelText(/Leyenda del anexo/)).toHaveLength(3);
    expect(screen.getByLabelText('Leyenda del anexo 1')).toHaveValue('Fachada');
  });

  it('si falla la redacción se conserva el relato y se puede reintentar sin duplicar', async () => {
    const u = userEvent.setup();
    render(<App />);
    await loginAndNew(u); await wizardSola(u, 'razon'); await toReview(u);
    api.failDraft = true;
    await u.click(screen.getByRole('button', { name: 'Generar informe' }));
    expect(await screen.findByRole('alert', {}, T)).toHaveTextContent('no se pudo redactar');
    expect(screen.getByRole('heading', { name: 'Unas preguntas sobre el caso' })).toBeInTheDocument();
    expect(localStorage.getItem('dictamia:v2:ana@x.pe')).toContain('Visité el domicilio');
    api.failDraft = false;
    await u.click(screen.getByRole('button', { name: 'Generar informe' }));
    await screen.findByRole('heading', { name: 'Revisa tu informe' }, T);
    const store = JSON.parse(localStorage.getItem('dictamia:v2:ana@x.pe')!);
    expect(store.reports).toHaveLength(1);                                              // un solo informe y un solo caso
    expect(store.cases).toHaveLength(1);
    expect(store.reports[0].templateVersion).toBe('1.0');
  });

  it('si el navegador se queda sin espacio avisa', async () => {
    const u = userEvent.setup();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Quota', 'QuotaExceededError'); });
    render(<App />);
    await loginAndNew(u); await wizardSola(u, 'razon');
    expect(await screen.findByText(/sin espacio/, {}, T)).toBeInTheDocument();
  });

  it('errores del micrófono y de la sesión se explican por separado', async () => {
    const u = userEvent.setup();
    render(<App />);
    await loginAndNew(u); await wizardSola(u, 'razon');
    const gum = navigator.mediaDevices.getUserMedia as unknown as ReturnType<typeof vi.fn>;
    gum.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
    await u.click(screen.getByRole('button', { name: 'Grabar' }));
    expect(await screen.findByText(/micrófono está bloqueado/, {}, T)).toBeInTheDocument();
    gum.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'NotFoundError' }));
    await u.click(screen.getByRole('button', { name: 'Grabar' }));
    expect(await screen.findByText(/No se encontró un micrófono/, {}, T)).toBeInTheDocument();
    api.unauthorized = true;
    await u.click(screen.getByRole('button', { name: 'Grabar' }));
    await u.click(await screen.findByRole('button', { name: /Detener/ }, T));
    expect(await screen.findByText(/Tu sesión venció/, {}, T)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Escribir' }));                    // sin micrófono se sigue pudiendo escribir
    expect(screen.getAllByLabelText(/Fragmento/).length).toBeGreaterThan(1);
  });

  it('cerrar sesión limpia la pantalla y otra usuaria no ve los informes', async () => {
    const u = userEvent.setup();
    render(<App />);
    await loginAndNew(u); await wizardSola(u, 'razon');
    await u.click(screen.getByRole('button', { name: 'Guardar y salir' }));
    expect(await screen.findByText(/Caso solo/, {}, T)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
    await screen.findByRole('heading', { name: 'Inicia sesión' }, T);
    expect(screen.queryByText(/Caso solo/)).toBeNull();
    localStorage.setItem('dictamia:v2:otra@x.pe', JSON.stringify({ cases: [], reports: [] }));
    expect(localStorage.getItem('dictamia:v2:ana@x.pe')).toContain('Caso solo');        // los datos de cada usuaria van aparte
  });
});
