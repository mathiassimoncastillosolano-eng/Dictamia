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

async function login(u: U) {
  await screen.findByRole('heading', { name: 'Inicia sesión' }, T);
  await u.type(screen.getByLabelText('Correo'), 'ana@x.pe'); await u.type(screen.getByLabelText('Contraseña'), 'clave-correcta');
  await u.click(screen.getByRole('button', { name: 'Entrar' }));
  await screen.findByRole('heading', { name: '¿Qué haremos hoy?' }, T);
}
async function wizard(u: U, term: string) {
  await u.click(screen.getByRole('button', { name: 'Nuevo informe' }));
  const alias = await screen.findByLabelText(/Nombre corto/, {}, T).catch(() => null);
  if (alias) { await u.type(alias, 'Caso srv'); await u.type(screen.getByLabelText('N.º de expediente'), '321-2026'); }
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
  await u.type(screen.getByLabelText(/Fragmento 1/), 'Visité el domicilio.');
  await u.click(screen.getByRole('button', { name: 'Continuar' }));
  await screen.findByRole('heading', { name: 'Unas preguntas sobre el caso' }, T);
  await u.click(screen.getByRole('button', { name: 'Omitir preguntas' }));
  await screen.findByRole('heading', { name: 'Revisa tu informe' }, T);
}
const only = (f: Fake) => [...f.server.reports.entries()][0];
const png = () => new File([new Uint8Array([137, 80, 78, 71])], 'foto.png', { type: 'image/png' });

describe('persistencia en el servidor', () => {
  it('guarda en el servidor con revisión y un informe se recupera desde otro equipo', async () => {
    const u = userEvent.setup();
    const view = render(<App />);
    await login(u); await wizard(u, 'razon');
    await waitFor(() => expect(only(api)).toBeDefined(), T);
    expect(api.server.cases.size).toBe(1);                                                   // primero el caso, luego el informe
    expect(api.calls.findIndex(c => c.method === 'PUT' && c.path.startsWith('/api/cases/'))).toBeLessThan(api.calls.findIndex(c => c.method === 'PUT' && c.path.startsWith('/api/reports/')));
    await u.click(screen.getByRole('button', { name: 'Escribir' }));
    await u.type(screen.getByLabelText(/Fragmento 1/), 'Texto que debe quedar en el servidor');
    await waitFor(() => expect(JSON.stringify(only(api)[1].data)).toContain('Texto que debe quedar en el servidor'), T);
    expect(only(api)[1].rev).toBeGreaterThan(1);
    expect(only(api)[1].data).not.toHaveProperty('rev');                                       // la revisión es del servidor, no viaja en los datos
    expect(screen.getByText(/Guardado en el servidor/)).toBeInTheDocument();
    view.unmount(); localStorage.clear();                                                      // «otro equipo»: sin copia local
    render(<App />);
    await screen.findByRole('heading', { name: '¿Qué haremos hoy?' }, T);
    await u.click(await screen.findByRole('button', { name: 'Continuar borrador' }, T));
    expect(await screen.findByLabelText(/Fragmento 1/, {}, T)).toHaveValue('Texto que debe quedar en el servidor');
  });

  it('conflicto: otro equipo guardó antes → se puede usar la del servidor o guardar encima', async () => {
    const u = userEvent.setup();
    render(<App />);
    await login(u); await wizard(u, 'razon');
    await waitFor(() => expect(only(api)).toBeDefined(), T);
    const [id, rep] = only(api);
    api.server.reports.set(id, { ...rep, rev: rep.rev + 1, data: { ...rep.data, number: 'DESDE-OTRO-EQUIPO' } });   // alguien más guardó
    await u.click(screen.getByRole('button', { name: 'Escribir' }));
    await u.type(screen.getByLabelText(/Fragmento 1/), 'Mi texto');
    const banner = await screen.findByText(/cambió en otro lugar/, {}, T);
    expect(banner).toBeInTheDocument();
    const putsBefore = api.calls.filter(c => c.method === 'PUT' && c.path === `/api/reports/${id}`).length;
    await u.type(screen.getByLabelText(/Fragmento 1/), ' más');                                // mientras hay conflicto no se pisa nada
    expect(api.calls.filter(c => c.method === 'PUT' && c.path === `/api/reports/${id}`).length).toBe(putsBefore);
    await u.click(screen.getByRole('button', { name: 'Guardar la mía encima' }));
    await waitFor(() => expect(JSON.stringify(only(api)[1].data)).toContain('Mi texto más'), T);
    expect(screen.queryByText(/cambió en otro lugar/)).toBeNull();
  });

  it('conflicto: usar la versión del servidor descarta la mía', async () => {
    const u = userEvent.setup();
    render(<App />);
    await login(u); await wizard(u, 'razon');
    await waitFor(() => expect(only(api)).toBeDefined(), T);
    const [id, rep] = only(api);
    const frag = { id: 'f1', text: 'Texto del otro equipo', kind: 'escrito', state: 'ok' };
    api.server.reports.set(id, { ...rep, rev: rep.rev + 1, data: { ...rep.data, fragments: [frag] } });
    await u.click(screen.getByRole('button', { name: 'Escribir' }));
    await u.type(screen.getByLabelText(/Fragmento 1/), 'x');
    await screen.findByText(/cambió en otro lugar/, {}, T);
    await u.click(screen.getByRole('button', { name: 'Usar la versión del servidor' }));
    expect(await screen.findByLabelText(/Fragmento 1/, {}, T)).toHaveValue('Texto del otro equipo');
    expect(screen.getAllByLabelText(/Fragmento/)).toHaveLength(1);
  });

  it('sin conexión los cambios quedan a salvo y se guardan al volver', async () => {
    const u = userEvent.setup();
    render(<App />);
    await login(u); await wizard(u, 'razon');
    await waitFor(() => expect(only(api)).toBeDefined(), T);
    api.offline = true;
    await u.click(screen.getByRole('button', { name: 'Escribir' }));
    await u.type(screen.getByLabelText(/Fragmento 1/), 'Escrito sin internet');
    expect(await screen.findByText(/Sin conexión/, {}, T)).toBeInTheDocument();
    expect(localStorage.getItem('dictamia:v2:ana@x.pe')).toContain('Escrito sin internet');   // copia local
    expect(localStorage.getItem('dictamia:v2:ana@x.pe')).toMatch(/"dirty":\["/);
    expect(JSON.stringify(only(api)[1].data)).not.toContain('Escrito sin internet');
    api.offline = false;
    await waitFor(() => expect(JSON.stringify(only(api)[1].data)).toContain('Escrito sin internet'), T);
    await waitFor(() => expect(localStorage.getItem('dictamia:v2:ana@x.pe')).toMatch(/"dirty":\[\]/), T);
  });

  it('al entrar con cambios sin enviar, los reenvía; si el servidor avanzó, avisa del conflicto', async () => {
    const u = userEvent.setup();
    const view = render(<App />);
    await login(u); await wizard(u, 'razon');
    await waitFor(() => expect(only(api)).toBeDefined(), T);
    api.offline = true;
    await u.click(screen.getByRole('button', { name: 'Escribir' }));
    await u.type(screen.getByLabelText(/Fragmento 1/), 'Pendiente de envío');
    await screen.findByText(/Sin conexión/, {}, T);
    view.unmount();                                                                           // se cierra la pestaña sin conexión
    api.offline = false;
    const [id, rep] = only(api);
    api.server.reports.set(id, { ...rep, rev: rep.rev + 1, data: { ...rep.data, number: 'OTRO' } });
    render(<App />);
    await screen.findByRole('heading', { name: '¿Qué haremos hoy?' }, T);
    await u.click(await screen.findByRole('button', { name: 'Continuar borrador' }, T));
    expect(await screen.findByText(/cambió en otro lugar/, {}, T)).toBeInTheDocument();
    expect(await screen.findByLabelText(/Fragmento 1/, {}, T)).toHaveValue('Pendiente de envío');   // no se pierde lo escrito
  });

  it('eliminar un informe lo borra del servidor y de la lista', async () => {
    const u = userEvent.setup();
    render(<App />);
    await login(u); await wizard(u, 'seguimiento'); await toReview(u);
    await waitFor(() => expect(JSON.stringify(only(api)[1].data)).toContain('"status":"borrador"'), T);
    await u.click(screen.getByRole('button', { name: 'Eliminar informe' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(/versiones y sus anexos/);
    await u.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(api.server.reports.size).toBe(1);
    await u.click(screen.getByRole('button', { name: 'Eliminar informe' }));
    await u.click(screen.getByRole('button', { name: 'Sí, eliminar' }));
    await screen.findByRole('heading', { name: '¿Qué haremos hoy?' }, T);
    expect(api.server.reports.size).toBe(0);
    expect(screen.queryByText(/Caso srv/)).toBeNull();
    expect(screen.getByText(/Informe eliminado/)).toBeInTheDocument();
  });

  it('las fotos se suben al servidor, se ven y se borran allí al quitarlas', async () => {
    const u = userEvent.setup();
    render(<App />);
    await login(u); await wizard(u, 'seguimiento'); await toReview(u);
    await u.upload(screen.getByLabelText('Agregar fotos'), [png(), png()]);
    await waitFor(() => expect(api.server.annexes.size).toBe(2), T);
    await waitFor(() => expect(api.calls.filter(c => c.method === 'GET' && c.path.includes('/annexes/')).length).toBeGreaterThanOrEqual(2), T);
    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(2), T);
    const [id] = only(api);
    await waitFor(() => expect(JSON.stringify(only(api)[1].data.annexes)).toContain('"type":"foto"'), T);
    expect(only(api)[1].data.annexes).toHaveLength(2);
    expect(JSON.stringify(only(api)[1].data)).not.toContain('data:image');                   // la imagen no viaja dentro del informe
    expect(api.calls.some(c => c.method === 'PUT' && c.path.startsWith(`/api/reports/${id}/annexes/`))).toBe(true);
    await u.click(screen.getAllByRole('button', { name: 'Quitar' })[0]);
    await waitFor(() => expect(api.server.annexes.size).toBe(1), T);
  });

  it('el servidor puede rechazar «revisado» y la pantalla vuelve a borrador con el motivo', async () => {
    const u = userEvent.setup();
    render(<App />);
    await login(u); await wizard(u, 'seguimiento'); await toReview(u);
    await u.type(screen.getByLabelText('N.º de informe'), '9-2026');
    const a = screen.getByLabelText('A'); await u.clear(a); await u.type(a, 'Juzgado');
    for (const c of within(screen.getByLabelText('Pendientes')).getAllByRole('checkbox')) if (!(c as HTMLInputElement).checked) await u.click(c);
    await waitFor(() => expect(screen.getByText(/Guardado en el servidor/)).toBeInTheDocument(), T);
    api.rejectRevisado = true;
    await u.click(screen.getByRole('button', { name: 'Marcar como revisado' }));
    expect(await screen.findByText(/Falta algo que solo el servidor sabe/, {}, T)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Marcar como revisado' }, T)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Descargar final' })).toBeNull();
  });
});

describe('valoración SAVRY', () => {
  it('no se puntúa sola: exige registro validado por quien aplicó el instrumento', async () => {
    const u = userEvent.setup();
    render(<App />);
    await login(u); await wizard(u, 'savry'); await toReview(u);
    expect(screen.getByRole('group', { name: /Registro SAVRY/ })).toBeInTheDocument();
    expect(screen.getByText(/no puntúa ni aplica el SAVRY/)).toBeInTheDocument();
    expect(screen.getByText('La valoración SAVRY está pendiente de validación profesional')).toBeInTheDocument();
    const check = screen.getByLabelText(/validados por la profesional responsable/);
    expect(check).toBeDisabled();                                                              // sin responsable no se puede validar
    await u.type(screen.getByLabelText('Profesional que aplicó el instrumento'), 'Psic. Lucía Ficticia');
    await u.type(screen.getByLabelText('Versión del instrumento'), '2.0');
    expect(check).toBeEnabled(); await u.click(check);
    expect(screen.queryByText('La valoración SAVRY está pendiente de validación profesional')).toBeNull();
    // al regenerar una sección, los registros validados viajan al servidor como datos «savry.*»
    await u.click(screen.getAllByRole('button', { name: 'Regenerar esta sección' })[0]);
    await u.click(screen.getByRole('button', { name: 'Sí, reemplazar' }));
    await waitFor(() => expect(api.calls.filter(c => c.path === '/api/draft').length).toBe(2), T);
    const facts = api.calls.filter(c => c.path === '/api/draft')[1].body.facts;
    expect(facts).toMatchObject({ 'savry.validado': 'sí', 'savry.responsable': 'Psic. Lucía Ficticia', 'savry.version': '2.0' });
  });
});
