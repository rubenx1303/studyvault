# Llevar StudyVault a otra plataforma

StudyVault nació para un campus **Moodle** (el de CESUR), pero el núcleo no depende de ninguna plataforma. Solo hay una pieza ligada al campus: el **adaptador**. Todo lo demás funciona igual con cualquier fuente: documentos, buscador con citas, IA, tutorías, tareas, resumen diario y móvil.

```
Tu plataforma ──► Adaptador (lo que escribes tú) ──► StudyVault (todo lo demás)
                  inventory(): qué hay              sincronización, extracción, índice,
                  download():  bajar un fichero     IA, tutorías, tareas, resumen, móvil
```

## Tres caminos, de menos a más trabajo

### 1. Carpeta local: cualquier plataforma, sin programar

Descarga tus apuntes en una carpeta con esta forma:

```
Apuntes/
  Programación/
    UD1 - Introducción/
      tema1.pdf
      ejercicios.docx
  Bases de datos/
    UD1/
      apuntes.pdf
```

Y en `.env`:

```
LOCAL_FOLDER=C:\Users\tu-usuario\Documents\Apuntes
LOCAL_FOLDER_NAME=Mis apuntes de UNIR
```

Reinicia StudyVault y sincroniza la fuente «Mis apuntes», o desde la terminal: `npm run sync -- --fuente carpeta`. Tendrás el buscador con citas, el modo estudio y los simulacros sobre tus apuntes. Las grabaciones de clase que puedas descargar se suben desde la pestaña _Videoclases_ de cada asignatura y se transcriben y resumen igual.

### 2. Otro campus Moodle: configurar, sin programar

Muchos institutos y universidades usan Moodle. En `.env`:

```
MOODLE_BASE_URL=https://campus.tucentro.es
CAMPUS_NAME=Campus de mi centro
# Opcional: limpiar el final de los nombres de asignatura (p. ej. " - Grupo A")
# CAMPUS_COURSE_SUFFIX=\s*-\s*Grupo [A-Z]$
```

Después: `npm run cesur:login` (inicias sesión tú) y «Sincronizar ahora».

| Qué                                                          | ¿Funciona en un Moodle cualquiera?                                                                                               |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Asignaturas, unidades y recursos (PDF, Word, PowerPoint)     | ✅ Funciones estándar de Moodle 4.x                                                                                              |
| Tareas con fecha y estado de entrega o calificación          | ✅                                                                                                                               |
| Mensajes directos del profesorado                            | ✅                                                                                                                               |
| Paquetes interactivos (SCORM)                                | ✅ Captivate y paquetes con `content/*.html`; otros generadores pueden necesitar ajustes                                         |
| Temario enlazado a SharePoint u OneDrive                     | ✅ Si tu centro usa Microsoft 365                                                                                                |
| **Avisos en foros** («Avisos», «Anuncios», «Tablón»…)        | 🧪 Implementado con funciones estándar de Moodle, pero **sin probar en un campus real**: si lo pruebas, cuéntanos cómo te ha ido |
| Buzón propio de avisos de CESUR                              | Solo con `CAMPUS_PROFILE=cesur`                                                                                                  |
| Tutorías en **Zoom LTI**                                     | ✅ Si tu centro usa Zoom integrado en Moodle                                                                                     |
| Teams, Collaborate, BigBlueButton                            | ❌ Hace falta un módulo nuevo (ver camino 3)                                                                                     |
| Login con Microsoft, Google o usuario y contraseña de Moodle | ✅ Lo haces tú en el navegador; StudyVault no ve la contraseña                                                                   |

Si algo de tu Moodle no se lee, el registro de la sincronización (página _Fuentes_) dice qué actividad falló y por qué. Abre un _issue_ con ese mensaje, sin datos personales.

### 3. Otra plataforma (Canvas, Classroom, Blackboard, campus propio): escribir un adaptador

Un adaptador es una clase que cumple la interfaz `SourceAdapter` (`apps/api/src/sources/types.ts`). Hay una plantilla comentada en **`apps/api/src/sources/plantilla/plantillaAdapter.ts`**.

1. **Copia la plantilla** a `apps/api/src/sources/<plataforma>/<plataforma>Adapter.ts`.
2. **`inventory()`** devuelve un `SourceInventory` con:
   - `subjects`: asignaturas (`externalId` estable, `name`);
   - `units`: temas o unidades de cada asignatura;
   - `files`: documentos (`externalId` estable, `filename`, `downloadRef` y `version`: si la versión cambia, se vuelve a descargar);
   - `tasks`: entregas (`dueAt` en ISO, `submission` si sabes si está entregada);
   - `messages`: avisos del profesorado;
   - `recordings` (opcional): grabaciones de clase.
3. **`download(file)`** devuelve los bytes de `file.downloadRef`.
4. **Regístralo** en `apps/api/src/container.ts` (busca `register(`), con su configuración en `apps/api/src/config.ts` (variables de `.env`).
5. **Prueba:** `npm run sync -- --fuente <id> --inventory` lista lo detectado sin descargar nada; sin `--inventory`, sincroniza.

**Cómo leer la plataforma, por orden de preferencia:**

| Opción                                       | Cuándo                                                 | Ejemplo en este repo                               |
| -------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------- |
| **API oficial** con un token o OAuth tuyo    | Canvas, Google Classroom y Blackboard tienen API REST  | `moodleAdapter.ts` (API de la app móvil de Moodle) |
| **Sesión web** con tu navegador (Playwright) | Sin API para alumnos o con login complicado (MFA, SSO) | `cesurWebAdapter.ts` + `webSession.ts`             |
| **Carpeta local**                            | Cuando no merece la pena automatizar                   | `localFolderAdapter.ts`                            |

**Reglas que debe cumplir cualquier adaptador** (y que se revisan en los _pull requests_):

- Solo lectura: `readOnly: true`. Nada de enviar formularios, entregar tareas ni escribir mensajes.
- Nunca guardar usuario ni contraseña. Login manual en el navegador o token OAuth guardado de forma segura (`SecretStore`).
- No saltar MFA, CAPTCHA, DRM ni restricciones de descarga.
- No importar mensajes de compañeros ni datos personales innecesarios.
- Peticiones moderadas (como mucho unas pocas por segundo).

### Videoconferencias de otras plataformas

Las grabaciones entran por `inventory().recordings`. Cada una indica cómo obtenerla con `media`:

- `'captions'`: la plataforma ya da la transcripción (pásala en `captions`);
- `'download'`: se puede descargar el audio o vídeo (implementa `downloadRecording`);
- `'none'`: se detecta pero no se puede procesar (explica el motivo en `unavailableReason`).

Desde ahí, transcripción con Whisper, análisis con IA, citas por minuto y resumen diario funcionan solos. El caso de Zoom LTI está en `webSession.ts` (`zoomRecordings`, `zoomFetch`).

## ¿Has conectado tu plataforma?

¡Abre un _pull request_! Indica la plataforma y su versión, qué partes funcionan y qué no has podido probar.
