/* ============================================================
   Sales Follow-up Cockpit — MVP
   Persoonlijke sales-executie cockpit. Geen CRM.
   Draait om het VOLGEND CONTACTMOMENT (next contact date).
   Opslag: localStorage (later evt. te vervangen door Supabase).
   ============================================================ */

'use strict';

const STORAGE_KEY = 'sales-cockpit-tasks-v1';

/* Labels voor weergave */
const ACTION_LABELS = {
  bellen: 'Bellen',
  mail: 'Offerte opvolgen per mail',
  anders: 'Anders',
};

const STATUS_LABELS = {
  open: 'Open',
  wachten: 'Wachten',
  opgevolgd: 'Opgevolgd',
  gewonnen: 'Gewonnen',
  verloren: 'Verloren',
  gedaan: 'Opgevolgd', // fallback voor oude data
};

/* Uitkomsten bij het opvolgen van een taak.
   closeStatus = status die de HUIDIGE taak krijgt (afgehandeld).
   Alles behalve gewonnen/verloren vereist een nieuw contactmoment. */
const OUTCOMES = {
  contact: { label: 'Contact gehad', closeStatus: 'opgevolgd' },
  geen: { label: 'Geen contact', closeStatus: 'opgevolgd' },
  offerte: { label: 'Offerte opgevolgd', closeStatus: 'opgevolgd' },
  wacht: { label: 'Wacht op klant', closeStatus: 'opgevolgd' },
  gewonnen: { label: 'Gewonnen', closeStatus: 'gewonnen' },
  verloren: { label: 'Verloren', closeStatus: 'verloren' },
};

/* Statussen die een taak als "afgehandeld" beschouwen */
const CLOSED_STATUSES = ['opgevolgd', 'gewonnen', 'verloren'];

/* ---------- Data laag ----------
   De enige plek die met opslag praat. Voor een latere Supabase-migratie
   hoeven alleen load()/save() async te worden; de rest blijft ongemoeid. */

const store = {
  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return parsed.map(migrate);
    } catch (e) {
      console.error('Kon taken niet laden:', e);
      return [];
    }
  },
  save(tasks) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  },
};

/* Migreer oude taken naar het nieuwe model, zodat bestaande data blijft werken. */
function migrate(t) {
  const actionMap = { reminder: 'mail', offerte: 'mail', wachten: 'anders', handmatig: 'anders' };
  if (actionMap[t.action]) t.action = actionMap[t.action];
  if (!['bellen', 'mail', 'anders'].includes(t.action)) t.action = 'anders';
  if (t.status === 'gedaan') t.status = 'opgevolgd';
  if (!('appointment' in t)) t.appointment = '';
  if (!('outcome' in t)) t.outcome = null;
  return t;
}

let tasks = store.load();

/* ---------- Datum helpers ---------- */

/** Lokale datum als YYYY-MM-DD (zonder tijdzone-gedoe). */
function todayISO() {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

function addDaysISO(iso, days) {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + days);
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

/** Verschil in hele dagen tussen twee ISO-datums (b - a). */
function daysBetween(aISO, bISO) {
  const a = new Date(aISO + 'T00:00:00');
  const b = new Date(bISO + 'T00:00:00');
  return Math.round((b - a) / 86400000);
}

function formatDue(iso) {
  const diff = daysBetween(todayISO(), iso);
  const d = new Date(iso + 'T00:00:00');
  const nice = d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
  if (diff === 0) return `Vandaag (${nice})`;
  if (diff === 1) return `Morgen (${nice})`;
  if (diff === -1) return `Gisteren (${nice})`;
  if (diff < 0) return `${nice} — ${Math.abs(diff)} dagen te laat`;
  return `${nice} (over ${diff} dagen)`;
}

function uid() {
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
}

/* ---------- Classificatie in secties ---------- */

function isOpen(task) {
  return !CLOSED_STATUSES.includes(task.status);
}

/**
 * Bepaalt in welke sectie een taak valt, puur op basis van het
 * volgend contactmoment (due). Afgehandeld vandaag -> "opgevolgd".
 */
function classify(task) {
  const today = todayISO();
  if (CLOSED_STATUSES.includes(task.status)) {
    return task.closedDate === today ? 'opgevolgd' : 'archief';
  }
  const diff = daysBetween(today, task.due);
  if (diff < 0) return 'telaat';
  if (diff === 0) return 'vandaag';
  if (diff === 1) return 'morgen';
  if (diff <= 7) return 'week';
  return 'later';
}

const SECTIONS = [
  { key: 'telaat', title: 'Te laat', modifier: 'overdue', empty: 'Niets te laat. Netjes!' },
  { key: 'vandaag', title: 'Vandaag', modifier: 'today', empty: 'Niks te doen vandaag.' },
  { key: 'morgen', title: 'Morgen', modifier: 'morgen', empty: 'Morgen nog niets gepland.' },
  { key: 'week', title: 'Komende 7 dagen', modifier: 'week', empty: 'Komende week nog leeg.' },
  { key: 'opgevolgd', title: 'Opgevolgd vandaag', modifier: 'opgevolgd', empty: 'Nog niets opgevolgd vandaag.' },
];

/* ---------- Sorteren ----------
   Overal op volgend contactmoment: oudste/eerste datum bovenaan.
   Bij gelijke datum: prioriteit, daarna dealwaarde. In "Te laat" betekent
   dit vanzelf: langst geleden gemiste opvolging staat bovenaan. */

function priorityRank(p) {
  return { hoog: 0, normaal: 1, laag: 2 }[p] ?? 1;
}

function sortByContactMoment(a, b) {
  if (a.due !== b.due) return a.due < b.due ? -1 : 1;
  const p = priorityRank(a.priority) - priorityRank(b.priority);
  if (p !== 0) return p;
  return (b.value || 0) - (a.value || 0);
}

/* ---------- Rendering ---------- */

const board = document.getElementById('board');

function render() {
  const buckets = {};
  SECTIONS.forEach((s) => (buckets[s.key] = []));
  tasks.forEach((t) => {
    const key = classify(t);
    if (buckets[key]) buckets[key].push(t);
  });

  board.innerHTML = '';
  SECTIONS.forEach((section) => {
    const list = buckets[section.key].slice().sort(sortByContactMoment);
    board.appendChild(renderSection(section, list));
  });

  renderStats(buckets);
}

function renderStats(buckets) {
  document.getElementById('stat-today').textContent = buckets.vandaag.length;
  document.getElementById('stat-overdue').textContent = buckets.telaat.length;
  document.getElementById('stat-done').textContent = buckets.opgevolgd.length;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function renderSection(section, list) {
  const wrap = el('section', `section section--${section.modifier}`);

  const header = el('div', 'section__header');
  header.appendChild(el('h2', 'section__title', section.title));
  header.appendChild(el('span', 'section__count', `${list.length}`));
  wrap.appendChild(header);

  if (list.length === 0) {
    wrap.appendChild(el('p', 'section__empty', section.empty));
    return wrap;
  }

  const cards = el('div', 'cards');
  list.forEach((task) => cards.appendChild(renderCard(task)));
  wrap.appendChild(cards);
  return wrap;
}

function renderCard(task) {
  const done = CLOSED_STATUSES.includes(task.status);
  const card = el('div', `card card--prio-${task.priority}${done ? ' card--done' : ''}`);

  const main = el('div', 'card__main');

  const top = el('div', 'card__top');
  top.appendChild(el('span', 'card__company', task.company));
  if (task.value) {
    top.appendChild(el('span', 'card__value', '€ ' + Number(task.value).toLocaleString('nl-NL')));
  }
  main.appendChild(top);

  const meta = el('div', 'card__meta');
  meta.appendChild(el('span', 'badge badge--action', ACTION_LABELS[task.action] || task.action));

  const overdue = isOpen(task) && daysBetween(todayISO(), task.due) < 0;
  meta.appendChild(el('span', `badge badge--due${overdue ? ' badge--overdue' : ''}`, formatDue(task.due)));

  meta.appendChild(el('span', `badge badge--status-${task.status}`, STATUS_LABELS[task.status] || task.status));

  if (task.priority === 'hoog') {
    meta.appendChild(el('span', 'badge badge--prio-hoog', 'Hoog'));
  }
  if (done && task.outcome) {
    meta.appendChild(el('span', 'badge badge--outcome', task.outcome));
  }
  main.appendChild(meta);

  /* Afgesproken tijd / afspraak — opvallend zichtbaar */
  if (task.appointment) {
    main.appendChild(el('div', 'card__appointment', task.appointment));
  }

  if (task.note) {
    main.appendChild(el('div', 'card__note', task.note));
  }

  card.appendChild(main);

  /* Acties */
  const actions = el('div', 'card__actions');
  if (!done) {
    const followBtn = el('button', 'btn btn--done', 'Opgevolgd');
    followBtn.addEventListener('click', () => openFollowup(task.id));
    actions.appendChild(followBtn);

    const noContactBtn = el('button', 'btn', 'Geen contact');
    noContactBtn.addEventListener('click', () => openNoContact(task.id));
    actions.appendChild(noContactBtn);

    const resBtn = el('button', 'btn', 'Nieuwe datum');
    resBtn.addEventListener('click', () => openReschedule(task.id));
    actions.appendChild(resBtn);
  }

  const editBtn = el('button', 'btn btn--ghost', 'Bewerken');
  editBtn.addEventListener('click', () => openEdit(task.id));
  actions.appendChild(editBtn);

  card.appendChild(actions);
  return card;
}

function persist() {
  store.save(tasks);
  render();
}

/** Maakt een nieuwe opvolgtaak met sensibele defaults. */
function newTask(fields) {
  return {
    id: uid(),
    company: '',
    action: 'bellen',
    due: todayISO(),
    status: 'open',
    priority: 'normaal',
    value: null,
    note: '',
    appointment: '',
    outcome: null,
    closedDate: null,
    created: todayISO(),
    ...fields,
  };
}

/* ---------- Modal: toevoegen / bewerken ---------- */

const overlay = document.getElementById('modal-overlay');
const form = document.getElementById('task-form');
const modalTitle = document.getElementById('modal-title');

const F = {
  id: document.getElementById('field-id'),
  company: document.getElementById('field-company'),
  action: document.getElementById('field-action'),
  due: document.getElementById('field-due'),
  appointment: document.getElementById('field-appointment'),
  status: document.getElementById('field-status'),
  priority: document.getElementById('field-priority'),
  value: document.getElementById('field-value'),
  note: document.getElementById('field-note'),
};

const autofollowWrap = document.getElementById('autofollow');
const offerteSent = document.getElementById('field-offerte-sent');
const autofollowOptions = document.getElementById('autofollow-options');
const afReminder = document.getElementById('af-reminder');
const afReminderDate = document.getElementById('af-reminder-date');
const afCall = document.getElementById('af-call');
const afCallDate = document.getElementById('af-call-date');

function openModal() {
  overlay.hidden = false;
  F.company.focus();
}

function closeModal() {
  overlay.hidden = true;
  form.reset();
  F.id.value = '';
  autofollowOptions.hidden = true;
}

function openNew() {
  form.reset();
  F.id.value = '';
  modalTitle.textContent = 'Nieuwe follow-up';
  F.due.value = todayISO();
  F.priority.value = 'normaal';
  autofollowWrap.hidden = false;
  autofollowOptions.hidden = true;
  offerteSent.checked = false;
  syncAutofollowDates();
  openModal();
}

function openEdit(id) {
  const task = tasks.find((t) => t.id === id);
  if (!task) return;
  form.reset();
  modalTitle.textContent = 'Follow-up bewerken';
  F.id.value = task.id;
  F.company.value = task.company;
  F.action.value = task.action;
  F.due.value = task.due;
  F.appointment.value = task.appointment || '';
  F.status.value = task.status;
  F.priority.value = task.priority;
  F.value.value = task.value || '';
  F.note.value = task.note || '';
  /* Autofollow alleen bij nieuw aanmaken relevant */
  autofollowWrap.hidden = true;
  openModal();
}

/* Autofollow-datums baseren op het gekozen volgend contactmoment */
function syncAutofollowDates() {
  const base = F.due.value || todayISO();
  afReminderDate.value = addDaysISO(base, 3);
  afCallDate.value = addDaysISO(base, 7);
}

offerteSent.addEventListener('change', () => {
  autofollowOptions.hidden = !offerteSent.checked;
  if (offerteSent.checked) syncAutofollowDates();
});

F.due.addEventListener('change', () => {
  if (offerteSent.checked) syncAutofollowDates();
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const id = F.id.value;

  const data = {
    company: F.company.value.trim(),
    action: F.action.value,
    due: F.due.value,
    appointment: F.appointment.value.trim(),
    status: F.status.value,
    priority: F.priority.value,
    value: F.value.value ? Number(F.value.value) : null,
    note: F.note.value.trim(),
  };

  if (!data.company || !data.due) return;

  if (id) {
    /* Bewerken */
    const task = tasks.find((t) => t.id === id);
    if (task) {
      const wasClosed = CLOSED_STATUSES.includes(task.status);
      Object.assign(task, data);
      const nowClosed = CLOSED_STATUSES.includes(task.status);
      if (nowClosed && !wasClosed) task.closedDate = todayISO();
      if (!nowClosed) task.closedDate = null;
    }
  } else {
    /* Nieuw */
    const closed = CLOSED_STATUSES.includes(data.status);
    tasks.push(newTask({ ...data, closedDate: closed ? todayISO() : null }));

    /* Automatische opvolgregel: offerte gestuurd */
    if (offerteSent.checked) {
      if (afReminder.checked && afReminderDate.value) {
        tasks.push(newTask({
          company: data.company, action: 'mail', due: afReminderDate.value,
          priority: data.priority, value: data.value, note: 'Auto: offerte opvolgen per mail',
        }));
      }
      if (afCall.checked && afCallDate.value) {
        tasks.push(newTask({
          company: data.company, action: 'bellen', due: afCallDate.value,
          priority: data.priority, value: data.value, note: 'Auto: bellen na offerte',
        }));
      }
    }
  }

  persist();
  closeModal();
});

/* ---------- Modal: Opgevolgd (uitkomst kiezen) ---------- */

const fuOverlay = document.getElementById('followup-overlay');
const fuForm = document.getElementById('followup-form');
const fuId = document.getElementById('fu-id');
const fuCompany = document.getElementById('fu-company');
const fuOutcome = document.getElementById('fu-outcome');
const fuNext = document.getElementById('fu-next');
const fuAction = document.getElementById('fu-action');
const fuDate = document.getElementById('fu-date');
const fuAppointment = document.getElementById('fu-appointment');
const fuNote = document.getElementById('fu-note');

function openFollowup(id) {
  const task = tasks.find((t) => t.id === id);
  if (!task) return;
  fuForm.reset();
  fuId.value = id;
  fuCompany.textContent = `${task.company} — ${ACTION_LABELS[task.action] || task.action}`;
  fuOutcome.value = '';
  fuAction.value = task.action;
  fuDate.value = addDaysISO(todayISO(), 7);
  syncFollowupNext();
  fuOverlay.hidden = false;
}

function closeFollowup() {
  fuOverlay.hidden = true;
  fuForm.reset();
}

/* Toon het "volgend contactmoment"-blok tenzij gewonnen/verloren. */
function syncFollowupNext() {
  const oc = OUTCOMES[fuOutcome.value];
  const needsNext = oc && oc.closeStatus === 'opgevolgd';
  fuNext.hidden = !needsNext;
  fuDate.required = needsNext;
}

fuOutcome.addEventListener('change', syncFollowupNext);

fuForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const task = tasks.find((t) => t.id === fuId.value);
  const oc = OUTCOMES[fuOutcome.value];
  if (!task || !oc) return;

  const needsNext = oc.closeStatus === 'opgevolgd';
  if (needsNext && !fuDate.value) return; // veiligheidscheck

  /* Huidige taak afsluiten met de gekozen uitkomst */
  task.status = oc.closeStatus;
  task.outcome = oc.label;
  task.closedDate = todayISO();

  /* Nieuw contactmoment plannen (behalve bij gewonnen/verloren) */
  if (needsNext) {
    tasks.push(newTask({
      company: task.company,
      action: fuAction.value,
      due: fuDate.value,
      status: fuOutcome.value === 'wacht' ? 'wachten' : 'open',
      priority: task.priority,
      value: task.value,
      appointment: fuAppointment.value.trim(),
      note: fuNote.value.trim(),
    }));
  }

  persist();
  closeFollowup();
});

/* ---------- Modal: Geen contact (snelle nieuwe belpoging) ---------- */

const ncOverlay = document.getElementById('nocontact-overlay');
const ncForm = document.getElementById('nocontact-form');
const ncId = document.getElementById('nc-id');
const ncCompany = document.getElementById('nc-company');
const ncDate = document.getElementById('nc-date');
const ncAppointment = document.getElementById('nc-appointment');
const ncNote = document.getElementById('nc-note');

function openNoContact(id) {
  const task = tasks.find((t) => t.id === id);
  if (!task) return;
  ncForm.reset();
  ncId.value = id;
  ncCompany.textContent = task.company;
  ncDate.value = addDaysISO(todayISO(), 2); // standaardvoorstel: over 2 dagen
  ncOverlay.hidden = false;
}

function closeNoContact() {
  ncOverlay.hidden = true;
  ncForm.reset();
}

document.getElementById('nc-quick').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-days]');
  if (!btn) return;
  ncDate.value = addDaysISO(todayISO(), Number(btn.dataset.days));
});

ncForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const task = tasks.find((t) => t.id === ncId.value);
  if (!task || !ncDate.value) return;

  /* Huidige taak afsluiten als "geen contact" */
  task.status = 'opgevolgd';
  task.outcome = 'Geen contact';
  task.closedDate = todayISO();

  /* Nieuwe beltaak op de gekozen datum */
  tasks.push(newTask({
    company: task.company,
    action: 'bellen',
    due: ncDate.value,
    priority: task.priority,
    value: task.value,
    appointment: ncAppointment.value.trim(),
    note: ncNote.value.trim(),
  }));

  persist();
  closeNoContact();
});

/* ---------- Modal: Nieuwe datum (zelfde taak verplaatsen) ---------- */

const resOverlay = document.getElementById('reschedule-overlay');
const resForm = document.getElementById('reschedule-form');
const resId = document.getElementById('reschedule-id');
const resDate = document.getElementById('reschedule-date');
const resCompany = document.getElementById('reschedule-company');

function openReschedule(id) {
  const task = tasks.find((t) => t.id === id);
  if (!task) return;
  resId.value = id;
  resCompany.textContent = `${task.company} — ${ACTION_LABELS[task.action] || task.action}`;
  resDate.value = addDaysISO(todayISO(), 1);
  resOverlay.hidden = false;
}

function closeReschedule() {
  resOverlay.hidden = true;
  resForm.reset();
}

document.getElementById('reschedule-quick').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-days]');
  if (!btn) return;
  resDate.value = addDaysISO(todayISO(), Number(btn.dataset.days));
});

resForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const task = tasks.find((t) => t.id === resId.value);
  if (task && resDate.value) {
    task.due = resDate.value;
    persist();
  }
  closeReschedule();
});

/* ---------- Event wiring ---------- */

document.getElementById('btn-new-task').addEventListener('click', openNew);
document.getElementById('modal-close').addEventListener('click', closeModal);
document.getElementById('modal-cancel').addEventListener('click', closeModal);
document.getElementById('followup-close').addEventListener('click', closeFollowup);
document.getElementById('followup-cancel').addEventListener('click', closeFollowup);
document.getElementById('nocontact-close').addEventListener('click', closeNoContact);
document.getElementById('nocontact-cancel').addEventListener('click', closeNoContact);
document.getElementById('reschedule-close').addEventListener('click', closeReschedule);
document.getElementById('reschedule-cancel').addEventListener('click', closeReschedule);

/* Sluiten door op de achtergrond te klikken */
[
  [overlay, closeModal],
  [fuOverlay, closeFollowup],
  [ncOverlay, closeNoContact],
  [resOverlay, closeReschedule],
].forEach(([node, close]) => {
  node.addEventListener('click', (e) => {
    if (e.target === node) close();
  });
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!overlay.hidden) closeModal();
  if (!fuOverlay.hidden) closeFollowup();
  if (!ncOverlay.hidden) closeNoContact();
  if (!resOverlay.hidden) closeReschedule();
});

/* ---------- Demo-data bij eerste gebruik ---------- */

function seedIfEmpty() {
  if (tasks.length > 0) return;
  const t = todayISO();
  tasks = [
    newTask({ company: 'Acme B.V.', action: 'mail', due: addDaysISO(t, -7), status: 'open', priority: 'hoog', value: 12000, note: 'Offerte gestuurd, nog niks gehoord.' }),
    newTask({ company: 'Meridian Groep', action: 'bellen', due: addDaysISO(t, -1), status: 'open', priority: 'normaal', value: 3000, note: 'Vorige keer niet opgenomen.' }),
    newTask({ company: 'Jansen Techniek', action: 'bellen', due: t, status: 'open', priority: 'hoog', value: 4500, appointment: '10:30', note: 'Terugbellen over planning.' }),
    newTask({ company: 'De Vries Consulting', action: 'mail', due: t, status: 'open', priority: 'laag', appointment: 'Na 14:00' }),
    newTask({ company: 'Bakker & Zn', action: 'bellen', due: addDaysISO(t, 1), status: 'wachten', priority: 'normaal', value: 8000, note: 'Wacht op akkoord directie.' }),
    newTask({ company: 'Pixel Studio', action: 'mail', due: addDaysISO(t, 4), status: 'open', priority: 'normaal', value: 6500 }),
    newTask({ company: 'Groen Advies', action: 'bellen', due: t, status: 'opgevolgd', priority: 'laag', outcome: 'Contact gehad', closedDate: t, note: 'Belt volgende week zelf terug.' }),
  ];
  store.save(tasks);
}

seedIfEmpty();
render();
