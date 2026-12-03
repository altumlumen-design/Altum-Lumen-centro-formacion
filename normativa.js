const controls = document.querySelector('[data-resolution-filters]');
const search = controls.querySelector('input');
const year = controls.querySelector('select');
const clear = controls.querySelector('[data-clear-resolution-filters]');
const status = document.querySelector('[data-resolution-status]');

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
  text: normalizeSearch(row.textContent)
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

  status.textContent = visible === 0
    ? 'No se encontraron resoluciones para esta búsqueda.'
    : `Mostrando ${visible} de ${entries.length} resoluciones.`;
}

search.addEventListener('input', filterResolutions);
year.addEventListener('change', filterResolutions);
clear.addEventListener('click', () => {
  search.value = '';
  year.value = '';
  filterResolutions();
  search.focus();
});
controls.hidden = false;
filterResolutions();
