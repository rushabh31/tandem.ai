// Quick add parser tests. Run: node tools/test-parse.mjs
// Fixed "today": Sunday, December 6, 2026.
import { parseQuick, rruleLabel, repeatChoices, nextMonthDay } from '../web/parse.js';
import { time12, relDay } from '../web/dates.js';

const today = '2026-12-06';
const members = [
  { id: 'm_a', name: 'Alex', initial: 'A', slot: 1, isMe: true },
  { id: 'm_s', name: 'Sam', initial: 'S', slot: 2, isMe: false },
  { id: 'm_j', name: 'Jordan', initial: 'J', slot: 3, isMe: false },
  { id: 'm_r', name: 'Riley', initial: 'R', slot: 4, isMe: false },
];
const ctx = { today, members, meId: 'm_a' };

// [phrase, expected subset]. who null = nobody named (app defaults to me).
const cases = [
  ['trash out every tue 8pm sam', { title: 'Trash out', who: 'member', assigneeId: 'm_s', dueDate: '2026-12-08', dueTime: '20:00', rrule: 'FREQ=WEEKLY;BYDAY=TU', label: 'Every Tuesday' }],
  ['pay electric bill tomorrow 9am', { title: 'Pay electric bill', who: null, dueDate: '2026-12-07', dueTime: '09:00', rrule: null }],
  ['change hvac filter every 3 months', { title: 'Change HVAC filter', dueDate: '2026-12-06', dueTime: null, rrule: 'FREQ=MONTHLY;INTERVAL=3', label: 'Every 3 months' }],
  ['water plants every sunday either', { title: 'Water plants', who: 'either', assigneeId: null, dueDate: '2026-12-06', rrule: 'FREQ=WEEKLY;BYDAY=SU', label: 'Every Sunday' }],
  ['laundry every sunday take turns', { title: 'Laundry', who: 'turns', dueDate: '2026-12-06', rrule: 'FREQ=WEEKLY;BYDAY=SU' }],
  ['costco run saturday 11', { title: 'Costco run', dueDate: '2026-12-12', dueTime: '11:00', rrule: null }],
  ['date night fri 8:30pm', { title: 'Date night', dueDate: '2026-12-11', dueTime: '20:30' }],
  ['call plumber', { title: 'Call plumber', who: null, dueDate: null, dueTime: null, rrule: null }],
  ['first of the month pay rent alex', { title: 'Pay rent', who: 'member', assigneeId: 'm_a', dueDate: '2027-01-01', rrule: 'FREQ=MONTHLY;BYMONTHDAY=1', label: 'Monthly on the 1st' }],
  ['monthly on the 7th pay georgia power', { title: 'Pay georgia power', dueDate: '2026-12-07', rrule: 'FREQ=MONTHLY;BYMONTHDAY=7', label: 'Monthly on the 7th' }],
  ['book sitter tonight 8:30', { title: 'Book sitter', dueDate: '2026-12-06', dueTime: '20:30' }],
  ['dentist dec 18 2pm', { title: 'Dentist', dueDate: '2026-12-18', dueTime: '14:00' }],
  ['mow lawn next saturday', { title: 'Mow lawn', dueDate: '2026-12-12', dueTime: null }],
  ['school form by wednesday', { title: 'School form', dueDate: '2026-12-09', dueTime: null }],
  ['dishes every day 9pm', { title: 'Dishes', dueDate: '2026-12-06', dueTime: '21:00', rrule: 'FREQ=DAILY', label: 'Every day' }],
  // extras
  ['costco run sat morning either', { title: 'Costco run', who: 'either', dueDate: '2026-12-12', dueTime: '09:00' }],
  ['recycling every other tue s', { title: 'Recycling', who: 'member', assigneeId: 'm_s', dueDate: '2026-12-08', rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU', label: 'Every other Tuesday' }],
  ['gym every mon, wed and fri 6am', { title: 'Gym', dueDate: '2026-12-07', dueTime: '06:00', rrule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR', label: 'Every Monday, Wednesday and Friday' }],
  ['pay rent on the 1st of every month', { title: 'Pay rent', dueDate: '2027-01-01', rrule: 'FREQ=MONTHLY;BYMONTHDAY=1' }],
  ['call sam\'s mom sunday', { title: "Call Sam's mom", who: null, dueDate: '2026-12-06' }],
  ['we need to clean the garage this weekend', { title: 'Clean the garage', who: 'either', dueDate: '2026-12-06' }],
  ['remind me to renew passport in 2 weeks', { title: 'Renew passport', who: 'member', assigneeId: 'm_a', dueDate: '2026-12-20' }],
  ['take out trash alternate weeks on thursday', { title: 'Take out trash', who: null, dueDate: '2026-12-10', rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TH' }],
  ['bins out every thursday alternate', { title: 'Bins out', who: 'turns', rrule: 'FREQ=WEEKLY;BYDAY=TH' }],
  ['vet appointment 1/14 at 3', { title: 'Vet appointment', dueDate: '2027-01-14', dueTime: '15:00' }],
  ['dinner reservation tomorrow at 7', { title: 'Dinner reservation', dueDate: '2026-12-07', dueTime: '19:00' }],
  ['put the plant in the sun', { title: 'Put the plant in the sun', dueDate: null }],
  ['file taxes april 15 2027', { title: 'File taxes', dueDate: '2027-04-15' }],
  ['smoke detector batteries every year', { rrule: 'FREQ=YEARLY', label: 'Every year', dueDate: '2026-12-06' }],
  ['weekly grocery order on thursday 18:30', { title: 'Grocery order', dueDate: '2026-12-10', dueTime: '18:30', rrule: 'FREQ=WEEKLY;BYDAY=TH' }],
  ['order sweets for 14 people friday at noon', { title: 'Order sweets for 14 people', dueDate: '2026-12-11', dueTime: '12:00' }],
  // any number of members: groups and rotas
  ['bins out every thursday take turns between alex, sam and jordan', { title: 'Bins out', who: 'turns', memberIds: ['m_a', 'm_s', 'm_j'], assigneeId: 'm_a', rrule: 'FREQ=WEEKLY;BYDAY=TH' }],
  ['sam and jordan alternate dishes daily', { title: 'Dishes', who: 'turns', memberIds: ['m_s', 'm_j'], assigneeId: 'm_s', rrule: 'FREQ=DAILY' }],
  ['call plumber alex or sam tomorrow', { title: 'Call plumber', who: 'either', memberIds: ['m_a', 'm_s'], assigneeId: null, dueDate: '2026-12-07' }],
  ['water plants every sunday anyone', { title: 'Water plants', who: 'either', memberIds: null, rrule: 'FREQ=WEEKLY;BYDAY=SU' }],
  ['water plants every sunday everyone', { title: 'Water plants', who: 'either', memberIds: null, rrule: 'FREQ=WEEKLY;BYDAY=SU' }],
  ['laundry every sunday take turns jordan', { title: 'Laundry', who: 'turns', memberIds: null, assigneeId: 'm_j' }],
  ['laundry every sunday take turns', { who: 'turns', memberIds: null, assigneeId: null }],
  ['someone should fix the gate', { title: 'Fix the gate', who: 'either', memberIds: null }],
  ['pick up riley & jordan\'s gifts', { who: 'member', assigneeId: 'm_r', memberIds: null }],
  // known limit: a name used as an object still assigns, as "Sam" always has
  ['pay jordan back friday', { title: 'Pay back', who: 'member', assigneeId: 'm_j', dueDate: '2026-12-11' }],
];

// Two members whose names share a first word are only matched by full name.
const twins = [
  { id: 'm_1', name: 'Sam Lee', initial: 'SL', isMe: true },
  { id: 'm_2', name: 'Sam Park', initial: 'SP', isMe: false },
  { id: 'm_3', name: 'Riley Stone', initial: 'R', isMe: false },
];
const twinCases = [
  ['vacuum for sam park', { title: 'Vacuum', who: 'member', assigneeId: 'm_2' }],
  ['vacuum sam saturday', { title: 'Vacuum sam', who: null, assigneeId: null }],
  ['vacuum riley saturday', { title: 'Vacuum', who: 'member', assigneeId: 'm_3' }],
];

let pass = 0;
let fail = 0;
const pad = (s, n) => (s + ' '.repeat(n)).slice(0, n);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
for (const [phrase, exp, c] of [...cases, ...twinCases.map(([p, e]) => [p, e, { today, members: twins, meId: 'm_1' }])]) {
  const r = parseQuick(phrase, c || ctx);
  const got = { ...r, rrule: r.repeat ? r.repeat.rrule : null, label: r.repeat ? r.repeat.label : null };
  const bad = Object.keys(exp).filter((k) => !same(got[k], exp[k]));
  const when = r.dueDate ? relDay(r.dueDate, today) + (r.dueTime ? ', ' + time12(r.dueTime) : '') : 'no date';
  const who = r.who === 'member' ? [...members, ...twins].find((m) => m.id === r.assigneeId).name : r.who || '(me)';
  console.log((bad.length ? 'FAIL ' : 'ok   ') + pad(JSON.stringify(phrase), 52) + ' -> ' + pad(JSON.stringify(r.title), 30) + pad(who, 9) + pad(when, 22) + (r.repeat ? r.repeat.label + ' [' + r.repeat.rrule + ']' : ''));
  if (bad.length) {
    fail++;
    for (const k of bad) console.log('       ' + k + ': expected ' + JSON.stringify(exp[k]) + ', got ' + JSON.stringify(got[k]));
  } else pass++;
}

// rrule labels
const labels = [
  ['FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'Every weekday'],
  ['FREQ=MONTHLY;BYMONTHDAY=-1', 'Monthly on the last day'],
  ['FREQ=WEEKLY;INTERVAL=2', 'Every 2 weeks'],
  ['FREQ=MONTHLY;INTERVAL=6;BYMONTHDAY=15', 'Every 6 months on the 15th'],
  ['FREQ=DAILY;INTERVAL=2', 'Every 2 days'],
];
for (const [rr, exp] of labels) {
  const got = rruleLabel(rr);
  if (got === exp) pass++; else { fail++; console.log('FAIL label ' + rr + ': ' + got); }
}
if (nextMonthDay('2027-01-31', 31) !== '2027-01-31' || nextMonthDay('2027-02-01', 31) !== '2027-03-31') { fail++; console.log('FAIL nextMonthDay'); } else pass++;
if (repeatChoices('2026-12-08').map((c) => c.label).join('|') !== 'Every day|Every Tuesday|Every other Tuesday|Monthly on the 8th|Every 3 months|Every year') { fail++; console.log('FAIL repeatChoices', repeatChoices('2026-12-08')); } else pass++;

// speed: every prefix of every phrase, as when typing
const t0 = Date.now();
let n = 0;
for (const [phrase] of cases) for (let i = 1; i <= phrase.length; i++) { parseQuick(phrase.slice(0, i), ctx); n++; }
console.log('\n' + n + ' prefix parses in ' + (Date.now() - t0) + ' ms');
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
