/* Styles for everything TS+ draws, scoped to its shadow root. */
globalThis.TSSPlusStyles = `
:host {
  all: initial;
  --navy: #182b49;
  --blue: #00629b;
  --gold: #ffcd00;
  --bg: #ffffff;
  --bg-2: #f4f6f9;
  --bg-3: #e8ecf2;
  --fg: #1d2433;
  --fg-2: #5a6478;
  --line: #d9dee7;
  --accent: var(--blue);
  --danger: #c62828;
  --ok: #2e7d32;
  --shadow: 0 12px 40px rgba(16, 24, 40, .22), 0 2px 8px rgba(16, 24, 40, .12);
  font: 14px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  color: var(--fg);
}
:host(.dark) {
  --bg: #1b2230;
  --bg-2: #232b3b;
  --bg-3: #2d3748;
  --fg: #e7ebf3;
  --fg-2: #a3adc2;
  --line: #3a4559;
  --accent: #4fb3e8;
  --shadow: 0 12px 40px rgba(0, 0, 0, .5);
}
/* High contrast: black and white, and lines you can see. */
:host(.contrast) {
  --bg: #ffffff; --bg-2: #ffffff; --bg-3: #ffffff; --fg: #000000; --fg-2: #000000; --line: #000000;
  --accent: #000000; --danger: #ab0000; --ok: #006362; --shadow: none;
}
:host(.contrast.dark) {
  --bg: #000000; --bg-2: #000000; --bg-3: #000000; --fg: #ffffff; --fg-2: #ffffff; --line: #ffffff;
  --accent: #ffffff; --danger: #ff5e5e; --ok: #99cc99;
}
:host(.contrast) .btn.primary { color: var(--bg); }
* { box-sizing: border-box; }
button, input, select { font: inherit; color: inherit; }

.btn {
  border: 1px solid var(--line); background: var(--bg); color: var(--fg);
  padding: 6px 12px; border-radius: 8px; cursor: pointer; white-space: nowrap;
  transition: background .12s, border-color .12s;
}
.btn:hover { background: var(--bg-2); border-color: var(--fg-2); }
.btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
.btn.primary:hover { filter: brightness(1.08); }
.btn.danger { color: var(--danger); }
.btn.small { padding: 3px 8px; font-size: 12px; }
.btn:focus-visible, .icon-btn:focus-visible, input:focus-visible, select:focus-visible {
  outline: 2px solid var(--gold); outline-offset: 2px;
}
.icon-btn {
  border: 0; background: transparent; width: 32px; height: 32px; border-radius: 8px;
  font-size: 22px; line-height: 1; cursor: pointer; color: inherit;
}
.icon-btn:hover { background: rgba(255,255,255,.14); }
input[type=text], input[type=number], input[type=date], input:not([type]), select {
  border: 1px solid var(--line); background: var(--bg); border-radius: 8px; padding: 6px 8px; min-width: 0;
}
:host(.dark) input, :host(.dark) select { color-scheme: dark; }

/* ---------- Toasts ---------- */
.toasts {
  position: fixed; right: 20px; bottom: 84px; display: flex; flex-direction: column; gap: 10px;
  align-items: flex-end; pointer-events: none;
}
.toast {
  pointer-events: auto; display: flex; align-items: center; gap: 12px; max-width: 420px;
  background: var(--navy); color: #fff; padding: 10px 10px 10px 16px; border-radius: 12px;
  box-shadow: var(--shadow); border-left: 4px solid var(--gold); animation: pop .18s ease-out;
}
.toast .btn { background: transparent; color: #fff; border-color: rgba(255,255,255,.35); }
.toast .btn.primary { background: var(--gold); color: var(--navy); border-color: var(--gold); font-weight: 600; }
.toast-actions { display: flex; gap: 6px; }
.toast-x { background: none; border: 0; color: rgba(255,255,255,.7); font-size: 18px; cursor: pointer; padding: 0 4px; }
@keyframes pop { from { transform: translateY(8px); opacity: 0; } }

/* ---------- Collect mode ---------- */
.collect-pill {
  position: fixed; top: 60px; left: 50%; transform: translateX(-50%); z-index: 3; pointer-events: auto;
  display: inline-flex; align-items: center; gap: 7px; max-width: 86vw; padding: 7px 14px; border-radius: 999px;
  border: 1px solid var(--gold); background: var(--navy); color: #fff; box-shadow: var(--shadow);
  font: 600 12.5px/1.2 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; cursor: pointer;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.collect-pill .dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: #ff6b6b; animation: tssp-blink 1.6s infinite; }
.collect-pill.flash { background: var(--gold); color: var(--navy); }
.collect-pill .collect-text { overflow: hidden; text-overflow: ellipsis; }
@keyframes tssp-blink { 50% { opacity: .3; } }
.collect-list { margin: 8px 0 0; padding: 0 0 0 18px; }
.collect-list li { margin: 3px 0; }

/* ---------- Banner ---------- */
.banner {
  position: fixed; top: 10px; left: 50%; transform: translateX(-50%); z-index: 2;
  display: flex; align-items: center; gap: 10px; padding: 8px 10px 8px 14px; border-radius: 999px;
  background: #fff4cc; color: #4a3b00; border: 1px solid #f0d878; box-shadow: var(--shadow); font-size: 13px;
}
.banner.down { background: #fde7e7; color: #6b1010; border-color: #f2b8b8; }
.banner button { background: none; border: 0; cursor: pointer; font-size: 16px; color: inherit; }

/* ---------- Launcher ---------- */
.launcher {
  position: fixed; left: -100px; top: -100px; width: 48px; height: 48px; border-radius: 50%;
  background: var(--navy); color: var(--gold); border: 2px solid var(--gold); cursor: grab;
  font-weight: 800; font-size: 14px; letter-spacing: -.5px; box-shadow: var(--shadow);
  transition: transform .2s ease, opacity .2s ease; touch-action: none; user-select: none; -webkit-user-select: none;
}
.launcher:hover { transform: scale(1.06); }
.launcher.dragging { transition: none; cursor: grabbing; transform: scale(1.1); opacity: .9; }
.launcher.tucked { transform: translateX(65%); opacity: .45; }
.launcher.left.tucked { transform: translateX(-65%); }
.launcher-menu {
  position: fixed; background: var(--bg); border: 1px solid var(--line);
  border-radius: 12px; box-shadow: var(--shadow); padding: 6px; min-width: 230px; animation: pop .14s ease-out;
}
.launcher-menu button {
  display: flex; width: 100%; align-items: center; justify-content: space-between; gap: 18px;
  background: none; border: 0; padding: 9px 12px; border-radius: 8px; cursor: pointer; text-align: left;
}
.launcher-menu button:hover { background: var(--bg-2); }
.launcher-menu kbd { font: 11px ui-monospace, monospace; color: var(--fg-2); }

/* ---------- Panels ---------- */
.panel-wrap { position: fixed; inset: 0; z-index: 4; } /* above the banner and the collect pill */
.panel-scrim { position: absolute; inset: 0; background: rgba(10, 18, 32, .35); animation: fade .15s; }
@keyframes fade { from { opacity: 0; } }
.panel {
  position: absolute; top: 0; right: 0; bottom: 0; background: var(--bg); color: var(--fg);
  display: flex; flex-direction: column; box-shadow: var(--shadow); animation: slide .18s ease-out;
}
@keyframes slide { from { transform: translateX(30px); opacity: 0; } }
.panel-head {
  display: flex; align-items: center; gap: 10px; padding: 12px 12px 12px 16px;
  background: var(--navy); color: #fff; border-bottom: 3px solid var(--gold);
}
.panel-head h2 { margin: 0; font-size: 16px; font-weight: 600; flex: 1; }
.logo { font-weight: 800; color: var(--gold); letter-spacing: -.5px; }
.panel-body { flex: 1; overflow: auto; padding: 16px; }
.section { margin-bottom: 18px; }
.section h3 { font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: var(--fg-2); margin: 0 0 8px; }
.row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.muted { color: var(--fg-2); font-size: 12px; }
.empty { padding: 18px; text-align: center; color: var(--fg-2); background: var(--bg-2); border-radius: 10px; }
.card { background: var(--bg-2); border: 1px solid var(--line); border-radius: 12px; padding: 12px; }
.error { color: var(--danger); font-size: 12px; }

/* ---------- Planner ---------- */
.cal { position: relative; display: grid; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; background: var(--bg); }
.cal-head { display: contents; }
.cal-head div { background: var(--bg-2); font-size: 12px; font-weight: 600; text-align: center; padding: 6px 0; border-bottom: 1px solid var(--line); }
.cal-times { position: relative; border-right: 1px solid var(--line); }
.cal-times span { position: absolute; right: 4px; font-size: 10px; color: var(--fg-2); transform: translateY(-50%); }
.cal-col { position: relative; border-left: 1px solid var(--line); }
.cal-col:first-of-type { border-left: 0; }
.cal-line { position: absolute; left: 0; right: 0; border-top: 1px dashed var(--line); }
.blk {
  position: absolute; left: 2px; right: 2px; border-radius: 6px; padding: 2px 5px; font-size: 11px; line-height: 1.2;
  overflow: hidden; color: #fff; cursor: pointer; box-shadow: 0 1px 2px rgba(0,0,0,.2);
}
.blk b { display: block; font-size: 11.5px; }
.blk.conflict { outline: 2px solid var(--danger); outline-offset: -2px;
  background-image: repeating-linear-gradient(45deg, rgba(255,255,255,.16) 0 6px, transparent 6px 12px); }
.course-list { display: flex; flex-direction: column; gap: 6px; }
.course { display: flex; gap: 10px; align-items: flex-start; padding: 8px 10px; border: 1px solid var(--line); border-radius: 10px; }
.course.hidden-course { opacity: .5; }
.dot { width: 12px; height: 12px; border-radius: 4px; flex: none; margin-top: 4px; }
.course .grow { flex: 1; min-width: 0; }
.course .code { font-weight: 600; }
.badge { display: inline-block; font-size: 11px; padding: 1px 7px; border-radius: 999px; background: var(--bg-3); color: var(--fg-2); }
.badge.bad { background: #fde7e7; color: var(--danger); }
.field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--fg-2); flex: 1; min-width: 120px; }
.field input { color: var(--fg); }
.scan-item { display: flex; gap: 10px; align-items: flex-start; padding: 6px 0; border-bottom: 1px solid var(--line); }

/* ---------- GPA ---------- */
.stat { background: var(--bg-2); border: 1px solid var(--line); border-radius: 12px; padding: 10px 12px; }
.stat .v { font-size: 26px; font-weight: 700; letter-spacing: -.5px; }
.stat .l { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--fg-2); }
.stat.hero { background: var(--navy); color: #fff; border-color: var(--navy); }
.stat.hero .l { color: var(--gold); }
table.grid { width: 100%; border-collapse: collapse; font-size: 13px; }
table.grid th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: var(--fg-2); padding: 6px 4px; border-bottom: 1px solid var(--line); }
table.grid td { padding: 4px; border-bottom: 1px solid var(--line); }
table.grid input, table.grid select { width: 100%; padding: 4px 6px; }
table.grid tr.planned td { background: color-mix(in srgb, var(--gold) 12%, transparent); }

/* ---------- Command palette ---------- */
.pal-wrap { position: fixed; inset: 0; display: flex; justify-content: center; align-items: flex-start; padding-top: 12vh; }
.pal-scrim { position: absolute; inset: 0; background: rgba(10, 18, 32, .4); animation: fade .12s; }
.pal {
  position: relative; width: min(640px, 92vw); background: var(--bg); border-radius: 14px; box-shadow: var(--shadow);
  overflow: hidden; border: 1px solid var(--line); animation: pop .14s ease-out;
}
.pal input {
  width: 100%; border: 0; border-bottom: 1px solid var(--line); padding: 16px 18px; font-size: 17px;
  background: transparent; outline: none; border-radius: 0;
}
.pal ul { list-style: none; margin: 0; padding: 6px; max-height: 52vh; overflow: auto; }
.pal li { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border-radius: 8px; cursor: pointer; }
.pal li .k { font-size: 11px; color: var(--fg-2); margin-left: auto; white-space: nowrap; }
.pal li .ic { width: 22px; text-align: center; opacity: .85; }
.pal li.sel { background: var(--accent); color: #fff; }
.pal li.sel .k { color: rgba(255,255,255,.8); }
.pal mark { background: none; color: inherit; font-weight: 700; text-decoration: underline; text-decoration-color: var(--gold); text-underline-offset: 2px; }
.pal .foot { display: flex; gap: 14px; padding: 8px 14px; border-top: 1px solid var(--line); font-size: 11px; color: var(--fg-2); }
.pal .foot kbd { font: 11px ui-monospace, monospace; background: var(--bg-2); border: 1px solid var(--line); border-radius: 4px; padding: 0 4px; }

/* ---------- Hide-things picker ---------- */
.pick-box {
  position: fixed; display: none; pointer-events: none; border: 3px solid var(--gold); border-radius: 6px;
  background: rgba(255, 205, 0, .18); box-shadow: 0 0 0 9999px rgba(10, 18, 32, .25); transition: all .12s ease;
}
.pick-sheet {
  position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); width: min(520px, calc(100vw - 20px));
  background: var(--bg); color: var(--fg); border: 1px solid var(--line); border-top: 4px solid var(--gold);
  border-radius: 14px; box-shadow: var(--shadow); padding: 12px; display: flex; flex-direction: column; gap: 10px; animation: pop .15s ease-out;
}
.pick-msg { font-weight: 600; }

/* ---------- Day picker (phones) ---------- */
.day-picker { display: flex; gap: 4px; margin-bottom: 8px; overflow-x: auto; }
.day-picker button {
  flex: 1; min-width: 56px; display: flex; flex-direction: column; align-items: center; gap: 1px;
  border: 1px solid var(--line); background: var(--bg); border-radius: 10px; padding: 6px 4px; cursor: pointer; font-weight: 600;
}
.day-picker button small { font-weight: 400; font-size: 10.5px; color: var(--fg-2); }
.day-picker button.on { background: var(--navy); color: #fff; border-color: var(--navy); }
.day-picker button.on small { color: var(--gold); }

/* ---------- Phones ---------- */
@media (max-width: 640px) {
  .panel { width: 100vw !important; }
  .panel-body { padding: 12px; }
  .toasts { left: 10px; right: 10px; bottom: 80px; align-items: stretch; }
  .toast { max-width: none; flex-wrap: wrap; }
  .toast-msg { flex: 1 1 60%; }
  .banner { left: 10px; right: 10px; transform: none; border-radius: 14px; }
  .pal-wrap { padding-top: 8px; }
  .pal { width: calc(100vw - 16px); }
  .pal ul { max-height: 60vh; }
    .stat { padding: 8px; }
  .stat .v { font-size: 21px; }
  .course { flex-wrap: wrap; }
  .course .grow { flex-basis: calc(100% - 40px); }
  .blk { font-size: 12px; }
}
/* Touchscreens: bigger targets, and 16px inputs so iOS/Android do not zoom on focus. */
@media (pointer: coarse) {
  .btn { min-height: 40px; padding: 8px 14px; }
  .btn.small { min-height: 34px; }
  .icon-btn { width: 44px; height: 44px; }
  input[type=text], input[type=number], input[type=date], input:not([type]), select { font-size: 16px; padding: 8px; }
  .pal input { font-size: 18px; }
  .pal li { padding: 12px; }
  .launcher { width: 46px; height: 46px; font-size: 13px; opacity: .92; }
  .launcher-menu button { padding: 13px 14px; }
}

/* RateMyProfessors panel (rmp.js) */
.rmp-head { display: flex; gap: 14px; align-items: center; }
.rmp-score { display: flex; align-items: baseline; gap: 3px; padding: 10px 14px; border-radius: 14px; background: var(--bg-3); }
.rmp-score b { font-size: 34px; letter-spacing: -1px; }
.rmp-score span { color: var(--fg-2); font-size: 13px; }
.rmp-good { background: #dff3e4; color: #1c5e2f; }
.rmp-ok { background: #fff3cd; color: #7a5600; }
.rmp-bad { background: #fde2e1; color: #9b1c1c; }
.rmp-name { font-size: 17px; font-weight: 700; }
.rmp-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.rmp-tags { display: flex; flex-wrap: wrap; gap: 6px; }
.rmp-review { border-top: 1px solid var(--line); padding: 10px 0; }
.rmp-review-head { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: baseline; }
.rmp-review p { margin: 6px 0 0; line-height: 1.45; }
`;
