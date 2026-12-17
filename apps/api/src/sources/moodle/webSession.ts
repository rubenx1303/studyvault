import fs from 'node:fs';
import type { BrowserContext, Page } from 'playwright-core';
import { SourceAuthError, type ProgressFn } from '../types';

/**
 * Sesión de navegador LOCAL para campus Moodle que no permiten la API móvil a los alumnos.
 *
 * - Perfil persistente de Edge en data/browser-profile/<fuente> (fuera de Git, se borra con logout()).
 *   Las cookies las cifra el propio navegador con DPAPI.
 * - El login lo haces TÚ en una ventana visible (Office 365 + MFA). Después, si Microsoft recuerda tu
 *   sesión, el reinicio de sesión en Moodle es automático vía el botón "Office 365" (SSO estándar).
 * - Solo lectura: llamadas AJAX que usa la propia web de Moodle (lista blanca) y descargas GET.
 */
export class MoodleWebSession {
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private lastCall = 0;

  /** Funciones AJAX de Moodle permitidas (todas de lectura; comprobadas en CESUR el 24/10/2026). */
  static readonly AJAX_ALLOWED = new Set([
    'core_course_get_enrolled_courses_by_timeline_classification',
    'core_courseformat_get_state',
    'core_calendar_get_action_events_by_course',
    'core_calendar_get_action_events_by_timesort',
    'core_message_get_conversations',
    'core_message_get_conversation_messages',
    // Foros de avisos del profesorado (Moodle estándar): solo lectura.
    'core_course_get_course_module',
    'mod_forum_get_forum_discussions',
  ]);

  constructor(
    readonly baseUrl: string,
    private readonly profileDir: string,
    private readonly channel: 'msedge' | 'chrome' | 'chromium',
  ) {}

  hasProfile(): boolean {
    return fs.existsSync(this.profileDir);
  }

  private async open(headless: boolean): Promise<Page> {
    if (this.page && !this.page.isClosed()) return this.page;
    const { chromium } = await import('playwright-core');
    this.context = await chromium.launchPersistentContext(this.profileDir, {
      channel: this.channel === 'chromium' ? undefined : this.channel,
      headless,
      viewport: headless ? { width: 1280, height: 900 } : null,
      locale: 'es-ES',
      args: ['--no-first-run', '--no-default-browser-check'],
    });
    this.context.on('close', () => {
      this.context = null;
      this.page = null;
    });
    this.page = this.context.pages()[0] ?? (await this.context.newPage());
    return this.page;
  }

  /** Cierra el navegador tras 10 min sin uso (la sesión de Moodle sigue viva en el servidor un tiempo). */
  private touch() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => void this.close(), 10 * 60_000);
  }

  async close() {
    await this.context?.close().catch(() => {});
    this.context = null;
    this.page = null;
  }

  private async isLoggedIn(page: Page): Promise<boolean> {
    const url = new URL(page.url());
    if (url.origin !== new URL(this.baseUrl).origin || /\/login\//.test(url.pathname)) return false;
    return (await page.locator('body.notloggedin').count()) === 0 && (await page.locator('body').count()) > 0;
  }

  /**
   * Garantiza sesión. Sin interacción: intenta el SSO de Office 365 (silencioso si Microsoft te recuerda).
   * Con interacción: abre una ventana visible y espera a que inicies sesión tú.
   */
  async ensureSession(opts: {
    interactive: boolean;
    onProgress?: ProgressFn;
    timeoutMs?: number;
  }): Promise<Page> {
    const log = opts.onProgress ?? (() => {});
    if (opts.interactive && this.page && this.context) await this.close(); // pasar a ventana visible
    const page = await this.open(!opts.interactive);
    this.touch();
    await page.goto(`${this.baseUrl}/my/`, { waitUntil: 'domcontentloaded' });
    if (await this.isLoggedIn(page)) return page;

    // Intento de SSO automático con el proveedor de identidad (Office 365).
    log('Renovando la sesión del campus (inicio de sesión único)…');
    await page.goto(`${this.baseUrl}/login/index.php`, { waitUntil: 'domcontentloaded' });
    const sso = page.locator('a[href*="/auth/oauth2/login.php"]').first();
    if (await sso.count()) {
      await sso.click().catch(() => {});
      await page.waitForLoadState('domcontentloaded').catch(() => {});
      await page.waitForTimeout(4000);
      if (await this.isLoggedIn(page)) return page;
    }
    if (!opts.interactive) {
      await this.close();
      throw new SourceAuthError(
        'La sesión del campus ha caducado: inicia sesión de nuevo en StudyVault (Fuentes → Iniciar sesión).',
      );
    }

    log('Completa el inicio de sesión en la ventana del navegador (Office 365 / MFA)…');
    const deadline = Date.now() + (opts.timeoutMs ?? 15 * 60_000);
    while (Date.now() < deadline) {
      await page.waitForTimeout(2000);
      if (page.isClosed()) throw new Error('Se cerró la ventana antes de completar el inicio de sesión');
      if (await this.isLoggedIn(page).catch(() => false)) {
        log('Sesión iniciada. StudyVault usará esta sesión local en modo solo lectura.');
        return page;
      }
    }
    throw new Error('Tiempo de espera agotado para el inicio de sesión');
  }

  private async throttle() {
    const wait = this.lastCall + 300 - Date.now(); // cortesía con el servidor del campus
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.lastCall = Date.now();
  }

  /** Llamada AJAX de Moodle (la misma que hace su web) dentro de la página autenticada. "$USERID" = tu id de usuario. */
  async ajax<T>(methodname: string, args: Record<string, unknown>): Promise<T> {
    if (!MoodleWebSession.AJAX_ALLOWED.has(methodname))
      throw new Error(`Función no permitida: ${methodname}`);
    const page = await this.ensureSession({ interactive: false });
    await this.throttle();
    this.touch();
    const res = (await page.evaluate(
      `(async () => {
        const r = await fetch('/lib/ajax/service.php?sesskey=' + M.cfg.sesskey + '&info=' + ${JSON.stringify(methodname)}, {
          method: 'POST', body: JSON.stringify([{ index: 0, methodname: ${JSON.stringify(methodname)}, args: ${JSON.stringify(args).replaceAll('"$USERID"', 'M.cfg.userId')} }])
        });
        return (await r.json())[0];
      })()`,
    )) as { error?: boolean; data?: T; exception?: { errorcode?: string; message?: string } };
    if (res.error) {
      if (res.exception?.errorcode === 'servicerequireslogin')
        throw new SourceAuthError('Sesión del campus caducada');
      throw new Error(
        `${methodname}: ${res.exception?.errorcode ?? ''} ${res.exception?.message ?? ''}`.trim(),
      );
    }
    return res.data as T;
  }

  /**
   * Analiza una página del campus con el DOMParser del propio navegador y devuelve lo que extraiga `extractor`
   * (código JS que recibe `doc` y devuelve datos serializables).
   */
  async parsePage<T>(path: string, extractor: string): Promise<T> {
    const page = await this.ensureSession({ interactive: false });
    await this.throttle();
    this.touch();
    return (await page.evaluate(
      `(async () => {
        const res = await fetch(${JSON.stringify(path)}, { credentials: 'same-origin' });
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const finalUrl = res.url;
        return (${extractor})(doc, finalUrl);
      })()`,
    )) as T;
  }

  /** Descarga con las cookies de la sesión (campus o SharePoint de tu cuenta). Rechaza si devuelve una página HTML. */
  async download(
    url: string,
    expectHtml = false,
  ): Promise<{ body: Buffer; mime: string | null; finalUrl: string }> {
    await this.ensureSession({ interactive: false });
    await this.throttle();
    this.touch();
    const ctx = this.context!;
    const isSharePoint =
      /\/:[a-z]:\//i.test(new URL(url).pathname) || /sharepoint\.com$/i.test(new URL(url).hostname);
    const target = isSharePoint ? `${url}${url.includes('?') ? '&' : '?'}download=1` : url;
    let res = await ctx.request.get(target, { maxRedirects: 10, timeout: 180_000 });
    let mime = res.headers()['content-type'] ?? null;
    if (isSharePoint && (!res.ok() || mime?.includes('text/html'))) {
      // SharePoint exige completar el SSO de Microsoft en el navegador (formularios con JavaScript). Abrimos el
      // enlace como lo harías tú: el navegador sigue las redirecciones y SharePoint sirve el PDF, que capturamos
      // como descarga o como respuesta. Si el propietario bloqueó la descarga, no llega ningún PDF y se informa.
      const p = await ctx.newPage();
      try {
        const pdf = new Promise<Buffer | null>((resolve) => {
          const timer = setTimeout(() => resolve(null), 90_000);
          p.on('download', async (dl) => {
            const file = await dl.path().catch(() => null);
            clearTimeout(timer);
            resolve(file ? fs.readFileSync(file) : null);
          });
          p.on('response', async (r) => {
            const ct = r.headers()['content-type'] ?? '';
            if (/application\/(pdf|octet-stream|vnd\.openxmlformats)/.test(ct) && r.ok()) {
              // El cuerpo de una respuesta de navegación no es legible, pero ya tenemos las cookies de SharePoint:
              // pedimos esa URL final del fichero con la misma sesión.
              const file = await ctx.request.get(r.url(), { timeout: 180_000 }).catch(() => null);
              const body = file && file.ok() ? await file.body().catch(() => null) : null;
              if (
                body &&
                body.length > 1000 &&
                !(file!.headers()['content-type'] ?? '').includes('text/html')
              ) {
                clearTimeout(timer);
                resolve(body);
              }
            }
          });
        });
        await p.goto(url, { waitUntil: 'commit', timeout: 90_000 }).catch(() => {});
        const body = await pdf;
        if (body) return { body, mime: 'application/pdf', finalUrl: p.url() };
      } finally {
        await p.close().catch(() => {});
      }
      res = await ctx.request.get(target, { maxRedirects: 10, timeout: 180_000 });
      mime = res.headers()['content-type'] ?? null;
    }
    if (!res.ok()) throw new Error(`Descarga fallida (HTTP ${res.status()})`);
    if (!expectHtml && mime?.includes('text/html'))
      throw new Error(
        'La descarga devolvió una página web (sesión caducada o descarga no permitida por el origen)',
      );
    return { body: await res.body(), mime, finalUrl: res.url() };
  }

  /** Cabeceras de un recurso (para la huella de cambios sin descargar). */
  async head(url: string): Promise<{
    etag: string | null;
    lastModified: string | null;
    length: string | null;
    finalUrl: string;
  } | null> {
    await this.ensureSession({ interactive: false });
    await this.throttle();
    const res = await this.context!.request.fetch(url, {
      method: 'HEAD',
      maxRedirects: 10,
      timeout: 60_000,
    }).catch(() => null);
    if (!res || !res.ok()) return null;
    const h = res.headers();
    return {
      etag: h.etag ?? null,
      lastModified: h['last-modified'] ?? null,
      length: h['content-length'] ?? null,
      finalUrl: res.url(),
    };
  }

  /**
   * Obtiene una grabación de Zoom concedida al alumno: abre su ficha en el LTI del campus, lee el código de acceso
   * que el propio campus muestra al alumno, abre el reproductor y:
   *   1) si Zoom ofrece transcripción, devuelve el VTT (preferido: rápido y con marcas de tiempo);
   *   2) si no, y se pide, descarga el audio con el botón «Descargar» del reproductor (solo si el profesor lo permite).
   * Nunca captura el stream: si no hay transcripción ni descarga, devuelve null.
   */
  async zoomFetch(
    ltiCmid: string,
    topic: string,
    opts: { downloadTo?: string; passcode?: string } = {},
  ): Promise<{ vtt: string | null; audioPath: string | null }> {
    await this.ensureSession({ interactive: false });
    this.touch();
    const ctx = this.context!;
    const page = await ctx.newPage();
    const opened: Page[] = [];
    try {
      await page.goto(`${this.baseUrl}/mod/lti/launch.php?id=${ltiCmid}`, { waitUntil: 'domcontentloaded' });
      await page.waitForURL(/applications\.zoom\.us/, { timeout: 45_000 });
      await page
        .getByRole('tab', { name: /Cloud Recordings|Grabaciones en la nube/i })
        .click({ timeout: 30_000 });
      await page.waitForTimeout(2500);
      await page.getByRole('button', { name: topic }).first().click({ timeout: 15_000 });
      await page.waitForTimeout(2500);

      // Preferimos la tarjeta «Audio only» (más ligera); si no existe, la de vídeo. Lo clicable es el icono de play.
      const audioCard = page.locator('.lti-recording-item-main-figure', {
        hasText: /Audio only|Solo audio/i,
      });
      const target = (await audioCard.count())
        ? audioCard.locator('.lti-recording-item-play-media').first()
        : page.locator('.lti-recording-item-play-media').first();
      // Al pulsar reproducir, el campus pide a su API el código de la grabación y se lo muestra al alumno bajo
      // cada fichero («Passcode»). Lo tomamos de esa respuesta; si no llega, del propio texto (botón del ojo).
      const pwdResponse = page
        .waitForResponse((r) => /\/lti\/rich\/recording\/pwd/.test(r.url()), { timeout: 20_000 })
        .then((r) => r.json())
        .then((j) => findPassword(j))
        .catch(() => null);
      const [player] = await Promise.all([
        ctx.waitForEvent('page', { timeout: 20_000 }),
        target.click({ timeout: 20_000 }),
      ]);
      opened.push(player);
      await player.waitForLoadState('domcontentloaded');

      let passcode = await pwdResponse;
      if (!passcode) {
        await page
          .getByRole('button', { name: /Display Passcode|Mostrar código/i })
          .first()
          .click({ timeout: 5000 })
          .catch(() => {});
        passcode = (await page
          .evaluate(
            `(() => {
              const label = [...document.querySelectorAll('div,span,td')].find((e) => e.children.length === 0 && /^(Passcode|Código de acceso)$/i.test(e.textContent.trim()));
              const v = label && label.nextElementSibling ? label.nextElementSibling.textContent.trim() : '';
              return v && !/^[*•·]+$/.test(v) ? v : null;
            })()`,
          )
          .catch(() => null)) as string | null;
      }

      const isTranscript = (r: { url(): string }) =>
        /\/rec\/play\/vtt/.test(r.url()) && /type=transcript/.test(r.url());
      let vttPromise = player
        .waitForResponse(isTranscript, { timeout: 45_000 })
        .then((r) => r.text())
        .catch(() => null);

      // El formulario del código de acceso se pinta después de cargar la página: esperamos a que aparezca
      // él o el propio reproductor antes de decidir.
      const pass = player.locator('#passcode, input[type="password"]').first();
      const needsCode = await pass
        .waitFor({ state: 'visible', timeout: 15_000 })
        .then(() => true)
        .catch(() => false);
      if (needsCode) {
        // El código lo aporta el alumno (lo ve en el campus) o, si el campus lo incluye en la página, se lee de ahí.
        const code = opts.passcode ?? passcode;
        if (!code) throw new Error('NEEDS_PASSCODE');
        vttPromise = player
          .waitForResponse(isTranscript, { timeout: 45_000 })
          .then((r) => r.text())
          .catch(() => null);
        // El formulario de Zoom no se envía con Enter (action="javascript:;"): hay que pulsar «Ver grabación».
        // Recién pintado a veces ignora el primer envío, así que se reintenta.
        let accepted = false;
        for (let attempt = 0; attempt < 3 && !accepted; attempt++) {
          await player.waitForTimeout(1500);
          if (/\/rec\/play\//.test(new URL(player.url()).pathname)) break;
          await pass.fill(code).catch(() => {});
          const submit = player.locator('#passcode_btn');
          if (await submit.count()) await submit.click({ timeout: 10_000 }).catch(() => {});
          else await player.keyboard.press('Enter');
          // Aceptado → Zoom vuelve del formulario («component-page») al reproductor («/rec/play/»).
          accepted = await player
            .waitForURL((u) => /\/rec\/play\//.test(u.pathname), { timeout: 10_000 })
            .then(() => true)
            .catch(() => false);
        }
        if (!accepted && !/\/rec\/play\//.test(new URL(player.url()).pathname))
          throw new Error('WRONG_PASSCODE');
      }
      const vtt = await vttPromise;
      // Si se pidió el audio (p. ej. la transcripción de Zoom estaba incompleta), se descarga aunque haya VTT.
      if (!opts.downloadTo && vtt && /-->/.test(vtt)) return { vtt, audioPath: null };

      if (opts.downloadTo) {
        const link = player.getByText(/^Descargar|^Download/i).first();
        if (await link.isVisible().catch(() => false)) {
          const [dl] = await Promise.all([
            player.waitForEvent('download', { timeout: 60_000 }),
            link.click(),
          ]);
          await dl.saveAs(opts.downloadTo);
          return { vtt: null, audioPath: opts.downloadTo };
        }
      }
      return { vtt: null, audioPath: null };
    } finally {
      for (const p of opened) await p.close().catch(() => {});
      await page.close().catch(() => {});
    }
  }

  /**
   * Lista las grabaciones en la nube de una actividad Zoom LTI (solo lectura): abre el lanzamiento LTI en una
   * pestaña propia, va a «Cloud Recordings» y lee la tabla y la ficha de cada grabación (inicio, fin, ficheros).
   * No introduce códigos de acceso ni reproduce nada.
   */
  async zoomRecordings(ltiCmid: string): Promise<ZoomRecording[]> {
    await this.ensureSession({ interactive: false });
    this.touch();
    const page = await this.context!.newPage();
    try {
      await page.goto(`${this.baseUrl}/mod/lti/launch.php?id=${ltiCmid}`, { waitUntil: 'domcontentloaded' });
      await page.waitForURL(/applications\.zoom\.us/, { timeout: 45_000 });
      await page
        .getByRole('tab', { name: /Cloud Recordings|Grabaciones en la nube/i })
        .click({ timeout: 30_000 });
      await page.waitForTimeout(2500);
      const rows = await page.$$eval('table tbody tr', (trs) =>
        trs.map((tr) =>
          Array.from(tr.querySelectorAll('td')).map((td) =>
            (td as unknown as { innerText: string }).innerText.trim(),
          ),
        ),
      );
      // La tabla de grabaciones tiene 3 columnas: tema, ID de reunión, fecha de inicio.
      const recs = rows.filter((r) => r.length === 3 && /\d{3} \d{3,4} \d{3,4}/.test(r[1] ?? ''));
      const out: ZoomRecording[] = [];
      for (const [topic, meetingId, start] of recs.slice(0, 40)) {
        const item: ZoomRecording = { topic: topic!, meetingId: meetingId!, start: start!, files: [] };
        try {
          await page.getByRole('button', { name: topic! }).first().click({ timeout: 10_000 });
          await page.waitForTimeout(2000);
          const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
          for (const m of text.matchAll(
            /(Recording|Audio only|Grabación|Solo audio)[-\w]*\s*\(([\d.,]+\s*[KMG]B)\)\s*from\s*([\d-]+ [\d:]+)\s*to\s*([\d-]+ [\d:]+)/gi,
          )) {
            item.files.push({
              kind: /audio/i.test(m[1]!) ? 'audio' : 'video',
              size: m[2]!,
              from: m[3]!,
              to: m[4]!,
            });
          }
          await page
            .getByText(/Course Recordings|Grabaciones del curso/i)
            .first()
            .click({ timeout: 10_000 });
          await page.waitForTimeout(1500);
        } catch {
          /* sin ficha: nos quedamos con los datos de la tabla */
        }
        out.push(item);
      }
      return out;
    } finally {
      await page.close().catch(() => {});
    }
  }

  /**
   * Sube un fichero pequeño a una carpeta de TU OneDrive de CESUR (SharePoint) usando la sesión de Microsoft del
   * perfil local. Se usa solo para la bandeja de avisos de Power Automate; nunca escribe en el campus.
   * `folderUrl`: https://<tenant>-my.sharepoint.com/personal/<usuario>/Documents/StudyVault/Avisos
   */
  async uploadToOneDrive(folderUrl: string, filename: string, content: string | Buffer): Promise<void> {
    await this.ensureSession({ interactive: false });
    this.touch();
    const u = new URL(folderUrl);
    const site = `${u.origin}${u.pathname.split('/').slice(0, 3).join('/')}`; // /personal/<usuario>
    const page = await this.context!.newPage();
    try {
      // Visitar el sitio completa el SSO de Microsoft (cookies de SharePoint) con la cuenta ya iniciada.
      await page.goto(`${site}/_layouts/15/onedrive.aspx`, {
        waitUntil: 'domcontentloaded',
        timeout: 90_000,
      });
      await page.waitForURL((url) => url.origin === u.origin, { timeout: 90_000 });
      const status = await page.evaluate(
        `(async () => {
          const digest = (await (await fetch(${JSON.stringify(site)} + '/_api/contextinfo', { method: 'POST', headers: { Accept: 'application/json;odata=nometadata' } })).json()).FormDigestValue;
          const folder = ${JSON.stringify(decodeURIComponent(u.pathname))};
          const q = (s) => encodeURIComponent(s.replace(/'/g, "''"));
          const headers = { 'X-RequestDigest': digest, Accept: 'application/json;odata=nometadata' };
          const bytes = Uint8Array.from(atob(${JSON.stringify(Buffer.from(content).toString('base64'))}), (c) => c.charCodeAt(0));
          const put = () => fetch(${JSON.stringify(site)} + "/_api/web/GetFolderByServerRelativePath(decodedurl='" + q(folder) + "')/Files/AddUsingPath(decodedurl='" + q(${JSON.stringify(filename)}) + "',overwrite=true)", {
            method: 'POST', headers: { ...headers, 'Content-Type': 'application/octet-stream' }, body: bytes,
          });
          let r = await put();
          if (r.status === 404) {
            // Carpeta inexistente (primera vez): se crea y se reintenta.
            await fetch(${JSON.stringify(site)} + "/_api/web/Folders/AddUsingPath(decodedurl='" + q(folder) + "')", { method: 'POST', headers });
            r = await put();
          }
          return r.status;
        })()`,
      );
      if (Number(status) >= 300) throw new Error(`OneDrive respondió HTTP ${status}`);
    } finally {
      await page.close().catch(() => {});
    }
  }

  /** Convierte HTML en PDF con el navegador de la sesión (sin red: solo el HTML dado). */
  async htmlToPdf(html: string): Promise<Buffer> {
    await this.open(true);
    this.touch();
    const page = await this.context!.newPage();
    try {
      await page.setContent(html, { waitUntil: 'load' });
      return await page.pdf({
        format: 'A4',
        printBackground: true,
        margin: { top: '16mm', bottom: '16mm', left: '14mm', right: '14mm' },
      });
    } finally {
      await page.close().catch(() => {});
    }
  }

  /**
   * Inicia sesión (una vez) en el Zoom de la institución con el SSO de Microsoft, en una ventana visible.
   * Con esa sesión, Zoom muestra al alumno sus grabaciones y transcripciones igual que en su navegador.
   */
  async zoomLogin(zoomBase: string, onProgress?: ProgressFn): Promise<void> {
    await this.close();
    const page = await this.open(false);
    await page.bringToFront().catch(() => {});
    await page.goto(`${zoomBase}/signin`, { waitUntil: 'domcontentloaded' }).catch(() => {});
    onProgress?.('Elige tu cuenta del centro en la ventana de Zoom (inicio de sesión de Microsoft)…');
    const deadline = Date.now() + 15 * 60_000;
    while (Date.now() < deadline) {
      await page.waitForTimeout(2000);
      if (page.isClosed()) throw new Error('Se cerró la ventana de Zoom');
      const u = new URL(page.url());
      if (u.hostname.endsWith('zoom.us') && !/signin|login|saml|sso/i.test(u.pathname)) {
        onProgress?.('Sesión de Zoom iniciada.');
        await this.close();
        return;
      }
    }
    throw new Error('Tiempo de espera agotado para el inicio de sesión de Zoom');
  }

  async logout() {
    await this.close();
    fs.rmSync(this.profileDir, { recursive: true, force: true });
  }
}

/** Busca el campo `password` en la respuesta JSON del LTI de Zoom (la estructura exacta puede variar). */
function findPassword(j: unknown, depth = 0): string | null {
  if (!j || typeof j !== 'object' || depth > 4) return null;
  for (const [k, v] of Object.entries(j as Record<string, unknown>)) {
    if (/^(password|passcode|pwd)$/i.test(k) && typeof v === 'string' && v.trim()) return v.trim();
    const inner = findPassword(v, depth + 1);
    if (inner) return inner;
  }
  return null;
}

export interface ZoomRecording {
  topic: string;
  meetingId: string;
  start: string; // tal como lo muestra Zoom, p. ej. "Sep 30, 2026 7:03 PM"
  files: { kind: 'audio' | 'video'; size: string; from: string; to: string }[];
}
