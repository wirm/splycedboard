# Envisalink (Universal mode)

Gives Savant **arm / disarm and ready-status** from a DSC/Honeywell alarm panel through an
**Envisalink running in Universal mode**, by reading the Envisalink's local web page. It's for
the case where the panel's own integration port is taken by **Alarm.com**: the Alarm.com
communicator keeps running untouched, and the Envisalink is a *separate* device, so Savant and
Alarm.com run at the same time on separate hardware — which a single DSC integration session
can't do.

## Why the web page

In Universal mode the Envisalink runs EyezOn's UNO firmware and exposes **no local protocol
port** — port 4025 (the TPI) is refused and the network page has no TPI section. The only local
interface is the web panel. SplycedBoard reads it on the Savant host (no separate Pi, no
Python) and presents the alarm to Savant over the usual HTTP on 47200.

## How it's wired (per EyezOn's Universal-mode example for a Neo)

The Envisalink only knows what's wired to its board:
- The panel's **armed** and **alarm** outputs (PGM1 / PGM2) go to Envisalink zones 1 and 2.
- An Envisalink output drives a panel zone set to **Momentary Keyswitch Arm**, so one pulse
  **toggles** arm/disarm.

Because the arm input toggles, SplycedBoard only ever presses the button the web page is
actually showing — ARM while disarmed, DISARM while armed — so a command can't fire the
keyswitch the wrong way. Individual door status isn't available unless each door circuit is also
wired to an Envisalink board.

## Setup

1. Give the Envisalink a fixed IP (DHCP reservation or static).
2. In SplycedBoard → **Envisalink (Universal)** → **Setup**: enter the Envisalink's address,
   the web username (usually `user`) and the web-page password, and save.
3. The panel's **ready / not ready / armed** status should appear, and **Arm** / **Disarm**
   control it. Test both from the dashboard before wiring Savant.

## What Savant talks to

| | |
|---|---|
| `GET /api/envisalink/status` | `{ link, status, armed, ready, zones }` — what the profile polls |
| `GET /api/envisalink/arm` | press ARM (refused with 409 if already armed) |
| `GET /api/envisalink/disarm` | press DISARM (refused if already disarmed) |

The Savant profile is a Security_system component that polls `status` and arms/disarms through
those paths. (Profile pending a confirmation of the live armed page.)

## Caveat

This reads an undocumented web page. EyezOn can change it in a firmware update and quietly break
the integration, so the dashboard shows the link going down if status stops coming.
