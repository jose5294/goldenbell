(function initHostApp() {
  const socket = io();
  const SHAPES_MCQ = ['▲', '◆', '●', '■'];
  const SHAPES_OX = ['O', 'X'];
  const BAR_COLORS_MCQ = [
    'linear-gradient(180deg, #f04664, #c81e3b)',
    'linear-gradient(180deg, #3b82f6, #1d4ed8)',
    'linear-gradient(180deg, #f59e0b, #c26706)',
    'linear-gradient(180deg, #10b981, #047857)'
  ];
  const BAR_COLORS_OX = [
    'linear-gradient(180deg, #2b8aff, #1354c7)',
    'linear-gradient(180deg, #f24867, #c21d3b)'
  ];

  const DRIVE_URL_KEY = 'agb_google_drive_script_url';

  const state = {
    quizzes: [],
    selectedQuizId: null,
    draftQuiz: null,
    dirty: false,
    driveUrl: localStorage.getItem(DRIVE_URL_KEY) || '',
    serverDriveConfigured: false,
    driveConnected: false,
    driveFolderName: '도전 아산 골든벨',
    driveFolderUrl: '',
    scriptTemplate: '',
    room: null, // { code, hostToken, phase, quiz, maxPlayers, ... }
    maxPlayers: 120,
    playerCount: 0,
    customOrigin: '',
    networkInfo: null,
    timerInterval: null,
    lastSecondBeeped: null
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  let toastTimer = null;
  function showToast(msg) {
    let el = document.querySelector('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
  }

  function formatNumber(n) {
    return Number(n || 0).toLocaleString('ko-KR');
  }

  function rankMedal(rank) {
    if (rank === 1) return '🥇';
    if (rank === 2) return '🥈';
    if (rank === 3) return '🥉';
    return `${rank}위`;
  }

  // ==================== TOPBAR CONTROLS ====================
  $('btnSoundToggle').addEventListener('click', () => {
    const next = !window.GoldenBellSound.enabled;
    window.GoldenBellSound.setEnabled(next);
    $('btnSoundToggle').textContent = next ? '🔊 효과음 켜짐' : '🔇 효과음 꺼짐';
    if (next) window.GoldenBellSound.playClick();
  });

  $('btnFullscreen').addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  });

  // ==================== GOOGLE DRIVE SYNC & STUDIO ====================
  function hasDriveConfigured() {
    return Boolean(state.driveUrl || state.serverDriveConfigured);
  }

  function getDriveHeaders(extra = {}) {
    const headers = { ...extra };
    if (state.driveUrl) {
      headers['X-Drive-Url'] = state.driveUrl;
    }
    return headers;
  }

  function renderDriveStatus() {
    const card = $('driveStatusCard');
    const title = $('driveStatusTitle');
    const desc = $('driveStatusDesc');
    const actions = $('driveStatusActions');
    const saveResultsBtn = $('btnSaveResultsDrive');

    if (state.driveConnected) {
      card.className = 'drive-status-card connected';
      title.textContent = '☁️ 구글 드라이브 연결됨';
      desc.textContent = `폴더: ${state.driveFolderName || '도전 아산 골든벨'} (로컬·드라이브 병합 표시)`;
      actions.innerHTML = state.driveFolderUrl
        ? `<a href="${escapeHtml(state.driveFolderUrl)}" target="_blank" rel="noopener" class="btn btn-teal btn-sm" style="width:100%;">📂 내 드라이브 폴더 열기 ↗</a>`
        : '';
      if (saveResultsBtn) saveResultsBtn.classList.remove('hidden');
    } else {
      card.className = 'drive-status-card disconnected';
      title.textContent = '☁️ 구글 드라이브 미연결';
      desc.textContent = '로컬 저장은 바로 가능하며, 구글 드라이브 연결 시 클라우드에도 저장할 수 있습니다.';
      actions.innerHTML = '<button id="btnOpenDriveSetup" class="btn btn-gold btn-sm" type="button" style="width:100%;">🔗 구글 드라이브 연결하기 (1분)</button>';
      const openBtn = $('btnOpenDriveSetup');
      if (openBtn) openBtn.addEventListener('click', openDriveModal);
      if (saveResultsBtn) saveResultsBtn.classList.add('hidden');
    }
  }

  function openDriveModal() {
    $('inputDriveUrl').value = state.driveUrl || '';
    $('driveServerNotice').classList.toggle('hidden', !state.serverDriveConfigured);
    $('btnDisconnectDrive').classList.toggle('hidden', !state.driveUrl);
    $('driveTestMsg').classList.add('hidden');
    $('driveModal').classList.remove('hidden');
  }

  function closeDriveModal() {
    $('driveModal').classList.add('hidden');
  }

  $('btnDriveSettings').addEventListener('click', openDriveModal);
  $('btnOpenDriveSetup').addEventListener('click', openDriveModal);
  $('btnCloseDriveModal').addEventListener('click', closeDriveModal);
  $('btnCloseDriveModalX').addEventListener('click', closeDriveModal);
  $('driveModal').addEventListener('click', (e) => {
    if (e.target === $('driveModal')) closeDriveModal();
  });

  $('btnCopyGasCode').addEventListener('click', async () => {
    if (!state.scriptTemplate) {
      showToast('스크립트 코드를 불러오는 중입니다.');
      return;
    }
    try {
      await navigator.clipboard.writeText(state.scriptTemplate);
      showToast('📋 Google Apps Script 코드를 복사했습니다! script.google.com에 붙여넣으세요.');
    } catch (_) {
      showToast('자동 복사에 실패했습니다. 아래 "코드 미리보기"를 열어 복사해주세요.');
    }
  });

  $('btnTestSaveDrive').addEventListener('click', async () => {
    const url = $('inputDriveUrl').value.trim();
    const msgEl = $('driveTestMsg');
    msgEl.classList.remove('hidden');
    msgEl.style.color = '#1d4ed8';
    msgEl.textContent = '⏳ 구글 드라이브 연결을 확인하는 중...';
    $('btnTestSaveDrive').disabled = true;

    try {
      const res = await fetch('/api/drive/test', {
        method: 'POST',
        headers: getDriveHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ url })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || '연결에 실패했습니다.');
      }

      if (url) {
        state.driveUrl = url;
        localStorage.setItem(DRIVE_URL_KEY, url);
      }
      state.driveConnected = true;
      state.driveFolderName = data.folderName || '도전 아산 골든벨';
      state.driveFolderUrl = data.folderUrl || '';

      msgEl.style.color = '#047857';
      msgEl.textContent = `✅ 연결 성공! 구글 드라이브 "${state.driveFolderName}" 폴더와 연동되었습니다.`;
      await loadQuizzesFromServer();
      showToast('☁️ 구글 드라이브 연결이 완료되었습니다!');
      setTimeout(closeDriveModal, 900);
    } catch (err) {
      msgEl.style.color = '#c81e3b';
      msgEl.textContent = `❌ ${err.message}`;
    } finally {
      $('btnTestSaveDrive').disabled = false;
    }
  });

  $('btnDisconnectDrive').addEventListener('click', async () => {
    if (!confirm('브라우저에 저장된 구글 드라이브 연결 주소를 해제할까요? (구글 드라이브의 파일은 삭제되지 않습니다)')) return;
    state.driveUrl = '';
    localStorage.removeItem(DRIVE_URL_KEY);
    state.driveConnected = false;
    state.driveFolderUrl = '';
    closeDriveModal();
    await loadQuizzesFromServer();
    showToast('구글 드라이브 연결을 해제했습니다.');
  });

  async function initDriveConfig() {
    try {
      const res = await fetch('/api/drive/config');
      const data = await res.json();
      state.serverDriveConfigured = Boolean(data.serverConfigured);
      state.scriptTemplate = data.scriptTemplate || '';
      $('gasCodePreview').textContent = state.scriptTemplate || '코드를 불러올 수 없습니다.';
    } catch (_) {
      // ignore
    }
    await loadQuizzesFromServer();
  }

  async function loadQuizzesFromServer() {
    const listEl = $('quizList');
    if (hasDriveConfigured()) {
      listEl.innerHTML = '<div style="padding:18px; text-align:center; color:var(--text-muted); font-size:0.86rem;">☁️ 구글 드라이브에서 불러오는 중...</div>';
    }
    try {
      const res = await fetch('/api/quizzes', {
        headers: getDriveHeaders()
      });
      const data = await res.json();
      state.driveConnected = Boolean(data.connected);
      if (data.folderName) state.driveFolderName = data.folderName;
      if (data.folderUrl) state.driveFolderUrl = data.folderUrl;
      state.quizzes = Array.isArray(data.quizzes) ? data.quizzes : [];
      if (data.driveError) {
        showToast(`구글 드라이브 연결 오류 (로컬 목록만 표시): ${data.driveError}`);
      }
    } catch (err) {
      state.driveConnected = false;
      state.quizzes = [];
      showToast('퀴즈 목록을 불러오지 못했습니다.');
    }

    renderDriveStatus();

    if (!state.quizzes.length) {
      if (!state.draftQuiz || !state.dirty) {
        createNewDraftQuiz();
      } else {
        renderQuizList();
      }
    } else if (!state.selectedQuizId || !state.quizzes.find((q) => q.id === state.selectedQuizId)) {
      selectQuiz(state.quizzes[0].id);
    } else {
      renderQuizList();
    }
  }

  $('btnRefreshDrive').addEventListener('click', async () => {
    await loadQuizzesFromServer();
    showToast('🔄 퀴즈 목록을 새로고침했습니다.');
  });

  function createNewDraftQuiz() {
    const id = `quiz-${Date.now().toString(36)}`;
    state.selectedQuizId = id;
    state.draftQuiz = {
      id,
      title: '',
      description: '',
      questions: [
        {
          id: `q-${Date.now()}`,
          type: 'mcq',
          question: '',
          options: ['', '', '', ''],
          correctIndex: 0,
          timeLimit: 15,
          points: 1000,
          explanation: ''
        }
      ]
    };
    state.dirty = true;
    renderQuizList();
    renderEditor();
  }

  function selectQuiz(id) {
    const found = state.quizzes.find((q) => q.id === id);
    if (!found) return;
    state.selectedQuizId = found.id;
    state.draftQuiz = JSON.parse(JSON.stringify(found));
    state.dirty = false;
    renderQuizList();
    renderEditor();
  }

  function storageBadgeHtml(storageType) {
    if (storageType === 'both') {
      return '<span class="badge badge-teal" style="padding:2px 8px; font-size:0.72rem;">💻+☁️ 모두 저장</span>';
    }
    if (storageType === 'drive') {
      return '<span class="badge badge-gold" style="padding:2px 8px; font-size:0.72rem;">☁️ 드라이브</span>';
    }
    return '<span class="badge badge-neutral" style="padding:2px 8px; font-size:0.72rem;">💻 로컬</span>';
  }

  function renderQuizList() {
    const container = $('quizList');
    container.innerHTML = '';
    if (!state.quizzes.length) {
      container.innerHTML = `
        <div style="padding:18px 14px; text-align:center; border-radius:12px; background:#f6fafc; border:1px dashed #c8dce7; color:var(--text-muted); font-size:0.86rem; line-height:1.55;">
          저장된 퀴즈가 없습니다.<br />
          문제를 작성해 <strong>💾 로컬 저장</strong> 또는<br />
          <strong>☁️ 구글 드라이브 저장</strong>을 눌러보세요.
        </div>
      `;
      return;
    }
    for (const q of state.quizzes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `quiz-item ${q.id === state.selectedQuizId ? 'active' : ''}`;
      btn.innerHTML = `
        <div class="quiz-item-title">${escapeHtml(q.title)}</div>
        <div class="quiz-item-meta" style="display:flex; align-items:center; justify-content:space-between; gap:6px; margin-top:6px;">
          <span>${q.questions.length}문항</span>
          ${storageBadgeHtml(q.storage)}
        </div>
      `;
      btn.addEventListener('click', () => selectQuiz(q.id));
      container.appendChild(btn);
    }
  }

  function renderEditor() {
    const quiz = state.draftQuiz;
    if (!quiz) return;
    $('quizTitleInput').value = quiz.title || '';
    $('quizDescInput').value = quiz.description || '';
    $('questionCountBadge').textContent = `총 ${quiz.questions.length}문항`;

    const wrap = $('questionCards');
    wrap.innerHTML = '';

    quiz.questions.forEach((q, idx) => {
      const isOx = q.type === 'ox';
      const shapes = isOx ? SHAPES_OX : SHAPES_MCQ;
      const card = document.createElement('div');
      card.className = 'card q-card';

      const optionsHtml = q.options.map((opt, optIdx) => {
        const isCorrect = q.correctIndex === optIdx;
        const shapeClass = isOx ? `shape-ox-${optIdx}` : `shape-${optIdx}`;
        return `
          <div class="q-opt-row ${isCorrect ? 'is-correct' : ''}">
            <div class="opt-shape-dot ${shapeClass}">${shapes[optIdx]}</div>
            <input
              class="input q-opt-input"
              type="text"
              data-qidx="${idx}"
              data-optidx="${optIdx}"
              value="${escapeHtml(opt)}"
              placeholder="${isOx ? (optIdx === 0 ? 'O (그렇다)' : 'X (아니다)') : `보기 ${optIdx + 1} 입력`}"
            />
            <label class="q-opt-radio">
              <input type="radio" name="correct-${idx}" data-qidx="${idx}" value="${optIdx}" ${isCorrect ? 'checked' : ''} />
              정답
            </label>
          </div>
        `;
      }).join('');

      card.innerHTML = `
        <div class="q-card-head">
          <div class="q-num">
            <span>Q${idx + 1}</span>
            <span class="badge ${isOx ? 'badge-gold' : 'badge-teal'}">${isOx ? 'O / X' : '4지선다'}</span>
            ${q.points >= 2000 ? '<span class="badge badge-gold">★ 2배 보너스</span>' : ''}
          </div>
          <div class="q-controls">
            <select class="select q-type-sel" data-qidx="${idx}">
              <option value="mcq" ${!isOx ? 'selected' : ''}>객관식 (4지선다)</option>
              <option value="ox" ${isOx ? 'selected' : ''}>O / X 퀴즈</option>
            </select>
            <select class="select q-time-sel" data-qidx="${idx}">
              ${[10, 15, 20, 30, 45, 60].map((sec) => `<option value="${sec}" ${Number(q.timeLimit) === sec ? 'selected' : ''}>⏱ ${sec}초</option>`).join('')}
            </select>
            <select class="select q-points-sel" data-qidx="${idx}">
              <option value="1000" ${q.points < 1500 ? 'selected' : ''}>기본 1,000점</option>
              <option value="2000" ${q.points >= 1500 ? 'selected' : ''}>★ 보너스 2,000점</option>
            </select>
            <button type="button" class="btn btn-ghost btn-sm q-up-btn" data-qidx="${idx}" ${idx === 0 ? 'disabled' : ''}>▲</button>
            <button type="button" class="btn btn-ghost btn-sm q-down-btn" data-qidx="${idx}" ${idx === quiz.questions.length - 1 ? 'disabled' : ''}>▼</button>
            <button type="button" class="btn btn-danger btn-sm q-del-btn" data-qidx="${idx}">삭제</button>
          </div>
        </div>

        <textarea
          class="textarea q-text-input"
          rows="2"
          data-qidx="${idx}"
          placeholder="문제를 입력하세요 (예: 우리 병원에서 가장 인기 있는 식단 메뉴는?)"
        >${escapeHtml(q.question)}</textarea>

        <div class="q-options-grid">${optionsHtml}</div>

        <input
          class="input q-exp-input"
          type="text"
          data-qidx="${idx}"
          value="${escapeHtml(q.explanation || '')}"
          placeholder="💡 정답 공개 시 화면에 보여줄 한 줄 해설 (선택 입력)"
        />
      `;

      wrap.appendChild(card);
    });

    bindQuestionCardEvents();
  }

  function bindQuestionCardEvents() {
    document.querySelectorAll('.q-text-input').forEach((el) => {
      el.addEventListener('input', (e) => {
        const idx = Number(e.target.dataset.qidx);
        state.draftQuiz.questions[idx].question = e.target.value;
        state.dirty = true;
      });
    });

    document.querySelectorAll('.q-exp-input').forEach((el) => {
      el.addEventListener('input', (e) => {
        const idx = Number(e.target.dataset.qidx);
        state.draftQuiz.questions[idx].explanation = e.target.value;
        state.dirty = true;
      });
    });

    document.querySelectorAll('.q-opt-input').forEach((el) => {
      el.addEventListener('input', (e) => {
        const idx = Number(e.target.dataset.qidx);
        const optIdx = Number(e.target.dataset.optidx);
        state.draftQuiz.questions[idx].options[optIdx] = e.target.value;
        state.dirty = true;
      });
    });

    document.querySelectorAll('input[type="radio"][data-qidx]').forEach((el) => {
      el.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.qidx);
        state.draftQuiz.questions[idx].correctIndex = Number(e.target.value);
        state.dirty = true;
        renderEditor();
      });
    });

    document.querySelectorAll('.q-type-sel').forEach((el) => {
      el.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.qidx);
        const q = state.draftQuiz.questions[idx];
        q.type = e.target.value;
        if (q.type === 'ox') {
          q.options = ['O (그렇다)', 'X (아니다)'];
          q.correctIndex = q.correctIndex === 1 ? 1 : 0;
        } else {
          q.options = [
            q.options[0] || '',
            q.options[1] || '',
            q.options[2] || '',
            q.options[3] || ''
          ];
        }
        state.dirty = true;
        renderEditor();
      });
    });

    document.querySelectorAll('.q-time-sel').forEach((el) => {
      el.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.qidx);
        state.draftQuiz.questions[idx].timeLimit = Number(e.target.value);
        state.dirty = true;
      });
    });

    document.querySelectorAll('.q-points-sel').forEach((el) => {
      el.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.qidx);
        state.draftQuiz.questions[idx].points = Number(e.target.value);
        state.dirty = true;
        renderEditor();
      });
    });

    document.querySelectorAll('.q-up-btn').forEach((el) => {
      el.addEventListener('click', (e) => {
        const idx = Number(e.target.dataset.qidx);
        if (idx <= 0) return;
        const arr = state.draftQuiz.questions;
        [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
        state.dirty = true;
        renderEditor();
      });
    });

    document.querySelectorAll('.q-down-btn').forEach((el) => {
      el.addEventListener('click', (e) => {
        const idx = Number(e.target.dataset.qidx);
        const arr = state.draftQuiz.questions;
        if (idx >= arr.length - 1) return;
        [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]];
        state.dirty = true;
        renderEditor();
      });
    });

    document.querySelectorAll('.q-del-btn').forEach((el) => {
      el.addEventListener('click', (e) => {
        const idx = Number(e.target.dataset.qidx);
        if (state.draftQuiz.questions.length <= 1) {
          showToast('최소 1개의 문제가 있어야 합니다.');
          return;
        }
        state.draftQuiz.questions.splice(idx, 1);
        state.dirty = true;
        renderEditor();
      });
    });
  }

  $('quizTitleInput').addEventListener('input', (e) => {
    if (!state.draftQuiz) return;
    state.draftQuiz.title = e.target.value;
    state.dirty = true;
  });

  $('quizDescInput').addEventListener('input', (e) => {
    if (!state.draftQuiz) return;
    state.draftQuiz.description = e.target.value;
    state.dirty = true;
  });

  $('btnNewQuiz').addEventListener('click', createNewDraftQuiz);

  $('btnAddMcq').addEventListener('click', () => {
    state.draftQuiz.questions.push({
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'mcq',
      question: '',
      options: ['', '', '', ''],
      correctIndex: 0,
      timeLimit: 15,
      points: 1000,
      explanation: ''
    });
    state.dirty = true;
    renderEditor();
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  });

  $('btnAddOx').addEventListener('click', () => {
    state.draftQuiz.questions.push({
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'ox',
      question: '',
      options: ['O (그렇다)', 'X (아니다)'],
      correctIndex: 0,
      timeLimit: 15,
      points: 1000,
      explanation: ''
    });
    state.dirty = true;
    renderEditor();
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  });

  function getValidatedDraftQuiz() {
    if (!state.draftQuiz) return null;
    const valid = state.draftQuiz.questions.filter((q) => String(q.question || '').trim().length > 0);
    if (!valid.length) {
      showToast('내용이 입력된 문제가 최소 1개 이상 필요합니다.');
      return null;
    }
    return {
      ...state.draftQuiz,
      title: String(state.draftQuiz.title || '').trim() || '도전 아산 골든벨 퀴즈',
      questions: valid
    };
  }

  async function saveCurrentQuiz(target = 'local', silent = false) {
    const payload = getValidatedDraftQuiz();
    if (!payload) return null;

    if (target === 'drive' && !hasDriveConfigured()) {
      if (!silent) {
        showToast('먼저 구글 드라이브를 연결해주세요!');
        openDriveModal();
      }
      return null;
    }

    const activeBtn = target === 'drive' ? $('btnSaveDrive') : $('btnSaveLocal');
    const prevText = activeBtn.textContent;
    $('btnSaveLocal').disabled = true;
    $('btnSaveDrive').disabled = true;
    activeBtn.textContent = target === 'drive' ? '⏳ 드라이브 저장 중...' : '⏳ 로컬 저장 중...';

    try {
      const res = await fetch('/api/quizzes', {
        method: 'POST',
        headers: getDriveHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ ...payload, target })
      });
      const data = await res.json();
      if (!res.ok || !data.quiz) {
        if (data.needDriveSetup && !silent) openDriveModal();
        showToast(data.error || '저장 실패');
        return null;
      }
      state.draftQuiz = JSON.parse(JSON.stringify(data.quiz));
      state.selectedQuizId = data.quiz.id;
      state.dirty = false;
      await loadQuizzesFromServer();
      renderEditor();
      if (!silent) {
        if (data.savedLocal && data.savedDrive) {
          showToast('💻 로컬 + ☁️ 구글 드라이브에 모두 저장되었습니다!');
        } else if (data.savedDrive) {
          showToast('☁️ 구글 드라이브에 저장되었습니다!');
        } else {
          showToast('💾 로컬 디스크에 저장되었습니다!');
        }
      }
      return data.quiz;
    } catch (err) {
      showToast('저장 중 통신 오류가 발생했습니다.');
      return null;
    } finally {
      $('btnSaveLocal').disabled = false;
      $('btnSaveDrive').disabled = false;
      activeBtn.textContent = prevText;
    }
  }

  $('btnSaveLocal').addEventListener('click', () => saveCurrentQuiz('local', false));
  $('btnSaveDrive').addEventListener('click', () => saveCurrentQuiz('drive', false));

  $('btnDeleteQuiz').addEventListener('click', async () => {
    if (!state.draftQuiz) return;
    const savedEntry = state.quizzes.find((q) => q.id === state.draftQuiz.id);
    const label = state.draftQuiz.title || '작성 중인 퀴즈';
    const confirmMsg = savedEntry
      ? `"${label}" 퀴즈 세트를 삭제할까요? (로컬 및 연결된 구글 드라이브에서 함께 삭제됩니다)`
      : '작성 중인 내용을 초기화할까요?';
    if (!confirm(confirmMsg)) return;
    if (savedEntry) {
      const res = await fetch(`/api/quizzes/${encodeURIComponent(state.draftQuiz.id)}`, {
        method: 'DELETE',
        headers: getDriveHeaders()
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || '삭제 실패');
        return;
      }
    }
    state.selectedQuizId = null;
    state.dirty = false;
    await loadQuizzesFromServer();
    showToast(savedEntry ? '퀴즈 세트를 삭제했습니다.' : '작성 내용을 초기화했습니다.');
  });

  // CSV Upload / Export
  $('btnUploadCsv').addEventListener('click', () => $('inputCsvFile').click());
  $('inputCsvFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const res = await fetch('/api/quizzes/parse-csv', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csv: text })
    });
    const data = await res.json();
    if (!res.ok || !data.questions) {
      showToast(data.error || 'CSV 파싱에 실패했습니다.');
      return;
    }
    const replace = confirm(
      `CSV에서 ${data.questions.length}개의 문제를 읽었습니다.\n[확인] 현재 문제 목록을 교체\n[취소] 기존 문제 뒤에 이어붙이기`
    );
    if (replace) {
      state.draftQuiz.questions = data.questions;
    } else {
      state.draftQuiz.questions = state.draftQuiz.questions.concat(data.questions);
    }
    state.dirty = true;
    renderEditor();
    showToast(`📊 ${data.questions.length}문항을 불러왔습니다! '변경사항 저장'을 눌러주세요.`);
  });

  $('btnExportQuizCsv').addEventListener('click', async () => {
    const payload = getValidatedDraftQuiz();
    if (!payload) return;
    const res = await fetch('/api/quizzes/export-csv', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      showToast('CSV 내보내기에 실패했습니다.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${payload.title.replace(/[\\/:*?"<>|]/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // Manual JSON Export / Import
  $('btnExportJson').addEventListener('click', () => {
    const dataToExport = state.quizzes.length ? state.quizzes : (state.draftQuiz ? [state.draftQuiz] : []);
    const blob = new Blob([JSON.stringify(dataToExport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `asan-goldenbell-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('⬇ JSON 파일을 내보냈습니다.');
  });

  $('btnImportJson').addEventListener('click', () => $('inputJsonFile').click());
  $('inputJsonFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const list = (Array.isArray(parsed) ? parsed : [parsed]).filter((item) => item && Array.isArray(item.questions));
      if (!list.length) {
        showToast('불러올 수 있는 퀴즈가 없습니다.');
        return;
      }
      for (const item of list) {
        await fetch('/api/quizzes', {
          method: 'POST',
          headers: getDriveHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ ...item, target: state.driveConnected ? 'both' : 'local' })
        });
      }
      await loadQuizzesFromServer();
      showToast(
        state.driveConnected
          ? `💻+☁️ ${list.length}개의 퀴즈를 로컬 및 구글 드라이브에 불러왔습니다!`
          : `💾 ${list.length}개의 퀴즈를 로컬에 불러왔습니다!`
      );
    } catch (err) {
      showToast('올바른 JSON 파일이 아닙니다.');
    }
  });

  // ==================== LIVE ROOM FLOW ====================
  async function loadNetworkInfo() {
    try {
      const res = await fetch('/api/network-info');
      state.networkInfo = await res.json();
      renderLanHints();
    } catch (_) {
      state.networkInfo = null;
    }
  }

  function getEffectiveOrigin() {
    if (state.customOrigin) return state.customOrigin.replace(/\/+$/, '');
    const current = window.location.origin;
    // If host opened via localhost and LAN IP exists, suggest LAN IP for Wi-Fi QR scanning
    if ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
        state.networkInfo && state.networkInfo.localIps && state.networkInfo.localIps.length > 0) {
      return `http://${state.networkInfo.localIps[0].address}:${state.networkInfo.port}`;
    }
    return current;
  }

  function renderLanHints() {
    const box = $('lanIpHints');
    if (!box || !state.networkInfo) return;
    const ips = state.networkInfo.localIps || [];
    if (!ips.length) {
      box.textContent = '온라인 배포 주소가 자동 적용됩니다.';
      return;
    }
    box.innerHTML = '감지된 로컬 IP: ' + ips.map((ip) =>
      `<button type="button" class="btn btn-ghost btn-sm lan-pick-btn" data-origin="http://${ip.address}:${state.networkInfo.port}" style="margin:2px; padding:3px 8px; font-size:0.75rem;">http://${ip.address}:${state.networkInfo.port}</button>`
    ).join('');
    box.querySelectorAll('.lan-pick-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.customOrigin = btn.dataset.origin;
        $('customOriginInput').value = state.customOrigin;
        updateLobbyQr();
      });
    });
  }

  async function updateLobbyQr() {
    if (!state.room) return;
    const origin = getEffectiveOrigin();
    const joinUrl = `${origin}/join/${state.room.code}`;
    $('lobbyJoinUrl').textContent = joinUrl;
    $('customOriginInput').value = origin;
    $('modalPinCode').textContent = state.room.code;
    $('modalJoinUrl').textContent = joinUrl;
    try {
      const res = await fetch(`/api/qr?url=${encodeURIComponent(joinUrl)}`);
      if (res.ok) {
        const svg = await res.text();
        $('qrFrame').innerHTML = svg;
        $('modalQrFrame').innerHTML = svg;
      }
    } catch (_) {
      $('qrFrame').textContent = joinUrl;
      $('modalQrFrame').textContent = joinUrl;
    }
  }

  function updateParticipantCounters(count) {
    state.playerCount = Number(count || 0);
    const maxP = state.maxPlayers || 120;
    $('lobbyPlayerCount').textContent = state.playerCount;
    $('lobbyMaxPlayers').textContent = maxP;
    $('livePlayerCountTop').textContent = state.playerCount;
    $('liveMaxPlayersTop').textContent = maxP;
    $('modalPlayerCount').textContent = state.playerCount;
    $('modalMaxPlayers').textContent = maxP;
    $('totalNum').textContent = state.playerCount;
  }

  function openQrModal() {
    if (!state.room) return;
    updateLobbyQr();
    $('qrModal').classList.remove('hidden');
  }

  function closeQrModal() {
    $('qrModal').classList.add('hidden');
  }

  $('btnOpenQrModal').addEventListener('click', openQrModal);
  $('btnCloseQrModal').addEventListener('click', closeQrModal);
  $('btnCloseQrModalX').addEventListener('click', closeQrModal);
  $('qrModal').addEventListener('click', (e) => {
    if (e.target === $('qrModal')) closeQrModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('qrModal').classList.contains('hidden')) closeQrModal();
      if (!$('driveModal').classList.contains('hidden')) closeDriveModal();
    }
  });

  $('btnApplyOrigin').addEventListener('click', () => {
    const val = $('customOriginInput').value.trim();
    if (!val) return;
    state.customOrigin = val;
    updateLobbyQr();
    showToast('QR 접속 주소를 업데이트했습니다.');
  });

  $('btnResetOrigin').addEventListener('click', () => {
    state.customOrigin = '';
    updateLobbyQr();
    showToast('기본 접속 주소로 복원했습니다.');
  });

  function switchToStage(phase) {
    $('studioView').classList.add('hidden');
    $('stageView').classList.remove('hidden');
    $('liveRoomBadge').classList.remove('hidden');
    $('livePlayersBadge').classList.remove('hidden');
    $('btnOpenQrModal').classList.remove('hidden');
    $('btnTopHome').classList.remove('hidden');
    $('liveRoomCodeTop').textContent = state.room ? state.room.code : '-';

    ['phaseLobby', 'phaseQuestion', 'phaseReveal', 'phaseLeaderboard', 'phaseFinal'].forEach((id) => {
      $(id).classList.add('hidden');
    });

    if (phase === 'lobby') $('phaseLobby').classList.remove('hidden');
    if (phase === 'question') $('phaseQuestion').classList.remove('hidden');
    if (phase === 'reveal') $('phaseReveal').classList.remove('hidden');
    if (phase === 'leaderboard') $('phaseLeaderboard').classList.remove('hidden');
    if (phase === 'final') $('phaseFinal').classList.remove('hidden');
  }

  function switchToStudio() {
    stopQuestionTimer();
    closeQrModal();
    $('stageView').classList.add('hidden');
    $('studioView').classList.remove('hidden');
    $('liveRoomBadge').classList.add('hidden');
    $('livePlayersBadge').classList.add('hidden');
    $('btnOpenQrModal').classList.add('hidden');
    $('btnTopHome').classList.add('hidden');
    sessionStorage.removeItem('agb_host_session');
    state.room = null;
  }

  function renderLobbyPlayers(players) {
    updateParticipantCounters(players.length);
    const container = $('lobbyPlayerChips');
    if (!players.length) {
      container.innerHTML = `
        <div class="empty-lobby-hint">
          아직 입장한 참가자가 없습니다.<br />
          왼쪽 <strong>QR 코드</strong>를 스캔하거나 입장 코드를 입력해 참여하세요!<br />
          <small style="opacity:0.75;">(혼자 미리 리허설해보려면 아래 '테스트용 가상 참가자 추가' 버튼을 눌러보세요)</small>
        </div>
      `;
      return;
    }
    container.innerHTML = players.map((p) => `
      <span class="player-chip ${p.connected ? '' : 'offline'}">
        <span>${p.isBot ? '🤖' : '👤'} ${escapeHtml(p.nickname)}</span>
        <button type="button" class="kick-btn" data-pid="${escapeHtml(p.id)}" title="내보내기">×</button>
      </span>
    `).join('');

    container.querySelectorAll('.kick-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!state.room) return;
        socket.emit('host:kick-player', {
          code: state.room.code,
          hostToken: state.room.hostToken,
          playerId: btn.dataset.pid
        });
      });
    });
  }

  function stopQuestionTimer() {
    if (state.timerInterval) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
  }

  function renderLiveQuestion(q) {
    switchToStage('question');
    window.GoldenBellSound.playQuestionStart();

    $('liveQBadge').textContent = `Q${q.index + 1} / ${q.totalQuestions}`;
    $('liveBonusBadge').classList.toggle('hidden', q.points < 1500);
    $('liveQuestionText').textContent = q.question;

    const isOx = q.type === 'ox';
    const shapes = isOx ? SHAPES_OX : SHAPES_MCQ;
    $('liveOptionsGrid').innerHTML = q.options.map((opt, i) => `
      <div class="big-opt-card ${isOx ? `ox-${i}` : `opt-${i}`}">
        <div class="big-opt-badge">${shapes[i]}</div>
        <div>${escapeHtml(opt)}</div>
      </div>
    `).join('');

    stopQuestionTimer();
    const totalMs = q.timeLimit * 1000;
    const clockOffset = Date.now() - (q.serverNow || Date.now());
    const localEndsAt = q.endsAt + clockOffset;
    state.lastSecondBeeped = null;

    const tick = () => {
      const remainMs = Math.max(0, localEndsAt - Date.now());
      const remainSec = Math.ceil(remainMs / 1000);
      const pct = Math.max(0, Math.min(100, (remainMs / totalMs) * 100));

      const circle = $('liveTimerCircle');
      const fill = $('liveTimerFill');
      circle.textContent = remainSec;
      fill.style.width = `${pct}%`;

      const urgent = remainSec <= 5 && remainSec > 0;
      circle.classList.toggle('urgent', urgent);
      fill.classList.toggle('urgent', urgent);

      if (remainSec > 0 && remainSec <= 10 && state.lastSecondBeeped !== remainSec) {
        state.lastSecondBeeped = remainSec;
        window.GoldenBellSound.playTick(urgent);
      }
      if (remainMs <= 0) {
        stopQuestionTimer();
      }
    };

    tick();
    state.timerInterval = setInterval(tick, 120);
  }

  function renderReveal(data) {
    stopQuestionTimer();
    switchToStage('reveal');
    window.GoldenBellSound.playTimeUp();
    setTimeout(() => window.GoldenBellSound.playReveal(true), 320);

    $('revealQBadge').textContent = `Q${data.questionIndex + 1} / ${data.totalQuestions} 정답 공개`;
    $('revealCorrectRate').textContent = `정답률 ${data.correctRate}% (${data.correctPlayersCount}/${data.totalAnswered}명)`;

    const fastestEl = $('revealFastest');
    if (data.fastestCorrect) {
      fastestEl.textContent = `⚡ 최속 정답: ${data.fastestCorrect.nickname} (${data.fastestCorrect.responseSec}초)`;
      fastestEl.classList.remove('hidden');
    } else {
      fastestEl.classList.add('hidden');
    }

    $('btnNextFromReveal').textContent = data.isLastQuestion
      ? '🏆 최종 시상대 보기 ▶'
      : '📊 중간 순위 보기 ▶';

    $('revealQuestionTitle').textContent = data.question;

    const isOx = data.type === 'ox';
    const colors = isOx ? BAR_COLORS_OX : BAR_COLORS_MCQ;
    const shapes = isOx ? SHAPES_OX : SHAPES_MCQ;
    const maxCount = Math.max(1, ...data.counts);
    const totalAns = Math.max(1, data.totalAnswered);

    $('revealChartBars').innerHTML = data.options.map((opt, idx) => {
      const count = data.counts[idx] || 0;
      const pct = data.totalAnswered > 0 ? Math.round((count / totalAns) * 100) : 0;
      const heightPct = count > 0 ? Math.max(14, Math.round((count / maxCount) * 100)) : 6;
      const isCorrect = idx === data.correctIndex;
      return `
        <div class="chart-col">
          <div class="chart-val tabular">${count}명 <span>(${pct}%)</span></div>
          <div class="chart-bar-track">
            <div class="chart-bar-fill ${isCorrect ? 'correct' : ''}" style="height:${heightPct}%; background:${colors[idx]};">
              ${isCorrect ? '<span class="chart-correct-tag">✓ 정답</span>' : ''}
            </div>
          </div>
          <div class="chart-label ${isCorrect ? 'correct' : ''}">${shapes[idx]} ${escapeHtml(opt)}</div>
        </div>
      `;
    }).join('');

    const expBox = $('revealExplanationBox');
    if (data.explanation) {
      expBox.innerHTML = `<strong>💡 해설:</strong> ${escapeHtml(data.explanation)}`;
      expBox.classList.remove('hidden');
    } else {
      expBox.classList.add('hidden');
    }
  }

  function renderLeaderboard(data) {
    switchToStage('leaderboard');
    window.GoldenBellSound.playLeaderboard();
    $('lbProgressBadge').textContent = `${data.questionIndex + 1} / ${data.totalQuestions} 문항 완료 · 총 ${data.totalPlayers}명 참가`;

    $('leaderboardList').innerHTML = data.leaderboard.map((row, idx) => {
      const deltaBadge = row.rankDelta > 0
        ? `<span class="badge badge-teal">▲${row.rankDelta}</span>`
        : row.rankDelta < 0
          ? `<span class="badge badge-red">▼${Math.abs(row.rankDelta)}</span>`
          : '';
      const streakBadge = row.streak >= 2
        ? `<span class="badge badge-gold">🔥 ${row.streak}연속</span>`
        : '';
      const gainBadge = row.lastEarned > 0
        ? `<span style="color:#047857; font-weight:800; font-size:0.95rem;">+${formatNumber(row.lastEarned)}</span>`
        : '';

      return `
        <div class="lb-row ${row.rank <= 3 ? `rank-${row.rank}` : ''}" style="animation-delay:${idx * 0.05}s;">
          <div class="lb-rank tabular">${rankMedal(row.rank)}</div>
          <div class="lb-name">
            <span>${escapeHtml(row.nickname)}</span>
            ${streakBadge}
            ${deltaBadge}
          </div>
          <div>${gainBadge}</div>
          <div class="lb-score tabular">${formatNumber(row.score)}점</div>
        </div>
      `;
    }).join('');
  }

  function renderFinal(data) {
    stopQuestionTimer();
    switchToStage('final');
    window.GoldenBellSound.playFanfare();
    window.launchGoldenConfetti(5500);

    $('finalQuizTitle').textContent = data.quizTitle || '도전 아산 골든벨 우승자!';
    $('btnDownloadResultsCsv').href = `/api/rooms/${encodeURIComponent(state.room.code)}/results.csv`;

    const podiumOrder = [
      { entry: data.podium[1], place: 2, icon: '🥈' },
      { entry: data.podium[0], place: 1, icon: '👑' },
      { entry: data.podium[2], place: 3, icon: '🥉' }
    ];

    $('podiumWrap').innerHTML = podiumOrder.map(({ entry, place, icon }) => {
      if (!entry) {
        return `<div class="podium-slot place-${place}" style="opacity:0.25;"><div class="podium-pillar">${place}위</div></div>`;
      }
      return `
        <div class="podium-slot place-${place}">
          <div class="podium-crown">${icon}</div>
          <div class="podium-name">${escapeHtml(entry.nickname)}</div>
          <div class="podium-points tabular">${formatNumber(entry.score)}점 (${entry.correctCount}/${data.totalQuestions})</div>
          <div class="podium-pillar">${place}위</div>
        </div>
      `;
    }).join('');

    $('fullRankBody').innerHTML = data.rankings.map((r) => `
      <tr>
        <td class="tabular"><strong>${rankMedal(r.rank)}</strong></td>
        <td><strong>${escapeHtml(r.nickname)}</strong></td>
        <td class="tabular" style="color:var(--gold-text); font-weight:800;">${formatNumber(r.score)}점</td>
        <td class="tabular">${r.correctCount} / ${data.totalQuestions} (${Math.round((r.correctCount / Math.max(1, data.totalQuestions)) * 100)}%)</td>
        <td class="tabular">${r.avgResponseSec}초</td>
        <td class="tabular">${r.maxStreak >= 2 ? `🔥 ${r.maxStreak}연속` : `${r.maxStreak}연속`}</td>
      </tr>
    `).join('');
  }

  function applyHostSnapshot(snapshot) {
    state.maxPlayers = snapshot.maxPlayers || 120;
    state.room = {
      code: snapshot.code,
      hostToken: snapshot.hostToken,
      quiz: snapshot.quiz,
      phase: snapshot.phase
    };
    sessionStorage.setItem('agb_host_session', JSON.stringify({
      code: snapshot.code,
      hostToken: snapshot.hostToken
    }));

    $('lobbyPinCode').textContent = snapshot.code;
    $('lobbyQuizTitle').textContent = snapshot.quiz.title;
    $('lobbyQuizCount').textContent = `총 ${snapshot.quiz.questions.length}문항`;
    $('answeredNum').textContent = snapshot.answeredCount || 0;
    updateParticipantCounters(snapshot.players.length);

    renderLobbyPlayers(snapshot.players);
    updateLobbyQr();

    if (snapshot.phase === 'lobby') {
      switchToStage('lobby');
    } else if (snapshot.phase === 'question' && snapshot.question) {
      renderLiveQuestion(snapshot.question);
    } else if (snapshot.phase === 'reveal' && snapshot.reveal) {
      renderReveal(snapshot.reveal);
    } else if (snapshot.phase === 'leaderboard') {
      renderLeaderboard({
        questionIndex: snapshot.currentQuestionIndex,
        totalQuestions: snapshot.quiz.questions.length,
        leaderboard: snapshot.leaderboard,
        totalPlayers: snapshot.players.length
      });
    } else if (snapshot.phase === 'final') {
      renderFinal({
        quizTitle: snapshot.quiz.title,
        totalQuestions: snapshot.quiz.questions.length,
        totalPlayers: snapshot.rankings.length,
        podium: snapshot.rankings.slice(0, 3),
        rankings: snapshot.rankings
      });
    }
  }

  // Launch Room directly from current quiz (auto-saves locally if dirty)
  $('btnLaunchRoom').addEventListener('click', async () => {
    const quizData = getValidatedDraftQuiz();
    if (!quizData) return;

    if (state.dirty) {
      await saveCurrentQuiz(state.driveConnected ? 'both' : 'local', true);
    }

    socket.emit('host:create-room', { quizData }, (res) => {
      if (!res || res.error) {
        showToast((res && res.error) || '방을 열지 못했습니다.');
        return;
      }
      window.GoldenBellSound.playQuestionStart();
      applyHostSnapshot(res.snapshot);
    });
  });

  $('btnSaveResultsDrive').addEventListener('click', async () => {
    if (!state.room) return;
    if (!hasDriveConfigured()) {
      openDriveModal();
      return;
    }
    const btn = $('btnSaveResultsDrive');
    btn.disabled = true;
    btn.textContent = '⏳ 드라이브에 저장 중...';
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(state.room.code)}/save-results-drive`, {
        method: 'POST',
        headers: getDriveHeaders()
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || '결과 저장 실패');
      }
      showToast(`☁️ "${data.fileName}" 파일이 구글 드라이브에 저장되었습니다!`);
    } catch (err) {
      showToast(`❌ ${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = '☁️ 결과 CSV 구글 드라이브에 저장';
    }
  });

  $('btnAddBots').addEventListener('click', () => {
    if (!state.room) return;
    socket.emit('host:add-bots', {
      code: state.room.code,
      hostToken: state.room.hostToken,
      count: 5
    }, (res) => {
      if (res && res.ok) {
        window.GoldenBellSound.playJoin();
        showToast(`🤖 테스트용 가상 참가자 ${res.addedCount}명이 입장했습니다!`);
      }
    });
  });

  $('btnStartQuiz').addEventListener('click', () => {
    if (!state.room) return;
    socket.emit('host:next-question', {
      code: state.room.code,
      hostToken: state.room.hostToken
    }, (res) => {
      if (res && res.error) showToast(res.error);
    });
  });

  $('btnRevealNow').addEventListener('click', () => {
    if (!state.room) return;
    socket.emit('host:reveal-now', {
      code: state.room.code,
      hostToken: state.room.hostToken
    });
  });

  $('btnNextFromReveal').addEventListener('click', () => {
    if (!state.room) return;
    socket.emit('host:show-leaderboard', {
      code: state.room.code,
      hostToken: state.room.hostToken
    });
  });

  $('btnNextQuestion').addEventListener('click', () => {
    if (!state.room) return;
    socket.emit('host:next-question', {
      code: state.room.code,
      hostToken: state.room.hostToken
    });
  });

  $('btnReplayConfetti').addEventListener('click', () => {
    window.GoldenBellSound.playFanfare();
    window.launchGoldenConfetti(4500);
  });

  $('btnToggleFullRank').addEventListener('click', () => {
    $('fullRankContainer').classList.toggle('hidden');
  });

  function closeRoomAndReturn() {
    if (state.room) {
      socket.emit('host:close-room', {
        code: state.room.code,
        hostToken: state.room.hostToken
      });
    }
    switchToStudio();
  }

  $('btnCloseRoomLobby').addEventListener('click', () => {
    if (confirm('현재 대기실을 닫고 문제 관리 화면으로 돌아갈까요?')) {
      closeRoomAndReturn();
    }
  });

  $('btnTopHome').addEventListener('click', () => {
    if (confirm('진행 중인 퀴즈를 종료하고 처음 화면(문제 관리)으로 돌아갈까요?')) {
      closeRoomAndReturn();
    }
  });

  $('btnReturnStudio').addEventListener('click', () => {
    if (confirm('퀴즈를 종료하고 문제 관리 화면으로 돌아갈까요? (결과 CSV를 먼저 받으셨는지 확인해주세요!)')) {
      closeRoomAndReturn();
    }
  });

  // ==================== SOCKET LISTENERS ====================
  socket.on('lobby:players', ({ players, joinedPlayer }) => {
    renderLobbyPlayers(players);
    if (joinedPlayer) {
      window.GoldenBellSound.playJoin();
      if (state.room && state.room.phase !== 'lobby') {
        showToast(`👤 ${joinedPlayer.nickname}님이 중간 참여했습니다! (현재 ${players.length}/${state.maxPlayers}명)`);
      }
    }
  });

  socket.on('game:question', (q) => {
    if (state.room) state.room.phase = 'question';
    $('answeredNum').textContent = '0';
    renderLiveQuestion(q);
  });

  socket.on('game:progress', ({ answeredCount, totalPlayers }) => {
    $('answeredNum').textContent = answeredCount;
    updateParticipantCounters(totalPlayers);
  });

  socket.on('game:reveal', (data) => {
    if (state.room) state.room.phase = 'reveal';
    renderReveal(data);
  });

  socket.on('game:leaderboard', (data) => {
    if (state.room) state.room.phase = 'leaderboard';
    renderLeaderboard(data);
  });

  socket.on('game:final', (data) => {
    if (state.room) state.room.phase = 'final';
    renderFinal(data);
  });

  // Auto-rejoin host session if accidentally refreshed
  socket.on('connect', () => {
    const raw = sessionStorage.getItem('agb_host_session');
    if (!raw || state.room) return;
    try {
      const saved = JSON.parse(raw);
      if (saved.code && saved.hostToken) {
        socket.emit('host:rejoin-room', saved, (res) => {
          if (res && res.ok && res.snapshot) {
            applyHostSnapshot(res.snapshot);
            showToast('🔄 진행 중이던 방에 자동으로 다시 연결되었습니다.');
          } else {
            sessionStorage.removeItem('agb_host_session');
          }
        });
      }
    } catch (_) {
      sessionStorage.removeItem('agb_host_session');
    }
  });

  // Init
  loadNetworkInfo();
  initDriveConfig();
})();
