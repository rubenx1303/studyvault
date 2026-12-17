# Preguntas frecuentes

## Sobre el proyecto

**¿Qué es StudyVault, en una frase?**
Un asistente de estudio personal que lee tu campus virtual, organiza los materiales, transcribe y resume las clases grabadas y te deja preguntar sobre tus apuntes con citas a la página o al minuto exacto.

**¿Solo funciona con CESUR?**
No. Nació para ese campus (Moodle + Microsoft 365 + Zoom), pero:

- funciona con **cualquier Moodle** cambiando la URL en `.env` (los extras de CESUR se activan solo con `CAMPUS_PROFILE=cesur`);
- funciona con **cualquier plataforma** usando la **carpeta local**: descargas tus apuntes en una carpeta y StudyVault hace el resto;
- se puede conectar a **Canvas, Classroom, Blackboard o un campus propio** escribiendo un adaptador.

Todo explicado en [ADAPTADORES.md](ADAPTADORES.md).

**Estudio en UNIR (u otra universidad). ¿Me sirve?**
Hoy, con la **carpeta local**, sí: buscador con citas, modo estudio, simulacros y transcripción de las clases que puedas descargar. Para sincronizar el campus automáticamente hace falta un adaptador para esa plataforma. Si es Moodle, basta con configurarlo; si no, la guía explica cómo crear uno.

**¿Cuánto cuesta?**
0 €. Todo funciona en local: IA con Ollama, transcripción con whisper.cpp, base de datos SQLite. Solo pagarías si eliges a propósito una IA en la nube (OpenAI, Azure o Anthropic) con tu propia clave.

**¿Por qué no usar directamente ChatGPT con mis PDFs?**
Porque StudyVault sincroniza solo (detecta lo nuevo y lo que ha cambiado), cita la página o el minuto exacto, dice «no lo encuentro» en vez de inventar, trabaja con tus tareas y tus tutorías, y tus apuntes no salen de tu ordenador.

## Legalidad, privacidad y seguridad

**¿Es legal? ¿Me pueden decir algo en mi centro?**
StudyVault solo lee lo que tu cuenta ya puede ver, como lo harías tú en el navegador. No salta contraseñas, MFA, CAPTCHA ni restricciones de descarga, y no modifica nada. Aun así, **revisa las normas de uso de tu centro**: cada institución tiene las suyas. Úsalo solo con tu cuenta y para tu estudio personal.

**¿Guarda mi contraseña?**
No. Inicias sesión tú en una ventana del navegador (con MFA si hace falta). StudyVault reutiliza esa sesión, como cuando el navegador «te recuerda». Puedes cerrarla en _Fuentes → Cerrar sesión_.

**¿Puede entregar tareas o escribir a profesores por error?**
No. Es de solo lectura por diseño: una lista blanca de funciones de lectura de Moodle y ningún envío de formularios. Marcar una tarea como «hecha» solo cambia un estado **dentro de StudyVault**.

**¿Dónde están mis datos?**
En tu ordenador, en `%LOCALAPPDATA%\StudyVault` (fuera del repositorio y de OneDrive). En GitHub solo está el código. Si eliges una IA en la nube, a esa IA solo le llegan los fragmentos necesarios para cada pregunta.

**¿Puedo compartir las transcripciones o los resúmenes de las clases?**
No deberías. Las clases y los materiales son de tu centro y de tus profesores, y en las grabaciones hablan compañeros. Son para tu uso personal. Por eso StudyVault etiqueta «Profesor» o «Estudiante» y no incluye nombres de compañeros en los análisis.

## Requisitos técnicos

**¿Qué necesito?**

- **Mínimo:** Node.js 24, Git y Edge o Chrome. Con eso funcionan el modo demo, la sincronización, el buscador y el modo estudio (sin redacción con IA).
- **Para la IA local:** [Ollama](https://ollama.com) y una GPU con unos 8 GB de VRAM (`qwen3:8b`). Sin GPU va, pero lento.
- **Para transcribir:** ffmpeg y, mejor, una GPU NVIDIA (whisper.cpp con CUDA).

**¿Funciona en Mac o Linux?**
El núcleo (servidor, web, sincronización, IA y buscador) es multiplataforma. Lo específico de Windows es la automatización (`npm run windows:automatizar`) y las rutas por defecto. En Mac o Linux puedes programar `npm run daily:if-due` con `cron` o `launchd`. La transcripción con GPU necesita NVIDIA; en un Mac con Apple Silicon, whisper.cpp tiene su propia compilación con Metal.

**¿Tengo que tener el ordenador encendido?**

- Para el **resumen diario por correo**, basta con que esté **suspendido** (mejor enchufado): Windows lo despierta. Si está apagado, el resumen sale al encenderlo.
- Para **abrirlo desde el móvil**, el PC tiene que estar **encendido**, porque es tu servidor.

**¿Y si no tengo Microsoft 365 (OneDrive y Power Automate)?**
El resumen diario se guarda igualmente como PDF en tu carpeta de datos. El envío por correo usa Power Automate porque así no hace falta guardar contraseñas de correo. Con otro proveedor puedes cambiar el destino de la «bandeja de salida» (`apps/api/src/integrations/outbox.ts`) por otro servicio de automatización (Zapier, n8n, Make…) que vigile una carpeta.

**¿Cómo lo actualizo?**
`git pull` y después `npm run setup`. La base de datos se migra sola y tus datos se mantienen. Además se hace una copia de seguridad diaria.

**¿Cómo lo desinstalo?**
`npm run windows:automatizar -- -Quitar` (si lo activaste), borrar la carpeta del proyecto y `%LOCALAPPDATA%\StudyVault`.

## Sobre la IA

**¿Se puede fiar de los resúmenes?**
Son una ayuda, no la fuente de verdad. Cada respuesta cita de dónde sale para que lo compruebes. Lo de «entra en el examen» solo aparece si el profesor lo dijo **literalmente** y la frase está en la transcripción.

**¿Por qué qwen3:8b?**
Escribe bien en español, devuelve JSON fiable para el análisis y cabe en una GPU de portátil de 8 GB a unos 40 tokens/s. Se cambia con `LLM_MODEL` por cualquier otro modelo de Ollama.

**¿Transcribe clases en inglés?**
Sí: Whisper es multilingüe y el análisis se pide en español.

## Contribuir

**¿Puedo añadir mi plataforma o mejorar algo?**
¡Sí! Lee [ADAPTADORES.md](ADAPTADORES.md), haz un _fork_ y abre un _pull request_. Antes de enviarlo: `npm run typecheck && npm run lint && npm test`.

**He encontrado un error.**
Mira [PROBLEMAS.md](PROBLEMAS.md). Si no está, abre un _issue_ con el mensaje exacto y los pasos para reproducirlo, sin contraseñas, cookies ni datos de tu campus.
