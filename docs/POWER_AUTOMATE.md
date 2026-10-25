# Flujo de Power Automate: avisos de StudyVault

**Qué hace:** cuando StudyVault detecta una novedad en CESUR (tarea nueva, cambio de fecha, aviso del profesorado, documento o videoclase), Power Automate:

1. te envía una **notificación al móvil** (app Power Automate);
2. si es una tarea con fecha, crea un **evento en tu calendario de Outlook** y una **tarea en Microsoft To Do** con esa fecha.

**Coste:** 0 €. Solo conectores **estándar** (OneDrive, Notificaciones, Outlook, To Do), incluidos en la cuenta Microsoft de estudiante. No usa el disparador HTTP, que es de pago.

## Cómo encaja

```
StudyVault (tu PC) ──sincroniza CESUR──► detecta novedades
      │
      └─► escribe 1 JSON por novedad en  OneDrive\StudyVault\Avisos   (solo metadatos)
                                   │  (sincronización de OneDrive)
                                   ▼
Power Automate  «Cuando se crea un archivo» → Analizar JSON → Notificación / Calendario / To Do
```

StudyVault no conoce Power Automate: solo deja ficheros en una carpeta (**patrón outbox**). Por eso se puede cambiar de herramienta sin tocar la app. La carpeta se configura con `POWER_AUTOMATE_OUTBOX`. Por defecto, en modo personal, es `StudyVault\Avisos` dentro del OneDrive de CESUR, o del personal si el de CESUR no está sincronizado. Con `off` se desactiva. Los ficheros se borran solos a los 30 días.

**Privacidad:** cada fichero lleva solo tipo, título, asignatura, fecha de entrega, enlace al campus y una frase resumen. **Nunca** documentos, enunciados ni el cuerpo de los mensajes (hay un test que lo comprueba).

### Ejemplo de evento

```json
{
  "schema": "studyvault.event.v1",
  "id": "chg-17",
  "type": "task.due_changed",
  "title": "Tarea 2 · DAO con JDBC",
  "subject": "Acceso a Datos",
  "dueAt": "2026-10-31T21:00:00.000Z",
  "url": "https://campusonline2026.cesurformacion.com/mod/assign/view.php?id=…",
  "createdAt": "2026-10-24T20:24:09.000Z",
  "summary": "Fecha de entrega cambiada (Acceso a Datos): Tarea 2 · DAO con JDBC · entrega 31 oct, 22:00"
}
```

`type` puede ser: `task.new`, `task.due_changed`, `document.new`, `document.modified`, `message.new`, `recording.new`.

## Crear el flujo (unos 10 minutos)

1. Entra en <https://make.powerautomate.com> con tu cuenta de CESUR → **Crear** → **Flujo de nube automatizado**.
2. **Disparador:** _OneDrive para la Empresa_ → **Cuando se crea un archivo** (con tu cuenta de CESUR; la conexión ya existe). Carpeta: `/StudyVault/Avisos`. Para que StudyVault pueda escribir ahí, añade tu cuenta de CESUR a la app de OneDrive del PC (Configuración → Cuenta → Agregar una cuenta): StudyVault detecta esa carpeta automáticamente.
3. **Acción:** _Operaciones de datos_ → **Analizar JSON**.
   - Contenido: `@{triggerBody()}`, el contenido del archivo. Si llega en base64, usa `@{base64ToString(triggerBody()?['$content'])}`.
   - Esquema: pega el de abajo.
4. **Acción:** _Notificaciones_ → **Enviarme una notificación móvil**.
   - Texto: `summary`. Vínculo: `url`. Texto del vínculo: `Abrir en el campus`.
5. **Condición:** `dueAt` _no es igual a_ (vacío) **y** `type` _empieza por_ `task.`.
   - **Sí →** _Office 365 Outlook_ → **Crear evento (V4)**:
     - Asunto: `📌 summary`.
     - Inicio: `addHours(body('Analizar_JSON')?['dueAt'], -1)`. Fin: `dueAt`.
     - Zona horaria: (UTC+01:00) Madrid. Cuerpo: `url`.
   - **Sí →** _Microsoft To Do_ → **Agregar una tarea pendiente (V3)**:
     - Lista: _Tareas_. Título: `title (subject)`.
     - Vencimiento: `dueAt`. Nota: `url`.
6. **Guardar** → **Probar** → _Manualmente_. Para disparar una prueba, copia un JSON de ejemplo en `OneDrive\StudyVault\Avisos` con otro nombre.

### Esquema para «Analizar JSON»

```json
{
  "type": "object",
  "properties": {
    "schema": { "type": "string" },
    "id": { "type": "string" },
    "type": { "type": "string" },
    "title": { "type": "string" },
    "subject": { "type": ["string", "null"] },
    "dueAt": { "type": ["string", "null"] },
    "url": { "type": ["string", "null"] },
    "createdAt": { "type": "string" },
    "summary": { "type": "string" }
  },
  "required": ["schema", "id", "type", "title", "summary"]
}
```

## Cómo lo explicaría en una entrevista

> «StudyVault aplica un **patrón outbox**: cada novedad se publica como evento JSON en una carpeta de OneDrive. Un flujo de **Power Automate** con conectores estándar lo consume y orquesta las acciones en Microsoft 365: notificación, calendario y To Do. La app y la automatización quedan **desacopladas**, sin licencias premium ni exponer la app a Internet. En Azure, el mismo evento iría a una cola de **Service Bus** o a **Event Grid**, y lo consumiría una **Logic App** o una **Function**.»

## Implementación real (25/10/2026)

- **Destino:** carpeta `StudyVault/Avisos` del **OneDrive de CESUR** (50 GB). El OneDrive personal quedó descartado: estaba lleno (Escritorio de 14,6 GB en un plan de 5 GB) y no sincronizaba.
- **Cómo llegan los avisos:** StudyVault los **sube directamente** con la sesión de Microsoft del perfil local (API REST de SharePoint `AddUsingPath`), sin la app de sincronización de OneDrive. Se configura con `POWER_AUTOMATE_ONEDRIVE_URL` en `.env`.
- **Flujo creado** en tu entorno personal de Power Automate: *OneDrive para la Empresa → Cuando se crea un archivo (/StudyVault/Avisos)* → *Enviarme una notificación móvil* con el texto = **nombre del archivo**. StudyVault nombra cada fichero con el resumen del aviso, así no hace falta analizar el JSON en el flujo.
- **Control de inundación:** la primera importación no genera avisos, y si una sincronización trae más de 10 novedades se envía un único aviso resumen.
- **Para recibir las notificaciones** hace falta la app **Power Automate** en el móvil, con la sesión de la cuenta de CESUR iniciada.
- **Pendiente opcional:** añadir las acciones de calendario y To Do (pasos 5 y siguientes de arriba), leyendo el JSON con «Analizar JSON».
