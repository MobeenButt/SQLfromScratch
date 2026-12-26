const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('./index');

test('local API request boundaries without a database', async t => {
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await require('node:events').once(server, 'listening');
  async function submit(command, origin = 'http://127.0.0.1:3000') {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/execute', {
      method: 'POST',
      headers: { origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ command })
    });
    return response.status;
  }
  assert.equal(await submit('HELP', 'https://example.org'), 403);
  for (const invalid of ['HELP\nHELP', 'HELP\r', 'EXIT', ' ', null, 42]) {
    assert.equal(await submit(invalid), 400);
  }
  assert.equal(await submit('x'.repeat(17000)), 413);
  assert.equal(await submit('HELP'), 503);
});
