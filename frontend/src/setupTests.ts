import '@testing-library/jest-dom'
import { clearAll } from './offline/store'

// 端末の控え（テストではメモリ）を、次のテストへ持ち越さない
afterEach(() => clearAll())
