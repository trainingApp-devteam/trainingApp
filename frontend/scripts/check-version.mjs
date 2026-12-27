// CI用: アプリを変えるPRで、版が main より新しくなっているかを確認する（AGENTS.md「バージョン番号」）。
// 前提: PRのマージコミットを fetch-depth: 2 で取得している（HEAD^1 が取り込み先）。
import { execFileSync } from 'node:child_process'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
const versionOf = (ref) => JSON.parse(git('show', `${ref}:frontend/package.json`)).version

const changed = git('diff', '--name-only', 'HEAD^1', 'HEAD').split('\n')
const isApp = (file) =>
  /^(frontend\/(src|public)\/|frontend\/(index\.html|sw\.template\.js)$|backend\/src\/main\/)/.test(file) &&
  !/__tests__|\.test\./.test(file)

if (!changed.some(isApp)) {
  console.log('アプリの変更がないため、版の確認は不要です')
} else {
  git('fetch', '--depth=1', 'origin', 'main')
  const main = versionOf('FETCH_HEAD')
  const next = versionOf('HEAD')
  const newer = next.localeCompare(main, 'en', { numeric: true }) > 0
  console.log(`main: ${main} / このPR: ${next}`)
  if (!newer) {
    console.error('版が main より新しくありません。最新の main を取り込んでから node scripts/bump-version.mjs を実行してください。')
    process.exit(1)
  }
}
