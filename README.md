# SAT math mock

Free digital SAT Math mock exams for students.

- Two 35-minute modules of 22 questions. Module 2 is harder or easier depending on module 1, like the real test.
- Score out of 800, with results by content area and by difficulty (Easy, Medium, Hard).
- Step-by-step explanation, common trap and tip for every question.
- Built-in Desmos calculator, reference sheet, mark for review, answer crossing-out, question navigator.
- Study tools: practice by topic, level or weak area; mistake notebook; formulas and strategies; score history.
- Students create an account with a username and password (hashed with scrypt). Light and dark mode.
- Animated winter sign-in screen: falling snow in three depth layers, night sky, snowy hills and a snowman, all drawn as vectors so it stays sharp on any screen. It is light on the battery, stops on every other page and stays still for anyone who turns on reduced motion.
- Stays signed in for 180 days, and an unfinished mock continues at the same question. The timer pauses while the student is away.
- Each student sets a target score and SAT date: the home page shows days left, progress toward the target, a plan for today and a new encouraging note on every visit.
- Upcoming official SAT dates (the same worldwide, Uzbekistan included) with registration deadlines.
- Installs on phones as a home-screen app (web app manifest and service worker).
- New questions every time: 90 original question types that build fresh numbers and check every answer in code. Each student's app remembers what they have already seen, so a question never comes back and question types they haven't had lately come first.
- Daily 5: five quick questions a day (one per content area plus one from the weakest topic), with a day streak.
- Weekly leaderboard: each student's best full mock of the week, by username only. Anyone can hide themselves.
- Score card: after a mock, a picture with the score and target to share on Telegram or anywhere.
- Practice certificate: a full mock scored 500 or more earns a certificate picture (Achievement 500+, Distinction 600+, High Distinction 700+) in Instagram story and post sizes, with one-tap sharing on phones. Each has a code that anyone can check at `/verify`. It says plainly that it is a practice certificate, not an official College Board score.
- Motion: pages slide in, numbers count up, progress bars fill, the score ring draws itself, right answers pop and wrong ones shake, the streak flame flickers, and a gold-and-snow confetti burst marks a certificate, a reached target or a perfect Daily 5. During a mock only the question fades in and the timer pulses in the last 5 minutes. Devices set to reduce motion get none of it.
- Highlighter in the mock, like the real digital SAT: turn on Highlight, select words in a question to mark them, tap a highlight to remove it. Highlights stay on that question for the rest of the mock on that device.
- Telegram bot (optional): students connect their account, then get a question and their exam countdown each evening after 6 PM Tashkent time, and can ask for a question any time.

Run it: `node server.js` (Node 20 or newer, no packages to install). Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to keep accounts and scores; without them data goes to a local file.

Telegram bot: make a bot with @BotFather and set `TELEGRAM_BOT_TOKEN` on Render. The app sets the bot's webhook itself on start (it uses `RENDER_EXTERNAL_URL`, or `PUBLIC_URL` if you set it).

Desmos: set `DESMOS_KEY` to your own Desmos API key (from desmos.com/my-api). Without it the app uses Desmos's public demo key, which Desmos is retiring.

Owner stats: set `ADMIN_KEY` on Render, then open `/admin` and type that key. It shows sign-ups, active students, mocks and the newest students (never passwords). It stays signed in on that device until you press Lock, refreshes itself every 30 seconds (with a pause switch) and can be added to a phone's home screen as "SAT stats".

Owner stats in Telegram: send /myid to the bot, put that number in `ADMIN_TG_IDS` on Render (several IDs = comma-separated), and /stats in the bot shows the same numbers with a Refresh button. Everyone else gets "only for the app owner".

Not affiliated with College Board. SAT is a trademark of College Board.

## Mock reminders (update 9)
- When a student leaves a mock unfinished and doesn't come back for an hour, they get one reminder: a phone or browser notification with a badge on the app icon, and a Telegram message if they linked the bot.
- One reminder per break, at most three per mock. Students turn it on when they leave a mock, or any time from the menu (Mock reminders).
- iPhone and iPad: works only in the app opened from the home screen, on iOS 16.4 or newer.
- No setting needed. The app makes its own notification keys and keeps them in Upstash. Optional: REMIND_AFTER_MIN (default 60), VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT.
- The server checks every 5 minutes. On Render's free plan the server sleeps after 15 minutes with no visitors, so a reminder can come late, when the app next wakes up.

## Calmer home page and Progress tab (update 10)
- Home shows only the countdown and target, one Start mock button and a short Today card (Daily 5 and one weak topic).
- Stats, the plan to test day, focus areas, SAT dates, past mocks and study tools are on the Progress tab.
- One study streak, counted in Tashkent days on the server, so it matches the Daily 5 streak.

## SAT math mock Pro (update 10)
- Free: Daily 5, practice, score card and certificates, one full mock a week, and the first step of each solution.
- Pro: unlimited mocks, every step with the trap and tip, a week-by-week plan to the test date, and the 3 topics worth the most points after each mock.
- Limits are OFF until you set `PRO_LIMITS=on` on Render. Until then every student gets every Pro feature.
- Optional: `PRO_PRICE` (text shown on the Pro page, like `49,000 so'm a month`) and `PRO_HOW` (how to pay and get a code).
- Turn Pro on for a student at /admin: give Pro by username, or make one-time Pro codes that students type on the Pro page.
- No payment provider is connected yet.

## Holiday update (update 11)

- **Score tree** on the Progress tab: a night scene with a crescent moon, falling snow, a layered navy tree on a woven basket pot, and a golden star whose rays turn and shine. Height is the score (200 at the base, 800 just under the star). The student's badge (their initial) sits at their best score, a gold ribbon with a bow marks their target, each past full mock hangs as a bauble showing its score, 30 coloured garland bulbs light up one per Daily 5 day, and Santa's gold gifts sit beside the pot. Drawn as vector SVG so it stays sharp on any screen; animations stop when the phone asks for reduced motion. Only the student's own scores are shown (`tree` in `/api/me`, last 20 mocks).
- **Snow on the home page**, behind the cards, plus a small burst of snowflakes on every right answer. Off for students who turn off motion, and never during a mock.
- **Snowy frame** on the score card and the certificate (no dates on it, so it can stay all winter).
- **Santa's hard question**: one extra-hard question a day at `#santa`, one try, and a right answer adds a gold gift (`u.gifts`). Wrong answers go to the mistake notebook. API: `GET /api/santa`, `POST /api/santa/answer`.
- **Festive bot**: from Dec 1 to Jan 10 (Tashkent time) the bot adds a holiday greeting, and the evening message adds "Your gift is ready" with an "Open today's gift" button for students who haven't tried Santa's question that day. `/countdown` shows the same nudge.
- Tests: `node test-holiday.js`.

## Study update (update 12)
- **Percentile:** every score shows "higher than about X% of SAT takers", from College Board's published SAT Math percentile table.
- **Topic mastery:** each of the 21 topics moves from Started to Familiar to Proficient to Mastered, based on the last 10 answers. Shown on the Progress tab, with a note when a topic levels up.
- **Step-by-step solutions:** explanations open one step at a time ("Show step 2 of 4" or "Show all steps"); the trap and tip appear after the last step.
- **Save any question:** a Save button on every reviewed question, with an optional note in the student's own words. All saved questions are on the Saved questions page (up to 200).
- **Hints in practice:** up to two hints before answering: a topic tip, then the first step of the solution.
- **10-question topic sets:** practice any topic as a set of 10 and get a summary at the end. Home suggests a set on the weakest topic.
- **Formula flashcards:** 36 cards that come back on a spaced schedule (again in 1, 3, 7 or 14 days), kept on each device.
- **20-minute quick check:** 16 questions, 4 per content area, that give a starting score range without a full mock. Missed questions go into the mistake notebook.
- **Challenge a friend:** a student makes 10 questions (mixed or one topic), shares a link, and everyone who opens it gets the same questions, one try each, in 25 minutes. A board ranks right answers, then time. Links last 30 days; up to 20 new challenges a day per student.
- Nothing new is needed on Render.

## Growth update (update 13)
- **Invite friends:** each student has a link (`/#inv/username`). Every 3 friends who create a new account from it give the student 7 days of Pro (up to 10 rewards). At most 2 sign-ups from the same network count per student.
- **Learning centres:** on `/admin`, make a link for a centre with its name and logo (`/#c/CODE`). Students who sign up with it, or open it while signed in and agree, show the centre on their results and certificates. The owner page lists each centre's students with their best and last scores. Students can leave from Your progress.
- **New Year tournament:** one free full mock on December 31, Tashkent time, with the same questions for everyone and one try each. It doesn't use the weekly free mock. Mocks must be finished by 2 AM. Higher score ranks first, then the faster time. The top 10 get a certificate that `/verify` checks. The page stays up for a week after. Set `TOURNEY_DAY` (YYYY-MM-DD) on Render only to move the day.
- Nothing new is needed on Render.


## Fair tournament update (update 14)
- The New Year tournament takes new starts from 00:00 to 22:00 Tashkent time on its day; places are final at 23:15.
- Tournament mocks run on the server's clock: it keeps going if the student leaves, and when it runs out the module is handed in with the answers saved by then. Module 2 starts after a 1-minute break.
- Everyone gets the same kinds of questions in the same order at the same difficulty, each with their own numbers.
- Same score: less total time ranks first, then the earlier finish.
- The bot sends connected students a reminder 1 hour before the tournament opens (while the app is awake), and mentions it in the evening question the day before and on the day.
- /admin has a "Tournament announcement in Telegram" card: write the text, see how many students get it, and send it.

## Trust update (update 15)
- Topics are called weak or strong only after 8 answers; before that the app says "Not enough data yet".
- Every exam question has a small flag button, and every solution has "Report a problem". Reports show up on /admin with the exact question, the expected answer, and its template and seed.
- The Pro page shows on one screen the four things Pro adds and everything that stays free.

## Classrooms update (update 16)
- Sign in and sign up as a Student or a Teacher. A teacher account needs a teacher code that the owner makes on /admin (each works once), so students can't make themselves teachers. The owner can also make an existing account a teacher by username.
- Teachers make classrooms, each with a 6-character code, give tasks (a full mock or a 10-question set on a topic, with an optional due date) and see each student's results, best score, practice and the topics the class finds hardest.
- Students tap "Join my classroom" on the home page or in the menu, type the code, and see their open tasks on the home page. An assigned mock doesn't use the free weekly mock. On a class set, students see only their own result.
- When a new version is deployed, an open app shows "A new version of SAT math mock is ready" with a Refresh button.


## Update 17: smarter review, AI tutor, report replies and ratings
- Review: under each wrong choice, a short note on why it is tempting (why.js), and a "Fast way" for every question type (fast.js) beside the step-by-step solution.
- Pacing: the app counts the time on each question while it is on screen. Results show a pacing card (time used per module, time per question, the slowest questions) and a "Slowest" tab.
- Mistake notebook: students mark why they missed a question (careless slip, didn't know how, ran out of time). A missed question comes back after 2 days, then after 7 days; right three times in a row and it is learned.
- Telegram bot: /time lets each student choose the hour of the daily reminder (07:00, 12:00, 16:00, 18:00, 20:00 or 21:00 Tashkent time). A streak saver goes out at 20:00 when a study streak of 2 days or more would end that night (bot and phone notification; it can be turned off in the app).
- AI tutor: on a wrong answer, "Why is my answer wrong? Ask the AI tutor" explains the student's own mistake, in the app and in the bot. It uses Google Gemini.
  - Render setting: GEMINI_API_KEY (from Google AI Studio). Without it the tutor button does not show.
  - Optional: GEMINI_MODEL (default gemini-2.5-flash-lite) and TUTOR_DAILY_CAP (default 300 explanations a day for all students together).
  - Each student gets 5 explanations a day (15 with Pro). The same question and answer are explained once and then reused for free.
  - Only the question, the choices, the solution and the student's answer are sent to Google, never a name or username. On Gemini's free tier, Google may use what is sent to improve its products.
- Reports: the owner gets a bot message for each new report (Telegram IDs in ADMIN_TG_IDS). On /admin the owner presses "Fixed" or "Not a mistake" with an optional note, and the student gets a thank-you in the bot, or on the home screen if Telegram isn't connected.
- Home: a "Connect Telegram" button under "Join my classroom" for students who haven't connected the bot.
- Rate our app: after a full mock, students are asked once to rate the app from 1 to 10 and write feedback. "Not now" asks again after their next full mock. The average, the spread and the feedback are on /admin.
- Typing boxes follow dark mode everywhere (the classroom code box was white with light text).

## Update 18: steadier AI tutor, cleaner mock, fewer repeats, bot stats and messages
- AI tutor: tries GEMINI_MODEL if set, then gemini-3.5-flash-lite, then gemini-3.1-flash-lite, and skips a model Google has retired. It gets the correct choice written out and the checked solution, and an explanation that names a different correct answer is hidden. A failed explanation never counts against the student. /admin shows whether the tutor is working, and why not.
- Reports now show which choice the student picked and what the AI tutor told them (on /admin and in the owner's bot alert).
- Mock toolbar: smaller Calculator, Reference, Theme and More buttons, without italic labels.
- Fewer repeats: a new mock skips, where it can, the question types of the student's last mock, and eight question types got many more number versions.
- /admin: a Telegram bot card (students connected and what share that is, reminders on, who studied this week with and without the bot, reminder times, and the list of connected students).
- Bot: friendlier messages with emojis, and one friendly line at the top of the daily message (an invitation to a full mock when the last one was more than 5 days ago, or the notebook when questions are due). Still one message a day, at the student's chosen time, and /stop turns it off.
- /admin announcement card: choose "What's new" or "Tournament". A ready message about the AI tutor (English and Uzbek) is filled in; nothing is sent until the owner presses Send.

## Update 19: classroom details, questions to the teacher, signals and due reminders
- Teachers open each student's assigned mock or 10-question set: every question, right, wrong or blank, the student's choice, the key and the time.
- "Worth a look" signals, shown only to the teacher: leaving the app for 3 seconds or more during a question, pasting, copying the question, and a very fast right answer on a medium or hard question. The screen says plainly that these are hints, not proof. Signals are collected in full mocks.
- Questions to the teacher: from My classroom, a student taps "Ask my teacher". Each conversation is private between that student and the teacher. The other side gets a bot message if they connected Telegram; otherwise the classroom shows "new".
- Due-date reminders for classroom tasks: 2 days before, 1 day before and on the day, at 17:00 Tashkent time, only to students who haven't finished. By bot if connected, otherwise on the home screen.
- Teacher accounts are no longer asked for a target score and test date.

## Update 20: "Did you know?"
- A card on the home screen with one fact a day about the SAT, math history or test day, and a one-tap guess. After the guess it shows the right answer and a short story. Everyone gets the same fact on the same day, and every fact comes up once before any repeats.
- The facts are in facts.js (37 now, including al-Khwarizmi, al-Biruni and Ulugh Beg). To add one, copy an entry and keep the right answer first in "choices" (a: 0); the app shuffles the choices.
- About every third day, the bot's daily message also includes a short "Did you know?".
