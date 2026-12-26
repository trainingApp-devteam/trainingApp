package dev.training.health;

import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

// Google の OAuth 2.0 エンドポイントへの実際の通信。接続・読み取りには、時間の上限を付ける（Renderの無料プランで固まらないように）
@Component
public class RestGoogleHealthClient implements GoogleHealthClient {
    private static final String TOKEN_URL = "https://oauth2.googleapis.com/token";
    private static final String REVOKE_URL = "https://oauth2.googleapis.com/revoke";

    private final RestClient http;
    private final String clientId;
    private final String clientSecret;

    public RestGoogleHealthClient(
            @Value("${trainingapp.health.google.client-id:}") String clientId,
            @Value("${trainingapp.health.google.client-secret:}") String clientSecret) {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofSeconds(5));
        factory.setReadTimeout(Duration.ofSeconds(15));
        this.http = RestClient.builder().requestFactory(factory).build();
        this.clientId = clientId;
        this.clientSecret = clientSecret;
    }

    @Override
    public TokenResponse exchangeCode(String code, String redirectUri) {
        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("grant_type", "authorization_code");
        form.add("code", code);
        form.add("redirect_uri", redirectUri);
        form.add("client_id", clientId);
        form.add("client_secret", clientSecret);
        Token token = post(form);
        return new TokenResponse(token.access_token(), token.refresh_token(), token.scope());
    }

    @Override
    public String refreshAccessToken(String refreshToken) {
        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("grant_type", "refresh_token");
        form.add("refresh_token", refreshToken);
        form.add("client_id", clientId);
        form.add("client_secret", clientSecret);
        return post(form).access_token();
    }

    @Override
    public void revoke(String token) {
        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("token", token);
        try {
            http.post().uri(REVOKE_URL).contentType(MediaType.APPLICATION_FORM_URLENCODED).body(form).retrieve().toBodilessEntity();
        } catch (RestClientException ignored) {
            // 失効に失敗しても、こちらの保存分は消す（Googleのアカウント設定から、利用者がアクセスを取り消せる）
        }
    }

    private Token post(MultiValueMap<String, String> form) {
        try {
            Token token = http.post().uri(TOKEN_URL).contentType(MediaType.APPLICATION_FORM_URLENCODED).body(form)
                    .retrieve().body(Token.class);
            if (token == null || token.access_token() == null) {
                throw new GoogleAuthException("Googleからトークンが返りませんでした", null);
            }
            return token;
        } catch (RestClientException e) {
            throw new GoogleAuthException("Googleの認証に失敗しました", e);
        }
    }

    // Googleのレスポンスの項目名（スネークケース）のまま受ける
    @SuppressWarnings("checkstyle:MemberName")
    record Token(String access_token, String refresh_token, String scope) {
    }
}
