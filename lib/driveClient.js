const fs = require('fs');
const path = require('path');

const SCRIPT_TEMPLATE_PATH = path.join(__dirname, '..', 'google-apps-script', 'Code.gs');

function isValidAppsScriptUrl(url) {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'script.google.com' &&
      parsed.pathname.startsWith('/macros/')
    );
  } catch (_) {
    return false;
  }
}

function getScriptTemplate() {
  try {
    return fs.readFileSync(SCRIPT_TEMPLATE_PATH, 'utf8');
  } catch (_) {
    return '';
  }
}

async function parseGasResponse(res) {
  const text = await res.text();
  const trimmed = text.trim();
  if (trimmed.startsWith('<') || trimmed.toLowerCase().includes('<!doctype html')) {
    throw new Error(
      '구글 로그인 화면이 반환되었습니다. Apps Script 배포 시 [액세스 권한]을 "모든 사용자"로 설정했는지 확인해주세요.'
    );
  }
  try {
    const json = JSON.parse(trimmed);
    if (!json.ok) {
      throw new Error(json.error || '구글 드라이브 요청 처리 중 오류가 발생했습니다.');
    }
    return json;
  } catch (err) {
    if (err instanceof SyntaxError) {
      throw new Error('구글 드라이브 응답 형식을 해석할 수 없습니다. 웹 앱 URL이 정확한지 확인해주세요.');
    }
    throw err;
  }
}

async function callDriveGet(scriptUrl, action = 'list') {
  if (!isValidAppsScriptUrl(scriptUrl)) {
    throw new Error('올바른 Google Apps Script 웹 앱 URL(https://script.google.com/macros/...)이 아닙니다.');
  }
  const url = new URL(scriptUrl.trim());
  url.searchParams.set('action', action);

  const res = await fetch(url.toString(), {
    method: 'GET',
    redirect: 'follow',
    headers: { Accept: 'application/json' }
  });
  return parseGasResponse(res);
}

async function callDrivePost(scriptUrl, payload) {
  if (!isValidAppsScriptUrl(scriptUrl)) {
    throw new Error('올바른 Google Apps Script 웹 앱 URL(https://script.google.com/macros/...)이 아닙니다.');
  }
  const res = await fetch(scriptUrl.trim(), {
    method: 'POST',
    redirect: 'follow',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify(payload)
  });
  return parseGasResponse(res);
}

module.exports = {
  isValidAppsScriptUrl,
  getScriptTemplate,
  callDriveGet,
  callDrivePost
};
