/**
 * A stand-in for an Envisalink in Universal mode: serves the real page shape at /2 behind
 * Basic auth, and toggles armed when the keyswitch button (A=1&p=1) is pressed — modelling the
 * Momentary Keyswitch the arm input is wired to. Remove with src/integrations/envisalink/.
 */
const http = require('http');

function page(armed) {
  const system = armed ? 'Armed' : 'Not Ready';
  // Only the button for the current state is shown, exactly as the device does.
  const button = armed
    ? '<FORM ACTION=2 METHOD=GET><INPUT TYPE=HIDDEN NAME=A VALUE=1><INPUT TYPE=SUBMIT VALUE=DISARM><input type=hidden name=p value=1></FORM>'
    : '<FORM ACTION=2 METHOD=GET><INPUT TYPE=HIDDEN NAME=A VALUE=1><INPUT TYPE=SUBMIT VALUE=ARM><input type=hidden name=p value=1></FORM>';
  const zone = (n) => `<TD BGCOLOR=#000000><SPAN TITLE="CLOSED: ">${n}</SPAN></TD>`;
  const zones = Array.from({ length: 16 }, (_, i) => zone(i + 1)).join('');
  return `<HTML><TITLE>Envisalink 4MAX</TITLE><meta http-equiv="refresh" content="60;url=2"><BODY>`
    + `<TABLE><TR><TH COLSPAN=2>Security Subsystem - Universal Mode</TH></TR>`
    + `<TR><TD><H2>Zone Status</H2><TABLE><TR>${zones}</TR></TABLE></TD>`
    + `<TD><H2>System Status</H2><TABLE><TR><TD>System</TD><TD BGCOLOR="WHITE">${system} </TD>`
    + `<TD></TD><TD>${button}</TD></TR></TABLE></TD></TR></TABLE></BODY></HTML>`;
}

async function startMockEnvisalink({ user = 'user', password = 'test', armed = false } = {}) {
  const state = { armed, arms: 0, disarms: 0 };
  const expected = 'Basic ' + Buffer.from(`${user}:${password}`).toString('base64');
  const server = http.createServer((req, res) => {
    if (req.headers.authorization !== expected) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic' });
      res.end('Unauthorized');
      return;
    }
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/2') {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    if (url.searchParams.get('A') === '1' && url.searchParams.get('p') === '1') {
      state.armed = !state.armed;
      state[state.armed ? 'arms' : 'disarms'] += 1;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(page(state.armed));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    host: `127.0.0.1:${port}`,
    state,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

module.exports = { startMockEnvisalink, page };
