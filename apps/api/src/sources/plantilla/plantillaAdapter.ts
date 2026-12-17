import type { RemoteFile, SourceAdapter, SourceInventory } from '../types';

/**
 * PLANTILLA para conectar StudyVault a otra plataforma (Canvas, Google Classroom, Blackboard, el campus de tu
 * universidad…). Copia este fichero, cambia el nombre y rellena los TODO. Guía paso a paso: docs/ADAPTADORES.md.
 *
 * Un adaptador solo tiene dos trabajos:
 *   1. inventory(): DESCRIBIR lo que hay (asignaturas, unidades, documentos, tareas, avisos, grabaciones).
 *   2. download():  DESCARGAR un documento concreto.
 * Todo lo demás (comparar con lo ya guardado, extraer texto, indexar, IA, resumen diario…) lo hace StudyVault.
 *
 * Reglas: solo LECTURA (readOnly: true), nunca guardar contraseñas, y no saltar controles de acceso.
 */
export class PlantillaAdapter implements SourceAdapter {
  readonly id = 'mi-plataforma'; // identificador estable: no lo cambies una vez sincronizado
  readonly kind = 'mi-plataforma';
  readonly displayName = 'Mi plataforma';
  readonly readOnly = true as const;

  constructor(readonly baseUrl: string) {}

  async isAuthenticated(): Promise<boolean> {
    // TODO: ¿hay sesión o token válido? (p. ej. un token OAuth guardado con SecretStore, nunca la contraseña).
    return false;
  }

  async accountName(): Promise<string | null> {
    return null;
  }

  async inventory(): Promise<SourceInventory> {
    const inv: SourceInventory = {
      sourceId: this.id,
      account: null,
      generatedAt: new Date().toISOString(),
      subjects: [],
      units: [],
      files: [],
      tasks: [],
      messages: [],
      recordings: [],
      skipped: [],
      warnings: [],
    };

    // TODO: pide a la plataforma tus asignaturas (API oficial si existe; si no, la web con tu sesión).
    // Ejemplo con datos fijos para ver la forma de cada elemento:
    inv.subjects.push({ externalId: 'asig-1', name: 'Programación', teachers: [] });
    inv.units.push({ externalId: 'asig-1:ud1', subjectExternalId: 'asig-1', name: 'UD1', position: 1 });
    inv.files.push({
      externalId: 'doc-1', // estable entre sincronizaciones
      subjectExternalId: 'asig-1',
      unitExternalId: 'asig-1:ud1',
      title: 'Tema 1',
      filename: 'tema1.pdf',
      mime: 'application/pdf',
      url: `${this.baseUrl}/curso/1/tema1`, // dónde lo ve el alumno (para el enlace «Origen»)
      downloadRef: `${this.baseUrl}/api/files/doc-1`, // lo que tú necesites para descargarlo después
      version: '2026-01-01T00:00:00Z', // si cambia, StudyVault lo vuelve a descargar
    });
    inv.tasks.push({
      externalId: 'tarea-1',
      subjectExternalId: 'asig-1',
      unitExternalId: 'asig-1:ud1',
      title: 'Práctica 1',
      instructionsHtml: '<p>Enunciado…</p>',
      openedAt: null,
      dueAt: '2026-02-01T22:59:00.000Z',
      cutoffAt: null,
      url: `${this.baseUrl}/curso/1/practica1`,
      version: '1',
      attachmentFileIds: [],
      submission: 'none', // 'submitted' si ya la entregaste (StudyVault la marcará como hecha)
    });
    // Avisos del profesorado → inv.messages · grabaciones de clase → inv.recordings (ver types.ts).

    return inv;
  }

  async download(_file: RemoteFile): Promise<Buffer> {
    // TODO: descarga file.downloadRef con tu sesión o token y devuelve los bytes.
    throw new Error('download() sin implementar en la plantilla');
  }
}
