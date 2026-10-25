# Decisiones arquitectónicas (ADR resumidos)

## ADR-001 · API oficial de Moodle en lugar de scraping

**Contexto.** CESUR usa Moodle (`campusonline2026.cesurformacion.com`) con login Office 365. `tool_mobile_get_public_config` (endpoint público) devuelve `enablemobilewebservice: 1`.
**Decisión.** Usar la API REST del servicio `moodle_mobile_app` con el flujo SSO de la app oficial (`admin/tool/mobile/launch.php` → `moodlemobile://token=`). Playwright solo abre el navegador para el login manual.
**Consecuencias.** Datos estructurados y estables (ids, `timemodified`, tamaños) → sincronización incremental fiable. Sin selectores CSS frágiles. **Actualización 24/10/2026:** el riesgo se ha materializado: tras el login, Moodle responde `servicenotavailable` para la cuenta de alumno. Riesgo original: si CESUR deshabilita el servicio móvil, habría que añadir un adaptador alternativo (sesión del navegador + `lib/ajax/service.php`) detrás de la misma interfaz.

## ADR-002 · `SourceAdapter` como frontera

Las fuentes solo producen un **inventario** (metadatos) y **descargan** ficheros concretos. El `SyncService` compara, decide y persiste. Así `CesurAdapter`, `LocalFolderAdapter`, `DemoAdapter` y futuros (OneDrive/SharePoint/GitHub/otros LMS) son intercambiables.

## ADR-003 · SQLite nativo (`node:sqlite`) + ficheros

Uso personal, un solo usuario. `node:sqlite` (Node 24) evita dependencias nativas que compilar e incluye **FTS5**. Esquema relacional con migraciones versionadas, portable a Azure SQL/PostgreSQL.

## ADR-004 · Embeddings locales

`Xenova/multilingual-e5-small` (ONNX, cuantizado q8) vía transformers.js: gratis, español, sin enviar documentos fuera. Interfaz `EmbeddingProvider` con alternativas OpenAI-compatible/Ollama/Azure.
**Calibración.** E5 comprime las similitudes (irrelevante ≈0,80–0,83; relevante ≥0,85). Por eso el umbral de fundamentación combina similitud ≥0,84 **o** coincidencia léxica, y el LLM tiene una segunda barrera en el prompt.

## ADR-005 · Recuperación híbrida con RRF

Semántica (conceptos) + BM25 (siglas/términos exactos como "DAO", "JDBC"), fusionadas con Reciprocal Rank Fusion (no requiere calibrar escalas). Búsqueda vectorial exacta en memoria: suficiente para el volumen de un curso. Interfaz `SearchIndex` sustituible por Azure AI Search.

## ADR-006 · Chunking que no cruza páginas

Cada fragmento conserva página/diapositiva/sección → citas precisas y salto directo (`#page=N`). Se limpian encabezados/pies repetidos antes de trocear.

## ADR-007 · LLM intercambiable y modo sin LLM

`LlmProvider` con `none` (RAG extractivo), Ollama, OpenAI-compatible, Azure OpenAI (endpoint v1) y Anthropic. El producto es útil sin coste; la generación (resúmenes, exámenes) se activa al configurar un proveedor.

## ADR-008 · Seguridad del token

Token cifrado con DPAPI (CurrentUser) invocando PowerShell con el secreto por stdin. Contexto de navegador efímero (no se guardan cookies). Lista blanca de funciones de lectura en el cliente.

## ADR-009 · Monolito modular

Un backend (módulos: sources, sync, processing, ai, db) y un frontend. Sin microservicios: mantenible por una persona. Las fronteras son interfaces, no procesos.

## ADR-010 · Modo demo aislado

`STUDYVAULT_MODE=demo` usa `data-demo/` y un `DemoAdapter` con contenido ficticio que recorre el pipeline real. En modo demo el adaptador de CESUR **no se instancia**.

## ADR-011 · Videoclases como fuente RAG

**Investigación (24/10/2026).** En CESUR las videoconferencias son actividades **LTI 1.3 de Zoom (Zoom LTI Pro)**: «Videotutoría», «Tutoría grupal», «Unit N»… (≈27 en 8 asignaturas). La pestaña _Cloud Recordings_ lista grabaciones pasadas (vídeo + «Audio only»), pero el reproductor de Zoom **exige un código de acceso** (comprobado en dos grabaciones pasadas de asignaturas distintas). No hay API de grabaciones accesible para el alumno.
**Decisión.** No eludir el código ni capturar el stream. El adaptador **detecta** las videotutorías (estado «No procesable» con el motivo) y StudyVault procesa grabaciones cuando existe una vía legítima: vídeos subidos como recurso de Moodle (descarga con token), BigBlueButton (API oficial + medio público), subtítulos que ofrezca la fuente, o **subida manual** de un fichero que el alumno pudo descargar.
**Pipeline.** detectar → registrar → (descargar) → ffmpeg (WAV 16 kHz mono) → `TranscriptionProvider` → la transcripción se materializa como documento `lecture` con fragmentos con `start_sec` → mismo índice híbrido y citas con marca temporal → análisis map-reduce con LLM.
**Salvaguarda de examen.** «Entra en el examen» solo se acepta si el profesor lo dice explícitamente y la **cita literal se verifica** en la transcripción; lo demás es «contenido tratado».

## ADR-012 · Motor de transcripción local

**Opciones evaluadas (oct. 2026).** Whisper large-v3 / large-v3-turbo, NVIDIA Parakeet-TDT-0.6B-v3 y Canary-1B-v2, Voxtral Mini, omniASR. Los benchmarks no coinciden: Parakeet v3 rinde mejor en un conjunto de español leído, pero peor en uno amplio de lenguas ibéricas, donde Whisper large-v3 y omniASR lideran. Parakeet/Canary requieren Python + NeMo.
**Decisión.** **Whisper large-v3-turbo (q8_0) con whisper.cpp oficial + CUDA** y **VAD Silero** (reduce alucinaciones en silencios). Cabe en los 8 GB de la RTX 5070 Laptop y no requiere Python. Interfaz `TranscriptionProvider` con `LocalTranscriptionProvider`, `AzureTranscriptionProvider` (Azure AI Speech, con diarización; **de pago, desactivado**) y un proveedor OpenAI-compatible (p. ej. servidor faster-whisper local).
**Diarización.** whisper.cpp no la ofrece de forma fiable en español: no se etiquetan hablantes. Con Azure, solo se marca «Profesor» al hablante dominante (≥60 %); el resto, «Hablante N».
**Pendiente de verificar:** los binarios oficiales están compilados con CUDA 12.4; en Blackwell (sm_120) deberían funcionar por compilación JIT del driver.

## ADR-013 · Acceso a CESUR por sesión web local

**Contexto.** El servicio de la app móvil de Moodle no está disponible para alumnos (`servicenotavailable`). Desde la propia web sí funcionan algunas funciones AJAX: asignaturas, estructura del curso, calendario y mensajería. Otras devuelven `servicenotavailable`: `core_course_get_contents`, `mod_assign_*`, `mod_forum_*`, `mod_scorm_*`.
**Decisión (autorizada por el usuario).** `CesurWebAdapter` sobre `MoodleWebSession`: perfil persistente de Edge local, login manual, AJAX en lista blanca + lectura de páginas HTML con el DOMParser del navegador + descargas GET con la sesión. Se respetan los mismos límites que en la web: nada de formularios ni de escritura, ritmo bajo de peticiones, minimización de datos (sin entregas propias, sin grupos de mensajería).
**Consecuencias.** Más frágil que una API (depende del HTML de la página de tareas y del enlace de SharePoint), por eso se aisló en un adaptador. Si la sesión caduca y Microsoft no recuerda la cuenta, hace falta volver a iniciar sesión.
