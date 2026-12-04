import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const root = new URL('./', import.meta.url);
const read = name => readFileSync(new URL(name, root), 'utf8');
const frontend = read('portal-cf-2026.js');
const pages = [];

function openPage(file) {
  const dom = new JSDOM(read(file), {
    url: 'https://centro.test/' + file,
    pretendToBeVisual: true,
    runScripts: 'outside-only'
  });
  pages.push(dom);
  const { window } = dom;
  window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  window.eval(frontend);
  return window.document;
}

try {
  const home = openPage('index.html');
  const vite = read('vite.config.js');
  const routes = [
    'oferta-academica.html', 'docentes.html', 'convenios.html', 'publicaciones.html', 'institucion.html',
    'aula-virtual.html', 'verificacion.html', 'normativa.html', 'mesa-de-partes.html', 'libro-de-reclamaciones.html'
  ];
  for (const route of routes) {
    assert.ok(home.querySelector('a[href="' + route + '"]'), 'Falta un enlace a ' + route);
    assert.ok(vite.includes("'" + route + "'"), 'Falta la entrada de compilación de ' + route);
    assert.ok(existsSync(new URL(route, root)), 'Falta el archivo de ' + route);
  }
  assert.ok(vite.includes("'directorio-expertos.html'"));
  const dock = home.querySelector('.academic-dock');
  assert.ok(dock.querySelector('[href="aula-virtual.html"]'));
  assert.ok(dock.querySelector('[href="verificacion.html"]'));
  assert.match(dock.querySelector('a.whatsapp').href, /^https:\/\/wa\.me\/51928928767/);

  const toggle = home.querySelector('.menu-toggle');
  const drawer = home.querySelector('.mobile-drawer');
  toggle.click();
  assert.ok(home.body.classList.contains('menu-open'));
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(drawer.getAttribute('aria-hidden'), 'false');
  home.querySelector('.mobile-overlay').click();
  assert.ok(!home.body.classList.contains('menu-open'));
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(drawer.getAttribute('aria-hidden'), 'true');

  const offer = openPage('oferta-academica.html');
  const levels = [...offer.querySelectorAll('[data-program]')];
  assert.equal(levels.length, 6);
  const executive = levels.find(button => button.textContent.includes('Programa Ejecutivo'));
  assert.ok(executive);
  executive.click();
  assert.equal(executive.getAttribute('aria-selected'), 'true');
  assert.match(offer.querySelector('[data-detail-title]').textContent, /Programa Ejecutivo/);
  assert.match(offer.querySelector('[data-detail-hours]').textContent, /90 a 180 horas/);

  const institution = openPage('institucion.html');
  const authoritiesTab = institution.querySelector('[data-tab="autoridades"]');
  authoritiesTab.click();
  const authorities = [...institution.querySelectorAll('[data-panel="autoridades"] [data-authority-open]')];
  assert.equal(authorities.length, 3);
  const director = authorities.find(button => button.dataset.role === 'Director Académico');
  assert.match(director.dataset.resolution, /00018-2026-AL\/GG/);
  const secretary = authorities.find(button => button.dataset.email === 'secretariageneral.altumlumen@gmail.com');
  assert.match(secretary.dataset.role, /Secretar(io|ía) General/);
  assert.match(secretary.dataset.resolution, /00025-2026-AL\/GG/);
  director.click();
  assert.ok(institution.querySelector('#authorityModal').hasAttribute('open'));

  const publications = openPage('publicaciones.html');
  const items = [...publications.querySelectorAll('main .editorial-feature, main .news-card, main .editorial-card, main .editorial-link')];
  assert.equal(items.length, 6);
  for (const item of items) {
    const image = item.querySelector('img');
    assert.ok(image?.alt);
    assert.ok(existsSync(new URL(image.getAttribute('src'), root)));
  }

  const portalStyles = read('portal-cf-2026.css');
  assert.match(portalStyles, /font-family:\s*Inter/);
  assert.match(portalStyles, /url\(["']?cielo\.jpg["']?\)/);
  assert.ok(existsSync(new URL('cielo.jpg', root)));
  const verification = read('verificacion.html');
  assert.doesNotMatch(verification, /Base p[uú]blica cargada correctamente|\/ decoding=/i);
  console.log('Portal: oferta, autoridades, publicaciones, trámites y navegación adaptable del sitio vigente verificados.');
} finally {
  for (const dom of pages) dom.window.close();
}
