import type { TranscriptSegment } from '@studyvault/shared';

const toSec = (t: string) => {
  const [h, m, s] = t.split(':');
  return Number(h) * 3600 + Number(m) * 60 + Number(s!.replace(',', '.'));
};

const norm = (t: string) =>
  t
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

/**
 * Convierte una transcripción WebVTT de Zoom («Nombre Apellido: texto») en segmentos.
 *
 * Privacidad: NUNCA se guardan nombres de participantes. El profesor (por nombre conocido de la asignatura o,
 * si no se conoce, el hablante claramente dominante, ≥40 % del texto) queda como «Profesor»; el resto, «Estudiante».
 */
export function parseZoomVtt(vtt: string, teacherNames: string[] = []): TranscriptSegment[] {
  const raw: { start: number; end: number; who: string | null; text: string }[] = [];
  for (const block of vtt.split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/).filter(Boolean);
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx < 0) continue;
    const [a, b] = lines[timeIdx]!.split('-->').map((x) => x.trim().split(' ')[0]!);
    const body = lines.slice(timeIdx + 1).join(' ').trim();
    if (!body) continue;
    const m = body.match(/^([^:]{2,60}):\s+(.*)$/);
    raw.push({ start: toSec(a!), end: toSec(b!), who: m ? m[1]!.trim() : null, text: (m ? m[2]! : body).trim() });
  }

  const teachers = teacherNames.map(norm).filter(Boolean);
  const isTeacher = (who: string) => {
    const w = norm(who);
    return teachers.some((t) => t === w || t.startsWith(w) || w.startsWith(t) || t.split(' ')[0] === w.split(' ')[0]);
  };
  let teacher = raw.find((r) => r.who && isTeacher(r.who))?.who ?? null;
  if (!teacher) {
    const words = new Map<string, number>();
    for (const r of raw) if (r.who) words.set(r.who, (words.get(r.who) ?? 0) + r.text.split(' ').length);
    const total = [...words.values()].reduce((x, y) => x + y, 0);
    const [top, n] = [...words.entries()].sort((x, y) => y[1] - x[1])[0] ?? [null, 0];
    if (top && total && n / total >= 0.4) teacher = top;
  }
  return raw.map((r) => ({
    start: r.start,
    end: r.end,
    text: r.text,
    speaker: r.who == null ? null : r.who === teacher ? 'Profesor' : 'Estudiante',
  }));
}
