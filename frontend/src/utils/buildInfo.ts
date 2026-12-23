// この画面の版。vite.config.js がビルドの時点の値を埋め込む（テストは vitest.config.ts の値）。
// 番号は package.json の version、commit は短いコミットハッシュ（取得できないときは空）
declare const __APP_VERSION__: string
declare const __APP_COMMIT__: string

export const APP_VERSION: string = __APP_VERSION__
export const APP_COMMIT: string = __APP_COMMIT__
