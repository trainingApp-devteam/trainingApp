package dev.training.web;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import org.junit.jupiter.api.Test;

class ExerciseNameMatcherTest {
    private static final List<ExerciseNameMatcher.Exercise> CATALOG = List.of(
            exercise(1, "ベンチプレス", "bench_press"),
            exercise(2, "ラットプルダウン", "lat_pulldown"),
            exercise(3, "ディップス・チンニングマシン", "dips_chinning"),
            exercise(4, "スクワット", "squat"),
            exercise(5, "スミスマシン", "smith_machine"),
            exercise(6, "オーバーヘッドプレス", "overhead_press"),
            exercise(7, "トレッドミル", "treadmill"),
            exercise(8, "背筋台", "hyperextension_bench"),
            exercise(9, "ヒップアブダクション・アダクション", "hip_abduction_adduction"),
            exercise(10, "ストレッチ", "stretching"),
            exercise(11, "トランクローテーション", "trunk_rotation"));

    @Test
    void matchesNamesWrittenInChat() {
        assertEquals("ベンチプレス", name("ベンチプレス"));
        assertEquals("ベンチプレス", name("べんちぷれす"));
        assertEquals("ベンチプレス", name(" ﾍﾞﾝﾁﾌﾟﾚｽ "));
        assertEquals("ベンチプレス", name("ベンチ"));
        assertEquals("ベンチプレス", name("Bench Press"));
        assertEquals("ベンチプレス", name("インクラインベンチプレス"));
        assertEquals("ディップス・チンニングマシン", name("懸垂"));
        assertEquals("ディップス・チンニングマシン", name("ディップス チンニングマシン"));
        assertEquals("ラットプルダウン", name("ラットプル"));
        assertEquals("オーバーヘッドプレス", name("ショルダープレス"));
        assertEquals("トレッドミル", name("ランニングマシン"));
        assertEquals("ストレッチ", name("ストレッチ"));
        assertEquals("背筋台", name("背筋"));
        assertEquals("トランクローテーション", name("トランクローテーション"));
        assertEquals("トランクローテーション", name("ロータリートーソ"));
        assertEquals("トランクローテーション", name("Torso Rotation"));
    }

    @Test
    void keepsTheMovementAsANoteForMachinesWithTwoMovements() {
        ExerciseNameMatcher.Result adduction = ExerciseNameMatcher.match("アダクション", CATALOG);
        assertEquals("ヒップアブダクション・アダクション", adduction.match().name());
        assertEquals("アダクション", adduction.noteHint());
        assertEquals("アブダクション", ExerciseNameMatcher.match("アブダクション", CATALOG).noteHint());
        ExerciseNameMatcher.Result obliques = ExerciseNameMatcher.match("背筋 腹斜筋", CATALOG);
        assertEquals("背筋台", obliques.match().name());
        assertEquals("腹斜筋", obliques.noteHint());
        assertEquals(null, ExerciseNameMatcher.match("ベンチ", CATALOG).noteHint());
    }

    @Test
    void returnsCandidatesInsteadOfGuessing() {
        ExerciseNameMatcher.Result unknown = ExerciseNameMatcher.match("デッドリフト", CATALOG);
        assertFalse(unknown.found());
        assertEquals(CATALOG.size(), unknown.candidates().size());

        // 2つの種目名を含む書き方は決めない
        ExerciseNameMatcher.Result ambiguous = ExerciseNameMatcher.match("スミスマシンスクワット", CATALOG);
        assertFalse(ambiguous.found());
        assertTrue(ambiguous.candidates().stream().map(ExerciseNameMatcher.Exercise::name).toList()
                .containsAll(List.of("スミスマシン", "スクワット")));

        assertFalse(ExerciseNameMatcher.match("", CATALOG).found());
        assertFalse(ExerciseNameMatcher.match("プ", CATALOG).found());
    }

    private static String name(String input) {
        ExerciseNameMatcher.Result result = ExerciseNameMatcher.match(input, CATALOG);
        assertTrue(result.found(), input);
        return result.match().name();
    }

    private static ExerciseNameMatcher.Exercise exercise(long id, String name, String code) {
        return new ExerciseNameMatcher.Exercise(id, name, code, "", "REP", true);
    }
}
