function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(rows) {
  const bom = '\uFEFF';
  return bom + rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
}

function parseCsv(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

function quizToCsv(quiz) {
  const header = [
    '유형(MCQ/OX)',
    '문제',
    '보기1(또는 O)',
    '보기2(또는 X)',
    '보기3',
    '보기4',
    '정답번호(1-4 또는 O/X)',
    '제한시간(초)',
    '배점(1000/2000)',
    '해설'
  ];
  const rows = [header];
  for (const q of quiz.questions || []) {
    const isOx = q.type === 'ox';
    rows.push([
      isOx ? 'OX' : 'MCQ',
      q.question,
      q.options[0] || '',
      q.options[1] || '',
      isOx ? '' : (q.options[2] || ''),
      isOx ? '' : (q.options[3] || ''),
      isOx ? (q.correctIndex === 0 ? 'O' : 'X') : String(q.correctIndex + 1),
      String(q.timeLimit || 15),
      String(q.points || 1000),
      q.explanation || ''
    ]);
  }
  return toCsv(rows);
}

function csvToQuestions(csvText) {
  const rows = parseCsv(csvText);
  if (rows.length < 2) return [];

  const questions = [];
  for (let i = 1; i < rows.length; i += 1) {
    const r = rows[i];
    const rawType = String(r[0] || 'MCQ').trim().toUpperCase();
    const isOx = rawType === 'OX' || rawType === 'O/X' || rawType === 'O/X퀴즈';
    const question = String(r[1] || '').trim();
    if (!question) continue;

    const options = isOx
      ? [
          String(r[2] || 'O (그렇다)').trim() || 'O (그렇다)',
          String(r[3] || 'X (아니다)').trim() || 'X (아니다)'
        ]
      : [
          String(r[2] || '보기 1').trim() || '보기 1',
          String(r[3] || '보기 2').trim() || '보기 2',
          String(r[4] || '보기 3').trim() || '보기 3',
          String(r[5] || '보기 4').trim() || '보기 4'
        ];

    const rawAns = String(r[6] || '1').trim().toUpperCase();
    let correctIndex = 0;
    if (isOx) {
      correctIndex = rawAns === 'X' || rawAns === '2' ? 1 : 0;
    } else {
      const parsed = Number.parseInt(rawAns, 10);
      correctIndex = Number.isNaN(parsed) ? 0 : Math.max(0, Math.min(3, parsed - 1));
    }

    const timeLimit = Math.max(5, Math.min(90, Number.parseInt(r[7], 10) || 15));
    const parsedPoints = Number.parseInt(r[8], 10) || 1000;
    const points = parsedPoints >= 1500 ? 2000 : 1000;
    const explanation = String(r[9] || '').trim();

    questions.push({
      type: isOx ? 'ox' : 'mcq',
      question,
      options,
      correctIndex,
      timeLimit,
      points,
      explanation
    });
  }
  return questions;
}

module.exports = {
  toCsv,
  parseCsv,
  quizToCsv,
  csvToQuestions
};
