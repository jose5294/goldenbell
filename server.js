const express = require('express');
const http = require('http');
const os = require('os');
const path = require('path');
const { Server } = require('socket.io');
const QRCode = require('qrcode');

const storage = require('./lib/storage');
const csvUtils = require('./lib/csvUtils');
const driveClient = require('./lib/driveClient');
const GameManager = require('./lib/gameManager');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 15000,
  pingTimeout: 30000
});

const gameManager = new GameManager(io);
const PORT = Number.parseInt(process.env.PORT, 10) || 3000;
const ENV_DRIVE_URL = (process.env.GOOGLE_DRIVE_SCRIPT_URL || '').trim();

app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));
app.use(express.text({ type: 'text/csv', limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function resolveDriveUrl(req) {
  const headerUrl = String(req.headers['x-drive-url'] || '').trim();
  if (headerUrl) return headerUrl;
  if (ENV_DRIVE_URL) return ENV_DRIVE_URL;
  return '';
}

function buildRoomResultsCsv(room) {
  const ranked = gameManager.getRankedPlayers(room);
  const totalQ = room.quiz.questions.length;
  const rows = [
    ['순위', '닉네임(이름)', '총점', '정답수', '전체문항수', '정답률(%)', '평균응답시간(초)', '최대연속정답']
  ];
  for (const r of ranked) {
    const acc = totalQ > 0 ? Math.round((r.correctCount / totalQ) * 100) : 0;
    rows.push([
      r.rank,
      r.nickname,
      r.score,
      r.correctCount,
      totalQ,
      acc,
      r.avgResponseSec,
      r.maxStreak
    ]);
  }
  return csvUtils.toCsv(rows);
}

// Pages
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/play', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'play.html'));
});

app.get('/join/:roomCode', (req, res) => {
  const code = encodeURIComponent(String(req.params.roomCode || '').trim());
  res.redirect(`/play?room=${code}`);
});

// Health check for Render / Railway / Cloudtype / Fly.io
app.get('/health', (req, res) => {
  res.json({
    ok: true,
    service: 'asan-golden-bell',
    storageMode: 'local+google-drive',
    serverDriveConfigured: Boolean(ENV_DRIVE_URL),
    activeRooms: gameManager.rooms.size
  });
});

// Network info for local LAN QR detection
app.get('/api/network-info', (req, res) => {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push({ name, address: iface.address });
      }
    }
  }
  const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  res.json({
    port: PORT,
    origin: `${protocol}://${host}`,
    localIps: ips
  });
});

// Server-generated QR Code
app.get('/api/qr', async (req, res) => {
  const targetUrl = String(req.query.url || '').trim();
  if (!targetUrl || targetUrl.length > 500) {
    return res.status(400).json({ error: '유효한 URL이 필요합니다.' });
  }
  try {
    const svg = await QRCode.toString(targetUrl, {
      type: 'svg',
      width: 340,
      margin: 2,
      color: {
        dark: '#0A2533',
        light: '#FFFFFF'
      }
    });
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(svg);
  } catch (err) {
    res.status(500).json({ error: 'QR 코드 생성 실패' });
  }
});

// Google Drive Config & Connection Test
app.get('/api/drive/config', (req, res) => {
  res.json({
    serverConfigured: Boolean(ENV_DRIVE_URL),
    scriptTemplate: driveClient.getScriptTemplate()
  });
});

app.post('/api/drive/test', async (req, res) => {
  const url = String((req.body && req.body.url) || '').trim() || resolveDriveUrl(req);
  if (!url) {
    return res.status(400).json({ error: '구글 Apps Script 웹 앱 URL을 입력해주세요.' });
  }
  try {
    const result = await driveClient.callDriveGet(url, 'ping');
    res.json({
      ok: true,
      folderName: result.folderName || '도전 아산 골든벨',
      folderUrl: result.folderUrl || ''
    });
  } catch (err) {
    res.status(400).json({ error: err.message || '구글 드라이브 연결에 실패했습니다.' });
  }
});

// Quiz CRUD APIs (Dual Storage: Local Disk + Google Drive)
app.get('/api/quizzes', async (req, res) => {
  const localQuizzes = storage.loadLocalQuizzes();
  const url = resolveDriveUrl(req);
  if (!url) {
    return res.json({
      connected: false,
      quizzes: storage.mergeQuizzes(localQuizzes, [])
    });
  }
  try {
    const result = await driveClient.callDriveGet(url, 'list');
    const driveQuizzes = Array.isArray(result.quizzes) ? result.quizzes : [];
    const merged = storage.mergeQuizzes(localQuizzes, driveQuizzes);
    res.json({
      connected: true,
      folderName: result.folderName || '도전 아산 골든벨',
      folderUrl: result.folderUrl || '',
      quizzes: merged
    });
  } catch (err) {
    res.json({
      connected: false,
      driveError: err.message || '구글 드라이브에서 퀴즈 목록을 불러오지 못했습니다.',
      quizzes: storage.mergeQuizzes(localQuizzes, [])
    });
  }
});

app.post('/api/quizzes', async (req, res) => {
  const { target = 'both', ...quizBody } = req.body || {};
  const url = resolveDriveUrl(req);
  let savedQuiz = storage.sanitizeQuiz({ ...quizBody, updatedAt: new Date().toISOString() });
  let savedLocal = false;
  let savedDrive = false;
  let driveError = '';
  let folderUrl = '';

  if (target === 'local' || target === 'both') {
    savedQuiz = storage.upsertLocalQuiz(savedQuiz);
    savedLocal = true;
  }

  if (target === 'drive' || target === 'both') {
    if (!url) {
      if (target === 'drive') {
        return res.status(400).json({
          needDriveSetup: true,
          error: '구글 드라이브가 아직 연결되지 않았습니다. 먼저 구글 드라이브를 연결해주세요.'
        });
      }
    } else {
      try {
        const result = await driveClient.callDrivePost(url, { action: 'save', quiz: savedQuiz });
        savedDrive = true;
        folderUrl = result.folderUrl || '';
      } catch (err) {
        driveError = err.message || '구글 드라이브 저장에 실패했습니다.';
        if (target === 'drive') {
          return res.status(502).json({ error: driveError });
        }
      }
    }
  }

  res.json({
    ok: true,
    quiz: savedQuiz,
    savedLocal,
    savedDrive,
    driveError,
    folderUrl
  });
});

app.delete('/api/quizzes/:id', async (req, res) => {
  const id = req.params.id;
  const deletedLocal = storage.deleteLocalQuiz(id);
  const url = resolveDriveUrl(req);
  let deletedDrive = false;
  let driveError = '';

  if (url) {
    try {
      await driveClient.callDrivePost(url, { action: 'delete', id });
      deletedDrive = true;
    } catch (err) {
      driveError = err.message || '구글 드라이브에서 삭제하지 못했습니다.';
    }
  }

  res.json({ ok: true, deletedLocal, deletedDrive, driveError });
});

// Stateless CSV Template / Export / Import
app.get('/api/quizzes/template/csv', (req, res) => {
  const sample = {
    questions: [
      {
        type: 'mcq',
        question: '우리 병원 송년회가 열리는 달은?',
        options: ['10월', '11월', '12월', '1월'],
        correctIndex: 2,
        timeLimit: 15,
        points: 1000,
        explanation: '한 해를 마무리하는 12월입니다!'
      },
      {
        type: 'ox',
        question: '손 소독제는 완전히 마를 때까지 문질러야 효과가 좋다.',
        options: ['O (그렇다)', 'X (아니다)'],
        correctIndex: 0,
        timeLimit: 15,
        points: 1000,
        explanation: '20~30초 이상 충분히 문질러 건조시켜야 합니다.'
      }
    ]
  };
  const csv = csvUtils.quizToCsv(sample);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="asan-goldenbell-template.csv"');
  res.send(csv);
});

app.post('/api/quizzes/export-csv', (req, res) => {
  const clean = storage.sanitizeQuiz(req.body || {});
  const csv = csvUtils.quizToCsv(clean);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="quiz-${clean.id}.csv"`);
  res.send(csv);
});

app.post('/api/quizzes/parse-csv', (req, res) => {
  const csvText = typeof req.body === 'string' ? req.body : String((req.body && req.body.csv) || '');
  const questions = csvUtils.csvToQuestions(csvText);
  if (!questions.length) {
    return res.status(400).json({ error: 'CSV에서 유효한 문제를 찾지 못했습니다. 템플릿 형식을 확인해주세요.' });
  }
  res.json({ questions });
});

// Room results CSV download & direct Google Drive upload
app.get('/api/rooms/:code/results.csv', (req, res) => {
  const room = gameManager.getRoom(req.params.code);
  if (!room) {
    return res.status(404).send('해당 퀴즈 방을 찾을 수 없습니다.');
  }
  const csv = buildRoomResultsCsv(room);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="asan-goldenbell-results-${room.code}.csv"`);
  res.send(csv);
});

app.post('/api/rooms/:code/save-results-drive', async (req, res) => {
  const url = resolveDriveUrl(req);
  if (!url) {
    return res.status(400).json({ error: '구글 드라이브가 연결되어 있지 않습니다.' });
  }
  const room = gameManager.getRoom(req.params.code);
  if (!room) {
    return res.status(404).json({ error: '해당 퀴즈 방을 찾을 수 없습니다.' });
  }
  try {
    const csv = buildRoomResultsCsv(room);
    const dateStr = new Date().toISOString().slice(0, 10);
    const safeTitle = String(room.quiz.title || '도전아산골든벨').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);
    const fileName = `${dateStr}_${safeTitle}_결과_${room.code}.csv`;
    const result = await driveClient.callDrivePost(url, {
      action: 'saveResultsCsv',
      fileName,
      csv
    });
    res.json({
      ok: true,
      fileName: result.fileName || fileName,
      fileUrl: result.fileUrl || '',
      folderUrl: result.folderUrl || ''
    });
  } catch (err) {
    res.status(502).json({ error: err.message || '결과 파일을 구글 드라이브에 저장하지 못했습니다.' });
  }
});

// Socket.IO Real-time Quiz Engine
io.on('connection', (socket) => {
  // HOST: Create room directly from quizData in memory (no local storage required)
  socket.on('host:create-room', ({ quizData }, cb) => {
    const reply = typeof cb === 'function' ? cb : () => {};
    const quiz = quizData && Array.isArray(quizData.questions) && quizData.questions.length
      ? storage.sanitizeQuiz(quizData)
      : null;

    if (!quiz || !quiz.questions.length) {
      return reply({ error: '출제할 문제가 최소 1개 이상 필요합니다.' });
    }

    const room = gameManager.createRoom(quiz, socket.id);
    socket.join(`room:${room.code}`);
    socket.join(`host:${room.code}`);
    socket.data.role = 'host';
    socket.data.roomCode = room.code;

    reply({ ok: true, snapshot: gameManager.getHostSnapshot(room) });
  });

  // HOST: Reclaim existing room after accidental refresh
  socket.on('host:rejoin-room', ({ code, hostToken }, cb) => {
    const reply = typeof cb === 'function' ? cb : () => {};
    const room = gameManager.getRoom(code);
    if (!room || room.hostToken !== hostToken) {
      return reply({ error: '이전 진행 세션을 복구할 수 없습니다.' });
    }
    room.hostSocketId = socket.id;
    socket.join(`room:${room.code}`);
    socket.join(`host:${room.code}`);
    socket.data.role = 'host';
    socket.data.roomCode = room.code;
    reply({ ok: true, snapshot: gameManager.getHostSnapshot(room) });
  });

  // HOST: Add demo bots for solo rehearsal
  socket.on('host:add-bots', ({ code, hostToken, count }, cb) => {
    const reply = typeof cb === 'function' ? cb : () => {};
    const room = gameManager.getRoom(code);
    if (!room || room.hostToken !== hostToken) return reply({ error: '권한이 없습니다.' });
    const added = gameManager.addDemoBots(code, Math.min(10, Math.max(1, Number(count) || 5)));
    io.to(`host:${room.code}`).emit('lobby:players', { players: gameManager.getLobbyPlayers(room) });
    reply({ ok: true, addedCount: added.length });
  });

  // HOST: Kick player
  socket.on('host:kick-player', ({ code, hostToken, playerId }, cb) => {
    const reply = typeof cb === 'function' ? cb : () => {};
    const room = gameManager.getRoom(code);
    if (!room || room.hostToken !== hostToken) return reply({ error: '권한이 없습니다.' });
    const removed = gameManager.removePlayer(code, playerId);
    if (removed && removed.socketId) {
      io.to(removed.socketId).emit('player:kicked', { message: '진행자에 의해 퇴장되었습니다.' });
    }
    io.to(`host:${room.code}`).emit('lobby:players', { players: gameManager.getLobbyPlayers(room) });
    reply({ ok: true });
  });

  // HOST: Start next question (or first question from lobby)
  socket.on('host:next-question', ({ code, hostToken }, cb) => {
    const reply = typeof cb === 'function' ? cb : () => {};
    const room = gameManager.getRoom(code);
    if (!room || room.hostToken !== hostToken) return reply({ error: '권한이 없습니다.' });
    if (room.players.size === 0) {
      return reply({ error: '참가자가 1명 이상 입장해야 시작할 수 있습니다. (테스트용 가상 참가자 추가 가능)' });
    }
    gameManager.startNextQuestion(code);
    reply({ ok: true });
  });

  // HOST: Early reveal current question
  socket.on('host:reveal-now', ({ code, hostToken }, cb) => {
    const reply = typeof cb === 'function' ? cb : () => {};
    const room = gameManager.getRoom(code);
    if (!room || room.hostToken !== hostToken) return reply({ error: '권한이 없습니다.' });
    gameManager.revealQuestion(code);
    reply({ ok: true });
  });

  // HOST: Show intermediate leaderboard or final podium
  socket.on('host:show-leaderboard', ({ code, hostToken }, cb) => {
    const reply = typeof cb === 'function' ? cb : () => {};
    const room = gameManager.getRoom(code);
    if (!room || room.hostToken !== hostToken) return reply({ error: '권한이 없습니다.' });
    gameManager.showLeaderboard(code);
    reply({ ok: true });
  });

  // HOST: Close room
  socket.on('host:close-room', ({ code, hostToken }, cb) => {
    const reply = typeof cb === 'function' ? cb : () => {};
    const room = gameManager.getRoom(code);
    if (!room || room.hostToken !== hostToken) return reply({ error: '권한이 없습니다.' });
    gameManager.destroyRoom(code);
    reply({ ok: true });
  });

  // PLAYER: Join or Reconnect
  socket.on('player:join', ({ roomCode, nickname, playerId }, cb) => {
    const reply = typeof cb === 'function' ? cb : () => {};
    const result = gameManager.addOrReconnectPlayer(roomCode, {
      playerId,
      nickname,
      socketId: socket.id
    });
    if (result.error) {
      return reply({ error: result.error });
    }
    const { room, player, reconnected } = result;
    socket.join(`room:${room.code}`);
    socket.data.role = 'player';
    socket.data.roomCode = room.code;
    socket.data.playerId = player.id;

    io.to(`host:${room.code}`).emit('lobby:players', {
      players: gameManager.getLobbyPlayers(room),
      joinedPlayer: reconnected ? null : { id: player.id, nickname: player.nickname }
    });
    if (room.phase === 'question') {
      gameManager.emitAnswerProgress(room);
    }

    reply({
      ok: true,
      reconnected,
      snapshot: gameManager.getPlayerSnapshot(room, player)
    });
  });

  // PLAYER: Submit answer
  socket.on('player:answer', ({ roomCode, playerId, optionIndex }, cb) => {
    const reply = typeof cb === 'function' ? cb : () => {};
    const code = roomCode || socket.data.roomCode;
    const pid = playerId || socket.data.playerId;
    const result = gameManager.submitAnswer(code, pid, optionIndex);
    reply(result);
  });

  // Disconnect handler
  socket.on('disconnect', () => {
    const info = gameManager.markDisconnected(socket.id);
    if (info) {
      io.to(`host:${info.room.code}`).emit('lobby:players', {
        players: gameManager.getLobbyPlayers(info.room)
      });
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n========================================`);
  console.log(`  🔔 도전 아산 골든벨 서버 실행 완료!`);
  console.log(`  저장소 모드: 로컬 디스크 + Google Drive 동시 지원`);
  console.log(`  진행자 화면: http://localhost:${PORT}`);
  console.log(`  참가자 화면: http://localhost:${PORT}/play`);
  console.log(`========================================\n`);
});
