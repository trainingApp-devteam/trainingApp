package dev.training;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.training.health.HealthTokenCipher;
import java.util.Base64;
import org.junit.jupiter.api.Test;

class HealthTokenCipherTest {
    // 0x00〜0x1f の32バイト
    private static final String KEY = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=";
    private static final String OTHER_KEY = "HyAhIiMkJSYnKCkqKywtLi8wMTIzNDU2Nzg5Ojs8PT4=";

    @Test
    void decryptsWhatItEncryptedAndDoesNotKeepThePlainText() {
        HealthTokenCipher cipher = new HealthTokenCipher(KEY);

        String encrypted = cipher.encrypt("1//refresh-token-value");

        assertFalse(encrypted.contains("refresh-token-value"));
        assertEquals("1//refresh-token-value", cipher.decrypt(encrypted));
    }

    @Test
    void usesANewRandomIvEveryTime() {
        HealthTokenCipher cipher = new HealthTokenCipher(KEY);

        assertNotEquals(cipher.encrypt("same"), cipher.encrypt("same"));
    }

    @Test
    void failsToDecryptWithAnotherKeyOrAfterTampering() {
        String encrypted = new HealthTokenCipher(KEY).encrypt("secret");

        assertThrows(IllegalStateException.class, () -> new HealthTokenCipher(OTHER_KEY).decrypt(encrypted));
        byte[] bytes = Base64.getDecoder().decode(encrypted);
        bytes[bytes.length - 1] ^= 1;
        String tampered = Base64.getEncoder().encodeToString(bytes);
        assertThrows(IllegalStateException.class, () -> new HealthTokenCipher(KEY).decrypt(tampered));
    }

    @Test
    void isNotConfiguredWithoutAKeyAndRefusesToWork() {
        HealthTokenCipher cipher = new HealthTokenCipher("");

        assertFalse(cipher.isConfigured());
        assertThrows(IllegalStateException.class, () -> cipher.encrypt("x"));
        assertTrue(new HealthTokenCipher(KEY).isConfigured());
    }

    @Test
    void rejectsAKeyOfTheWrongSizeOrFormat() {
        assertThrows(IllegalStateException.class, () -> new HealthTokenCipher(Base64.getEncoder().encodeToString(new byte[16])));
        assertThrows(IllegalStateException.class, () -> new HealthTokenCipher("not base64 !!"));
    }
}
