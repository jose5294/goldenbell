(function initPlayerApp() {
  const socket = io();
  const SHAPES_MCQ = ['▲', '◆', '●', '■'];
  const SHAPES_OX = ['O', 'X'];
  const SESSION_KEY = 'agb_player_session';

  const state = {
    roomCode: '',
    playerId: '',
    nickname: '',
    score: 0,
    timerInterval: null,
    currentQuestion: null,
    answered: false
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatNumber(n) {
    return Number(n || 0).toLocaleString('ko-KR');
  }

  function showView(viewId) {
    ['viewJoin', 'viewWaiting', 'viewQuestion', 'viewReveal', 'viewLeaderboard', 'viewFinal'].forEach((id) => {
      $(id).classList.add('hidden');
    });
    $(viewId).classList.remove('hidden');
  }

  function updateHeaderBadge() {
    const el = $('playerHeaderInfo');
    if (!state.nickname) {
      el.classList.add('hidden');
      return;
    }
    el.textContent = `${state.nickname} · ${formatNumber(state.score)}점`;
    el.classList.remove('hidden');
  }

  function stopTimer() {
    if (state.timerInterval) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
  }

  $('btnMobileSound').addEventListener('click', () => {
    const next = !window.GoldenBellSound.enabled;
    window.GoldenBellSound.setEnabled(next);
    $('btnMobileSound').textContent = next ? '🔊' : '🔇';
    if (next) window.GoldenBellSound.playClick();
  });

  // Pre-fill room code from URL (?room=1234)
  const params = new URLSearchParams(window.location.search);
  const urlRoom = (params.get('room') || '').trim();
  if (urlRoom) {
    $('inputRoomCode').value = urlRoom;
  }

  // Load saved session if matching room
  function loadSavedSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function saveSession() {
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        roomCode: state.roomCode,
        playerId: state.playerId,
        nickname: state.nickname
      }));
    } catch (_) {
      // ignore storage errors
    }
  }

  function clearSession() {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch (_) {
      // ignore
    }
  }

  // Join submission
  function performJoin({ roomCode, nickname, playerId }, silentError = false) {
    const errEl = $('joinError');
    errEl.classList.add('hidden');
    $('btnJoinSubmit').disabled = true;

    socket.emit('player:join', { roomCode, nickname, playerId }, (res) => {
      $('btnJoinSubmit').disabled = false;
      if (!res || res.error) {
        if (!silentError) {
          errEl.textContent = (res && res.error) || '입장에 실패했습니다.';
          errEl.classList.remove('hidden');
        }
        if (silentError) clearSession();
        return;
      }
      window.GoldenBellSound.playJoin();
      applySnapshot(res.snapshot);
    });
  }

  $('joinForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const roomCode = $('inputRoomCode').value.trim();
    const nickname = $('inputNickname').value.trim();
    const saved = loadSavedSession();
    const reuseId = saved && saved.roomCode === roomCode && saved.nickname === nickname ? saved.playerId : '';
    performJoin({ roomCode, nickname, playerId: reuseId }, false);
  });

  function renderQuestion(q) {
    state.currentQuestion = q;
    state.answered = Boolean(q.alreadyAnswered);
    showView('viewQuestion');
    window.GoldenBellSound.playQuestionStart();

    $('mQBadge').textContent = `Q${q.index + 1} / ${q.totalQuestions}`;
    $('mBonusBadge').classList.toggle('hidden', q.points < 1500);
    $('mQuestionText').textContent = q.question;

    const isOx = q.type === 'ox';
    const shapes = isOx ? SHAPES_OX : SHAPES_MCQ;
    const grid = $('mOptionsGrid');
    grid.className = `mobile-opt-grid ${isOx ? 'ox-grid' : ''}`;

    if (state.answered) {
      grid.classList.add('hidden');
      $('mSubmittedBox').classList.remove('hidden');
      const chosenText = q.selectedOption !== null && q.selectedOption !== undefined
        ? `${shapes[q.selectedOption]} ${q.options[q.selectedOption]}`
        : '제출됨';
      $('mSubmittedChoice').textContent = `내 선택: ${chosenText}`;
    } else {
      grid.classList.remove('hidden');
      $('mSubmittedBox').classList.add('hidden');
      grid.innerHTML = q.options.map((opt, idx) => `
        <button type="button" class="mobile-opt-btn ${isOx ? `ox-${idx}` : `opt-${idx}`}" data-idx="${idx}">
          <span class="m-shape">${shapes[idx]}</span>
          <span>${escapeHtml(opt)}</span>
        </button>
      `).join('');

      grid.querySelectorAll('.mobile-opt-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (state.answered) return;
          const idx = Number(btn.dataset.idx);
          state.answered = true;
          window.GoldenBellSound.playClick();
          grid.classList.add('hidden');
          $('mSubmittedBox').classList.remove('hidden');
          $('mSubmittedChoice').textContent = `내 선택: ${shapes[idx]} ${q.options[idx]}`;

          socket.emit('player:answer', {
            roomCode: state.roomCode,
            playerId: state.playerId,
            optionIndex: idx
          }, (res) => {
            if (res && res.error) {
              $('mSubmittedChoice').textContent = res.error;
            }
          });
        });
      });
    }

    // Countdown timer
    stopTimer();
    const totalMs = q.timeLimit * 1000;
    const clockOffset = Date.now() - (q.serverNow || Date.now());
    const localEndsAt = q.endsAt + clockOffset;

    const tick = () => {
      const remainMs = Math.max(0, localEndsAt - Date.now());
      const remainSec = Math.ceil(remainMs / 1000);
      const pct = Math.max(0, Math.min(100, (remainMs / totalMs) * 100));
      $('mTimerText').textContent = `⏱ ${remainSec}초`;
      $('mTimerFill').style.width = `${pct}%`;
      $('mTimerFill').classList.toggle('urgent', remainSec <= 5 && remainSec > 0);
      if (remainMs <= 0) {
        stopTimer();
      }
    };
    tick();
    state.timerInterval = setInterval(tick, 120);
  }

  function renderReveal(data) {
    stopTimer();
    showView('viewReveal');
    state.score = data.totalScore;
    updateHeaderBadge();

    const banner = $('mFeedbackBanner');
    banner.className = `feedback-banner ${data.isCorrect ? 'correct' : 'wrong'}`;

    if (data.isCorrect) {
      window.GoldenBellSound.playReveal(true);
      $('mFeedbackIcon').textContent = '🎉';
      $('mFeedbackTitle').textContent = '정답입니다!';
      $('mFeedbackPoints').textContent = `+${formatNumber(data.earnedPoints)}점`;
      if (data.breakdown) {
        const parts = [
          `기본 ${data.breakdown.basePoints}`,
          `스피드 +${data.breakdown.speedBonus}`
        ];
        if (data.breakdown.streakBonus > 0) parts.push(`연속 +${data.breakdown.streakBonus}`);
        $('mFeedbackBreakdown').textContent = `${parts.join(' · ')} (${data.breakdown.responseSec}초)`;
      } else {
        $('mFeedbackBreakdown').textContent = '';
      }
    } else {
      window.GoldenBellSound.playReveal(false);
      $('mFeedbackIcon').textContent = data.selectedOption === null ? '⏰' : '💪';
      $('mFeedbackTitle').textContent = data.selectedOption === null ? '시간 초과!' : '아쉬워요!';
      $('mFeedbackPoints').textContent = '+0점';
      $('mFeedbackBreakdown').textContent = '다음 문제에서 바로 역전할 수 있어요!';
    }

    const streakEl = $('mFeedbackStreak');
    if (data.streak >= 2) {
      streakEl.textContent = `🔥 ${data.streak}연속 정답 중!`;
      streakEl.classList.remove('hidden');
    } else {
      streakEl.classList.add('hidden');
    }

    $('mCorrectAnswerText').textContent = data.correctOptionText || '';
    const expEl = $('mRevealExplanation');
    if (data.explanation) {
      expEl.textContent = `💡 ${data.explanation}`;
      expEl.classList.remove('hidden');
    } else {
      expEl.classList.add('hidden');
    }

    $('mCurrentRank').textContent = `${data.rank}위 / ${data.totalPlayers}명`;
    $('mTotalScore').textContent = `${formatNumber(data.totalScore)}점`;
  }

  function renderTop3Preview(containerId, top3) {
    const medals = ['🥇', '🥈', '🥉'];
    $(containerId).innerHTML = (top3 || []).map((t, idx) => `
      <div class="mobile-top3-row">
        <strong>${medals[idx] || `${t.rank}위`} ${escapeHtml(t.nickname)}</strong>
        <span class="tabular" style="color:var(--gold-text); font-weight:800;">${formatNumber(t.score)}점</span>
      </div>
    `).join('');
  }

  function renderLeaderboard(data) {
    stopTimer();
    showView('viewLeaderboard');
    state.score = data.score;
    updateHeaderBadge();
    $('mLbRank').textContent = `현재 ${data.rank}위 / ${data.totalPlayers}명`;
    $('mLbScore').textContent = `${formatNumber(data.score)}점`;
    renderTop3Preview('mLbTop3', data.top3);
  }

  function renderFinal(data) {
    stopTimer();
    showView('viewFinal');
    state.score = data.score;
    updateHeaderBadge();

    const medal = data.rank === 1 ? '👑' : data.rank === 2 ? '🥈' : data.rank === 3 ? '🥉' : '🎖️';
    $('mFinalMedal').textContent = medal;
    $('mFinalRankText').textContent = `최종 ${data.rank}위 / ${data.totalPlayers}명`;
    $('mFinalScore').textContent = `${formatNumber(data.score)}점`;
    $('mFinalCorrect').textContent = `${data.correctCount} / ${data.totalQuestions}`;
    $('mFinalSpeed').textContent = `${data.avgResponseSec}초`;
    $('mFinalStreak').textContent = `🔥 ${data.maxStreak}`;
    renderTop3Preview('mFinalTop3', data.podium);

    if (data.rank <= 3) {
      window.GoldenBellSound.playFanfare();
      window.launchGoldenConfetti(4200);
    } else {
      window.GoldenBellSound.playReveal(true);
    }
  }

  function applySnapshot(snapshot) {
    state.roomCode = snapshot.roomCode;
    state.playerId = snapshot.player.id;
    state.nickname = snapshot.player.nickname;
    state.score = snapshot.player.score || 0;
    saveSession();
    updateHeaderBadge();

    $('waitingName').textContent = `${state.nickname}님, 입장 완료!`;
    $('waitingQuizTitle').textContent = snapshot.quizTitle || '도전 아산 골든벨';

    if (snapshot.phase === 'lobby') {
      showView('viewWaiting');
    } else if (snapshot.phase === 'question' && snapshot.question) {
      renderQuestion(snapshot.question);
    } else if (snapshot.phase === 'reveal' && snapshot.reveal) {
      renderReveal(snapshot.reveal);
    } else if (snapshot.phase === 'leaderboard') {
      renderLeaderboard(snapshot.leaderboard || {
        rank: snapshot.player.rank,
        totalPlayers: snapshot.player.totalPlayers,
        score: snapshot.player.score,
        top3: []
      });
    } else if (snapshot.phase === 'final' && snapshot.final) {
      renderFinal(snapshot.final);
    }
  }

  $('btnPlayAgain').addEventListener('click', () => {
    clearSession();
    state.roomCode = '';
    state.playerId = '';
    state.nickname = '';
    state.score = 0;
    updateHeaderBadge();
    showView('viewJoin');
  });

  // Socket events
  socket.on('game:question', (q) => {
    renderQuestion(q);
  });

  socket.on('player:reveal', (data) => {
    renderReveal(data);
  });

  socket.on('player:leaderboard', (data) => {
    renderLeaderboard(data);
  });

  socket.on('player:final', (data) => {
    renderFinal(data);
  });

  socket.on('player:kicked', ({ message }) => {
    stopTimer();
    clearSession();
    alert(message || '방에서 퇴장되었습니다.');
    showView('viewJoin');
  });

  socket.on('room:closed', ({ message }) => {
    stopTimer();
    clearSession();
    alert(message || '퀴즈 방이 종료되었습니다.');
    showView('viewJoin');
  });

  // Auto-reconnect on refresh / mobile network drop
  socket.on('connect', () => {
    const saved = loadSavedSession();
    if (!saved || !saved.roomCode || !saved.playerId) return;
    if (urlRoom && urlRoom !== saved.roomCode) return;
    performJoin(saved, true);
  });
})();
