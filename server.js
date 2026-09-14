require('dotenv').config();
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { v4: uuid } = require('uuid');
const { Telegraf, Markup } = require('telegraf');
const cron = require('node-cron');
const PDFDocument = require('pdfkit');
const low = require('lowdb');
const FileSync = require('lowdb/adapters/FileSync');

// ---------- Sozlamalar ----------
const BOT_TOKEN = process.env.BOT_TOKEN;
const MINIAPP_URL = process.env.MINIAPP_URL;
const PORT = process.env.PORT || 3000;
const ADMIN_IDS = (process.env.ADMIN_IDS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const REMINDER_TIME = process.env.REMINDER_TIME || '08:00'; // Toshkent vaqti, HH:mm
const CHANNEL_URL = process.env.CHANNEL_URL || null; // masalan: https://t.me/xojabuxoriy
const CHANNEL_ID = process.env.CHANNEL_ID || null; // masalan: @xojabuxoriy yoki -1001234567890 (bot admin bo'lishi shart)
const ADMIN_CONTACT = process.env.ADMIN_CONTACT || null; // masalan: https://t.me/adminusername

if (!BOT_TOKEN) {
  console.error('BOT_TOKEN topilmadi. .env faylni tekshiring.');
  process.exit(1);
}

// ---------- Baza (JSON fayl) ----------
const adapter = new FileSync(path.join(__dirname, 'db.json'));
const db = low(adapter);
db.defaults({ tests: [], submissions: [], users: [], duels: [], announcement: null }).write();

// ---------- Sana yordamchilari (Toshkent vaqti) ----------
function todayStr() {
  const now = new Date();
  const tz = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Tashkent' }));
  return tz.toISOString().slice(0, 10);
}
function isoWeekKey(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  const day = (d.getUTCDay() + 6) % 7; // Dushanba=0
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d - firstThursday) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
function monthKey(dateStr) {
  return dateStr.slice(0, 7); // YYYY-MM
}
function prevMonthKey(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
}
function prevWeekRange(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - 7);
  return isoWeekKey(d.toISOString().slice(0, 10));
}

// ---------- Har foydalanuvchiga boshqa tartibda variantlar (xavfsizlik) ----------
// Bitta hisobda "to'g'ri javob C" deb bilib olib, boshqa hisobda ishlatib bo'lmasligi uchun
// har bir foydalanuvchiga savol variantlari boshqa (lekin o'sha foydalanuvchi uchun doimiy) tartibda ko'rsatiladi.
function seededRandom(seedStr) {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) {
    h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return function () {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}
function shuffledIndices(n, seedStr) {
  const rand = seededRandom(seedStr);
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx; // idx[yangiPozitsiya] = eskiPozitsiya
}
function personalizeQuestion(q, userId) {
  const order = shuffledIndices(q.options.length, `${userId}:${q.id}`);
  return {
    id: q.id,
    text: q.text,
    imageUrl: q.imageUrl || null,
    options: order.map((i) => q.options[i]),
    _shuffledCorrectIndex: order.indexOf(q.correctIndex),
  };
}

// ---------- Telegram Mini App initData tekshiruvi ----------
function verifyInitData(initData) {
  if (!initData) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');

  const dataCheckArr = [];
  for (const [key, value] of [...params.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    dataCheckArr.push(`${key}=${value}`);
  }
  const dataCheckString = dataCheckArr.join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const computedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  if (computedHash !== hash) return null;

  const userRaw = params.get('user');
  if (!userRaw) return null;
  try {
    return JSON.parse(userRaw);
  } catch {
    return null;
  }
}

function touchUser(tgUser) {
  const existing = db.get('users').find({ id: tgUser.id }).value();
  if (existing) {
    db.get('users')
      .find({ id: tgUser.id })
      .assign({
        firstName: tgUser.first_name || existing.firstName,
        username: tgUser.username || existing.username,
        lastSeenAt: new Date().toISOString(),
      })
      .write();
  } else {
    db.get('users')
      .push({
        id: tgUser.id,
        firstName: tgUser.first_name || 'Foydalanuvchi',
        username: tgUser.username || '',
        fullName: null,
        joinedAt: new Date().toISOString(),
        lastSeenAt: new Date().toISOString(),
      })
      .write();
  }
}

function requireUser(req, res, next) {
  const initData = req.header('x-telegram-init-data');
  const user = verifyInitData(initData);
  if (!user) {
    return res.status(401).json({ error: 'Telegram orqali tasdiqlanmadi. Iltimos, botni Mini App sifatida oching.' });
  }
  req.tgUser = user;
  touchUser(user);
  next();
}

function requireAdmin(req, res, next) {
  if (!ADMIN_IDS.includes(String(req.tgUser.id))) {
    return res.status(403).json({ error: "Bu bo'lim faqat admin uchun." });
  }
  next();
}

// ---------- Streak / daraja / nishonlar ----------
function computeStreak(userId) {
  const dailyTestDates = db.get('tests').value().reduce((m, t) => ({ ...m, [t.id]: t.date }), {});
  const dates = db
    .get('submissions')
    .filter((s) => s.userId === userId && dailyTestDates[s.testId])
    .map((s) => dailyTestDates[s.testId])
    .value();
  const uniqueDates = [...new Set(dates)].sort().reverse();
  if (uniqueDates.length === 0) return 0;

  let streak = 0;
  let cursor = new Date(todayStr() + 'T00:00:00Z');
  const todaySubmitted = uniqueDates[0] === todayStr();
  if (!todaySubmitted) cursor.setUTCDate(cursor.getUTCDate() - 1); // kecha bilan boshlashga ruxsat

  for (const dStr of uniqueDates) {
    const d = new Date(dStr + 'T00:00:00Z');
    if (d.getTime() === cursor.getTime()) {
      streak += 1;
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    } else if (d.getTime() < cursor.getTime()) {
      break;
    }
  }
  return streak;
}

function computeProfile(userId) {
  const dailyTestIds = new Set(db.get('tests').value().map((t) => t.id));
  const subs = db.get('submissions').filter((s) => s.userId === userId && dailyTestIds.has(s.testId)).value();
  const totalCorrect = subs.reduce((a, s) => a + s.correctCount, 0);
  const testsTaken = subs.length;
  const perfectCount = subs.filter((s) => s.correctCount === s.total).length;
  const streak = computeStreak(userId);
  const level = Math.floor(totalCorrect / 20) + 1;

  const duels = db.get('duels').filter((d) => d.status === 'finished' &&
    (d.challenger.id === userId || (d.opponent && d.opponent.id === userId))).value();
  const duelsWon = duels.filter((d) => d.winnerId === userId).length;

  const badges = [];
  if (testsTaken >= 1) badges.push({ label: "Birinchi qadam", icon: '🌱' });
  if (perfectCount >= 1) badges.push({ label: '100% natija', icon: '🎯' });
  if (streak >= 7) badges.push({ label: "7 kunlik seriya", icon: '🔥' });
  if (testsTaken >= 20) badges.push({ label: "20 marta ishtirok", icon: '📚' });
  if (duelsWon >= 1) badges.push({ label: "Bellashuv g'olibi", icon: '⚔️' });

  return { totalCorrect, testsTaken, perfectCount, streak, level, duelsWon, badges };
}

// ---------- Express ----------
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/me', requireUser, (req, res) => {
  const userRecord = db.get('users').find({ id: req.tgUser.id }).value();
  res.json({
    id: req.tgUser.id,
    firstName: req.tgUser.first_name || '',
    username: req.tgUser.username || '',
    fullName: (userRecord && userRecord.fullName) || null,
    isAdmin: ADMIN_IDS.includes(String(req.tgUser.id)),
    profile: computeProfile(req.tgUser.id),
    links: { channelUrl: CHANNEL_URL, adminContact: ADMIN_CONTACT },
  });
});

app.post('/api/profile/name', requireUser, (req, res) => {
  const fullName = (req.body.fullName || '').trim();
  if (!fullName || fullName.length < 2 || fullName.length > 60) {
    return res.status(400).json({ error: "Ism-familiya 2 dan 60 belgigacha bo'lishi kerak." });
  }
  db.get('users').find({ id: req.tgUser.id }).assign({ fullName }).write();
  res.json({ ok: true, fullName });
});

// ---------- Kundalik test ----------
app.get('/api/tests/today', requireUser, (req, res) => {
  const test = db.get('tests').find({ date: todayStr() }).value();
  if (!test) return res.json({ test: null, profile: computeProfile(req.tgUser.id), announcement: db.get('announcement').value() });

  const already = db.get('submissions').find({ testId: test.id, userId: req.tgUser.id }).value();
  const safeTest = {
    id: test.id,
    title: test.title,
    date: test.date,
    timePerQuestion: test.timePerQuestion || 0,
    questions: test.questions.map((q) => {
      const p = personalizeQuestion(q, req.tgUser.id);
      return { id: p.id, text: p.text, options: p.options, imageUrl: p.imageUrl };
    }),
  };
  res.json({
    test: safeTest,
    alreadySubmitted: !!already,
    result: already || null,
    profile: computeProfile(req.tgUser.id),
    announcement: db.get('announcement').value(),
  });
});

app.post('/api/tests/:id/submit', requireUser, (req, res) => {
  const test = db.get('tests').find({ id: req.params.id }).value();
  if (!test) return res.status(404).json({ error: 'Test topilmadi.' });

  const existing = db.get('submissions').find({ testId: test.id, userId: req.tgUser.id }).value();
  if (existing) return res.json({ result: existing, alreadySubmitted: true });

  const answers = Array.isArray(req.body.answers) ? req.body.answers : [];
  let correctCount = 0;
  test.questions.forEach((q, i) => {
    const p = personalizeQuestion(q, req.tgUser.id);
    if (answers[i] === p._shuffledCorrectIndex) correctCount += 1;
  });

  const submission = {
    id: uuid(),
    testId: test.id,
    userId: req.tgUser.id,
    firstName: req.tgUser.first_name || 'Foydalanuvchi',
    username: req.tgUser.username || '',
    fullName: (db.get('users').find({ id: req.tgUser.id }).value() || {}).fullName || null,
    correctCount,
    total: test.questions.length,
    answers,
    submittedAt: new Date().toISOString(),
  };
  db.get('submissions').push(submission).write();
  res.json({ result: submission, alreadySubmitted: false, profile: computeProfile(req.tgUser.id) });
});

// ---------- Reyting: kunlik / haftalik / oylik ----------
app.get('/api/leaderboard', requireUser, (req, res) => {
  const period = req.query.period || 'daily';
  const allTests = db.get('tests').value();
  const testDateById = allTests.reduce((m, t) => ({ ...m, [t.id]: t.date }), {});

  let subs = db.get('submissions').value().filter((s) => testDateById[s.testId]);

  if (period === 'daily') {
    const testId = req.query.testId || (allTests.find((t) => t.date === todayStr()) || {}).id;
    if (!testId) return res.json({ leaderboard: [], label: formatUzDate(todayStr()) });
    subs = subs.filter((s) => s.testId === testId);
  } else if (period === 'weekly') {
    const key = isoWeekKey(todayStr());
    subs = subs.filter((s) => isoWeekKey(testDateById[s.testId]) === key);
  } else if (period === 'monthly') {
    const key = monthKey(todayStr());
    subs = subs.filter((s) => monthKey(testDateById[s.testId]) === key);
  }

  const byUser = {};
  for (const s of subs) {
    if (!byUser[s.userId]) {
      byUser[s.userId] = { userId: s.userId, firstName: s.firstName, username: s.username, correctCount: 0, total: 0 };
    }
    byUser[s.userId].correctCount += s.correctCount;
    byUser[s.userId].total += s.total;
  }
  const leaderboard = Object.values(byUser)
    .sort((a, b) => b.correctCount - a.correctCount)
    .map((row, i) => ({ rank: i + 1, ...row }));

  res.json({ leaderboard, period });
});

function formatUzDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('uz-UZ', { day: 'numeric', month: 'long' });
}

// ---------- Admin: testlar ----------
app.get('/api/admin/tests', requireUser, requireAdmin, (req, res) => {
  res.json({ tests: db.get('tests').sortBy('date').reverse().value() });
});

app.post('/api/admin/tests', requireUser, requireAdmin, (req, res) => {
  const { title, date, questions, timePerQuestion } = req.body;
  if (!title || !date || !Array.isArray(questions) || questions.length === 0) {
    return res.status(400).json({ error: 'Sarlavha, sana va kamida 1 ta savol kerak.' });
  }
  for (const q of questions) {
    if (!q.text || !Array.isArray(q.options) || q.options.length < 2 || typeof q.correctIndex !== 'number') {
      return res.status(400).json({ error: "Har bir savolda matn, kamida 2 variant va to'g'ri javob belgilangan bo'lishi kerak." });
    }
  }
  if (db.get('tests').find({ date }).value()) {
    return res.status(400).json({ error: `${date} sanasiga test allaqachon mavjud.` });
  }
  const seconds = Number(timePerQuestion);
  const safeSeconds = Number.isFinite(seconds) && seconds >= 5 && seconds <= 300 ? seconds : 0; // 0 = cheklovsiz

  const test = {
    id: uuid(),
    title,
    date,
    timePerQuestion: safeSeconds,
    questions: questions.map((q) => ({
      id: uuid(), text: q.text, options: q.options, correctIndex: q.correctIndex, imageUrl: q.imageUrl || null,
    })),
    createdAt: new Date().toISOString(),
  };
  db.get('tests').push(test).write();
  res.json({ test });
});

app.delete('/api/admin/tests/:id', requireUser, requireAdmin, (req, res) => {
  db.get('tests').remove({ id: req.params.id }).write();
  db.get('submissions').remove({ testId: req.params.id }).write();
  res.json({ ok: true });
});

app.get('/api/admin/tests/:id/results', requireUser, requireAdmin, (req, res) => {
  const test = db.get('tests').find({ id: req.params.id }).value();
  if (!test) return res.status(404).json({ error: 'Test topilmadi.' });
  const rows = db.get('submissions').filter({ testId: test.id }).sortBy((s) => -s.correctCount).value();
  res.json({ test, results: rows });
});

app.get('/api/admin/overall', requireUser, requireAdmin, (req, res) => {
  const all = db.get('submissions').value();
  const byUser = {};
  for (const s of all) {
    if (!byUser[s.userId]) {
      byUser[s.userId] = { userId: s.userId, firstName: s.firstName, username: s.username, fullName: s.fullName || null, totalCorrect: 0, totalQuestions: 0, testsTaken: 0 };
    }
    byUser[s.userId].totalCorrect += s.correctCount;
    byUser[s.userId].totalQuestions += s.total;
    byUser[s.userId].testsTaken += 1;
  }
  res.json({ overall: Object.values(byUser).sort((a, b) => b.totalCorrect - a.totalCorrect) });
});

// ---------- Admin: e'lon (barchaga xabar + ilova ichidagi banner) ----------
app.post('/api/admin/announcement', requireUser, requireAdmin, async (req, res) => {
  const text = (req.body.text || '').trim();
  if (!text) return res.status(400).json({ error: "E'lon matni bo'sh bo'lmasin." });

  const announcement = { id: uuid(), text, createdAt: new Date().toISOString() };
  db.set('announcement', announcement).write();

  const users = db.get('users').value();
  let sent = 0;
  for (const u of users) {
    try {
      await bot.telegram.sendMessage(u.id, `📢 Yangi e'lon:\n\n${text}`);
      sent += 1;
    } catch {
      // botni bloklagan bo'lishi mumkin
    }
  }
  res.json({ announcement, sentTo: sent });
});

app.delete('/api/admin/announcement', requireUser, requireAdmin, (req, res) => {
  db.set('announcement', null).write();
  res.json({ ok: true });
});

// ---------- Bellashuvlar (async 1-ga-1 duel) ----------
// Jonli (real-time) emas: chaqiruvchi avval javob beradi, havolani do'stiga yuboradi,
// do'sti keyinroq javob beradi, natijalar taqqoslanadi. WebSocket/serverga doim ulanish shart emas.
function pickRandomQuestions(n) {
  const pool = [];
  db.get('tests').value().forEach((t) => {
    t.questions.forEach((q) => pool.push(q));
  });
  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, Math.min(n, shuffled.length));
}

app.get('/api/duels/new', requireUser, (req, res) => {
  const questions = pickRandomQuestions(5);
  if (questions.length < 3) {
    return res.status(400).json({ error: "Bellashuv uchun savollar bazasi hali yetarli emas. Avval bir nechta kunlik test qo'shilishi kerak." });
  }
  const duel = {
    id: uuid(),
    questions,
    challenger: { id: req.tgUser.id, firstName: req.tgUser.first_name || 'Foydalanuvchi', username: req.tgUser.username || '', answers: null, correctCount: null, submittedAt: null },
    opponent: null,
    status: 'challenger_playing',
    winnerId: null,
    createdAt: new Date().toISOString(),
  };
  db.get('duels').push(duel).write();
  res.json({
    duelId: duel.id,
    questions: questions.map((q) => {
      const p = personalizeQuestion(q, req.tgUser.id);
      return { text: p.text, options: p.options, imageUrl: p.imageUrl };
    }),
  });
});

app.post('/api/duels/:id/challenger-submit', requireUser, (req, res) => {
  const duel = db.get('duels').find({ id: req.params.id }).value();
  if (!duel || duel.challenger.id !== req.tgUser.id) return res.status(404).json({ error: 'Bellashuv topilmadi.' });
  if (duel.challenger.submittedAt) return res.json({ ok: true, shareLink: shareLink(duel.id) });

  const answers = Array.isArray(req.body.answers) ? req.body.answers : [];
  let correctCount = 0;
  duel.questions.forEach((q, i) => {
    const p = personalizeQuestion(q, req.tgUser.id);
    if (answers[i] === p._shuffledCorrectIndex) correctCount += 1;
  });

  db.get('duels').find({ id: duel.id }).assign({
    challenger: { ...duel.challenger, answers, correctCount, submittedAt: new Date().toISOString() },
    status: 'waiting_opponent',
  }).write();

  res.json({ ok: true, shareLink: shareLink(duel.id), correctCount, total: duel.questions.length });
});

function shareLink(duelId) {
  const botUsername = shareLink.botUsername;
  return botUsername ? `https://t.me/${botUsername}?start=duel_${duelId}` : null;
}

app.get('/api/duels/:id', requireUser, (req, res) => {
  const duel = db.get('duels').find({ id: req.params.id }).value();
  if (!duel) return res.status(404).json({ error: 'Bellashuv topilmadi.' });

  const isChallenger = duel.challenger.id === req.tgUser.id;
  const isOpponent = duel.opponent && duel.opponent.id === req.tgUser.id;

  if (duel.status === 'finished') {
    return res.json({ status: 'finished', duel: publicDuel(duel) });
  }
  if (isChallenger) {
    return res.json({ status: duel.status, role: 'challenger', duel: publicDuel(duel) });
  }
  if (duel.status !== 'waiting_opponent') {
    return res.status(400).json({ error: "Bu bellashuv hali tayyor emas." });
  }
  if (!isOpponent && duel.opponent) {
    return res.status(403).json({ error: "Bu bellashuvda ikkinchi o'rin band." });
  }
  res.json({
    status: 'ready_for_opponent',
    role: 'opponent',
    challengerName: duel.challenger.firstName,
    questions: duel.questions.map((q) => {
      const p = personalizeQuestion(q, req.tgUser.id);
      return { text: p.text, options: p.options, imageUrl: p.imageUrl };
    }),
  });
});

app.post('/api/duels/:id/opponent-submit', requireUser, (req, res) => {
  const duel = db.get('duels').find({ id: req.params.id }).value();
  if (!duel) return res.status(404).json({ error: 'Bellashuv topilmadi.' });
  if (duel.status === 'finished') return res.json({ status: 'finished', duel: publicDuel(duel) });
  if (duel.challenger.id === req.tgUser.id) return res.status(400).json({ error: "O'zingiz bilan bellasholmaysiz." });

  const answers = Array.isArray(req.body.answers) ? req.body.answers : [];
  let correctCount = 0;
  duel.questions.forEach((q, i) => {
    const p = personalizeQuestion(q, req.tgUser.id);
    if (answers[i] === p._shuffledCorrectIndex) correctCount += 1;
  });

  const opponent = {
    id: req.tgUser.id,
    firstName: req.tgUser.first_name || 'Foydalanuvchi',
    username: req.tgUser.username || '',
    answers, correctCount, submittedAt: new Date().toISOString(),
  };

  let winnerId = null;
  if (opponent.correctCount > duel.challenger.correctCount) winnerId = opponent.id;
  else if (opponent.correctCount < duel.challenger.correctCount) winnerId = duel.challenger.id;

  db.get('duels').find({ id: duel.id }).assign({ opponent, status: 'finished', winnerId }).write();
  const finished = db.get('duels').find({ id: duel.id }).value();

  notifyDuelResult(finished);
  res.json({ status: 'finished', duel: publicDuel(finished) });
});

function publicDuel(duel) {
  return {
    id: duel.id,
    status: duel.status,
    winnerId: duel.winnerId,
    challenger: { firstName: duel.challenger.firstName, username: duel.challenger.username, correctCount: duel.challenger.correctCount, id: duel.challenger.id },
    opponent: duel.opponent ? { firstName: duel.opponent.firstName, username: duel.opponent.username, correctCount: duel.opponent.correctCount, id: duel.opponent.id } : null,
    total: duel.questions.length,
  };
}

function notifyDuelResult(duel) {
  const total = duel.questions.length;
  const resultLine = (name, mine, theirs) => {
    if (mine > theirs) return `🏆 Siz g'olib bo'ldingiz! (${mine}/${total} vs ${theirs}/${total})`;
    if (mine < theirs) return `${name} g'olib bo'ldi. (${mine}/${total} vs ${theirs}/${total})`;
    return `Durrang! (${mine}/${total} vs ${theirs}/${total})`;
  };
  bot.telegram.sendMessage(duel.challenger.id, `⚔️ Bellashuv yakunlandi!\n${resultLine(duel.opponent.firstName, duel.challenger.correctCount, duel.opponent.correctCount)}`).catch(() => {});
  bot.telegram.sendMessage(duel.opponent.id, `⚔️ Bellashuv yakunlandi!\n${resultLine(duel.challenger.firstName, duel.opponent.correctCount, duel.challenger.correctCount)}`).catch(() => {});
}

// ---------- Telegram bot ----------
const bot = new Telegraf(BOT_TOKEN);

bot.start((ctx) => {
  touchUser({ id: ctx.from.id, first_name: ctx.from.first_name, username: ctx.from.username });

  const payload = ctx.startPayload; // "duel_<id>" bo'lishi mumkin
  if (payload && payload.startsWith('duel_')) {
    const duelId = payload.replace('duel_', '');
    return ctx.reply(
      "Sizni bellashuvga taklif qilishdi! Kim g'olib chiqishini bilib olamizmi? ⚔️",
      Markup.inlineKeyboard([Markup.button.webApp('⚔️ Bellashuvni boshlash', `${MINIAPP_URL}?duel=${duelId}`)])
    );
  }

  ctx.reply(
    `Assalomu alaykum, ${ctx.from.first_name}! 👋\n\n` +
      `"Bilimdon" — har kuni yangilanadigan intellektual test platformasiga xush kelibsiz.\n` +
      `Quyidagi tugma orqali bugungi testni yechishni boshlashingiz mumkin.`,
    Markup.inlineKeyboard([Markup.button.webApp('🎯 Testni boshlash', MINIAPP_URL)])
  );
});

bot.command('reyting', (ctx) => {
  ctx.reply('Reytingni ko\'rish uchun Mini App ichidagi "Reyting" bo\'limiga o\'ting.', Markup.inlineKeyboard([Markup.button.webApp('📊 Reytingni ochish', MINIAPP_URL)]));
});

bot.launch().then(async () => {
  console.log('Telegram bot ishga tushdi.');
  const me = await bot.telegram.getMe();
  shareLink.botUsername = me.username;
});

// ---------- Oylik sertifikat (PDF) ----------
function generateCertificatePdf({ name, monthLabel, correctCount, totalQuestions }) {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margins: { top: 0, bottom: 0, left: 0, right: 0 } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));

    const W = doc.page.width, H = doc.page.height;
    const gold = '#F7941D', ink = '#2B2118', muted = '#8A7A63', emerald = '#146B52';

    doc.rect(18, 18, W - 36, H - 36).lineWidth(2.5).stroke(gold);
    doc.rect(26, 26, W - 52, H - 52).lineWidth(0.75).stroke('#E7C79A');

    const logoPath = path.join(__dirname, 'public', 'assets', 'logo.png');
    doc.image(logoPath, W / 2 - 34, 42, { width: 68 });

    doc.font('Times-Bold').fontSize(34).fillColor(ink).text('SERTIFIKAT', 0, 128, { align: 'center', width: W });
    doc.font('Helvetica').fontSize(12.5).fillColor(muted)
      .text('"Bilimdon" intellektual test platformasi', 0, 172, { align: 'center', width: W });
    doc.font('Helvetica').fontSize(13).fillColor(ink)
      .text('ushbu sertifikat oyning eng yaxshi natijasi uchun quyidagi shaxsga topshiriladi:', 0, 205, { align: 'center', width: W });
    doc.font('Times-Bold').fontSize(30).fillColor(emerald).text(name, 0, 235, { align: 'center', width: W });
    doc.moveTo(W / 2 - 90, 285).lineTo(W / 2 + 90, 285).lineWidth(1).stroke(gold);
    doc.font('Helvetica').fontSize(13).fillColor(ink)
      .text(`${monthLabel} oyi bo'yicha ${totalQuestions} ta savoldan ${correctCount} tasiga to'g'ri javob berdi`, 0, 305, { align: 'center', width: W });
    doc.font('Helvetica').fontSize(10).fillColor(muted).text("Xoja Buxoriy o'rta maxsus islom ta'lim muassasasi", 40, H - 55);
    doc.font('Helvetica').fontSize(10).fillColor(muted)
      .text(new Date().toLocaleDateString('uz-UZ', { day: 'numeric', month: 'long', year: 'numeric' }), 0, H - 55, { align: 'right', width: W - 40 });

    doc.end();
  });
}

// ---------- Kunlik eslatma (cron) ----------
// Har kuni REMINDER_TIME'da (Toshkent vaqti) hali topshirmagan foydalanuvchilarga eslatma yuboradi.
const [rh, rm] = REMINDER_TIME.split(':').map(Number);
cron.schedule(`${rm} ${rh} * * *`, async () => {
  const test = db.get('tests').find({ date: todayStr() }).value();
  if (!test) return;
  const submittedIds = new Set(db.get('submissions').filter({ testId: test.id }).map('userId').value());
  const users = db.get('users').value().filter((u) => !submittedIds.has(u.id));
  for (const u of users) {
    try {
      await bot.telegram.sendMessage(
        u.id,
        `🔔 Bugungi test tayyor: "${test.title}"\nKelib yeching, reytingda joyingizni egallang!`,
        Markup.inlineKeyboard([Markup.button.webApp('🎯 Hoziroq yechish', MINIAPP_URL)])
      );
    } catch {
      // Foydalanuvchi botni bloklagan bo'lishi mumkin — o'tkazib yuboramiz
    }
  }
  console.log(`Eslatma ${users.length} foydalanuvchiga yuborildi.`);
}, { timezone: 'Asia/Tashkent' });

// ---------- Haftaning yulduzi (har dushanba, kanalga) ----------
cron.schedule('0 9 * * 1', async () => {
  if (!CHANNEL_ID) return; // CHANNEL_ID sozlanmagan bo'lsa, o'tkazib yuboriladi
  const weekKey = prevWeekRange(todayStr());
  const allTests = db.get('tests').value();
  const testDateById = allTests.reduce((m, t) => ({ ...m, [t.id]: t.date }), {});
  const subs = db.get('submissions').value().filter((s) => testDateById[s.testId] && isoWeekKey(testDateById[s.testId]) === weekKey);

  const byUser = {};
  for (const s of subs) {
    if (!byUser[s.userId]) byUser[s.userId] = { firstName: s.firstName, username: s.username, correctCount: 0, total: 0 };
    byUser[s.userId].correctCount += s.correctCount;
    byUser[s.userId].total += s.total;
  }
  const top = Object.values(byUser).sort((a, b) => b.correctCount - a.correctCount).slice(0, 3);
  if (top.length === 0) return;

  const medals = ['🥇', '🥈', '🥉'];
  const lines = top.map((u, i) => `${medals[i]} ${u.firstName}${u.username ? ` (@${u.username})` : ''} — ${u.correctCount}/${u.total} to'g'ri javob`);
  try {
    await bot.telegram.sendMessage(
      CHANNEL_ID,
      `🌟 Haftaning yulduzlari!\n\n${lines.join('\n')}\n\nTabriklaymiz! Barchani "Bilimdon" testlarida ishtirok etishga chaqiramiz.`
    );
  } catch (e) {
    console.error("Haftaning yulduzi kanalga yuborilmadi:", e.message);
  }
}, { timezone: 'Asia/Tashkent' });

// ---------- Oyning sertifikati (har oyning 1-kuni, o'tgan oy uchun) ----------
cron.schedule('0 9 1 * *', async () => {
  const prevMonth = prevMonthKey(todayStr());
  const allTests = db.get('tests').value();
  const testDateById = allTests.reduce((m, t) => ({ ...m, [t.id]: t.date }), {});
  const subs = db.get('submissions').value().filter((s) => testDateById[s.testId] && monthKey(testDateById[s.testId]) === prevMonth);
  if (subs.length === 0) return;

  const byUser = {};
  for (const s of subs) {
    if (!byUser[s.userId]) byUser[s.userId] = { id: s.userId, firstName: s.firstName, correctCount: 0, total: 0 };
    byUser[s.userId].correctCount += s.correctCount;
    byUser[s.userId].total += s.total;
  }
  const winner = Object.values(byUser).sort((a, b) => b.correctCount - a.correctCount)[0];
  const monthLabel = new Date(prevMonth + '-01T00:00:00Z').toLocaleDateString('uz-UZ', { month: 'long', year: 'numeric' });

  try {
    const pdfBuffer = await generateCertificatePdf({
      name: winner.firstName, monthLabel, correctCount: winner.correctCount, totalQuestions: winner.total,
    });
    await bot.telegram.sendDocument(winner.id, { source: pdfBuffer, filename: `sertifikat-${prevMonth}.pdf` },
      { caption: `🏆 Tabriklaymiz! Siz ${monthLabel} oyining eng yaxshi natijasini ko'rsatdingiz.` });

    if (CHANNEL_ID) {
      await bot.telegram.sendMessage(CHANNEL_ID, `🏆 ${monthLabel} oyining g'olibi: ${winner.firstName}! Tabriklaymiz! 🎉`).catch(() => {});
    }
  } catch (e) {
    console.error('Sertifikat yuborilmadi:', e.message);
  }
}, { timezone: 'Asia/Tashkent' });

// ---------- Serverni ishga tushirish ----------
app.listen(PORT, () => console.log(`Server ${PORT}-portda ishlamoqda.`));

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
