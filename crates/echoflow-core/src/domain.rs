use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Lifecycle state of a Dictation Session owned by `DictationController`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SessionState {
    Idle,
    Connecting,
    Listening,
    Finalizing,
    Delivering,
    Error {
        message: String,
    },
    FallbackNotice {
        final_transcript: String,
        reason: String,
    },
}

/// Status reflected by the native system tray icon and menu.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrayStatus {
    Idle,
    Listening,
    MissingCredential,
    Error,
}

/// How the Final Transcript of a Dictation Session was delivered.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DeliveryMode {
    TextInsertion,
    FallbackDelivery,
    Aborted,
}

/// Audio input device descriptor exposed to Settings and the system tray.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AudioDeviceInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

/// Active desktop display server / OS environment.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DisplayServer {
    MacOs,
    Windows,
    LinuxX11,
    LinuxWayland,
    Unknown,
}

/// OS permission probe state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PermissionStatus {
    Granted,
    Denied,
    NotDetermined,
    NotApplicable,
}

/// Probed OS capabilities for onboarding, permissions, and Linux Wayland fallback.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlatformCapabilities {
    pub display_server: DisplayServer,
    pub microphone_permission: PermissionStatus,
    pub accessibility_permission: PermissionStatus,
    pub supports_global_hotkey: bool,
    pub supports_text_insertion: bool,
    pub wayland_helpers: Vec<String>,
    pub secret_service_available: bool,
}

impl Default for PlatformCapabilities {
    fn default() -> Self {
        Self {
            display_server: DisplayServer::Unknown,
            microphone_permission: PermissionStatus::Granted,
            accessibility_permission: PermissionStatus::Granted,
            supports_global_hotkey: true,
            supports_text_insertion: true,
            wayland_helpers: Vec::new(),
            secret_service_available: true,
        }
    }
}

/// Text-only local record of a completed Dictation Session (never stores raw audio).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HistoryEntry {
    pub id: String,
    pub final_transcript: String,
    pub created_at_utc: String,
    pub duration_ms: u64,
    pub was_partial: bool,
    pub delivery_mode: DeliveryMode,
}

/// User-managed term for Gemini recognition biasing (cap: 1,000 entries).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VocabularyEntry {
    pub id: String,
    pub term: String,
    pub created_at_utc: String,
}

/// Hard cap on Custom Vocabulary entries (ADR / Issue #5).
pub const MAX_VOCABULARY_TERMS: usize = 1000;

/// Minimum allowed history retention period in days.
pub const MIN_HISTORY_RETENTION_DAYS: u32 = 1;

/// Maximum allowed history retention period in days.
pub const MAX_HISTORY_RETENTION_DAYS: u32 = 3650;

/// Current schema version for JSON settings & vocabulary export/import.
pub const SETTINGS_EXPORT_SCHEMA_VERSION: u32 = 1;

/// Curated primary language options for a Dictation Session.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum PrimaryLanguage {
    #[default]
    #[serde(rename = "auto")]
    Auto,
    #[serde(rename = "zh-TW")]
    ZhTw,
    #[serde(rename = "zh-HK")]
    ZhHk,
    #[serde(rename = "zh-CN")]
    ZhCn,
    #[serde(rename = "en-US")]
    EnUs,
    #[serde(rename = "ja-JP")]
    JaJp,
    #[serde(rename = "ko-KR")]
    KoKr,
}

impl PrimaryLanguage {
    /// Returns the BCP-47 / configuration string representation.
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Auto => "auto",
            Self::ZhTw => "zh-TW",
            Self::ZhHk => "zh-HK",
            Self::ZhCn => "zh-CN",
            Self::EnUs => "en-US",
            Self::JaJp => "ja-JP",
            Self::KoKr => "ko-KR",
        }
    }

    /// Parses a stored or configured primary language code.
    pub fn from_code(code: &str) -> Result<Self, DictationError> {
        match code.trim() {
            "auto" => Ok(Self::Auto),
            "zh-TW" => Ok(Self::ZhTw),
            "zh-HK" => Ok(Self::ZhHk),
            "zh-CN" => Ok(Self::ZhCn),
            "en-US" => Ok(Self::EnUs),
            "ja-JP" => Ok(Self::JaJp),
            "ko-KR" => Ok(Self::KoKr),
            other => Err(DictationError::InvalidInput(format!(
                "unsupported primary language '{other}'"
            ))),
        }
    }
}

/// User preference for Dictation Language and optional English code-switching.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct DictationLanguage {
    pub primary_language: PrimaryLanguage,
    pub allow_english_code_switching: bool,
}

impl Default for DictationLanguage {
    fn default() -> Self {
        Self {
            primary_language: PrimaryLanguage::Auto,
            allow_english_code_switching: true,
        }
    }
}

impl DictationLanguage {
    /// Computes the ordered `languageCodes` list for `gemini-3.5-transcribe-live`.
    pub fn language_codes(&self) -> Vec<String> {
        match self.primary_language {
            PrimaryLanguage::Auto => Vec::new(),
            PrimaryLanguage::EnUs => vec!["en-US".to_string()],
            other => {
                let mut codes = vec![other.as_str().to_string()];
                if self.allow_english_code_switching {
                    codes.push("en-US".to_string());
                }
                codes
            }
        }
    }

    /// Derives the initial default `DictationLanguage` from an optional OS locale string.
    pub fn from_locale(locale: Option<&str>) -> Self {
        let Some(raw) = locale else {
            return Self::default();
        };

        let normalized = raw
            .split(['.', '@'])
            .next()
            .unwrap_or("")
            .trim()
            .replace('_', "-")
            .to_ascii_lowercase();

        let primary_language = if normalized == "zh-hk" || normalized == "zh-hant-hk" {
            PrimaryLanguage::ZhHk
        } else if normalized == "zh-tw" || normalized == "zh-hant-tw" || normalized == "zh-hant" {
            PrimaryLanguage::ZhTw
        } else {
            PrimaryLanguage::Auto
        };

        Self {
            primary_language,
            allow_english_code_switching: true,
        }
    }

    /// Derives the initial default `DictationLanguage` from the current OS environment.
    pub fn from_system_locale() -> Self {
        let locale = ["LC_ALL", "LC_MESSAGES", "LANG"]
            .into_iter()
            .find_map(|key| std::env::var(key).ok().filter(|val| !val.trim().is_empty()));
        Self::from_locale(locale.as_deref())
    }
}

/// Non-secret local application preferences.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppPreferences {
    pub push_to_talk_hotkey: String,
    pub microphone_id: Option<String>,
    pub restore_clipboard: bool,
    pub clipboard_restore_delay_ms: u64,
    pub history_retention_days: u32,
    #[serde(default)]
    pub dictation_language: DictationLanguage,
}

/// Versioned JSON export/import payload for non-secret preferences and Custom Vocabulary.
///
/// Explicitly excludes Provider Credential and History Entry records (ADR-0004).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SettingsExportPayload {
    pub schema_version: u32,
    pub exported_at_utc: String,
    pub preferences: AppPreferences,
    pub vocabulary: Vec<String>,
}

impl Default for AppPreferences {
    fn default() -> Self {
        Self {
            push_to_talk_hotkey: "Alt+Space".to_string(),
            microphone_id: None,
            restore_clipboard: true,
            clipboard_restore_delay_ms: 150,
            history_retention_days: 30,
            dictation_language: DictationLanguage::default(),
        }
    }
}

/// Structured diagnostic event emitted for fail-open / degraded paths.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StructuredLogEvent {
    pub status: String,
    pub component: String,
    pub message: String,
    pub cause: Option<String>,
}

/// Observable events broadcast by `DictationController` to the Overlay Pill, Settings, and Tray.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ControllerEvent {
    StateChanged {
        state: SessionState,
    },
    DraftTranscriptUpdated {
        draft_transcript: String,
    },
    FinalTranscriptReady {
        final_transcript: String,
        delivery_mode: DeliveryMode,
    },
    AudioLevelUpdated {
        rms: f32,
    },
    SessionWarning {
        seconds_remaining: u64,
    },
    ErrorOccurred {
        message: String,
    },
    FallbackDeliveryNoticed {
        final_transcript: String,
        reason: String,
    },
    TrayStatusChanged {
        status: TrayStatus,
    },
}

/// Domain errors across the Rust Core.
#[derive(Debug, Error)]
pub enum DictationError {
    #[error("a Dictation Session is already active")]
    SessionAlreadyActive,

    #[error("no active Dictation Session")]
    NoActiveSession,

    #[error("Provider Credential is missing")]
    MissingProviderCredential,

    #[error("unauthorized Provider Credential: {0}")]
    UnauthorizedProviderCredential(String),

    #[error("audio capture failed: {0}")]
    AudioCaptureFailed(String),

    #[error("transcription transport failed: {0}")]
    TranscriptionTransportFailed(String),

    #[error("clipboard operation failed: {0}")]
    ClipboardFailed(String),

    #[error("Text Insertion failed: {0}")]
    TextInsertionFailed(String),

    #[error("credential store error: {0}")]
    CredentialStoreFailed(String),

    #[error("local store error: {0}")]
    StorageFailed(String),

    #[error("invalid input: {0}")]
    InvalidInput(String),
}
