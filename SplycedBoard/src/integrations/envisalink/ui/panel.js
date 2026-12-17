/**
 * Envisalink (Universal) dashboard panel: panel status, Arm/Disarm, zones, and setup.
 * Inline handlers call window.Evl.*.
 */
(() => {
  let ctx = null;
  let running = false;
  let state = { link: null, status: 'UNKNOWN', armed: null, ready: null, zones: {}, actions: [], settings: {} };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => ctx.esc(s);

  function render() {
    const s = state;
    const connected = running && s.link === true;
    const level = !running ? 'off' : s.link === false ? 'error' : s.link == null ? 'warn' : s.armed ? 'warn' : 'ok';
    $('evlDot').className = `status-dot ${level}`;
    $('evlStatusText').textContent = !running ? 'Switched off'
      : s.link === false ? 'Not reachable' : s.link == null ? 'Connecting…'
      : s.armed ? 'Armed' : s.ready ? 'Ready' : 'Not ready';

    $('evlBig').textContent = !connected ? '—' : s.armed ? 'Armed' : s.ready ? 'Ready' : 'Not ready';
    $('evlBig').className = `evl-big ${connected ? (s.armed ? 'armed' : s.ready ? 'ready' : 'notready') : ''}`;
    $('evlSub').textContent = connected && s.status && !['READY', 'NOT_READY', 'ARMED'].includes(s.status)
      ? `Panel reports: ${s.status.replace(/_/g, ' ').toLowerCase()}` : '';

    // Buttons reflect what the page actually offers (keyswitch-safe)
    const canArm = s.actions.includes('ARM');
    const canDisarm = s.actions.includes('DISARM');
    $('evlArm').disabled = !connected || !canArm;
    $('evlDisarm').disabled = !connected || !canDisarm;

    const zones = Object.entries(s.zones).sort((a, b) => a[0] - b[0]);
    $('evlZones').innerHTML = zones.length
      ? zones.map(([n, open]) => `<div class="evl-zone ${open ? 'open' : ''}" title="Zone ${esc(n)}: ${open ? 'open' : 'closed'}">${esc(n)}</div>`).join('')
      : '<div class="evl-muted">No zones reported.</div>';
  }

  function renderSettings() {
    const s = state.settings || {};
    $('evlHost').value = s.host || '';
    $('evlUser').value = s.user || 'user';
    $('evlPoll').value = s.pollMs || '';
    $('evlPass').value = '';
    $('evlPass').placeholder = s.passwordSet ? 'Saved (type to replace)' : '';
    $('evlPassNote').textContent = s.passwordSet ? 'A password is saved.' : 'The same password you use on the Envisalink web page.';
  }

  async function arm() { await command('/arm', 'Arm'); }
  async function disarm() { await command('/disarm', 'Disarm'); }

  async function command(path, what) {
    try {
      await ctx.api('GET', path);
      ctx.toast(`${what} sent`, 'success');
    } catch (err) {
      ctx.toast(`${what}: ${err.message}`, 'error');
    }
  }

  async function saveSettings() {
    const alert = $('evlAlert');
    const body = { host: $('evlHost').value.trim(), user: $('evlUser').value.trim() || 'user', pollMs: Number($('evlPoll').value) || undefined };
    if ($('evlPass').value) body.password = $('evlPass').value;
    try {
      const res = await ctx.api('PUT', '/settings', body);
      state.settings = res.settings;
      renderSettings();
      alert.className = 'alert alert-success show';
      alert.textContent = 'Saved. Reconnecting…';
    } catch (err) {
      alert.className = 'alert alert-error show';
      alert.textContent = err.message;
    }
  }

  async function load() {
    try {
      state = await ctx.api('GET', '/state');
      render();
      renderSettings();
    } catch (err) {
      ctx.toast(err.message, 'error');
    }
  }

  window.Evl = { arm, disarm, saveSettings };

  SB.registerPanel('envisalink', {
    init(context) { ctx = context; },
    onStateChange(integration) {
      const was = running;
      running = integration.running;
      if (running && !was) load();
      render();
    },
    onMessage(msg) {
      if (msg.type === 'state') {
        state = { ...state, ...msg.state };
        render();
        if (msg.state.settings) renderSettings();
      }
    },
  });
})();
