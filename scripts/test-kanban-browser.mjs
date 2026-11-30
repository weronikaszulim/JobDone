// Uses the already installed Chrome. No packages, accounts, or hosted services.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync, statfsSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';

const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
if (!existsSync(chromePath)) throw new Error('Existing Chrome required; nothing will be installed.');
const disk = statfsSync(process.cwd());
if (disk.bavail * disk.bsize < 3 * 1024 ** 3) throw new Error('Browser test stopped: less than 3 GiB free.');
const folder = mkdtempSync(join(process.cwd(), '.kanban-qa-'));
const profile = join(folder, 'profile'); mkdirSync(profile);
writeFileSync(join(folder, 'index.html'), '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline Kanban test</title><div id="root"></div><script type="module" src="/scripts/fixtures/kanban-preview.tsx"></script></html>');
const server = await createServer({ envDir: false, server: { host: '127.0.0.1', port: 5175, strictPort: true, hmr: false, watch: { ignored: ['**/.kanban-qa-*/**'] } } });
let chrome, ws; let closing = false; let blockFailure; const pending = new Map(); let serial = 0;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function wait(fn, description) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) { if (await fn()) return; await sleep(60); }
  throw new Error(`Timed out: ${description}`);
}
function cdp(method, params = {}) {
  const id = ++serial;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timed out: ${method}`)); }, 15000);
    pending.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error('Browser test expression failed');
  return result.result.value;
}
const clickText = (selector, text) => evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(e => e.textContent.trim() === ${JSON.stringify(text)}).click()`);
async function input(selector, value) {
  await evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
}
async function selectStatus(value) {
  await evaluate(`(() => {const e=document.querySelector('select[aria-label="Status for Product Designer at Northstar"]');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
}
async function startDrag() {
  await evaluate(`window.qaTransfer = new DataTransfer();document.querySelector('select[aria-label="Status for Product Designer at Northstar"]').closest('article').dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:window.qaTransfer}))`);
  await wait(() => evaluate(`!!document.querySelector('.is-dragging')`), 'drag started');
}
async function screenshot(name) {
  await sleep(180);
  const { data } = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(folder, name), Buffer.from(data, 'base64'));
}
try {
  await server.listen();
  chrome = spawn(chromePath, ['--headless=new', '--disable-gpu', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-extensions', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  await wait(() => existsSync(join(profile, 'DevToolsActivePort')), 'isolated Chrome startup');
  const port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
  const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then(response => response.json());
  ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
  ws.addEventListener('message', event => {
    const message = JSON.parse(String(event.data));
    if (pending.has(message.id)) { const handler = pending.get(message.id); pending.delete(message.id); message.error ? handler.reject(new Error(message.error.message)) : handler.resolve(message.result); }
    if (message.method === 'Fetch.requestPaused' && !closing) void cdp('Fetch.failRequest', { requestId: message.params.requestId, errorReason: 'BlockedByClient' }).catch(error => { if (!closing) blockFailure = error; });
  });
  await cdp('Page.enable'); await cdp('Runtime.enable');
  // Block every HTTPS request from this page. The fixture uses local HTTP only.
  await cdp('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: `http://127.0.0.1:5175/${folder.split('/').pop()}/index.html` });
  await wait(() => evaluate(`document.querySelector('h1')?.textContent==='Home'`), 'Home page');
  await clickText('.sidebar .nav-item', 'Applications');
  await wait(() => evaluate(`document.querySelectorAll('.pipeline-card').length === 5`), 'five fixture cards');
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.column-heading h2')).map(e=>e.textContent)`), ['Researching', 'To Apply', 'Applied', 'Next Steps', 'Rejected']);
  assert.equal(await evaluate(`document.querySelector('.research-card').draggable`), false);
  assert.equal(await evaluate(`!!Array.from(document.querySelectorAll('.card-footer option')).find(e=>e.value==='Researching')`), false);
  await screenshot('desktop.png');

  // Native keyboard interaction, not just a synthetic change event.
  await evaluate(`document.querySelector('select[aria-label="Status for Product Designer at Northstar"]').focus()`);
  await cdp('Page.bringToFront');
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', text: 'a', windowsVirtualKeyCode: 65 });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 });
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await wait(() => evaluate(`window.__qa.data.applications[0].status==='Applied'`), 'keyboard status save');
  assert.deepEqual(await evaluate(`(() => {const a=window.__qa.data.applications[0];return [a.location,a.notes,a.applied_at,a.created_at]})()`), ['Preserve location','Preserve notes','2026-11-01','2026-11-07T12:00:00Z']);
  await evaluate('window.__qa.failNext=true'); await selectStatus('Rejected');
  await wait(() => evaluate(`document.querySelector('.board-feedback').textContent.includes('Could not confirm')`), 'failed save feedback');
  assert.equal(await evaluate(`window.__qa.data.applications[0].status`), 'Applied');
  await clickText('.error-banner button', 'Refresh applications');
  await wait(() => evaluate(`!document.querySelector('select[aria-label="Status for Product Designer at Northstar"]').disabled`), 'refresh finished');
  await startDrag();
  assert.equal(await evaluate(`(() => {const e=new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:window.qaTransfer});document.querySelector('.stage-next-steps').dispatchEvent(e);return e.defaultPrevented})()`), true);
  await evaluate(`document.querySelector('.stage-next-steps').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:window.qaTransfer}))`);
  await wait(() => evaluate(`window.__qa.data.applications[0].status==='Next Steps'`), 'drag/drop save');
  const writes = await evaluate('window.__qa.writes.length');
  await startDrag();
  assert.equal(await evaluate(`(() => {const e=new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:window.qaTransfer});document.querySelector('.stage-researching').dispatchEvent(e);return e.defaultPrevented})()`), false);
  await evaluate(`document.querySelector('.stage-researching').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:window.qaTransfer}))`);
  assert.equal(await evaluate('window.__qa.writes.length'), writes);
  assert.equal(await evaluate(`(() => {const e=new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:new DataTransfer()});document.querySelector('.research-card').dispatchEvent(e);return e.defaultPrevented})()`), true);

  await input('input[aria-label="Search pipeline"]', 'Northstar');
  await wait(() => evaluate(`document.querySelectorAll('.pipeline-card').length===1`), 'board search');
  await clickText('.view-toggle button', 'List');
  assert.equal(await evaluate('document.querySelectorAll("tbody tr").length'), 1);
  await clickText('.view-toggle button', 'Board');
  await input('input[aria-label="Search pipeline"]', '');
  await wait(() => evaluate(`document.querySelectorAll('.pipeline-card').length===5`), 'clear search');
  await evaluate(`(() => {const e=document.querySelector('select[aria-label="Filter by status"]');e.value='Applied';e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await wait(() => evaluate(`document.querySelectorAll('tbody tr').length===1`), 'stage defaults to filtered list');
  await clickText('.view-toggle button','Board');
  assert.equal(await evaluate(`document.querySelectorAll('.kanban-column').length`),1);
  assert.equal(await evaluate(`document.querySelector('.card-company').lastChild.textContent`), 'Fieldwork');
  await evaluate(`(() => {const e=document.querySelector('select[aria-label="Filter by status"]');e.value='All statuses';e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await evaluate(`(() => {const e=document.querySelector('select[aria-label="Sort applications"]');e.value='company';e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await wait(() => evaluate(`document.querySelectorAll('.stage-next-steps .card-company').length===2`), 'sorted cards');
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.stage-next-steps .card-company')).map(e=>e.lastChild.textContent)`), ['Common Ground','Northstar']);
  await evaluate(`document.querySelector('.research-card .card-open').click()`);
  await wait(() => evaluate(`document.querySelector('dialog[open] h2')?.textContent==='Paper & Form'`), 'research opens company');
  await clickText('dialog button', 'Edit company');
  assert.equal(await evaluate(`document.querySelectorAll('dialog input, dialog textarea').length`), 5);
  await input('dialog input[name="name"]', 'Paper & Form updated');
  await clickText('dialog button', 'Save changes');
  await wait(() => evaluate(`!document.querySelector('dialog[open]')`), 'company edit saved');
  assert.equal(await evaluate('window.__qa.data.company_research.length'), 1);
  assert.equal(await evaluate('window.__qa.data.companies[0].notes'), 'Preserve company notes');
  assert.equal(await evaluate('window.__qa.data.companies[0].research_notes'), 'Independent tools for thoughtful teams.');
  assert.equal(await evaluate('window.__qa.data.companies[0].careers_page'), 'https://example.invalid/careers');
  await evaluate(`document.querySelector('button[aria-label="Edit Product Designer at Northstar"]').click()`);
  await wait(() => evaluate(`document.querySelector('dialog[open] h2')?.textContent==='Edit application'`), 'application edit opens');
  await clickText('dialog button', 'Cancel');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await screenshot('mobile.png');
  assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), true);
  assert.equal(await evaluate(`document.querySelector('.kanban-board').scrollWidth > document.querySelector('.kanban-board').clientWidth`), true);
  await evaluate(`Array.from(document.querySelectorAll('.sidebar .nav-item')).find(e=>e.textContent.startsWith('Companies')).click()`);
  await wait(() => evaluate(`!!document.querySelector('.companies-table')`), 'companies page');
  await screenshot('companies-mobile.png');
  await evaluate(`document.querySelector('.companies-table .company-name').click()`);
  await clickText('dialog button', 'Edit company');
  assert.equal(await evaluate(`document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth + 1`), true);
  await screenshot('form-mobile.png');
  await clickText('dialog button', 'Cancel');
  await evaluate(`Array.from(document.querySelectorAll('.sidebar .nav-item')).find(e=>e.textContent.startsWith('Applications')).click()`);
  await clickText('.page-heading button', 'New application');
  await wait(() => evaluate(`!!document.querySelector('dialog[open] input[name="company"]')`), 'new application form');
  await input('dialog input[name="company"]', 'Offline additional');
  await input('dialog input[name="title"]', 'Designer');
  assert.equal(await evaluate(`document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth + 1`), true);
  await screenshot('application-form-mobile.png');
  await clickText('dialog button', 'Add application');
  await wait(() => evaluate(`window.__qa.data.applications.length===5 && !document.querySelector('dialog[open]')`), 'application created');
  await evaluate(`document.querySelector('button[aria-label="Delete Designer at Offline additional"]').click()`);
  await wait(() => evaluate(`document.querySelector('dialog[open] h2')?.textContent==='Delete application?'`), 'delete confirmation');
  await clickText('dialog button', 'Delete application');
  await wait(() => evaluate(`window.__qa.data.applications.length===4 && !document.querySelector('dialog[open]')`), 'application deleted');
  await clickText('.sidebar .nav-item','People');
  await wait(()=>evaluate(`!Array.from(document.querySelectorAll('button')).find(e=>e.textContent==='New person').disabled`),'people ready');
  await clickText('button','New person');
  await input('dialog input[name="name"]','Offline contact');
  await input('dialog input[name="role"]','Recruiter');
  await clickText('dialog button','Save changes');
  await wait(()=>evaluate(`window.__qa.data.people?.length===1&&!document.querySelector('dialog[open]')`),'contact saved');
  await evaluate(`document.querySelector('.organizer-row').click()`);
  await input('dialog input[name="role"]','Senior recruiter');
  await clickText('dialog button','Save changes');
  await wait(()=>evaluate(`window.__qa.data.people[0].role==='Senior recruiter'&&!document.querySelector('dialog[open]')`),'contact edited');
  await evaluate(`document.querySelector('.organizer-row').click()`);
  await clickText('dialog button','Delete');await clickText('dialog button','Confirm delete');
  await wait(()=>evaluate(`window.__qa.data.people.length===0&&!document.querySelector('dialog[open]')`),'contact deleted');
  await clickText('.sidebar .nav-item','Calendar');
  await wait(()=>evaluate(`document.querySelectorAll('.calendar-day').length===42`),'calendar loaded');
  assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'),true);
  await screenshot('calendar-mobile.png');
  await clickText('button','New event');
  await input('dialog input[name="title"]','Offline interview');
  await clickText('dialog button','Save changes');
  await wait(()=>evaluate(`window.__qa.data.calendar_events?.length===1&&!document.querySelector('dialog[open]')`),'event saved');
  await clickText('.sidebar .nav-item','Home');
  await wait(()=>evaluate(`document.querySelector('.home-content')?.textContent.includes('Offline interview')`),'home upcoming');
  assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'),true);
  await screenshot('home-mobile.png');
  await evaluate(`document.querySelector('.home-panel .organizer-row').click()`);
  await wait(()=>evaluate(`document.querySelector('dialog[open] input[name="title"]')?.value==='Offline interview'`),'Home event opens its details');
  await input('dialog input[name="title"]','Offline updated interview');
  await clickText('dialog button','Save changes');
  await wait(()=>evaluate(`window.__qa.data.calendar_events[0].title==='Offline updated interview'&&!document.querySelector('dialog[open]')`),'event edited');
  await evaluate(`document.querySelector('.calendar-event').click()`);
  await clickText('dialog button','Delete');await clickText('dialog button','Confirm delete');
  await wait(()=>evaluate(`window.__qa.data.calendar_events.length===0&&!document.querySelector('dialog[open]')`),'event deleted');
  await clickText('.sidebar .nav-item','Applications');
  for (const stage of ['Researching','To Apply','Applied','Next Steps','Rejected']) {
    await evaluate(`Array.from(document.querySelectorAll('.summary-item')).find(e=>e.textContent.trim().endsWith(${JSON.stringify(stage)})).click()`);
    assert.equal(await evaluate(`document.querySelector('.view-toggle button[aria-pressed="true"]').textContent`),'List');
    assert.equal(await evaluate(`Array.from(document.querySelectorAll('tbody .status-badge')).every(e=>e.textContent.trim()===${JSON.stringify(stage)})`),true);
    await clickText('.view-toggle button','Board');
    assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.column-heading h2')).map(e=>e.textContent)`),[stage]);
  }
  await clickText('.summary-item','All Pipeline');
  assert.equal(await evaluate(`document.querySelectorAll('.kanban-column').length`),5);
  await evaluate(`document.querySelector('.account-avatar').click()`);
  await clickText('.account-option','Change avatar');
  assert.equal(await evaluate(`document.querySelectorAll('.avatar-choice svg').length`),3);
  await evaluate(`document.querySelector('.avatar-choice[aria-label="Woman"]').click()`);
  assert.equal(await evaluate(`document.querySelector('.avatar-choice[aria-label="Woman"]').getAttribute('aria-pressed')`),'true');
  assert.equal(await evaluate(`localStorage.getItem('jobdone.avatar.v1.offline-owner')`),'Woman');
  assert.equal(await evaluate(`document.querySelector('.account-popover').getBoundingClientRect().right<=window.innerWidth`),true);
  await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  assert.equal(await evaluate(`document.activeElement===document.querySelector('.account-avatar')`),true);
  await cdp('Page.navigate',{url:`http://127.0.0.1:5175/${folder.split('/').pop()}/index.html?missing=1`});
  await wait(()=>evaluate(`document.querySelector('.account-avatar')?.getAttribute('aria-label').includes('Woman')`),'avatar survives remount and refresh');

  await wait(()=>evaluate(`document.querySelector('.home-content')?.textContent.includes('needs its database migration')`),'missing Calendar setup state');
  await clickText('.sidebar .nav-item','People');
  await wait(()=>evaluate(`document.querySelector('.error-banner')?.textContent.includes('People needs its database migration')`),'missing People setup state');
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('button')).find(e=>e.textContent==='New person').disabled`),true);
  await clickText('.sidebar .nav-item','Applications');
  await wait(()=>evaluate(`document.querySelectorAll('.pipeline-card').length===5`),'existing pipeline remains usable without new tables');
  if (blockFailure) throw blockFailure;
  console.log('PASS: preserved legacy company fields, five stage List/Board defaults, full board reset, avatar choice persistence, keyboard dismissal and mobile popover bounds.');
  console.log('PASS: offline Home counts/upcoming, People CRUD, Calendar CRUD, mobile Home/Calendar layout. Hosted RLS is not exercised.');
  console.log('PASS: five-stage board, native keyboard moves, drag/drop, research boundaries, failed-save retention, field preservation, search, list toggle, detail/edit/create/delete flows, filtering/sorting, company edit without duplication, mobile page/board/form overflow.');
  if (process.env.JOBDONE_QA_KEEP === '1') console.log('Offline screenshots:', folder);
} finally {
  closing = true;
  try { if (ws?.readyState === WebSocket.OPEN) await cdp('Browser.close'); } catch {}
  for (const handler of pending.values()) handler.reject(new Error('Isolated browser closed'));
  pending.clear();
  ws?.close(); chrome?.kill();
  await server.close();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true });
  rmSync(join(folder, 'index.html'), { force: true });
  if (process.env.JOBDONE_QA_KEEP !== '1') rmSync(folder, { recursive: true, force: true });
}
