const crypto = require('crypto');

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
    updatedAt: new Date().toISOString(),
    questions
  };
}

module.exports = {
  sanitizeQuiz,
  sanitizeQuestion
};
