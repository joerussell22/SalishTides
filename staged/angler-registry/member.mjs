// Private review client. Identity and all authorization decisions stay on the server.
const areas = new Map([
  ['sound', 'Puget Sound'], ['green', 'Green River'], ['washington', 'Lake Washington'],
  ['chelan', 'Lake Chelan'], ['coast', 'Washington coast'], ['columbia', 'Columbia River']
]);
const roles = new Map([
  ['owner', 'Offering a free seat'], ['guest', 'Looking for a seat'], ['bank', 'Fishing the bank']
]);
const byId = id => document.getElementById(id);
const content = byId('content');
const dialog = byId('prompt');
const status = byId('status');
const aliasPattern = /^(?!.*[0-9]{7})[A-Za-z][A-Za-z0-9_-]{2,23}$/;
let profile, mine, requests, flight, idle, hideContact;

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function group(className, ...children) {
  const el = node('div', undefined, className);
  el.append(...children);
  return el;
}

function button(label, onClick, style) {
  const el = node('button', label, style);
  el.type = 'button';
  el.addEventListener('click', onClick);
  return el;
}

function panel(title, ...children) {
  const el = node('section', undefined, 'panel');
  el.append(node('h2', title), ...children);
  content.append(el);
  return el;
}

function dismiss() {
  clearTimeout(hideContact);
  if (dialog.open) dialog.close();
  byId('question').textContent = '';
  byId('detail').textContent = '';
  byId('choices').replaceChildren();
}

function ask(title, explanation, label, accept, danger = false) {
  dismiss();
  byId('question').textContent = title;
  byId('detail').textContent = explanation;
  byId('choices').append(button(label ? 'Cancel' : 'Hide email', dismiss));
  if (label) {
    byId('choices').append(button(label, () => {
      dismiss();
      accept();
    }, danger ? 'danger' : 'primary'));
  }
  dialog.showModal();
}
dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });

function armIdle() {
  clearTimeout(idle);
  if (requests) idle = setTimeout(() => lock('This view timed out.'), 120000);
}

function clearView() {
  clearTimeout(idle);
  flight?.abort();
  flight = null;
  profile = mine = requests = null;
  dismiss();
  content.replaceChildren();
  content.inert = false;
  byId('tools').hidden = true;
}

function lock(message = 'Member details are hidden.') {
  clearView();
  status.textContent = message;
  panel('Private introductions',
    node('p', 'Introductions are for registered adults. Your map and Field Book stay free.'),
    group('row', button('Check my session', () => load(), 'primary')));
}

function today(offset = 0) {
  const local = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
  const date = new Date(local + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function validTrip(trip) {
  return typeof trip?.id === 'string' && trip.id.length > 0 && areas.has(trip.area) &&
    roles.has(trip.role) && /^\d{4}-\d{2}-\d{2}$/.test(trip.day);
}

function validMember(data) {
  return (data.profile === null || (aliasPattern.test(data.profile?.alias || '') &&
      typeof data.profile.notify === 'boolean')) &&
    Array.isArray(data.mine) && data.mine.every(validTrip) &&
    Array.isArray(data.requests) && data.requests.every(item =>
      validTrip(item) && aliasPattern.test(item.alias || '') &&
      ['pending', 'accepted'].includes(item.status) &&
      ['incoming', 'shared', 'mutual'].every(key => typeof item[key] === 'boolean'));
}

// An old response must never repopulate a page after lock, navigation or logout.
async function run(command, show) {
  if (flight || document.hidden) return;
  if (window.self !== window.top || !navigator.onLine) return lock('Reconnect to check your account.');
  const current = new AbortController();
  flight = current;
  content.inert = true;
  byId('refresh').disabled = true;
  status.textContent = 'Checking your account…';
  const timer = setTimeout(() => current.abort(), 12000);
  try {
    const response = await fetch('/api/angler', {
      method: 'POST', credentials: 'same-origin', mode: 'same-origin',
      cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json', 'X-Salish-Request': '1' },
      body: JSON.stringify(command), signal: current.signal
    });
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (flight !== current) return;
    if (current.signal.aborted || document.hidden || !data || data.error) throw new Error();
    flight = null;
    content.inert = false;
    status.textContent = '';
    show(data);
    armIdle();
  } catch {
    if (flight === current || (!flight && !current.signal.aborted)) {
      lock('We couldn’t confirm access. Check your session and try again.');
    }
  } finally {
    clearTimeout(timer);
    if (!flight) byId('refresh').disabled = false;
  }
}

function load(tab, message = '') {
  clearView();
  run({ action: 'me' }, data => {
    if (!validMember(data)) throw new Error();
    ({ profile, mine, requests } = data);
    byId('tools').hidden = false;
    render(tab || (requests.length ? 'Introductions' : 'Find a partner'));
    status.textContent = message;
  });
}

function change(command, tab, message) {
  run(command, data => {
    if (data.ok !== true) throw new Error();
    load(tab, message);
  });
}

function settings() {
  const name = node('input');
  name.id = 'alias';
  name.autocomplete = 'off';
  name.autocapitalize = 'off';
  name.spellcheck = false;
  name.maxLength = 24;
  name.required = true;
  name.value = profile?.alias || '';
  name.readOnly = Boolean(profile);
  const label = node('label', 'Fishing name');
  label.append(name);
  const email = node('input');
  email.id = 'notify';
  email.type = 'checkbox';
  email.checked = profile?.notify === true;
  const notices = node('label', undefined, 'check');
  notices.append(email, 'Email me about introductions');
  const box = panel(profile ? 'Your profile' : 'Choose a fishing name',
    node('p', 'Other members see this name. Keep your real name, phone number and email private.'),
    label, node('p', profile ? 'Your fishing name stays the same for this profile.' :
      'This name stays with the profile. Start with a letter. Use 3–24 English letters, numbers, underscores or hyphens. No seven digits in a row.', 'help'),
    notices, node('p', 'Optional account notices only. Email delivery is off in this review.', 'help'),
    group('row', button(profile ? 'Save preferences' : 'Create profile', () => {
      if (!aliasPattern.test(name.value)) {
        name.setCustomValidity('Start with a letter and follow the fishing name guidelines.');
        name.reportValidity();
        return;
      }
      change(profile && !email.checked ? { action: 'notifyOff' } :
        { action: 'profile', alias: name.value, notify: email.checked }, profile ? 'Profile' : 'Find a partner', 'Profile saved.');
    }, 'primary')));
  name.addEventListener('input', () => name.setCustomValidity(''));
  if (profile) box.append(group('row', button('Delete fishing profile', () =>
    ask('Delete this fishing profile?', 'Your profile, plans and introductions will be removed. Blocks remain for safety. Your sign-in account stays active. This cannot be undone.',
      'Delete profile', () => change({ action: 'delete' }, null, 'Fishing profile removed.'), true), 'danger')));
}

function field(title, id, choices) {
  const label = node('label', title);
  const el = node(choices ? 'select' : 'input');
  el.id = id;
  el.required = true;
  el.autocomplete = 'off';
  if (choices) {
    el.add(new Option('Choose…', ''));
    for (const [value, text] of choices) el.add(new Option(text, value));
  } else {
    el.type = 'date';
    el.min = today();
    el.max = today(30);
  }
  label.append(el);
  return { label, el };
}

function summary(item, prefix = '') {
  const date = new Date(item.day + 'T12:00:00Z').toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'
  });
  return node('p', prefix + [roles.get(item.role), areas.get(item.area), date].join(' · '));
}

const knowledge = new Map([['new','New to this water'],['familiar','I know this water']]);
const gearOptions = new Map([['bringing','Bringing my own gear'],['need','Could use gear']]);
function introduction(item) {
  const local = field('This water', 'familiarity', knowledge);
  const gear = field('Gear', 'gear', gearOptions);
  for (const choice of [local,gear]) {
    choice.el.required = false;
    choice.el.options[0].text = 'Keep private';
  }
  ask('Say hello to ' + item.alias + '?',
    'They’ll see your fishing name and only the details you choose for this outing. Your email stays private.',
    'Send request', () => change({ action: 'request', id: item.id,
      familiarity: local.el.value || null, gear: gear.el.value || null }, 'Introductions', 'Request sent.'));
  byId('detail').append(local.label,gear.label);
}

function plans(searching) {
  const location = field('General area', 'area', areas);
  const style = field(searching ? 'Find someone who is…' : 'I am…', 'role', roles);
  const date = field('Date in Pacific time', 'day');
  const fields = group('fields', location.label, style.label, date.label);
  const result = node('div');
  fields.addEventListener('input', () => result.replaceChildren());
  const submit = () => {
    if (![location.el, style.el, date.el].every(el => el.reportValidity())) return;
    const filters = { area: location.el.value, role: style.el.value, day: date.el.value };
    if (searching) {
      result.replaceChildren();
      run({ action: 'search', ...filters }, data => {
        if (!Array.isArray(data.items)) throw new Error();
        for (const item of data.items) {
          if (!validTrip(item) || !aliasPattern.test(item.alias || '') ||
              !Object.entries(filters).every(([key, value]) => item[key] === value)) throw new Error();
          const card = node('article');
          card.append(node('h3', item.alias), summary(item),
            group('row', button('Request introduction', () => introduction(item))));
          result.append(card);
        }
        status.textContent = data.items.length ? 'Matching plans below.' : 'No matching plans. Try another day or area.';
      });
    } else {
      const replaceId = mine[0]?.id ?? null;
      ask(replaceId ? 'Replace your current plan?' : 'Share your plan with members?',
        (replaceId ? 'This closes the old plan and resets its introductions and contact permissions. ' : '') +
        'Members who search for this trip can see your fishing name, general area, role and date.',
        replaceId ? 'Replace plan' : 'Share plan', () =>
          change({ action: 'post', ...filters, replaceId }, 'My plan', 'Plan saved.'));
    }
  };
  const box = panel(searching ? 'Find a fishing partner' : 'My plan',
    node('p', 'Free outings only. No seat fees or required fuel payments. Keep private locations off the board.'),
    fields, group('row', button(searching ? 'Search plans' : mine.length ? 'Replace plan' : 'Share plan', submit, 'primary')), result);
  if (!searching && mine.length) {
    const trip = mine[0];
    const current = node('article');
    current.append(node('h3', 'Your current plan'), summary(trip),
      group('row', button('Close plan', () =>
        ask('Close this plan?', 'This ends its introductions and further contact sharing.',
          'Close plan', () => change({ action: 'close', id: trip.id }, 'My plan', 'Plan closed.'), true))));
    box.insertBefore(current, fields);
  }
}

function introductions() {
  const box = panel('Introductions', node('p', requests.length
    ? 'Accepting a request leaves both email addresses private. You each decide separately whether to share.'
    : 'No introductions yet. Try finding a partner or sharing a plan.'));
  for (const item of requests) {
    const card = node('article');
    const actions = group('row');
    const add = (label, action, detail, danger = false) =>
      actions.append(button(label, () => ask(label + '?', detail, label, () =>
        change({ action, id: item.id }, 'Introductions', 'Updated.'), danger), danger ? 'danger' : ''));
    const accepted = item.status === 'accepted';
    card.append(node('p', accepted ? 'Accepted' : item.incoming ? 'Received' : 'Sent', 'tag'),
      node('h3', item.alias), summary(item, item.incoming ? 'Your plan · ' : 'Their plan · '));
    const note = [knowledge.get(item.familiarity), gearOptions.get(item.gear)].filter(Boolean);
    if (note.length) card.append(node('p', (item.incoming ? 'Their reply — ' : 'Your reply — ') + note.join(' · ')));
    if (!accepted && item.incoming) add('Accept', 'accept', 'This closes your listing to other anglers.');
    if (accepted) {
      if (item.shared) {
        card.append(node('p', item.mutual ? 'You both agreed to share email.' : 'Waiting for the other angler’s consent.'));
        add('Stop sharing', 'revoke', 'This stops future access. It cannot erase an address someone already saved.');
      } else {
        add('Share my email', 'share', 'If you both agree, ' + item.alias +
          ' can see your verified account email. They may keep a copy even if you stop sharing later.');
      }
      if (item.shared && item.mutual) {
        actions.append(button('Show email', () => ask('Show their email for 30 seconds?',
          'Check that your screen is private.', 'Show email', () => run({ action: 'reveal', id: item.id }, data => {
            if (typeof data.email !== 'string' || !/^[^\s@]+@[^\s@]+$/.test(data.email)) throw new Error();
            ask('Contact email', data.email);
            hideContact = setTimeout(dismiss, 30000);
          })), 'primary'));
      }
    }
    add('Withdraw', 'withdraw', 'This ends the introduction and stops further email access. An accepted plan will close.');
    add('Block', 'block', 'This ends all introductions with this member. An accepted plan will close.', true);
    card.append(actions);
    box.append(card);
  }
}

function render(tab) {
  content.replaceChildren();
  if (!profile) return settings();
  const picker = group('picker');
  const pages = new Map([
    ['Find a partner', () => plans(true)], ['My plan', () => plans(false)],
    ['Introductions', introductions], ['Profile', settings]
  ]);
  for (const name of pages.keys()) {
    const control = button(name, () => {
      status.textContent = '';
      render(name);
      content.querySelector('[aria-pressed="true"]').focus();
    });
    control.setAttribute('aria-pressed', String(name === tab));
    picker.append(control);
  }
  content.append(picker);
  pages.get(tab)();
}

byId('theme').addEventListener('click', event => {
  event.currentTarget.textContent = document.documentElement.classList.toggle('dark') ? 'Light mode' : 'Dark mode';
});
byId('lock').addEventListener('click', () => lock());
byId('refresh').addEventListener('click', () => load());
for (const event of ['offline', 'pagehide', 'salish:logout']) window.addEventListener(event, () => lock());
if ('BroadcastChannel' in window) {
  const channel = new BroadcastChannel('salish-auth');
  channel.onmessage = event => { if (event.data === 'logout') lock(); };
}
document.addEventListener('visibilitychange', () => { if (document.hidden) lock(); });
for (const name of ['pointerdown', 'keydown']) document.addEventListener(name, armIdle);
load();
