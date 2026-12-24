'use strict';

/**
 * 仅用于开发自检的钩子，正常运行时完全不参与。
 *   ADD_LOG_CAPTURE=<png>        加载完成后截图并退出
 *   ADD_LOG_CAPTURE_SCROLL=<px>  截图前把编辑区滚动到指定位置
 *   ADD_LOG_E2E=1                自动填表并提交一次，验证「表单 → IPC → 写盘」链路
 */

const fs = require('fs');

const delay = ms => new Promise(r => setTimeout(r, ms));

const E2E_SCRIPT = `(async () => {
  // 等界面把首屏数据读完，否则填进去的内容会被初始化流程覆盖
  for (let i = 0; i < 100; i++) {
    if (document.body.dataset.ready === '1') break;
    await new Promise(r => setTimeout(r, 50));
  }
  const setVal = (id, v) => {
    const node = document.getElementById(id);
    node.value = v;
    node.dispatchEvent(new Event('input', { bubbles: true }));
    node.dispatchEvent(new Event('change', { bubbles: true }));
  };
  document.querySelector('#timeModeGroup [data-mode="range"]').click();
  document.querySelector('#kindGroup [data-kind="event"]').click();
  document.querySelector('#recordTypeGroup [data-record-type="entry"]').click();
  setVal('author', '端到端测试作者');
  setVal('date', '2026-12-14');
  setVal('start', '16:40');
  setVal('end', '18:30');
  setVal('title', '端到端测试事件');
  setVal('content', '第一行\\n第二行');
  setVal('tags', '自动化 测试');
  const status = document.getElementById('status');
  status.value = '进行中';
  status.dispatchEvent(new Event('change', { bubbles: true }));

  await new Promise(r => setTimeout(r, 60));
  document.getElementById('form').requestSubmit();
  await new Promise(r => setTimeout(r, 1500));

  document.querySelector('#recordTypeGroup [data-record-type="violation"]').click();
  setVal('vioAuthor', '端到端记录人');
  setVal('vioDate', '2026-12-14');
  setVal('vioStart', '16:10');
  setVal('vioMember', '测试成员');
  document.getElementById('vioLevel').value = '严重';
  setVal('vioAction', '书面检讨');
  setVal('vioNote', '自动测试写入');
  await new Promise(r => setTimeout(r, 60));
  document.getElementById('form').requestSubmit();
  await new Promise(r => setTimeout(r, 1500));
  return document.getElementById('syncState').textContent;
})()`;

function attach(win, app) {
  if (!process.env.ADD_LOG_CAPTURE) return;

  win.webContents.on('console-message', (_e, level, message) => {
    console.log('[renderer:' + level + ']', message);
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    console.error('[renderer] gone', details);
  });
  win.webContents.on('did-fail-load', (_e, code, desc) => {
    console.error('[renderer] fail-load', code, desc);
  });

  win.webContents.once('did-finish-load', async () => {
    let e2eResult = null;
    try {
      // 等首屏数据就绪，否则后续的点击/截图会跑在 boot 之前
      await win.webContents.executeJavaScript(
        `(async () => {
          for (let i = 0; i < 100; i++) {
            if (document.body.dataset.ready === '1') return true;
            await new Promise(r => setTimeout(r, 50));
          }
          return false;
        })()`,
        true
      );
      if (process.env.ADD_LOG_E2E) {
        e2eResult = await win.webContents.executeJavaScript(E2E_SCRIPT, true);
        console.log('[e2e] sync state:', e2eResult);
      }
      const scroll = Number(process.env.ADD_LOG_CAPTURE_SCROLL || 0);
      if (scroll > 0) {
        await win.webContents.executeJavaScript(
          `document.querySelector('.editor-scroll').scrollTop = ${scroll}`
        );
      }
      const view = process.env.ADD_LOG_VIEW;
      if (view) {
        await win.webContents.executeJavaScript(
          `(document.querySelector('.rail-btn[data-view="${view}"]') || {click(){}}).click()`
        );
        await delay(350);
      }
      const clickSel = process.env.ADD_LOG_CLICK;
      if (clickSel) {
        await win.webContents.executeJavaScript(
          `(document.querySelector(${JSON.stringify(clickSel)}) || {click(){}}).click()`
        );
        await delay(300);
      }
      const openIndex = process.env.ADD_LOG_OPEN_INDEX;
      if (openIndex !== undefined) {
        await win.webContents.executeJavaScript(
          `(document.querySelectorAll('.entry-card')[${Number(openIndex)}] || {click(){}}).click()`
        );
        await delay(400);
      }
      await delay(450);
      // capturePage 偶尔会拿到空图（窗口还没完成首帧），重试几次
      let image = await win.webContents.capturePage();
      for (let i = 0; i < 5 && image.isEmpty(); i++) {
        await delay(400);
        image = await win.webContents.capturePage();
      }
      if (image.isEmpty()) throw new Error('capturePage 返回空图');
      fs.writeFileSync(process.env.ADD_LOG_CAPTURE, image.toPNG());
      console.log('[capture] saved', process.env.ADD_LOG_CAPTURE);
    } catch (err) {
      console.error('[capture] failed', err);
    }
    app.quit();
  });
}

module.exports = { attach };
