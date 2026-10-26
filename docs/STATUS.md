# Estado del proyecto (memoria técnica)

_Última actualización: 2026-10-24_

## Hecho

- **Fase 1** — Monorepo TS (npm workspaces), API Fastify, SQLite (`node:sqlite`, FTS5), modelo de datos, `SourceAdapter`, `CesurAdapter` (Moodle REST + login SSO con Playwright/Edge + DPAPI), `LocalFolderAdapter`, `DemoAdapter`.
- **Fase 3** — `SyncService` incremental (inventario → diff → descarga → hash → cambios), registro de ejecuciones, centro de novedades, dashboard.
- **Fase 4** — Extractores PDF/DOCX/PPTX/HTML, limpieza de cabeceras, chunking por página, embeddings locales (e5-small), índice híbrido + RRF, RAG con citas y umbral de fundamentación, modo extractivo sin LLM.
- **Fase 5** — Modo estudio, modo examen (corrección + `topic_stats`), asistente de tareas (explicar, conceptos, dónde, guía, revisar solución subida), búsqueda semántica.
- **Fase 7 (parcial)** — Modo demo ficticio con guion, página Arquitectura con componentes reales, README/ADR/plan Azure.
- **Videoclases** — tabla `recordings` (migración v2), `TranscriptionProvider` (local whisper.cpp / Azure Speech / OpenAI-compatible), `RecordingService` (cola: descarga → ffmpeg → transcripción → documento `lecture` con `start_sec` → análisis map-reduce con salvaguarda de examen), detección en Moodle (vídeos como recurso, BBB, Zoom LTI), subida manual, UI (pestaña Videoclases, página con resumen/temas/transcripción buscable/conceptos/tareas/IA, citas con timestamp), 2 videoclases demo ficticias.
- **Acceso CESUR por sesión web local** (`MoodleWebSession` + `CesurWebAdapter`, ADR-013): asignaturas, unidades, temario PDF en SharePoint, tareas y adjuntos, calendario, mensajes y videotutorías Zoom.
- **Motor de transcripción instalado y verificado** en la RTX 5070 Laptop (whisper.cpp CUDA 12.4 por JIT en sm_120, primera ejecución ~2 min, después ~3 s por 16 s de audio). Con la pista de vocabulario, los términos técnicos salen bien. Pipeline extremo a extremo probado (subida → ffmpeg → GPU → índice → RAG con marca temporal).
- **Zoom LTI**: listado de grabaciones en la nube por asignatura (tema, inicio, fin, ficheros), filtrando las de otros grupos o centros que mezcla el Zoom del campus. Se registran como novedad y quedan «No procesable». La ficha muestra el código de acceso, pero no hay descarga ni transcripción en el panel del campus.
- **Comunicaciones de CESUR** (`block_itop_mailbox`): buzón con los avisos del profesorado por asignatura (remitente, asunto, fecha, cuerpo, adjuntos). Sirve además para saber qué profesor da cada asignatura. Abrir un mensaje puede marcarlo como leído en el campus (aceptado por el usuario).
- **Integración Power Automate** (patrón outbox, `integrations/outbox.ts`): cada novedad se escribe como JSON mínimo en `OneDriveStudyVaultAvisos`. El flujo (OneDrive para la Empresa → notificación, calendario y To Do) está documentado en `docs/POWER_AUTOMATE.md`. El borrador del flujo, creado con Copilot en tu entorno personal de Power Automate, está pendiente de la confirmación del usuario para crearlo.
- Calidad: typecheck, ESLint, Prettier, 19 tests Vitest.

## Para retomar (cuando el usuario esté en el PC)

1. `npm run cesur:login` → el usuario inicia sesión en la ventana de Edge (perfil local).
2. `npm run dev` → Fuentes → «Generar inventario». Revisar avisos (selectores HTML de tareas, enlaces de SharePoint, lista de Zoom).
3. «Sincronizar ahora» → comprobar la descarga de PDFs de SharePoint y de los SCORM sin PDF (Robótica, Inglés, PMDM).
4. Zoom: abrir una grabación de Programación con su código (lo pega el usuario) y comprobar si el reproductor ofrece **Descargar** o **Transcripción**. Si la ofrece, automatizarlo con el código introducido por el usuario. Si no, seguirán como «No procesable».
5. Power Automate: confirmar la creación del flujo, añadir la cuenta de CESUR a la app de OneDrive del PC y completar las acciones de calendario y To Do (docs/POWER_AUTOMATE.md).
6. Elegir un LLM para el análisis automático (resúmenes, estudio, examen).

## Pendiente

- **Login + inventario real** con `CesurWebAdapter` (sesión web local). El usuario debe iniciar sesión una vez: `npm run cesur:login`.

- **Zoom**: decidir vía para grabaciones protegidas (asistente de navegador con código introducido por el usuario y descarga solo si Zoom la ofrece / subida manual).
- SCORM: en Robótica, Inglés y PMDM no hay PDF; su temario se extrae del paquete Captivate (textos de CPM.js + páginas wor/) sin abrir el reproductor. En unidades con PDF, el SCORM se omite para no duplicar.

- **Fase 2**: login real en CESUR (lo hace el usuario) → inventario real → revisar estructura (nombres de secciones, foros, tareas) y ajustar mapeo.
- Elegir proveedor LLM (decisión del usuario: Ollama local / Azure OpenAI / otro).
- Sincronización periódica opcional; OCR; adaptadores Graph.
- Fase 6: despliegue Azure solo con autorización (ver `docs/AZURE.md`).

## Datos verificados de CESUR

- 8 asignaturas (2.º DAM + transversales). Formato de curso `buttonstopic`. Tipos: resource, **scorm** (temario), assign, quiz, url, **lti** (Zoom), resourceteachingplan/resourcecourseinfo (plugins propios).
- **El servicio móvil de Moodle NO está disponible para alumnos** (launch.php → `webservice/servicenotavailable`, 24/10/2026). El token oficial no se puede obtener: hace falta otra vía de acceso (pendiente de decisión del usuario).
- Videoconferencias: **Zoom LTI Pro**; grabaciones en _Cloud Recordings_ protegidas con **código de acceso** (no encontrado en el correo).

- URL: `https://campusonline2026.cesurformacion.com` (redirige desde `campusonline.`). Cambia por curso → `CESUR_BASE_URL`.
- Moodle, login Office 365 (`auth/oauth2`), `enablemobilewebservice=1`, `typeoflogin=1`, sin MFA de Moodle ni reCAPTCHA (el MFA lo pone Microsoft).

## Comandos

| Acción                       | Comando                                            |
| ---------------------------- | -------------------------------------------------- |
| Desarrollo (personal / demo) | `npm run dev` / `npm run dev:demo`                 |
| Regenerar demo               | `npm run demo:seed` (parar antes el servidor demo) |
| Login CESUR por CLI          | `npm run cesur:login` (`-- --logout` para borrar)  |
| Motor de transcripción local | `npm run setup:transcription`                      |
| Calidad                      | `npm run typecheck && npm run lint && npm test`    |

## Notas

- Puerto API: `API_PORT` (no `PORT`: la vista previa del IDE inyecta `PORT=5173`).
- npm 11 bloquea postinstall (onnxruntime, esbuild, protobufjs); funciona sin ellos en Windows.
- **Datos fuera del repo y de OneDrive:** `%LOCALAPPDATA%\StudyVault\{data,data-demo,models,tools}` (`STUDYVAULT_HOME` para cambiarlo). Se movieron allí el 24/10/2026 porque el repo está en `OneDrive\Desktop` y se habrían sincronizado 2,2 GB y la sesión del navegador.

## Sesión 25/10/2026 (madrugada) — dónde quedó
- Login web OK. **Inventario real**: 8 asignaturas, 42 docs, 25 tareas, 20 mensajes, 16 grabaciones Zoom, 0 errores (sync run 1). Aún **no se ha descargado nada** (falta OK del usuario → «Sincronizar ahora»).
- **Zoom permite descargar**: el reproductor (cesurformacion.zoom.us/rec/play/…) tiene «Descargar (32 MB)» (audio) y panel «Transcripción» (VTT vía `zoom.us/rec/play/vtt`). Siguiente paso: automatizar descarga del audio o del VTT (speakers → «Profesor»/«Estudiante», sin nombres de alumnos). El código de acceso lo introduce el usuario (Chrome lo recuerda por grabación).
- Power Automate: borrador abierto en el diseñador; falta crear la carpeta /StudyVault/Avisos en el OneDrive de CESUR, seleccionarla en el disparador, añadir «Analizar JSON» y guardar.

## Sesión 2026-10-25 (cierre)
- PDFs de SharePoint arreglados: los 10 se descargan e indexan (~940 fragmentos nuevos).
- Ya se puede pegar el código de acceso de Zoom en cada videoclase (página de la grabación → "Código de acceso" → Procesar).
- Pendiente: en la descarga de Zoom (`zoomFetch` en webSession.ts) un clic tarda más de 30 s y falla (`locator.click: Timeout 30000ms exceeded`; probablemente la pestaña Cloud Recordings o el botón del tema). Sync CLI detenida a mano: las 16 videoclases siguen en cola.
- Pendiente: comprobar de principio a fin el aviso de Power Automate en el móvil; elegir proveedor LLM; primer commit.
- (Retomado) Arreglado el fallo de Zoom: el formulario del código aparece tras cargar el reproductor; ahora se espera, y sin código termina en ~20 s con "Falta el código de acceso" (antes se colgaba pulsando un «Descargar» oculto). Código incorrecto → mensaje propio. Pendiente: probar con un código real (pegarlo en la página de la videoclase con `npm run dev` arrancado).
- Zoom totalmente automático: al pulsar reproducir, el LTI pide `/lti/rich/recording/pwd` (campo `password`, el mismo código que el campus enseña al alumno). `zoomFetch` lo toma de esa respuesta (respaldo: botón «Display Passcode»), lo envía con `#passcode_btn` (con reintentos) y detecta la aceptación por la vuelta a `/rec/play/`. Las 10 videoclases detectadas están procesadas con la transcripción de Zoom. El cuadro para pegar el código queda como respaldo (página de la videoclase y lista de la asignatura).
- Ojo: editar ficheros de la API con el servidor en marcha lo reinicia (tsx watch) y deja la cola de videoclases a medias (estados "queued"/"downloading" sin procesar): volver a lanzar "Procesar".

## Resumen diario por correo (2026-10-25)
- `npm run daily` = sync + videoclases + resumen PDF (`src/integrations/digest.ts`, `--digest` en `syncCli.ts`). El PDF se genera con el navegador local (`htmlToPdf`) y se sube a `OneDrive CESUR/StudyVault/Resumen` (`DIGEST_ONEDRIVE_URL`, por defecto «Resumen» junto a Avisos). Estado en `data/digest-state.json` (desde el último envío).
- Power Automate: flujo «StudyVault - Resumen diario por correo»: OneDrive Empresa «Cuando se crea un archivo» en /StudyVault/Resumen → Outlook «Enviar correo (V2)» a tu correo personal, asunto = nombre del archivo sin .pdf, el PDF adjunto. Probado el 25/10 (ejecución correcta).
- Programador de tareas de Windows: «StudyVault - Resumen diario», a diario a las 21:00 (despierta el equipo; si estaba apagado, se ejecuta al encenderlo). Log: %LOCALAPPDATA%\StudyVault\daily.log. Si a esa hora el servidor de desarrollo tiene abierto el navegador del campus, la sync puede fallar por el perfil bloqueado.
- Sin proveedor de IA, el resumen diario lista las novedades pero no resume las tutorías. El resumen de prueba de 2 semanas lo redactó el asistente.

## IA local con Ollama (2026-10-25)
- Ollama 0.40.11 (winget) + `qwen3:8b` (5,2 GB, 100 % GPU, ~43 tokens/s en caliente; la 1.ª carga en la RTX 50 compila kernels y tarda ~2 min). `.env`: `LLM_PROVIDER=ollama`, `LLM_MODEL=qwen3:8b`. Gratis y sin red.
- Las 9 tutorías con transcripción se analizaron en ~19 min (resumen, temas, avisos, fechas, tareas, «entra en el examen» con cita literal verificada). La «Tutoría dudas Unidad 1 Digitalización» tiene la transcripción vacía.
- Limpieza de salida de modelos locales: `cleanMarkdown` (quita ```markdown) e `isExamStatement` (quita el eco de la plantilla y los «no se especifica»).
- El resumen diario (`digest.ts`) va ahora por asignatura: lo urgente (7 días), avisos, tareas, documentos, cada tutoría con su análisis, y una tabla de entregas a 3 semanas.
- El servicio de Ollama tiene que estar en marcha (la app de Ollama arranca con Windows). Sin él, el análisis de las videoclases nuevas falla y se puede repetir con «Reprocesar».

## Acceso cómodo y móvil (2026-10-25)
- Acceso directo «StudyVault» en el Escritorio → `scripts/abrir-studyvault.cmd` (arranca el servidor si hace falta y abre el navegador).
- Tarea «StudyVault - Servidor»: arranca `npm run dev` oculto al iniciar sesión en Windows (log en %LOCALAPPDATA%\StudyVault\servidor.log).
- Tailscale (cuenta personal, no la de CESUR): PC + iPhone. `tailscale serve --bg 5173` publica la app SOLO en la red privada por HTTPS (MagicDNS del PC; ver `tailscale serve status`). Vite admite hosts `.ts.net`.
- Copia privada del código en GitHub (repo privado `studyvault`); los datos personales nunca se suben.
- Pendiente opcional: los temporizadores de reactivación con batería están desactivados (`powercfg /setdcvalueindex SCHEME_CURRENT SUB_SLEEP RTCWAKE 1` como administrador).
- Estado de entrega: la sync lee la tabla «Estado de la entrega» de cada tarea (solo clases CSS) → `tasks.remote_submission`/`remote_graded` (migración v3). Entregada en el campus ⇒ tarea «hecha» en local; aviso «Calificada: …» al pasar a calificada. Insignias en el panel: Entregada / Calificada / Borrador / Sin entregar.
- iPhone: entrada por IP sin DNS: `tailscale serve --bg --tcp=8080 tcp://127.0.0.1:4317` (http://<IP Tailscale del PC>:8080), porque Safari no resolvía el nombre .ts.net.
- iPhone: Tailscale apunta a la API (puerto 4317), que sirve la web compilada (`apps/web/dist`); el modo desarrollo de Vite dejaba la pantalla en negro en Safari. La tarea de inicio compila la web antes de arrancar (`npm run build`, luego `npm run dev`).
- Avisos: la app móvil de Power Automate no está disponible en la App Store del usuario; el flujo de avisos envía además un correo a su Hotmail (asunto = el aviso).
- Servidor al iniciar sesión: acceso directo «StudyVault (servidor)» en la carpeta Inicio → `scripts/servidor-oculto.vbs` → `scripts/servidor.cmd` (compila la web y arranca; log en %LOCALAPPDATA%\StudyVault\servidor.log). Sustituye a la tarea «StudyVault - Servidor» (el Programador cerraba sus procesos). Los .cmd van con CRLF.
- Tailscale en modo desatendido (`tailscale set --unattended`, ForceDaemon): sin él, al cerrar la app de la bandeja el PC se desconectaba de la tailnet (estado NoState).
- Resumen diario a prueba de suspensión: el 25/10 el portátil (espera moderna) estaba en suspensión profunda a las 21:00 y la tarea no corrió. Ahora la tarea se dispara a las 21:00, al iniciar sesión (+3 min) y al despertar (evento Power-Troubleshooter 1, +2 min) con `npm run daily:if-due`, que sale sin hacer nada si el resumen del día (desde las 21:00) ya se envió (`digest-state.json`).

## Incidente 26/10: base de datos vacía
- Tras el reinicio, a las 12:29 arrancaron 4 copias del servidor a la vez (varios clics en el icono del escritorio mientras arrancaba) y la base de datos apareció recreada desde cero (tareas, avisos, grabaciones y análisis perdidos; los ficheros descargados y la sesión sobrevivieron). Causa exacta no determinada.
- Medidas: (1) una sola instancia: `src/index.ts` comprueba el puerto ANTES de abrir la base de datos y se cierra si ya hay otra; (2) copias de seguridad diarias con `VACUUM INTO` en `%LOCALAPPDATA%\StudyVault\backups` (al arrancar el servidor y antes de cada sync; 7 días; nunca sobrescribe con una base vacía). Restaurar = parar el servidor y copiar la copia sobre `data\studyvault.db`.
- Datos reconstruidos con `npm run sync` (campus + Zoom + Ollama).
- Tareas: la página agrupa Pendientes (vencidas sin entregar / próximas / sin fecha), Entregadas y Todas; el panel y el resumen diario incluyen las vencidas sin entregar.
- Causa encontrada (26/10, 13:23): la base de datos (creada el 24/10) tenía casi todo su contenido solo en el diario WAL; al arrancar, ese diario se descartó y SQLite tuvo que crear las tablas de nuevo (migraciones con fecha de ese momento). Arreglo de fondo: `journal_mode = DELETE` + `synchronous = FULL` (sin WAL que perder), `busy_timeout` de 10 s para convivir servidor y sincronización, y `restoreIfEmpty` (si la base está vacía al arrancar, restaura la última copia de seguridad con datos).
