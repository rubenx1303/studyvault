import path from 'node:path';
import type { AppConfig } from '../../config';
import { classifyDocument, mimeFromName } from '../classify';
import type {
  ProgressFn,
  RemoteFile,
  RemoteMessage,
  RemoteRecording,
  RemoteTask,
  SourceAdapter,
  SourceInventory,
} from '../types';
import { decodeEntities } from '../../processing/extractors';
import { parseZoomVtt } from '../../transcription/vtt';
import { ltiVideoPlatform } from './recordings';
import { MoodleWebSession, type ZoomRecording } from './webSession';

const iso = (ts?: number | null) => (ts ? new Date(ts * 1000).toISOString() : null);

interface StateSection {
  id: string;
  number: number;
  title: string;
  cmlist: string[];
  visible: boolean;
}
interface StateCm {
  id: string;
  name: string;
  modname: string; // nombre traducido ("Tarea")
  module: string; // tipo interno ("assign")
  sectionid: string;
  uservisible: boolean;
}
interface CalEvent {
  name: string;
  modulename: string;
  instance: number;
  eventtype: string;
  timesort: number;
  timemodified: number;
  url: string;
}

/**
 * Campus Moodle vía sesión web local (muchos centros no permiten la API de la app móvil a alumnos).
 * Nació para el campus de CESUR; lo propio de ese centro (buzón de avisos, sufijo de grupo en los nombres, Zoom)
 * se activa con el perfil «cesur» (CAMPUS_PROFILE). En Moodle estándar los avisos se leen de los foros de avisos.
 *
 * Fuentes de datos (todas de lectura, comprobadas el 24/10/2026):
 *  - AJAX de la web: asignaturas, estructura del curso (core_courseformat_get_state), calendario, mensajes.
 *  - Páginas HTML: enunciados y adjuntos de tareas, destino de los enlaces de temario (PDF en SharePoint).
 *  - Descargas GET con tu sesión (campus y SharePoint de tu cuenta Microsoft).
 * No se envía ningún formulario ni se modifica nada en el campus.
 */
export class CesurWebAdapter implements SourceAdapter {
  readonly id = 'cesur';
  readonly kind = 'moodle-web';
  readonly displayName: string;
  readonly readOnly = true as const;
  readonly baseUrl: string;
  private readonly session: MoodleWebSession;
  private readonly courseSuffix: RegExp | null;

  constructor(
    private readonly cfg: AppConfig['cesur'],
    dataDir: string,
  ) {
    this.baseUrl = cfg.baseUrl;
    this.displayName = cfg.name;
    this.courseSuffix = cfg.courseSuffix ? new RegExp(cfg.courseSuffix) : null;
    this.session = new MoodleWebSession(
      cfg.baseUrl,
      path.join(dataDir, 'browser-profile', 'cesur'),
      cfg.browserChannel,
    );
  }

  async isAuthenticated() {
    return this.session.hasProfile();
  }

  async accountName() {
    return null;
  }

  async login(onProgress?: ProgressFn) {
    this.requireBaseUrl();
    await this.session.ensureSession({ interactive: true, onProgress, timeoutMs: 60 * 60_000 });
    await this.session.close(); // vuelve a modo invisible para sincronizar
  }

  async logout() {
    await this.session.logout();
  }

  /** Inicio de sesión (una vez) en el Zoom de tu centro (ZOOM_BASE_URL), como en tu navegador. */
  zoomLogin(onProgress?: ProgressFn) {
    if (!this.cfg.zoomBaseUrl)
      throw new Error('Configura ZOOM_BASE_URL en .env (p. ej. https://tucentro.zoom.us).');
    return this.session.zoomLogin(this.cfg.zoomBaseUrl, onProgress);
  }

  private requireBaseUrl() {
    if (!this.baseUrl)
      throw new Error('Configura la URL de tu campus en .env: MOODLE_BASE_URL=https://campus.tucentro.es');
  }

  private cleanCourseName(name: string) {
    return (this.courseSuffix ? name.replace(this.courseSuffix, '') : name).trim();
  }

  /** Bandeja de avisos de Power Automate en tu OneDrive de CESUR (no escribe nada en el campus). */
  uploadToOneDrive(folderUrl: string, filename: string, content: string | Buffer) {
    return this.session.uploadToOneDrive(folderUrl, filename, content);
  }

  /** PDF a partir de HTML propio (resumen diario), con el navegador local. */
  htmlToPdf(html: string) {
    return this.session.htmlToPdf(html);
  }

  /** Zoom: transcripción VTT de la propia grabación (con «Profesor»/«Estudiante», sin nombres de alumnos). */
  async fetchRecordingCaptions(rec: RemoteRecording, opts: { passcode?: string } = {}) {
    if (rec.platform !== 'zoom' || !rec.mediaRef) return null;
    const { ltiCmid, topic } = JSON.parse(rec.mediaRef) as { ltiCmid: string; topic: string };
    const { vtt } = await this.session.zoomFetch(ltiCmid, topic, { passcode: opts.passcode });
    if (!vtt) return null;
    return { segments: parseZoomVtt(vtt, rec.teacher ? [rec.teacher] : []), engine: 'zoom-transcript' };
  }

  /** Zoom sin transcripción: descarga el audio con el botón «Descargar» del reproductor (si el profesor lo permite). */
  async downloadRecording(
    rec: RemoteRecording,
    destPath: string,
    _onProgress?: ProgressFn,
    opts: { passcode?: string } = {},
  ): Promise<{ mime: string | null }> {
    if (rec.platform !== 'zoom' || !rec.mediaRef) throw new Error('Grabación no descargable');
    const { ltiCmid, topic } = JSON.parse(rec.mediaRef) as { ltiCmid: string; topic: string };
    const { audioPath } = await this.session.zoomFetch(ltiCmid, topic, {
      downloadTo: destPath,
      passcode: opts.passcode,
    });
    if (!audioPath) throw new Error('Zoom no ofrece transcripción ni descarga para esta grabación');
    return { mime: 'audio/mp4' };
  }

  async download(file: RemoteFile): Promise<Buffer> {
    if (file.downloadRef.startsWith('scorm:')) return this.scormText(file.downloadRef.slice(6), file.title);
    return (await this.session.download(file.downloadRef)).body;
  }

  /**
   * Convierte un paquete SCORM (exportación de Adobe Captivate) en un HTML legible para el pipeline:
   * textos de las diapositivas (cadenas de accesibilidad de CPM.js) + páginas web internas.
   * Se leen los ficheros del paquete; nunca se abre el reproductor (no se registra ningún intento).
   */
  private async scormText(manifestUrl: string, title: string): Promise<Buffer> {
    const base = manifestUrl.replace(/imsmanifest\.xml$/, '');
    const manifest = (await this.session.download(manifestUrl, true)).body.toString('utf8');
    const files = [...manifest.matchAll(/<file\s+href="([^"]+)"/g)].map((m) => m[1]!);
    const parts: string[] = [];
    const cpm = files.find((x) => /CPM\.js$/i.test(x));
    if (cpm)
      parts.push(
        ...extractCaptivateTexts((await this.session.download(base + cpm, true)).body.toString('utf8')),
      );
    // Captivate: páginas web internas (wor/). Otros generadores (p. ej. los de Inglés) reparten el contenido en
    // muchas páginas cortas content/<uuid>.html: se admiten fragmentos más breves.
    const pages = [
      ...files.filter((x) => /^wor\/.+\.html?$/i.test(x)).map((p) => ({ p, min: 8 })),
      ...files.filter((x) => /^content\/.+\.html?$/i.test(x)).map((p) => ({ p, min: 3 })),
    ].slice(0, 400);
    for (const { p: page, min } of pages) {
      const html = (await this.session.download(base + page, true)).body.toString('utf8');
      const text = decodeEntities(
        html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' '),
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (text.split(' ').length >= min) parts.push(text);
    }
    if (!parts.length)
      throw new Error('El paquete no contiene texto legible (puede ser solo imágenes o vídeo)');
    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const body = [...new Set(parts)].map((p) => `<p>${esc(p)}</p>`).join('');
    return Buffer.from(`<!doctype html><meta charset="utf-8"><h1>${esc(title)}</h1>${body}`, 'utf8');
  }

  async inventory(onProgress: ProgressFn = () => {}): Promise<SourceInventory> {
    this.requireBaseUrl();
    const s = this.session;
    onProgress(`Abriendo sesión local de ${this.displayName}…`);
    await s.ensureSession({ interactive: false, onProgress });

    const inv: SourceInventory = {
      sourceId: this.id,
      account: null,
      generatedAt: new Date().toISOString(),
      platform: { access: 'sesión web local (AJAX + HTML)', site: this.baseUrl },
      subjects: [],
      units: [],
      files: [],
      tasks: [],
      messages: [],
      recordings: [],
      skipped: [],
      warnings: ['Acceso por sesión web (no se usa la API de la app móvil de Moodle).'],
    };

    onProgress('Obteniendo asignaturas…');
    const { courses } = await s.ajax<{
      courses: { id: number; fullname: string; shortname: string; viewurl: string; hidden?: boolean }[];
    }>('core_course_get_enrolled_courses_by_timeline_classification', {
      offset: 0,
      limit: 0,
      classification: 'all',
      sort: 'fullname',
    });

    for (const course of courses) {
      const subjectId = String(course.id);
      const name = this.cleanCourseName(course.fullname);
      inv.subjects.push({
        externalId: subjectId,
        name,
        shortName: course.shortname,
        url: course.viewurl,
        teachers: [],
      });
      onProgress(`Analizando «${name}»…`);

      let state: { section: StateSection[]; cm: StateCm[] };
      try {
        state = JSON.parse(await s.ajax<string>('core_courseformat_get_state', { courseid: course.id }));
      } catch (e) {
        inv.warnings.push(`No se pudo leer ${name}: ${(e as Error).message}`);
        continue;
      }
      const sectionOf = new Map(state.section.map((x) => [x.id, x]));
      const usedSections = new Set<string>();
      const zoomRooms: { cmid: string; title: string; unitId: string | null; viewUrl: string }[] = [];
      const sectionsWithPdf = new Set(
        state.cm.filter((c) => c.module === 'url' && /pdf/i.test(c.name)).map((c) => c.sectionid),
      );

      // Fechas de entrega desde el calendario (AJAX permitido).
      const due = new Map<string, CalEvent>();
      try {
        const cal = await s.ajax<{ events: CalEvent[] }>('core_calendar_get_action_events_by_course', {
          courseid: course.id,
        });
        for (const ev of cal.events) {
          const cmid = ev.url ? new URL(ev.url).searchParams.get('id') : null;
          if (cmid && ev.modulename === 'assign') due.set(cmid, ev);
        }
      } catch (e) {
        inv.warnings.push(`Calendario de ${name} no disponible: ${(e as Error).message}`);
      }

      for (const cm of state.cm) {
        if (!cm.uservisible) continue;
        const sec = sectionOf.get(cm.sectionid);
        const unitId = sec ? `${course.id}:${sec.id}` : null;
        const viewUrl = `${this.baseUrl}/mod/${cm.module}/view.php?id=${cm.id}`;
        const title = cm.name.trim();
        if (sec) usedSections.add(sec.id);

        try {
          switch (cm.module) {
            case 'resource': {
              const head = await s.head(`${this.baseUrl}/mod/resource/view.php?id=${cm.id}&redirect=1`);
              if (!head) throw new Error('no accesible');
              const filename = decodeURIComponent(
                new URL(head.finalUrl).pathname.split('/').pop() ?? `${title}.pdf`,
              );
              inv.files.push({
                externalId: `cm:${cm.id}`,
                subjectExternalId: subjectId,
                unitExternalId: unitId,
                title,
                filename,
                mime: mimeFromName(filename),
                url: viewUrl,
                downloadRef: head.finalUrl,
                version: head.etag ?? `${head.lastModified ?? ''}:${head.length ?? ''}`,
                modifiedAt: head.lastModified ? new Date(head.lastModified).toISOString() : null,
                size: head.length ? Number(head.length) : null,
                kindHint: classifyDocument(title, filename),
              });
              break;
            }
            case 'url': {
              const target = await s.parsePage<string | null>(
                viewUrl,
                `(doc, finalUrl) => {
                  if (!finalUrl.includes('/mod/url/view.php')) return finalUrl;
                  const a = doc.querySelector('.urlworkaround a, [role=main] a[href^="http"]:not([href*="/course/"])');
                  return a ? a.href : null;
                }`,
              );
              if (!target) throw new Error('enlace sin destino');
              const host = new URL(target).hostname;
              const isDoc =
                /\/:[bwp]:\//i.test(new URL(target).pathname) || /\.(pdf|docx|pptx)(\?|$)/i.test(target);
              if (!isDoc) {
                inv.skipped.push({
                  subjectExternalId: subjectId,
                  type: 'url',
                  name: title,
                  reason: `Enlace externo (${host})`,
                });
                break;
              }
              const ext = /\/:w:\//i.test(target) ? '.docx' : /\/:p:\//i.test(target) ? '.pptx' : '.pdf';
              const filename = `${title.replace(/\s+PDF$/i, '')}${ext}`;
              inv.files.push({
                externalId: `cm:${cm.id}`,
                subjectExternalId: subjectId,
                unitExternalId: unitId,
                title,
                filename,
                mime: mimeFromName(filename),
                url: viewUrl,
                downloadRef: target,
                version: target, // si el profesor cambia el documento enlazado, cambia la URL
                kindHint: /teóric|teoric|tema|contenido/i.test(title)
                  ? 'theory'
                  : classifyDocument(title, filename),
              });
              break;
            }
            case 'assign': {
              const page = await s.parsePage<{
                intro: string;
                files: { name: string; url: string }[];
                submission: 'submitted' | 'draft' | 'none' | null;
                graded: boolean | null;
              }>(
                viewUrl,
                `(doc) => {
                  const intro = doc.querySelector('.activity-description, #intro');
                  // Solo adjuntos del enunciado (introattachment); nunca archivos entregados.
                  const files = [...doc.querySelectorAll('a[href*="/mod_assign/introattachment/"], a[href*="/mod_assign/intro/"]')]
                    .map((a) => ({ name: a.textContent.trim(), url: a.href }));
                  // Estado de la entrega (tabla que el campus muestra al alumno): solo las clases CSS, nunca los ficheros.
                  const table = doc.querySelector('.submissionstatustable, table.generaltable');
                  const cls = table ? [...table.querySelectorAll('td')].map((td) => td.className).join(' ') : '';
                  const submission = !table ? null
                    : /submissionstatussubmitted/.test(cls) ? 'submitted'
                    : /submissionstatusdraft/.test(cls) ? 'draft' : 'none';
                  const graded = !table ? null : cls.split(' ').includes('submissiongraded');
                  return { intro: intro ? intro.innerHTML : '', files, submission, graded };
                }`,
              );
              const ev = due.get(cm.id);
              const attachmentIds: string[] = [];
              for (const f of page.files) {
                const fid = `assignfile:${cm.id}:${f.name}`;
                attachmentIds.push(fid);
                inv.files.push({
                  externalId: fid,
                  subjectExternalId: subjectId,
                  unitExternalId: unitId,
                  title: f.name.replace(/\.[a-z0-9]{1,5}$/i, ''),
                  filename: f.name,
                  mime: mimeFromName(f.name),
                  url: viewUrl,
                  downloadRef: f.url,
                  version: f.url.replace(/[?&]forcedownload=1/, ''),
                  kindHint: 'task',
                  taskExternalId: cm.id,
                });
              }
              inv.tasks.push({
                externalId: cm.id,
                subjectExternalId: subjectId,
                unitExternalId: unitId,
                title,
                instructionsHtml:
                  page.intro.replace(/<a [^>]*href="[^"]*pluginfile[^"]*"[^>]*>.*?<\/a>/g, '').trim() || null,
                openedAt: null,
                dueAt: iso(ev?.timesort),
                cutoffAt: null,
                url: viewUrl,
                version: `${ev?.timesort ?? 0}:${ev?.timemodified ?? 0}:${page.files.length}`,
                attachmentFileIds: attachmentIds,
                submission: page.submission,
                graded: page.graded,
              } satisfies RemoteTask);
              break;
            }
            case 'lti': {
              const platform = ltiVideoPlatform(title);
              if (!platform) {
                inv.skipped.push({
                  subjectExternalId: subjectId,
                  type: 'lti',
                  name: title,
                  reason: 'Herramienta externa',
                });
                break;
              }
              zoomRooms.push({ cmid: cm.id, title, unitId, viewUrl });
              break;
            }
            case 'scorm': {
              // Si la unidad ya tiene el temario en PDF, el SCORM sería un duplicado en el RAG.
              if (sectionsWithPdf.has(cm.sectionid)) {
                inv.skipped.push({
                  subjectExternalId: subjectId,
                  type: 'scorm',
                  name: title,
                  reason: 'Mismo temario disponible en PDF',
                });
                break;
              }
              const ctx = await s.parsePage<string | null>(
                viewUrl,
                `(doc) => (doc.body.className.match(/context-(\\d+)/) || [])[1] || null`,
              );
              if (!ctx) throw new Error('no se encontró el contexto del paquete');
              const manifest = `${this.baseUrl}/pluginfile.php/${ctx}/mod_scorm/content/1/imsmanifest.xml`;
              const head = await s.head(manifest);
              if (!head) throw new Error('paquete no accesible');
              inv.files.push({
                externalId: `cm:${cm.id}`,
                subjectExternalId: subjectId,
                unitExternalId: unitId,
                title: `${title} (texto del paquete interactivo)`,
                filename: `${title}.html`,
                mime: 'text/html',
                url: viewUrl,
                downloadRef: `scorm:${manifest}`,
                version: head.etag ?? `${head.lastModified ?? ''}:${head.length ?? ''}`,
                modifiedAt: head.lastModified ? new Date(head.lastModified).toISOString() : null,
                kindHint: 'theory',
              });
              break;
            }
            case 'forum': {
              // Solo foros de AVISOS del profesorado; los foros de debate tienen mensajes de compañeros.
              if (!ANNOUNCEMENT_FORUM.test(title)) {
                inv.skipped.push({
                  subjectExternalId: subjectId,
                  type: 'forum',
                  name: title,
                  reason: 'Foro de debate (solo se importan los foros de avisos)',
                });
                break;
              }
              const before = inv.messages.length;
              await this.readAnnouncementForum(cm.id, title, subjectId, unitId, viewUrl, inv);
              const authors = inv.messages
                .slice(before)
                .map((m) => m.author)
                .filter(Boolean) as string[];
              const subj = inv.subjects.find((x) => x.externalId === subjectId);
              for (const a of authors) if (subj && !subj.teachers.includes(a)) subj.teachers.push(a);
              break;
            }
            case 'quiz':
              inv.skipped.push({
                subjectExternalId: subjectId,
                type: 'quiz',
                name: title,
                reason: 'Cuestionario (no se importan preguntas)',
              });
              break;
            case 'resourcecourseinfo':
            case 'resourceteachingplan':
            default: {
              // Módulos propios de CESUR (p. ej. Programación Didáctica): importamos los documentos que enlacen.
              const links = await s.parsePage<{ name: string; url: string }[]>(
                viewUrl,
                `(doc) => [...doc.querySelectorAll('[role=main] a[href*="pluginfile.php"]')]
                  .filter((a) => !a.href.includes('/user/') && !a.href.includes('assignsubmission'))
                  .map((a) => ({ name: (a.textContent.trim() || decodeURIComponent(a.href.split('/').pop().split('?')[0])), url: a.href }))`,
              );
              if (!links.length) {
                inv.skipped.push({
                  subjectExternalId: subjectId,
                  type: cm.module,
                  name: title,
                  reason: 'Sin documentos descargables',
                });
                break;
              }
              for (const l of links) {
                const filename = decodeURIComponent(new URL(l.url).pathname.split('/').pop() ?? l.name);
                inv.files.push({
                  externalId: `cm:${cm.id}:${filename}`,
                  subjectExternalId: subjectId,
                  unitExternalId: unitId,
                  title: cm.module === 'resourceteachingplan' ? `${title}` : l.name,
                  filename,
                  mime: mimeFromName(filename),
                  url: viewUrl,
                  downloadRef: l.url,
                  version: l.url,
                  kindHint: 'resource',
                });
              }
            }
          }
        } catch (e) {
          inv.warnings.push(`«${title}» (${cm.module}) en ${name}: ${(e as Error).message}`);
        }
      }

      // Grabaciones de Zoom: una sola lectura por asignatura (todas las salas LTI del curso comparten lista).
      if (zoomRooms.length) {
        try {
          onProgress(`Buscando grabaciones de Zoom en «${name}»…`);
          const keys = relevanceKeys([name, ...zoomRooms.map((r) => r.title)]);
          const recs = await s.zoomRecordings(zoomRooms[0]!.cmid);
          for (const r of recs.filter((x) => isRelevantTopic(x.topic, keys))) {
            inv.recordings!.push(zoomToRemote(r, subjectId, zoomRooms[0]!));
          }
          const others =
            recs.length - inv.recordings!.filter((x) => x.subjectExternalId === subjectId).length;
          if (others > 0)
            inv.warnings.push(`${name}: ${others} grabaciones de Zoom de otros grupos/centros ignoradas.`);
        } catch (e) {
          inv.warnings.push(`Grabaciones de Zoom de ${name} no disponibles: ${(e as Error).message}`);
        }
      }

      for (const sec of state.section) {
        if (!usedSections.has(sec.id)) continue;
        inv.units.push({
          externalId: `${course.id}:${sec.id}`,
          subjectExternalId: subjectId,
          name: sec.title,
          position: sec.number,
          url: `${this.baseUrl}/course/section.php?id=${sec.id}`,
        });
      }
    }

    // «Comunicaciones»: buzón propio de CESUR (block_itop_mailbox) con los avisos del profesorado por asignatura.
    if (this.cfg.profile === 'cesur') {
      onProgress('Leyendo Comunicaciones del profesorado…');
      try {
        const byName = new Map(inv.subjects.map((x) => [normName(x.name), x]));
        const seen = new Set<string>();
        for (let pageNo = 0; pageNo < 5; pageNo++) {
          const rows = await s.parsePage<
            {
              id: string;
              url: string;
              from: string;
              course: string;
              subject: string;
              date: string;
              attach: boolean;
            }[]
          >(
            `/blocks/itop_mailbox/view.php?type=inbox&page=${pageNo}`,
            `(doc) => [...doc.querySelectorAll('table tr')].map((tr) => {
            const a = tr.querySelector('a[href*="read-message.php"]');
            const name = tr.querySelector('.mailbox-name');
            if (!a || !name) return null;
            const txt = name.innerText.replace(/\\s+/g, ' ').trim();
            return {
              id: new URL(a.href).searchParams.get('messageid') || new URL(a.href).searchParams.get('message') || a.href,
              url: a.href,
              from: txt.split(' Curso:')[0].trim(),
              course: (txt.split('Curso:')[1] || '').split(' - Grupo')[0].trim(),
              subject: (tr.querySelector('.mailbox-subject')?.innerText || '').trim(),
              date: (tr.querySelector('.mailbox-date')?.innerText || '').trim(),
              attach: !!tr.querySelector('.mailbox-attachment *'),
            };
          }).filter(Boolean)`,
          );
          const fresh = rows.filter((r) => !seen.has(r.id));
          if (!fresh.length) break;
          for (const r of fresh) {
            seen.add(r.id);
            const subject = byName.get(normName(this.cleanCourseName(r.course)));
            if (subject && r.from && !subject.teachers.includes(r.from)) subject.teachers.push(r.from);
            const body = await s.parsePage<{ html: string; files: { name: string; url: string }[] }>(
              r.url,
              `(doc) => ({
              html: doc.querySelector('.mailbox-read-message')?.innerHTML || '',
              files: [...doc.querySelectorAll('.mailbox-attachments a[href*="pluginfile"], .mailbox-attachment-info a[href*="pluginfile"]')]
                .map((a) => ({ name: a.textContent.trim(), url: a.href })),
            })`,
            );
            const attachments: RemoteMessage['attachments'] = [];
            for (const f of body.files) {
              const fid = `mailfile:${r.id}:${f.name}`;
              attachments.push({ name: f.name, url: r.url, fileExternalId: fid });
              if (subject)
                inv.files.push({
                  externalId: fid,
                  subjectExternalId: subject.externalId,
                  unitExternalId: null,
                  title: f.name.replace(/\.[a-z0-9]{1,5}$/i, ''),
                  filename: f.name,
                  mime: mimeFromName(f.name),
                  url: r.url,
                  downloadRef: f.url,
                  version: f.url,
                  kindHint: classifyDocument(f.name),
                });
            }
            inv.messages.push({
              externalId: `mail:${r.id}`,
              subjectExternalId: subject?.externalId ?? null,
              kind: 'announcement',
              author: r.from || null,
              title: r.subject || 'Comunicación',
              bodyHtml: body.html,
              postedAt: parseSpanishDate(r.date),
              url: r.url,
              version: r.id,
              attachments,
            });
          }
        }
      } catch (e) {
        inv.warnings.push(`Comunicaciones no disponibles: ${(e as Error).message}`);
      }
    }

    // Mensajes: solo conversaciones individuales (tú + otra persona). Nunca grupos con compañeros.
    onProgress('Obteniendo mensajes del profesorado…');
    try {
      const conv = await s.ajax<{
        conversations: { id: number; type: number; members: { id: number; fullname: string }[] }[];
      }>('core_message_get_conversations', { userid: '$USERID', type: 1, limitfrom: 0, limitnum: 30 });
      for (const c of conv.conversations.filter((x) => x.type === 1)) {
        const other = c.members[0];
        if (!other) continue;
        const msgs = await s
          .ajax<{ messages: { id: number; useridfrom: number; text: string; timecreated: number }[] }>(
            'core_message_get_conversation_messages',
            { currentuserid: '$USERID', convid: c.id, newest: true, limitfrom: 0, limitnum: 20 },
          )
          .catch(() => ({ messages: [] }));
        for (const m of msgs.messages.filter((x) => x.useridfrom === other.id)) {
          const text = m.text
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          inv.messages.push({
            externalId: `msg:${m.id}`,
            subjectExternalId: null,
            kind: 'notification',
            author: other.fullname,
            title: text.slice(0, 90) || 'Mensaje',
            bodyHtml: m.text,
            postedAt: iso(m.timecreated),
            url: `${this.baseUrl}/message/index.php?convid=${c.id}`,
            version: String(m.id),
            attachments: [],
          } satisfies RemoteMessage);
        }
      }
    } catch (e) {
      inv.warnings.push(`Mensajes no disponibles: ${(e as Error).message}`);
    }

    // El profesor de cada asignatura (sacado de los avisos) sirve para etiquetar «Profesor» en las transcripciones.
    for (const r of inv.recordings!) {
      r.teacher ??= inv.subjects.find((x) => x.externalId === r.subjectExternalId)?.teachers[0] ?? null;
    }

    onProgress(
      `Inventario: ${inv.subjects.length} asignaturas, ${inv.files.length} documentos, ${inv.tasks.length} tareas, ${inv.messages.length} mensajes, ${inv.recordings!.length} videoconferencias.`,
    );
    return inv;
  }
  /**
   * Foro de avisos (Moodle estándar): el primer mensaje de cada hilo, que es el aviso del profesor.
   * Primero con la función oficial de lectura; si el campus no la permite por AJAX, con la lista de la página.
   */
  private async readAnnouncementForum(
    cmid: string,
    title: string,
    subjectId: string,
    unitId: string | null,
    viewUrl: string,
    inv: SourceInventory,
  ) {
    const s = this.session;
    try {
      const { cm } = await s.ajax<{ cm: { instance: number } }>('core_course_get_course_module', {
        cmid: Number(cmid),
      });
      const { discussions } = await s.ajax<{
        discussions: {
          discussion: number;
          subject: string;
          message: string;
          userfullname: string;
          created: number;
          modified: number;
          attachments?: { filename: string; fileurl: string }[];
        }[];
      }>('mod_forum_get_forum_discussions', { forumid: cm.instance, sortorder: -1, page: 0, perpage: 20 });
      for (const d of discussions) {
        const url = `${this.baseUrl}/mod/forum/discuss.php?d=${d.discussion}`;
        const attachments: RemoteMessage['attachments'] = [];
        for (const a of d.attachments ?? []) {
          const fid = `forumfile:${d.discussion}:${a.filename}`;
          attachments.push({ name: a.filename, url, fileExternalId: fid });
          inv.files.push({
            externalId: fid,
            subjectExternalId: subjectId,
            unitExternalId: unitId,
            title: a.filename.replace(/\.[a-z0-9]{1,5}$/i, ''),
            filename: a.filename,
            mime: mimeFromName(a.filename),
            url,
            // Con la sesión web se descarga por pluginfile.php (webservice/ exigiría un token).
            downloadRef: a.fileurl.replace('/webservice/pluginfile.php', '/pluginfile.php'),
            version: a.fileurl,
            kindHint: classifyDocument(a.filename),
          });
        }
        inv.messages.push({
          externalId: `forum:${d.discussion}`,
          subjectExternalId: subjectId,
          kind: 'announcement',
          author: d.userfullname || null,
          title: d.subject || title,
          bodyHtml: d.message ?? '',
          postedAt: iso(d.created),
          url,
          version: String(d.modified),
          attachments,
        });
      }
    } catch {
      // Sin la función por AJAX: solo títulos, autor y enlace de cada hilo (el cuerpo queda en el campus).
      const rows = await s.parsePage<{ id: string; title: string; author: string; time: string | null }[]>(
        viewUrl,
        `(doc) => [...doc.querySelectorAll('[data-region="discussion-list-item"], tr.discussion')].map((tr) => {
          const a = tr.querySelector('a[href*="discuss.php?d="]');
          if (!a) return null;
          const t = tr.querySelector('time[datetime]');
          const au = tr.querySelector('[data-region="author-name"], .author, td.author');
          return { id: new URL(a.href).searchParams.get('d'), title: a.textContent.trim(),
                   author: au ? au.textContent.trim() : '', time: t ? t.getAttribute('datetime') : null };
        }).filter(Boolean).slice(0, 20)`,
      );
      for (const r of rows) {
        const url = `${this.baseUrl}/mod/forum/discuss.php?d=${r.id}`;
        inv.messages.push({
          externalId: `forum:${r.id}`,
          subjectExternalId: subjectId,
          kind: 'announcement',
          author: r.author || null,
          title: r.title,
          bodyHtml: `<p><a href="${url}">Ver el aviso en el campus</a></p>`,
          postedAt: r.time ? new Date(r.time).toISOString() : null,
          url,
          version: `${r.id}:${r.time ?? ''}`,
          attachments: [],
        });
      }
    }
  }
}

/** Foros cuyos mensajes publica el profesorado (avisos, anuncios, novedades, tablón…). */
const ANNOUNCEMENT_FORUM = /aviso|anuncio|novedad|noticia|tabl[oó]n|news|announcement/i;

/** Textos de un proyecto Captivate (accstr), sin duplicados ni mensajes de interfaz o de feedback. */
export function extractCaptivateTexts(js: string): string[] {
  const noise =
    /^(imagen|image|botón|button|forma|shape|resaltado|highlight|text caption|siguiente|anterior|continuar)\b|respuesta seleccionada|pulsa en este cuadro|has respondido|inténtalo de nuevo|^correcto|^incorrecto/i;
  const out = new Set<string>();
  for (const m of js.matchAll(/accstr\s*:\s*'((?:[^'\\]|\\.)*)'/g)) {
    const t = m[1]!
      .replace(/\\[nr]/g, ' ')
      .replace(/\\'/g, "'")
      .replace(/\\u([0-9a-f]{4})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\s+/g, ' ')
      .trim();
    if (t.split(' ').length >= 6 && !noise.test(t)) out.add(t);
  }
  return [...out];
}

const STOPWORDS = new Set([
  'tutoria',
  'tutorias',
  'grupal',
  'grupales',
  'videotutoria',
  'sesion',
  'clase',
  'octubre',
  'noviembre',
  'diciembre',
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'aplicada',
  'aplicados',
  'sistema',
  'sistemas',
  'profesional',
  'resolucion',
  'dudas',
  'teacher',
]);
const norm = (t: string) =>
  t
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Palabras distintivas de la asignatura y de sus salas de Zoom (p. ej. «programacion», «pmdm», «sostenibilidad»). */
export function relevanceKeys(names: string[]): Set<string> {
  return new Set(
    names
      .flatMap((n) => norm(n).match(/[a-z0-9]{4,}/g) ?? [])
      .filter((w) => !STOPWORDS.has(w) && !/^\d+$/.test(w)),
  );
}

/** El Zoom del campus mezcla grabaciones de otros grupos: solo se aceptan las que comparten una palabra distintiva. */
export function isRelevantTopic(topic: string, keys: Set<string>): boolean {
  return (norm(topic).match(/[a-z0-9]{4,}/g) ?? []).some((w) => keys.has(w));
}

export function zoomToRemote(
  r: ZoomRecording,
  subjectId: string,
  room: { cmid: string; title: string; unitId: string | null; viewUrl: string },
): RemoteRecording {
  const file = r.files.find((f) => f.kind === 'audio') ?? r.files[0];
  const from = file ? new Date(file.from.replace(' ', 'T')) : new Date(r.start);
  const to = file ? new Date(file.to.replace(' ', 'T')) : null;
  const valid = (d: Date | null) => d && !Number.isNaN(d.getTime());
  return {
    externalId: `zoom:${r.meetingId.replace(/\s/g, '')}:${valid(from) ? from.toISOString() : r.start}`,
    subjectExternalId: subjectId,
    unitExternalId: room.unitId,
    title: r.topic.replace(/\s*#\d+$/, ''),
    recordedAt: valid(from) ? from.toISOString() : null,
    durationSec: valid(from) && valid(to) ? Math.round((to!.getTime() - from.getTime()) / 1000) : null,
    teacher: room.title.match(/Teacher:\s*([^)]+)/i)?.[1]?.trim() ?? null,
    platform: 'zoom',
    url: room.viewUrl,
    // «z2»: desde el 25/10/2026 las grabaciones de Zoom se procesan (transcripción de Zoom o audio descargable).
    // Sin el número de ficheros: la ficha de Zoom a veces no se lee y eso no es un cambio real de la grabación.
    version: `${r.meetingId}:${r.start}:z3`,
    media: 'download',
    mediaRef: JSON.stringify({ ltiCmid: room.cmid, topic: r.topic }),
    mediaMime: 'audio/mp4',
  };
}

const normName = (t: string) =>
  t
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** "viernes, 25 de septiembre de 2026, 10:34" → ISO (hora de Madrid, la del equipo). */
export function parseSpanishDate(s: string): string | null {
  const m = normName(s).match(/(\d{1,2}) de ([a-z]+) de (\d{4})(?:,? (\d{1,2}):(\d{2}))?/);
  if (!m) return null;
  const month = MONTHS.indexOf(m[2]!);
  if (month < 0) return null;
  const d = new Date(Number(m[3]), month, Number(m[1]), Number(m[4] ?? 0), Number(m[5] ?? 0));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
