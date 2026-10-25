// `npm run sync` → sincroniza CESUR en un proceso propio (no le afectan los reinicios del servidor de desarrollo)
// y espera a que terminen las videoclases en cola. Pensado también para programarlo (Programador de tareas).
//   --inventory   solo inventario, sin descargas
process.removeAllListeners('warning');
const { config } = await import('./config');
const { createContainer } = await import('./container');

const c = createContainer(config);
const sourceId = config.mode === 'demo' ? 'demo-campus' : 'cesur';
const adapter = c.adapters.get(sourceId);
if (!adapter) throw new Error(`Fuente ${sourceId} no disponible`);

// Ejecuciones que quedaron «en curso» por un reinicio: se marcan como interrumpidas.
c.db.run(
  `UPDATE sync_runs SET status = 'error', error = 'Interrumpida', finished_at = datetime('now') WHERE status = 'running'`,
);

const mode = process.argv.includes('--inventory') ? 'inventory' : 'sync';
const job = c.sync.start(adapter, { mode });
let printed = 0;
const flush = () => {
  for (const line of job.log.slice(printed)) console.log(line);
  printed = job.log.length;
};
while (c.sync.job?.status === 'running') {
  flush();
  await new Promise((r) => setTimeout(r, 1000));
}
flush();

let lastRec = 0;
while (c.recordings.current || c.recordings.pending.length) {
  for (const line of c.recordings.log.slice(lastRec)) console.log(`[videoclases] ${line}`);
  lastRec = c.recordings.log.length;
  await new Promise((r) => setTimeout(r, 2000));
}
for (const line of c.recordings.log.slice(lastRec)) console.log(`[videoclases] ${line}`);

console.log(`\nResultado: ${job.status} · ${JSON.stringify(job.stats)}`);

// --digest → resumen de lo ocurrido desde el último resumen, subido a OneDrive (Power Automate lo envía por correo).
if (process.argv.includes('--digest')) {
  const { buildDigest } = await import('./integrations/digest');
  const fs = await import('node:fs');
  const path = await import('node:path');
  const stateFile = path.join(config.paths.data, 'digest-state.json');
  let since = new Date(Date.now() - 86_400_000);
  try {
    since = new Date((JSON.parse(fs.readFileSync(stateFile, 'utf8')) as { lastSentAt: string }).lastSentAt);
  } catch {
    /* primer resumen: últimas 24 h */
  }
  const now = new Date();
  const digest = buildDigest(c.db, {
    since,
    now,
    appUrl: `http://localhost:5173`,
    warning:
      job.status === 'error'
        ? `La sincronización de hoy falló (${job.log.at(-1) ?? 'error'}); el resumen puede estar incompleto.`
        : null,
  });
  const folder = config.integrations.digestFolderUrl;
  const uploader = adapter as {
    uploadToOneDrive?: (f: string, n: string, c: string | Buffer) => Promise<void>;
    htmlToPdf?: (html: string) => Promise<Buffer>;
  };
  if (!folder || !uploader.uploadToOneDrive) {
    const out = path.join(config.paths.data, 'ultimo-resumen.html');
    fs.writeFileSync(out, digest.html);
    console.log(`Resumen guardado en ${out} (sin carpeta de OneDrive configurada).`);
  } else {
    const name = digest.subject.replace(/[\\/:*?"<>|]/g, '-');
    const pdf = uploader.htmlToPdf ? await uploader.htmlToPdf(digest.html) : null;
    await uploader.uploadToOneDrive(folder, pdf ? `${name}.pdf` : `${name}.html`, pdf ?? digest.html);
    fs.writeFileSync(stateFile, JSON.stringify({ lastSentAt: now.toISOString() }));
    console.log(`Resumen subido a OneDrive: ${digest.subject}`);
  }
}
c.db.close();
process.exit(job.status === 'error' ? 1 : 0);
export {};
