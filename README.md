# TS+ (TSS Plus)

An unofficial browser extension for **TSS**, the student system at `tss.ucsd.edu`. It makes TSS faster to use, nicer to look at, and less likely to lose your work.

TSS replaced the older student sites in July 2026. It is built on SAP Student Lifecycle Management with an SAP Fiori (UI5) front end at `tss.ucsd.edu/fiori` (sign-in through `sis.ucsd.edu`). TS+ runs on those two sites only.

> TS+ is unofficial: a student project, not made, approved, endorsed or supported by the university or SAP. Names and logos you see on TSS's pages belong to their owners.

## Install

### Chrome, Edge, Brave (desktop)

1. Download or clone this repo.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick this folder (the one with `manifest.json`).
4. A page opens that says what TS+ does with your information. Press **Agree and turn on**: TS+ stays off until you do.
5. Pin the **TS+** icon, then open TSS.

### Firefox (desktop), for testing

1. Run `npm run build`. This creates `dist/firefox` (Firefox needs its own manifest).
2. Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and pick `dist/firefox/manifest.json`.
3. Temporary add-ons are removed when Firefox closes. For a permanent install, the add-on has to be signed by Mozilla (below).

### Firefox for Android

Firefox for Android only installs add-ons signed by Mozilla, so it has to go through [addons.mozilla.org](https://addons.mozilla.org/developers/) (AMO):

1. Run `npm run build` and `npm run lint:firefox` (should report 0 errors and 0 warnings).
2. Create a free AMO developer account and upload `dist/tss-plus-firefox-<version>.zip`.
   - **Listed**: public on AMO; mark it compatible with Android and anyone can install it from Firefox for Android's add-ons page.
   - **Unlisted**: Mozilla signs it but does not publish it; you get a signed `.xpi` to share yourself. Good for private testing.
3. Mozilla's review usually takes anywhere from minutes to a few days.

On a phone, everything is built into TSS's own pages: search is the magnifier in TSS's top bar, and the settings are in TSS's own Settings, under TS+. The class planner shows one day at a time with a day picker, and buttons and inputs are sized for touch. Enrollment window reminders are hidden on Android, because Firefox for Android has no notifications for add-ons.

If Firefox ever installs TS+ without access to TSS, the toolbar popup shows an **Allow access** button.

## Features

| Feature | What it does | Student complaint it answers |
| --- | --- | --- |
| **One-page home on computers** | TSS's separate home page cards become one panel: your name, the apps as icons, your courses in a row and the calendar beside them, with nothing to scroll to. | Cards of different heights spread over several screens, with holes between them. |
| **One app grid** | The useful links from "More Links - Main Campus" (Degree Audit, Financial Aid, Order Transcripts, Triton Cash Account, TritonPay, Virtual Advising Center) join the "TSS Apps - Main Campus" grid, and the More Links card goes away. Canvas, Class Planner and voter registration are left out. The added tiles press TSS's own links, so they open exactly what they did before. | Two link cards to scroll through, with links most students never use. |
| **Slim profile bar** | The home page's profile card (photo, email, address) becomes a slim bar at the top with just your name and TSN. Tap it to see the rest of TSS's card. | The profile card took up most of a phone screen to show details you rarely need. |
| **Class planner** | Built into My Timetable as a "Class planner / Timetable" switch above TSS's own calendar (which comes back with one tap), and opened from a **Class planner** button in the home page's Upcoming Classes card. A calendar of your classes with side-by-side conflict display. It fills itself in from My Timetable through UI5 (one quarter at a time, exams left out), and My Courses adds titles and points out enrolled courses with no times yet. Courses you are only considering can be typed in ("LE MWF 10:00a-10:50a CENTR 115"). Export to `.ics` for Google, Apple or Outlook calendars. | TSS launched with no WebReg-style weekly calendar or built-in planner; the official planner is a separate site. |
| **Timetable as a list** | On phones, the Timetable tab of My Timetable shows the week as a list: each day under the other, every class with its time, course, type (Lecture, Seminar, Practicum...) and name, holidays and finals called out, and empty weekends left out. Arrows move by week, and an empty week offers a jump to your next classes. "Show TSS's grid" brings back TSS's own calendar. | TSS's week grid squeezes seven days into a phone screen, so names and times get cut off. |
| **Tidy enrollment page** | On phones, a class's enrollment page gets "Enroll / Save" (SAP's "Book / Save") as a big full-width button, with TSS's bottom strip grown so it is never cut off. The fields sit in two columns without the big round icon, and Grading Option and Viewing become boxes you tap to pick (they press TSS's own arrow). TSS's empty loading section, whose dots never stop, is put away after a few seconds and comes back if TSS ever fills it, and class details with nothing in them (like Modality or Event Text) are left out. | The one button that matters was small and cut off, the fields took several screens, and the loading dots made the page look stuck. |
| **Enrollment works in Firefox** (always on) | TSS's enrollment page formats dates in the time zone "PST". Chrome accepts that name, Firefox rejects it, and the page stopped halfway: no grading options, endless loading dots, no way to enroll. TS+ gives such old zone names the zone Chrome gives them, only where Firefox would otherwise fail, so nothing that already works changes. | "invalid time zone: PST" in TSS's own code. |
| **Schedule of Classes opens on your quarter** | Fills in the two required boxes, Academic Year and Term, as the page opens: the quarter your enrollment pass is for when TS+ knows your pass times, otherwise the one whose schedule came out last (Winter from November 5, Spring from February 6, Fall from May 20). It searches nothing, only fills boxes that are both empty, once each time the page opens, and only with a year and term TSS offers. | TSS opens the page with both boxes empty and fills them in only after you search. |
| **Enroll from the home page** | "Add to pass" on a class's enrollment page puts it on TS+'s list for your pass (its course, grading option and term, in this browser only). TSS's star is its wishlist, a separate thing: it never changes that list, but right after you star a class, TS+ asks whether to add it to your pass too. A class that needs department approval has no Enroll / Save on its page yet; it can still be added, the card shows TSS's note, and Enroll works once TSS offers it. TS+ reads your pass times from My Appointment Times by itself, out of sight (again every six hours, while classes are saved), and also whenever you open that page. When a pass opens, the home page shows "Your pass is open" with each saved class and a big Enroll button. Enroll opens the class's enrollment page out of sight, picks your grading option in TSS's own "Select Grading Option" picker (TSS refuses to enroll until one is picked there, even when the page already shows one), presses TSS's own Enroll / Save and shows TSS's answer ("Your booking was successful." or the error). On a full class TSS's Enroll / Save puts you on the waitlist without asking, so the button says "Join waitlist" there, and an Enroll that finds the class full by now presses nothing until you choose. If TSS asks a question or the page will not load, TS+ stops and offers to open the page, where it presses Enroll / Save for you once. It only says you are enrolled when TSS plainly says so or the page's Status field does; anything unclear says to check My Courses. It only presses on the class you asked for, and stops when the page changes. | Enrolling meant opening each class from Schedule of Classes in a new tab and finding the button, while seats go fast. Seen on the real site: Enroll / Save shows a "Processing your request" dialog, then the toast "Your booking was successful." |
| **Back button that does nothing** | "Go To Enrollment" opens the enrollment page in the same tab, so back returns to the class (hold Ctrl or ⌘ for a new tab, as TSS does it). In a tab TSS opened, where back has nowhere to go and does nothing, TS+ closes the tab, which brings back the page you came from just as you left it. A tab you opened yourself is never closed. On other pages where TSS ignores the button (My TEA Requests, opened from a notification), a second tap goes to the home page. | The enrollment page started with no history in its tab. |
| **GPA and transcript on Academic History** | Fills TSS's "available in a future release" notes on Academic History with your GPA, a line per term (units and term GPA) and a Cumulative Summary table, plus a "What if?" section for planned grades. The course list is sorted newest term first. A "Transcript PDF" button saves an unofficial transcript laid out like the old student site's: courses by term (newest first), totals, transfer credit and academic events. | Academic History shows no GPA, no term summaries and no printable transcript, and lists courses out of term order. |
| **Search** (`Ctrl+K` / `⌘K`) | The magnifier in TSS's top bar now opens TS+'s search, on computers and phones: type to jump to any TSS page, or any tile, link, tab or button on the one you are on, plus Degree Audit, Canvas, the status page and known issues. | TSS's own search finds SAP objects, nothing a student needs; "29 buttons" of navigation. |
| **Simpler top bar** | The page title's menu (Home, All My Apps) is gone: no title on the home page, plain text elsewhere. The profile menu keeps Settings and Sign Out. The back button and bell no longer push the bar around as they load. | A second menu for what the home page already shows. |
| **Smart course search** | Type `cse 12` or `math20c`; TS+ searches `CSE-012` / `MATH-020C`, the only format TSS accepts. | Search fails unless you use hyphens and leading zeros. |
| **Themes** | Light, dark, and high contrast through UI5's own theme engine (native, not a color hack). Navy and gold header. The default is always TSS's Morning Horizon: TSS's own Appearance page is taken out of its Settings, so there is one place to change the look. | Interface rated "worse" or "much worse" by 98.5% of AS survey respondents. |
| **Accessibility** | Text size (90 to 140%), bright keyboard focus outlines (on computers), high contrast themes. | TSS team said accessibility is "not where we want it to be". |
| **Compact layout** (always on) | UI5 compact density: more rows per screen. | Bloated, spread-out screens. |
| **Main campus mode** | Hides the "Extended Studies (DES)" and "Alumni" home cards. Turn it off in the settings if you take DES courses. | Home page full of sections that do not apply. |
| **App grid** | Long link lists ("TSS Apps", "More Links") become a grid of icons, like a phone home screen. | Endless scrolling through full-width rows on mobile. |
| **Compact tables** | When TSS stacks a table's extra columns under each row (Academic History, Enrollments), TS+ lays them out three to a line on phones, and side by side on one line on computers, instead of one per line. | A 30-course history that takes dozens of screens to scroll. |
| **Fewer filters** | Search pages such as Schedule of Classes show only the search box, required fields and fields you've filled in. "More filters" brings the rest back, and TS+ remembers if you leave them open. | A filter area taller than the whole screen before any results. |
| **Fit pages to phone screens** | Shrinks the large photo in page headers and lets the weekly timetable use the full screen width. Form fields (like in the TEA request) use the full width, and the wizard's next button sits at the end of its step instead of floating over it. | Headers that push content off screen, a cramped timetable, and form fields too narrow to read. |
| **Hide the top bar while scrolling** | On phones, the TSS header slides away as you scroll down a page and comes back when you scroll up, reach the top or open another page. | A header that takes space on every screen. |
| **12-hour times** | Class times like "19:00 - 19:50 (00:50hr)" on the home page show as "7:00 PM - 7:50 PM (50m)". | 24-hour times in Upcoming Classes. |
| **Cleaner calendar** | The home page calendar fills its card, class days and holidays become small dots under the date, weekends lose their grey boxes, today gets a gold ring and the picked day a navy circle. The legend becomes one compact line. | A cramped calendar with heavy color bars. |
| **Shrink empty widgets** | Drops big "No classes" style pictures. | Wasted space on phones. |
| **Report a layout problem** | Found with TS+'s search. Saves a text outline of the page (UI5 classes, sizes, colors) to send to the developer. Page text is masked except interface labels, so names, grades and form values are not included. | Fixing layout and dark mode issues without a TSS login. |
| **Keep me signed in** | Quietly touches TSS every few minutes so it does not time out while open. | Timeout errors after inactivity. |
| **Session recovery** | Detects "session expired" dialogs, offers one-click sign-in, and returns you to the page you were on. | Having to start over after a timeout. |
| **One way home** | TSS goes home in two quick steps (SAP's start page, then the Student Overview) and often trips over them: the wrong "My Home" screen, or empty cards. TS+ goes straight there, and going home from the home page does nothing. If the wrong screen still shows, TS+ hides it and reloads, at most three times in a row and eight times in ten minutes; after that it offers a button. | A frequent TSS glitch on the home page that only a reload fixes. |
| **Stuck-loading helper** | If TSS spins for more than 25 seconds, offers a reload. | Endless "loading courses" during booking. |
| **Maintenance warning** | Banner before and during the nightly 11 p.m. to 7 a.m. PT downtime. | Pages silently failing late at night. |
| **Enrollment window reminders** | Desktop notifications 15 minutes and 1 minute before each enrollment window. Click to open TSS and sign in early. | Missing or being late to a booking window. |
| **Plain words** (always on) | "4 CRH" shows as "4 units", "12/31/9999" as "no end date", and old grading options lose their "CNV". | SAP shorthand that means nothing to students. |
| **"Enroll" wording** (always on) | Shows "Enroll" / "Enrolled" / "Drop" instead of SAP's "Book" / "Booked" / "Unbook". | Confusing new terminology. |
| **Simpler Schedule of Classes** | The course list shows each code with its title under it. A course page puts its facts on one line ("Upper Division · 4 units"), shows seats as one line ("25 of 196 seats open · 0 waitlisted"), makes "Go To Enrollment" a full-width button, splits meeting times into one line per meeting and exam, and hides internal ID numbers, the location when it is only the campus, and "Status: Scheduled" (other statuses, like Cancelled, are highlighted). | Every course takes three rows, facts scroll sideways in cards, and the enrollment button is buried among pills and IDs. |
| **Courses that open every time** | TSS can show a course in Schedule of Classes only until you leave the page once; after that every course stays on grey loading bars until a reload. TS+ clears what TSS leaves behind. | Leaving for the enrollment page and coming back broke Schedule of Classes. |
| **RateMyProfessors ratings** | A colored rating chip next to each instructor. Tap it for the rating, difficulty, "would take again", tags and the latest reviews in a TS+ panel, without leaving TSS. Always on. | No instructor info in TSS. |
| **My Courses in order** (always on) | Courses you are taking are on top, completed ones under them, newest first. A course clicked on the home page opens from here. | Completed and current courses are mixed. |

There are six settings, in TSS's own Settings (your initials > Settings > TS+) or under the TS+ icon in the browser: Theme, Text size, Main campus mode, Enroll from the home page, Keep me signed in, and Enrollment window reminders. Everything else is always on. All data (planner, settings) stays in your browser's extension storage. TS+ sends nothing about you anywhere. The one thing it sends is instructor names: the ones shown on the page go to ratemyprofessors.com to look up their ratings (nothing else, and results are kept for three days so each name is asked once). The full [privacy policy](PRIVACY.md).

## How it works

- `src/content/core.js`: feature registry, settings, and a small UI kit. All TS+ UI renders in a shadow root so SAP's CSS and ours never collide.
- `src/content/features/*.js`: one file per feature. Each registers `{ name, start, stop, update }`; the few with a `setting` start and stop with it.
- `src/content/main-world.js`: runs in the page's own world, where it can talk to SAP UI5: themes, the Firefox time zone fix, going home in one step, reading the timetable and course tables, and pressing one of TSS's own buttons when TS+ asks. It sends nothing and keeps no log.
- `src/shared/parse.js`: pure parsing (course codes, day and time formats, GPA, `.ics`), unit tested in Node.
- `src/background.js`: reminders (alarms and notifications) and RateMyProfessors look-ups.
- `src/popup/welcome.html`: opens once in Chrome, and asks you to agree before TS+ starts (`agreed` in `src/shared/settings.js`). Firefox asks by itself.
- `src/shared/settings-ui.js`: the settings, drawn the same in the toolbar popup, the options page (`src/popup/`) and TSS's Settings dialog (`src/content/features/header.js`).
- `scripts/build.mjs`: writes the Chrome and Firefox packages. The root `manifest.json` is the Chrome one; the Firefox build swaps the service worker for an event page and adds Firefox's add-on id and minimum versions.

The planner reads My Timetable through UI5's own API (`sap.ui.unified.CalendarAppointment` controls, via `src/content/main-world.js`), not the page layout, and turns the entries into weekly meetings (`classesFromAppointments` in `parse.js`). TSS can hold more than one quarter at once, so the planner splits the entries at breaks and uses the quarter under way (or the next one, during a break). Finals are left out even though TSS names them like classes: a 2:59 block, or a time that comes up in only one week, is an exam or a one-off. Readings a week or two apart add up, so a holiday does not drop a class; a class missing from a newer reading goes away. Typed-in meeting times understand day patterns (`MWF`, `TuTh`, `Mon, Wed`, `Mo We Fr`) and time ranges (`10:00a-10:50a`, `2:00 PM - 3:20 PM`, `11:00-12:20pm`). Academic History reads TSS's table rows and pop-ins.

## Testing

```bash
npm test              # parser unit tests (Node)
npm run e2e           # Chromium: every test file in tests/e2e at once, against made-up TSS pages (one alone: node tests/e2e/phone.mjs)
npm run build         # dist/chrome and dist/firefox, each with a .zip for the stores
npm run e2e:launchpad # TS+ inside SAP's real launchpad, from ui5.sap.com (needs the internet)
npm run lint:firefox  # Mozilla's add-on linter on dist/firefox
FIREFOX_BIN=... GECKODRIVER=... npm run e2e:firefox   # real Firefox via geckodriver
```

The end-to-end tests use a mock page with UI5 class names because the real TSS needs a TSS login. They cover course search, the palette, the planner filling itself from a timetable, conflicts and `.ics` export, GPA, themes, wording swap, the loading watchdog, the wrong-page fix, session recovery, reminders, the phone layouts, updating from an older version, and enrolling when TSS refuses, answers unclearly, is slow, or the page changes midway. The Firefox test serves the mock page over HTTPS on port 443 and points `tss.ucsd.edu` at it, so it needs `openssl` and permission to use that port.

`tools/collector` is a separate extension for debugging, not part of TS+ or its packages. It saves real TSS pages (with TS+ off), or records what you do on them (with TS+ on), into one file. `node tools/replay.mjs` opens the saved pages again, with and without TS+; that file has someone's real information, so it stays out of this repository. `node tests/e2e/collector.mjs` tests both.

## Known limits

- Built without access to a logged-in TSS session. The home page tidy-up (main campus mode, app grid, empty widgets, card outlines in dark mode) is based on a masked snapshot of the real home page, so it matches TSS's actual structure; the test page in `tests/e2e/mock-tss.html` copies that structure. The phone fixes for Academic History, Schedule of Classes (list and course pages) and the timetable are based on snapshots of those pages (`tests/e2e/mock-pages.html`). Other parts still follow UI5 conventions and TSS's public help pages.
- In SAP themes (such as dark mode), TS+ keeps the logo of TSS's own theme (it is not part of TS+). If you have only ever opened TSS in an SAP theme, switch to "Morning Horizon" once so TS+ can see it.
- Automated tests run phone layouts at phone sizes in desktop Firefox and in Chromium's touchscreen emulation. Firefox for Android is tested by hand.
- Safari (iPhone, iPad, Mac) is not supported yet. It needs an Xcode wrapper app and an Apple developer account.
- GPA and the transcript PDF are computed by TS+ from what Academic History shows. They are not official records.

## Research sources

- Student newspaper: [TSS failed to deliver](https://ucsdguardian.org/2026/09/28/tss-failed-to-deliver/), [Three words: T S S](https://ucsdguardian.org/2026/10/05/three-words-t-s-s/), [AS protest against TSS](https://ucsdguardian.org/2026/11/16/associated-students-leaders-hold-protest-against-tss-amid-recurring-enrollment-system-outages/)
- Official pages: [TSS login and navigation](https://students.ucsd.edu/my-tritonlink/tools/tool-help/tss-login-nav.html), [TSS project page](https://esr.ucsd.edu/projects/student/ecosystem/core-sis.html)
