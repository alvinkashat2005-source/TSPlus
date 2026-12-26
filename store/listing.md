# Store listing

Text to paste into the Chrome Web Store and Firefox Add-ons. The stores show plain text, so there is no formatting in it.

## Name

TS+ (TSS Plus)

## Short description (Chrome: 132 characters at most, taken from the manifest)

Unofficial add-on for TSS (tss.ucsd.edu): class planner, GPA, themes and quicker enrollment. Not affiliated with the university.

## Summary (Firefox: 250 characters at most)

Unofficial add-on for TSS, the student system at tss.ucsd.edu. A class planner, your GPA, professor ratings, dark mode, a layout that fits your phone, and enrollment from the home page. Not affiliated with the university.

## Description

TS+ makes TSS, the student system at tss.ucsd.edu, easier to use on your computer and phone. It is built into TSS's own pages, so there is nothing new to learn.

TS+ is unofficial. It is a student project, not made, approved or supported by the university or SAP. You need your own TSS sign-in.

PLAN YOUR CLASSES
• See your week in a class planner that fills itself in from your timetable
• Spot time conflicts, try out other courses and export to your calendar app
• Search for "cse 12" instead of "CSE-012"
• Schedule of Classes opens with the year and quarter filled in
• See RateMyProfessors ratings next to instructors' names

ENROLL FASTER
• Add classes to your pass ahead of time
• When your pass opens, enroll in each one from the home page
• If a class is full, the button says "Join waitlist", so you know before you tap
• Get reminders 15 minutes and 1 minute before an enrollment window you add (not on Firefox for Android)

TS+ enrolls you only when you press the button, by pressing TSS's own Enroll button for you. It does not watch for open seats, and it cannot get you in before your pass opens or into a class TSS does not allow. Always check My Courses to confirm.

KNOW WHERE YOU STAND
• See your GPA overall and for each term
• Try "What if?" grades
• Save an unofficial transcript as a PDF

The GPA is an estimate from the grades TSS shows. It is not an official record.

EASIER ON THE EYES
• Light, dark and high contrast themes, and larger text
• A one-page home with your apps, courses and calendar
• Pages, tables and filters that fit a phone screen
• Quick search for any TSS page (Ctrl+K, or Command+K on a Mac)

FEWER INTERRUPTIONS
• Stay signed in while TSS is open
• Go back to the page you were on after signing in again
• Get past some common TSS loading problems

PRIVACY
TS+ tells you what it does with your information when you install it, and stays off until you agree.

TS+ has no server, account, ads or analytics. Your classes, planner and settings are kept in your browser, and the developer never receives them.

One thing is sent out: when a TSS page lists instructors, TS+ sends their names to RateMyProfessors to look up their ratings. Your name, student number, classes and grades are not sent.

TS+ is free and open source. It is not affiliated with RateMyProfessors.

## Links

- Privacy policy: https://github.com/TSSPlus/TSPlus/blob/main/PRIVACY.md
- Support: https://github.com/TSSPlus/TSPlus/issues
- License: MIT

## Chrome Web Store: Privacy tab

**Single purpose:** Improves the pages of TSS, the student system at tss.ucsd.edu, for the students who use it: planning classes, enrolling, seeing grades and reading its pages.

**storage:** Keeps the student's settings, class planner, classes to enroll in and enrollment times in their browser.

**alarms:** Schedules a reminder 15 minutes and 1 minute before an enrollment window the student adds.

**notifications:** Shows those reminders.

**Host access, tss.ucsd.edu and sis.ucsd.edu:** These are the student system and its sign-in site, the only pages the extension changes. It reads them to show the planner, GPA and enrollment features, and to change their layout and theme.

**Host access, www.ratemyprofessors.com:** Looks up ratings for instructors named on TSS pages. Only the instructor's name, or the site's own number for that instructor, is sent.

**Remote code:** No. All code is in the package. RateMyProfessors returns data only.

**Data use:** Chrome wants everything declared that the extension handles, even when it never leaves the device. Tick:

- Personally identifiable information (TSS pages show a name and student number, and TS+ works on those pages)
- Website content (classes, grades and instructors' names on TSS pages)

Then tick all three certifications. They are true of TS+.

**Privacy policy URL:** the link above.

## Chrome Web Store: Test instructions tab (notes for reviewers)

After installing, a page opens that says what TS+ does with user data. Press "Agree and turn on": it stays off until then.

TS+ works only on tss.ucsd.edu, which needs a student sign-in, so a test account cannot be provided. A video of it in use is attached or linked instead. The source is public and the packaged code is not minified.

## Pictures (in store/images)

- `store-icon.png`: the store icon, 128x128
- `1-home.png` to `5-dark.png`: the screenshots, 1280x800, in this order
- `phone-1.png` and `phone-2.png`: for Firefox, which also runs on Android. They go first there; Chrome does not need them

They show TSS's pages with a made-up student, classes, grades and professor, and without the university's logo.

## Uploading to Chrome

1. Turn on 2-Step Verification for the Google account. Chrome requires it before publishing.
2. Open https://chrome.google.com/webstore/devconsole, agree to the terms and pay the one-time fee. The account's email cannot be changed later, so a separate one for TS+ is worth considering.
3. On the Account page, fill in the publisher name (everyone sees it) and verify the contact email.
4. Press Add new item and upload `tss-plus-chrome-<version>.zip`.
5. Store listing tab: the description, the pictures, a category and English as the language.
6. Privacy tab: the texts above.
7. Distribution tab: free, and Unlisted at first. Only people with the link can install it, and it can be made Public later.
8. Test instructions tab: the notes for reviewers. Never put your own TSS sign-in there.
9. Save as a draft, then Submit for review.

## Before submitting

- [x] TS+ asks for agreement before it handles data (Chrome's Disclosure Requirements)
- [ ] A short video for the reviewers, with nothing personal in it
- [x] Screenshots, without the university's logo or anyone's real information
- [ ] The public copy (`npm run public`) is on the TSSPlus GitHub account, and the privacy policy link opens in a private window
