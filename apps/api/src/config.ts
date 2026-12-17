import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** URL opcional: una variable vacía en .env (`MOODLE_BASE_URL=`) cuenta como no configurada. */
const optionalUrl = z.preprocess((v) => (v === '' ? undefined : v), z.string().url().optional());

const EnvSchema = z.object({
  STUDYVAULT_MODE: z.enum(['personal', 'demo']).default('personal'),
  API_PORT: z.coerce.number().int().default(4317),
  HOST: z.string().default('127.0.0.1'),
  STUDYVAULT_HOME: z.string().optional(),
  DATA_DIR: z.string().optional(),
  LOG_LEVEL: z.string().default('info'),

  /** URL de tu campus Moodle. `CESUR_BASE_URL` se acepta como nombre antiguo. */
  MOODLE_BASE_URL: optionalUrl,
  CESUR_BASE_URL: optionalUrl,
  /** Nombre que se muestra para la fuente (p. ej. «Campus de mi instituto»). */
  CAMPUS_NAME: z.string().optional(),
  /**
   * Perfil del campus: moodle = Moodle estándar (avisos en foros) · cesur = extras de CESUR (buzón propio de avisos,
   * sufijo de grupo en los nombres, Zoom de CESUR) · auto = cesur si la URL es de cesurformacion, si no moodle.
   */
  CAMPUS_PROFILE: z.enum(['auto', 'moodle', 'cesur']).default('auto'),
  /** Expresión regular para limpiar el final de los nombres de asignatura (p. ej. "\s*-\s*MAD$"). */
  CAMPUS_COURSE_SUFFIX: z.string().optional(),
  /** Zoom de tu centro (solo para `cesur:login -- --zoom`); opcional. */
  ZOOM_BASE_URL: optionalUrl,
  /** Carpeta con apuntes ya descargados (<carpeta>/<Asignatura>/<Unidad>/<fichero>): vale para cualquier plataforma. */
  LOCAL_FOLDER: z.string().optional(),
  LOCAL_FOLDER_NAME: z.string().default('Mis apuntes'),
  CESUR_BROWSER_CHANNEL: z.enum(['msedge', 'chrome', 'chromium']).default('msedge'),
  CESUR_INCLUDE_PRIVATE_MESSAGES: z.stringbool().default(false),
  /** web = sesión de navegador local (por defecto; muchos centros no permiten la API móvil a alumnos) | api = token */
  CESUR_ACCESS: z.enum(['web', 'api']).default('web'),

  EMBEDDINGS_PROVIDER: z.enum(['local', 'openai-compatible', 'ollama']).default('local'),
  EMBEDDINGS_MODEL: z.string().default('Xenova/multilingual-e5-small'),
  EMBEDDINGS_BASE_URL: z.string().optional(),
  EMBEDDINGS_API_KEY: z.string().optional(),

  LLM_PROVIDER: z.enum(['none', 'ollama', 'openai-compatible', 'azure-openai', 'anthropic']).default('none'),
  LLM_MODEL: z.string().optional(),
  LLM_BASE_URL: z.string().optional(),
  LLM_API_KEY: z.string().optional(),
  AZURE_OPENAI_API_VERSION: z.string().default('2024-10-21'),

  // Transcripción de videoclases: local (whisper.cpp, gratis) | openai-compatible | azure (de pago) | none
  TRANSCRIPTION_PROVIDER: z.enum(['local', 'openai-compatible', 'azure', 'none']).default('local'),
  WHISPER_CPP_BIN: z.string().optional(),
  WHISPER_MODEL: z.string().default('ggml-large-v3-turbo-q8_0.bin'),
  WHISPER_VAD_MODEL: z.string().default('ggml-silero-v5.1.2.bin'),
  FFMPEG_PATH: z.string().optional(),
  TRANSCRIPTION_BASE_URL: z.string().optional(),
  TRANSCRIPTION_MODEL: z.string().optional(),
  TRANSCRIPTION_API_KEY: z.string().optional(),
  AZURE_SPEECH_ENDPOINT: z.string().optional(),
  AZURE_SPEECH_KEY: z.string().optional(),
  AZURE_SPEECH_LOCALE: z.string().default('es-ES'),
  /** Tamaño máximo de una grabación a descargar (MB). */
  RECORDING_MAX_MB: z.coerce.number().default(4000),

  /** Carpeta (sincronizada con OneDrive) donde se dejan los avisos para Power Automate. "off" lo desactiva. */
  POWER_AUTOMATE_OUTBOX: z.string().optional(),
  /** Carpeta de tu OneDrive de CESUR (URL) donde StudyVault sube los avisos con tu sesión de Microsoft. */
  POWER_AUTOMATE_ONEDRIVE_URL: z.string().url().optional(),
  /** Carpeta de OneDrive (URL) para el resumen diario por correo. Por defecto, «Resumen» junto a la de avisos. */
  DIGEST_ONEDRIVE_URL: z.string().url().optional(),
});

const env = EnvSchema.parse(process.env);
const isDemo = env.STUDYVAULT_MODE === 'demo' || process.argv.includes('--demo');
/**
 * Los datos (documentos, BD, sesión del navegador, modelos) viven FUERA del repositorio y de OneDrive:
 * %LOCALAPPDATA%StudyVault en Windows. Así no se suben a la nube por la sincronización del Escritorio.
 */
const HOME = path.resolve(
  env.STUDYVAULT_HOME ??
    (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'StudyVault') : path.join(ROOT, 'data')),
);
const dataDir = path.resolve(HOME, env.DATA_DIR ?? (isDemo ? 'data-demo' : 'data'));

function campusConfig() {
  const baseUrl = (env.MOODLE_BASE_URL ?? env.CESUR_BASE_URL ?? '').replace(/\/+$/, '');
  const profile =
    env.CAMPUS_PROFILE !== 'auto'
      ? env.CAMPUS_PROFILE
      : /cesurformacion/i.test(baseUrl)
        ? ('cesur' as const)
        : ('moodle' as const);
  const cesur = profile === 'cesur';
  return {
    baseUrl,
    profile,
    name: env.CAMPUS_NAME ?? (cesur ? 'CESUR Campus Online' : 'Campus Moodle'),
    courseSuffix: env.CAMPUS_COURSE_SUFFIX ?? (cesur ? '\\s*-\\s*MAD$' : null),
    zoomBaseUrl: env.ZOOM_BASE_URL ?? (cesur ? 'https://cesurformacion.zoom.us' : null),
    browserChannel: env.CESUR_BROWSER_CHANNEL,
    includePrivateMessages: env.CESUR_INCLUDE_PRIVATE_MESSAGES,
    access: env.CESUR_ACCESS,
  };
}

export const config = {
  root: ROOT,
  mode: (isDemo ? 'demo' : 'personal') as 'personal' | 'demo',
  port: env.API_PORT,
  host: env.HOST,
  logLevel: env.LOG_LEVEL,
  paths: {
    data: dataDir,
    db: path.join(dataDir, 'studyvault.db'),
    files: path.join(dataDir, 'files'),
    secrets: path.join(dataDir, 'secrets'),
    home: HOME,
    models: path.join(HOME, 'models'), // los modelos se comparten entre modo personal y demo
    tools: path.join(HOME, 'tools'), // binarios locales (whisper.cpp, ffmpeg)
    webDist: path.join(ROOT, 'apps', 'web', 'dist'),
  },
  // Fuente «campus» (el id interno sigue siendo 'cesur' para no perder datos de instalaciones existentes).
  cesur: campusConfig(),
  localFolder: env.LOCAL_FOLDER
    ? { path: path.resolve(env.LOCAL_FOLDER), name: env.LOCAL_FOLDER_NAME }
    : null,
  embeddings: {
    provider: env.EMBEDDINGS_PROVIDER,
    model: env.EMBEDDINGS_MODEL,
    baseUrl: env.EMBEDDINGS_BASE_URL,
    apiKey: env.EMBEDDINGS_API_KEY,
  },
  llm: {
    provider: env.LLM_PROVIDER,
    model: env.LLM_MODEL,
    baseUrl: env.LLM_BASE_URL,
    apiKey: env.LLM_API_KEY,
    azureApiVersion: env.AZURE_OPENAI_API_VERSION,
  },
  transcription: {
    provider: env.TRANSCRIPTION_PROVIDER,
    whisperBin: env.WHISPER_CPP_BIN ?? path.join(HOME, 'tools', 'whisper.cpp', 'whisper-cli.exe'),
    whisperModel: path.resolve(HOME, 'models', 'whisper', env.WHISPER_MODEL),
    vadModel: path.resolve(HOME, 'models', 'whisper', env.WHISPER_VAD_MODEL),
    ffmpeg: env.FFMPEG_PATH,
    baseUrl: env.TRANSCRIPTION_BASE_URL,
    model: env.TRANSCRIPTION_MODEL,
    apiKey: env.TRANSCRIPTION_API_KEY,
    azureEndpoint: env.AZURE_SPEECH_ENDPOINT,
    azureKey: env.AZURE_SPEECH_KEY,
    azureLocale: env.AZURE_SPEECH_LOCALE,
    maxMb: env.RECORDING_MAX_MB,
  },
  integrations: {
    oneDriveFolderUrl: env.POWER_AUTOMATE_ONEDRIVE_URL ?? null,
    digestFolderUrl:
      env.DIGEST_ONEDRIVE_URL ??
      (env.POWER_AUTOMATE_ONEDRIVE_URL
        ? env.POWER_AUTOMATE_ONEDRIVE_URL.replace(/\/[^/]+\/?$/, '/Resumen')
        : null),
    // Por defecto, en modo personal: <OneDrive de CESUR>\StudyVault\Avisos (el flujo usa «OneDrive para la Empresa»);
    // si esa cuenta no está sincronizada en el PC, el OneDrive personal. Solo metadatos de las novedades.
    // En modo demo no se escribe nada salvo que se configure explícitamente.
    outboxDir:
      env.POWER_AUTOMATE_OUTBOX === 'off' || (env.POWER_AUTOMATE_ONEDRIVE_URL && !env.POWER_AUTOMATE_OUTBOX)
        ? null
        : (env.POWER_AUTOMATE_OUTBOX ??
          (!isDemo && (process.env.OneDriveCommercial || process.env.OneDrive)
            ? path.join((process.env.OneDriveCommercial || process.env.OneDrive)!, 'StudyVault', 'Avisos')
            : null)),
  },
};

export type AppConfig = typeof config;
