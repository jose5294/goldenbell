/**
 * 도전 아산 골든벨 — Google Drive 연동 스크립트 (Google Apps Script)
 *
 * [1분 설치 방법]
 * 1. https://script.google.com 접속 → [새 프로젝트] 클릭
 * 2. 편집기의 기존 코드를 모두 지우고 아래 코드 전체를 붙여넣기 후 저장 (Ctrl+S)
 * 3. 우측 상단 [배포] → [새 배포] → 유형 선택(톱니바퀴) → [웹 앱]
 * 4. 다음 사용자 권한으로 실행: [나] / 액세스 권한이 있는 사용자: [모든 사용자] → [배포]
 * 5. Google 계정 권한 승인 후 발급된 [웹 앱 URL]을 앱의 '구글 드라이브 연결'에 붙여넣기!
 */

const FOLDER_NAME = '도전 아산 골든벨';
const PREFIX_QUIZ = 'quiz_';

function getOrCreateFolder() {
  const folders = DriveApp.getFoldersByName(FOLDER_NAME);
  if (folders.hasNext()) {
    return folders.next();
  }
  return DriveApp.createFolder(FOLDER_NAME);
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || 'list';
    const folder = getOrCreateFolder();

    if (action === 'ping') {
      return jsonOut({
        ok: true,
        folderName: folder.getName(),
        folderUrl: folder.getUrl()
      });
    }

    if (action === 'list') {
      const files = folder.getFiles();
      const quizzes = [];
      while (files.hasNext()) {
        const file = files.next();
        const name = file.getName();
        if (!name.endsWith('.json') || !name.startsWith(PREFIX_QUIZ)) continue;
        try {
          const parsed = JSON.parse(file.getBlob().getDataAsString('UTF-8'));
          if (parsed && parsed.id && Array.isArray(parsed.questions)) {
            quizzes.push(parsed);
          }
        } catch (err) {
          // 잘못된 JSON 파일은 건너뜀
        }
      }
      quizzes.sort(function (a, b) {
        return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      });
      return jsonOut({
        ok: true,
        folderName: folder.getName(),
        folderUrl: folder.getUrl(),
        quizzes: quizzes
      });
    }

    return jsonOut({ ok: false, error: '알 수 없는 요청입니다.' });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const action = body.action;
    const folder = getOrCreateFolder();

    if (action === 'save') {
      const quiz = body.quiz;
      if (!quiz || !quiz.id) {
        return jsonOut({ ok: false, error: '저장할 퀴즈 데이터가 올바르지 않습니다.' });
      }
      const fileName = PREFIX_QUIZ + quiz.id + '.json';
      const content = JSON.stringify(quiz, null, 2);
      const existing = folder.getFilesByName(fileName);
      if (existing.hasNext()) {
        existing.next().setContent(content);
      } else {
        folder.createFile(fileName, content, 'application/json');
      }
      return jsonOut({ ok: true, quiz: quiz, folderUrl: folder.getUrl() });
    }

    if (action === 'delete') {
      const id = body.id;
      if (!id) return jsonOut({ ok: false, error: '삭제할 퀴즈 ID가 필요합니다.' });
      const fileName = PREFIX_QUIZ + id + '.json';
      const existing = folder.getFilesByName(fileName);
      let deleted = false;
      while (existing.hasNext()) {
        existing.next().setTrashed(true);
        deleted = true;
      }
      return jsonOut({ ok: true, deleted: deleted });
    }

    if (action === 'saveResultsCsv') {
      const fileName = body.fileName || ('아산골든벨_결과_' + new Date().toISOString().slice(0, 10) + '.csv');
      const csv = body.csv || '';
      const file = folder.createFile(fileName, csv, 'text/csv');
      return jsonOut({ ok: true, fileUrl: file.getUrl(), fileName: file.getName(), folderUrl: folder.getUrl() });
    }

    return jsonOut({ ok: false, error: '지원하지 않는 작업입니다.' });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}
