package dev.training;

import io.zonky.test.db.postgres.embedded.EmbeddedPostgres;
import java.io.IOException;
import org.springframework.test.context.DynamicPropertyRegistry;

// 統合テスト用の実PostgreSQL（組み込み、Docker不要）。テストJVMで1つだけ起動し、全テストクラスで共有する
final class PostgresTestDatabase {
    private static EmbeddedPostgres postgres;

    private PostgresTestDatabase() {
    }

    // dev プロファイルのH2設定を、起動した PostgreSQL への接続で上書きする（Flyway も同じDBへ適用する）
    static void register(DynamicPropertyRegistry registry) {
        EmbeddedPostgres database = start();
        registry.add("spring.datasource.url", () -> database.getJdbcUrl("postgres", "postgres"));
        registry.add("spring.datasource.username", () -> "postgres");
        registry.add("spring.datasource.password", () -> "");
        registry.add("spring.datasource.driver-class-name", () -> "org.postgresql.Driver");
    }

    private static synchronized EmbeddedPostgres start() {
        if (postgres == null) {
            try {
                postgres = EmbeddedPostgres.builder().start();
            } catch (IOException e) {
                throw new IllegalStateException("テスト用PostgreSQLを起動できません", e);
            }
            Runtime.getRuntime().addShutdownHook(new Thread(() -> {
                try {
                    postgres.close();
                } catch (IOException ignored) {
                    // 終了時の後始末なので無視する
                }
            }));
        }
        return postgres;
    }
}
