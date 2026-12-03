const controls = document.querySelector('[data-resolution-filters]');
const search = controls.querySelector('input');
const year = controls.querySelector('select');
const clear = controls.querySelector('[data-clear-resolution-filters]');
const status = document.querySelector('[data-resolution-status]');
const sections = document.querySelectorAll('[data-resolution-group]');
const index = document.querySelector('.legal-index');

function normalizeSearch(text) {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const entries = Array.from(document.querySelectorAll('[data-resolution]'), (row) => ({
  row,
  year: row.querySelector('time').dateTime.slice(0, 4),
  text: normalizeSearch(row.querySelector('.legal-record-copy').textContent)
}));

function filterResolutions() {
  const terms = normalizeSearch(search.value).split(/\s+/).filter(Boolean);
  let visible = 0;

  for (const entry of entries) {
    const matchesYear = !year.value || entry.year === year.value;
    const matchesText = terms.every((term) => entry.text.includes(term));
    entry.row.hidden = !(matchesYear && matchesText);
    visible += Number(!entry.row.hidden);
  }

  for (const section of sections) {
    section.hidden = !section.querySelector('[data-resolution]:not([hidden])');
  }

  status.textContent = visible === 0
    ? 'No se encontraron resoluciones para esta búsqueda.'
    : visible === entries.length
      ? ''
      : `Mostrando ${visible} de ${entries.length} resoluciones.`;
}

function clearFilters() {
  search.value = '';
  year.value = '';
  filterResolutions();
}

controls.addEventListener('submit', (event) => event.preventDefault());
search.addEventListener('input', filterResolutions);
year.addEventListener('change', filterResolutions);
clear.addEventListener('click', () => {
  clearFilters();
  search.focus();
});
index.addEventListener('click', (event) => {
  const link = event.target.closest('a');
  const section = link && document.getElementById(link.hash.slice(1));
  if (section?.closest('[hidden]')) clearFilters();
});
controls.hidden = false;
filterResolutions();
