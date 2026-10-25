# StudyVault AI

> Plataforma personal de estudio, gestión documental e inteligencia académica: sincroniza el campus virtual (solo lectura), organiza los materiales y los convierte en una base de conocimiento consultable con **RAG y citas a la página exacta**.

Lo uso a diario para estudiar el CFGS de **Desarrollo de Aplicaciones Multiplataforma (DAM)** y, a la vez, es un proyecto técnico de automatización, gestión documental, RAG y arquitectura preparada para Azure.

---

## Problema

Durante el curso la información está repartida: asignaturas, unidades, PDFs, DOCX, PowerPoints, tareas con fechas que cambian, avisos del profesorado… Descargar y organizar todo a mano no escala, y buscar "¿dónde explicaban el patrón DAO?" entre decenas de ficheros es lento.

## Solución

StudyVault:

1. **Sincroniza** de forma incremental el contenido académico al que mi cuenta tiene acceso legítimo (API oficial de Moodle, solo lectura).
2. **Organiza** automáticamente los documentos `DAM › Asignatura › Unidad` con metadatos, origen y huella de cambios.
3. **Responde** a lo que ha cambiado desde la última vez (documentos nuevos, avisos, fechas modificadas).
4. **Procesa e indexa** los documentos (extracción por página, chunking, embeddings, índice híbrido).
5. **Responde preguntas con RAG** citando el documento y la página; si no hay base suficiente, lo dice en lugar de inventar.
6. Ofrece **modo estudio** (resumen, conceptos, flashcards, test, preguntas abiertas, ejercicios), **modo examen** con corrección y detección de temas débiles, y un **asistente para tareas**.

## Arquitectura

```
CESUR (Moodle) ──► CesurAdapter ──► SyncService ──► Ficheros + SQLite ──► DocumentProcessor
 API REST oficial    SourceAdapter    inventario →     data/files           extracción por página
 solo lectura        (desacoplado)    diff → descarga  metadatos/hash       chunking → embeddings
                                                                                  │
            StudyVault UI ◄── API Fastify ◄── RAG (cita [n]) ◄── Retriever híbrido ◄┘
            React + Vite        REST            LLM intercambiable   vector + BM25 + RRF
```

| Capa         | Implementación actual (local, gratis)                              | Sustituto Azure (misma interfaz)             |
| ------------ | ------------------------------------------------------------------ | -------------------------------------------- |
| Fuentes      | `SourceAdapter` → `CesurAdapter` (Moodle REST)                     | + SharePoint/OneDrive vía Microsoft Graph    |
| Ingesta      | `SyncService` (incremental, bajo demanda)                          | Azure Functions (timer) / Container Apps Job |
| Almacén      | Sistema de ficheros + SQLite (`node:sqlite`)                       | Blob Storage + Azure SQL/PostgreSQL          |
| Extracción   | pdf.js, mammoth, parser PPTX                                       | Azure AI Document Intelligence (OCR)         |
| Embeddings   | `multilingual-e5-small` (ONNX, transformers.js)                    | Azure OpenAI embeddings (AI Foundry)         |
| Índice       | Vectores en SQLite + FTS5 (BM25) + RRF                             | Azure AI Search (híbrido + semantic ranker)  |
| LLM          | Proveedor configurable (`none`/Ollama/OpenAI-compatible/Anthropic) | Azure OpenAI en AI Foundry                   |
| Frontend/API | Vite + Fastify en `127.0.0.1`                                      | Static Web Apps + Container Apps + Entra ID  |

La app incluye una página **Arquitectura** que muestra estos componentes _tal y como están configurados en ejecución_.

```
apps/
  api/            Backend Fastify (TypeScript)
    src/sources/    SourceAdapter, CesurAdapter/MoodleAdapter, LocalFolderAdapter
    src/sync/       Sincronización incremental y registro de cambios
    src/processing/ Extractores (PDF/DOCX/PPTX/HTML), chunking, pipeline
    src/ai/         Embeddings, índice, recuperación híbrida, RAG, estudio/examen, LLM
    src/db/         Esquema SQL con migraciones, repositorio
    src/security/   Almacén de secretos (DPAPI)
    src/demo/       Fuente y contenido 100 % ficticios para el modo entrevista
  web/            Frontend React + Vite + Tailwind
packages/shared/  Tipos del contrato API compartidos
docs/             Decisiones (ADR), plan Azure, estado del proyecto
```

## Stack

TypeScript estricto · Node 24 · Fastify 5 · SQLite nativo (`node:sqlite`, FTS5) · Zod · transformers.js (ONNX) · pdf.js · mammoth · Playwright (solo para el login) · React 19 · React Router · TanStack Query · Tailwind 4 · Vitest · ESLint · Prettier.

## Ingesta CESUR

**Investigación previa (24/10/2026).** El campus (`campusonline2026.cesurformacion.com`) es **Moodle** con login de Office 365. Su configuración pública indica que el servicio de la app móvil está activado, pero **no está disponible para cuentas de alumno**: tras el login, Moodle responde `servicenotavailable`. Es un control de acceso de la institución y StudyVault lo respeta.

**Acceso por sesión web local (modo por defecto).** StudyVault lee el campus igual que lo ves tú en el navegador:

1. Abre una ventana de Edge con un **perfil local propio** (`%LOCALAPPDATA%\StudyVault\data\browser-profile\cesur`, fuera de Git; las cookies las cifra el navegador con DPAPI).
2. **Tú** inicias sesión (Office 365 + MFA). StudyVault nunca ve la contraseña.
3. Las sincronizaciones posteriores usan esa sesión en modo invisible. Si caduca y Microsoft te recuerda, se renueva sola con el botón «Office 365»; si no, StudyVault te pide entrar otra vez.
4. «Cerrar sesión» borra el perfil.

**Qué lee y cómo (solo lectura, ~3 peticiones/s como máximo):**

| Dato                     | Origen                                                                                   |
| ------------------------ | ---------------------------------------------------------------------------------------- |
| Asignaturas              | AJAX `core_course_get_enrolled_courses_by_timeline_classification`                       |
| Unidades y actividades   | AJAX `core_courseformat_get_state`                                                       |
| Fechas de entrega        | AJAX `core_calendar_get_action_events_by_course`                                         |
| Temario                  | «Contenido teórico UDxx PDF»: enlace a **SharePoint** de CESUR, descargado con tu cuenta |
| Enunciados de tareas     | página de la tarea → solo adjuntos del enunciado (nunca tus entregas)                    |
| Mensajes del profesorado | AJAX de mensajería: solo conversaciones individuales, solo mensajes recibidos            |
| Videoconferencias        | actividades LTI de Zoom (ver «Videoclases»)                                              |

Lista blanca de funciones AJAX en `webSession.ts`; no se envía ningún formulario. El adaptador de API oficial (`MoodleAdapter` + token SSO) sigue disponible con `CESUR_ACCESS=api` para campus Moodle que sí lo permitan.

**Inventario antes de descargar.** «Generar inventario» lista asignaturas, unidades, documentos, tareas, mensajes, videoconferencias y elementos no importados **sin descargar nada**.

**Sincronización incremental.**

```
inventario → por cada elemento: id externo + huella remota (ETag/Last-Modified/URL/fecha)
  nuevo            → descargar → sha256 → cambio «new»
  huella distinta  → descargar → si cambia el hash → cambio «modified»
  igual            → no se descarga
  desaparecido     → se marca «removed» (no se borra)
tareas: cambio de fecha → «due_changed» · mensajes y videoclases nuevos → novedad
```

## Videoclases

**En CESUR** las videoconferencias son **Zoom LTI Pro** («Videotutoría», «Tutoría grupal»…). Sus grabaciones en la nube están protegidas con **código de acceso** y la descarga depende del permiso del profesor, así que StudyVault las **detecta** («No procesable», con el motivo) y no fuerza nada. Se procesan cuando hay una vía legítima: vídeo subido como recurso, subtítulos ofrecidos por la fuente, BigBlueButton o **subida manual** de una grabación que hayas podido descargar.

**Pipeline:** detectar → registrar → (descargar) → ffmpeg (WAV 16 kHz mono) → `TranscriptionProvider` → transcripción con marcas temporales → documento `lecture` con fragmentos con `start_sec` → mismo índice híbrido → análisis con LLM (resumen, temas, conceptos, definiciones, ejemplos, tareas, fechas, avisos, preguntas, material relacionado).

**Examen:** «indicado explícitamente para el examen» solo si el profesor lo dice y la **cita literal se verifica** en la transcripción; lo demás es «contenido tratado».

**Motor local:** Whisper large-v3-turbo (q8_0) en **whisper.cpp con CUDA** + VAD Silero, con una pista de vocabulario técnico. Probado en una RTX 5070 Laptop: unos 16 s de audio en unos 3 s (la primera ejecución compila los kernels para Blackwell, ~2 min, y se cachean). `npm run setup:transcription` + `winget install Gyan.FFmpeg`. Alternativas: Azure AI Speech (de pago, desactivado) o cualquier servidor OpenAI-compatible.

**Citas:** «Videoclase · 18 oct · 00:10:30». Al pulsar, se abre la clase en ese momento (transcripción resaltada y reproductor si hay medio local).

## Pipeline documental

1. **Extracción** con posición: PDF por página (pdf.js), DOCX por secciones de encabezado (mammoth), PPTX por diapositiva (+ notas), HTML por encabezados.
2. **Limpieza** de encabezados/pies repetidos entre páginas.
3. **Chunking** por párrafos (~1000 caracteres, solapamiento 150) **sin cruzar páginas**, para citar con precisión.
4. **Embeddings** locales (`multilingual-e5-small`, prefijos `query:`/`passage:`).
5. **Índice** híbrido y registro de errores por documento (p. ej. "PDF escaneado: requiere OCR").

## RAG

- **Recuperación híbrida**: similitud coseno (conceptos) + BM25/FTS5 (siglas y términos exactos), fusionadas con **Reciprocal Rank Fusion**.
- **Ámbitos**: todo DAM, asignatura, unidad(es), documento o tarea (adjuntos + su unidad). El filtro se aplica _antes_ de buscar.
- **Fundamentación**: si no hay coincidencia léxica ni similitud suficiente (umbral calibrado para E5), responde _"No he encontrado información suficiente en tus materiales para responder con seguridad."_ sin llamar al LLM. El prompt obliga a citar `[n]` y a responder lo mismo si el contexto no basta.
- **Fuentes clicables**: cada cita abre el PDF en `#page=N` o resalta el fragmento en DOCX/PPTX.
- **Sin LLM configurado** funciona en **modo extractivo** (muestra los pasajes relevantes con su fuente).

## Seguridad

- Nunca se almacenan usuario/contraseña de CESUR; login manual con MFA.
- Token cifrado con **DPAPI** (solo tu usuario de Windows puede descifrarlo), excluido de Git, borrable desde la UI.
- API escuchando solo en `127.0.0.1`, CORS limitado a localhost, logs con cabeceras sensibles redactadas.
- HTML del campus sanitizado en el cliente y servido con `CSP: sandbox`.
- Descargas restringidas al dominio del campus. Lista blanca de funciones Moodle.
- `.gitignore` excluye `data/`, `.env`, secretos, perfiles de navegador y cualquier `*.pdf/*.docx/*.pptx`.

## Privacidad

Uso **personal**. Los materiales tienen derechos de autor: **no se publican ni se versionan**. Los embeddings se calculan en local, así que los documentos no salen del equipo salvo que configures un LLM remoto (entonces solo viajan los fragmentos recuperados de cada pregunta). Para enseñar el proyecto existe un **modo demo** con contenido 100 % ficticio.

## Ejecución local

Requisitos: Node 24+, Windows con Edge (o Chrome) para el login.

```bash
npm install
cp .env.example .env       # opcional: proveedor LLM, etc.
npm run dev                # http://127.0.0.1:5173  (API en :4317)
```

1. Fuentes y sincronización → **Iniciar sesión en el navegador** (login manual).
2. **Generar inventario** → revisar lo detectado.
3. **Sincronizar ahora**.

Los datos viven en `%LOCALAPPDATA%\StudyVault` (fuera del repositorio y de OneDrive). La primera indexación descarga una vez el modelo de embeddings (~120 MB).

**Modo demo (entrevista):**

```bash
npm run demo:seed          # genera data-demo/ con documentos ficticios (pasa por el pipeline real)
npm run dev:demo
```

Guion: dashboard → "Sincronizar ahora" (simula novedades: 1 documento, 2 avisos, 1 fecha cambiada) → Novedades → asignatura → Asistente "¿Qué es el patrón DAO?" → fuentes → abrir PDF en la página citada → Modo estudio → Arquitectura.

**Calidad:** `npm run typecheck` · `npm run lint` · `npm test` · `npm run format`.

### Proveedores LLM (`.env`)

| `LLM_PROVIDER`      | Coste           | Notas                                                                       |
| ------------------- | --------------- | --------------------------------------------------------------------------- |
| `none`              | 0 €             | Búsqueda + RAG extractivo                                                   |
| `ollama`            | 0 €             | Local (`LLM_MODEL=qwen3:8b`), requiere instalar Ollama                      |
| `openai-compatible` | según proveedor | `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` (GitHub Models, LM Studio…)      |
| `azure-openai`      | pago por uso    | `LLM_BASE_URL=https://<recurso>.openai.azure.com`, `LLM_MODEL=<deployment>` |
| `anthropic`         | pago por uso    | `LLM_API_KEY`, `LLM_MODEL`                                                  |

## Despliegue Azure

Ver [docs/AZURE.md](docs/AZURE.md). Resumen: la arquitectura está desacoplada por interfaces (`SourceAdapter`, `EmbeddingProvider`, `SearchIndex`, `LlmProvider`), así que la migración es **pieza a pieza**. **No se ha creado ningún recurso de Azure**: cada recurso de pago requiere autorización explícita.

## Costes

Ejecución local: **0 €**. Estimaciones Azure orientativas en [docs/AZURE.md](docs/AZURE.md) (con niveles gratuitos y alternativas).

## Limitaciones

- PDFs escaneados sin capa de texto no se indexan (se marcan); OCR previsto con Document Intelligence.
- DOCX/PPTX no tienen paginación fija: se citan por sección/diapositiva.
- La búsqueda vectorial es exacta en memoria: perfecta para miles de fragmentos; para cientos de miles, Azure AI Search.
- La sincronización es manual ("Sincronizar ahora"); la programación periódica queda en el roadmap.
- Depende de que CESUR mantenga habilitado el servicio móvil de Moodle.

## Roadmap

- [ ] Sincronización periódica opcional (tarea programada local).
- [ ] OCR para PDFs escaneados.
- [ ] `LocalFolderAdapter` en la UI; adaptadores OneDrive/SharePoint (Microsoft Graph).
- [ ] Repetición espaciada para flashcards.
- [ ] Despliegue Azure de bajo coste (ver plan).

## Decisiones arquitectónicas

Resumidas en [docs/DECISIONS.md](docs/DECISIONS.md) (formato ADR): API oficial frente a scraping, SQLite nativo, embeddings locales, índice híbrido con RRF, proveedores intercambiables y migración progresiva a Azure.
