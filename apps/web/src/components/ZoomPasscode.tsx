import type { RecordingItem } from '@studyvault/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { dateTime } from '../lib/format';
import { Button, cn, ErrorBox, Input } from './ui';

const BUSY = new Set(['pending', 'downloading', 'transcribing', 'analyzing']);

/** Las grabaciones de Zoom del campus piden el código que el campus muestra al alumno bajo cada grabación. */
export const needsZoomCode = (r: RecordingItem) =>
  r.platform === 'zoom' && r.status !== 'ready' && r.status !== 'unavailable' && !BUSY.has(r.status);

/**
 * Cuadro para pegar el código de acceso de una grabación de Zoom, con acceso directo a esa grabación en el campus.
 * El código solo viaja al proceso local de StudyVault para abrir la grabación; no se guarda.
 */
export function ZoomPasscode({ rec, compact = false }: { rec: RecordingItem; compact?: boolean }) {
  const qc = useQueryClient();
  const [code, setCode] = useState('');
  const send = useMutation({
    mutationFn: () => api.processRecording(rec.id, false, code.trim()),
    onSuccess: () => {
      setCode('');
      void qc.invalidateQueries({ queryKey: ['recording', rec.id] });
      void qc.invalidateQueries({ queryKey: ['recordings'] });
    },
  });

  return (
    <div className={cn(compact ? 'space-y-1.5' : 'space-y-2')}>
      {!compact && (
        <p className="text-muted text-xs">
          Ábrela en el campus, busca «{rec.title}» del {dateTime(rec.recordedAt)} y copia el código que
          aparece bajo la grabación. Solo se usa para abrir esta grabación y no se guarda.
        </p>
      )}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim()) send.mutate();
        }}
      >
        {rec.url && (
          <a
            href={rec.url}
            target="_blank"
            rel="noreferrer"
            className="surface-2 inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm hover:underline"
          >
            Abrir en el campus <ExternalLink className="size-3.5" />
          </a>
        )}
        <Input
          type="password"
          autoComplete="off"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Pega aquí el código"
          aria-label={`Código de acceso de ${rec.title}`}
          className="max-w-[14rem]"
        />
        <Button variant="primary" type="submit" loading={send.isPending} disabled={!code.trim()}>
          Procesar
        </Button>
      </form>
      <ErrorBox error={send.error} />
    </div>
  );
}
