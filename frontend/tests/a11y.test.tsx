import axe from 'axe-core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { installFakeApi, installMedia } from './fakeApi';

const T = { timeout: 4000 };
beforeEach(() => { vi.restoreAllMocks(); installFakeApi(); installMedia(); URL.createObjectURL = vi.fn(() => 'blob:x'); });

async function violations() {
  const r = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } }); // jsdom no calcula colores
  return r.violations.map(v => `${v.id}: ${v.nodes.slice(0, 2).map(n => n.target.join(' ')).join(' | ')}`);
}

describe('accesibilidad (axe)', () => {
  it('login, nuevo informe, dictado con guía, preguntas y revisión no tienen violaciones', async () => {
    const u = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Inicia sesión' }, T);
    expect(await violations()).toEqual([]);
    await u.type(screen.getByLabelText('Correo'), 'ana@x.pe'); await u.type(screen.getByLabelText('Contraseña'), 'clave-correcta');
    await u.click(screen.getByRole('button', { name: 'Entrar' }));
    await screen.findByRole('heading', { name: '¿Qué haremos hoy?' }, T);
    expect(await violations()).toEqual([]);
    await u.click(screen.getByRole('button', { name: 'Nuevo informe' }));
    await u.type(await screen.findByLabelText(/Nombre corto/, {}, T), 'Caso'); await u.type(screen.getByLabelText('N.º de expediente'), '1');
    expect(await violations()).toEqual([]);
    await u.click(screen.getByRole('button', { name: 'Continuar' }));
    await screen.findByRole('searchbox', {}, T);
    expect(await violations()).toEqual([]);
    await u.click((await screen.findAllByRole('radio'))[0]);
    await u.click(screen.getByRole('button', { name: 'Continuar' }));
    await u.click(await screen.findByRole('button', { name: 'Trabajé acompañada' }, T));
    await u.click(screen.getByRole('button', { name: 'Agregar profesional' }));
    expect(await violations()).toEqual([]);
    await u.type(screen.getByLabelText('Tu nombre (firma el informe)'), 'Ana');
    await u.type(screen.getByLabelText('Nombre de la profesional 1'), 'Lu'); await u.type(screen.getByLabelText('Disciplina de la profesional 1'), 'Psic');
    await u.click(screen.getByRole('button', { name: 'Empezar' }));
    await screen.findByRole('heading', { name: 'Cuenta la visita' }, T);
    await u.click(screen.getByRole('button', { name: 'Ver guía de dictado' }));
    await u.click(screen.getByRole('button', { name: 'Escribir' }));
    await u.type(screen.getByLabelText(/Fragmento 1/), 'Relato');
    expect(await violations()).toEqual([]);
    await u.click(screen.getByRole('button', { name: 'Continuar' }));
    await screen.findByRole('heading', { name: 'Unas preguntas sobre el caso' }, T);
    expect(await violations()).toEqual([]);
    await u.click(screen.getByRole('button', { name: 'Generar informe' }));
    await screen.findByRole('heading', { name: 'Revisa tu informe' }, T);
    expect(await violations()).toEqual([]);
  });
});
