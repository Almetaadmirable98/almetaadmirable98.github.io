import { createReader } from './model.mjs';
import { cardHTML, retryMessage } from './view.mjs';

const locale = document.documentElement.lang === 'en' ? 'en' : 'zh';
const en = locale === 'en';
const reader = createReader();
const recent = new Map();
const active = new Set();
const status = document.getElementById('live');
const text = (zh, english) => (en ? english : zh);
for (const button of document.querySelectorAll('[data-refresh]')) button.hidden = false;
for (const card of document.querySelectorAll('[data-project]')) {
  const observed = card.querySelector('.record time')?.dateTime;
  if (observed && Date.now() - Date.parse(observed) > 24 * 60 * 60 * 1000) {
    card.dataset.archived = '';
    const notice = document.createElement('p');
    notice.className = 'minor';
    notice.textContent = text(
      '这是超过 24 小时的记录，可重新读取 main。',
      'This record is over 24 hours old. Refresh to check main.',
    );
    card.querySelector('.record').append(notice);
  }
}

document.getElementById('records').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-refresh]');
  if (!button) return;
  const card = button.closest('[data-project]');
  const repo = card.dataset.project;
  if (active.has(repo)) return;
  const wait = Math.max(reader.blockedUntil(), recent.get(repo) ?? 0);
  if (Date.now() < wait) {
    status.textContent =
      repo + ' · ' + text('请在以下时间后重试', 'Retry after') + ' ' + new Date(wait).toISOString();
    return;
  }
  active.add(repo);
  recent.set(repo, Date.now() + 60000);
  button.disabled = true;
  status.textContent =
    repo + ' · ' + text('正在向 GitHub 读取公开记录…', 'Reading public records from GitHub…');
  try {
    const record = await reader.capture(repo);
    const template = document.createElement('template');
    template.innerHTML = cardHTML(
      record,
      {
        title: card.dataset.name,
        path: card.dataset.path,
        evidence: card.dataset.proof,
      },
      locale,
    );
    const replacement = template.content.firstElementChild;
    const next = replacement.querySelector('button[data-refresh]');
    next.hidden = false;
    card.replaceWith(replacement);
    next.focus({ preventScroll: true });
    const failure =
      record.error || record.verification?.jobsError || record.pages?.jobsError || record.demo?.error;
    status.textContent =
      repo +
      ' · ' +
      (failure ? retryMessage(failure, locale) : text('已读取最新记录。', 'Record refreshed.'));
  } catch {
    status.textContent =
      repo +
      ' · ' +
      text('读取失败，仍显示上次保存的记录。', 'Refresh failed. The previous record is still displayed.');
  } finally {
    active.delete(repo);
    button.disabled = false;
  }
});
