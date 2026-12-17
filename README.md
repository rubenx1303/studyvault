# StudyVault AI

> Tu campus virtual (Moodle) convertido en un asistente de estudio personal: sincroniza temario, tareas, avisos y **tutorías grabadas en Zoom**, las transcribe y resume con **IA local**, responde preguntas **citando la página o el minuto exacto** y te manda cada día un **resumen por correo**. Todo en tu ordenador, gratis y en **solo lectura**.

Nació para el campus de **CESUR** (Moodle + Microsoft 365 + Zoom), donde lo usé a diario estudiando el CFGS de Desarrollo de Aplicaciones Multiplataforma. Está pensado para **llevarse a otras plataformas**:

- **cualquier Moodle**, configurando la URL;
- **cualquier plataforma**, usando una carpeta con tus apuntes;
- **Canvas, Classroom, Blackboard o un campus propio**, escribiendo un adaptador (hay plantilla y guía).

Además del uso diario, es un proyecto de automatización, gestión documental, RAG y arquitectura preparada para Azure.

<p align="center"><b>Tu campus (o una carpeta con tus apuntes)</b> → <b>StudyVault</b> → panel web · preguntas con citas · tutorías resumidas · resumen PDF diario por correo</p>

<p align="center"><img src="docs/img/inicio.png" alt="Panel de inicio de StudyVault con datos de demostración" width="900"></p>
<p align="center"><sub>Capturas del <b>modo demo</b>: el campus, las asignaturas, los profesores y las tareas son ficticios.</sub></p>

---

## Pruébalo en 2 minutos (modo demo, datos inventados)

Requisitos: **Node.js 24+** y Git.

```bash
git clone https://github.com/rubenx1303/studyvault.git
cd studyvault
npm run setup
npm run dev:demo
```

Abre **http://localhost:5173**. El modo demo usa un campus ficticio (asignaturas, PDFs, tareas y una tutoría inventadas) y nunca se conecta a ningún sitio real.

`npm run setup` instala las dependencias, crea el `.env`, genera la demo y compila la web. Opciones:

| Comando                            | Qué añade                                                                                                   |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `npm run setup -- --transcripcion` | Motor local de transcripción (whisper.cpp + modelo Whisper, ~1 GB). Necesita también **ffmpeg**.            |
| `npm run setup -- --ia`            | Descarga el modelo **qwen3:8b** para Ollama (~5 GB). Necesita tener [Ollama](https://ollama.com) instalado. |
| `npm run windows:automatizar`      | Solo en Windows: resumen diario automático y arranque oculto al iniciar sesión.                             |

## Qué hace

| Función                        | Detalle                                                                                                                                                                                                                                        |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Sincronización del campus**  | Asignaturas, unidades, PDFs (incluidos los alojados en SharePoint), paquetes interactivos (SCORM), tareas con su fecha y **estado de entrega real**, y avisos del profesorado. Es incremental: solo descarga lo nuevo o lo que ha cambiado.    |
| **Búsqueda y preguntas (RAG)** | «¿Qué es el patrón DAO?» → responde usando _tus_ apuntes y cita `[documento, página]` o `[tutoría, minuto]`. Si no lo encuentra, lo dice en vez de inventar.                                                                                   |
| **Tutorías de Zoom**           | Detecta las grabaciones, obtiene la transcripción (la de Zoom o la tuya con Whisper en tu GPU) y la analiza: resumen, temas, conceptos, avisos, fechas y **lo que el profesor dijo que entra en el examen**, solo con cita literal comprobada. |
| **Tareas**                     | Pendientes agrupadas en _vencidas sin entregar_, _próximas_ y _sin fecha_. Detecta solas las ya entregadas o calificadas.                                                                                                                      |
| **Modo estudio y examen**      | Resúmenes, conceptos clave, tarjetas, tests tipo examen con corrección y temas débiles, generados desde tu temario.                                                                                                                            |
| **«¿Qué ha cambiado?»**        | Novedades desde la última vez: documentos, tareas, avisos y tutorías.                                                                                                                                                                          |
| **Resumen diario por correo**  | PDF por asignatura con lo urgente, los avisos, las tutorías resumidas y las entregas de las próximas 3 semanas.                                                                                                                                |
| **Acceso desde el móvil**      | Por una red privada (Tailscale), sin abrir nada a Internet.                                                                                                                                                                                    |


### Capturas

| Tutoría de Zoom resumida, con temas y minutos | Asignatura organizada por unidades |
|---|---|
| <img src="docs/img/videoclase.png" alt="Videoclase transcrita y resumida"> | <img src="docs/img/asignatura.png" alt="Asignatura con unidades y documentos"> |
| **Tareas** pendientes y entregadas | **Arquitectura** en vivo (y su equivalente en Azure) |
| <img src="docs/img/tareas.png" alt="Tareas"> | <img src="docs/img/arquitectura.png" alt="Arquitectura"> |

<p align="center">
  <img src="docs/img/movil-inicio.png" alt="StudyVault en el móvil: inicio" width="260">
  &nbsp;
  <img src="docs/img/movil-videoclase.png" alt="StudyVault en el móvil: videoclase" width="260">
  &nbsp;
  <img src="docs/img/movil-tareas.png" alt="StudyVault en el móvil: tareas" width="260">
  <br><sub>También desde el móvil (iPhone por Tailscale).</sub>
</p>

## Cómo funciona por dentro

```
            ┌──────────── INTERNET (solo lectura, con TU sesión) ────────────┐
            │  Moodle (AJAX)     SharePoint (PDF)      Zoom LTI (grabaciones) │
            └──────────────┬──────────────┬──────────────────┬───────────────┘
                           ▼              ▼                  ▼
                 Navegador Edge/Chrome controlado con Playwright (perfil propio, tú inicias sesión)
                           │
   ┌───────────────────────▼──────────────────────────────────────────────────────┐
   │ API · Node 24 + Fastify + TypeScript                                           │
   │  SyncService ──► DocumentProcessor ──► Embeddings (e5) ──► Índice híbrido      │
   │  (inventario → diff → descarga)   (pdf.js, mammoth, SCORM)  vectores + BM25/FTS5│
   │  RecordingService ──► Zoom VTT o whisper.cpp ──► Análisis con LLM (Ollama)     │
   │  RAG (citas) · Estudio/Examen · Resumen diario (HTML → PDF)                    │
   └──────┬──────────────────────────────┬────────────────────────────┬─────────────┘
          ▼                              ▼                            ▼
   SQLite + ficheros locales      Web React (panel)          OneDrive (avisos y PDF)
   (%LOCALAPPDATA%\StudyVault)    PC y móvil (Tailscale)     → Power Automate → correo
```

### Tecnologías

| Capa             | Tecnología                                                                                                | Para qué                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Código           | **TypeScript**, monorepo con npm workspaces (`apps/api`, `apps/web`, `packages/shared`)                   | Tipos compartidos entre servidor y web.                                        |
| Servidor         | **Node 24 + Fastify 5 + Zod**                                                                             | API REST local (`127.0.0.1`); valida la configuración y las peticiones.        |
| Web              | **React 19 + Vite + Tailwind 4 + TanStack Query + React Router**                                          | El panel. Vite la compila en un paquete optimizado que también sirve al móvil. |
| Datos            | **SQLite nativo (`node:sqlite`) + FTS5**, migraciones numeradas, copias diarias                           | Base de datos en un único archivo, sin servidor.                               |
| Acceso al campus | **Playwright + Edge/Chrome** con perfil propio y una **lista blanca** de funciones Moodle de solo lectura | Leer lo que ves tú, sin guardar contraseñas.                                   |
| Documentos       | **pdf.js, mammoth, word-extractor, JSZip**                                                                | PDF por páginas, Word (.docx y .doc), PowerPoint y paquetes SCORM.             |
| Búsqueda         | **Embeddings `multilingual-e5-small`** (transformers.js/ONNX) + **BM25** + **Reciprocal Rank Fusion**     | Encontrar por significado y por palabra exacta, y combinar ambos.              |
| IA               | **Ollama + qwen3:8b** (local, gratis). Intercambiable por Azure OpenAI, OpenAI-compatible o Anthropic     | Resumir tutorías, generar tests y redactar respuestas.                         |
| Voz a texto      | **whisper.cpp** (large-v3-turbo, CUDA) + VAD Silero + **ffmpeg**                                          | Transcribir grabaciones sin transcripción de Zoom.                             |
| Automatización   | **Programador de tareas de Windows**, patrón _outbox_, **Power Automate**                                 | Resumen a las 21:00, avisos por correo sin guardar contraseñas de correo.      |
| Acceso remoto    | **Tailscale** (`tailscale serve`)                                                                         | Abrirlo desde el móvil solo dentro de tu red privada.                          |
| Calidad          | **Vitest, ESLint, Prettier**                                                                              | Tests y estilo antes de cada commit.                                           |

### Los flujos, paso a paso

<details><summary><b>1 · Sincronización del campus</b></summary>

1. **Inventario:** con tu sesión, se llama a funciones de lectura de Moodle (`core_course_get_enrolled_courses_by_timeline_classification`, `core_courseformat_get_state`, calendario y mensajería) y se recorren las actividades.
2. **Clasificación:** PDF, enlace a SharePoint, tarea, paquete interactivo, sala de Zoom… Las tutorías de otros grupos se filtran.
3. **Comparación:** cada elemento lleva una huella (versión). Si no cambia, no se descarga.
4. **Descarga y estado:** solo lo nuevo o cambiado. De cada tarea se lee si está entregada o calificada (solo el estado, nunca tus ficheros).
5. **Cambios:** se registran para «¿Qué ha cambiado?» y se convierten en avisos (outbox).

</details>

<details><summary><b>2 · De un PDF a una respuesta con citas (RAG)</b></summary>

1. Extracción del texto recordando página y sección.
2. Troceado en fragmentos de ~1000 caracteres con solapamiento, **sin cruzar páginas**, para citar con precisión.
3. Doble índice: por palabras (FTS5/BM25) y por significado (embeddings).
4. Al preguntar se buscan ambos y se combinan con RRF.
5. **Control de calidad:** si no hay fragmentos suficientemente parecidos, responde que no lo encuentra en tus materiales.
6. La IA recibe solo esos fragmentos y responde citando `[n]`. Sin IA configurada, muestra los fragmentos (modo extractivo).

</details>

<details><summary><b>3 · De una tutoría de Zoom a un resumen</b></summary>

1. Se abre la sala de Zoom integrada en el campus (LTI) y se listan las grabaciones en la nube.
2. **Código de acceso:** al pulsar «reproducir», el campus pide a su servidor el código de esa grabación (el mismo que te muestra a ti). StudyVault lo lee de esa respuesta y lo introduce en el reproductor.
3. **Transcripción:** la de Zoom (VTT) si existe y está completa; si no, se descarga el audio (solo si el profesor permite la descarga) y lo transcribe whisper.cpp en tu GPU.
4. Hablantes etiquetados como «Profesor» o «Estudiante», sin nombres de compañeros.
5. **Análisis map-reduce:** la clase se divide en partes, de cada una se sacan resumen, temas, avisos, fechas y frases de examen (con cita verificada), y al final se fusiona todo.
6. La transcripción entra en el buscador con su minuto, para poder citarla.

</details>

<details><summary><b>4 · Resumen diario y avisos por correo</b></summary>

1. `npm run daily:if-due` (a las 21:00, al iniciar sesión y al despertar el PC; solo si el de hoy no se ha enviado).
2. Sincroniza y procesa las tutorías nuevas.
3. Genera el resumen por asignatura en HTML y lo convierte en **PDF** con el propio navegador.
4. Sube el PDF y los avisos a una carpeta de **OneDrive** con tu sesión.
5. Un flujo de **Power Automate** («cuando se crea un archivo» → «enviar correo») te lo manda. Guía: [docs/POWER_AUTOMATE.md](docs/POWER_AUTOMATE.md).

</details>

<details><summary><b>5 · Acceso desde el móvil</b></summary>

1. PC y móvil en la misma red privada de **Tailscale** (modo desatendido en el PC).
2. `tailscale serve --bg --tcp=8080 tcp://127.0.0.1:4317` publica StudyVault solo dentro de esa red.
3. La API sirve la **web compilada**, que es la que funciona bien en Safari. En el móvil abres `http://<IP-Tailscale-del-PC>:8080`.

</details>

## Llévalo a tu plataforma

| Tu caso                                             | Qué hacer                                                                                                                                                | Trabajo                  |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| **Cualquier plataforma** (UNIR, Canvas, Classroom…) | Descarga tus apuntes en `Carpeta/Asignatura/Unidad/fichero` y pon `LOCAL_FOLDER=` en `.env`. Las grabaciones que puedas descargar se suben desde la web. | Ninguno                  |
| **Un campus Moodle**                                | `MOODLE_BASE_URL=https://campus.tucentro.es` en `.env` → `npm run cesur:login` (inicias sesión tú) → `npm run dev` → «Sincronizar ahora».                | Configurar               |
| **Otra plataforma, sincronizada sola**              | Escribe un adaptador a partir de la plantilla `apps/api/src/sources/plantilla/`.                                                                         | Programar (horas o días) |

La guía completa, con lo que funciona en cualquier Moodle y lo que es propio de cada centro, está en **[docs/ADAPTADORES.md](docs/ADAPTADORES.md)**.

> **Qué está probado.** El campus de CESUR (Moodle 4.x, Microsoft 365, temario en SharePoint, buzón propio de avisos y Zoom LTI Pro), la carpeta local y el modo demo. Los foros de avisos de Moodle estándar están implementados, pero no los he podido probar en un campus real: si los pruebas, cuéntamelo.

Opcional, en cualquier caso: `npm run setup -- --transcripcion`, `npm run setup -- --ia` y `npm run windows:automatizar`.

### Proveedores de IA (`.env`)

| `LLM_PROVIDER`      | Coste           | Notas                                                                       |
| ------------------- | --------------- | --------------------------------------------------------------------------- |
| `none`              | 0 €             | Búsqueda + RAG extractivo (sin redactar)                                    |
| `ollama`            | 0 €             | Local, recomendado: `LLM_MODEL=qwen3:8b` (8 GB de VRAM)                     |
| `openai-compatible` | según proveedor | `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` (LM Studio, GitHub Models…)      |
| `azure-openai`      | pago por uso    | `LLM_BASE_URL=https://<recurso>.openai.azure.com`, `LLM_MODEL=<deployment>` |
| `anthropic`         | pago por uso    | `LLM_API_KEY`, `LLM_MODEL`                                                  |

## Ideas para seguir (¡contribuciones bienvenidas!)

- **Más plataformas:** adaptadores para Canvas, Google Classroom, Blackboard o el campus de tu universidad ([guía](docs/ADAPTADORES.md)).
- **Más videoconferencias:** grabaciones de Teams, Collaborate o BigBlueButton.
- **OCR** para PDFs escaneados (Tesseract o Azure Document Intelligence).
- **Repetición espaciada** para las tarjetas de estudio.
- **Avisos por Telegram o Discord**, además del correo.
- **Docker** y automatización para macOS y Linux (`cron`/`launchd`).
- **Despliegue en Azure** pieza a pieza ([plan](docs/AZURE.md)).
- **PWA** para instalarlo en el móvil como una app.

Para contribuir: _fork_, rama, `npm run typecheck && npm run lint && npm test` y _pull request_.

## Preguntas frecuentes

¿Es legal? ¿Me sirve si estudio en otra universidad? ¿Necesito GPU? ¿Cuánto cuesta? ¿Funciona en Mac? Todo eso, en **[docs/FAQ.md](docs/FAQ.md)**.

## Problemas frecuentes

Hay una guía completa en **[docs/PROBLEMAS.md](docs/PROBLEMAS.md)**: sesión caducada, PDFs de SharePoint, códigos de Zoom, `AADSTS50105`, grabaciones sin transcripción, primera ejecución lenta en la GPU, Ollama, base de datos, correos que no llegan, Safari y Tailscale…

## Seguridad, privacidad y uso responsable

- **Solo lectura.** No entrega tareas, no envía mensajes y no modifica nada en el campus. Usa una lista blanca de funciones de lectura de Moodle y nunca envía formularios.
- **Sin contraseñas.** Inicias sesión tú en el navegador; StudyVault no guarda usuario, contraseña ni tokens en el código ni en Git.
- **No salta controles.** No evita MFA, CAPTCHA, DRM ni restricciones de descarga. Si el centro bloquea algo (por ejemplo, Zoom web para alumnos), se respeta.
- **Datos en local.** Todo queda en `%LOCALAPPDATA%\StudyVault`, fuera del repositorio y de OneDrive. Los materiales del campus tienen derechos de autor: **no los publiques**. Las grabaciones y transcripciones son para tu uso personal.
- **Sin datos de terceros.** Las transcripciones etiquetan «Profesor» o «Estudiante»; el análisis no incluye nombres de compañeros.
- Úsalo solo con **tu propia cuenta** y respetando las normas de uso de tu centro. Este proyecto no está afiliado a ningún centro educativo ni a Moodle, Microsoft o Zoom.

## Estructura

```
apps/api/        Servidor (Fastify): sources/ sync/ processing/ ai/ lectures/ transcription/ integrations/ db/
apps/web/        Panel (React + Vite)
packages/shared/ Tipos compartidos
scripts/         setup, transcripción, automatización de Windows, arranque oculto
docs/            Decisiones (ADR), Azure, Power Automate, problemas frecuentes, diario de desarrollo
```

## Azure

La arquitectura está desacoplada por interfaces (`SourceAdapter`, `EmbeddingProvider`, `SearchIndex`, `LlmProvider`, `TranscriptionProvider`), así que se puede migrar pieza a pieza a Azure (Functions o Container Apps, Blob Storage, AI Search, Azure OpenAI y Speech). Plan y costes en [docs/AZURE.md](docs/AZURE.md). Las decisiones de arquitectura están en [docs/DECISIONS.md](docs/DECISIONS.md).

## Desarrollo

```bash
npm run dev          # API :4317 + web :5173
npm run typecheck && npm run lint && npm test
```

## Licencia

[MIT](LICENSE): puedes usarlo, modificarlo y distribuirlo libremente manteniendo el aviso de autoría. Los materiales de tu campus no forman parte del proyecto ni de la licencia: son de tu centro y no se publican.
