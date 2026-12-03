import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const portal = 'centro-formacion';
const base = 'https://altumlumen-design.github.io/Altum-Lumen-centro-formacion/';
const script = readFileSync(new URL('./tramites-centro.js', import.meta.url), 'utf8');
const receipt = { expediente: 'EXP-2026-000001', date: '03/12/2026 10:00' };
const challenge = { token: 'prueba-local', question: '4 + 2', portal };
const files = [];

async function until(predicate) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.ok(predicate(), 'La interfaz no alcanzó el estado esperado');
}

function openPage(path, respond) {
  const url = new URL(path, base);
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const dom = new JSDOM(source, { url: url.href, runScripts: 'outside-only' });
  const { window } = dom;
  const { document } = window;
  const requests = [];
  const downloads = [];
  window.HTMLAnchorElement.prototype.click = function () { downloads.push(this.download); };
  window.fetch = async (endpoint, options) => {
    const payload = JSON.parse(options.body);
    requests.push(payload);
    assert.match(endpoint, /^https:\/\/script\.google\.com\/macros\//);
    assert.equal(options.credentials, 'omit');
    assert.equal(payload.protocol, 'sgd-mpv-v1');
    assert.equal(payload.portal, portal);
    const data = await respond(payload);
    return { json: async () => ({ ok: true, data }) };
  };
  window.URL.createObjectURL = blob => {
    files.push({ blob, window });
    return 'blob:test-acuse';
  };
  window.URL.revokeObjectURL = () => {};
  window.eval(script);

  assert.equal(document.querySelector('link[rel=canonical]').href, url.href);
  for (const link of document.querySelectorAll('a[href]')) {
    assert.ok(link.href.startsWith(base), link.href);
    const path = new URL(link.href).pathname.slice(new URL(base).pathname.length);
    assert.ok(existsSync(new URL(path || 'index.html', import.meta.url)), link.href);
  }

  return { window, document, requests, downloads, form: document.querySelector('form') };
}

function fill(page, values) {
  for (const [key, value] of Object.entries(values)) {
    const control = page.form.elements[key];
    control.value = value;
    control.dispatchEvent(new page.window.Event('change', { bubbles: true }));
  }
}

function setFile(page, selector, fileName) {
  const input = page.document.querySelector(selector);
  const pdf = new page.window.File(['%PDF-1.4\narchivo de prueba'], fileName, { type: 'application/pdf' });
  Object.defineProperty(input, 'files', { configurable: true, value: [pdf] });
  input.dispatchEvent(new page.window.Event('change', { bubbles: true }));
}

function submit(page) {
  page.form.dispatchEvent(new page.window.Event('submit', { bubbles: true, cancelable: true }));
}

const contact = {
  person: 'natural',
  name: 'Prueba Local',
  email: 'prueba@example.invalid',
  confirmEmail: 'prueba@example.invalid',
  idNumber: '12345678',
  address: 'Datos de prueba',
  phone: '123456789',
  subject: 'Asunto de prueba',
  detail: 'Detalle de prueba',
  answer: '6'
};

const mesa = openPage('mesa-de-partes.html', async ({ action }) => {
  if (action === 'challenge') return challenge;
  if (action === 'begin') return { state: 'PENDIENTE', files: [] };
  if (action === 'upload') return {};
  if (action === 'commit') {
    if (mesa.requests.filter(request => request.action === 'commit').length === 1) throw Error('Fallo de red simulado');
    return receipt;
  }
  assert.fail(action);
});
await until(() => !mesa.document.querySelector('#send').disabled);
fill(mesa, { ...contact, docType: 'Otro', other: 'Acta de prueba' });
mesa.form.elements.privacyConsent.checked = true;
mesa.form.elements.emailNotifications.checked = true;
setFile(mesa, '#principal', 'documento.pdf');
setFile(mesa, '#annex', 'anexo-1.pdf');
setFile(mesa, '#annex', 'anexo-2.pdf');
mesa.document.querySelector('#files button').click();
assert.ok(!mesa.document.querySelector('#files').textContent.includes('anexo-1.pdf'));
submit(mesa);
await until(() => mesa.document.querySelector('#send').textContent === 'Confirmar registro');
assert.deepEqual(mesa.requests.map(({ action }) => action), ['challenge', 'begin', 'upload', 'upload', 'commit']);
const begin = mesa.requests[1];
assert.equal(begin.data.kind, 'mesa');
assert.equal(begin.data.other, 'Acta de prueba');
assert.deepEqual(begin.files.map(({ name }) => name), ['documento.pdf', 'anexo-2.pdf']);
submit(mesa);
await until(() => mesa.form.hidden);
assert.equal(mesa.requests.at(-1).id, begin.id);
assert.equal(mesa.requests.at(-1).password, begin.password);
assert.equal(mesa.document.querySelector('#result .button').download, 'Acuse-EXP-2026-000001.pdf');
assert.equal(mesa.document.querySelector('#result .actions a:not(.button)').href, new URL('consultar-expediente.html', base).href);
const pdf = await new Promise((resolve, reject) => {
  const { blob, window } = files[0];
  const reader = new window.FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = reject;
  reader.readAsText(blob);
});
assert.match(pdf, /CENTRO DE FORMACI\\323N Y CAPACITACI\\323N PROFESIONAL/);
assert.ok(pdf.includes(new URL('consultar-expediente.html', base).href));
mesa.window.close();

const libro = openPage('libro-de-reclamaciones.html', async ({ action }) => {
  if (action === 'config') return { portal, provider: 'Domicilio simulado' };
  if (action === 'challenge') return challenge;
  if (action === 'begin') return { state: 'PENDIENTE', files: [] };
  if (action === 'commit') return receipt;
  if (action === 'complaintCopy') return {
    name: 'Hoja-de-Reclamacion-EXP-2026-000001.pdf',
    base64: Buffer.from('%PDF-1.4\narchivo de prueba').toString('base64')
  };
  assert.fail(action);
});
await until(() => !libro.document.querySelector('#send').disabled);
assert.equal(libro.document.querySelector('#provider-address').textContent, 'Domicilio simulado');
const notApplicable = libro.form.elements.productType.querySelector('option[value="No aplica"]');
assert.ok(notApplicable.disabled);
fill(libro, { ...contact, claimType: 'Queja', productType: 'No aplica', product: 'Atención del Centro', request: 'Pedido de prueba' });
assert.ok(!notApplicable.disabled);
libro.form.elements.privacyConsent.checked = true;
libro.form.elements.emailNotifications.value = 'no';
assert.ok(libro.form.elements.product.required);
submit(libro);
await until(() => libro.form.hidden);
assert.deepEqual(libro.requests.map(({ action }) => action), ['config', 'challenge', 'begin', 'commit']);
const bookCase = libro.requests[2];
assert.equal(bookCase.data.kind, 'libro');
assert.equal(bookCase.data.claimType, 'Queja');
assert.equal(bookCase.data.channel, 'oficial');
assert.equal(bookCase.data.productType, 'No aplica');
assert.equal(bookCase.data.product, 'Atención del Centro');
assert.equal(bookCase.data.request, 'Pedido de prueba');
assert.equal(bookCase.data.emailNotifications, 'no');
assert.equal(bookCase.data.privacyConsent, 'si');
assert.match(libro.document.querySelector('#result').textContent, /Domicilio consignado/);
libro.document.querySelector('#result button').click();
await until(() => libro.downloads.length);
assert.equal(libro.requests.at(-1).id, bookCase.id);
assert.equal(libro.requests.at(-1).password, bookCase.password);
assert.deepEqual(libro.downloads, ['Hoja-de-Reclamacion-EXP-2026-000001.pdf']);
libro.window.close();

const unavailableLibro = openPage('libro-de-reclamaciones.html', async () => ({ portal, provider: '' }));
await until(() => unavailableLibro.document.querySelector('#service-status').textContent.includes('no está disponible'));
assert.ok(unavailableLibro.form.hidden);
assert.deepEqual(unavailableLibro.requests.map(({ action }) => action), ['config']);
unavailableLibro.window.close();

const track = openPage('consultar-expediente.html', async ({ action }) => {
  if (action === 'challenge') return challenge;
  if (action === 'track') return {
    expediente: receipt.expediente,
    status: 'Registrado',
    offices: ['Dirección Académica'],
    events: [{ status: 'Recibido', date: '03/12/2026' }]
  };
  assert.fail(action);
});
await until(() => !track.document.querySelector('#send').disabled);
fill(track, { expediente: receipt.expediente, password: '1234-5678-9012', answer: '6' });
track.document.querySelector('#toggle-password').click();
assert.equal(track.form.elements.password.type, 'text');
submit(track);
await until(() => !track.document.querySelector('#result').hidden);
assert.match(track.document.querySelector('#result').textContent, /Dirección Académica/);
assert.match(track.document.querySelector('#result').textContent, /Recibido · 03\/12\/2026/);
assert.equal(track.form.elements.password.value, '');
track.window.close();

const wrongPortal = openPage('consultar-expediente.html', async () => ({ token: 'otro-canal', question: '4 + 2' }));
await until(() => !wrongPortal.document.querySelector('#service-status').hidden);
assert.ok(wrongPortal.document.querySelector('#send').disabled);
submit(wrongPortal);
assert.deepEqual(wrongPortal.requests.map(({ action }) => action), ['challenge']);
wrongPortal.window.close();

console.log('Mesa de Partes, Libro de Reclamaciones y consulta del Centro verificados con respuestas simuladas.');
