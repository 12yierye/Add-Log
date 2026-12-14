'use strict';

/**
 * 站点仓库的 git 操作。
 * 只提交 log.html / log.css，不用 `git add -A`，避免把站点的其他改动顺手带上去。
 */

const { execFileSync } = require('child_process');

function run(cwd, args, timeout = 30000, extraEnv) {
  try {
    const out = execFileSync('git', ['-C', cwd, ...args], {
      encoding: 'utf8',
      timeout,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      // 绝不让 git 弹凭据窗口把界面卡住：拿不到凭据就立刻报错
      env: Object.assign(
        {},
        process.env,
        { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
        extraEnv || {}
      )
    });
    return { ok: true, out: (out || '').trim() };
  } catch (err) {
    const stderr = (err && err.stderr ? err.stderr.toString() : '') || (err && err.message) || '';
    return { ok: false, out: '', error: stderr.trim() };
  }
}

function isRepo(dir) {
  const r = run(dir, ['rev-parse', '--is-inside-work-tree']);
  return r.ok && r.out === 'true';
}

function currentBranch(dir) {
  const r = run(dir, ['rev-parse', '--abbrev-ref', 'HEAD']);
  return r.ok ? r.out : 'main';
}

/**
 * 提交并（可选）推送。
 * 返回结构不会抛异常，调用方把 message 直接展示给用户。
 */
function commitAndPush(dir, files, message, options = {}) {
  const result = { repo: false, committed: false, pushed: false, branch: '', message: '', errors: [] };

  if (!isRepo(dir)) {
    result.errors.push('目标目录不是 git 仓库');
    return result;
  }
  result.repo = true;
  result.branch = currentBranch(dir);

  const existing = files.filter(f => f);
  const add = run(dir, ['add', '--', ...existing]);
  if (!add.ok) {
    result.errors.push('git add 失败：' + add.error);
    return result;
  }

  const staged = run(dir, ['diff', '--cached', '--name-only', '--', ...existing]);
  if (staged.ok && !staged.out) {
    result.message = '内容无变化，无需提交';
    return result;
  }

  const commit = run(dir, ['commit', '-m', message], 60000);
  if (!commit.ok) {
    // 没有配置 user.name / user.email 之类的常见问题，原样透出
    result.errors.push('git commit 失败：' + commit.error);
    return result;
  }
  result.committed = true;
  result.message = commit.out.split('\n')[0] || '已提交';

  if (options.push) {
    const remote = options.remote || 'origin';
    let push = run(dir, ['push', remote, result.branch], options.pushTimeout || 60000);
    if (!push.ok && /SSL|certificate|schannel|CRYPT_E|unable to get local issuer/i.test(push.error || '')) {
      if (options.allowInsecureSsl) {
        // 本机证书吊销检查不可用时（常见于代理/内网），按设置重试一次
        push = run(dir, ['push', remote, result.branch], options.pushTimeout || 60000, {
          GIT_SSL_NO_VERIFY: '1'
        });
        if (push.ok) result.tlsFallback = true;
      } else {
        result.errors.push('git push 失败（TLS 证书校验未通过，可在设置里允许跳过校验后重试）：' + push.error);
        return result;
      }
    }
    if (push.ok) {
      result.pushed = true;
    } else {
      result.errors.push('git push 失败：' + push.error);
    }
  }
  return result;
}

module.exports = { isRepo, currentBranch, commitAndPush, run };
