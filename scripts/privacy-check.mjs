#!/usr/bin/env node
/**
 * 隐私与敏感信息防泄露扫描脚本（零第三方依赖）
 *
 * 支持模式：
 *   --staged              扫描 Git 暂存区变更（默认，供 .githooks/pre-commit 使用）
 *   --commit-msg <file>   扫描提交信息文件（供 .githooks/commit-msg 使用）
 *   --working-tree        扫描当前所有 Git 追踪文件（供本地自检 / CI 使用）
 *   --all-history         扫描整个 Git 历史提交内容与提交信息（默认 HEAD，可用 --all-refs 扫描所有分支）
 *   --all-refs            与 --all-history 配合，扫描所有分支/标签
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const IGNORE_MARKER = 'privacy-check:ignore';

// 跳过扫描的锁定文件、二进制扩展名与自身规则定义文件
const SKIP_FILES = new Set([
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'scripts/privacy-check.mjs',
]);

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svg',
  '.woff', '.woff2', '.ttf', '.eot', '.otf',
  '.zip', '.gz', '.tar', '.7z', '.pdf', '.mp4', '.mp3',
]);

// 禁止提交的敏感文件名规则
const FORBIDDEN_FILE_PATTERNS = [
  { name: '环境变量文件 (.env)', re: /(^|\/)\.env(\.(?!example$|sample$|template$).+)?$/i },
  { name: '本地应用密钥 (.app_secret)', re: /(^|\/)\.app_secret$/i },
  { name: '小米认证缓存文件', re: /(^|\/)xiaomi_auth\.json$/i },
  { name: '私钥或证书文件', re: /\.(pem|key|p12|pfx|jks)$/i },
  { name: 'Cookie 文件', re: /\.cookies?$/i },
  { name: '数据库转储或本地库文件', re: /\.(sql|dump|sqlite|sqlite3|db)$/i },
  { name: '账号数据备份文件', re: /backup.*\.json$/i },
];

// 允许的示例占位词（避免对 .env.example / 演示代码 / 文档示例误报）
const PLACEHOLDER_RE = /(?:your_|replace_|example|placeholder|changeme|change-me|demo_|dummy|sample|test_token|xxxxxxxx|<[^>]+>|\$\{[A-Z0-9_]+\})/i;

// 合法的非公网 IPv4（本地回环、RFC1918 私网、链路本地、RFC5737 文档测试段、广播/掩码）
function isSafeIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && c === 2) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a === 255) return true;
  return false;
}

// 合法的脱敏/示例邮箱
function isSafeEmail(email) {
  const lower = email.toLowerCase();
  return (
    lower.endsWith('@users.noreply.github.com') ||
    lower.endsWith('@users.noreply.gitlab.com') ||
    lower.endsWith('@example.com') ||
    lower.endsWith('@example.org') ||
    lower.endsWith('@xiaomiev.local') ||
    lower.endsWith('@localhost')
  );
}

// 文本行敏感规则集合
const CONTENT_RULES = [
  {
    id: 'private-key',
    label: '私钥内容 (Private Key)',
    re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/g,
  },
  {
    id: 'xiaomi-device-id',
    label: '真实小米设备 ID (an_/wb_ 前缀)',
    re: /\b(?:an|wb)_[a-f0-9]{16,}\b/gi,
  },
  {
    id: 'xiaomi-credential',
    label: '小米账号凭证或应用密钥明文',
    re: /\b(?:passToken|serviceToken|ssecurity|iccc_app_api_slh|iccc_app_api_ph|APP_SECRET|YUNYOO_SSH_PASSWORD)\s*[:=]\s*['"]?([A-Za-z0-9+/=_-]{16,})['"]?/g,
    validate: (match) => !PLACEHOLDER_RE.test(match[0]),
  },
  {
    id: 'xiaomi-cuserid',
    label: '小米加密用户标识 (cUserId) 明文',
    re: /\bcUserId\s*[:=]\s*['"]([A-Za-z0-9+/=_-]{20,})['"]/g,
    validate: (match) => !PLACEHOLDER_RE.test(match[0]),
  },
  {
    id: 'platform-token',
    label: 'GitHub / GitLab / 云平台访问令牌',
    re: /\b(?:ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16})\b/g,
  },
  {
    id: 'cn-phone',
    label: '中国大陆手机号',
    re: /(?<![0-9a-zA-Z_-])1[3-9]\d(?:\d{8}|\*{4}\d{4})(?![0-9a-zA-Z_-])/g,
    validate: (match, line) => {
      // 忽略明显的演示时间戳（13位毫秒时间戳 17xxxxxxxxxxx 会被负向前瞻排除，但以防其他数字序列）
      if (/timestamp|13800138000|13900000000|example/i.test(line)) return false;
      return true;
    },
  },
  {
    id: 'vehicle-vin',
    label: '疑似真实车辆 VIN 车架号',
    re: /\bL[A-HJ-NPR-Z0-9]{2}[A-HJ-NPR-Z0-9]{8}\d{6}\b/g,
    validate: (match, line) => {
      if (match[0].includes('DEMO') || /demo/i.test(line)) return false;
      return true;
    },
  },
  {
    id: 'public-ipv4',
    label: '公网 IPv4 地址',
    re: /(?<![0-9.])\b(\d{1,3}(?:\.\d{1,3}){3})\b(?![0-9.])/g,
    validate: (match, line) => {
      const ip = match[1];
      if (isSafeIpv4(ip)) return false;
      // 排除常见版本号或坐标小数，如 3.14.9、2.1.0 等（已有 4 段才匹配），再排除 SVG / CSS / 版本号语境
      if (/version|okhttp|android|chrome|safari|firefox|webkit|gecko|build\//i.test(line)) return false;
      return true;
    },
  },
  {
    id: 'personal-email',
    label: '个人明文邮箱地址',
    re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    validate: (match, line) => {
      if (isSafeEmail(match[0])) return false;
      if (/noreply|license|gnu\.org|fsf\.org|opensources?|github\.com|gitlab\.com/i.test(line)) return false;
      return true;
    },
  },
];

function runGit(args, opts = {}) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  });
}

function shouldSkipPath(filePath) {
  const normalized = filePath.replace(/\\/g, '/');
  if (SKIP_FILES.has(normalized)) return true;
  const ext = path.extname(normalized).toLowerCase();
  if (BINARY_EXTS.has(ext)) return true;
  return false;
}

function maskSnippet(value) {
  if (value.length <= 8) return '***';
  return `${value.slice(0, 4)}***${value.slice(-3)}`;
}

function scanLines(content, sourceLabel, findings, lineNumbers = null) {
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line.includes(IGNORE_MARKER)) continue;
    const lineNo = lineNumbers ? lineNumbers[i] : i + 1;

    for (const rule of CONTENT_RULES) {
      rule.re.lastIndex = 0;
      let match;
      while ((match = rule.re.exec(line)) !== null) {
        if (rule.validate && !rule.validate(match, line)) continue;
        findings.push({
          source: sourceLabel,
          line: lineNo,
          rule: rule.id,
          label: rule.label,
          sample: maskSnippet(match[0]),
        });
      }
    }
  }
}

function checkForbiddenFilename(filePath, findings) {
  const normalized = filePath.replace(/\\/g, '/');
  for (const rule of FORBIDDEN_FILE_PATTERNS) {
    if (rule.re.test(normalized)) {
      findings.push({
        source: normalized,
        line: 0,
        rule: 'forbidden-file',
        label: `禁止提交的文件类型：${rule.name}`,
        sample: normalized,
      });
    }
  }
}

function scanStaged() {
  const findings = [];
  const stagedFilesRaw = runGit(['diff', '--cached', '--name-only', '--diff-filter=ACMR']).trim();
  if (!stagedFilesRaw) return findings;

  const stagedFiles = stagedFilesRaw.split(/\r?\n/).filter(Boolean);
  for (const file of stagedFiles) {
    checkForbiddenFilename(file, findings);
    if (shouldSkipPath(file)) continue;

    // 仅扫描本次暂存新增/修改的行，兼顾性能与精准定位
    const diff = runGit(['diff', '--cached', '-U0', '--', file]);
    const addedLines = [];
    const lineNums = [];
    let currentLine = 0;

    for (const rawLine of diff.split(/\r?\n/)) {
      const hunk = rawLine.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (hunk) {
        currentLine = Number(hunk[1]);
        continue;
      }
      if (rawLine.startsWith('+++') || rawLine.startsWith('---')) continue;
      if (rawLine.startsWith('+')) {
        addedLines.push(rawLine.slice(1));
        lineNums.push(currentLine++);
      }
    }

    if (addedLines.length > 0) {
      scanLines(addedLines.join('\n'), file, findings, lineNums);
    }
  }
  return findings;
}

function scanWorkingTree() {
  const findings = [];
  const filesRaw = runGit(['ls-files']).trim();
  const files = filesRaw ? filesRaw.split(/\r?\n/).filter(Boolean) : [];

  for (const file of files) {
    checkForbiddenFilename(file, findings);
    if (shouldSkipPath(file)) continue;
    if (!fs.existsSync(file)) continue;
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) continue;
    const content = fs.readFileSync(file, 'utf8');
    if (content.includes('\u0000')) continue;
    scanLines(content, file, findings);
  }
  return findings;
}

function scanCommitMsg(msgFile) {
  const findings = [];
  if (!msgFile || !fs.existsSync(msgFile)) return findings;
  const raw = fs.readFileSync(msgFile, 'utf8');
  const effective = raw
    .split(/\r?\n/)
    .filter((l) => !l.startsWith('#'))
    .join('\n');
  scanLines(effective, `commit-msg (${path.basename(msgFile)})`, findings);
  return findings;
}

function scanAllHistory(allRefs = false) {
  const findings = [];
  const revArg = allRefs ? '--all' : 'HEAD';

  // 1. 检查所有历史提交信息
  const commitsRaw = runGit(['rev-list', revArg]).trim();
  const commits = commitsRaw ? commitsRaw.split(/\r?\n/).filter(Boolean) : [];
  for (const sha of commits) {
    const shortSha = sha.slice(0, 7);
    const msg = runGit(['show', '-s', '--format=%B', sha]);
    scanLines(msg, `commit ${shortSha} message`, findings);
  }

  // 2. 检查所有历史 Blob 与路径
  const objectsRaw = runGit(['rev-list', revArg, '--objects']).trim();
  const seen = new Set();
  for (const line of objectsRaw.split(/\r?\n/)) {
    const spaceIdx = line.indexOf(' ');
    if (spaceIdx === -1) continue;
    const sha = line.slice(0, spaceIdx);
    const filePath = line.slice(spaceIdx + 1).trim();
    if (!filePath || seen.has(sha)) continue;
    seen.add(sha);

    checkForbiddenFilename(`history:${filePath}`, findings);
    if (shouldSkipPath(filePath)) continue;

    let type;
    try {
      type = runGit(['cat-file', '-t', sha]).trim();
    } catch {
      continue;
    }
    if (type !== 'blob') continue;

    const size = Number(runGit(['cat-file', '-s', sha]).trim());
    if (!Number.isFinite(size) || size > 2 * 1024 * 1024) continue;

    const content = runGit(['cat-file', '-p', sha]);
    if (content.includes('\u0000')) continue;
    scanLines(content, `history ${sha.slice(0, 7)}:${filePath}`, findings);
  }

  return findings;
}

function main() {
  const args = process.argv.slice(2);
  let mode = 'staged';
  let commitMsgFile = null;
  let allRefs = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--staged') mode = 'staged';
    else if (args[i] === '--working-tree') mode = 'working-tree';
    else if (args[i] === '--all-history') mode = 'all-history';
    else if (args[i] === '--all-refs') allRefs = true;
    else if (args[i] === '--commit-msg') {
      mode = 'commit-msg';
      commitMsgFile = args[++i];
    }
  }

  let findings = [];
  if (mode === 'staged') findings = scanStaged();
  else if (mode === 'working-tree') findings = scanWorkingTree();
  else if (mode === 'commit-msg') findings = scanCommitMsg(commitMsgFile);
  else if (mode === 'all-history') findings = scanAllHistory(allRefs);

  if (findings.length > 0) {
    console.error(`\n🚫 [privacy-check] 检测到 ${findings.length} 处疑似隐私或敏感信息，已拦截（模式: ${mode}）：\n`);
    for (const f of findings) {
      const loc = f.line > 0 ? `${f.source}:${f.line}` : f.source;
      console.error(`  - [${f.rule}] ${f.label}`);
      console.error(`    位置: ${loc}  命中脱敏片段: ${f.sample}`);
    }
    console.error('\n💡 处理建议：');
    console.error('  1. 移除真实 deviceId、Token、密钥、公网 IP、手机号、VIN 或敏感文件，改用环境变量注入。');
    console.error(`  2. 若确认为公开无害示例或测试常量，可在该行末尾添加注释 "${IGNORE_MARKER}" 后重试。\n`);
    process.exit(1);
  }

  console.log(`✅ [privacy-check] 隐私与敏感信息检测通过（模式: ${mode}）。`);
}

main();
