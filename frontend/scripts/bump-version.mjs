// frontend/package.json の version を上げ、package-lock.json の先頭（3行目・9行目）も合わせる。
// 使い方: node scripts/bump-version.mjs [patch|minor|major]   （frontend/ で実行。省略時は patch）
// 区分の決め方は AGENTS.md「バージョン番号」。MINOR・MAJOR を上げたら docs/versions.md に1行足す。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const kind = process.argv[2] ?? 'patch'
if (!['patch', 'minor', 'major'].includes(kind)) {
  console.error('使い方: node scripts/bump-version.mjs [patch|minor|major]')
  process.exit(2)
}

const pkg = path.join(ROOT, 'package.json')
const text = fs.readFileSync(pkg, 'utf8')
const m = text.match(/"version": "(\d+)\.(\d+)\.(\d+)"/)
if (!m) throw new Error('package.json に version がありません')
const [major, minor, patch] = m.slice(1).map(Number)
const next = kind === 'major' ? `${major + 1}.0.0` : kind === 'minor' ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`
fs.writeFileSync(pkg, text.replace(m[0], `"version": "${next}"`))

const lock = path.join(ROOT, 'package-lock.json')
const raw = fs.readFileSync(lock, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
const lines = raw.split(eol)
// 先頭のパッケージ自身の version（3行目と、packages."" の 9行目）だけを書き換える
for (const i of [2, 8]) {
  if (!/"version": "\d+\.\d+\.\d+"/.test(lines[i])) throw new Error(`package-lock.json の ${i + 1} 行目が version ではありません`)
  lines[i] = lines[i].replace(/\d+\.\d+\.\d+/, next)
}
fs.writeFileSync(lock, lines.join(eol))
console.log(`version ${m[1]}.${m[2]}.${m[3]} → ${next}`)
