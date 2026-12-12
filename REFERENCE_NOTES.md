# Yahoo Messenger 5.5/6 reference pass — measured values

References saved in /downloads/ref/ (not shipped, reference only):
- c4.png — Yahoo Messenger buddy list, 5.5 era, 253x430 (classic blue XP skin). MEASURED.
- c2.png — Yahoo Messenger 5.5 "with Voice" sign-in window, 603x533. MEASURED.
- im1.png — 8.x/9.x IM window (Vista skin, French), 1020x981. Use only for message-line layout.

## Buddy list (c4.png, 253x430)
- title bar: 0-30 px, blue gradient ~#0A34BE -> #0D4BD2, white bold title, XP min/max/close at right
- menu bar: ~31-48 (17 px), bg #ECE9D8, Tahoma 11, items: Login Edit Messenger Y! Help
- toolbar: ~49-100 (51 px), 4 icon+label buttons (Messages, Add, Info, Friends), icons ~32x32, labels 10-11px
- friends tree: ~101-341, bg near #FFFDF7; rows 16 px; group rows bold with a triangle, contacts indented with a 16x16 status face
- status selector: ~341-392, "Status | I'm Available" combo ~26 px tall, 3D sunken
- bottom toolbar: ~392-425, six 16-24 px icons
- status line: ~425-430 "Not Connected"

## Sign-in window (c2.png, 603x533)
- title bar ~26 px, same blue gradient; menu bar 17 px (Messenger, Help)
- body bg #ECE9D8; centred logo block; labels Tahoma 11
- inputs: full-width sunken white, ~22 px tall
- checkboxes 13 px with 11 px labels
- primary button XP style, ~90x24, grey gradient, 1 px dark border

## IM window (from im1.png + 5.5 conventions)
- transcript: white, 1 px sunken border, Tahoma 11, line height ~16 px
- line format: bold coloured name, ": ", then text; own name blue (#0000C0), contact name dark grey/black
- inline emoticons 16x16, baseline aligned
- formatting toolbar under the transcript: smiley, chat bubble, T, bold, attach (16-20 px buttons)
- input box: sunken white, 3 lines, ~60 px; Send button bottom-right, Buzz button beside it

## Sounds (synthesised, not copied)
- message: short two-note chime (E6 -> A6), ~180 ms, soft sine
- buzz: low buzzing burst, ~700 ms, 90 Hz saw with fast tremolo + device vibration

## Status colours to use
- available: yellow face (#FFCC00) ; busy: red (#D0342C) ; brb/stepped out: clock (#E8A600)
- not at desk / away: orange clock ; invisible/offline: grey (#9A9A9A)
