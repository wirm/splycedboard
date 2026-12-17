/**
 * Envisalink (Universal mode) integration — see web.js for how it reads the panel.
 *
 * A DSC/Honeywell panel whose integration port is taken by Alarm.com can still reach Savant
 * through an Envisalink in Universal mode: the Envisalink is wired to the panel's outputs
 * (armed, alarm) and a keyswitch arm input, and all SplycedBoard needs is its local web page.
 * This runs on the Savant host, polls that page, and gives Savant arm/disarm + ready status
 * over the usual HTTP — so Alarm.com and Savant run at once, on separate hardware.
 *
 * Settings (data/envisalink/settings.json):
 *   host      the Envisalink's IP
 *   user      web-page username (default "user")
 *   password  web-page password (never sent back to the dashboard)
 *   pollMs    how often to read the page (default 2000)
 */
const express = require('express');

const { EnvisalinkWeb } = require('./web');

const DEFAULT_POLL_MS = 2000;
const FAILS_TO_DOWN = 3; // reads that must fail in a row before we call the link down

class EnvisalinkIntegration {
  constructor(ctx) {
    this.ctx = ctx;
    this.log = ctx.log;
    this.web = null;
    this.timer = null;
    this.stopped = true;
    this.fails = 0;
    this.state = { link: null, status: 'UNKNOWN', armed: null, ready: null, zones: {}, actions: [], error: null, lastOk: null };
    this.router = this._routes();
  }

  async start() {
    const s = this.ctx.settings.load();
    if (!s.host || !s.password) {
      this.state.error = 'Not set up — enter the Envisalink address and password';
      return;
    }
    this.web = new EnvisalinkWeb({ host: s.host, user: s.user || 'user', password: s.password });
    this.stopped = false;
    this.fails = 0;
    this._poll();
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.timer = null;
    this.web = null;
  }

  status() {
    if (!this.web) return { level: 'idle', text: this.state.error || 'Not set up' };
    if (this.state.link === false) return { level: 'error', text: this.state.error || 'Envisalink not reachable' };
    if (this.state.link == null) return { level: 'warn', text: 'Connecting…' };
    const armed = this.state.armed ? 'Armed' : this.state.ready ? 'Ready' : 'Not ready';
    return { level: 'ok', text: `Connected · ${armed}` };
  }

  hello() {
    return [{ type: 'state', state: this._public() }];
  }

  // ── Polling ────────────────────────────────────────────────────────────────

  _pollMs() {
    return this.ctx.settings.load().pollMs || DEFAULT_POLL_MS;
  }

  _poll() {
    if (this.stopped) return;
    this._readOnce().finally(() => {
      if (!this.stopped) this.timer = setTimeout(() => this._poll(), this._pollMs());
    });
  }

  async _readOnce() {
    if (!this.web) return;
    try {
      const page = await this.web.read();
      this.fails = 0;
      this._apply(page);
    } catch (err) {
      this.fails += 1;
      this.state.error = err.message;
      if (this.fails >= FAILS_TO_DOWN && this.state.link !== false) {
        this.state.link = false;
        this.log.warn(`Envisalink unreachable: ${err.message}`);
        this._changed();
      }
    }
  }

  /** Fold a fresh page into our state and broadcast if anything the dashboard shows changed. */
  _apply(page) {
    const actions = Object.keys(page.actions).sort();
    // The panel is armed when it offers DISARM (ARM only shows while disarmed) — more reliable
    // than guessing the armed status text, which varies by panel.
    const armed = actions.includes('DISARM');
    const ready = page.status === 'READY';
    const before = JSON.stringify([this.state.link, this.state.status, armed, ready, actions, this.state.zones]);
    this.state.link = true;
    this.state.status = page.status;
    this.state.armed = armed;
    this.state.ready = ready;
    this.state.actions = actions;
    this.state.zones = page.zones;
    this.state.error = null;
    this.state.lastOk = Date.now();
    if (JSON.stringify([true, page.status, armed, ready, actions, page.zones]) !== before) this._changed();
  }

  _changed() {
    this.ctx.broadcast('state', { state: this._public() });
    this.ctx.statusChanged();
  }

  _public() {
    const s = this.ctx.settings.load();
    return {
      ...this.state,
      settings: { host: s.host || '', user: s.user || 'user', pollMs: s.pollMs || DEFAULT_POLL_MS, passwordSet: Boolean(s.password) },
    };
  }

  // ── HTTP ─────────────────────────────────────────────────────────────────

  _routes() {
    const router = express.Router();
    const handle = (fn) => async (req, res) => {
      try {
        res.json(await fn(req));
      } catch (err) {
        res.status(err.status || 500).json({ error: err.message });
      }
    };
    const connected = () => {
      if (!this.web) throw Object.assign(new Error('Envisalink not set up'), { status: 409 });
      return this.web;
    };

    // What Savant's profile polls. These fields are pre-shaped for Savant's security UI: there's
    // one partition, so each maps straight onto that partition's state (…_1) with no logic in the
    // XML. Values use Savant's own vocabulary (CurrentPartitionStatus "Away"/"Ready"/"Not Ready",
    // CurrentPartitionArmingStatus "ArmedAway"/"Disarmed"). The keyswitch only arms away-style.
    router.get('/status', handle(() => {
      const armed = Boolean(this.state.armed);
      const ready = Boolean(this.state.ready);
      return {
        link: this.state.link === true,
        status: this.state.status,
        armed,
        ready,
        arming: armed ? 'ArmedAway' : 'Disarmed',             // CurrentPartitionArmingStatus_1
        partitionStatus: armed ? 'Away' : ready ? 'Ready' : 'Not Ready', // CurrentPartitionStatus_1
        isArmed: armed,                                        // IsPartitionArmed_1
        isDisarmed: !armed,                                    // IsPartitionDisarmed_1
        isReady: !armed && ready,                              // IsPartitionReady_1
        isNotReady: !armed && !ready,                          // IsPartitionNotReady_1
        isAlarm: false,                                        // IsPartitionAlarmActive_1 (not tracked yet)
        partition: 1,
        zones: this.state.zones,
      };
    }));

    // Savant arms/disarms here. A command only fires if that button is on the page, so the
    // keyswitch can't be toggled the wrong way; then we re-read at once so status catches up.
    const command = (label) => handle(async () => {
      await connected().press(label);
      await this._readOnce();
      return { ok: true, armed: Boolean(this.state.armed), status: this.state.status };
    });
    router.get('/arm', command('ARM'));
    router.get('/disarm', command('DISARM'));

    // Dashboard
    router.get('/state', handle(() => this._public()));
    router.put('/settings', handle(async (req) => {
      const b = req.body || {};
      const current = this.ctx.settings.load();
      const next = {
        host: String(b.host ?? current.host ?? '').trim(),
        user: String(b.user ?? current.user ?? 'user').trim() || 'user',
        password: b.password != null && b.password !== '' ? String(b.password) : current.password || '',
        pollMs: b.pollMs ? Math.max(500, Number(b.pollMs)) : current.pollMs || DEFAULT_POLL_MS,
      };
      if (!next.host) throw Object.assign(new Error('Enter the Envisalink address'), { status: 400 });
      if (!next.password) throw Object.assign(new Error('Enter the web-page password'), { status: 400 });
      this.ctx.settings.save(next);
      this.log.info(`Settings saved (host ${next.host}); reconnecting`);
      await this.stop();
      await this.start();
      this.ctx.statusChanged();
      return { settings: this._public().settings };
    }));

    return router;
  }
}

module.exports = { create: (ctx) => new EnvisalinkIntegration(ctx) };
