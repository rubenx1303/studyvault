# Problemas frecuentes y cómo resolverlos

Esta guía reúne los errores reales que aparecieron al montar StudyVault sobre un campus Moodle con tutorías en Zoom, y cómo se resolvió cada uno. Si te pasa algo que no está aquí, abre un _issue_ con el mensaje exacto. Nunca incluyas en él contraseñas, cookies ni datos de tu campus.

## Índice

1. [Instalación](#1-instalación)
2. [Acceso al campus (sesión, MFA, varias copias)](#2-acceso-al-campus)
3. [Documentos (SharePoint, paquetes interactivos, .doc)](#3-documentos)
4. [Videoclases de Zoom](#4-videoclases-de-zoom)
5. [Transcripción local (whisper.cpp + GPU)](#5-transcripción-local-whispercpp--gpu)
6. [IA local (Ollama)](#6-ia-local-ollama)
7. [Base de datos](#7-base-de-datos)
8. [Resumen diario y avisos por correo (Power Automate)](#8-resumen-diario-y-avisos-por-correo)
9. [Acceso desde el móvil (Tailscale)](#9-acceso-desde-el-móvil-tailscale)

---

## 1. Instalación

| Síntoma                                              | Causa                                                         | Solución                                                                                              |
| ---------------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `Necesitas Node.js 24 o superior`                    | La base de datos usa `node:sqlite`, incluido en Node moderno. | Instala Node 24 LTS desde nodejs.org y vuelve a lanzar `npm run setup`.                               |
| `EADDRINUSE` / «StudyVault ya está en marcha»        | Ya hay una copia abierta (puerto 4317 o 5173).                | Es intencionado: solo puede haber una copia. Abre `http://localhost:5173`.                            |
| La app tarda en abrir y pulsas el icono varias veces | El primer arranque compila la web.                            | Espera 1–2 minutos; las copias extra se cierran solas sin tocar los datos.                            |
| `ExecutionPolicy` al ejecutar scripts de PowerShell  | Windows bloquea scripts sin firmar.                           | Usa los comandos `npm run …` del README, que ya pasan `-ExecutionPolicy Bypass` solo para ese script. |

## 2. Acceso al campus

StudyVault **no guarda tu usuario ni tu contraseña**. Usa un perfil propio de Edge o Chrome donde **tú** inicias sesión una vez (con MFA si tu centro lo exige). Después lee el campus con esa sesión, **solo lectura**.

| Síntoma                                                 | Causa                                                                                               | Solución                                                                       |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| «La sesión del campus ha caducado»                      | La sesión de Microsoft u Office 365 expiró.                                                         | `npm run cesur:login` e inicia sesión en la ventana que se abre.               |
| `servicenotavailable` en el login por API               | Muchos centros desactivan la app móvil de Moodle para alumnos.                                      | Usa el modo web (por defecto, `CESUR_ACCESS=web`): no necesita token.          |
| `launchPersistentContext: Target page… has been closed` | Dos procesos intentan usar el mismo perfil de navegador a la vez (el servidor y la sincronización). | Espera a que termine uno. El navegador se cierra solo tras 10 minutos sin uso. |
| Errores de permisos en mensajes (`userid 0`)            | Algunas funciones de Moodle exigen el ID real del usuario.                                          | Ya resuelto: se usa `M.cfg.userId` de la propia página.                        |

## 3. Documentos

| Síntoma                                           | Causa                                                   | Solución                                                                                                                                                              |
| ------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Un PDF de SharePoint se descarga como página HTML | SharePoint redirige a un visor web.                     | Ya resuelto: se captura la URL final del fichero y se descarga con la misma sesión.                                                                                   |
| «El paquete no contiene texto legible»            | Paquetes interactivos (SCORM) de distintos generadores. | Soportados Captivate (`CPM.js` + `wor/`) y paquetes con `content/*.html`. Si tu centro usa otro generador, abre un _issue_ con el nombre de los ficheros del paquete. |
| «Formato no indexable»                            | Formatos antiguos o binarios.                           | `.doc` ya se lee (word-extractor). Imágenes y vídeos sueltos no se indexan.                                                                                           |

## 4. Videoclases de Zoom

Así funciona el flujo: StudyVault abre la sala de Zoom integrada en el campus (LTI), lista las grabaciones en la nube y, para cada una:

1. Pulsa «reproducir». En ese momento el campus pide a su servidor el **código de acceso** de esa grabación (`/lti/rich/recording/pwd`), el mismo que te muestra a ti. StudyVault lo lee de esa respuesta y lo introduce en el reproductor de Zoom.
2. Si Zoom ofrece transcripción (VTT), la usa directamente.
3. Si no la ofrece, o cubre menos de la mitad de la clase, descarga el audio con el botón «Descargar» (solo si el profesor lo permite) y lo transcribe en tu GPU.
4. Analiza la transcripción con la IA: resumen, temas, avisos, fechas y lo que entra en el examen, solo con una cita literal comprobada.

| Síntoma                                              | Causa                                                                              | Solución                                                                                                                        |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| «Falta el código de acceso»                          | El campus no devolvió el código (otra versión del LTI).                            | Pega el código a mano en la página de la videoclase (cuadro «Código de acceso»). Solo se usa para esa grabación y no se guarda. |
| «Zoom no ha aceptado el código de acceso»            | 1) El código es de otra grabación. 2) El formulario se envió antes de estar listo. | 1) Revisa que sea el de esa grabación. 2) Ya hay reintentos automáticos; pulsa «Reprocesar».                                    |
| `AADSTS50105` al entrar en Zoom con Microsoft        | El administrador del centro no ha autorizado Zoom web para alumnos.                | No se puede (ni se debe) saltar. StudyVault no lo necesita: entra por el LTI del campus.                                        |
| «Zoom no ofrece transcripción ni descarga»           | El profesor no activó la transcripción ni permitió la descarga.                    | No hay forma legítima de obtenerla; la grabación queda detectada pero sin procesar.                                             |
| Una tutoría tiene solo una frase de transcripción    | En Zoom solo se grabaron unos segundos.                                            | Se marca como «sin contenido». Compruébalo en el tamaño del audio de la ficha de Zoom.                                          |
| Tutorías de otros grupos o centros                   | El LTI muestra grabaciones de varios grupos.                                       | Se filtran por palabras de la asignatura; las ignoradas aparecen en el registro de la sincronización.                           |
| Una tutoría se volvía a procesar y perdía su resumen | La huella de la grabación cambiaba al reproducirla.                                | Ya resuelto: la huella es estable y lo ya transcrito no se borra.                                                               |
| Los nombres de compañeros aparecen en el resumen     | La transcripción de Zoom incluye nombres.                                          | Los hablantes se etiquetan como «Profesor» o «Estudiante» y el análisis dice «un estudiante». No publiques transcripciones.     |

## 5. Transcripción local (whisper.cpp + GPU)

| Síntoma                                                   | Causa                                                                        | Solución                                                                           |
| --------------------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `ffmpeg no está instalado`                                | Hace falta para extraer el audio.                                            | Windows: `winget install Gyan.FFmpeg`. macOS: `brew install ffmpeg`.               |
| La primera transcripción tarda varios minutos en arrancar | Las GPU muy nuevas (p. ej. RTX 50) compilan los kernels CUDA la primera vez. | Es normal y solo pasa una vez (se guarda en caché).                                |
| Sin GPU NVIDIA                                            | whisper.cpp con CUDA necesita NVIDIA.                                        | Funciona en CPU, pero más lento; o usa `TRANSCRIPTION_PROVIDER=openai-compatible`. |
| «Alucinaciones» en silencios                              | Whisper inventa texto en tramos sin voz.                                     | Se usa VAD (Silero) para descartar silencios.                                      |

## 6. IA local (Ollama)

| Síntoma                                     | Causa                                   | Solución                                                                                                                              |
| ------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Las videoclases quedan «sin análisis de IA» | `LLM_PROVIDER=none` u Ollama apagado.   | Instala Ollama, `ollama pull qwen3:8b`, pon `LLM_PROVIDER=ollama` y pulsa «Reprocesar».                                               |
| La primera respuesta tarda unos minutos     | Carga inicial del modelo en la GPU.     | Después va a unos 40 tokens/s en una GPU de 8 GB.                                                                                     |
| El resumen aparece entre ` ```markdown `    | Algunos modelos envuelven la respuesta. | Ya se limpia automáticamente.                                                                                                         |
| No tengo GPU                                | —                                       | Usa un proveedor en la nube (`openai-compatible`, `azure-openai`, `anthropic`) con tu propia clave en `.env`. Ten en cuenta su coste. |

## 7. Base de datos

| Síntoma                                     | Causa                                                                                               | Solución                                                                                                                                                                                    |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tras reiniciar, no hay tareas ni documentos | Con el modo WAL de SQLite, los datos no volcados se perdieron al arrancar varios procesos a la vez. | Ya resuelto: diario clásico (`journal_mode=DELETE`), una sola copia del servidor, copias diarias en `%LOCALAPPDATA%\StudyVault\backups` y restauración automática si la base aparece vacía. |
| Quiero restaurar una copia a mano           | —                                                                                                   | Cierra StudyVault y copia `backups\studyvault-AAAA-MM-DD.db` sobre `data\studyvault.db`.                                                                                                    |
| Empezar de cero                             | —                                                                                                   | Borra `%LOCALAPPDATA%\StudyVault\data` y vuelve a sincronizar: todo se reconstruye desde el campus.                                                                                         |

## 8. Resumen diario y avisos por correo

StudyVault no envía correos: deja un **archivo** en tu OneDrive (un JSON por aviso o un PDF diario) y **Power Automate** lo envía por correo. Así no necesita contraseñas de correo.

| Síntoma                                                            | Causa                                                                             | Solución                                                                                                                                                                                                            |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No llega nada a las 21:00                                          | El portátil estaba en suspensión profunda o con batería (Windows no lo despertó). | La tarea también se lanza al iniciar sesión y al despertar el PC, y solo envía si falta el de hoy. Para despertar con batería: `powercfg /setdcvalueindex SCHEME_CURRENT SUB_SLEEP RTCWAKE 1` (como administrador). |
| El flujo de Power Automate dice «Correcto» pero no llega el correo | Dirección mal escrita o filtrado por el proveedor (Hotmail o Outlook).            | Revisa spam y la pestaña «Otros». Prueba a enviarlo también a tu correo del centro.                                                                                                                                 |
| `OneDrive respondió HTTP 400`                                      | Nombre de archivo con caracteres no válidos (`: * ? " < >                         | `).                                                                                                                                                                                                                 | Ya se limpian los nombres automáticamente. |
| La app de Power Automate no aparece en la App Store                | No siempre está disponible.                                                       | Usa el paso «Enviar correo (Outlook)» en lugar de «Notificación móvil».                                                                                                                                             |
| Error en el paso «Enviarme una notificación móvil»                 | No hay ninguna app de Power Automate registrada en un móvil.                      | Elimina ese paso del flujo.                                                                                                                                                                                         |

## 9. Acceso desde el móvil (Tailscale)

| Síntoma                                 | Causa                                                      | Solución                                                                                                                                                 |
| --------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Safari: «no encuentra el servidor»      | iOS no resuelve los nombres `*.ts.net` (DNS de Tailscale). | Activa «Use Tailscale DNS» en la app, o entra por IP: `tailscale serve --bg --tcp=8080 tcp://127.0.0.1:4317` y abre `http://<IP-Tailscale-del-PC>:8080`. |
| Pantalla en negro en el iPhone          | El modo desarrollo de Vite no se pinta en Safari.          | Sirve la web compilada: `npm run build` y apunta Tailscale al puerto 4317 (la API sirve `apps/web/dist`).                                                |
| El PC aparece desconectado en Tailscale | Se cerró la app de la bandeja del sistema.                 | `tailscale set --unattended`: sigue conectado aunque cierres la app.                                                                                     |
| Funciona en casa pero no fuera          | El PC está suspendido.                                     | El acceso móvil necesita el PC encendido; el resumen por correo no.                                                                                      |
