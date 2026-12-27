import axe from 'axe-core';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { installFakeApi, installMedia, type Fake } from './fakeApi';

const T = { timeout: 4000 };
let api: Fake;

beforeEach(() => { vi.restoreAllMocks(); api = installFakeApi(true); installMedia(); URL.createObjectURL = vi.fn(() => 'blob:x'); });

describe('acceso directo (sin inicio de sesión)', () => {
  it('abre directo en la pantalla principal, sin login, sin cierre de sesión y sin cookies', async () => {
    const u = userEvent.setup();
    render(<App />);
    expect(await screen.findByRole('heading', { name: '¿Qué haremos hoy?' }, T)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Inicia sesión' })).toBeNull();
    expect(screen.queryByLabelText('Contraseña')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).toBeNull();
    expect(api.calls.some(c => c.path === '/api/login')).toBe(false);
    expect(document.cookie).toBe('');
    const r = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
    expect(r.violations.map(v => v.id)).toEqual([]);

    // y se puede trabajar y guardar de inmediato
    await u.click(screen.getByRole('button', { name: 'Nuevo informe' }));
    await u.type(await screen.findByLabelText(/Nombre corto/, {}, T), 'Caso directo');
    await u.type(screen.getByLabelText('N.º de expediente'), '1-2026');
    await u.click(screen.getByRole('button', { name: 'Continuar' }));
    await u.type(await screen.findByRole('searchbox', {}, T), 'visitas');
    await u.click((await screen.findAllByRole('radio'))[0]);
    await u.click(screen.getByRole('button', { name: 'Continuar' }));
    await u.type(await screen.findByLabelText('Tu nombre (firma el informe)', {}, T), 'Ana Prueba');
    await u.click(screen.getByRole('button', { name: 'Empezar' }));
    await screen.findByRole('heading', { name: 'Cuenta la visita' }, T);
    await waitFor(() => expect(api.server.reports.size).toBe(1), T);
    expect(api.calls.some(c => c.path === '/api/login')).toBe(false);
    expect(localStorage.getItem('dictamia:v2:acceso-directo')).toContain('Caso directo');
  });

  it('con login activado sigue pidiendo credenciales', async () => {
    api = installFakeApi(false);
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Inicia sesión' }, T)).toBeInTheDocument();
  });
});
