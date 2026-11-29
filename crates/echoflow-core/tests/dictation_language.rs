use echoflow_core::domain::{AppPreferences, DictationLanguage, PrimaryLanguage};
use echoflow_core::gemini::{GeminiClientConfig, GeminiLiveClient};
use echoflow_core::store::{LocalStore, SqliteLocalStore};

#[test]
fn language_codes_maps_primary_and_code_switching_combinations() {
    let auto_on = DictationLanguage {
        primary_language: PrimaryLanguage::Auto,
        allow_english_code_switching: true,
    };
    assert_eq!(auto_on.language_codes(), Vec::<String>::new());

    let auto_off = DictationLanguage {
        primary_language: PrimaryLanguage::Auto,
        allow_english_code_switching: false,
    };
    assert_eq!(auto_off.language_codes(), Vec::<String>::new());

    let en_on = DictationLanguage {
        primary_language: PrimaryLanguage::EnUs,
        allow_english_code_switching: true,
    };
    assert_eq!(en_on.language_codes(), vec!["en-US"]);

    let en_off = DictationLanguage {
        primary_language: PrimaryLanguage::EnUs,
        allow_english_code_switching: false,
    };
    assert_eq!(en_off.language_codes(), vec!["en-US"]);

    let zh_tw_on = DictationLanguage {
        primary_language: PrimaryLanguage::ZhTw,
        allow_english_code_switching: true,
    };
    assert_eq!(zh_tw_on.language_codes(), vec!["zh-TW", "en-US"]);

    let zh_tw_off = DictationLanguage {
        primary_language: PrimaryLanguage::ZhTw,
        allow_english_code_switching: false,
    };
    assert_eq!(zh_tw_off.language_codes(), vec!["zh-TW"]);

    let ja_on = DictationLanguage {
        primary_language: PrimaryLanguage::JaJp,
        allow_english_code_switching: true,
    };
    assert_eq!(ja_on.language_codes(), vec!["ja-JP", "en-US"]);

    let ja_off = DictationLanguage {
        primary_language: PrimaryLanguage::JaJp,
        allow_english_code_switching: false,
    };
    assert_eq!(ja_off.language_codes(), vec!["ja-JP"]);
}

#[test]
fn from_locale_derives_expected_defaults() {
    assert_eq!(
        DictationLanguage::from_locale(Some("zh_TW.UTF-8")),
        DictationLanguage {
            primary_language: PrimaryLanguage::ZhTw,
            allow_english_code_switching: true,
        }
    );
    assert_eq!(
        DictationLanguage::from_locale(Some("zh-Hant")),
        DictationLanguage {
            primary_language: PrimaryLanguage::ZhTw,
            allow_english_code_switching: true,
        }
    );
    assert_eq!(
        DictationLanguage::from_locale(Some("zh-Hant-TW")),
        DictationLanguage {
            primary_language: PrimaryLanguage::ZhTw,
            allow_english_code_switching: true,
        }
    );
    assert_eq!(
        DictationLanguage::from_locale(Some("zh_HK.UTF-8")),
        DictationLanguage {
            primary_language: PrimaryLanguage::ZhHk,
            allow_english_code_switching: true,
        }
    );
    assert_eq!(
        DictationLanguage::from_locale(Some("zh-Hant-HK")),
        DictationLanguage {
            primary_language: PrimaryLanguage::ZhHk,
            allow_english_code_switching: true,
        }
    );
    assert_eq!(
        DictationLanguage::from_locale(Some("en_US.UTF-8")),
        DictationLanguage {
            primary_language: PrimaryLanguage::Auto,
            allow_english_code_switching: true,
        }
    );
    assert_eq!(
        DictationLanguage::from_locale(Some("zh_CN.UTF-8")),
        DictationLanguage {
            primary_language: PrimaryLanguage::Auto,
            allow_english_code_switching: true,
        }
    );
    assert_eq!(
        DictationLanguage::from_locale(None),
        DictationLanguage {
            primary_language: PrimaryLanguage::Auto,
            allow_english_code_switching: true,
        }
    );
}

#[test]
fn app_preferences_deserializes_legacy_json_without_dictation_language() {
    let legacy_json = r#"{
        "push_to_talk_hotkey": "Alt+Space",
        "microphone_id": null,
        "restore_clipboard": true,
        "clipboard_restore_delay_ms": 150,
        "history_retention_days": 30
    }"#;
    let prefs: AppPreferences =
        serde_json::from_str(legacy_json).expect("legacy json should parse");
    assert_eq!(prefs.dictation_language, DictationLanguage::default());
}

#[test]
fn build_setup_json_includes_language_codes_without_altering_system_instruction() {
    let client = GeminiLiveClient::new(GeminiClientConfig::default());
    let vocab = vec!["EchoFlow".to_string(), "UniFFI".to_string()];

    // Non-empty language_codes -> included in inputAudioTranscription.languageCodes
    let json_with_langs = client
        .build_setup_json(&vocab, &["zh-TW".to_string(), "en-US".to_string()])
        .expect("setup json should build");
    let parsed: serde_json::Value = serde_json::from_str(&json_with_langs).unwrap();
    assert_eq!(
        parsed["setup"]["inputAudioTranscription"]["languageCodes"],
        serde_json::json!(["zh-TW", "en-US"])
    );
    assert_eq!(
        parsed["setup"]["systemInstruction"]["parts"][0]["text"],
        "Preferred vocabulary terms: EchoFlow, UniFFI"
    );

    // Empty language_codes (auto) -> omitted from inputAudioTranscription
    let json_auto = client
        .build_setup_json(&[], &[])
        .expect("setup json should build");
    let parsed_auto: serde_json::Value = serde_json::from_str(&json_auto).unwrap();
    assert!(parsed_auto["setup"]["inputAudioTranscription"]
        .get("languageCodes")
        .is_none());
    assert!(parsed_auto["setup"].get("systemInstruction").is_none());
}

#[tokio::test]
async fn sqlite_store_persists_dictation_language_and_exports_imports() {
    let store = SqliteLocalStore::open_in_memory().expect("in-memory store");
    let updated = AppPreferences {
        dictation_language: DictationLanguage {
            primary_language: PrimaryLanguage::ZhTw,
            allow_english_code_switching: false,
        },
        ..AppPreferences::default()
    };
    store.save_preferences(&updated).await.unwrap();

    let loaded = store.get_preferences().await.unwrap();
    assert_eq!(loaded.dictation_language, updated.dictation_language);

    let exported = store.export_settings_json().await.unwrap();
    let fresh_store = SqliteLocalStore::open_in_memory().unwrap();
    fresh_store.import_settings_json(&exported).await.unwrap();
    let imported = fresh_store.get_preferences().await.unwrap();
    assert_eq!(imported.dictation_language, updated.dictation_language);
}

#[tokio::test]
async fn sqlite_store_upgrades_legacy_db_without_language_columns() {
    let db_path = std::env::temp_dir().join(format!(
        "echoflow-legacy-lang-test-{}.sqlite",
        uuid::Uuid::new_v4()
    ));
    {
        let conn = rusqlite::Connection::open(&db_path).unwrap();
        conn.execute_batch(
            "CREATE TABLE preferences (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                push_to_talk_hotkey TEXT NOT NULL,
                microphone_id TEXT,
                restore_clipboard INTEGER NOT NULL,
                clipboard_restore_delay_ms INTEGER NOT NULL,
                history_retention_days INTEGER NOT NULL
            );
            INSERT INTO preferences (
                id, push_to_talk_hotkey, microphone_id, restore_clipboard,
                clipboard_restore_delay_ms, history_retention_days
            ) VALUES (1, 'Ctrl+Shift+Space', NULL, 1, 200, 14);",
        )
        .unwrap();
    }

    let store = SqliteLocalStore::open(&db_path).expect("upgrade legacy db");
    let loaded = store.get_preferences().await.unwrap();
    assert_eq!(loaded.push_to_talk_hotkey, "Ctrl+Shift+Space");
    assert_eq!(loaded.history_retention_days, 14);
    assert_eq!(
        loaded.dictation_language,
        DictationLanguage::from_system_locale()
    );

    let _ = std::fs::remove_file(&db_path);
}
