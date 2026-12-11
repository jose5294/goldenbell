const crypto = require('crypto');

const MAX_PLAYERS = 120;

const BOT_NAMES = [
  '응급실 김간호', '내과 이선생', '외과 박전공', '약제팀 최약사',
  '영상의학 정기사', '원무팀 한주임', '진단검사 강선생', '수술실 윤간호',
  '소아과 서선생', '재활팀 오치료', '영양팀 배선생', '건강증진 임간호'
];

class GameManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    this.maxPlayers = MAX_PLAYERS;
  }

  generateRoomCode() {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const code = String(Math.floor(1000 + Math.random() * 9000));
      if (!this.rooms.has(code)) return code;
    }
    return String(Math.floor(100000 + Math.random() * 900000));
  }

  createRoom(quiz, hostSocketId) {
    const code = this.generateRoomCode();
    const hostToken = crypto.randomBytes(12).toString('hex');
    const room = {
      code,
      hostToken,
      hostSocketId,
      quiz: JSON.parse(JSON.stringify(quiz)),
      phase: 'lobby', // lobby | question | reveal | leaderboard | final
      currentQuestionIndex: -1,
      questionStartedAt: null,
      questionEndsAt: null,
      questionTimer: null,
      botTimers: [],
      players: new Map(), // playerId -> playerObj
      currentAnswers: new Map(), // playerId -> { optionIndex, responseMs, answeredAt }
      lastReveal: null,
      createdAt: Date.now()
    };
    this.rooms.set(code, room);
    return room;
  }

  getRoom(code) {
    if (!code) return null;
    return this.rooms.get(String(code).trim()) || null;
  }

  destroyRoom(code) {
    const room = this.getRoom(code);
    if (!room) return;
    this.clearTimers(room);
    this.io.to(`room:${room.code}`).emit('room:closed', {
      message: '진행자가 퀴즈 방을 종료했습니다.'
    });
    this.rooms.delete(room.code);
  }

  clearTimers(room) {
    if (room.questionTimer) {
      clearTimeout(room.questionTimer);
      room.questionTimer = null;
    }
    for (const t of room.botTimers) {
      clearTimeout(t);
    }
    room.botTimers = [];
  }

  addOrReconnectPlayer(code, { playerId, nickname, socketId }) {
    const room = this.getRoom(code);
    if (!room) {
      return { error: '존재하지 않는 입장 코드입니다. QR 코드를 다시 스캔하거나 4자리 코드를 확인해주세요.' };
    }

    const cleanName = String(nickname || '').trim().slice(0, 16);
    if (!cleanName) {
      return { error: '닉네임(이름)을 입력해주세요.' };
    }

    // Reconnect by existing playerId
    if (playerId && room.players.has(playerId)) {
      const existing = room.players.get(playerId);
      existing.socketId = socketId;
      existing.connected = true;
      if (cleanName && room.phase === 'lobby') {
        existing.nickname = cleanName;
      }
      return { room, player: existing, reconnected: true };
    }

    // Also allow reconnect by exact nickname if player disconnected
    for (const p of room.players.values()) {
      if (!p.isBot && p.nickname === cleanName && !p.connected) {
        p.socketId = socketId;
        p.connected = true;
        return { room, player: p, reconnected: true };
      }
    }

    // Enforce maximum participant limit (120 players)
    if (room.players.size >= MAX_PLAYERS) {
      return { error: `최대 참가 인원(${MAX_PLAYERS}명)이 모두 찼습니다.` };
    }

    // Prevent duplicate active nicknames
    let finalName = cleanName;
    const existingNames = new Set(Array.from(room.players.values()).map((p) => p.nickname));
    if (existingNames.has(finalName)) {
      let suffix = 2;
      while (existingNames.has(`${cleanName}${suffix}`)) {
        suffix += 1;
      }
      finalName = `${cleanName}${suffix}`;
    }

    const newId = playerId || `p-${crypto.randomBytes(6).toString('hex')}`;
    const player = {
      id: newId,
      nickname: finalName,
      socketId,
      connected: true,
      isBot: false,
      score: 0,
      correctCount: 0,
      answeredCount: 0,
      streak: 0,
      maxStreak: 0,
      totalResponseMs: 0,
      totalCorrectResponseMs: 0,
      lastEarned: 0,
      lastBreakdown: null,
      lastCorrect: null,
      prevRank: null,
      joinedAt: Date.now()
    };

    room.players.set(newId, player);
    return { room, player, reconnected: false };
  }

  addDemoBots(code, count = 5) {
    const room = this.getRoom(code);
    if (!room || room.phase !== 'lobby') return [];
    const remainingSlots = Math.max(0, MAX_PLAYERS - room.players.size);
    const toAdd = Math.min(count, remainingSlots);
    const added = [];
    const existingNames = new Set(Array.from(room.players.values()).map((p) => p.nickname));

    for (let i = 0; i < toAdd; i += 1) {
      const candidate = BOT_NAMES.find((n) => !existingNames.has(n)) || `참가자${room.players.size + 1}`;
      existingNames.add(candidate);
      const id = `bot-${crypto.randomBytes(4).toString('hex')}`;
      const bot = {
        id,
        nickname: candidate,
        socketId: null,
        connected: true,
        isBot: true,
        score: 0,
        correctCount: 0,
        answeredCount: 0,
        streak: 0,
        maxStreak: 0,
        totalResponseMs: 0,
        totalCorrectResponseMs: 0,
        lastEarned: 0,
        lastBreakdown: null,
        lastCorrect: null,
        prevRank: null,
        joinedAt: Date.now()
      };
      room.players.set(id, bot);
      added.push(bot);
    }
    return added;
  }

  removePlayer(code, playerId) {
    const room = this.getRoom(code);
    if (!room) return null;
    const player = room.players.get(playerId);
    if (!player) return null;
    room.players.delete(playerId);
    room.currentAnswers.delete(playerId);
    return player;
  }

  markDisconnected(socketId) {
    for (const room of this.rooms.values()) {
      for (const player of room.players.values()) {
        if (player.socketId === socketId) {
          player.connected = false;
          return { room, player };
        }
      }
    }
    return null;
  }

  getRankedPlayers(room) {
    const list = Array.from(room.players.values());
    list.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
      return a.totalCorrectResponseMs - b.totalCorrectResponseMs;
    });
    return list.map((p, idx) => ({
      rank: idx + 1,
      id: p.id,
      nickname: p.nickname,
      score: p.score,
      correctCount: p.correctCount,
      answeredCount: p.answeredCount,
      streak: p.streak,
      maxStreak: p.maxStreak,
      avgResponseSec: p.answeredCount > 0 ? Number((p.totalResponseMs / p.answeredCount / 1000).toFixed(2)) : 0,
      lastEarned: p.lastEarned,
      lastCorrect: p.lastCorrect,
      prevRank: p.prevRank,
      rankDelta: p.prevRank ? p.prevRank - (idx + 1) : 0,
      connected: p.connected,
      isBot: p.isBot
    }));
  }

  getLobbyPlayers(room) {
    return Array.from(room.players.values()).map((p) => ({
      id: p.id,
      nickname: p.nickname,
      connected: p.connected,
      isBot: p.isBot,
      score: p.score
    }));
  }

  startNextQuestion(code) {
    const room = this.getRoom(code);
    if (!room) return null;

    const nextIdx = room.currentQuestionIndex + 1;
    if (nextIdx >= room.quiz.questions.length) {
      return this.finishGame(code);
    }

    this.clearTimers(room);

    // Record previous ranks before question starts
    const currentRanking = this.getRankedPlayers(room);
    for (const r of currentRanking) {
      const p = room.players.get(r.id);
      if (p) p.prevRank = r.rank;
    }

    room.currentQuestionIndex = nextIdx;
    room.phase = 'question';
    room.currentAnswers.clear();
    room.lastReveal = null;

    const q = room.quiz.questions[nextIdx];
    const now = Date.now();
    const durationMs = q.timeLimit * 1000;
    room.questionStartedAt = now;
    room.questionEndsAt = now + durationMs;

    const publicQuestion = {
      index: nextIdx,
      totalQuestions: room.quiz.questions.length,
      id: q.id,
      type: q.type,
      question: q.question,
      options: q.options,
      timeLimit: q.timeLimit,
      points: q.points,
      startedAt: now,
      endsAt: room.questionEndsAt,
      serverNow: now
    };

    this.io.to(`room:${room.code}`).emit('game:question', publicQuestion);
    this.emitAnswerProgress(room);

    // Schedule authoritative timer
    room.questionTimer = setTimeout(() => {
      this.revealQuestion(room.code);
    }, durationMs + 150);

    // Schedule simulated bot answers if demo bots exist
    for (const player of room.players.values()) {
      if (!player.isBot) continue;
      const delay = Math.floor(1200 + Math.random() * Math.max(2000, durationMs - 2500));
      const timer = setTimeout(() => {
        if (room.phase !== 'question' || room.currentQuestionIndex !== nextIdx) return;
        const willBeCorrect = Math.random() < 0.72;
        let optIdx = q.correctIndex;
        if (!willBeCorrect) {
          const wrongChoices = q.options.map((_, i) => i).filter((i) => i !== q.correctIndex);
          optIdx = wrongChoices[Math.floor(Math.random() * wrongChoices.length)] ?? 0;
        }
        this.submitAnswer(room.code, player.id, optIdx);
      }, delay);
      room.botTimers.push(timer);
    }

    return publicQuestion;
  }

  submitAnswer(code, playerId, optionIndex) {
    const room = this.getRoom(code);
    if (!room || room.phase !== 'question') {
      return { error: '현재 응답할 수 있는 시간이 아닙니다.' };
    }
    const player = room.players.get(playerId);
    if (!player) {
      return { error: '참가자 정보를 찾을 수 없습니다.' };
    }
    if (room.currentAnswers.has(playerId)) {
      return { error: '이미 답안을 제출했습니다.' };
    }

    const q = room.quiz.questions[room.currentQuestionIndex];
    const parsedIdx = Number.parseInt(optionIndex, 10);
    if (Number.isNaN(parsedIdx) || parsedIdx < 0 || parsedIdx >= q.options.length) {
      return { error: '잘못된 보기 선택입니다.' };
    }

    const now = Date.now();
    const totalMs = q.timeLimit * 1000;
    const responseMs = Math.max(0, Math.min(totalMs, now - room.questionStartedAt));

    room.currentAnswers.set(playerId, {
      optionIndex: parsedIdx,
      responseMs,
      answeredAt: now
    });

    this.emitAnswerProgress(room);

    // Auto-reveal if all active players have answered
    const activePlayers = Array.from(room.players.values()).filter((p) => p.connected || p.isBot);
    if (activePlayers.length > 0 && room.currentAnswers.size >= activePlayers.length) {
      this.clearTimers(room);
      room.questionTimer = setTimeout(() => {
        this.revealQuestion(room.code);
      }, 450);
    }

    return { ok: true, optionIndex: parsedIdx, responseMs };
  }

  emitAnswerProgress(room) {
    const totalPlayers = room.players.size;
    const answeredCount = room.currentAnswers.size;
    const connectedCount = Array.from(room.players.values()).filter((p) => p.connected || p.isBot).length;
    this.io.to(`host:${room.code}`).emit('game:progress', {
      answeredCount,
      totalPlayers,
      connectedCount
    });
  }

  revealQuestion(code) {
    const room = this.getRoom(code);
    if (!room || room.phase !== 'question') return null;

    this.clearTimers(room);
    room.phase = 'reveal';

    const q = room.quiz.questions[room.currentQuestionIndex];
    const totalMs = q.timeLimit * 1000;
    const counts = new Array(q.options.length).fill(0);
    let correctPlayersCount = 0;
    let fastestCorrect = null;

    for (const player of room.players.values()) {
      const answer = room.currentAnswers.get(player.id);
      if (!answer) {
        player.streak = 0;
        player.lastEarned = 0;
        player.lastBreakdown = null;
        player.lastCorrect = false;
        continue;
      }

      counts[answer.optionIndex] += 1;
      player.answeredCount += 1;
      player.totalResponseMs += answer.responseMs;

      if (answer.optionIndex === q.correctIndex) {
        correctPlayersCount += 1;
        player.correctCount += 1;
        player.streak += 1;
        if (player.streak > player.maxStreak) player.maxStreak = player.streak;
        player.totalCorrectResponseMs += answer.responseMs;

        const remainingRatio = Math.max(0, Math.min(1, 1 - answer.responseMs / totalMs));
        const basePoints = Math.round(q.points * 0.5);
        const speedBonus = Math.round(q.points * 0.5 * remainingRatio);
        const streakBonus = player.streak >= 2 ? Math.min(200, (player.streak - 1) * 50) : 0;
        const earned = basePoints + speedBonus + streakBonus;

        player.score += earned;
        player.lastEarned = earned;
        player.lastCorrect = true;
        player.lastBreakdown = {
          basePoints,
          speedBonus,
          streakBonus,
          responseSec: Number((answer.responseMs / 1000).toFixed(2))
        };

        if (!fastestCorrect || answer.responseMs < fastestCorrect.responseMs) {
          fastestCorrect = {
            nickname: player.nickname,
            responseMs: answer.responseMs,
            responseSec: Number((answer.responseMs / 1000).toFixed(2))
          };
        }
      } else {
        player.streak = 0;
        player.lastEarned = 0;
        player.lastCorrect = false;
        player.lastBreakdown = {
          basePoints: 0,
          speedBonus: 0,
          streakBonus: 0,
          responseSec: Number((answer.responseMs / 1000).toFixed(2))
        };
      }
    }

    const ranked = this.getRankedPlayers(room);
    const totalAnswered = room.currentAnswers.size;
    const revealPayload = {
      questionIndex: room.currentQuestionIndex,
      totalQuestions: room.quiz.questions.length,
      question: q.question,
      type: q.type,
      options: q.options,
      correctIndex: q.correctIndex,
      explanation: q.explanation || '',
      counts,
      totalAnswered,
      totalPlayers: room.players.size,
      correctPlayersCount,
      correctRate: totalAnswered > 0 ? Math.round((correctPlayersCount / totalAnswered) * 100) : 0,
      fastestCorrect,
      isLastQuestion: room.currentQuestionIndex >= room.quiz.questions.length - 1
    };

    room.lastReveal = revealPayload;

    // Send full reveal to host
    this.io.to(`host:${room.code}`).emit('game:reveal', {
      ...revealPayload,
      topPlayers: ranked.slice(0, 5)
    });

    // Send personalized reveal to each player
    for (const r of ranked) {
      const player = room.players.get(r.id);
      if (!player || player.isBot || !player.socketId) continue;
      const ans = room.currentAnswers.get(player.id);
      this.io.to(player.socketId).emit('player:reveal', {
        questionIndex: room.currentQuestionIndex,
        correctIndex: q.correctIndex,
        correctOptionText: q.options[q.correctIndex],
        explanation: q.explanation || '',
        selectedOption: ans ? ans.optionIndex : null,
        isCorrect: Boolean(player.lastCorrect),
        earnedPoints: player.lastEarned,
        breakdown: player.lastBreakdown,
        streak: player.streak,
        totalScore: player.score,
        rank: r.rank,
        totalPlayers: ranked.length,
        rankDelta: r.rankDelta
      });
    }

    return revealPayload;
  }

  showLeaderboard(code) {
    const room = this.getRoom(code);
    if (!room) return null;
    if (room.currentQuestionIndex >= room.quiz.questions.length - 1) {
      return this.finishGame(code);
    }

    room.phase = 'leaderboard';
    const ranked = this.getRankedPlayers(room);
    const payload = {
      questionIndex: room.currentQuestionIndex,
      totalQuestions: room.quiz.questions.length,
      leaderboard: ranked.slice(0, 10),
      totalPlayers: ranked.length
    };
    this.io.to(`host:${room.code}`).emit('game:leaderboard', payload);

    for (const r of ranked) {
      const player = room.players.get(r.id);
      if (!player || player.isBot || !player.socketId) continue;
      this.io.to(player.socketId).emit('player:leaderboard', {
        rank: r.rank,
        totalPlayers: ranked.length,
        score: r.score,
        streak: r.streak,
        rankDelta: r.rankDelta,
        top3: ranked.slice(0, 3).map((t) => ({ rank: t.rank, nickname: t.nickname, score: t.score }))
      });
    }

    return payload;
  }

  finishGame(code) {
    const room = this.getRoom(code);
    if (!room) return null;
    this.clearTimers(room);
    room.phase = 'final';

    const ranked = this.getRankedPlayers(room);
    const payload = {
      quizTitle: room.quiz.title,
      totalQuestions: room.quiz.questions.length,
      totalPlayers: ranked.length,
      podium: ranked.slice(0, 3),
      rankings: ranked
    };

    this.io.to(`host:${room.code}`).emit('game:final', payload);

    for (const r of ranked) {
      const player = room.players.get(r.id);
      if (!player || player.isBot || !player.socketId) continue;
      this.io.to(player.socketId).emit('player:final', {
        quizTitle: room.quiz.title,
        rank: r.rank,
        totalPlayers: ranked.length,
        score: r.score,
        correctCount: r.correctCount,
        totalQuestions: room.quiz.questions.length,
        avgResponseSec: r.avgResponseSec,
        maxStreak: r.maxStreak,
        podium: ranked.slice(0, 3).map((t) => ({ rank: t.rank, nickname: t.nickname, score: t.score }))
      });
    }

    return payload;
  }

  getHostSnapshot(room) {
    const ranked = this.getRankedPlayers(room);
    const currentQ = room.currentQuestionIndex >= 0
      ? room.quiz.questions[room.currentQuestionIndex]
      : null;

    return {
      code: room.code,
      hostToken: room.hostToken,
      maxPlayers: MAX_PLAYERS,
      quiz: room.quiz,
      phase: room.phase,
      currentQuestionIndex: room.currentQuestionIndex,
      players: this.getLobbyPlayers(room),
      answeredCount: room.currentAnswers.size,
      question: currentQ ? {
        index: room.currentQuestionIndex,
        totalQuestions: room.quiz.questions.length,
        id: currentQ.id,
        type: currentQ.type,
        question: currentQ.question,
        options: currentQ.options,
        timeLimit: currentQ.timeLimit,
        points: currentQ.points,
        startedAt: room.questionStartedAt,
        endsAt: room.questionEndsAt,
        serverNow: Date.now()
      } : null,
      reveal: room.lastReveal,
      leaderboard: ranked.slice(0, 10),
      rankings: ranked
    };
  }

  getPlayerSnapshot(room, player) {
    const ranked = this.getRankedPlayers(room);
    const myRankEntry = ranked.find((r) => r.id === player.id);
    const currentQ = room.currentQuestionIndex >= 0
      ? room.quiz.questions[room.currentQuestionIndex]
      : null;
    const myAnswer = room.currentAnswers.get(player.id);

    return {
      roomCode: room.code,
      quizTitle: room.quiz.title,
      phase: room.phase,
      player: {
        id: player.id,
        nickname: player.nickname,
        score: player.score,
        streak: player.streak,
        correctCount: player.correctCount,
        rank: myRankEntry ? myRankEntry.rank : ranked.length,
        totalPlayers: ranked.length
      },
      question: room.phase === 'question' && currentQ ? {
        index: room.currentQuestionIndex,
        totalQuestions: room.quiz.questions.length,
        type: currentQ.type,
        question: currentQ.question,
        options: currentQ.options,
        timeLimit: currentQ.timeLimit,
        points: currentQ.points,
        startedAt: room.questionStartedAt,
        endsAt: room.questionEndsAt,
        serverNow: Date.now(),
        alreadyAnswered: Boolean(myAnswer),
        selectedOption: myAnswer ? myAnswer.optionIndex : null
      } : null,
      reveal: room.phase === 'reveal' && room.lastReveal ? {
        correctIndex: room.lastReveal.correctIndex,
        correctOptionText: room.lastReveal.options[room.lastReveal.correctIndex],
        explanation: room.lastReveal.explanation,
        selectedOption: myAnswer ? myAnswer.optionIndex : null,
        isCorrect: Boolean(player.lastCorrect),
        earnedPoints: player.lastEarned,
        breakdown: player.lastBreakdown,
        streak: player.streak,
        totalScore: player.score,
        rank: myRankEntry ? myRankEntry.rank : ranked.length,
        totalPlayers: ranked.length
      } : null,
      leaderboard: room.phase === 'leaderboard' ? {
        rank: myRankEntry ? myRankEntry.rank : ranked.length,
        totalPlayers: ranked.length,
        score: player.score,
        top3: ranked.slice(0, 3).map((t) => ({ rank: t.rank, nickname: t.nickname, score: t.score }))
      } : null,
      final: room.phase === 'final' ? {
        quizTitle: room.quiz.title,
        rank: myRankEntry ? myRankEntry.rank : ranked.length,
        totalPlayers: ranked.length,
        score: player.score,
        correctCount: player.correctCount,
        totalQuestions: room.quiz.questions.length,
        avgResponseSec: myRankEntry ? myRankEntry.avgResponseSec : 0,
        maxStreak: player.maxStreak,
        podium: ranked.slice(0, 3).map((t) => ({ rank: t.rank, nickname: t.nickname, score: t.score }))
      } : null
    };
  }
}

module.exports = GameManager;
