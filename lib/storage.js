const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
const QUIZZES_FILE = path.join(DATA_DIR, 'quizzes.json');

function ensureStorage() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(QUIZZES_FILE)) {
    fs.writeFileSync(QUIZZES_FILE, '[]\n', 'utf8');
  }
}

function loadLocalQuizzes() {
  ensureStorage();
  try {
    const raw = fs.readFileSync(QUIZZES_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error('Failed to read local quizzes.json:', err);
    return [];
  }
}

function saveLocalQuizzes(quizzes) {
  ensureStorage();
  const tempPath = `${QUIZZES_FILE}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(quizzes, null, 2), 'utf8');
  fs.renameSync(tempPath, QUIZZES_FILE);
}

function sanitizeQuestion(q, idx) {
  const type = q.type === 'ox' ? 'ox' : 'mcq';
  const question = String(q.question || '').trim().slice(0, 300);
  let options;
  if (type === 'ox') {
    options = [
      String((q.options && q.options[0]) || 'O (그렇다)').trim().slice(0, 80),
      String((q.options && q.options[1]) || 'X (아니다)').trim().slice(0, 80)
    ];
  } else {
    const rawOpts = Array.isArray(q.options) ? q.options : [];
    options = [0, 1, 2, 3].map((i) =>
      String(rawOpts[i] ?? `보기 ${i + 1}`).trim().slice(0, 120)
    );
  }
  let correctIndex = Number.parseInt(q.correctIndex, 10);
  if (Number.isNaN(correctIndex) || correctIndex < 0 || correctIndex >= options.length) {
    correctIndex = 0;
  }
  let timeLimit = Number.parseInt(q.timeLimit, 10);
  if (Number.isNaN(timeLimit)) timeLimit = 15;
  timeLimit = Math.max(5, Math.min(90, timeLimit));

  let points = Number.parseInt(q.points, 10);
  if (Number.isNaN(points)) points = 1000;
  points = points >= 1500 ? 2000 : 1000;

  return {
    id: String(q.id || `q-${idx + 1}-${crypto.randomBytes(3).toString('hex')}`),
    type,
    question: question || `문제 ${idx + 1}`,
    options,
    correctIndex,
    timeLimit,
    points,
    explanation: String(q.explanation || '').trim().slice(0, 400)
  };
}

function sanitizeQuiz(input) {
  const id = String(input.id || `quiz-${crypto.randomBytes(4).toString('hex')}`);
  const title = String(input.title || '도전 아산 골든벨 퀴즈').trim().slice(0, 100);
  const description = String(input.description || '').trim().slice(0, 300);
  const rawQuestions = Array.isArray(input.questions) ? input.questions : [];
  const questions = rawQuestions.map((q, idx) => sanitizeQuestion(q, idx));
  return {
    id,
    title: title || '도전 아산 골든벨 퀴즈',
    description,
    updatedAt: input.updatedAt || new Date().toISOString(),
    questions
  };
}

function upsertLocalQuiz(input) {
  const quizzes = loadLocalQuizzes();
  const clean = sanitizeQuiz({ ...input, updatedAt: new Date().toISOString() });
  const existingIdx = quizzes.findIndex((q) => q.id === clean.id);
  if (existingIdx >= 0) {
    quizzes[existingIdx] = clean;
  } else {
    quizzes.unshift(clean);
  }
  saveLocalQuizzes(quizzes);
  return clean;
}

function deleteLocalQuiz(id) {
  const quizzes = loadLocalQuizzes();
  const next = quizzes.filter((q) => q.id !== id);
  if (next.length === quizzes.length) return false;
  saveLocalQuizzes(next);
  return true;
}

function mergeQuizzes(localList, driveList) {
  const map = new Map();

  for (const raw of localList || []) {
    const q = sanitizeQuiz(raw);
    map.set(q.id, { ...q, storage: 'local' });
  }

  for (const raw of driveList || []) {
    const q = sanitizeQuiz(raw);
    const existing = map.get(q.id);
    if (!existing) {
      map.set(q.id, { ...q, storage: 'drive' });
    } else {
      const pickDrive = String(q.updatedAt || '') > String(existing.updatedAt || '');
      const chosen = pickDrive ? q : existing;
      map.set(q.id, { ...chosen, storage: 'both' });
    }
  }

  return Array.from(map.values()).sort((a, b) =>
    String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
  );
}

module.exports = {
  loadLocalQuizzes,
  saveLocalQuizzes,
  upsertLocalQuiz,
  deleteLocalQuiz,
  mergeQuizzes,
  sanitizeQuiz,
  sanitizeQuestion
};
