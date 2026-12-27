package dev.training.health;

// Google の認証サーバー（OAuth 2.0）との通信。テストでは、通信しない実装に差し替える
public interface GoogleHealthClient {
    // 認可コードを、アクセストークンとリフレッシュトークンに交換する。scope は、利用者が許可した範囲（スペース区切り）
    TokenResponse exchangeCode(String code, String redirectUri);

    // リフレッシュトークンから、新しいアクセストークンを得る。リフレッシュトークンが無効なら GoogleAuthException
    String refreshAccessToken(String refreshToken);

    // トークンを失効させる。失敗しても、呼び出し側は処理を続ける（解除は、こちらの保存分を消すことで完了する）
    void revoke(String token);

    record TokenResponse(String accessToken, String refreshToken, String scope) {
    }

    // Google の認証サーバーが、要求を拒否した（認可コードが無効、リフレッシュトークンが失効したなど）
    class GoogleAuthException extends RuntimeException {
        public GoogleAuthException(String message, Throwable cause) {
            super(message, cause);
        }
    }
}
