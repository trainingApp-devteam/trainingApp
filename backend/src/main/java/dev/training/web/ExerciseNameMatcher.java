package dev.training.web;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

// チャットで書かれた種目名（「ベンチ」「懸垂」「lat pulldown」など）を標準種目に当てる。
// 当て方: 表記をそろえて完全一致 → よく使う呼び名（別名） → 部分一致が1つだけ。決まらなければ候補を返す
final class ExerciseNameMatcher {
    record Exercise(long id, String name, String code, String category, String recordType, boolean calorieEnabled) {}

    record Result(Exercise match, List<Exercise> candidates) {
        boolean found() {
            return match != null;
        }
    }

    // 別名（表記をそろえた後の文字列）→ 種目コード。標準種目にない種目（デッドリフト等）は載せない
    private static final Map<String, String> ALIASES = Map.ofEntries(
            Map.entry("ベンチ", "bench_press"),
            Map.entry("benchpress", "bench_press"),
            Map.entry("bench", "bench_press"),
            Map.entry("squat", "squat"),
            Map.entry("スクワット", "squat"),
            Map.entry("ラットプル", "lat_pulldown"),
            Map.entry("latpulldown", "lat_pulldown"),
            Map.entry("懸垂", "dips_chinning"),
            Map.entry("チンニング", "dips_chinning"),
            Map.entry("チンアップ", "dips_chinning"),
            Map.entry("プルアップ", "dips_chinning"),
            Map.entry("ディップス", "dips_chinning"),
            Map.entry("ディップ", "dips_chinning"),
            Map.entry("pullup", "dips_chinning"),
            Map.entry("chinup", "dips_chinning"),
            Map.entry("dips", "dips_chinning"),
            Map.entry("ショルダープレス", "overhead_press"),
            Map.entry("ミリタリープレス", "overhead_press"),
            Map.entry("shoulderpress", "overhead_press"),
            Map.entry("overheadpress", "overhead_press"),
            Map.entry("レッグエクステ", "leg_extension"),
            Map.entry("legextension", "leg_extension"),
            Map.entry("legcurl", "leg_curl"),
            Map.entry("legpress", "leg_press"),
            Map.entry("chestpress", "chest_press"),
            Map.entry("ランニングマシン", "treadmill"),
            Map.entry("ルームランナー", "treadmill"),
            Map.entry("treadmill", "treadmill"),
            Map.entry("エアロバイク", "upright_bike"),
            Map.entry("バイク", "upright_bike"),
            Map.entry("ハイパーエクステンション", "hyperextension_bench"),
            Map.entry("ヒップアブダクション", "hip_abduction_adduction"),
            Map.entry("ヒップアダクション", "hip_abduction_adduction"),
            Map.entry("アブダクション", "hip_abduction_adduction"),
            Map.entry("アダクション", "hip_abduction_adduction"),
            Map.entry("デクラインベンチ", "decline_bench"),
            Map.entry("クロストレーナ", "cross_trainer"),
            Map.entry("エリプティカル", "cross_trainer"));

    private ExerciseNameMatcher() {
    }

    static Result match(String input, List<Exercise> catalog) {
        String key = normalize(input);
        if (key.isEmpty()) {
            return new Result(null, catalog);
        }
        for (Exercise exercise : catalog) {
            if (normalize(exercise.name()).equals(key)) {
                return new Result(exercise, List.of());
            }
        }
        String aliasCode = ALIASES.get(key);
        if (aliasCode != null) {
            for (Exercise exercise : catalog) {
                if (aliasCode.equals(exercise.code())) {
                    return new Result(exercise, List.of());
                }
            }
        }
        // 「インクラインベンチプレス」→ベンチプレス、「ラットプルダウンマシン」→ラットプルダウン のような部分一致
        List<Exercise> partial = new ArrayList<>();
        for (Exercise exercise : catalog) {
            String name = normalize(exercise.name());
            if (key.length() >= 2 && (name.contains(key) || key.contains(name))) {
                partial.add(exercise);
            }
        }
        if (partial.size() == 1) {
            return new Result(partial.get(0), List.of());
        }
        return new Result(null, partial.isEmpty() ? catalog : partial);
    }

    // 全角・半角、大文字・小文字、ひらがな・カタカナ、空白や「・」の違いをそろえる
    static String normalize(String value) {
        if (value == null) {
            return "";
        }
        String text = Normalizer.normalize(value, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT);
        StringBuilder result = new StringBuilder();
        text.codePoints().forEach(codePoint -> {
            if (Character.isWhitespace(codePoint) || "・･-_/()（）「」".indexOf(codePoint) >= 0) {
                return;
            }
            // ひらがな（ぁ〜ゖ）をカタカナに
            if (codePoint >= 0x3041 && codePoint <= 0x3096) {
                codePoint += 0x60;
            }
            result.appendCodePoint(codePoint);
        });
        return result.toString();
    }
}
