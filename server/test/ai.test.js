import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupPair, setupHousehold, fakeAiClient } from './helpers.js';

const feature = (params) => /Feature: (.*)\./.exec(params.system[0].text)[1];

test('without a key: parse falls back to the local parser, digest is templated, other AI routes say ai_off', async () => {
  const h = await setupPair();
  const r = await h.a.post('/api/ai/parse', { text: 'take out bins tomorrow at 7pm' });
  assert.equal(r.status, 200);
  assert.equal(r.body.source, 'local');
  assert.equal(r.body.parsed.dueDate, '2026-12-08');
  assert.equal(r.body.parsed.dueTime, '19:00');
  assert.match(r.body.parsed.title, /bins/i);

  const d = await h.a.get('/api/digest');
  assert.equal(d.status, 200);
  assert.equal(typeof d.body.headline, 'string');

  const t = (await h.a.post('/api/tasks', { title: 'Clean garage' })).body.task;
  for (const [url, body] of [['/api/ai/breakdown', { taskId: t.id }], ['/api/ai/balance', {}], ['/api/ai/plan', { from: '2026-12-07', days: 7 }], ['/api/ai/ask', { prompt: 'what is left?' }]]) {
    const x = await h.a.post(url, body);
    assert.equal(x.status, 503, url);
    assert.equal(x.body.error.code, 'ai_off');
  }
  await h.close();
});

test('AI parse with a client: structured output, ids checked, no temperature or prefill', async () => {
  let members;
  const ai = fakeAiClient((params) => {
    assert.equal(feature(params).startsWith('quick add'), true);
    return { title: 'Vacuum the stairs', who: 'member', assigneeId: members[1].id, dueDate: '2026-12-12', dueTime: null, durationMin: 20, repeat: null, confidence: 0.9, clarify: null };
  });
  const h = await setupPair({ ai });
  members = h.members;
  const r = await h.a.post('/api/ai/parse', { text: 'sam vacuum stairs saturday' });
  assert.equal(r.status, 200);
  assert.equal(r.body.parsed.title, 'Vacuum the stairs');
  assert.equal(r.body.parsed.assigneeId, h.m2.id);
  assert.equal(r.body.parsed.dueDate, '2026-12-12');
  const p = ai.calls[0].params;
  assert.equal(p.model, 'claude-haiku-5-5');
  assert.equal(p.temperature, undefined);
  assert.equal(p.tool_choice, undefined);
  assert.equal(p.messages.length, 1);
  assert.equal(p.messages[0].role, 'user');
  assert.match(p.messages[0].content, /<data>/);
  assert.deepEqual(p.system[0].cache_control, { type: 'ephemeral' });
  assert.ok(p.output_config.format);
  // usage is recorded for the monthly budget
  assert.ok(h.ctx.ai.monthSpent() > 0);
  await h.close();
});

test('AI parse failure or invented ids fall back to the local parser', async () => {
  const ai = fakeAiClient(() => ({ __raw: { stop_reason: 'refusal', parsed_output: null, usage: { input_tokens: 10, output_tokens: 0 } } }));
  const h = await setupPair({ ai });
  const r = await h.a.post('/api/ai/parse', { text: 'water plants friday' });
  assert.equal(r.status, 200);
  assert.equal(r.body.source, 'local');
  await h.close();
});

test('breakdown proposal applies as subtasks; a proposal applies only once', async () => {
  const ai = fakeAiClient((params) => {
    assert.match(feature(params), /steps/);
    return { subtasks: [{ title: 'Empty shelves' }, { title: 'Wipe shelves' }, { title: 'empty shelves' }, { title: 'Restock' }] };
  });
  const h = await setupPair({ ai });
  const t = (await h.a.post('/api/tasks', { title: 'Clean pantry' })).body.task;
  const r = await h.a.post('/api/ai/breakdown', { taskId: t.id });
  assert.equal(r.status, 200);
  const prop = r.body.proposal;
  assert.equal(prop.kind, 'breakdown');
  assert.equal(prop.taskId, t.id);
  assert.deepEqual(prop.items.map((i) => i.title), ['Empty shelves', 'Wipe shelves', 'Restock'], 'duplicates dropped');
  assert.equal((await h.a.get(`/api/tasks/${t.id}`)).body.task.subtasks.length, 0, 'nothing changes before apply');

  const ap = await h.a.post(`/api/ai/proposals/${prop.id}/apply`, { items: [0, 2] });
  assert.equal(ap.status, 200);
  assert.equal(ap.body.tasks.length, 1);
  assert.equal(ap.body.tasks[0].id, t.id);
  assert.deepEqual(ap.body.tasks[0].subtasks.map((s) => s.title), ['Empty shelves', 'Restock']);
  assert.equal(typeof ap.body.tasks[0].rev, 'number');
  const again = await h.a.post(`/api/ai/proposals/${prop.id}/apply`, {});
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'proposal_closed');
  await h.close();
});

test('balance proposal moves tasks; unknown ids from the model are dropped', async () => {
  let h;
  const ai = fakeAiClient(() => {
    const open = h.ctx.tasks.list('open');
    return {
      summary: 'Alex has more on their plate this week.',
      moves: [
        { taskId: open[0].id, to: h.m2.id, reason: 'Sam is free Thursday' },
        { taskId: 't_00000000000000000000000000', to: h.m2.id, reason: 'invented' },
        { taskId: open[1].id, to: 'm_nobody', reason: 'invented member' },
      ],
    };
  });
  h = await setupPair({ ai });
  for (const title of ['Laundry', 'Dishes', 'Recycling']) await h.a.post('/api/tasks', { title, dueDate: '2026-12-09' });
  const r = await h.a.post('/api/ai/balance');
  assert.equal(r.status, 200);
  const prop = r.body.proposal;
  assert.equal(prop.kind, 'balance');
  assert.equal(prop.items.length, 1);
  assert.deepEqual(Object.keys(prop.items[0]).sort(), ['reason', 'taskId', 'title', 'to', 'toName']);
  assert.equal(prop.items[0].toName, 'Sam');
  const ap = await h.b.post(`/api/ai/proposals/${prop.id}/apply`, {});
  assert.equal(ap.status, 200);
  assert.equal(ap.body.tasks[0].assigneeId, h.m2.id);
  assert.equal(ap.body.tasks[0].who, 'member');
  await h.close();
});

test('plan proposal only uses offered slots and schedules on apply', async () => {
  let h;
  const ai = fakeAiClient((params) => {
    const data = JSON.parse(/<data>\n([\s\S]*)\n<\/data>/.exec(params.messages[0].content)[1]);
    return {
      summary: 'Two jobs placed.',
      placements: [
        { taskId: data.tasks[0].id, slotId: data.slots[0].id, assigneeId: data.slots[0].freeMembers[0], reason: 'both free' },
        { taskId: data.tasks[1].id, slotId: 'sl_madeup', assigneeId: null, reason: 'invented slot' },
      ],
    };
  });
  h = await setupPair({ ai });
  await h.a.post('/api/tasks', { title: 'Hang shelves' });
  await h.a.post('/api/tasks', { title: 'Sort mail' });
  const r = await h.a.post('/api/ai/plan', { from: '2026-12-07', days: 7 });
  assert.equal(r.status, 200);
  const prop = r.body.proposal;
  assert.equal(prop.kind, 'plan');
  assert.equal(prop.items.length, 1);
  const ap = await h.a.post(`/api/ai/proposals/${prop.id}/apply`, {});
  const t = ap.body.tasks[0];
  assert.equal(t.dueDate, prop.items[0].dueDate);
  assert.equal(t.dueTime, prop.items[0].dueTime);
  assert.equal(t.calendar.on, true);
  await h.close();
});

test('the household AI switch and the monthly budget turn AI off', async () => {
  const ai = fakeAiClient(() => ({ text: 'Two things are left.' }));
  const h = await setupPair({ ai, env: { AI_MONTHLY_BUDGET_USD: '0.001' } });
  assert.equal((await h.a.get('/api/me')).body.ai, true);
  const ask = await h.a.post('/api/ai/ask', { prompt: 'what is left?' });
  assert.equal(ask.status, 200);
  assert.equal(ask.body.text, 'Two things are left.');
  // that one call used the whole (tiny) budget
  assert.equal((await h.a.get('/api/me')).body.ai, false);
  assert.equal((await h.a.post('/api/ai/ask', { prompt: 'again?' })).body.error.code, 'ai_off');
  await h.close();

  const h2 = await setupPair({ ai: fakeAiClient(() => ({ text: 'x' })) });
  await h2.a.patch('/api/settings', { aiEnabled: false });
  assert.equal((await h2.b.get('/api/me')).body.ai, false);
  assert.equal((await h2.b.post('/api/ai/ask', { prompt: 'hi' })).status, 503);
  await h2.close();
});

test('local parse returns memberIds for rotas and groups', async () => {
  const h = await setupHousehold(3);
  const [mA, mS, mJ] = h.members;
  const rota = await h.clients[0].post('/api/ai/parse', { text: 'bins every thu take turns between Alex, Sam and Jordan' });
  assert.equal(rota.body.source, 'local');
  assert.equal(rota.body.parsed.who, 'turns');
  assert.deepEqual(rota.body.parsed.memberIds, [mA.id, mS.id, mJ.id]);
  assert.equal(rota.body.parsed.assigneeId, mA.id);
  const group = await h.clients[1].post('/api/ai/parse', { text: 'call plumber Alex or Sam' });
  assert.equal(group.body.parsed.who, 'either');
  assert.deepEqual(group.body.parsed.memberIds, [mA.id, mS.id]);
  assert.equal(group.body.parsed.assigneeId, null);
  assert.equal(group.body.parsed.title, 'Call plumber');
  await h.close();
});

test('AI parse: unknown ids in memberIds are dropped and the result is normalised', async () => {
  let h;
  const ai = fakeAiClient((params, n) => {
    const [, mS, mJ] = h.members;
    if (n === 1) return { title: 'Call plumber', who: 'either', assigneeId: null, memberIds: [mS.id, 'm_invented'], dueDate: null, dueTime: null, durationMin: null, repeat: null, confidence: 0.9, clarify: null };
    return { title: 'Dishes', who: 'turns', assigneeId: 'm_invented', memberIds: [mJ.id, mS.id, 'm_x'], dueDate: null, dueTime: null, durationMin: null, repeat: { rrule: 'FREQ=DAILY', mode: 'schedule' }, confidence: 0.9, clarify: null };
  });
  h = await setupHousehold(3, { ai });
  const [, mS, mJ] = h.members;
  const one = (await h.clients[0].post('/api/ai/parse', { text: 'sam or nobody call plumber' })).body.parsed;
  assert.equal(one.who, 'member');
  assert.equal(one.assigneeId, mS.id);
  assert.equal(one.memberIds, null);
  const rota = (await h.clients[0].post('/api/ai/parse', { text: 'jordan and sam alternate dishes daily' })).body.parsed;
  assert.equal(rota.who, 'turns');
  assert.deepEqual(rota.memberIds, [mJ.id, mS.id]);
  assert.equal(rota.assigneeId, mJ.id);
  assert.match(ai.calls[0].params.system[0].text, /the people who share a home/);
  await h.close();
});

test('balance with three members: a move to someone with more open tasks than the assignee is dropped', async () => {
  let h;
  const ai = fakeAiClient(() => {
    const [mA, mS, mJ] = h.members;
    const mine = h.ctx.tasks.list('open').filter((t) => t.assignee_id === mA.id);
    return {
      summary: 'Uneven.',
      moves: [
        { taskId: mine[0].id, to: mJ.id, reason: 'Jordan has little on' },
        { taskId: mine[1].id, to: mS.id, reason: 'Sam already has more than Alex' },
      ],
    };
  });
  h = await setupHousehold(3, { ai });
  const [alex] = h.clients;
  const [, mS] = h.members;
  for (const title of ['A1', 'A2']) await alex.post('/api/tasks', { title, dueDate: '2026-12-09' });
  for (const title of ['S1', 'S2', 'S3']) await alex.post('/api/tasks', { title, who: 'member', assigneeId: mS.id, dueDate: '2026-12-09' });
  const prop = (await alex.post('/api/ai/balance')).body.proposal;
  assert.equal(prop.items.length, 1);
  assert.equal(prop.items[0].toName, 'Jordan');
  assert.match(ai.calls[0].params.messages[0].content, /people with the most open tasks to the people with the fewest/);
  await h.close();
});

test('plan: a placement into a slot where the person is not free is dropped; a group task goes to a free group member', async () => {
  let h;
  const ai = fakeAiClient((params) => {
    const data = JSON.parse(/<data>\n([\s\S]*)\n<\/data>/.exec(params.messages[0].content)[1]);
    const [mA, mS, mJ] = h.members;
    const byTitle = Object.fromEntries(data.tasks.map((t) => [t.title, t.id]));
    const jordanOnly = data.slots.find((s) => s.freeMembers.length === 1 && s.freeMembers[0] === mJ.id);
    const samOnly = data.slots.find((s) => s.freeMembers.length === 1 && s.freeMembers[0] === mS.id);
    return {
      summary: 'Placed.',
      placements: [
        { taskId: byTitle['Alex job'], slotId: jordanOnly.id, assigneeId: mA.id, reason: 'Alex is not free here' },
        { taskId: byTitle['Group job'], slotId: samOnly.id, assigneeId: mJ.id, reason: 'model picked Jordan, who is not free' },
      ],
    };
  });
  h = await setupHousehold(3, { ai });
  const [alex] = h.clients;
  const [mA, mS, mJ] = h.members;
  const { accountOf } = await import('./helpers.js');
  // Alex and Jordan busy all of Tuesday afternoon, so Sam-only slots exist; Alex and Sam busy Wednesday so Jordan-only slots exist.
  h.fake.setBusy(accountOf(h.ctx, mA.id).id, [{ start: '2026-12-08T17:00:00Z', end: '2026-12-10T02:00:00Z' }]);
  h.fake.setBusy(accountOf(h.ctx, mJ.id).id, [{ start: '2026-12-08T17:00:00Z', end: '2026-12-08T23:00:00Z' }]);
  h.fake.setBusy(accountOf(h.ctx, mS.id).id, [{ start: '2026-12-09T12:00:00Z', end: '2026-12-10T02:00:00Z' }]);
  await alex.post('/api/tasks', { title: 'Alex job' });
  await alex.post('/api/tasks', { title: 'Group job', who: 'either', memberIds: [mS.id, mJ.id] });
  const prop = (await alex.post('/api/ai/plan', { from: '2026-12-07', days: 7 })).body.proposal;
  assert.equal(prop.items.length, 1);
  assert.equal(prop.items[0].title, 'Group job');
  assert.equal(prop.items[0].assigneeId, mS.id);
  await h.close();
});

test('digest for a member outside a group does not count that group task', async () => {
  const h = await setupHousehold(3);
  const [alex, , jordan] = h.clients;
  const [mA, mS] = h.members;
  await alex.post('/api/tasks', { title: 'Group job', who: 'either', memberIds: [mA.id, mS.id], dueDate: '2026-12-07' });
  await alex.post('/api/tasks', { title: 'House job', who: 'either', dueDate: '2026-12-07' });
  assert.equal((await jordan.get('/api/digest')).body.headline, '1 thing today');
  assert.equal((await alex.get('/api/digest')).body.headline, '2 things today');
  await h.close();
});
