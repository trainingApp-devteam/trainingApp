// APIがエラー応答を返した。通信できなかった場合（TypeError）と区別するために、状態コードを持つ
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

export const isAuthError = (error: unknown) => error instanceof ApiError && error.status === 401

// サーバーが答えられない状態（通信できない・更新で再起動中・起動待ち）。ログインが切れたとは限らない
export const isServerUnavailable = (error: unknown) => error instanceof TypeError || (error instanceof ApiError && error.status >= 500)
