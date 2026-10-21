# DSC PowerSeries Pro (ITv2) — proof of concept

SplycedBoard talks to a DSC PowerSeries Pro (HS3032 / HS3128 / HS3248) or PowerSeries Neo
panel over **ITv2**, DSC's third-party integration protocol, through the panel's IP
communicator. For now it's dashboard only: arm away / stay / night, disarm, and zone status.
There's no Savant profile yet. If the dashboard can talk to the panel, Savant can talk to
SplycedBoard.

It's a **beta** feature: it only shows up (in the menu, on the Overview, in the installer)
with **Settings → Beta features** switched on. Switched off, it's hidden and stopped.

The test it exists for: Alarm.com on one of the panel's communication paths and the ITv2
integration session on the other, at the same time. (Savant's own DSC Neo profiles say their
ITv2 link can't run alongside an Alarm.com CD8080, because both use the same integration
port.)

## How it works

- **The ITv2 session.** The panel's communicator dials SplycedBoard (it's programmed with the
  Savant host's IP as its integration server) and the two open a session, encrypted with
  AES-128 using keys from the integration ID and access code. The panel picks the encryption
  type: type 1 (an 8-digit access code) or type 2 (32 hex digits). Savant's own DSC Neo
  profiles speak the same protocol through a plugin built into SavantOS
  (`ITv2Protocol.avccoproc`); SplycedBoard does that job itself. The protocol details come
  from the open-source ITv2 servers (NeoHub, LawPaul's dsc-itv2) and real packet captures;
  DSC only gives its specification out under NDA.
- **The dashboard** (DSC PowerSeries Pro in the nav) has three tabs:
  - **Panel**: partitions, with arm and disarm (a user code each time; it isn't stored), and
    zones with their status and labels.
  - **Connection**: the settings (the port SplycedBoard listens on, the integration ID and
    access code) and the session's state.
  - **Messages**: every ITv2 message both ways, decrypted and decoded, with user codes
    masked. Copy it out when something doesn't work.

## Setting it up

1. **In SplycedBoard**: Settings → **Beta features** on, then switch **DSC PowerSeries Pro**
   on (Overview). Its **Connection** tab takes the integration ID and access code below.
2. **PowerSeries Pro: switch its Ethernet on.** `[*][8][installer code][383]` option 3, "Ethernet
   Enable", is **off** from the factory, and until it's on the panel's Ethernet port won't even
   link (installation manual, page 135). Its IP then comes from DHCP: `[851][001]` left at
   `000.000.000.000`; an address there makes it static, with `[002]` and `[003]` to match.
3. **Program the communicator** (installer programming: `[*][8][installer code][851][section]`).
   Use an integration session nothing else uses. The values below (session 1) are what a real
   **PowerSeries Pro connected with** — firmware 1.40.01.16, type 2 encryption, on 2026-10-21.
   Sessions 2–4 repeat the same sections 27 further on (session 2 `[450]`–`[460]`), but on that
   panel session 1 is the one that worked. The integration ID `[422]` is shared by all sessions.

   | Section | PowerSeries Pro (confirmed) | PowerSeries Neo (communicator firmware 5.x) |
   |---|---|---|
   | `[422]` integration ID | read it (12 characters) into SplycedBoard | the same |
   | access code | `[423]`: 8 digits, entered once (the panel stores it 32 wide); SplycedBoard takes the 8 digits repeated 4 times | type 1: `[423]`, 8 hex digits; type 2: `[700]`, 32 hex |
   | `[425]` options | **3 and 5 only** (Ethernet + ITv2). **Not 4** — option 4 stopped it dialing | 3 and 5 (type 1), or 3, 4, 5 (type 2) |
   | `[426]` options | **3 only** (real-time notification). **Not 4** | 3 only |
   | `[428]` server IP | the Savant host's IP, 3 digits an octet | the same |
   | `[429]` port | `03072` (decimal on the Pro) | `0C00` (hex: 3072) |
   | `[431]` server DNS | blank (a name there is used instead of `[428]`) | the same |

   Two more switches, outside `[851]`, that the panel needs before it will dial (from JCI's own
   Victor ITv2 guide):
   - **`[383]` option 3 "Ethernet Enable" = ON.** Off from the factory; until it's on the
     on-board Ethernet port won't even link.
   - **`[401]` option 7 "AltCom DLS Enb" = ON.**
   - **`[382]` option 5** = the Alarm.com / interactive communicator. See "Running alongside
     Alarm.com" below. For an ITv2-only test, **leave it OFF**.

   Then leave programming (`[#]` until out) and reboot: power the panel down (AC **and**
   battery) and back up. `[851][999]` = `55` is documented as resetting the *cellular* module and
   did nothing on the on-board-Ethernet Pro, so power-cycle instead. (`00` there factory-defaults
   the communicator, erasing all of the above — only use it to start clean, then reprogram.)
   - **Avoid the polling modes** (`[426]` options 1 and 2): a Pro set to TCP polling sends
     HTTP, not ITv2.
   - Newer communicator firmware (5.63) first offers an undocumented "type 3" encryption;
     SplycedBoard turns it down, as Johnson Controls' own cloud does, and the panel falls back
     to type 1 or 2.
4. Watch the **Messages** tab: the panel dials in, the session opens (`Session open (AES-128-ECB,
   type 2)`), the panel reports its partitions and zones, and the Panel tab fills in. A wrong
   integration ID or access code shows there, during the handshake.
5. **If the panel never dials:** it's almost always `[425]`/`[426]` (extra option bits — keep
   `[425]` to 3 and 5, `[426]` to 3), `[383]` option 3 off, or `[382]` option 5 on with a
   troubled module (see below). Nothing reaches the Messages tab until the panel connects.

## Running alongside Alarm.com

The point of this integration is to run **with** Alarm.com, not instead of it. On a PowerSeries
Pro the two are separate subsystems, so they don't fight over an integration session:

- **SplycedBoard (ITv2)** → an `[851]` integration session → the panel's **on-board Ethernet**.
- **Alarm.com** → the **interactive communicator**, a separate plug-in cell/Ethernet module,
  turned on with `[382]` option 5. It is *not* an ITv2 session.

So you do not need two ITv2 sessions for this; one (session 1, SplycedBoard) is right, and
Alarm.com rides its own module.

**Watch the module's health, though.** On 2026-10-21, with a live ITv2 session already open,
turning `[382]` option 5 on did not disturb it. But after a power cycle, with the Alarm.com
module present yet **not linking** (lights flashing, its Ethernet down), the panel would not
bring the ITv2 path back up at all. So the dependency is the Alarm.com module actually being
healthy and linked — which is the alarm dealer's / Alarm.com's side (account activation, signal,
cabling). A full simultaneous test needs them to get that module online first. With `[382]`
option 5 **off**, ITv2 runs on its own.

## Known gaps (as of this first real-panel test)

- **Zone labels don't populate.** A Pro sends them wrapped in a "long packet" container
  (ITv2 `0x0622`); SplycedBoard logs it but doesn't unwrap it yet, so the label requests time
  out and the zone table shows no names. Fix: unwrap `0x0622` the way `0x0623` already is, in
  `src/integrations/dsc/itv2/session.js` / `messages.js`. Status, arm and disarm are unaffected.
- The panel repeats `0x0823` (trouble detail) messages, which SplycedBoard logs raw.

## Removing it

Everything is in one place, so taking it out is deleting files:

| What | Where |
|---|---|
| The integration | `SplycedBoard/src/integrations/dsc/` (protocol, panel model, dashboard page) |
| Its registry line | `'dsc'` in `SplycedBoard/src/integrations/index.js` |
| This page | `SplycedBoard/docs/dsc.md` |
| Tests | `test/dsc.test.js`, `test/dsc-session.test.js`, `test/support/mock-dsc.js` |
| On a host | `data/dsc/` (its settings) in SplycedBoard's data folder |
