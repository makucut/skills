import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createMakucutClient } from '../scripts/makucut-client.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const template = read('../references/external-creative-template.md');
const docs = Array.from(template.matchAll(/```json\n([\s\S]*?)\n```/g), m => JSON.parse(m[1]));

test('external director handoff uses three complete same-work snapshots', () => {
  assert.match(read('../SKILL.md'), /references\/external-creative-workflow\.md/);
  assert.match(read('../references/external-creative-workflow.md'), /external-creative-template\.md/);
  assert.deepEqual(docs.map(d => d.scope), ['outline', 'units', 'shots']);
  const [outline, units, shots] = docs;
  assert.equal(outline.schemaVersion, 1);
  assert.equal(outline.data.treatment.kind, 'mv');
  for (const doc of [units, shots]) {
    assert.deepEqual(doc.data.deleteIds, []);
    for (const key of ['schemaVersion','workId','expectedRevision','audioVersionHash','catalogVersion'])
      assert.equal(doc[key], outline[key]);
  }
  const [unit] = units.data.units;
  let cursor = unit.audioStartMs;
  for (const shot of shots.data.shots) {
    assert.equal(shot.unitId, unit.id);
    assert.deepEqual(shot.assetIds, unit.assetIds);
    assert.equal(shot.startMs, cursor);
    assert.ok(shot.endMs > cursor);
    cursor = shot.endMs;
    assert.ok(shot.framePrompts.startFrame);
    if (shot.productionMode === 'still') assert.deepEqual(Object.keys(shot.framePrompts), ['startFrame']);
  }
  assert.equal(cursor, unit.audioEndMs);
});

test('client sends exactly the reviewed action edit, revision and digest (mock transport)', async () => {
  const original = docs[2];
  const document = structuredClone(original);
  const frames = document.data.shots[1].framePrompts;
  assert.equal(frames.motionType, 'action');
  assert.ok(frames.action && frames.endFrame);
  frames.action = '指尖沿水痕向下滑，停顿一拍。';
  assert.notEqual(frames.action, original.data.shots[1].framePrompts.action);
  const requests = [];
  const digest = 'b'.repeat(64);
  const client = createMakucutClient({
    baseUrl: 'https://example.invalid', token: 'synthetic',
    fetchImpl: async (url, init) => {
      requests.push({ path: new URL(url).pathname, headers: new Headers(init.headers), body: JSON.parse(init.body) });
      return Response.json({ canApply: true, changeDigest: digest });
    },
  });
  const review = await client.preflightTable(document.workId, document);
  assert.equal(requests.length, 1);
  const request = { document, changeDigest: review.changeDigest, confirmed: true, confirmedDeleteIds: [] };
  await client.applyTable(document.workId, request, 'example-key');
  assert.deepEqual(requests.map(r => r.path), ['preflight','apply'].map(op =>
    '/api/v1/works/' + original.workId + '/tables/shots/' + op));
  const expected = structuredClone(original);
  expected.data.shots[1].framePrompts.action = '指尖沿水痕向下滑，停顿一拍。';
  assert.deepEqual(requests[0].body, { document: expected });
  assert.deepEqual(requests[1].body, { document: expected, changeDigest: digest, confirmed: true, confirmedDeleteIds: [] });
  assert.equal(requests[1].headers.get('If-Match'), '"' + original.expectedRevision + '"');
  assert.equal(requests[1].headers.get('Idempotency-Key'), 'example-key');
});

test('the camera example uses a supported English option', () => {
  const guide = read('../references/external-creative-workflow.md');
  const camera = docs[2].data.shots[1].params.camera;
  assert.deepEqual(camera, { mode: 'custom', text: 'pan_right' });
  assert.ok(guide.includes(JSON.stringify(camera)));
  for (const key of ['static','zoom_in','zoom_out','pan_left','pan_right'])
    assert.ok(guide.includes('| `' + key + '` |'));
});

test('different directors can supply a single shot prompt without client style injection (mock transport)', async () => {
  const original = docs[2];
  for (const prompt of ['平涂剪纸，窗框只有一道蓝色轮廓。', 'Handheld documentary. Available light, no color grade.']) {
    const proposed = structuredClone(original);
    proposed.data.shots[1].framePrompts.startFrame = prompt;
    const client = createMakucutClient({
      baseUrl: 'https://example.invalid', token: 'synthetic',
      fetchImpl: async (_url, init) => {
        const { document } = JSON.parse(init.body);
        const frame = document.data.shots[1].framePrompts;
        assert.equal(frame.startFrame, prompt);
        frame.startFrame = original.data.shots[1].framePrompts.startFrame;
        assert.deepEqual(document, original);
        return Response.json({ canApply: true });
      },
    });
    assert.equal((await client.preflightTable(proposed.workId, proposed)).canApply, true);
  }
});
