import test from 'node:test';
import assert from 'node:assert/strict';
import { createMakucutClient } from '../scripts/makucut-client.mjs';

test('asset text defaults to preview, writes one field only and verifies the readback', async () => {
  const calls = [];
  const client = createMakucutClient({baseUrl:'http://localhost', fetchImpl: async (url, init) => {
    calls.push([new URL(url).pathname, init.method, init.body && JSON.parse(init.body)]);
    return Response.json(init.method === 'GET'
      ? {work:{id:'W',revision:3,assets:[{id:'A',prompt:''}]}}
      : {revision:init.method === 'POST' ? 2 : 3});
  }});
  const edit = (fields,save) => client.editAssetText('W','A',2,fields,save);
  await assert.rejects(edit({prompt:'p',description:'d'},true));
  await assert.rejects(edit({name:'x'},true));
  await edit({description:'a\nb'});
  assert.equal((await edit({prompt:''},true)).verified,true);
  assert.deepEqual(calls, [
    ['/api/v1/works/W/assets/A/preview-text','POST',{revision:2,description:'a\nb'}],
    ['/api/v1/works/W/assets/A','PATCH',{revision:2,prompt:''}],
    ['/api/v1/works/W','GET',undefined],
  ]);
  await assert.rejects(edit({prompt:'different'},true),/readback/);
  assert.equal(calls.length,5);
});
