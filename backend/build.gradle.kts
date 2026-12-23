plugins {
    java
    id("org.springframework.boot") version "3.5.16"
    id("io.spring.dependency-management") version "1.1.7"
}

group = "dev.training"
version = "1.0.0"

java {
    toolchain {
        languageVersion = JavaLanguageVersion.of(25)
    }
}

repositories {
    mavenCentral()
}

dependencies {
    implementation("org.springframework.boot:spring-boot-starter-web")
    implementation("org.springframework.boot:spring-boot-starter-security")
    implementation("org.springframework.boot:spring-boot-starter-jdbc")
    implementation("org.springframework.boot:spring-boot-starter-validation")
    implementation("org.springframework.boot:spring-boot-starter-actuator")
    implementation("org.springdoc:springdoc-openapi-starter-webmvc-api:2.8.9")
    implementation("org.flywaydb:flyway-core")
    implementation("org.springframework.session:spring-session-jdbc")
    implementation("org.flywaydb:flyway-database-postgresql")
    runtimeOnly("org.postgresql:postgresql")
    runtimeOnly("com.h2database:h2")
    testImplementation("org.springframework.boot:spring-boot-starter-test")
    testImplementation("org.springframework.security:spring-security-test")
    // Gradle 9 は JUnit Platform ランチャーを自動で読み込まないため、明示する
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
    // 統合テストを実際のPostgreSQLで実行する（Docker不要。H2のPostgreSQL互換モードでは検出できない非互換を防ぐ）
    testImplementation("io.zonky.test:embedded-postgres:2.1.0")
}

tasks.withType<Test> {
    useJUnitPlatform()
}

// plain JARを作らず、Dockerfileの COPY build/libs/*.jar を単一ファイルにする
tasks.named<Jar>("jar") {
    enabled = false
}
