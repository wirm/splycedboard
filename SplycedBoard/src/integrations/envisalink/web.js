/**
 * Reads and drives an Envisalink running in Universal mode through its local web page — the
 * only interface that mode exposes (it has no TPI on 4025). The page at /2, behind HTTP Basic
 * auth, shows the panel's System status and carries the ARM / DISARM button as a GET form:
 *
 *     <TD>System</TD><TD ...>Not Ready </TD> ... <FORM ACTION=2 METHOD=GET>
 *         <INPUT TYPE=HIDDEN NAME=A VALUE=1><INPUT TYPE=SUBMIT VALUE=ARM>
 *         <input type=hidden name=p value=1></FORM>
 *
 * So ARM is GET /2?A=1&p=1. The page only shows DISARM once armed, so we never hard-code it —
 * we press whichever button is on the page right now. On a Neo wired per EyezOn's Universal
 * example, the arm input is a Momentary Keyswitch zone, which *toggles*: a blind ARM while
 * armed would disarm. So a command is sent only when its button is actually present.
 *
 * Zones 1–16 on the page are the Envisalink's own board zones. On the Neo example, zone 1 is
 * PGM1 (armed) and zone 2 is PGM2 (alarm), so we surface them too; what they mean depends on
 * how the installer wired the UNO board.
 *
 * Mirrors the field parsing of the standalone Python bridge, which was checked against the
 * real page.
 */
const STATUS_RE = /<TD>\s*System\s*<\/TD>\s*<TD[^>]*>([^<]*)<\/TD>/i;
const FORM_RE = /<FORM\s+ACTION=["']?([^\s>"']+)["']?[^>]*>([\s\S]*?)<\/FORM>/gi;
const INPUT_RE = /<INPUT\b([^>]*)>/gi;
const ATTR_RE = /(\w+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi;
const ZONE_RE = /<SPAN\s+TITLE="(OPEN|CLOSED)[^"]*"[^>]*>\s*(\d+)\s*<\/SPAN>/gi;

/** Panel text → a stable token: "Not Ready" → NOT_READY, "ARM" → ARM. */
function norm(text) {
  return String(text).trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'UNKNOWN';
}

/** What the page shows: the System status, the buttons on it, and each zone's state. */
function parsePage(html) {
  const statusMatch = STATUS_RE.exec(html);
  const status = statusMatch ? norm(statusMatch[1]) : 'UNKNOWN';

  const actions = {};
  for (const [, action, body] of html.matchAll(FORM_RE)) {
    const params = {};
    let label = null;
    for (const [, attrs] of body.matchAll(INPUT_RE)) {
      const a = {};
      for (const [, k, v] of attrs.matchAll(ATTR_RE)) a[k.toLowerCase()] = v.replace(/^["']|["']$/g, '');
      const kind = (a.type || '').toLowerCase();
      if (kind === 'hidden' && a.name) params[a.name] = a.value || '';
      else if (kind === 'submit') label = norm(a.value || '');
    }
    if (label) actions[label] = { action, params };
  }

  const zones = {};
  for (const [, state, num] of html.matchAll(ZONE_RE)) zones[Number(num)] = state.toUpperCase() === 'OPEN';

  return { status, actions, zones };
}

/** `params` object → "A=1&p=1", in the page's own order. */
function query(params) {
  return Object.entries(params).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
}

class EnvisalinkWeb {
  /** @param {{host, user?, password, fetchImpl?, timeoutMs?}} opts */
  constructor({ host, user = 'user', password, fetchImpl = fetch, timeoutMs = 8000 }) {
    this.host = host;
    this.auth = 'Basic ' + Buffer.from(`${user}:${password}`).toString('base64');
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  /** GET a path under the Envisalink, with Basic auth; returns the body text. */
  async get(path) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(`http://${this.host}/${path}`, { headers: { Authorization: this.auth }, signal: ctrl.signal });
      if (res.status === 401) throw Object.assign(new Error('The Envisalink rejected the password'), { status: 401 });
      if (!res.ok) throw new Error(`Envisalink returned HTTP ${res.status}`);
      return await res.text();
    } finally {
      clearTimeout(timer);
    }
  }

  /** Read the Home page (/2) and parse it. */
  async read() {
    return parsePage(await this.get('2'));
  }

  /**
   * Press a button by its label (ARM / DISARM) — but only if it's on the page now, so the
   * keyswitch toggle can't be fired the wrong way. Returns the fresh page after.
   */
  async press(label, page) {
    const current = page || (await this.read());
    const entry = current.actions[norm(label)];
    if (!entry) {
      const available = Object.keys(current.actions).join(', ') || 'none';
      throw Object.assign(new Error(`${label} isn't available right now (on the page: ${available})`), { status: 409 });
    }
    const q = query(entry.params);
    await this.get(`${entry.action}${q ? `?${q}` : ''}`);
  }
}

module.exports = { EnvisalinkWeb, parsePage, norm, query };
