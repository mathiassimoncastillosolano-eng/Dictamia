import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { installFakeApi, installMedia, type Fake } from './fakeApi';

const T = { timeout: 4000 };
let api: Fake, stopped: boolean[], clicks: string[];

beforeEach(() => {
  vi.restoreAllMocks();
  api = installFakeApi(); stopped = installMedia(); clicks = [];
  URL.createObjectURL = vi.fn(() => 'blob:fake'); URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicks.push(this.download); });
});

async function login(u: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('heading', { name: 'Inicia sesión' }, T);
  await u.type(screen.getByLabelText('Correo'), 'ana@x.pe');
  await u.type(screen.getByLabelText('Contraseña'), 'mala');
  await u.click(screen.getByRole('button', { name: 'Entrar' }));
  expect(await screen.findByRole('alert', {}, T)).toHaveTextContent('incorrectos');
  await u.clear(screen.getByLabelText('Contraseña'));
  await u.type(screen.getByLabelText('Contraseña'), 'clave-correcta');
  await u.click(screen.getByRole('button', { name: 'Entrar' }));
  await screen.findByRole('heading', { name: '¿Qué haremos hoy?' }, T);
}

async function startReport(u: ReturnType<typeof userEvent.setup>) {
  await u.click(screen.getByRole('button', { name: 'Nuevo informe' }));
  await u.type(await screen.findByLabelText(/Nombre corto/, {}, T), 'Caso demo');
  await u.type(screen.getByLabelText('N.º de expediente'), '123-2026');
  await u.click(screen.getByRole('button', { name: 'Continuar' }));
  await u.type(await screen.findByRole('searchbox', {}, T), 'savry');
  const radios = await screen.findAllByRole('radio');
  expect(radios).toHaveLength(2);                                                // «con SAVRY» primero y «sin SAVRY» también aparece
  expect(radios[0].closest('label')).toHaveTextContent('Evaluación con SAVRY');
  expect(radios[1].closest('label')).toHaveTextContent('sin SAVRY');
  await u.click(radios[0]);
  await u.click(screen.getByRole('button', { name: 'Continuar' }));
  await u.click(await screen.findByRole('button', { name: 'Trabajé acompañada' }, T));
  const start = screen.getByRole('button', { name: 'Empezar' });
  expect(start).toBeDisabled();
  await u.type(screen.getByLabelText('Tu nombre (firma el informe)'), 'Ana Prueba');
  expect(start).toBeDisabled();
  await u.click(screen.getByRole('button', { name: 'Agregar profesional' }));
  await u.type(screen.getByLabelText('Nombre de la profesional 1'), 'Lucía Ficticia');
  await u.type(screen.getByLabelText('Disciplina de la profesional 1'), 'Psicología');
  await u.click(screen.getByLabelText('Su aporte está pendiente'));
  expect(start).toBeEnabled();
  await u.click(start);
  await screen.findByRole('heading', { name: 'Cuenta la visita' }, T);
}

describe('recorrido completo', () => {
  it('acompañada: sesión → informe → guía y grabación → preguntas → revisión bloqueada por pendientes', async () => {
    const u = userEvent.setup();
    const view = render(<App />);
    await login(u);
    await startReport(u);

    // guía y grabación a la vez
    const guideBtn = screen.getByRole('button', { name: 'Ver guía de dictado' });
    await u.click(screen.getByRole('button', { name: 'Grabar' }));
    expect(await screen.findByRole('button', { name: /Detener/ })).toBeInTheDocument();
    await u.click(guideBtn);
    expect(screen.getByRole('complementary', { name: 'Guía de dictado' })).toHaveTextContent(/acompañada de Lucía Ficticia/);
    expect(screen.getByRole('button', { name: /Detener/ })).toBeInTheDocument();           // la grabación sigue
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeDisabled();               // no se avanza grabando
    await u.click(screen.getByRole('button', { name: /Detener/ }));
    await waitFor(() => expect(screen.getByLabelText(/Fragmento 1/)).toHaveValue('texto transcrito'), T);
    expect(stopped.length).toBeGreaterThan(0);                                               // el micrófono se libera

    // falla de conexión: el trabajo se conserva y el reintento no duplica
    api.failTranscribe = 1;
    await u.click(screen.getByRole('button', { name: 'Grabar' }));
    await u.click(await screen.findByRole('button', { name: /Detener/ }));
    expect(await screen.findByRole('alert', {}, T)).toHaveTextContent('Se interrumpió la conexión');
    expect(screen.getAllByLabelText(/Fragmento/)).toHaveLength(2);
    await u.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.getByLabelText(/Fragmento 2/)).toHaveValue('texto transcrito'), T);
    expect(screen.getAllByLabelText(/Fragmento/)).toHaveLength(2);
    expect(api.calls.filter(c => c.path === '/api/transcribe')).toHaveLength(3);

    // corregir la transcripción y escribir sin micrófono
    const f2 = screen.getByLabelText(/Fragmento 2/);
    await u.clear(f2); await u.type(f2, 'Texto corregido por la usuaria');
    await u.click(screen.getByRole('button', { name: 'Escribir' }));
    await u.type(screen.getByLabelText(/Fragmento 3/), 'Dato escrito a mano');

    // continuar → preguntas
    await u.click(screen.getByRole('button', { name: 'Continuar' }));
    await screen.findByRole('heading', { name: 'Unas preguntas sobre el caso' }, T);
    expect(screen.getAllByRole('combobox')).toHaveLength(3);
    await u.type(screen.getByLabelText('¿Qué fecha fue la visita?'), '12 de marzo');
    await u.click(screen.getByRole('button', { name: 'Generar informe' }));
    await screen.findByRole('heading', { name: 'Revisa tu informe' }, T);

    // lo enviado a redactar proviene de la versión confirmada y del equipo
    const dr = api.calls.filter(c => c.path === '/api/draft')[0].body;
    expect(dr.template).toBe('infraccion-con-savry');
    expect(dr.story).toBe('texto transcrito\n\nTexto corregido por la usuaria\n\nDato escrito a mano'); // el fragmento 2 se envía corregido, no el original
    expect(dr.mode).toBe('acompanada');
    expect(dr.team[0]).toMatchObject({ name: 'Ana Prueba', signs: true });
    expect(dr.team[1]).toMatchObject({ name: 'Lucía Ficticia', status: 'pendiente', signs: false });
    expect(dr.answers[0]).toMatchObject({ a: '12 de marzo', status: 'respondido' });
    expect(dr.answers[1].status).toBe('por_confirmar');                                       // omitida: queda como faltante

    // pendientes bloquean la revisión
    const mark = screen.getByRole('button', { name: 'Marcar como revisado' });
    expect(mark).toBeDisabled();
    expect(screen.getByText(/Falta el número de informe/)).toBeInTheDocument();
    expect(screen.getByText(/Hay aportes de otras profesionales pendientes/)).toBeInTheDocument();
    expect(screen.getAllByText('Pregunta sin responder: ¿Quién estuvo presente?').length).toBe(2); // en la lista de bloqueos y como casilla
    await u.click(screen.getByRole('button', { name: 'Descargar borrador' }));
    await waitFor(() => expect(clicks).toContain('infraccion-con-savry-borrador.docx'), T);

    await u.type(screen.getByLabelText('N.º de informe'), '123-2026');
    await u.clear(screen.getAllByLabelText('Nombres y apellidos')[0]);
    await u.type(screen.getAllByLabelText('Nombres y apellidos')[0], 'Persona Ficticia');
    for (const c of screen.getAllByRole('checkbox')) if (!(c as HTMLInputElement).checked && c.closest('div[aria-label="Pendientes"]')) await u.click(c);
    expect(mark).toBeDisabled();                                                              // aún hay un aporte pendiente de la psicóloga
    expect(screen.getByText(/Hay aportes de otras profesionales pendientes/)).toBeInTheDocument();
  });
});
