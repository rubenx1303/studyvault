import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LocalFolderAdapter } from '../src/sources/local/localFolderAdapter';
import { PlantillaAdapter } from '../src/sources/plantilla/plantillaAdapter';

describe('fuentes genéricas', () => {
  it('la carpeta local convierte Asignatura/Unidad/fichero en un inventario', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-carpeta-'));
    fs.mkdirSync(path.join(root, 'Programación', 'UD1 - Introducción'), { recursive: true });
    fs.writeFileSync(path.join(root, 'Programación', 'UD1 - Introducción', 'tema1.pdf'), '%PDF-1.4');
    fs.writeFileSync(path.join(root, 'Programación', 'guia.docx'), 'x');

    const inv = await new LocalFolderAdapter('carpeta', 'Mis apuntes', root).inventory();
    expect(inv.subjects.map((s) => s.name)).toEqual(['Programación']);
    expect(inv.units).toMatchObject([{ name: 'UD1 - Introducción', position: 1 }]);
    expect(inv.files.map((f) => f.filename).sort()).toEqual(['guia.docx', 'tema1.pdf']);
    expect(inv.files.find((f) => f.filename === 'tema1.pdf')?.unitExternalId).toBe(
      'Programación/UD1 - Introducción',
    );
  });

  it('la plantilla de adaptador devuelve un inventario válido y es de solo lectura', async () => {
    const a = new PlantillaAdapter('https://campus.ejemplo');
    expect(a.readOnly).toBe(true);
    const inv = await a.inventory();
    expect(inv.subjects).toHaveLength(1);
    expect(inv.tasks[0]).toMatchObject({ submission: 'none' });
  });
});
