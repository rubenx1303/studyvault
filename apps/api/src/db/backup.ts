import fs from 'node:fs';
import path from 'node:path';
import type { Db } from './database';

/**
 * Copia de seguridad consistente de la base de datos (VACUUM INTO: SQLite escribe una copia compacta aunque haya
 * otras conexiones abiertas). Una por día; se conservan las `keep` más recientes. Todo local, nunca en Git.
 */
export function backupDatabase(db: Db, dir: string, keep = 7): string | null {
  fs.mkdirSync(dir, { recursive: true });
  const day = new Date().toLocaleDateString('sv-SE'); // AAAA-MM-DD en hora local
  const file = path.join(dir, `studyvault-${day}.db`);
  // Una base de datos casi vacía (p. ej. recién creada) no debe sustituir a una copia buena del mismo día.
  const tasks = db.get<{ n: number }>('SELECT COUNT(*) n FROM tasks')?.n ?? 0;
  const docs = db.get<{ n: number }>('SELECT COUNT(*) n FROM documents')?.n ?? 0;
  if (tasks + docs === 0) return null;
  if (fs.existsSync(file)) fs.rmSync(file);
  db.raw.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const old = fs
    .readdirSync(dir)
    .filter((f) => /^studyvault-\d{4}-\d{2}-\d{2}\.db$/.test(f))
    .sort()
    .reverse()
    .slice(keep);
  for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
  return file;
}
