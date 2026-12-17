/**
 * Envisalink (Universal mode): the web-page parser, and the whole integration over HTTP against
 * a stand-in Envisalink — status polling, arm and disarm. Remove with src/integrations/envisalink/.
 */
const h = require('./support/harness');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { parsePage, EnvisalinkWeb } = require('../SplycedBoard/src/integrations/envisalink/web');
const { startMockEnvisalink } = require('./support/mock-envisalink');

test('the parser reads a real Envisalink Universal page', () => {
  const sample = path.join(__dirname, 'fixtures', 'evl_home.html');
  if (!fs.existsSync(sample)) return; // the captured page, when present
  const p = parsePage(fs.readFileSync(sample, 'utf8'));
  assert.equal(p.status, 'NOT_READY');
  assert.deepEqual(p.actions.ARM, { action: '2', params: { A: '1', p: '1' } });
});

test('the parser handles the armed page and the disarm button', () => {
  const armed = '<TD>System</TD><TD BGCOLOR="WHITE">Armed </TD><TD></TD><TD>'
    + '<FORM ACTION=2 METHOD=GET><INPUT TYPE=HIDDEN NAME=A VALUE=1><INPUT TYPE=SUBMIT VALUE=DISARM><input type=hidden name=p value=1></FORM></TD>';
  const p = parsePage(armed);
  assert.equal(p.status, 'ARMED');
  assert.deepEqual(p.actions.DISARM, { action: '2', params: { A: '1', p: '1' } });
  assert.equal(p.actions.ARM, undefined, 'no ARM button while armed');
});

test('press only fires a button that is on the page (keyswitch safety)', async () => {
  const mock = await startMockEnvisalink({ password: 'secret' });
  const web = new EnvisalinkWeb({ host: mock.host, password: 'secret' });
  try {
    await assert.rejects(web.press('DISARM'), /isn't available/, 'can\'t disarm while disarmed');
    await web.press('ARM');
    assert.equal(mock.state.armed, true);
    await assert.rejects(web.press('ARM'), /isn't available/, 'can\'t arm while armed');
    await web.press('DISARM');
    assert.equal(mock.state.armed, false);
  } finally {
    await mock.close();
  }
});

test('a wrong password is reported', async () => {
  const mock = await startMockEnvisalink({ password: 'right' });
  const web = new EnvisalinkWeb({ host: mock.host, password: 'wrong' });
  try {
    await assert.rejects(web.read(), /rejected the password/);
  } finally {
    await mock.close();
  }
});

test('the integration: status polling, arm and disarm over HTTP', async (t) => {
  const mock = await startMockEnvisalink({ password: 'secret' });
  h.patchSettings('envisalink', { host: mock.host, user: 'user', password: 'secret', pollMs: 50 });
  h.setEnabled({ envisalink: true, lutron: false, scli: false });
  const hub = await h.startHub();
  t.after(async () => { await hub.stop(); await mock.close(); });

  await h.waitFor(async () => (await hub.get('/api/envisalink/status')).json.link, { what: 'reachable' });
  let st = (await hub.get('/api/envisalink/status')).json;
  assert.deepEqual([st.armed, st.ready, st.status], [false, false, 'NOT_READY']);
  assert.equal(Object.keys(st.zones).length, 16);

  // Password never leaks to the dashboard
  const state = (await hub.get('/api/envisalink/state')).json;
  assert.equal(state.settings.passwordSet, true);
  assert.equal(state.settings.password, undefined);

  // Arm, then disarm; status follows each because /arm re-reads the page
  assert.equal((await hub.get('/api/envisalink/arm')).json.armed, true);
  assert.equal(mock.state.arms, 1);
  await h.waitFor(async () => (await hub.get('/api/envisalink/status')).json.armed, { what: 'armed' });

  assert.equal((await hub.get('/api/envisalink/arm')).status, 409, 'arming while armed is refused, not toggled');
  assert.equal(mock.state.arms, 1, 'and no keyswitch pulse was sent');

  assert.equal((await hub.get('/api/envisalink/disarm')).json.armed, false);
  assert.equal(mock.state.disarms, 1);
  await h.waitFor(async () => !(await hub.get('/api/envisalink/status')).json.armed, { what: 'disarmed' });
});
