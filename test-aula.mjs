import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const root = new URL('./', import.meta.url);
const productionScripts = ['aula-datos.js', 'aula-config.js', 'aula-auth.js'];
const rosterText = await readFile(new URL('alumnos-accesos.csv', root), 'utf8');
const summary = JSON.parse(await readFile(new URL('resumen-integracion-alumnos.json', root), 'utf8'));
const portalStyles = await readFile(new URL('aula-estilos.css', root), 'utf8');
await readFile(new URL('cielo.jpg', root));
assert.match(portalStyles, /url\(["']\.\/cielo\.jpg\?v=20260807-unificado["']\)/, 'El login debe utilizar la versión unificada de cielo.jpg como imagen de fondo');

function parseCsv(source) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const text = source.replace(/^\uFEFF/, '');
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') quoted = false;
      else cell += character;
    } else if (character === '"') quoted = true;
    else if (character === ',') {
      row.push(cell);
      cell = '';
    } else if (character === '\n') {
      row.push(cell.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      cell = '';
    } else cell += character;
  }
  if (cell || row.length) {
    row.push(cell.replace(/\r$/, ''));
    rows.push(row);
  }
  return rows.filter((values) => values.some(Boolean));
}

const rosterRows = parseCsv(rosterText).slice(1);
const historicalCourses = new Map();
for (const [dni, , courseId] of rosterRows) {
  if (!historicalCourses.has(dni)) historicalCourses.set(dni, new Set());
  historicalCourses.get(dni).add(courseId);
}
const demoRoster = new Map([...historicalCourses.values()].map((courses, index) => [
  String(91000000 + index), courses
]));
const masterDni = '90000000';
const demoToken = dni => 'local-token-' + dni;


async function createDom(htmlFile, scripts, session = null) {
  const html = await readFile(new URL(htmlFile, root), 'utf8');
  const dom = new JSDOM(html, {
    pretendToBeVisual: true,
    runScripts: 'outside-only',
    url: `https://aula.altumlumen.test/${htmlFile}`
  });
  // Exercise the current Apps Script form bridge with synthetic identities only.
  const { window } = dom;
  const replySources = { aulaAuth: 'SIRA_AULA_AUTH', aulaSession: 'SIRA_AULA_SESSION' };
  window.HTMLFormElement.prototype.submit = function () {
    const fields = Object.fromEntries(new window.FormData(this));
    assert.ok(replySources[fields.action], 'El aula debe usar un puente permitido.');
    const dni = fields.action === 'aulaSession'
      ? String(fields.token).replace(/^local-token-/, '')
      : fields.dni;
    const master = dni === masterDni;
    const courses = master ? window.ALTUM_COURSES.map(course => course.id) : [...(demoRoster.get(dni) || [])];
    const valid = (fields.action === 'aulaSession' ? fields.token === demoToken(dni) : fields.password === dni)
      && courses.length > 0;
    const user = { dni, studentCode: demoToken(dni), name: 'Usuario de prueba', role: master ? 'master' : 'student', courses };
    window.dispatchEvent(new window.MessageEvent('message', {
      origin: 'https://script.google.com',
      data: {
        source: replySources[fields.action],
        requestId: fields.requestId,
        payload: valid ? { ok: true, user, token: demoToken(dni) } : { ok: false, message: 'Credenciales inválidas.' }
      }
    }));
  };
  if (session) window.sessionStorage.setItem('altum_aula_session_v7', JSON.stringify(session));
  for (const script of scripts) {
    const source = await readFile(new URL(script, root), 'utf8');
    dom.window.eval(source);
  }
  dom.window.document.dispatchEvent(new dom.window.Event('DOMContentLoaded', { bubbles: true }));
  await new Promise((resolvePromise) => dom.window.setTimeout(resolvePromise, 10));
  return dom;
}

const authDom = await createDom('aula-virtual.html', productionScripts);
const wrongLogin = await authDom.window.AltumAuth.authenticate(masterDni, '00000000');
assert.equal(wrongLogin.ok, false, 'Las credenciales incorrectas deben rechazarse');
assert.equal(authDom.window.AltumAuth.getSession(), null, 'Un intento fallido no debe crear sesión');

const masterLogin = await authDom.window.AltumAuth.authenticate(masterDni, masterDni);
assert.equal(masterLogin.ok, true, 'El usuario maestro debe iniciar sesión');

const courseCatalog = authDom.window.ALTUM_COURSES.map((course) => ({
  id: course.id,
  file: course.file,
  flyer: course.flyer,
  status: course.status,
  sessionCount: course.sessionCount
}));
const openCourses = courseCatalog.filter((course) => course.status === 'Abierto');
const closedCourses = courseCatalog.filter((course) => course.status === 'Cerrado');
const catalogCourseIds = new Set(courseCatalog.map((course) => course.id));

assert.deepEqual(new Set(masterLogin.session.courses), catalogCourseIds, 'El maestro recibe todas las aulas del catálogo.');
assert.ok(openCourses.length > 0 && closedCourses.length > 0, 'El catálogo conserva aulas activas y archivadas.');
assert.ok(openCourses.every((course) => course.sessionCount === 4), 'Cada curso abierto debe declarar cuatro sesiones');
assert.ok(closedCourses.every((course) => authDom.window.AltumAuth.hasCourse(masterLogin.session, course.id)), 'La etiqueta Cerrado no debe bloquear los cursos asignados al maestro');

assert.ok(rosterRows.length >= summary.activeAssignmentRows, 'El padrón conserva al menos el tamaño del corte histórico.');
assert.ok(rosterRows.every(row => /^\d{8}$/.test(row[0])), 'Todos los identificadores deben conservar ocho dígitos.');
assert.ok(rosterRows.every(row => catalogCourseIds.has(row[2]) && row[4] === 'activo'), 'Cada matrícula activa debe corresponder a un aula del catálogo.');
assert.equal([...demoRoster.values()].reduce((total, courses) => total + courses.size, 0), rosterRows.length, 'El padrón no debe duplicar una matrícula del mismo alumno y curso.');

const [studentDni, studentCourses] = [...demoRoster.entries()].find(([, courseIds]) => courseIds.size > 1);
const studentLogin = await authDom.window.AltumAuth.authenticate(studentDni, studentDni);
assert.equal(studentLogin.ok, true, 'Un DNI matriculado debe iniciar sesión usando el mismo DNI como contraseña');
assert.deepEqual(new Set(studentLogin.session.courses), studentCourses, 'El alumno debe recibir todos y únicamente sus cursos asignados');

const archiveIds = new Set(closedCourses.map(course => course.id));
const extendedAssignment = [...demoRoster].find(([, courses]) =>
  courses.size >= 3 && [...courses].some(id => archiveIds.has(id))
);
assert.ok(extendedAssignment, 'El padrón conserva matrículas múltiples con al menos un aula en el archivo.');
const [assignedDni, extendedCourses] = extendedAssignment;
const extendedLogin = await authDom.window.AltumAuth.authenticate(assignedDni, assignedDni);
assert.deepEqual(new Set(extendedLogin.session.courses), extendedCourses);

let missingDni = '99999999';
while (demoRoster.has(missingDni)) missingDni = String(Number(missingDni) - 1).padStart(8, '0');
const missingLogin = await authDom.window.AltumAuth.authenticate(missingDni, missingDni);
assert.equal(missingLogin.ok, false, 'Un DNI no matriculado debe quedar bloqueado');

for (const [dni, expectedCourses] of demoRoster) {
  const login = await authDom.window.AltumAuth.authenticate(dni, dni);
  assert.equal(login.ok, true, `El DNI ${dni} debe iniciar sesión con su credencial actualizada`);
  assert.deepEqual(new Set(login.session.courses), expectedCourses, `El DNI ${dni} debe recibir únicamente sus aulas asignadas`);
}

assert.equal(summary.sourceAcademicRows, 190, 'El resumen debe revisar las 190 filas académicas del SIRA');
assert.equal(summary.sourceRowsMappedToCatalog, 190, 'Todas las filas académicas deben quedar asociadas a un aula');
assert.equal(summary.activeAssignmentRows, 186, 'El resumen debe reconciliar las 186 asignaciones deduplicadas');
assert.equal(summary.uniqueUsers, 170, 'El resumen debe reconciliar los 170 usuarios con DNI válido');
assert.equal(summary.rowsWithoutUsableDni, 1, 'Debe quedar registrada una matrícula histórica sin DNI utilizable');
assert.deepEqual(summary.courseCounts, {
  'ia-derecho-4ta': 19,
  'formulacion-inversiones-publicas-ia': 32,
  'gestion-servicio-serenazgo-municipal': 13,
  'ia-derecho-3ra': 3,
  'ia-derecho-2da': 42,
  'ia-derecho-1ra': 15,
  'pae-gerencia-seguridad-criminologia': 4,
  'orden-interno-seguridad-ciudadana': 34,
  'direccion-gestion-seguridad-ciudadana': 20,
  'interculturalidad-convivencia-desarrollo-social': 1,
  'proyectos-inversion-publica-ia': 3
}, 'Los conteos por aula deben coincidir con el SIRA');
authDom.window.close();

const masterSession = masterLogin.session;
const dashboardDom = await createDom('aula-virtual.html', [...productionScripts, 'aula-portal.js'], masterSession);
assert.equal(dashboardDom.window.document.getElementById('dashboardView').hidden, false, 'La sesión debe mostrar Mis cursos');
assert.equal(dashboardDom.window.document.querySelectorAll('.portal-course-card').length, courseCatalog.length, 'El maestro debe ver todas las aulas del catálogo');
assert.equal(dashboardDom.window.document.querySelectorAll('.portal-status.is-active').length, openCourses.length, 'Las tarjetas activas deben mostrarse abiertas');
assert.equal(dashboardDom.window.document.querySelectorAll('.portal-status.is-closed').length, closedCourses.length, 'Los cursos anteriores deben conservar la etiqueta Cerrado');
assert.equal(dashboardDom.window.document.querySelectorAll('.portal-course-archive a.portal-course-link').length, closedCourses.length, 'Cada curso cerrado conserva su enlace al archivo académico');
assert.ok([...dashboardDom.window.document.querySelectorAll('.portal-course-link')].every(link => link.getAttribute('href') && link.hash !== '#'), 'Todos los cursos deben conservar un enlace de ingreso');
assert.ok(dashboardDom.window.document.querySelector('.aula-logout'), 'El menú debe permitir cerrar sesión');
dashboardDom.window.close();

const studentDom = await createDom('aula-virtual.html', [...productionScripts, 'aula-portal.js'], studentLogin.session);
assert.equal(studentDom.window.document.querySelectorAll('.portal-course-card').length, studentCourses.size, 'El alumno debe ver todos y únicamente sus cursos');
studentDom.window.close();

const extendedDom = await createDom('aula-virtual.html', [...productionScripts, 'aula-portal.js'], extendedLogin.session);
assert.equal(extendedDom.window.document.querySelectorAll('.portal-course-card').length, extendedCourses.size, 'El alumno debe ver exactamente sus cursos en Mis cursos');
assert.equal(extendedDom.window.document.querySelectorAll('.portal-course-archive').length, [...extendedCourses].filter(id => archiveIds.has(id)).length, 'Las matrículas finalizadas deben aparecer en el archivo');
extendedDom.window.close();

for (const course of courseCatalog) {
  await readFile(new URL(course.flyer, root));
  await readFile(new URL(course.file, root));
}

let scheduledResourceCount = 0;
for (const course of openCourses) {
  const courseDom = await createDom(course.file, productionScripts, masterSession);
  assert.equal(courseDom.window.document.body.dataset.courseId, course.id, `${course.file} debe proteger el curso correcto`);
  assert.ok(courseDom.window.document.body.classList.contains('auth-ready'), `${course.file} debe quedar visible para el maestro`);
  assert.ok(courseDom.window.document.querySelectorAll('.course-session').length >= course.sessionCount, course.file + ' debe contener las sesiones anunciadas y puede incluir recursos adicionales');
  assert.equal(courseDom.window.document.querySelectorAll('a[href="#"]').length, 0, `${course.file} no debe contener botones falsos`);
  assert.equal(courseDom.window.document.querySelector('.aula-nav-link')?.textContent.trim(), 'Mis cursos', `${course.file} debe incluir Mis cursos`);
  assert.ok(courseDom.window.document.querySelector('.aula-logout'), `${course.file} debe incluir cerrar sesión`);
  scheduledResourceCount += courseDom.window.document.querySelectorAll('.aula-resource-status').length;
  courseDom.window.close();
}
assert.ok(scheduledResourceCount > 0, 'Los recursos programados mantienen su estado visible');

for (const course of closedCourses) {
  const html = await readFile(new URL(course.file, root), 'utf8');
  const closedDom = await createDom(course.file, productionScripts, masterSession);
  assert.equal(closedDom.window.document.body.dataset.courseId, course.id, `${course.file} debe conservar su identificador`);
  assert.match(html, /Cerrado/, `${course.file} debe indicar estado cerrado`);
  assert.ok(closedDom.window.document.body.classList.contains('auth-ready'), `${course.file} debe permitir el ingreso cuando está asignado`);
  assert.ok(closedDom.window.document.querySelector('.aula-course-ended-notice'), `${course.file} debe mostrar el aviso de programa finalizado`);
  assert.equal(closedDom.window.document.querySelectorAll('a[href="#"]').length, 0, `${course.file} no debe conservar botones falsos después de cargar`);
  closedDom.window.close();
}

console.log('Aula Virtual: ' + demoRoster.size + ' identidades de prueba, ' + rosterRows.length + ' asignaciones y ' + courseCatalog.length + ' aulas verificadas mediante el puente actual.');
