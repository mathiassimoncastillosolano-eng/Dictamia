import type { TemplateInfo } from './types';

export const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Busca por nombre y alias, sin tildes ni mayúsculas. Sin texto devuelve todas. */
export function searchTemplates(list: TemplateInfo[], query: string): TemplateInfo[] {
  const tokens = norm(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return list;
  return list
    .map(t => {
      const name = norm(t.name), aliases = t.aliases.map(norm);
      let score = 0;
      for (const tk of tokens) {
        const hit = aliases.some(a => a === tk) ? 3 : aliases.some(a => a.includes(tk)) ? 2 : name.includes(tk) ? 1 : 0;
        if (!hit) return { t, score: 0 };
        score += hit;
      }
      return { t, score };
    })
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score || a.t.number - b.t.number)
    .map(x => x.t);
}
