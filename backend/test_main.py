"""Pure-logic tests for the FastAPI backend (no network / OpenAI calls).

Run from the backend directory:
    .venv/bin/python -m unittest test_main -v
"""

import unittest

import main


def base_cfg():
    return {
        "voice": "coral", "speak": True, "language": "en-IN", "autoStop": True,
        "learn": False, "input_lang": "en-IN", "target_lang": "kn",
        "level": "beginner", "mode": "tutor", "slow": False,
        "show_translation": True, "show_romanization": True,
        "custom_langs": [],
    }


CUSTOM = {
    "code": "x-tulu", "name": "Tulu", "native": "ತುಳು",
    "stt": "kn-IN", "script": "kannada", "rtl": False,
}


class ParseReplyTests(unittest.TestCase):
    def test_plain_json(self):
        out = main.parse_json_reply(
            '{"reply":"ನಮಸ್ಕಾರ","translation":"Hello","tip":""}',
            keys=("reply", "translation", "romanization", "tip", "correction"),
        )
        self.assertEqual(out["reply"], "ನಮಸ್ಕಾರ")
        self.assertEqual(out["translation"], "Hello")
        self.assertIsNone(out["tip"])
        self.assertIsNone(out["correction"])

    def test_markdown_fence_is_stripped(self):
        out = main.parse_json_reply(
            '```json\n{"reply":"hi"}\n```', keys=("reply", "translation")
        )
        self.assertEqual(out["reply"], "hi")

    def test_invalid_json_falls_back_to_raw_text(self):
        out = main.parse_json_reply("just a sentence", keys=("reply", "translation"))
        self.assertEqual(out["reply"], "just a sentence")

    def test_blank_reply_is_rejected(self):
        out = main.parse_json_reply('{"reply":"  "}', keys=("reply", "translation"))
        self.assertEqual(out["reply"], '{"reply":"  "}')

    def test_non_string_input(self):
        self.assertEqual(main.parse_json_reply(None, keys=("reply",)), {"reply": ""})


class SentenceTests(unittest.TestCase):
    def test_cap_keeps_three_sentences(self):
        text = "One. Two! Three? Four."
        self.assertEqual(main.cap_sentences(text), "One. Two! Three?")

    def test_cap_leaves_short_text_untouched(self):
        self.assertEqual(main.cap_sentences("Only one."), "Only one.")


class ConfigTests(unittest.TestCase):
    def test_accepts_valid_fields(self):
        cfg = base_cfg()
        main.apply_config(cfg, {
            "voice": "nova", "speak": False, "language": "cmn-Hans-CN",
            "autoStop": False, "learn": True, "input_lang": "hi",
            "target_lang": "kn", "level": "advanced", "mode": "practice",
            "slow": True, "show_translation": False, "show_romanization": False,
        })
        self.assertEqual(cfg["voice"], "nova")
        self.assertFalse(cfg["speak"])
        self.assertEqual(cfg["language"], "cmn-Hans-CN")
        self.assertTrue(cfg["learn"])
        self.assertEqual(cfg["input_lang"], "hi")
        self.assertEqual(cfg["level"], "advanced")
        self.assertEqual(cfg["mode"], "practice")
        self.assertTrue(cfg["slow"])
        self.assertFalse(cfg["show_translation"])

    def test_rejects_unknown_values(self):
        cfg = base_cfg()
        before = dict(cfg)
        main.apply_config(cfg, {
            "voice": "not-a-voice", "language": "xx-YY", "level": "expert",
            "mode": "karaoke", "input_lang": "nope", "target_lang": "nope",
        })
        self.assertEqual(cfg, before)

    def test_custom_languages_are_validated(self):
        cfg = base_cfg()
        main.apply_config(cfg, {"custom_langs": [
            CUSTOM,
            {"code": "bad code!", "name": "Nope", "stt": "en-IN", "script": "latin"},
            "not a dict",
        ]})
        self.assertEqual(len(cfg["custom_langs"]), 1)
        self.assertEqual(cfg["custom_langs"][0]["code"], "x-tulu")
        self.assertEqual(cfg["custom_langs"][0]["native"], "ತುಳು")

    def test_custom_language_can_be_selected_in_same_message(self):
        cfg = base_cfg()
        main.apply_config(cfg, {
            "custom_langs": [CUSTOM], "input_lang": "x-tulu", "target_lang": "x-tulu",
        })
        self.assertEqual(cfg["input_lang"], "x-tulu")
        self.assertEqual(cfg["target_lang"], "x-tulu")


class LanguageHelperTests(unittest.TestCase):
    def test_known_langs_includes_custom(self):
        cfg = base_cfg()
        cfg["custom_langs"] = [dict(CUSTOM)]
        self.assertIn("x-tulu", main.known_langs(cfg))
        self.assertIn("kn", main.known_langs(cfg))

    def test_lang_name_and_stt(self):
        cfg = base_cfg()
        cfg["custom_langs"] = [dict(CUSTOM)]
        self.assertEqual(main.lang_name(cfg, "kn"), "Kannada")
        self.assertEqual(main.lang_name(cfg, "x-tulu"), "Tulu")
        self.assertIsNone(main.lang_name(cfg, "??"))
        self.assertEqual(main.stt_code(cfg, "x-tulu"), "kn-IN")

    def test_is_latin(self):
        cfg = base_cfg()
        cfg["custom_langs"] = [dict(CUSTOM), dict(CUSTOM, code="x-latin", script="latin")]
        self.assertTrue(main.is_latin(cfg, "en-IN"))
        self.assertFalse(main.is_latin(cfg, "kn"))
        self.assertFalse(main.is_latin(cfg, "x-tulu"))
        self.assertTrue(main.is_latin(cfg, "x-latin"))

    def test_instructions_use_custom_names_and_practice_mode(self):
        cfg = base_cfg()
        cfg.update({"custom_langs": [dict(CUSTOM)], "input_lang": "x-tulu",
                    "target_lang": "x-tulu", "mode": "tutor"})
        text = main.build_language_instructions(cfg)
        self.assertIn("Mode: practice", text)
        self.assertIn("Reply ONLY in Tulu", text)

    def test_instructions_tutor_mentions_both_languages(self):
        cfg = base_cfg()
        text = main.build_language_instructions(cfg)
        self.assertIn("Mode: tutor", text)
        self.assertIn("Kannada", text)
        self.assertIn("English (India)", text)


class ToolEventTests(unittest.TestCase):
    def test_pairs_call_with_output(self):
        items = [
            {"type": "function_call", "call_id": "c1", "name": "open_website", "arguments": "{}"},
            {"type": "function_call_output", "call_id": "c1", "output": "done"},
        ]
        events = list(main.tool_events(items))
        self.assertEqual(events, [{"name": "open_website", "arguments": "{}", "result": "done"}])

    def test_orphan_output_is_kept(self):
        events = list(main.tool_events([{"type": "function_call_output", "call_id": "x", "output": "ok"}]))
        self.assertEqual(events[0]["name"], "tool")


class HealthTests(unittest.TestCase):
    def test_health_marks_the_app(self):
        health = main.health()
        self.assertTrue(health["ok"])
        self.assertEqual(health["app"], "alexa-ai")
        self.assertIn("model", health)
        self.assertIn("has_key", health)


if __name__ == "__main__":
    unittest.main()
