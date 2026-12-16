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
- New questions every time: 90 original question types that build fresh numbers and check every answer in code. Each student's app remembers what they have already seen, so a question never comes back and question types they haven't had lately come first.
- Daily 5: five quick questions a day (one per content area plus one from the weakest topic), with a day streak.
- Weekly leaderboard: each student's best full mock of the week, by username only. Anyone can hide themselves.
- Score card: after a mock, a picture with the score and target to share on Telegram or anywhere.
- Telegram bot (optional): students connect their account, then get a question and their exam countdown each evening after 6 PM Tashkent time, and can ask for a question any time.

Run it: `node server.js` (Node 20 or newer, no packages to install). Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to keep accounts and scores; without them data goes to a local file.

Telegram bot: make a bot with @BotFather and set `TELEGRAM_BOT_TOKEN` on Render. The app sets the bot's webhook itself on start (it uses `RENDER_EXTERNAL_URL`, or `PUBLIC_URL` if you set it).

Desmos: set `DESMOS_KEY` to your own Desmos API key (from desmos.com/my-api). Without it the app uses Desmos's public demo key, which Desmos is retiring.

Owner stats: set `ADMIN_KEY` on Render, then open `/admin` and type that key. It shows sign-ups, active students, mocks and the newest students (never passwords).

Not affiliated with College Board. SAT is a trademark of College Board.
