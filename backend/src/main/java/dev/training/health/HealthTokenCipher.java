package dev.training.health;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

// 外部サービスのトークンを、サーバーの鍵（AES-256-GCM）で暗号化してDBに保存する。
// 鍵（環境変数 HEALTH_TOKEN_KEY、32バイトをBase64にした文字列）が無いときは、連携の機能を使えない
@Component
public class HealthTokenCipher {
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;

    private final SecretKeySpec key;
    private final SecureRandom random = new SecureRandom();

    public HealthTokenCipher(@Value("${trainingapp.health.token-key:}") String base64Key) {
        this.key = parse(base64Key);
    }

    public boolean isConfigured() {
        return key != null;
    }

    // 暗号文は「12バイトのIV + 暗号文+認証タグ」をBase64にした文字列
    public String encrypt(String plain) {
        requireKey();
        try {
            byte[] iv = new byte[IV_BYTES];
            random.nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
            byte[] encrypted = cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            return Base64.getEncoder().encodeToString(ByteBuffer.allocate(iv.length + encrypted.length).put(iv).put(encrypted).array());
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("トークンを暗号化できません", e);
        }
    }

    public String decrypt(String encoded) {
        requireKey();
        try {
            byte[] all = Base64.getDecoder().decode(encoded);
            if (all.length <= IV_BYTES) {
                throw new IllegalArgumentException("暗号文が短すぎます");
            }
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, all, 0, IV_BYTES));
            return new String(cipher.doFinal(all, IV_BYTES, all.length - IV_BYTES), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException e) {
            // 鍵の違い・改ざんでは認証タグが合わない
            throw new IllegalStateException("トークンを復号できません（鍵が変わった可能性があります）", e);
        }
    }

    private void requireKey() {
        if (key == null) {
            throw new IllegalStateException("HEALTH_TOKEN_KEY が設定されていません");
        }
    }

    private static SecretKeySpec parse(String base64Key) {
        if (base64Key == null || base64Key.isBlank()) {
            return null;
        }
        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(base64Key.trim());
        } catch (IllegalArgumentException e) {
            throw new IllegalStateException("HEALTH_TOKEN_KEY はBase64の文字列にしてください", e);
        }
        if (bytes.length != 32) {
            throw new IllegalStateException("HEALTH_TOKEN_KEY は32バイト（Base64で44文字）にしてください");
        }
        return new SecretKeySpec(bytes, "AES");
    }
}
