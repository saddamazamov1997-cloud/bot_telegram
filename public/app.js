(function () {
  const tg = window.Telegram && window.Telegram.WebApp;
  if (tg) {
    tg.ready();
    tg.expand();
  }

  const els = {
    loading: document.getElementById('view-loading'),
    error: document.getElementById('view-error'),
    errorText: document.getElementById('error-text'),
    test: document.getElementById('view-test'),
    leaderboard: document.getElementById('view-leaderboard'),
    duel: document.getElementById('view-duel'),
    admin: document.getElementById('view-admin'),
    settings: document.getElementById('view-settings'),
    name: document.getElementById('view-name'),
    tabbar: document.getElementById('tabbar'),
    tabAdmin: document.getElementById('tab-admin'),
    topbarUser: document.getElementById('topbar-user'),
  };

  let state = {
    me: null,
    test: null,
    quizAnswers: [],
    quizIndex: 0,
    duel: { id: null, questions: [], index: 0, answers: [] },
  };

  // ---------- API helper ----------
  async function api(path, opts = {}) {
    const initData = tg ? tg.initData : '';
    const res = await fetch(path, {
      ...opts,
      headers: { 'Content-Type': 'application/json', 'x-telegram-init-data': initData, ...(opts.headers || {}) },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Xatolik yuz berdi.');
    return data;
  }

  function showView(name) {
    ['loading', 'error', 'test', 'leaderboard', 'duel', 'admin', 'settings', 'name'].forEach((k) => { els[k].hidden = k !== name; });
  }
  function fail(message) {
    els.errorText.textContent = message;
    showView('error');
    els.tabbar.hidden = true;
  }
  function escapeHtml(s) {
    const d = document.createElement('div');
    d.textContent = s || '';
    return d.innerHTML;
  }
  function formatDate(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('uz-UZ', { day: 'numeric', month: 'long' });
  }

  // ---------- Init ----------
  async function init() {
    try {
      const me = await api('/api/me');
      state.me = me;
      els.topbarUser.textContent = me.firstName ? `Salom, ${me.firstName}` : '';
      if (me.isAdmin) els.tabAdmin.hidden = false;
      renderProfileStrip(me.profile);
      setupSettingsLinks(me.links);
      document.getElementById('current-name-sub').textContent = me.fullName || '—';

      if (!me.fullName) {
        showView('name');
        return;
      }
      els.tabbar.hidden = false;
      await enterApp();
    } catch (e) {
      fail(e.message || 'Bu ilova faqat Telegram bot ichida ishlaydi.');
    }
  }

  async function enterApp() {
    const startParam = tg && tg.initDataUnsafe ? tg.initDataUnsafe.start_param : null;
    if (startParam && startParam.startsWith('duel_')) {
      await loadTodayTest();
      switchTab('duel');
      await openDuel(startParam.replace('duel_', ''));
    } else {
      await loadTodayTest();
      switchTab('test');
    }
  }

  document.getElementById('btn-save-name').addEventListener('click', async () => {
    const input = document.getElementById('name-input');
    const msg = document.getElementById('name-msg');
    const fullName = input.value.trim();
    msg.textContent = '';
    if (fullName.length < 2) { msg.textContent = "Iltimos, to'liq ismingizni kiriting."; msg.className = 'form-msg error'; return; }
    try {
      await api('/api/profile/name', { method: 'POST', body: JSON.stringify({ fullName }) });
      state.me.fullName = fullName;
      document.getElementById('current-name-sub').textContent = fullName;
      if (state.editingName) {
        state.editingName = false;
        switchTab('settings');
      } else {
        els.tabbar.hidden = false;
        await enterApp();
      }
    } catch (e) {
      msg.textContent = e.message;
      msg.className = 'form-msg error';
    }
  });

  function renderProfileStrip(profile) {
    if (!profile) return;
    document.getElementById('profile-strip').hidden = false;
    document.getElementById('chip-streak').textContent = `🔥 ${profile.streak} kun`;
    document.getElementById('chip-level').textContent = `Daraja ${profile.level}`;
    const row = document.getElementById('badge-row');
    row.innerHTML = profile.badges.map((b) => `<span class="badge-chip" title="${escapeHtml(b.label)}">${b.icon}</span>`).join('');
  }

  function setupSettingsLinks(links) {
    const channelEl = document.getElementById('link-channel');
    const adminEl = document.getElementById('link-admin');
    if (links && links.channelUrl) { channelEl.href = links.channelUrl; channelEl.style.display = ''; } else { channelEl.style.display = 'none'; }
    if (links && links.adminContact) { adminEl.href = links.adminContact; adminEl.style.display = ''; } else { adminEl.style.display = 'none'; }
    [channelEl, adminEl].forEach((el) => {
      el.addEventListener('click', (e) => {
        if (tg && tg.openTelegramLink && el.href) { e.preventDefault(); tg.openTelegramLink(el.href); }
      });
    });
  }

  document.getElementById('link-edit-name').addEventListener('click', () => {
    state.editingName = true;
    document.getElementById('name-input').value = (state.me && state.me.fullName) || '';
    document.getElementById('name-msg').textContent = '';
    showView('name');
  });

  function renderAnnouncement(announcement) {
    const banner = document.getElementById('announcement-banner');
    if (!announcement) { banner.hidden = true; return; }
    const dismissedId = localStorage.getItem('bilimdon_dismissed_announcement');
    if (dismissedId === announcement.id) { banner.hidden = true; return; }
    document.getElementById('announcement-text').textContent = announcement.text;
    banner.hidden = false;
    banner.dataset.id = announcement.id;
  }
  document.getElementById('announcement-close').addEventListener('click', () => {
    const banner = document.getElementById('announcement-banner');
    localStorage.setItem('bilimdon_dismissed_announcement', banner.dataset.id || '');
    banner.hidden = true;
  });

  // ---------- Tabs ----------
  document.querySelectorAll('.tab-btn').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));

  function switchTab(tab) {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    if (tab !== 'test') stopQuestionTimer(); // savol vaqti orqa fonda tugab, sezilmasdan keyingi savolga o'tib ketmasligi uchun
    if (tab === 'test') {
      showView('test');
      const quizActiveVisible = !document.getElementById('quiz-active').hidden;
      if (quizActiveVisible && state.test) startQuestionTimer(state.test.timePerQuestion || 0);
    }
    else if (tab === 'leaderboard') { showView('leaderboard'); loadLeaderboard('daily'); }
    else if (tab === 'duel') { showView('duel'); resetDuelViewToEmpty(); }
    else if (tab === 'admin') { showView('admin'); if (!adminInited) initAdmin(); }
    else if (tab === 'settings') showView('settings');
  }
  document.getElementById('btn-goto-leaderboard').addEventListener('click', () => switchTab('leaderboard'));

  // ================= KUNDALIK TEST =================
  async function loadTodayTest() {
    const { test, alreadySubmitted, result, profile, announcement } = await api('/api/tests/today');
    state.test = test;
    if (profile) renderProfileStrip(profile);
    renderAnnouncement(announcement);

    ['quiz-empty', 'quiz-intro', 'quiz-active', 'quiz-result'].forEach((id) => { document.getElementById(id).hidden = true; });

    if (!test) { document.getElementById('quiz-empty').hidden = false; return; }
    if (alreadySubmitted) { renderResult(result); return; }

    document.getElementById('intro-date').textContent = formatDate(test.date);
    document.getElementById('intro-title').textContent = test.title;
    document.getElementById('intro-count').textContent = `${test.questions.length} ta savol` + (test.timePerQuestion ? ` · har biriga ${test.timePerQuestion} soniya` : '');
    document.getElementById('quiz-intro').hidden = false;
  }

  document.getElementById('btn-start').addEventListener('click', () => {
    state.quizIndex = 0;
    state.quizAnswers = new Array(state.test.questions.length).fill(null);
    document.getElementById('quiz-intro').hidden = true;
    document.getElementById('quiz-active').hidden = false;
    renderQuestion();
  });

  function renderQuestion() {
    const q = state.test.questions[state.quizIndex];
    const total = state.test.questions.length;
    document.getElementById('progress-fill').style.width = `${(state.quizIndex / total) * 100}%`;
    document.getElementById('progress-label').textContent = `${state.quizIndex + 1} / ${total}`;
    document.getElementById('question-text').textContent = q.text;

    const img = document.getElementById('question-image');
    if (q.imageUrl) { img.src = q.imageUrl; img.hidden = false; } else { img.hidden = true; img.src = ''; }

    renderOptions('options-list', q.options, state.quizAnswers[state.quizIndex], (i) => {
      state.quizAnswers[state.quizIndex] = i;
      document.getElementById('btn-next').disabled = false;
    });

    document.getElementById('btn-next').disabled = state.quizAnswers[state.quizIndex] === null;
    document.getElementById('btn-next').textContent = state.quizIndex === total - 1 ? 'Yakunlash' : 'Keyingisi';

    startQuestionTimer(state.test.timePerQuestion || 0);
  }

  function stopQuestionTimer() {
    if (state.timerInterval) { clearInterval(state.timerInterval); state.timerInterval = null; }
  }

  function startQuestionTimer(seconds) {
    stopQuestionTimer();
    const badge = document.getElementById('timer-badge');
    if (!seconds || seconds <= 0) { badge.hidden = true; return; }
    let remaining = seconds;
    badge.hidden = false;
    badge.textContent = `⏱ ${remaining}`;
    badge.classList.remove('timer-urgent');
    state.timerInterval = setInterval(() => {
      remaining -= 1;
      if (remaining <= 5) badge.classList.add('timer-urgent');
      if (remaining <= 0) {
        stopQuestionTimer();
        badge.textContent = '⏱ 0';
        advanceQuiz();
        return;
      }
      badge.textContent = `⏱ ${remaining}`;
    }, 1000);
  }

  function renderOptions(listId, options, selectedIndex, onSelect) {
    const list = document.getElementById(listId);
    list.innerHTML = '';
    options.forEach((opt, i) => {
      const b = document.createElement('button');
      b.className = 'option' + (selectedIndex === i ? ' selected' : '');
      b.textContent = opt;
      b.addEventListener('click', () => {
        [...list.children].forEach((c) => c.classList.remove('selected'));
        b.classList.add('selected');
        onSelect(i);
      });
      list.appendChild(b);
    });
  }

  document.getElementById('btn-next').addEventListener('click', () => advanceQuiz());

  async function advanceQuiz() {
    stopQuestionTimer();
    const total = state.test.questions.length;
    if (state.quizIndex < total - 1) {
      state.quizIndex += 1;
      renderQuestion();
      return;
    }
    document.getElementById('progress-fill').style.width = '100%';
    try {
      const { result, profile } = await api(`/api/tests/${state.test.id}/submit`, { method: 'POST', body: JSON.stringify({ answers: state.quizAnswers }) });
      document.getElementById('quiz-active').hidden = true;
      renderResult(result);
      if (profile) renderProfileStrip(profile);
    } catch (e) { alert(e.message); }
  }

  function renderResult(result) {
    document.getElementById('quiz-result').hidden = false;
    document.getElementById('result-score').textContent = `${result.correctCount}/${result.total}`;
    const pct = result.total ? result.correctCount / result.total : 0;
    let title, sub;
    if (pct === 1) { title = 'Mukammal natija!'; sub = "Barcha savollarga to'g'ri javob berdingiz."; }
    else if (pct >= 0.7) { title = 'Ajoyib ish!'; sub = 'Bilimingiz zo\'r darajada. Ertaga yana urinib ko\'ring.'; }
    else if (pct >= 0.4) { title = 'Yaxshi urinish.'; sub = 'Ertangi testda yanada yaxshi natija ko\'rsatasiz.'; }
    else { title = 'Davom eting!'; sub = 'Har bir test — yangi bilim. Ertaga qaytadan urinib ko\'ring.'; }
    document.getElementById('result-title').textContent = title;
    document.getElementById('result-sub').textContent = sub;
  }

  // ================= REYTING =================
  let currentPeriod = 'daily';
  document.querySelectorAll('.period-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.period-tab').forEach((b) => b.classList.toggle('active', b === btn));
      loadLeaderboard(btn.dataset.period);
    });
  });

  async function loadLeaderboard(period) {
    currentPeriod = period;
    const periodLabel = { daily: state.test ? formatDate(state.test.date) : 'Bugun', weekly: 'Shu hafta', monthly: 'Shu oy' }[period];
    document.getElementById('lb-date').textContent = periodLabel;
    try {
      const q = period === 'daily' && state.test ? `?period=daily&testId=${state.test.id}` : `?period=${period}`;
      const { leaderboard } = await api('/api/leaderboard' + q);
      const list = document.getElementById('lb-list');
      const empty = document.getElementById('lb-empty');
      list.innerHTML = '';
      empty.hidden = leaderboard.length > 0;
      leaderboard.forEach((row) => {
        const li = document.createElement('li');
        const isMe = state.me && row.userId === state.me.id;
        li.className = 'lb-row' + (isMe ? ' me' : '');
        const rankClass = row.rank === 1 ? 'top1' : row.rank === 2 ? 'top2' : row.rank === 3 ? 'top3' : '';
        li.innerHTML = `
          <div class="lb-rank ${rankClass}">${row.rank}</div>
          <div class="lb-name">${escapeHtml(row.firstName)}${row.username ? `<span>@${escapeHtml(row.username)}</span>` : ''}</div>
          <div class="lb-score">${row.correctCount}/${row.total}</div>`;
        list.appendChild(li);
      });
    } catch (e) { /* jim */ }
  }

  // ================= BELLASHUV =================
  function resetDuelViewToEmpty() {
    if (state.duel.id) return; // faol bellashuv bo'lsa, holatni saqlab qolamiz
    showDuelSection('duel-empty');
  }
  function showDuelSection(id) {
    ['duel-empty', 'duel-invited', 'duel-active', 'duel-share', 'duel-result'].forEach((s) => {
      document.getElementById(s).hidden = s !== id;
    });
  }

  document.getElementById('btn-new-duel').addEventListener('click', async () => {
    const msg = document.getElementById('duel-empty-msg');
    msg.textContent = '';
    try {
      const { duelId, questions } = await api('/api/duels/new');
      state.duel = { id: duelId, questions, index: 0, answers: new Array(questions.length).fill(null), role: 'challenger' };
      showDuelSection('duel-active');
      renderDuelQuestion();
    } catch (e) {
      msg.textContent = e.message;
      msg.className = 'form-msg error';
    }
  });

  async function openDuel(duelId) {
    try {
      const data = await api(`/api/duels/${duelId}`);
      if (data.status === 'finished') {
        state.duel = { id: duelId };
        renderDuelResult(data.duel);
        return;
      }
      if (data.role === 'challenger') {
        // Chaqiruvchi qaytib kelgan — hali kutmoqda
        state.duel = { id: duelId, role: 'challenger', waitingChallengerView: true };
        document.getElementById('duel-my-score').textContent = `${data.duel.challenger.correctCount}/${data.duel.total}`;
        showDuelSection('duel-share');
        return;
      }
      // Raqib sifatida taklifni ko'rish
      state.duel = { id: duelId, questions: data.questions, index: 0, answers: new Array(data.questions.length).fill(null), role: 'opponent' };
      document.getElementById('duel-invite-title').textContent = `${data.challengerName} sizni bellashuvga taklif qildi`;
      showDuelSection('duel-invited');
    } catch (e) {
      showDuelSection('duel-empty');
      document.getElementById('duel-empty-msg').textContent = e.message;
      document.getElementById('duel-empty-msg').className = 'form-msg error';
    }
  }

  document.getElementById('btn-accept-duel').addEventListener('click', () => {
    showDuelSection('duel-active');
    renderDuelQuestion();
  });

  function renderDuelQuestion() {
    const q = state.duel.questions[state.duel.index];
    const total = state.duel.questions.length;
    document.getElementById('duel-progress-fill').style.width = `${(state.duel.index / total) * 100}%`;
    document.getElementById('duel-progress-label').textContent = `${state.duel.index + 1} / ${total}`;
    document.getElementById('duel-question-text').textContent = q.text;

    const img = document.getElementById('duel-question-image');
    if (q.imageUrl) { img.src = q.imageUrl; img.hidden = false; } else { img.hidden = true; img.src = ''; }

    renderOptions('duel-options-list', q.options, state.duel.answers[state.duel.index], (i) => {
      state.duel.answers[state.duel.index] = i;
      document.getElementById('btn-duel-next').disabled = false;
    });
    document.getElementById('btn-duel-next').disabled = state.duel.answers[state.duel.index] === null;
    document.getElementById('btn-duel-next').textContent = state.duel.index === total - 1 ? 'Yakunlash' : 'Keyingisi';
  }

  document.getElementById('btn-duel-next').addEventListener('click', async () => {
    const total = state.duel.questions.length;
    if (state.duel.index < total - 1) {
      state.duel.index += 1;
      renderDuelQuestion();
      return;
    }
    try {
      if (state.duel.role === 'challenger') {
        const { shareLink, correctCount } = await api(`/api/duels/${state.duel.id}/challenger-submit`, {
          method: 'POST', body: JSON.stringify({ answers: state.duel.answers }),
        });
        state.duel.shareLink = shareLink;
        document.getElementById('duel-my-score').textContent = `${correctCount}/${total}`;
        showDuelSection('duel-share');
      } else {
        const { duel } = await api(`/api/duels/${state.duel.id}/opponent-submit`, {
          method: 'POST', body: JSON.stringify({ answers: state.duel.answers }),
        });
        state.duel = { id: null };
        renderDuelResult(duel);
      }
    } catch (e) { alert(e.message); }
  });

  document.getElementById('btn-share-duel').addEventListener('click', () => {
    if (!state.duel.shareLink) return;
    const text = encodeURIComponent("Meni bellashuvda mag'lub etib ko'r! ⚔️");
    const url = `https://t.me/share/url?url=${encodeURIComponent(state.duel.shareLink)}&text=${text}`;
    if (tg && tg.openTelegramLink) tg.openTelegramLink(url);
    else window.open(url, '_blank');
  });

  function renderDuelResult(duel) {
    showDuelSection('duel-result');
    const iAmChallenger = state.me && duel.challenger.id === state.me.id;
    const me = iAmChallenger ? duel.challenger : duel.opponent;
    const opp = iAmChallenger ? duel.opponent : duel.challenger;
    document.getElementById('duel-me-name').textContent = 'Siz';
    document.getElementById('duel-me-score').textContent = `${me.correctCount}/${duel.total}`;
    document.getElementById('duel-opp-name').textContent = opp.firstName;
    document.getElementById('duel-opp-score').textContent = `${opp.correctCount}/${duel.total}`;

    let title;
    if (duel.winnerId === null) title = 'Durrang!';
    else if (state.me && duel.winnerId === state.me.id) title = "🏆 Siz g'olib bo'ldingiz!";
    else title = `${duel.winnerId === duel.challenger.id ? duel.challenger.firstName : duel.opponent.firstName} g'olib bo'ldi`;
    document.getElementById('duel-result-title').textContent = title;
  }

  document.getElementById('btn-duel-again').addEventListener('click', () => {
    state.duel = { id: null };
    showDuelSection('duel-empty');
  });

  // ================= ADMIN =================
  let adminInited = false;
  let questionCount = 0;

  function initAdmin() {
    adminInited = true;
    document.getElementById('new-date').value = new Date().toISOString().slice(0, 10);
    addQuestionCard();

    document.querySelectorAll('#view-admin .admin-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#view-admin .admin-tab').forEach((b) => b.classList.toggle('active', b === btn));
        document.getElementById('admin-new').hidden = btn.dataset.adminTab !== 'new';
        document.getElementById('admin-history').hidden = btn.dataset.adminTab !== 'history';
        document.getElementById('admin-results').hidden = true;
        document.getElementById('admin-overall').hidden = btn.dataset.adminTab !== 'overall';
        document.getElementById('admin-announcement').hidden = btn.dataset.adminTab !== 'announcement';
        if (btn.dataset.adminTab === 'history') loadHistory();
        if (btn.dataset.adminTab === 'overall') loadOverall();
      });
    });

    document.getElementById('btn-add-question').addEventListener('click', addQuestionCard);
    document.getElementById('btn-save-test').addEventListener('click', saveTest);
    document.getElementById('btn-send-announcement').addEventListener('click', sendAnnouncement);
    document.getElementById('btn-back-history').addEventListener('click', () => {
      document.getElementById('admin-results').hidden = true;
      document.getElementById('admin-history').hidden = false;
    });
  }

  function addQuestionCard() {
    questionCount += 1;
    const idx = questionCount;
    const wrap = document.createElement('div');
    wrap.className = 'q-card';
    wrap.dataset.qid = idx;
    wrap.innerHTML = `
      <div class="q-card-head">
        <span>Savol ${idx}</span>
        <button type="button" class="q-remove">O'chirish</button>
      </div>
      <label class="field"><span>Savol matni</span><input type="text" class="q-text" placeholder="Savolni kiriting" /></label>
      <label class="field"><span>Rasm URL (ixtiyoriy)</span><input type="text" class="q-image" placeholder="https://... (bo'lmasa bo'sh qoldiring)" /></label>
      ${[0, 1, 2, 3].map((i) => `
        <div class="opt-row">
          <input type="radio" name="correct-${idx}" value="${i}" ${i === 0 ? 'checked' : ''} />
          <input type="text" class="q-opt" placeholder="${i + 1}-variant" />
        </div>`).join('')}
    `;
    wrap.querySelector('.q-remove').addEventListener('click', () => wrap.remove());
    document.getElementById('questions-builder').appendChild(wrap);
  }

  async function sendAnnouncement() {
    const input = document.getElementById('announcement-input');
    const msg = document.getElementById('announcement-msg');
    const text = input.value.trim();
    msg.textContent = '';
    if (!text) { msg.textContent = "E'lon matnini yozing."; msg.className = 'form-msg error'; return; }
    try {
      const { sentTo } = await api('/api/admin/announcement', { method: 'POST', body: JSON.stringify({ text }) });
      msg.textContent = `Yuborildi! ${sentTo} foydalanuvchiga xabar ketdi.`;
      msg.className = 'form-msg success';
      input.value = '';
      loadTodayTest();
    } catch (e) {
      msg.textContent = e.message;
      msg.className = 'form-msg error';
    }
  }

  async function saveTest() {
    const msg = document.getElementById('new-msg');
    msg.textContent = '';
    msg.className = 'form-msg';

    const title = document.getElementById('new-title').value.trim();
    const date = document.getElementById('new-date').value;
    const timePerQuestion = Number(document.getElementById('new-time').value) || 0;
    const cards = [...document.querySelectorAll('#questions-builder .q-card')];

    if (!title || !date || cards.length === 0) {
      msg.textContent = 'Sarlavha, sana va kamida bitta savol kerak.';
      msg.className = 'form-msg error';
      return;
    }

    const questions = [];
    for (const card of cards) {
      const text = card.querySelector('.q-text').value.trim();
      const imageUrl = card.querySelector('.q-image').value.trim();
      const opts = [...card.querySelectorAll('.q-opt')].map((i) => i.value.trim());
      const correctIndex = Number(card.querySelector('input[type="radio"]:checked').value);
      if (!text || opts.some((o) => !o)) {
        msg.textContent = "Har bir savolning matni va barcha variantlari to'ldirilishi kerak.";
        msg.className = 'form-msg error';
        return;
      }
      questions.push({ text, options: opts, correctIndex, imageUrl: imageUrl || null });
    }

    try {
      await api('/api/admin/tests', { method: 'POST', body: JSON.stringify({ title, date, questions, timePerQuestion }) });
      msg.textContent = 'Test muvaffaqiyatli saqlandi!';
      msg.className = 'form-msg success';
      document.getElementById('new-title').value = '';
      document.getElementById('questions-builder').innerHTML = '';
      questionCount = 0;
      addQuestionCard();
      loadTodayTest();
    } catch (e) {
      msg.textContent = e.message;
      msg.className = 'form-msg error';
    }
  }

  async function loadHistory() {
    const { tests } = await api('/api/admin/tests');
    const list = document.getElementById('history-list');
    list.innerHTML = '';
    if (tests.length === 0) { list.innerHTML = '<p class="muted center">Hali test yaratilmagan.</p>'; return; }
    tests.forEach((t) => {
      const row = document.createElement('div');
      row.className = 'history-item';
      row.innerHTML = `
        <div>
          <span class="h-title">${escapeHtml(t.title)}</span>
          <span class="h-date">${formatDate(t.date)} · ${t.questions.length} ta savol${t.timePerQuestion ? ` · ${t.timePerQuestion}s/savol` : ''}</span>
        </div>
        <div class="history-actions">
          <button class="btn btn-ghost btn-results">Natijalar</button>
          <button class="btn btn-danger btn-delete-test" title="O'chirish">🗑</button>
        </div>`;
      row.querySelector('.btn-results').addEventListener('click', () => showResults(t.id));
      row.querySelector('.btn-delete-test').addEventListener('click', () => deleteTest(t.id, t.title));
      list.appendChild(row);
    });
  }

  async function deleteTest(testId, title) {
    if (!confirm(`"${title}" testini o'chirasizmi? Bu bilan uning barcha natijalari ham o'chib ketadi. Bu amalni qaytarib bo'lmaydi.`)) return;
    try {
      await api(`/api/admin/tests/${testId}`, { method: 'DELETE' });
      loadHistory();
      loadTodayTest();
    } catch (e) {
      alert(e.message);
    }
  }

  async function showResults(testId) {
    const { test, results } = await api(`/api/admin/tests/${testId}/results`);
    document.getElementById('admin-history').hidden = true;
    document.getElementById('admin-results').hidden = false;
    document.getElementById('results-title').textContent = test.title;
    const list = document.getElementById('results-list');
    list.innerHTML = '';
    if (results.length === 0) { list.innerHTML = '<p class="muted center">Hali hech kim topshirmagan.</p>'; return; }
    const ol = document.createElement('ol');
    ol.className = 'lb-list';
    results.forEach((r, i) => {
      const li = document.createElement('li');
      li.className = 'lb-row';
      li.innerHTML = `
        <div class="lb-rank">${i + 1}</div>
        <div class="lb-name">${escapeHtml(r.firstName)}${r.username ? `<span>@${escapeHtml(r.username)}</span>` : ''}</div>
        <div class="lb-score">${r.correctCount}/${r.total}</div>`;
      ol.appendChild(li);
    });
    list.appendChild(ol);
  }

  async function loadOverall() {
    const { overall } = await api('/api/admin/overall');
    const list = document.getElementById('overall-list');
    list.innerHTML = '';
    if (overall.length === 0) { list.innerHTML = '<p class="muted center">Hali ma\'lumot yo\'q.</p>'; return; }
    overall.forEach((r, i) => {
      const li = document.createElement('li');
      li.className = 'lb-row';
      li.innerHTML = `
        <div class="lb-rank">${i + 1}</div>
        <div class="lb-name">${escapeHtml(r.firstName)}${r.username ? `<span>@${escapeHtml(r.username)}</span>` : ''}<span>${r.testsTaken} ta testda ishtirok etdi</span></div>
        <div class="lb-score">${r.totalCorrect}/${r.totalQuestions}</div>`;
      list.appendChild(li);
    });
  }

  init();
})();
