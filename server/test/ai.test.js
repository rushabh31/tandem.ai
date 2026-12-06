import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupPair, fakeAiClient } from './helpers.js';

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
