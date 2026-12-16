# SAT math mock

Free digital SAT Math mock exams for students.

- Two 35-minute modules of 22 questions. Module 2 is harder or easier depending on module 1, like the real test.
- Score out of 800, with results by content area and by difficulty (Easy, Medium, Hard).
- Step-by-step explanation, common trap and tip for every question.
- Built-in Desmos calculator, reference sheet, mark for review, answer crossing-out, question navigator.
- Study tools: practice by topic, level or weak area; mistake notebook; formulas and strategies; score history.
- Students create an account with a username and password (hashed with scrypt). Light and dark mode.
- Stays signed in for 180 days, and an unfinished mock continues at the same question. The timer pauses while the student is away.
- Each student sets a target score and SAT date: the home page shows days left, progress toward the target, a plan for today and a new encouraging note on every visit.
- Upcoming official SAT dates (the same worldwide, Uzbekistan included) with registration deadlines.
- Installs on phones as a home-screen app (web app manifest and service worker).
- New questions every time: 90 original question types that build fresh numbers and check every answer in code.

Run it: `node server.js` (Node 20 or newer, no packages to install). Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to keep accounts and scores; without them data goes to a local file.

Owner stats: set `ADMIN_KEY` on Render, then open `/admin` and type that key. It shows sign-ups, active students, mocks and the newest students (never passwords).

Not affiliated with College Board. SAT is a trademark of College Board.
