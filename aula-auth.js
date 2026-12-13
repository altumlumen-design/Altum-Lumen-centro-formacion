(function () {
  'use strict';

  const config = window.ALTUM_AULA_CONFIG || {};
  const staticCourses = Array.isArray(window.ALTUM_COURSES) ? window.ALTUM_COURSES : [];
  const staticById = new Map(staticCourses.map((course) => [String(course.id || ''), course]));
  const sessionKey = config.sessionKey || 'altum_aula_session_v7';
  const SESSION_FRESH_MS = 5 * 60 * 1000;
  const sessionRefreshes = new Map();

  // Abre anticipadamente las conexiones que usa el puente de Apps Script.
  // Reduce DNS/TLS en el primer login sin cambiar ninguna URL pública.
  ['https://script.google.com', 'https://script.googleusercontent.com'].forEach((href) => {
    if (document.querySelector(`link[rel="preconnect"][href="${href}"]`)) return;
    const link = document.createElement('link');
    link.rel = 'preconnect';
    link.href = href;
    link.crossOrigin = 'anonymous';
    document.head.appendChild(link);
  });

  function formatPersonName(value) {
    const text = String(value || '').trim().replace(/\s+/g, ' ');
    if (!text) return '';
    const lower = text.toLocaleLowerCase('es-PE');
    return lower.replace(/(^|[\s\-'])([a-záéíóúüñ])/g, (_m, separator, letter) =>
      separator + letter.toLocaleUpperCase('es-PE')
    );
  }

  function normalizeDni(value) {
    const digits = String(value || '').replace(/\D/g, '');
    return digits.length === 8 ? digits : '';
  }

  function normalizeCourses(value) {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.map((id) => String(id || '').trim()).filter(Boolean))];
  }

  function initials(name, fallback) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return String(fallback || 'AL').slice(0, 2).toUpperCase();
    return parts.slice(0, 2).map((part) => part.charAt(0)).join('').toUpperCase();
  }

  function normalizeSummaries(value) {
    if (!Array.isArray(value)) return [];
    return value
      .filter((item) => item && item.id)
      .map((item) => ({
        id: String(item.id),
        programId: String(item.programId || ''),
        type: String(item.type || ''),
        title: String(item.title || item.shortTitle || ''),
        shortTitle: String(item.shortTitle || item.title || ''),
        area: String(item.area || ''),
        description: String(item.description || ''),
        coverUrl: String(item.coverUrl || ''),
        status: String(item.status || ''),
        duration: String(item.duration || ''),
        scheduleText: String(item.scheduleText || ''),
        startDate: String(item.startDate || ''),
        endDate: String(item.endDate || ''),
        statusGroup: String(item.statusGroup || ''),
        statusLabel: String(item.statusLabel || item.status || ''),
        progressPercent: Math.max(0, Math.min(100, Number(item.progressPercent || 0))),
        completedSessions: Math.max(0, Number(item.completedSessions || 0)),
        totalSessions: Math.max(0, Number(item.totalSessions || 0)),
        nextSessionStart: String(item.nextSessionStart || ''),
        nextSessionTitle: String(item.nextSessionTitle || ''),
        catalogVersion: String(item.catalogVersion || ''),
        dynamic: item.dynamic === true
      }));
  }

  function buildSession(payload, token) {
    const dni = normalizeDni(payload?.dni);
    const studentCode = String(payload?.studentCode || '').trim();
    const displayName = formatPersonName(payload?.name || dni || 'Alumno');
    return {
      dni,
      studentCode,
      displayName,
      initials: initials(displayName, dni || studentCode),
      role: payload?.role === 'master' ? 'master' : 'student',
      courses: normalizeCourses(payload?.courses),
      courseSummaries: normalizeSummaries(payload?.courseSummaries),
      token: String(token || ''),
      validatedAt: new Date().toISOString()
    };
  }

  function readSession() {
    try {
      const raw = window.sessionStorage.getItem(sessionKey);
      if (!raw) return null;
      const session = JSON.parse(raw);
      if (!session || !session.token || !Array.isArray(session.courses)) return null;
      session.dni = normalizeDni(session.dni);
      session.studentCode = String(session.studentCode || '').trim();
      session.displayName = formatPersonName(session.displayName || session.dni || 'Alumno');
      session.initials = initials(session.displayName, session.dni || session.studentCode);
      session.courses = normalizeCourses(session.courses);
      session.courseSummaries = normalizeSummaries(session.courseSummaries);
      return session;
    } catch (_error) {
      return null;
    }
  }

  function sessionAgeMs(session) {
    const stamp = Date.parse(session?.validatedAt || '');
    return Number.isFinite(stamp) ? Math.max(0, Date.now() - stamp) : Number.POSITIVE_INFINITY;
  }

  function isSessionFresh(session, maxAgeMs) {
    return Boolean(session?.token && sessionAgeMs(session) <= (Number(maxAgeMs) || SESSION_FRESH_MS));
  }

  function isDefinitiveSessionFailure(result) {
    if (result?.code === 'SESSION_EXPIRED') return true;
    const message = String(result?.message || '').toLowerCase();
    return message.includes('venció')
      || message.includes('ya no se encuentra habilitado')
      || message.includes('no tiene aulas habilitadas')
      || message.includes('sesión del aula no válida');
  }

  function saveSession(session) {
    window.sessionStorage.setItem(sessionKey, JSON.stringify(session));
    return session;
  }

  function clearSession() {
    try {
      window.sessionStorage.removeItem(sessionKey);
      const keys = [];
      for (let i = 0; i < window.sessionStorage.length; i += 1) {
        const key = window.sessionStorage.key(i);
        if (key && (key.startsWith('altum_aula_course_cache_v1_') || key.startsWith('altum_aula_course_cache_v31_') || key.startsWith('altum_aula_course_cache_v32_'))) keys.push(key);
      }
      keys.forEach((key) => window.sessionStorage.removeItem(key));
    } catch (_error) {}
  }

  function addHidden(form, name, value) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = String(value ?? '');
    form.appendChild(input);
  }

  function requestSira(action, params) {
    const endpoint = String(config.authEndpoint || '').trim();
    if (!endpoint) return Promise.resolve({ ok: false, message: 'El servicio de acceso no está disponible.' });

    const expectedSource = {
      aulaAuth: 'SIRA_AULA_AUTH',
      aulaSession: 'SIRA_AULA_SESSION',
      aulaCourse: 'SIRA_AULA_COURSE',
      aulaCourseServices: 'SIRA_AULA_COURSE_SERVICES',
      aulaMaterialFile: 'SIRA_AULA_MATERIAL',
      aulaCertificateFile: 'SIRA_AULA_CERTIFICATE',
      aulaEvaluationAccess: 'SIRA_AULA_EVALUATION'
    }[action];
    if (!expectedSource) return Promise.resolve({ ok: false, message: 'Solicitud de Aula no válida.' });

    return new Promise((resolve) => {
      let requestId;
      try {
        const random = new Uint8Array(16);
        window.crypto.getRandomValues(random);
        requestId = `altum-${Array.from(random, byte => byte.toString(16).padStart(2, '0')).join('')}`;
      } catch (_error) {
        resolve({ ok: false, code: 'REQUEST_FAILED', message: 'No fue posible preparar una solicitud segura. Recarga el aula e inténtalo nuevamente.' });
        return;
      }
      const frame = document.createElement('iframe');
      const frameName = `sira_${requestId.replace(/[^a-z0-9_]/gi, '')}`;
      frame.name = frameName;
      frame.referrerPolicy = 'no-referrer';
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;width:1px;height:1px;border:0;opacity:0;pointer-events:none;left:-9999px;top:-9999px';

      const form = document.createElement('form');
      form.method = 'POST';
      form.action = endpoint;
      form.target = frameName;
      form.style.display = 'none';
      addHidden(form, 'action', action);
      addHidden(form, 'requestId', requestId);
      Object.entries(params || {}).forEach(([key, value]) => addHidden(form, key, value));

      let done = false;
      const finish = (result) => {
        if (done) return;
        done = true;
        window.removeEventListener('message', onMessage);
        window.clearTimeout(timer);
        form.remove();
        frame.remove();
        resolve(result || { ok: false, message: 'No fue posible completar la solicitud de acceso.' });
      };
      const onMessage = (event) => {
        const data = event.data || {};
        if (data.source !== expectedSource || data.requestId !== requestId) return;
        const origin = String(event.origin || '');
        const trustedGoogleOrigin = origin === 'null' || /^https:\/\/([a-z0-9-]+\.)*(googleusercontent\.com|script\.google\.com)$/i.test(origin);
        if (!trustedGoogleOrigin) return;
        finish(data.payload);
      };
      const isFile = action === 'aulaMaterialFile' || action === 'aulaCertificateFile';
      const timeoutMs = isFile ? 90000 : action === 'aulaCourse' ? (params.refreshEvaluations ? 60000 : 40000) : (Number(config.authTimeoutMs) || 20000);
      const timer = window.setTimeout(
        () => finish({ ok: false, code: 'REQUEST_TIMEOUT', message: isFile
          ? 'El archivo está tardando demasiado en llegar. Vuelve a pulsar Descargar para intentarlo nuevamente.'
          : 'SIRA está tardando demasiado en responder. Inténtalo nuevamente.' }),
        timeoutMs
      );

      window.addEventListener('message', onMessage);
      try {
        document.body.append(frame, form);
        form.submit();
      } catch (_error) {
        finish({ ok: false, code: 'REQUEST_FAILED', message: 'No fue posible enviar la solicitud a SIRA. Inténtalo nuevamente.' });
      }
    });
  }

  async function authenticate(dniValue, passwordValue) {
    const user = normalizeDni(dniValue);
    const secret = normalizeDni(passwordValue);
    const invalid = 'El DNI o la contraseña no son correctos.';
    if (!user || !secret) return { ok: false, message: invalid };

    const result = await requestSira('aulaAuth', { dni: user, password: secret });
    if (!result || result.ok !== true || !result.user || !result.token) {
      return { ok: false, message: result?.message || invalid };
    }
    const session = buildSession(result.user, result.token);
    if (!session.courses.length) return { ok: false, message: 'Tu matrícula no tiene aulas habilitadas actualmente.' };
    return { ok: true, session: saveSession(session) };
  }

  async function refreshSession(existingSession, options) {
    const current = existingSession || readSession();
    if (!current?.token) return { ok: false, message: 'Debes iniciar sesión nuevamente.' };
    const sessionChanged = { ok: false, code: 'SESSION_CHANGED', message: 'La sesión cambió durante la consulta.' };
    if (readSession()?.token !== current.token) return sessionChanged;
    const force = options?.force === true;
    if (!force && isSessionFresh(current)) return { ok: true, session: current, cached: true };
    if (sessionRefreshes.has(current.token)) return sessionRefreshes.get(current.token);

    const refresh = (async () => {
      const result = await requestSira('aulaSession', { token: current.token });
      if (readSession()?.token !== current.token) return sessionChanged;
      if (!result || result.ok !== true || !result.user || !result.token) {
        return { ok: false, message: result?.message || 'No fue posible actualizar tu sesión.' };
      }
      const session = buildSession(result.user, result.token);
      return { ok: true, session: saveSession(session) };
    })();

    sessionRefreshes.set(current.token, refresh);
    try { return await refresh; }
    finally { sessionRefreshes.delete(current.token); }
  }

  async function fetchCourse(courseId, existingSession, options = {}) {
    const current = existingSession || readSession();
    if (!current?.token) return { ok: false, code: 'SESSION_EXPIRED', message: 'Debes iniciar sesión nuevamente.' };
    const params = { token: current.token, courseId: String(courseId || ''), certificateDelivery: 'sira' };
    if (options.refreshEvaluations) params.refreshEvaluations = '1';
    if (options.coreOnly) params.coreOnly = '1';
    return requestSira('aulaCourse', params);
  }

  function fetchCourseServices(courseId, session) {
    if(!session?.token || readSession()?.token !== session.token) {
      return Promise.resolve({ok:false,code:'SESSION_CHANGED'});
    }
    return requestSira('aulaCourseServices',{token:session.token,courseId:String(courseId || ''),certificateDelivery:'sira'});
  }

  function adoptVerifiedCourseUser(user, existingSession) {
    const current = readSession();
    if (!current || current.token !== existingSession?.token || !Array.isArray(user?.courses)) return null;
    const updated = buildSession(user, current.token);
    if (updated.dni !== current.dni || updated.studentCode !== current.studentCode || updated.role !== current.role) return null;
    return saveSession(updated);
  }

  async function fetchAdditionalMaterial(courseId, sessionNumber, slot, revision, existingSession) {
    const current = existingSession || readSession();
    if (!current?.token) return { ok: false, code: 'SESSION_EXPIRED', message: 'Debes iniciar sesión nuevamente.' };
    return requestSira('aulaMaterialFile', {
      token: current.token,
      courseId: String(courseId || ''),
      sessionNumber: Number(sessionNumber || 0),
      slot: String(slot || ''),
      revision: String(revision || '')
    });
  }

  function fetchCertificate(courseId, certificateId) {
    const token = readSession()?.token;
    if (!token) return Promise.resolve({ ok: false, code: 'SESSION_EXPIRED', message: 'Debes iniciar sesión nuevamente.' });
    return requestSira('aulaCertificateFile', { token, courseId: String(courseId || ''), certificateId: String(certificateId || '') });
  }

  async function fetchSessionMaterial(courseId, sessionNumber, revision, existingSession) {
    const current = existingSession || readSession();
    if (!current?.token) return { ok: false, code: 'SESSION_EXPIRED', message: 'Debes iniciar sesión nuevamente.' };
    return requestSira('aulaMaterialFile', {
      token: current.token,
      courseId: String(courseId || ''),
      sessionNumber: Number(sessionNumber || 0),
      resource: 'MAIN',
      revision: String(revision || '')
    });
  }

  function hasCourse(session, courseId) {
    return Boolean(session && Array.isArray(session.courses) && session.courses.includes(String(courseId || '')));
  }

  function getCourseCatalog(session) {
    if (!session) return [];
    const summaryById = new Map((session.courseSummaries || []).map((item) => [item.id, item]));
    return (session.courses || []).map((id) => {
      const legacy = staticById.get(id) || null;
      const remote = summaryById.get(id) || null;
      if (remote?.dynamic) {
        return {
          id,
          title: remote.title || legacy?.title || id,
          shortTitle: remote.shortTitle || remote.title || legacy?.shortTitle || id,
          type: remote.type || legacy?.type || 'Programa',
          area: remote.area || legacy?.area || 'Formación especializada',
          duration: remote.duration || legacy?.duration || '',
          status: remote.status || legacy?.status || 'Abierto',
          file: `curso.html?id=${encodeURIComponent(id)}`,
          flyer: remote.coverUrl || legacy?.flyer || 'logo-centro-formacion.jpg',
          description: remote.description || legacy?.description || '',
          dynamic: true,
          scheduleText: remote.scheduleText || '',
          startDate: remote.startDate || '',
          endDate: remote.endDate || '',
          statusGroup: remote.statusGroup || (String(remote.status || '').toLowerCase() === 'cerrado' ? 'archive' : 'active'),
          statusLabel: remote.statusLabel || remote.status || 'Abierto',
          progressPercent: Number(remote.progressPercent || 0),
          completedSessions: Number(remote.completedSessions || 0),
          totalSessions: Number(remote.totalSessions || 0),
          nextSessionStart: remote.nextSessionStart || '',
          nextSessionTitle: remote.nextSessionTitle || '',
          catalogVersion: remote.catalogVersion || ''
        };
      }
      if (legacy) return Object.assign({}, legacy, { dynamic: false, statusGroup: String(legacy.status || '').toLowerCase() === 'cerrado' ? 'archive' : 'active', statusLabel: legacy.status || 'Abierto', progressPercent: 0, completedSessions: 0, totalSessions: Number(legacy.sessionCount || 0), catalogVersion: '' });
      return {
        id,
        title: remote?.title || id,
        shortTitle: remote?.shortTitle || remote?.title || id,
        type: remote?.type || 'Programa',
        area: remote?.area || 'Formación especializada',
        duration: remote?.duration || '',
        status: remote?.status || 'Abierto',
        file: remote?.dynamic ? `curso.html?id=${encodeURIComponent(id)}` : '',
        flyer: remote?.coverUrl || 'logo-centro-formacion.jpg',
        description: remote?.description || '',
        statusGroup: remote?.statusGroup || (String(remote?.status || legacy?.status || '').toLowerCase() === 'cerrado' ? 'archive' : 'active'),
        statusLabel: remote?.statusLabel || remote?.status || legacy?.status || 'Abierto',
        progressPercent: Number(remote?.progressPercent || 0),
        completedSessions: Number(remote?.completedSessions || 0),
        totalSessions: Number(remote?.totalSessions || 0),
        nextSessionStart: remote?.nextSessionStart || '',
        nextSessionTitle: remote?.nextSessionTitle || '',
        catalogVersion: remote?.catalogVersion || '',
        dynamic: Boolean(remote?.dynamic)
      };
    }).filter((course) => Boolean(course.file));
  }

  function getStaticCourse(courseId) {
    return staticById.get(String(courseId || '')) || null;
  }

  function escapeHtml(value) {
    return String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }

  function mountUserMenu(container, session) {
    if (!container || !session) return;
    const name = escapeHtml(session.displayName);
    const studentCode = escapeHtml(session.studentCode || '');
    const dni = escapeHtml(session.dni || '');
    const badge = escapeHtml(session.initials);
    const small = session.role === 'master' ? 'Acceso maestro' : (studentCode ? `Código ${studentCode}` : `DNI ${dni}`);
    const details = session.role === 'master'
      ? '<span>Administración del Aula</span>'
      : `<span>${studentCode ? `Código ${studentCode} · ` : ''}DNI ${dni}</span>`;

    container.innerHTML = `
      <div class="aula-user-menu">
        <button class="aula-user-trigger" type="button" aria-haspopup="true" aria-expanded="false">
          <span class="aula-avatar" aria-hidden="true">${badge}</span>
          <span class="aula-user-copy"><strong>${name}</strong><small>${small}</small></span>
          <span class="aula-chevron" aria-hidden="true"></span>
        </button>
        <div class="aula-user-popover" role="menu" hidden>
          <div class="aula-user-summary"><strong>${name}</strong>${details}</div>
          <button class="aula-logout" type="button" role="menuitem">Cerrar sesión</button>
        </div>
      </div>`;

    const trigger = container.querySelector('.aula-user-trigger');
    const popover = container.querySelector('.aula-user-popover');
    const logoutButton = container.querySelector('.aula-logout');
    function closeMenu() { trigger.setAttribute('aria-expanded', 'false'); popover.hidden = true; }
    trigger.addEventListener('click', () => {
      const open = popover.hidden;
      popover.hidden = !open;
      trigger.setAttribute('aria-expanded', String(open));
    });
    logoutButton.addEventListener('click', () => { clearSession(); window.location.replace('aula-virtual.html'); });
    document.addEventListener('click', (event) => { if (!container.contains(event.target)) closeMenu(); });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') { closeMenu(); trigger.focus(); } });
  }

  function canReturnInstantlyToPortal() {
    try {
      if (!document.referrer || window.history.length <= 1) return false;
      const ref = new URL(document.referrer);
      return ref.origin === window.location.origin && /\/aula-virtual\.html$/i.test(ref.pathname);
    } catch (_error) { return false; }
  }

  function optimizeMyCoursesLink(link) {
    if (!link || link.dataset.fastPortal === '1') return;
    link.dataset.fastPortal = '1';
    link.addEventListener('click', (event) => {
      if (!canReturnInstantlyToPortal()) return;
      event.preventDefault();
      window.history.back();
    });
    try {
      if (!document.querySelector('link[data-altum-prefetch-portal]')) {
        const prefetch = document.createElement('link');
        prefetch.rel = 'prefetch';
        prefetch.href = 'aula-virtual.html';
        prefetch.dataset.altumPrefetchPortal = '1';
        document.head.appendChild(prefetch);
      }
    } catch (_error) {}
  }

  function enhanceCourseHeader(session) {
    if (session?.role === 'master') document.querySelectorAll('[data-master-evaluation-url]').forEach(node => {
      const url = node.dataset.masterEvaluationUrl;
      if (!/^https:\/\/(?:forms\.gle\/|docs\.google\.com\/forms\/)/.test(url || '')) return;
      const link = document.createElement('a'); link.className = node.className; link.href = url;
      link.target = '_blank'; link.rel = 'noopener'; link.textContent = 'Abrir evaluación · Maestro'; node.replaceWith(link);
    });
    const header = document.querySelector('body.aula-course header');
    if (!header) return;
    header.className = 'aula-site-header';
    header.innerHTML = `
      <div class="container aula-header-inner">
        <a class="aula-brand" href="index.html" aria-label="Ir al Centro de Formación y Capacitación Profesional">
          <img src="logo-centro-formacion.jpg" alt="Altum Lumen">
          <span><small>Centro de Formación</small><strong>Aula Virtual</strong></span>
        </a>
        <nav class="aula-header-nav" aria-label="Navegación del aula">
          <a class="aula-nav-link" href="aula-virtual.html">Mis cursos</a>
          <div id="courseUserArea"></div>
        </nav>
      </div>`;
    mountUserMenu(header.querySelector('#courseUserArea'), session);
    optimizeMyCoursesLink(header.querySelector('.aula-nav-link'));
  }

  function replaceInactiveLinks() {
    document.querySelectorAll('body.aula-course a[href="#"]').forEach((link) => {
      const text = link.textContent.trim().toLowerCase();
      let label = 'Próximamente';
      if (link.classList.contains('material-alert')) label = 'Material compartido por WhatsApp';
      else if (text.includes('material')) label = 'Material pendiente';
      else if (text.includes('evaluación')) label = 'Evaluación pendiente';
      else if (text.includes('grabación') || text.includes('pendiente')) label = 'Grabación pendiente';
      const status = document.createElement('span');
      status.className = 'aula-resource-status';
      status.textContent = label;
      status.setAttribute('aria-label', label);
      link.replaceWith(status);
    });
  }

  function mountCourseStatusNotice(courseId) {
    const course = staticById.get(String(courseId || ''));
    const main = document.querySelector('body.aula-course main');
    if (!course || course.status !== 'Cerrado' || !main || main.querySelector('.aula-course-ended-notice')) return;
    const notice = document.createElement('aside');
    notice.className = 'aula-course-ended-notice';
    notice.setAttribute('role', 'note');
    notice.innerHTML = '<span class="aula-course-ended-icon" aria-hidden="true">✓</span><div><strong>Este curso o programa ya finalizó.</strong><p>Puedes acceder a tus clases virtuales y a los materiales que permanezcan disponibles.</p></div>';
    main.prepend(notice);
  }

  function runCourseCheckInBackground(task) {
    const runner = () => Promise.resolve().then(task).catch(() => {});
    if ('requestIdleCallback' in window) window.requestIdleCallback(runner, { timeout: 2200 });
    else window.setTimeout(runner, 1200);
  }

  function redirectLegacyPageToDynamic(session, courseId) {
    try {
      const course = getCourseCatalog(session).find((item) => item.id === String(courseId || ''));
      if (course?.dynamic && /^curso\.html\?id=/i.test(String(course.file || ''))) {
        window.location.replace(course.file);
        return true;
      }
    } catch (_error) {}
    return false;
  }

  async function guardCoursePage() {
    const body = document.body;
    if (!body.classList.contains('aula-course')) return;
    const courseId = body.dataset.courseId;
    const currentFile = window.location.pathname.split('/').pop() || '';
    const stored = readSession();
    if (!stored) {
      const next = /^[a-z0-9-]+\.html$/i.test(currentFile) ? currentFile : '';
      window.location.replace(`aula-virtual.html?login=1${next ? `&next=${encodeURIComponent(next)}` : ''}`);
      return;
    }

    // Si el curso ya está en la sesión firmada, mostramos la página inmediatamente.
    // La revalidación ocurre después y no bloquea la interfaz.
    if (courseId && hasCourse(stored, courseId)) {
      // Los enlaces históricos siguen existiendo, pero si SIRA ya migró el curso
      // a la gestión dinámica redirigimos de forma transparente al nuevo contenido.
      if (redirectLegacyPageToDynamic(stored, courseId)) return;
      enhanceCourseHeader(stored);
      mountCourseStatusNotice(courseId);
      replaceInactiveLinks();
      body.classList.remove('auth-pending');
      body.classList.add('auth-ready');

      if (!isSessionFresh(stored)) {
        runCourseCheckInBackground(async () => {
          const refreshed = await refreshSession(stored, { force: true });
          if (refreshed.ok) {
            if (!hasCourse(refreshed.session, courseId)) window.location.replace('aula-virtual.html?error=sin-acceso');
          } else if (isDefinitiveSessionFailure(refreshed)) {
            clearSession();
            window.location.replace('aula-virtual.html?error=sesion');
          }
        });
      }
      return;
    }

    // Caso poco frecuente: el curso pudo asignarse después de crear la sesión local.
    // Revalidamos una sola vez antes de negar el acceso.
    const refreshed = await refreshSession(stored, { force: true });
    if (!refreshed.ok) {
      if (isDefinitiveSessionFailure(refreshed)) clearSession();
      window.location.replace('aula-virtual.html?error=sesion');
      return;
    }
    if (!courseId || !hasCourse(refreshed.session, courseId)) {
      window.location.replace('aula-virtual.html?error=sin-acceso');
      return;
    }
    if (redirectLegacyPageToDynamic(refreshed.session, courseId)) return;
    enhanceCourseHeader(refreshed.session);
    mountCourseStatusNotice(courseId);
    replaceInactiveLinks();
    body.classList.remove('auth-pending');
    body.classList.add('auth-ready');
  }


  window.AltumAuth = Object.freeze({
    authenticate,
    refreshSession,
    fetchCourse,
    fetchCourseServices,
    adoptVerifiedCourseUser,
    fetchAdditionalMaterial,
    fetchSessionMaterial,
    fetchCertificate,
    fetchEvaluation: (courseId,evaluationId) => requestSira('aulaEvaluationAccess', {token:readSession()?.token||'',courseId,evaluationId}),
    clearSession,
    getSession: readSession,
    isSessionFresh,
    isDefinitiveSessionFailure,
    hasCourse,
    getCourseCatalog,
    getStaticCourse,
    mountUserMenu
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', guardCoursePage, { once: true });
  else guardCoursePage();
})();
