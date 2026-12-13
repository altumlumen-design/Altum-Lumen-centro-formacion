(function () {
  'use strict';

  const TZ = 'America/Lima';
  const COURSE_RECHECK_MS = 5 * 60 * 1000;
  const MATERIAL_MAX_BYTES = 15 * 1024 * 1024;
  const MATERIAL_READY_MS = 5 * 60 * 1000;
  const MATERIAL_READY_LIMIT = 3;
  const preparedMaterials = new Set();
  const courseCountdownTimers = [];
  let materialFeedbackId = 0;
  let materialPageHidden = false;
  let courseCheck = null;
  let courseCheckVersion = 0;
  let courseVerifiedAt = 0;
  const dateFormats = new Map();
  const desktopIndex = window.matchMedia?.('(min-width: 960px)');
  let updateCourseAnchor = null;

  desktopIndex?.addEventListener?.('change', event => {
    const index = document.querySelector('[data-course-index]');
    if (index) index.open = event.matches;
  });
  window.addEventListener('hashchange', () => updateCourseAnchor?.());

  window.addEventListener('pagehide', event => {
    materialPageHidden = true;
    clearPreparedMaterials();
    if (event.persisted) {
      courseCheckVersion += 1;
      courseCheck = null;
      document.getElementById('dynamicCourse').hidden = true;
    }
  });
  window.addEventListener('pageshow', event => {
    materialPageHidden = false;
    if (event.persisted) checkDynamicCourse();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && courseVerifiedAt && Date.now() - courseVerifiedAt >= COURSE_RECHECK_MS) {
      checkDynamicCourse();
    }
  });

  function esc(value) {
    return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }

  function safeUrl(value) {
    const text = String(value || '').trim();
    return /^https:\/\/[^\s]+$/i.test(text) ? text : '';
  }

  function safeZoomUrl(value) {
    const text = safeUrl(value);
    if (!text) return '';
    try {
      const host = new URL(text).hostname.toLowerCase();
      return host === 'zoom.us' || host.endsWith('.zoom.us') ? text : '';
    } catch (_error) { return ''; }
  }

  function asDate(value) {
    if (!value) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function dateFormatter(key, locale, options) {
    if (!dateFormats.has(key)) dateFormats.set(key, new Intl.DateTimeFormat(locale, { ...options, timeZone: TZ }));
    return dateFormats.get(key);
  }

  function dateParts(date) {
    const parts = dateFormatter('parts', 'en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(date).reduce((o, p) => (o[p.type] = p.value, o), {});
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  function formatDate(value, withTime) {
    const date = asDate(value);
    if (!date) return value ? String(value) : '';
    const formatter = withTime
      ? dateFormatter('full', 'es-PE', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })
      : dateFormatter('calendar', 'es-PE', { day: 'numeric', month: 'long', year: 'numeric' });
    return formatter.format(date);
  }

  function formatShortDate(value) {
    const date = asDate(value);
    if (!date) return '';
    return dateFormatter('short', 'es-PE', { weekday: 'short', day: 'numeric', month: 'short' }).format(date);
  }

  function formatTime(value) {
    const date = asDate(value);
    if (!date) return '';
    return dateFormatter('time', 'es-PE', { hour: 'numeric', minute: '2-digit' }).format(date);
  }

  function money(value) {
    const n = Number(value || 0);
    return `S/ ${Number.isFinite(n) ? n.toFixed(2) : '0.00'}`;
  }

  function courseCacheKey(courseId, session) {
    const who = String(session?.studentCode || session?.dni || session?.role || 'guest').replace(/[^a-z0-9_-]/gi, '');
    return `altum_aula_course_cache_v32_${who}_${String(courseId || '')}`;
  }

  function clearLegacyCourseCache(courseId, session) {
    try { window.sessionStorage.removeItem(courseCacheKey(courseId, session)); } catch (_error) {}
  }

  function zoomMark() {
    return `<span class="zoom-mark" aria-hidden="true"><svg viewBox="0 0 24 24" role="img"><rect x="3" y="6" width="12" height="12" rx="3"></rect><path d="M15 10.1 20.2 7.5c.4-.2.8.1.8.6v7.8c0 .5-.4.8-.8.6L15 13.9z"></path></svg></span>`;
  }

  // Un único enlace de Zoom por curso. Primero usa SIRA; para cursos históricos
  // todavía no normalizados aprovecha el enlace del catálogo estático existente.
  function courseZoomUrl(course, sessions) {
    const direct = safeZoomUrl(course?.zoomUrl);
    if (direct) return direct;
    const inherited = (sessions || []).map(session => safeZoomUrl(session?.zoomUrl)).find(Boolean);
    if (inherited) return inherited;
    const courseId = String(course?.id || '');
    const legacy = (Array.isArray(window.ALTUM_COURSES) ? window.ALTUM_COURSES : []).find(item => String(item?.id || '') === courseId);
    return safeZoomUrl(legacy?.schedule?.liveUrl);
  }

  function zoomResourceBlock(url) {
    const href = safeZoomUrl(url);
    if (!href) return '';
    return `<div class="session-resource-state is-done is-zoom">
      <div class="session-resource-copy">${zoomMark()}<div><small>Clase en vivo</small><strong>Zoom disponible</strong></div></div>
      <a class="class-resource is-live" href="${esc(href)}" target="_blank" rel="noopener">Unirse</a>
    </div>`;
  }

  function resourceBlock(url, label, kind, icon) {
    const href = safeUrl(url), done = Boolean(href);
    return `<div class="session-resource-state ${done ? 'is-done' : 'is-pending'}">
      <div class="session-resource-copy"><span>${esc(icon || '•')}</span><div><small>${esc(label)}</small><strong>${done ? 'Disponible ✓' : 'Pendiente'}</strong></div></div>
      ${done ? `<a class="class-resource ${esc(kind || '')}" href="${esc(href)}" target="_blank" rel="noopener">Abrir</a>` : ''}
    </div>`;
  }

  function driveFileId(value) {
    const href = safeUrl(value);
    if (!href) return '';
    try {
      if (!['drive.google.com', 'drive.usercontent.google.com'].includes(new URL(href).hostname.toLowerCase())) return '';
    } catch (_error) { return ''; }
    const patterns = [/\/file\/d\/([A-Za-z0-9_-]+)/i, /[?&]id=([A-Za-z0-9_-]+)/i, /\/d\/([A-Za-z0-9_-]+)/i];
    for (const pattern of patterns) {
      const match = href.match(pattern);
      if (match) return match[1];
    }
    return '';
  }

  function materialResourceBlock(courseId, session) {
    const state = String(session?.materialState || '').trim().toUpperCase();
    const note = String(session?.materialNote || '').trim();
    if (state === 'NO_CORRESPONDE') {
      return `<div class="session-resource-state is-pending" style="border-style:solid">
        <div class="session-resource-copy"><span>▣</span><div><small>Material</small><strong>No corresponde</strong>${note ? `<small style="margin-top:4px;max-width:460px;white-space:normal;line-height:1.35;text-transform:none;letter-spacing:0">${esc(note)}</small>` : ''}</div></div>
      </div>`;
    }
    const href = safeUrl(session?.materialUrl);
    const managed = Boolean(driveFileId(href) || String(session?.materialFileId || '').trim()
      || (session?.materialDelivery === 'SIRA' && state === 'DISPONIBLE'));
    const done = Boolean(href || managed);
    const name = String(session?.materialName || `material-sesion-${session?.number || ''}.pdf`);
    return `<div class="session-resource-state ${done ? 'is-done' : 'is-pending'}">
      <div class="session-resource-copy"><span>▣</span><div><small>Material</small><strong>${done ? 'Disponible ✓' : 'Pendiente'}</strong></div></div>
      ${managed ? `<div class="material-download-actions"><button class="class-resource is-material" type="button" data-material-action="download" data-material-resource="MAIN" data-course="${esc(courseId)}" data-session="${esc(session?.number || '')}" data-revision="${esc(session?.materialRevision || '')}" data-name="${esc(name)}" aria-label="Descargar material: ${esc(name)}">Descargar</button></div>`
        : done ? `<a class="class-resource is-material" href="${esc(href)}" target="_blank" rel="noopener">Abrir</a>` : ''}
    </div>`;
  }

  function additionalMaterialResourceBlocks(courseId, session) {
    const items = Array.isArray(session?.additionalMaterials) ? session.additionalMaterials : [];
    const row = (item) => {
      const isReading = String(item?.kind || '').trim().toUpperCase() === 'LECTURA_OBLIGATORIA';
      const typeLabel = isReading ? 'Lectura obligatoria' : 'Material anexo';
      const title = String(item?.title || item?.name || typeLabel).trim();
      const filename = String(item?.name || '').trim();
      return `<div class="session-additional-row ${isReading ? 'is-required-reading' : 'is-annex'}">
        <div class="session-additional-mark">${isReading ? 'L' : 'A'}</div>
        <div class="session-additional-copy"><small>${esc(typeLabel)}</small><strong>${esc(title)}</strong>${filename ? `<span>${esc(filename)}</span>` : ''}</div>
        <div class="session-additional-actions"><button class="class-resource is-material" type="button" aria-label="Descargar: ${esc(title)}" data-additional-action="download" data-course="${esc(courseId)}" data-session="${esc(session?.number || '')}" data-slot="${esc(item?.slot || '')}" data-revision="${esc(item?.revision || '')}" data-name="${esc(filename || title)}">Descargar</button></div>
      </div>`;
    };
    if (!items.length) return '';
    if (items.length <= 2) return items.map(row).join('');
    const names = items.map(item => String(item?.name || item?.title || 'Archivo').trim()).filter(Boolean).join(' · ');
    return `<details class="session-additional-disclosure"><summary><span>Ver anexos</span><strong>${items.length} ${items.length === 1 ? 'archivo' : 'archivos'}</strong><small>${esc(names)}</small></summary><div class="session-additional-list">${items.map(row).join('')}</div></details>`;
  }

  function scheduleState(session, now, todayKey, nextId) {
    const start = asDate(session.start), end = asDate(session.end) || start;
    if (!start) return safeUrl(session?.recordingUrl) || safeUrl(session?.materialUrl) || (Array.isArray(session?.additionalMaterials) && session.additionalMaterials.length) ? { key: 'done', label: 'Sesión realizada' } : { key: 'scheduled', label: 'Programada' };
    const key = dateParts(start);
    if (key === todayKey) return { key: 'today', label: 'Hoy' };
    if (end && end.getTime() < now.getTime()) return { key: 'done', label: 'Sesión realizada' };
    if (nextId && session.id === nextId) return { key: 'next', label: 'Próxima' };
    return { key: 'scheduled', label: 'Programada' };
  }

  function copyButton() {
    return '<button class="copy-link-btn" type="button" data-copy-zoom aria-label="Copiar el mismo enlace de Zoom del botón anterior">Copiar enlace</button>';
  }

  function isEvaluationOnlySession(session) {
    const semantic = String(session?.title || '').toLocaleLowerCase('es-PE');
    const looksLikeEvaluation = /examen|evaluaci[oó]n/.test(semantic);
    const hasClassResource = Boolean(safeUrl(session?.recordingUrl) || safeUrl(session?.materialUrl) || (Array.isArray(session?.additionalMaterials) && session.additionalMaterials.length) || session?.start);
    return looksLikeEvaluation && !hasClassResource;
  }

  function collectEvaluations(course, sessions) {
    const out = [], seen = new Set();
    (Array.isArray(course?.evaluations) ? course.evaluations : []).forEach(item => {
      if (!item) return;
      const key = String(item.url || item.id || '');
      if (key && seen.has(key)) return;
      if (key) seen.add(key);
      out.push(item);
    });
    (sessions || []).forEach(session => {
      const url = safeUrl(session?.evaluationUrl);
      if (!url || seen.has(url)) return;
      seen.add(url);
      const semantic = String(session?.title || '').toLocaleLowerCase('es-PE');
      const moduleMatch = semantic.match(/m[oó]dulo\s*(\d+)/i);
      const moduleNumber = moduleMatch ? Number(moduleMatch[1]) : 0;
      out.push({
        id: `legacy-${session.id || session.number || out.length}`,
        title: /examen|evaluaci[oó]n/.test(semantic) ? (session.title || 'Evaluación') : (moduleNumber ? `Evaluación · Módulo ${moduleNumber}` : `Evaluación · Sesión ${session.number || ''}`),
        description: 'Evaluación académica del curso.',
        type: moduleNumber ? 'MODULO' : 'LEGACY', moduleNumber, published: true, accepting: true, available: true, url
      });
    });
    return out.sort((a, b) => Number(a.moduleNumber || 999) - Number(b.moduleNumber || 999));
  }

  function countdownLabel(startValue, endValue, now) {
    const start = asDate(startValue), end = asDate(endValue);
    if (!start) return '';
    const diff = start.getTime() - now.getTime();
    if (diff <= 0 && (!end || now.getTime() <= end.getTime())) return 'La clase está en curso';
    if (end && now.getTime() > end.getTime()) return 'La sesión de hoy ya finalizó';
    const mins = Math.max(0, Math.ceil(diff / 60000));
    if (mins < 60) return `Faltan ${mins} min`;
    if (mins < 24 * 60) { const h = Math.floor(mins / 60), m = mins % 60; return `Faltan ${h} h${m ? ` ${m} min` : ''}`; }
    const days = Math.ceil(mins / 1440); return `Faltan ${days} día${days === 1 ? '' : 's'}`;
  }

  function liveClassCard(course, sessions, now, todayKey) {
    const dated = sessions.filter(s => asDate(s.start));
    const today = dated.find(s => dateParts(asDate(s.start)) === todayKey);
    const upcoming = dated.filter(s => asDate(s.start).getTime() >= now.getTime()).sort((a, b) => asDate(a.start) - asDate(b.start))[0];
    const focus = today || upcoming || null;
    const zoomUrl = courseZoomUrl(course, sessions);
    // El enlace Zoom es único por curso, pero solo debe exponerse el día de la clase.
    // Un curso ya culminado no mantiene un botón de Zoom permanente en pantalla.
    if (!focus) return '';

    const title = today ? `✓ Hoy tienes clase${focus.number ? ` · Sesión ${esc(focus.number)}` : ''}` : `Próxima clase${focus.number ? ` · Sesión ${esc(focus.number)}` : ''}`;
    const when = `${formatDate(focus.start, true)}${focus.end ? ` – ${formatTime(focus.end)}` : ''}`;
    const count = countdownLabel(focus.start, focus.end, now);

    return `<section id="aula-en-vivo" class="class-live-card ${today ? 'is-today' : ''}">
      <div class="class-live-icon">${today ? '<span class="today-check" aria-hidden="true">✓</span>' : zoomMark()}</div>
      <div class="class-live-copy">
        <span class="eyebrow">${today ? 'Clase de hoy' : 'Siguiente sesión'}</span>
        <h2>${title}</h2>
        <p>${esc(when)}</p>
        <strong class="class-countdown" data-countdown-start="${esc(focus.start || '')}" data-countdown-end="${esc(focus.end || '')}">${esc(count)}</strong>
        ${focus.reprogrammed ? `<span class="reprogrammed-note">↻ Sesión reprogramada${focus.previousStart ? ` · fecha anterior: ${esc(formatDate(focus.previousStart, false))}` : ''}</span>` : ''}
        <div class="live-reminders" role="note" aria-label="Recordatorios para la clase en vivo">
          <span>✓ Recuerda ingresar con tu nombre completo a la sesión.</span>
          <span>✓ Ingresa 5 minutos antes de la hora programada.</span>
        </div>
      </div>
      <div class="class-live-actions">
        ${today
          ? (zoomUrl ? `<a class="class-btn class-btn-primary" data-zoom-join href="${esc(zoomUrl)}" target="_blank" rel="noopener">${zoomMark()}<span>Unirse a la sesión</span></a>${copyButton()}` : '<span class="class-muted-note">El enlace de Zoom del curso aún no ha sido publicado.</span>')
          : '<span class="class-muted-note">El acceso de Zoom se mostrará el día de la sesión.</span>'}
      </div>
    </section>`;
  }

  function whatsappCard(course) {
    const href = safeUrl(course?.whatsappUrl);
    if (!href) return '';
    return `<section class="course-community-card"><div><span class="eyebrow">Comunidad del curso</span><h2>Grupo de WhatsApp</h2><p>Accede al grupo oficial registrado para este curso.</p></div><a class="whatsapp-btn" href="${esc(href)}" target="_blank" rel="noopener">Entrar al grupo de WhatsApp</a></section>`;
  }

  function financeCard(finance) {
    if (!finance) return '';
    if (finance.state === 'MOROSO') {
      return `<div class="student-summary-card is-debt"><small>Estado económico</small><strong>Moroso · ${esc(money(finance.balance))}</strong><span>${esc(finance.message || 'Cobranza cerrada administrativamente.')}</span></div>`;
    }
    if (finance.state === 'PENDIENTE') {
      return `<div class="student-summary-card is-debt"><small>Estado económico</small><strong>Pendiente · ${esc(money(finance.balance))}</strong><span>${esc(finance.message || 'Tienes un saldo pendiente registrado.')}</span></div>`;
    }
    if (finance.state === 'EN_DEUDA_ATENDIDA') {
      return `<div class="student-summary-card is-debt"><small>Estado económico</small><strong>Deuda registrada · ${esc(money(finance.balance))}</strong><span>${esc(finance.message || 'El equipo ya revisó este saldo.')}</span></div>`;
    }
    if (finance.state === 'AL_DIA') {
      return `<div class="student-summary-card is-ok"><small>Estado económico</small><strong>Al día</strong><span>No registra saldo pendiente</span></div>`;
    }
    return `<div class="student-summary-card"><small>Estado económico</small><strong>Sin saldo registrado</strong><span>No hay un saldo pendiente informado</span></div>`;
  }

  const awardIcon = '<svg viewBox="0 0 24 24" width="27" height="27" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3" width="16" height="14" rx="2"/><path d="M8 7h8M8 10h4m2 6-1 5 3-1 3 1-1-5"/><circle cx="16" cy="14" r="2.5"/></svg>';
  const downloadIcon = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4"/></svg>';

  function certificateContent(certificate, courseId, pending = false) {
    if (pending) return '<p class="certificate-state">Consultando tu certificado…</p>';
    if (certificate?.physicalPickup) {
      return '<p class="certificate-state">Disponible para recojo</p><p>' +
        esc(certificate.message || 'Comunícate con Dirección Académica para coordinar el recojo.') + '</p>';
    }
    if (certificate?.expired) {
      return '<p class="certificate-state">Plazo de descarga finalizado</p><p>' +
        esc(certificate.message || 'Consulta a Dirección Académica para habilitar una nueva descarga.') + '</p>';
    }
    if (!certificate?.available) {
      return '<p class="certificate-state">' + (certificate?.filePending
        ? 'La emisión ya está registrada. El PDF está pendiente.' : 'Aún no hay un certificado emitido para esta matrícula.') + '</p>';
    }
    const until = formatDate(certificate.expiresDate, false);
    const note = until ? '<p>Disponible hasta el <strong>' + esc(until) + '</strong>.</p>' : '<p>Tu documento está listo para guardar en PDF.</p>';
    let button;
    if (certificate.delivery === 'SIRA' && certificate.certificateId) {
      button = '<button type="button" class="certificate-download" data-certificate-action data-material-resource="CERTIFICATE" data-course="' +
        esc(courseId) + '" data-certificate-id="' + esc(certificate.certificateId) + '">' + downloadIcon +
        '<span data-download-label>Descargar aquí</span><span class="certificate-format" aria-hidden="true">PDF</span></button>';
    } else {
      const url = safeUrl(certificate.downloadUrl) || safeUrl(certificate.viewUrl);
      if (!url) return '<p class="certificate-state">El PDF está pendiente de publicación.</p>';
      button = '<a class="certificate-download" href="' + esc(url) + '" target="_blank" rel="noopener">' +
        downloadIcon + '<span>Descargar aquí</span><span class="certificate-format" aria-hidden="true">PDF</span></a>';
    }
    return note + '<div class="certificate-actions material-download-actions">' + button + '</div>';
  }

  function certificatePanel(course) {
    if (!(course.participant?.role === 'student' || course.servicesPending || course.certificate)) return '';
    return '<section id="aula-certificado" class="certificate-panel certificate-card" tabindex="-1" aria-labelledby="certificate-title">' +
      '<div class="certificate-icon">' + awardIcon + '</div><div class="certificate-body"><h2 id="certificate-title">' +
      esc(course.certificate?.title || 'Certificado del curso') + '</h2><div data-certificate-content aria-live="polite">' +
      certificateContent(course.certificate, course.id, course.servicesPending) + '</div></div></section>';
  }

  function renderAgenda(sessions, now, todayKey) {
    const dated = sessions.filter(s => asDate(s.start));
    if (!dated.length) return '<div class="class-empty">El cronograma se administra desde Gestión del curso.</div>';
    const future = dated.filter(s => asDate(s.start).getTime() >= now.getTime()).sort((a, b) => asDate(a.start) - asDate(b.start));
    const nextId = future[0]?.id || '';
    return `<div class="agenda-list">${dated.map(s => {
      const st = scheduleState(s, now, todayKey, nextId), date = formatShortDate(s.start), time = formatTime(s.start);
      return `<div class="agenda-item ${st.key === 'today' ? 'is-today' : ''}">
        <div class="agenda-dot"></div>
        <div class="agenda-date"><strong>${esc(date)}</strong><span>${esc(time)}${s.end ? ` – ${esc(formatTime(s.end))}` : ''}</span></div>
        <div class="agenda-copy"><strong>Sesión ${esc(s.number || '')}</strong><span>${esc(s.title || `Sesión ${s.number || ''}`)}</span>${s.reprogrammed ? '<small class="agenda-reprogrammed">↻ Reprogramada</small>' : ''}</div>
        <span class="agenda-status is-${esc(st.key)}">${esc(st.label)}</span>
      </div>`;
    }).join('')}</div>`;
  }

  function renderSessions(course, sessions, now, todayKey) {
    if (!sessions.length) return '<div class="class-empty">Las sesiones de este curso todavía no han sido publicadas.</div>';
    const sharedZoom = courseZoomUrl(course, sessions);
    const future = sessions.filter(s => asDate(s.start) && asDate(s.start).getTime() >= now.getTime()).sort((a, b) => asDate(a.start) - asDate(b.start));
    const nextId = future[0]?.id || '';
    const currentIndex = sessions.findIndex(session => scheduleState(session, now, todayKey, nextId).key === 'today');
    const openIndex = currentIndex >= 0 ? currentIndex : 0;
    return sessions.map((session, index) => {
      const st = scheduleState(session, now, todayKey, nextId);
      const dateLine = session.start ? `${formatDate(session.start, true)}${session.end ? ` – ${formatTime(session.end)}` : ''}` : '';
      const number = session.number || index + 1;
      return `<details id="aula-sesion-${index + 1}" class="class-session-card ${st.key === 'today' ? 'is-today' : ''}"${index === openIndex ? ' open' : ''}>
        <summary class="class-session-top">
          <span class="class-session-number" aria-hidden="true">${esc(String(number).padStart(2, '0'))}</span>
          <span class="class-session-heading">
            <span class="class-session-label">Sesión ${esc(number)}</span>
            <strong>${esc(session.title || `Sesión ${number}`)}</strong>
            ${dateLine ? `<time>${esc(dateLine)}</time>` : ''}
            ${session.reprogrammed ? `<small class="session-reprogrammed">↻ Reprogramada${session.previousStart ? ` · antes: ${esc(formatDate(session.previousStart, false))}` : ''}</small>` : ''}
          </span>
          <span class="agenda-status is-${esc(st.key)}">${esc(st.label)}</span>
        </summary>
        <div class="class-session-actions resource-progress-grid">
          ${st.key === 'today' ? zoomResourceBlock(sharedZoom) : ''}
          ${resourceBlock(session.recordingUrl, 'Grabación / video', 'is-recording', '▶')}
          ${materialResourceBlock(course?.id || course?.courseId || '', session)}
          ${additionalMaterialResourceBlocks(course?.id || course?.courseId || '', session)}
        </div>
      </details>`;
    }).join('');
  }

  function evaluationCountdownLabel(deadlineValue, now) {
    const deadline = asDate(deadlineValue);
    if (!deadline) return '';
    const diff = deadline.getTime() - now.getTime();
    if (diff <= 0) return 'Plazo finalizado';
    const mins = Math.max(1, Math.ceil(diff / 60000));
    if (mins < 60) return `Cierra en ${mins} min`;
    if (mins < 24 * 60) { const h = Math.floor(mins / 60), m = mins % 60; return `Cierra en ${h} h${m ? ` ${m} min` : ''}`; }
    const days = Math.floor(mins / 1440), rem = mins % 1440, hours = Math.floor(rem / 60);
    return `Quedan ${days} día${days === 1 ? '' : 's'}${hours ? ` ${hours} h` : ''}`;
  }

  function renderEvaluations(evaluations) {
    if (!evaluations.length) return '<div class="class-empty">No hay evaluaciones publicadas para este curso.</div>';
    const now = new Date();
    return `<div class="evaluation-list">${evaluations.map((evaluation, index) => {
      const href = safeUrl(evaluation.url), deadline = asDate(evaluation.deadline), expired = evaluation.expired === true || Boolean(deadline && deadline.getTime() <= now.getTime());
      const open = !expired && evaluation.available !== false && evaluation.accepting !== false && (href || evaluation.requiresAttemptCheck);
      const moduleLabel = Number(evaluation.moduleNumber || 0) ? `Módulo ${Number(evaluation.moduleNumber)}` : (evaluation.type === 'FINAL' ? 'Evaluación final' : 'Evaluación');
      const minGrade = Number(evaluation.minGrade || 13), attempts = Number(evaluation.maxAttempts || 3), pdf = safeUrl(evaluation.pdfUrl), countdown = evaluationCountdownLabel(evaluation.deadline, now);
      const count = evaluation.attemptsUsed;
      const verified = evaluation.attemptsVerified === true && Number.isInteger(count) && count >= 0;
      const tracking = evaluation.requiresAttemptCheck && !evaluation.masterAccess;
      const attemptSummary = tracking
        ? `<div class="evaluation-comment"><strong>${verified ? `Intentos registrados: ${esc(count)} de ${esc(attempts)}` : 'Intentos pendientes de verificación'}${!verified && Number.isInteger(count) && count > 0 ? ` · último conteo disponible: ${esc(count)}` : ''}</strong>${(verified || count > 0) && evaluation.attemptMessage ? `<br>${esc(evaluation.attemptMessage)}` : ''}</div>`
        : evaluation.attemptMessage ? `<div class="evaluation-comment">${esc(evaluation.attemptMessage)}</div>` : '';
      return `<article class="evaluation-card ${open ? 'is-open' : 'is-closed'}" data-evaluation-card data-eval-deadline="${esc(evaluation.deadline || '')}">
        <div class="evaluation-icon" aria-hidden="true">${String(index + 1).padStart(2, '0')}</div>
        <div class="evaluation-copy">
          <span class="eyebrow">${esc(moduleLabel)}</span>
          <h3>${esc(evaluation.title || moduleLabel)}</h3>
          <p>${esc(evaluation.description || (open ? 'Evaluación habilitada para participantes matriculados.' : 'La evaluación se encuentra cerrada.'))}</p>
          <div class="evaluation-rules"><span>✓ Nota mínima: <b>${esc(minGrade)}</b></span><span>↻ Hasta <b>${esc(attempts)} intentos</b></span></div>
          ${attemptSummary}
          ${evaluation.comment ? `<div class="evaluation-comment">${esc(evaluation.comment)}</div>` : ''}
          ${evaluation.deadline ? `<div class="evaluation-deadline ${expired ? 'is-expired' : ''}"><span>⏱</span><div><small>Cierre: ${esc(evaluation.deadlineText || formatDate(evaluation.deadline, true))}</small><strong data-eval-countdown>${esc(countdown)}</strong></div></div>` : ''}
          ${Number(evaluation.totalPoints || 0) ? `<small>${esc(evaluation.totalPoints)} punto(s)</small>` : ''}
          ${pdf ? `<a class="evaluation-pdf-link" href="${esc(pdf)}" target="_blank" rel="noopener">Ver PDF de indicaciones</a>` : ''}
        </div>
        <div class="evaluation-action">${open && evaluation.requiresAttemptCheck ? `<button class="class-btn evaluation-btn" data-eval-action data-eval-id="${esc(evaluation.id)}">${evaluation.masterAccess ? "Revisar evaluación · Maestro" : "Resolver evaluación"}</button>` : open ? `<a class="class-btn evaluation-btn" data-eval-action href="${esc(href)}" target="_blank" rel="noopener">Resolver evaluación</a>` : '<span class="evaluation-closed-label" data-eval-action>Bloqueada</span>'}</div>
      </article>`;
    }).join('')}</div>`;
  }

  function bindEvaluationCountdowns(root) {
    const cards = [...root.querySelectorAll('[data-evaluation-card][data-eval-deadline]')].filter(card => card.dataset.evalDeadline);
    if (!cards.length) return;
    const tick = () => {
      const now = new Date();
      cards.forEach(card => {
        const deadline = asDate(card.dataset.evalDeadline), label = card.querySelector('[data-eval-countdown]');
        if (!deadline) return;
        if (label) label.textContent = evaluationCountdownLabel(deadline, now);
        if (deadline.getTime() <= now.getTime()) {
          card.classList.remove('is-open'); card.classList.add('is-closed');
          card.querySelector('.evaluation-deadline')?.classList.add('is-expired');
          const action = card.querySelector('[data-eval-action]');
          if (action && (action.tagName === 'A' || action.tagName === 'BUTTON')) { action.removeAttribute('href'); if (action.tagName === 'BUTTON') action.disabled = true; action.removeAttribute('target'); action.className = 'evaluation-closed-label'; action.textContent = 'Bloqueada'; }
        }
      });
    };
    tick(); courseCountdownTimers.push(window.setInterval(tick, 30000));
  }

  function courseProgressCard(course, sessions, now) {
    const total = Math.max(0, Number(course?.totalSessions || sessions.length || 0));
    if (!total) return '';
    let completed = Math.max(0, Number(course?.completedSessions || 0));
    if (!course?.totalSessions) completed = sessions.filter(s => {
      const end = asDate(s.end) || asDate(s.start);
      return end ? end.getTime() < now.getTime() : Boolean(safeUrl(s.recordingUrl) || safeUrl(s.materialUrl));
    }).length;
    completed = Math.min(total, completed);
    const percent = Math.max(0, Math.min(100, Number.isFinite(Number(course?.progressPercent)) && Number(course.progressPercent) > 0
      ? Math.round(Number(course.progressPercent))
      : Math.round((completed / total) * 100)));
    const label = String(course?.statusLabel || (percent >= 100 ? 'Finalizado' : 'En curso'));
    return `<section class="course-progress-card" aria-label="Avance del curso">
      <div class="course-progress-head"><div><span class="eyebrow">Avance académico</span><strong>${esc(label)}</strong></div><b>${percent}%</b></div>
      <div class="course-progress-track"><span style="width:${percent}%"></span></div>
      <small>${completed} de ${total} sesiones realizadas</small>
    </section>`;
  }

  function bindCopyButtons(root) {
    root.querySelectorAll('[data-copy-zoom]').forEach(button => {
      button.addEventListener('click', async () => {
        // Fuente única: copiar siempre el href del mismo control que abre Zoom.
        // No conservamos una segunda URL en data-* que pueda quedar desactualizada
        // o cruzarse con el enlace independiente de WhatsApp.
        const join = button.closest('.class-live-actions')?.querySelector('a[data-zoom-join][href]');
        const url = safeZoomUrl(join?.href);
        if (!url) {
          button.textContent = 'Enlace no disponible';
          window.setTimeout(() => { button.textContent = 'Copiar enlace'; }, 1800);
          return;
        }
        const original = button.textContent;
        try {
          await navigator.clipboard.writeText(url);
          button.textContent = 'Copiado ✓';
        } catch (_error) {
          const area = document.createElement('textarea');
          area.value = url; area.style.position = 'fixed'; area.style.opacity = '0';
          document.body.appendChild(area); area.select(); document.execCommand('copy'); area.remove();
          button.textContent = 'Copiado ✓';
        }
        window.setTimeout(() => { button.textContent = original; }, 1800);
      });
    });
  }

  function blobFromMaterialPayload(payload) {
    const size = Number(payload?.size), encoded = String(payload?.base64 || '');
    if (!Number.isSafeInteger(size) || size <= 0 || size > MATERIAL_MAX_BYTES || !encoded || encoded.length > Math.ceil(MATERIAL_MAX_BYTES / 3) * 4) {
      throw new Error('El archivo recibido no es válido. Vuelve a pulsar Descargar.');
    }
    let bytes;
    try {
      if (typeof Uint8Array.fromBase64 === 'function') {
        bytes = Uint8Array.fromBase64(encoded);
      } else {
        const raw = atob(encoded);
        bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
      }
    } catch (_error) {
      throw new Error('El archivo recibido está incompleto. Vuelve a pulsar Descargar.');
    }
    if (bytes.length !== size) throw new Error('El archivo llegó incompleto. Vuelve a pulsar Descargar.');
    const blob = new Blob([bytes], { type: payload?.mime || 'application/octet-stream' });
    if (blob.size !== size) throw new Error('No fue posible preparar el archivo completo. Vuelve a pulsar Descargar.');
    return blob;
  }

  function releasePreparedMaterial(entry, message) {
    if (!preparedMaterials.delete(entry)) return;
    window.clearTimeout(entry.timer);
    URL.revokeObjectURL(entry.url);
    entry.link.remove();
    if (message && entry.feedback.isConnected) setMaterialFeedback(entry.feedback, message);
  }

  function clearPreparedMaterials() {
    [...preparedMaterials].forEach(entry => releasePreparedMaterial(entry, 'Para guardar este archivo, vuelve a pulsar Descargar.'));
  }

  function materialFeedback(button) {
    const actions = button.closest('.session-additional-actions, .material-download-actions');
    let feedback = actions.querySelector('[data-material-feedback]');
    if (!feedback) {
      feedback = document.createElement('div');
      feedback.className = 'material-download-feedback';
      feedback.dataset.materialFeedback = '';
      feedback.id = `material-feedback-${++materialFeedbackId}`;
      actions.appendChild(feedback);
      button.setAttribute('aria-describedby', feedback.id);
    }
    return feedback;
  }

  function setMaterialFeedback(feedback, message, error = false) {
    feedback.hidden = false;
    feedback.classList.toggle('is-error', error);
    feedback.setAttribute('role', error ? 'alert' : 'status');
    feedback.setAttribute('aria-live', error ? 'assertive' : 'polite');
    let copy = feedback.querySelector('[data-material-message]');
    if (!copy) {
      copy = document.createElement('span');
      copy.dataset.materialMessage = '';
      feedback.prepend(copy);
    }
    copy.textContent = message;
  }

  function materialSessionExpired(result, courseId, feedback) {
    if (result?.code !== 'SESSION_EXPIRED' && !window.AltumAuth.isDefinitiveSessionFailure(result)) return false;
    clearPreparedMaterials();
    window.AltumAuth.clearSession();
    setMaterialFeedback(feedback, 'Tu sesión venció. Vuelve a iniciar sesión para descargar el archivo.', true);
    const login = document.createElement('a');
    login.className = 'class-resource';
    login.dataset.materialLogin = '';
    login.href = `aula-virtual.html?login=1&error=sesion&nextCourse=${encodeURIComponent(courseId)}`;
    login.textContent = 'Iniciar sesión';
    feedback.appendChild(login);
    window.location.replace(login.href);
    return true;
  }

  async function refreshChangedMaterials(button, feedback) {
    const courseId = button.dataset.course;
    const session = window.AltumAuth.getSession();
    setMaterialFeedback(feedback, 'Los materiales cambiaron. Actualizando la lista…', true);
    const result = await window.AltumAuth.fetchCourse(courseId, session);
    if (!button.isConnected || materialPageHidden || window.AltumAuth.getSession()?.token !== session?.token) return;
    if (materialSessionExpired(result, courseId, feedback)) return;
    if (!result?.ok || result.course?.id !== courseId) throw new Error(result?.message || 'No fue posible actualizar la lista. Recarga el curso y selecciona el archivo nuevamente.');
    renderCourse(result.course);
    const notice = document.createElement('div');
    notice.className = 'material-course-notice';
    notice.dataset.materialCourseNotice = '';
    notice.setAttribute('role', 'alert');
    notice.tabIndex = -1;
    notice.textContent = 'La lista se actualizó. Para descargar, selecciona nuevamente el archivo.';
    document.getElementById('dynamicCourse').prepend(notice);
    notice.focus();
  }

  function materialDownloadKey(button) {
    const token = String(window.AltumAuth.getSession()?.token || '');
    return token ? JSON.stringify([token, button.dataset.materialResource || 'ADDITIONAL', button.dataset.course || '', button.dataset.session || '', button.dataset.slot || '', button.dataset.revision || '', button.dataset.certificateId || '']) : '';
  }

  function prepareMaterialDownload(button, feedback, payload, fallbackName, requestKey) {
    const blob = blobFromMaterialPayload(payload);
    while (preparedMaterials.size >= MATERIAL_READY_LIMIT) {
      releasePreparedMaterial(preparedMaterials.values().next().value, 'Para guardar este archivo, vuelve a pulsar Descargar.');
    }
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url;
    link.target = '_self';
    link.download = String(payload.name || fallbackName);
    link.className = 'class-resource is-material material-save-link';
    link.textContent = button.dataset.certificateId ? 'Guardar PDF' : 'Guardar archivo';
    link.setAttribute('aria-label', `Guardar archivo: ${link.download}`);
    link.dataset.materialSave = '';
    setMaterialFeedback(feedback, 'Archivo preparado.');
    feedback.appendChild(link);
    const deadline = button.dataset.certificateId ? Date.parse(payload.expiresDate) : NaN;
    const duration = Math.min(MATERIAL_READY_MS, Number.isFinite(deadline) ? Math.max(0, deadline - Date.now()) : MATERIAL_READY_MS);
    const entry = { url, link, feedback, button, key: requestKey, expiresAt: Date.now() + duration, timer: null };
    preparedMaterials.add(entry);
    entry.timer = window.setTimeout(() => releasePreparedMaterial(entry, 'El enlace de descarga venció. Vuelve a pulsar Descargar para preparar el archivo.'), duration);
    link.addEventListener('click', event => {
      if (!entry.key || entry.key !== materialDownloadKey(button) || Date.now() >= entry.expiresAt) {
        event.preventDefault();
        releasePreparedMaterial(entry, 'El archivo preparado venció o la sesión cambió. Vuelve a pulsar Descargar.');
        return;
      }
      setMaterialFeedback(feedback, 'Descarga solicitada.');
    });
    // Algunos navegadores bloquean la descarga tras una espera. El enlace permanece
    // visible para que el participante pueda iniciarla con un clic propio.
    try { link.click(); } catch (_error) {}
  }

  function bindMaterialDownloadButtons(root) {
    root.querySelectorAll('[data-additional-action], [data-material-action], [data-certificate-action]').forEach(button => {
      button.addEventListener('click', async () => {
        if (button.disabled) return;
        const certificateId = button.dataset.certificateId;
        const name = certificateId ? 'certificado.pdf' : button.dataset.name || 'material adicional';
        const label = button.querySelector('[data-download-label]') || button;
        const original = label.textContent;
        const feedback = materialFeedback(button);
        const requestKey = materialDownloadKey(button);
        const prepared = [...preparedMaterials].find(entry => entry.button === button && requestKey && entry.key === requestKey && entry.expiresAt > Date.now() && entry.link.isConnected);
        if (prepared) {
          setMaterialFeedback(feedback, 'Archivo preparado.');
          try { prepared.link.click(); } catch (_error) {}
          return;
        }
        [...preparedMaterials].filter(entry => entry.button === button).forEach(entry => releasePreparedMaterial(entry));
        feedback.querySelector('[data-material-login]')?.remove();
        button.disabled = true;
        label.textContent = 'Descargando…';
        button.setAttribute('aria-busy', 'true');
        feedback.hidden = true;
        feedback.removeAttribute('role');
        feedback.removeAttribute('aria-live');
        try {
          let result;
          if (certificateId) result = await window.AltumAuth.fetchCertificate(button.dataset.course, certificateId);
          else if (button.dataset.materialResource === 'MAIN') result = await window.AltumAuth.fetchSessionMaterial(button.dataset.course, Number(button.dataset.session || 0), button.dataset.revision || '');
          else result = await window.AltumAuth.fetchAdditionalMaterial(button.dataset.course, Number(button.dataset.session || 0), button.dataset.slot, button.dataset.revision || '');
          if (!button.isConnected || materialPageHidden) return;
          if (requestKey !== materialDownloadKey(button)) {
            setMaterialFeedback(feedback, 'La sesión o el material cambió. Vuelve a pulsar Descargar para recibir el archivo vigente.', true);
            return;
          }
          if (materialSessionExpired(result, button.dataset.course, feedback)) return;
          if (result?.code === 'MATERIAL_CHANGED') { await refreshChangedMaterials(button, feedback); return; }
          if (!result?.ok || !result?.base64) throw new Error(result?.message || 'El archivo no pudo entregarse. Vuelve a pulsar Descargar.');
          if (certificateId && (result.certificateId !== certificateId || result.courseId !== button.dataset.course || result.delivery !== 'SIRA' || result.mime !== 'application/pdf')) {
            throw new Error('La respuesta no corresponde al certificado solicitado. Vuelve a pulsar Descargar.');
          }
          prepareMaterialDownload(button, feedback, result, name, requestKey);
        } catch (error) {
          if (button.isConnected) setMaterialFeedback(feedback, error?.message || 'No fue posible recibir el archivo. Vuelve a pulsar Descargar.', true);
        } finally {
          button.disabled = false;
          label.textContent = original;
          button.removeAttribute('aria-busy');
        }
      });
    });
  }

  function bindCountdowns(root) {
    const nodes = [...root.querySelectorAll('[data-countdown-start]')];
    if (!nodes.length) return;
    const tick = () => { const now = new Date(); nodes.forEach(node => { node.textContent = countdownLabel(node.dataset.countdownStart, node.dataset.countdownEnd, now); }); };
    tick(); courseCountdownTimers.push(window.setInterval(tick, 30000));
  }

  function renderCourseIndex(sessions, hasOverview, hasLive, hasEvaluations, hasCertificate) {
    return `<details class="class-index" data-course-index>
      <summary><span class="class-index-mark" aria-hidden="true">☰</span><span>Índice del curso</span></summary>
      <nav aria-label="Contenido del curso">
        <ul>
          ${hasLive ? '<li><a href="#aula-en-vivo">Clase en vivo</a></li>' : ''}
          <li><a href="#aula-sesiones">Sesiones y recursos</a>
            ${sessions.length ? `<ol>${sessions.map((session, index) => {
              const label = `Sesión ${session.number || index + 1}`;
              const title = String(session.title || '').trim();
              return `<li><a href="#aula-sesion-${index + 1}"><span>${esc(label)}</span>${title && title.toLowerCase() !== label.toLowerCase() ? `<strong>${esc(title)}</strong>` : ''}</a></li>`;
            }).join('')}</ol>` : ''}
          </li>
          ${hasEvaluations ? '<li><a href="#aula-evaluaciones">Evaluaciones</a></li>' : ''}
          <li><a href="#aula-cronograma">Cronograma</a></li>
          ${hasCertificate ? '<li><a class="certificate-index" href="#aula-certificado">Certificado</a></li>' : ''}
          ${hasOverview ? '<li><a href="#aula-resumen">Mi avance y matrícula</a></li>' : ''}
          <li><a href="#aula-informacion">Información académica</a></li>
        </ul>
      </nav>
    </details>`;
  }

  function bindCourseIndex(root) {
    const index = root.querySelector('[data-course-index]');
    index.open = desktopIndex?.matches ?? true;
    const select = (hash) => {
      const links = index.querySelectorAll('a[href^="#aula-"]');
      links.forEach(link => {
        if (link.hash === hash) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
      if (hash.startsWith('#aula-sesion-')) {
        const session = document.getElementById(hash.slice(1));
        if (session?.tagName === 'DETAILS') session.open = true;
      }
    };

    updateCourseAnchor = () => select(window.location.hash || '#aula-sesiones');
    updateCourseAnchor();
    root.onclick = (event) => {
      const link = event.target.closest('a[href^="#aula-"]');
      if (!link) return;
      select(link.hash);
      if (desktopIndex && !desktopIndex.matches) {
        index.open = false;
        const target = document.getElementById(link.hash.slice(1));
        (target?.querySelector(':scope > summary') || target)?.focus({ preventScroll: true });
      }
      // Un enlace a una sesión abre sus recursos antes de que el navegador
      // desplace la vista hacia el ancla.
    };
  }

  function renderAcademicInformation() {
    return `<section id="aula-informacion" class="class-panel class-academic" tabindex="-1">
      <div class="class-section-head"><h2>Información académica</h2></div>
      <div class="class-academic-links">
        <a href="normativa.html#informacion-academica"><strong>Reglamento Académico</strong><span>Normas y protocolos del Centro de Formación</span></a>
        <a href="tarifario.html"><strong>Tarifario Institucional</strong><span>Servicios y derechos de trámite</span></a>
        <a href="normativa.html#resoluciones-directorales"><strong>Resoluciones Directorales</strong><span>Actos de la Dirección Académica</span></a>
      </div>
    </section>`;
  }

  function bindCourseServices(course, root) {
    const host = root.querySelector('[data-course-services]');
    const content = root.querySelector('[data-certificate-content]');
    const session = window.AltumAuth.getSession();
    if (!host || !content || !session) return;
    const load = async () => {
      root.querySelector('#certificate-title').textContent = 'Certificado del curso';
      content.innerHTML = certificateContent(null, course.id, true);
      host.textContent = 'Consultando estado económico…';
      let result;
      try { result = await window.AltumAuth.fetchCourseServices(course.id, session); }
      catch (_error) {}
      if (!content.isConnected || materialPageHidden || window.AltumAuth.getSession()?.token !== session.token) return;
      if (result?.ok && result.courseId === course.id) {
        root.querySelector('#certificate-title').textContent = result.certificate?.title || 'Certificado del curso';
        content.innerHTML = certificateContent(result.certificate, course.id);
        bindMaterialDownloadButtons(content);
        const finance = financeCard(result.finance);
        if (finance) host.outerHTML = finance;
        else host.remove();
        return;
      }
      host.textContent = 'Estado económico pendiente de consulta.';
      content.innerHTML = '<p class="certificate-state">No pudimos consultar tu certificado.</p>';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'certificate-download';
      retry.textContent = 'Reintentar consulta';
      retry.addEventListener('click', load, { once: true });
      content.appendChild(retry);
    };
    void load();
  }

  function renderCourse(course) {
    clearPreparedMaterials();
    courseCountdownTimers.splice(0).forEach(timer => window.clearInterval(timer));
    const root = document.getElementById('dynamicCourse');
    const cover = safeUrl(course.coverUrl);
    const allSessions = Array.isArray(course.sessions) ? course.sessions : [];
    const academicSessions = allSessions.filter(session => !isEvaluationOnlySession(session));
    const evaluations = collectEvaluations(course, allSessions);
    const start = formatDate(course.startDate, false), end = formatDate(course.endDate, false);
    const participant = course.participant || {};
    const now = new Date(), todayKey = dateParts(now);
    const courseTitle = course.title || course.shortTitle || 'Curso';
    const live = liveClassCard(course, academicSessions, now, todayKey);
    const certificate = certificatePanel(course);
    const community = whatsappCard(course);
    const personSummary = [
      participant.name ? `<div class="student-summary-card"><small>Participante</small><strong>${esc(participant.name)}</strong><span>Acceso personal al curso</span></div>` : '',
      financeCard(course.finance),
      course.servicesPending ? '<div class="student-summary-card" data-course-services role="status">Consultando estado económico…</div>' : ''
    ].join('');
    const progress = courseProgressCard(course, academicSessions, now);

    document.title = `${course.shortTitle || course.title || 'Curso'} | Aula Virtual ALTUM LUMEN`;

    root.innerHTML = `
      <div class="class-shell class-workspace class-dashboard">
        ${renderCourseIndex(academicSessions, Boolean(personSummary || progress), Boolean(live), Boolean(evaluations.length), Boolean(certificate))}
        <div class="class-content">
          <nav class="class-breadcrumb" aria-label="Ubicación del curso">
            <ol><li><a href="index.html">Inicio</a></li><li><a href="aula-virtual.html">Mis cursos</a></li><li aria-current="page">${esc(courseTitle)}</li></ol>
          </nav>
          <section class="class-hero">
            <div class="class-hero-grid${cover ? ' has-cover' : ''}">
              <div class="class-hero-copy">
                <span class="class-kicker">${esc(course.type || 'Programa académico')}</span>
                <h1>${esc(courseTitle)}</h1>
                ${course.description ? `<p>${esc(course.description)}</p>` : ''}
                <dl class="class-meta">
                  ${start ? `<div><dt>Inicio</dt><dd>${esc(start)}</dd></div>` : ''}
                  ${end ? `<div><dt>Cierre</dt><dd>${esc(end)}</dd></div>` : ''}
                  ${course.duration ? `<div><dt>Duración</dt><dd>${esc(course.duration)}</dd></div>` : ''}
                  ${course.scheduleText ? `<div><dt>Horario</dt><dd>${esc(course.scheduleText)}</dd></div>` : ''}
                  <div><dt>Sesiones</dt><dd>${academicSessions.length}</dd></div>
                </dl>
              </div>
              ${cover ? `<a class="class-cover" href="${esc(cover)}" target="_blank" rel="noopener" aria-label="Ver la portada del curso"><img src="${esc(cover)}" alt="" decoding="async"></a>` : ''}
            </div>
          </section>
          <nav class="class-mobile-links" aria-label="Accesos del curso">
            <a href="#aula-sesiones">Sesiones</a>
            ${evaluations.length ? '<a href="#aula-evaluaciones">Evaluaciones</a>' : ''}
            ${certificate ? '<a href="#aula-certificado">Certificado</a>' : ''}
            <a href="#aula-cronograma">Cronograma</a>
          </nav>
          ${live}
          <div class="class-learning-layout">
            <div class="class-learning">
              <section id="aula-sesiones" class="class-panel resources-panel" tabindex="-1">
                <div class="class-section-head"><h2>Sesiones y recursos</h2></div>
                <div class="class-session-list">${renderSessions(course, academicSessions, now, todayKey)}</div>
              </section>
              ${evaluations.length ? `<section id="aula-evaluaciones" class="class-panel evaluation-panel" tabindex="-1"><div class="class-section-head"><h2>Evaluaciones del curso</h2>${evaluations.some(e => e.requiresAttemptCheck && !e.masterAccess) ? '<button type="button" class="class-btn secondary" data-refresh-attempts>Actualizar intentos</button>' : ''}</div>${renderEvaluations(evaluations)}</section>` : ''}
              <section id="aula-cronograma" class="class-panel agenda-panel" tabindex="-1">
                <div class="class-section-head"><h2>Cronograma del curso</h2></div>
                ${renderAgenda(academicSessions, now, todayKey)}
              </section>
              ${renderAcademicInformation()}
            </div>
            ${certificate || personSummary || progress || community ? `<aside class="class-support" aria-label="Certificación, matrícula y comunidad">
              ${certificate}
              ${personSummary || progress ? `<section id="aula-resumen" aria-label="Avance y matrícula" tabindex="-1">
                ${progress}
                ${personSummary ? `<div class="student-summary-grid">${personSummary}</div>` : ''}
              </section>` : ''}
              ${community}
            </aside>` : ''}
          </div>
        </div>
      </div>`;

    root.hidden = false;
    bindCourseIndex(root);
    bindCourseServices(course, root);
    bindCopyButtons(root);
    bindMaterialDownloadButtons(root);
    bindCountdowns(root);
    bindEvaluationCountdowns(root);
    root.querySelector('[data-refresh-attempts]')?.addEventListener('click', async event => {
      const button = event.currentTarget;
      const session = window.AltumAuth.getSession();
      const version = courseCheckVersion;
      const initialLabel = button.textContent;
      button.disabled = true;
      button.textContent = 'Actualizando intentos…';
      try {
        const result = await window.AltumAuth.fetchCourse(course.id, session, { refreshEvaluations: true });
        if (!button.isConnected || materialPageHidden || version !== courseCheckVersion || window.AltumAuth.getSession()?.token !== session?.token) return;
        if (!result?.ok || result.course?.id !== course.id) throw Error('No se pudieron actualizar los intentos.');
        renderCourse(result.course);
        root.querySelector('[data-refresh-attempts]')?.focus();
      } catch (_error) {
        if (button.isConnected) button.textContent = 'Reintentar actualización';
      } finally {
        if (button.isConnected) {
          button.disabled = false;
          if (button.textContent === 'Actualizando intentos…') button.textContent = initialLabel;
        }
      }
    });
    root.querySelectorAll('[data-eval-id]').forEach(button => button.addEventListener('click', async () => {
      if (button.disabled) return;
      button.disabled = true; button.textContent = 'Verificando intentos…';
      try {
        const courseId = new URLSearchParams(window.location.search).get('id');
        const result = await window.AltumAuth.fetchEvaluation(courseId, button.dataset.evalId);
        if (result?.ok && result.masterReview) {
          const dialog = document.createElement('dialog'); dialog.style.cssText = 'max-width:800px;width:90%;max-height:85vh;overflow:auto;padding:24px;border:0;border-radius:16px';
          const editUrl = safeUrl(result.editUrl);
          dialog.innerHTML = '<h2>' + esc(result.title || 'Evaluación') + '</h2><p>Revisión del usuario maestro. No envía respuestas ni modifica notas.</p>' +
            (result.deadline ? '<p>Cierre para alumnos: ' + esc(formatDate(result.deadline, true)) + '</p>' : '') +
            (Array.isArray(result.questions) && result.questions.length ? result.questions.map((q, i) => '<section><h3>' + (i+1) + '. ' + esc(q.title || '') + '</h3><ol>' + (q.options || []).map((option, n) => '<li>' + esc(option) + ((q.correct || []).includes(n) ? ' ✓' : '') + '</li>').join('') + '</ol></section>').join('') : '<p>Esta evaluación histórica no tiene preguntas guardadas en SIRA. Revisa su formulario original.</p>') +
            (editUrl && /^https:\/\/docs\.google\.com\/forms\//.test(editUrl) ? '<p><a target="_blank" rel="noopener" href="' + esc(editUrl) + '">Administrar en Google Forms</a> (requiere una cuenta Google con permiso de edición)</p>' : '') + '<button type="button">Cerrar</button>';
          dialog.querySelector('button').onclick = () => dialog.close(); dialog.addEventListener('close', () => dialog.remove()); document.body.appendChild(dialog); dialog.showModal(); button.textContent = 'Revisar evaluación · Maestro'; return;
        }
        const url = safeUrl(result?.url);
        if (result?.ok && url && /^https:\/\/docs\.google\.com\/forms\//.test(url)) { window.location.assign(url); return; }
        button.textContent = result?.message || 'No fue posible verificar. Vuelve a intentar.';
      } catch (_error) { button.textContent = 'No fue posible verificar. Vuelve a intentar.'; }
      finally { button.disabled = false; }
    }));
  }

  function showError(message) {
    document.title = 'Aula Virtual | ALTUM LUMEN';
    document.getElementById('dynamicLoading').hidden = true;
    document.getElementById('dynamicCourse').hidden = true;
    document.getElementById('dynamicErrorMessage').textContent = message || 'Inténtalo nuevamente desde tu Aula Virtual.';
    document.getElementById('dynamicError').hidden = false;
  }

  document.getElementById('retryDynamicCourse')?.addEventListener('click', () => checkDynamicCourse());

  async function loadDynamicCourse(version) {
    const courseId = new URLSearchParams(window.location.search).get('id') || '';
    if (!/^[a-z0-9][a-z0-9-]{1,95}$/i.test(courseId)) { showError('El identificador del curso no es válido.'); return; }

    const session = window.AltumAuth.getSession();
    if (!session) { window.location.replace(`aula-virtual.html?login=1&nextCourse=${encodeURIComponent(courseId)}`); return; }

    // aulaCourse verifica en SIRA tanto el token como la asignación vigente.
    const result = await window.AltumAuth.fetchCourse(courseId, session, { coreOnly:true });
    if (version !== courseCheckVersion || materialPageHidden) return;
    if (window.AltumAuth.getSession()?.token !== session.token) {
      showError('No pudimos verificar el aula solicitada. Vuelve a Mis cursos y ábrela desde allí.'); return;
    }
    if (!result?.ok) {
      if (window.AltumAuth.isDefinitiveSessionFailure(result)) window.AltumAuth.clearSession();
      showError(result?.message || 'No fue posible cargar los recursos del curso.'); return;
    }

    if (result.legacy) {
      if (result.courseId !== courseId) { showError('No pudimos verificar el aula solicitada.'); return; }
      window.AltumAuth.adoptVerifiedCourseUser(result.user, session);
      const legacy = window.AltumAuth.getStaticCourse(courseId);
      if (legacy?.file) { window.location.replace(legacy.file); return; }
      showError('Esta aula todavía no está disponible en el formato actualizado.'); return;
    }

    const course = result.course;
    if (String(course?.id || '') !== courseId) {
      showError('No pudimos verificar el aula solicitada. Vuelve a Mis cursos y ábrela desde allí.'); return;
    }
    const verifiedUser = window.AltumAuth.adoptVerifiedCourseUser(result.user, session) || session;
    window.AltumAuth.mountUserMenu(document.getElementById('courseUserArea'), verifiedUser);
    courseVerifiedAt = Date.now();
    clearLegacyCourseCache(courseId, session);
    document.getElementById('dynamicLoading').hidden = true;
    renderCourse(course);
    const anchor = window.location.hash.slice(1);
    if (anchor.startsWith('aula-')) document.getElementById(anchor)?.scrollIntoView?.();
  }

  function checkDynamicCourse() {
    if (courseCheck) return courseCheck;
    document.getElementById('dynamicCourse').hidden = true;
    document.getElementById('dynamicError').hidden = true;
    document.getElementById('dynamicLoading').hidden = false;
    document.title = 'Aula Virtual | ALTUM LUMEN';
    const version = ++courseCheckVersion;
    courseCheck = loadDynamicCourse(version)
      .catch(() => {
        if (version === courseCheckVersion) showError('No fue posible verificar el acceso. Inténtalo nuevamente desde Mis cursos.');
      })
      .finally(() => { if (version === courseCheckVersion) courseCheck = null; });
    return courseCheck;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', checkDynamicCourse, { once: true });
  else checkDynamicCourse();
})();
