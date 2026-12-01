const divider = document.querySelector('#divider'),
  stage = document.querySelector('.stage');
divider.hidden = false;
document.querySelector('.slide-hint').hidden = false;
divider.addEventListener('input', () => stage.style.setProperty('--split', divider.value + '%'));
const buttons = [...document.querySelectorAll('[data-filter]')],
  cards = [...document.querySelectorAll('.project')];
const query = document.querySelector('#query'),
  empty = document.querySelector('#empty'),
  match = document.querySelector('#match');
document.querySelector('.filters').hidden = false;
document.querySelector('.search').hidden = false;
let current = 'all';
const normalize = (s) => s.normalize('NFKC').toLocaleLowerCase().trim();
function show() {
  const terms = normalize(query.value).split(/\s+/).filter(Boolean);
  let count = 0;
  for (const card of cards) {
    const category = current === 'all' || card.dataset.category === current;
    const words = normalize(card.dataset.search);
    card.hidden = !(category && terms.every((t) => words.includes(t)));
    if (!card.hidden) count++;
  }
  for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.filter === current));
  empty.hidden = count !== 0;
  match.textContent = count + ' ' + match.dataset.unit;
}
for (const b of buttons)
  b.addEventListener('click', () => {
    current = b.dataset.filter;
    show();
  });
query.addEventListener('input', show);
document.querySelector('#reset').addEventListener('click', () => {
  current = 'all';
  query.value = '';
  show();
  query.focus();
});
// A verification-row link must still work when its project is filtered out.
for (const anchor of document.querySelectorAll('#verification a[href^="#project-"]')) {
  anchor.addEventListener('click', () => {
    const card = document.querySelector(anchor.hash);
    if (card?.hidden) {
      current = 'all';
      query.value = '';
      show();
    }
  });
}
show();
