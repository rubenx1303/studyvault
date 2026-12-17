// `npm run setup` — instala StudyVault de cero y lo deja listo para probar en modo demo.
//
//   npm run setup                      dependencias + .env + datos de demo + web compilada
//   npm run setup -- --transcripcion   además, el motor local de transcripción (whisper.cpp, ~1 GB)
//   npm run setup -- --ia              además, comprueba Ollama y descarga el modelo qwen3:8b (~5 GB)
//
// No pide ni guarda contraseñas: el acceso a tu campus se hace después, con `npm run cesur:login`.
import { execSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const ok = (m) => console.log(`\x1b[32m✓\x1b[0m ${m}`);
const warn = (m) => console.log(`\x1b[33m!\x1b[0m ${m}`);
const step = (m) => console.log(`\n\x1b[36m▶ ${m}\x1b[0m`);
const run = (cmd, opts = {}) => {
  const r = spawnSync(cmd, { cwd: ROOT, stdio: 'inherit', shell: true, ...opts });
  if (r.status !== 0) throw new Error(`Falló: ${cmd}`);
};
const has = (cmd) => {
  try {
    execSync(process.platform === 'win32' ? `where ${cmd}` : `command -v ${cmd}`, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

try {
  step('Comprobando Node.js');
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 24)
    throw new Error(
      `Necesitas Node.js 24 o superior (tienes ${process.versions.node}). Descárgalo en https://nodejs.org`,
    );
  ok(`Node.js ${process.versions.node}`);

  step('Instalando dependencias (npm install)');
  run('npm install');
  ok('Dependencias instaladas');

  step('Configuración (.env)');
  const env = path.join(ROOT, '.env');
  if (fs.existsSync(env)) ok('.env ya existe: no se toca');
  else {
    fs.copyFileSync(path.join(ROOT, '.env.example'), env);
    ok('Creado .env a partir de .env.example (revísalo antes de conectar tu campus)');
  }

  step('Navegador para leer el campus');
  const browsers =
    process.platform === 'win32'
      ? [
          ['msedge', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'],
          ['chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'],
        ]
      : process.platform === 'darwin'
        ? [
            ['msedge', '/Applications/Microsoft Edge.app'],
            ['chrome', '/Applications/Google Chrome.app'],
          ]
        : [
            ['chrome', '/usr/bin/google-chrome'],
            ['msedge', '/usr/bin/microsoft-edge'],
          ];
  const found = browsers.find(([, p]) => fs.existsSync(p));
  if (found) ok(`Encontrado ${found[0]} (CESUR_BROWSER_CHANNEL=${found[0]} en .env)`);
  else
    warn(
      'No encuentro Edge ni Chrome: los necesitarás para leer tu campus (el modo demo funciona sin ellos).',
    );

  step('Datos de demostración (contenido ficticio)');
  run('npm run demo:seed');
  ok('Demo lista en la carpeta data-demo');

  step('Compilando la web (la que se sirve también al móvil)');
  run('npm run build');
  ok('Web compilada');

  if (args.has('--transcripcion')) {
    step('Motor local de transcripción (whisper.cpp)');
    run('npm run setup:transcription');
    if (!has('ffmpeg'))
      warn(
        process.platform === 'win32'
          ? 'Falta ffmpeg: instálalo con  winget install Gyan.FFmpeg'
          : 'Falta ffmpeg: instálalo con tu gestor de paquetes (brew install ffmpeg / apt install ffmpeg)',
      );
  }

  if (args.has('--ia')) {
    step('IA local (Ollama)');
    if (!has('ollama'))
      warn(
        'No encuentro Ollama. Instálalo desde https://ollama.com (Windows: winget install Ollama.Ollama) y repite con --ia.',
      );
    else {
      run('ollama pull qwen3:8b');
      ok('Modelo qwen3:8b descargado. Pon LLM_PROVIDER=ollama y LLM_MODEL=qwen3:8b en .env');
    }
  }

  console.log(`
\x1b[32m✔ StudyVault instalado.\x1b[0m

  Probar ya, con datos inventados:   npm run dev:demo      → http://localhost:5173
  Con tu campus (Moodle):            1) pon MOODLE_BASE_URL (o LOCAL_FOLDER) en .env
                                     2) npm run cesur:login   (inicias sesión tú, en el navegador)
                                     3) npm run dev           → pulsa «Sincronizar ahora»
  Transcribir videoclases:           npm run setup -- --transcripcion
  IA local gratuita:                 npm run setup -- --ia

  Problemas frecuentes: docs/PROBLEMAS.md
  ${os.platform() === 'win32' ? 'Automatizar en Windows (resumen diario y arranque): npm run windows:automatizar' : ''}
`);
} catch (err) {
  console.error(`\n\x1b[31m✘ ${err.message}\x1b[0m\nConsulta docs/PROBLEMAS.md o abre un issue en GitHub.`);
  process.exit(1);
}
