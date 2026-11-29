import { useEffect, useState } from "react";
import {
  getPlatformCapabilities,
  getPreferences,
  saveGeneralSettings,
  type PlatformCapabilities,
  type PrimaryLanguage,
} from "../ipc/tauri";

const DICTATION_LANGUAGE_OPTIONS: ReadonlyArray<{
  value: PrimaryLanguage;
  label: string;
}> = [
  { value: "auto", label: "自動偵測" },
  { value: "zh-TW", label: "繁體中文（台灣）" },
  { value: "zh-HK", label: "繁體中文（香港）" },
  { value: "zh-CN", label: "簡體中文" },
  { value: "en-US", label: "English" },
  { value: "ja-JP", label: "日本語" },
  { value: "ko-KR", label: "한국어" },
];

const MODIFIER_NAMES = new Set(["ctrl", "control", "alt", "option", "opt", "shift", "meta", "cmd", "command", "super", "win"]);
const RESERVED_BINDINGS = new Set([
  "Ctrl+C",
  "Ctrl+V",
  "Ctrl+X",
  "Ctrl+A",
  "Ctrl+Z",
  "Ctrl+Q",
  "Ctrl+W",
  "Ctrl+Alt+Delete",
  "Meta+C",
  "Meta+V",
  "Meta+X",
  "Meta+A",
  "Meta+Z",
  "Meta+Q",
  "Meta+W",
  "Meta+Tab",
  "Meta+Space",
  "Alt+F4",
  "Alt+Tab",
]);

function normalizePrimaryKeyName(raw: string): string | null {
  const lower = raw.toLowerCase();
  if (lower === " " || lower === "space" || lower === "spacebar") return "Space";
  if (lower === "escape" || lower === "esc") return "Escape";
  if (lower === "enter" || lower === "return") return "Enter";
  if (lower === "tab") return "Tab";
  if (lower === "backspace") return "Backspace";
  if (lower === "delete" || lower === "del") return "Delete";
  if (lower === "insert" || lower === "ins") return "Insert";
  if (lower === "home") return "Home";
  if (lower === "end") return "End";
  if (lower === "pageup" || lower === "pgup") return "PageUp";
  if (lower === "pagedown" || lower === "pgdn") return "PageDown";
  if (lower === "arrowup" || lower === "up") return "Up";
  if (lower === "arrowdown" || lower === "down") return "Down";
  if (lower === "arrowleft" || lower === "left") return "Left";
  if (lower === "arrowright" || lower === "right") return "Right";
  if (/^[a-z0-9]$/.test(lower)) return lower.toUpperCase();
  if (/^f([1-9]|1[0-9]|2[0-4])$/.test(lower)) return lower.toUpperCase();
  return null;
}

export function validateHotkeyBinding(binding: string): {
  normalized?: string;
  error?: string;
} {
  const trimmed = binding.trim();
  if (!trimmed) {
    return { error: "Push-to-Talk Hotkey cannot be empty." };
  }

  const parts = trimmed.split("+").map((p) => p.trim());
  if (parts.some((p) => p.length === 0)) {
    return { error: "Push-to-Talk Hotkey contains an empty key token." };
  }

  const modifiers = new Set<string>();
  let primaryKey: string | null = null;

  for (const part of parts) {
    const lower = part.toLowerCase();
    if (MODIFIER_NAMES.has(lower)) {
      if (lower === "ctrl" || lower === "control") modifiers.add("Ctrl");
      else if (lower === "alt" || lower === "option" || lower === "opt")
        modifiers.add("Alt");
      else if (lower === "shift") modifiers.add("Shift");
      else modifiers.add("Meta");
    } else {
      const normalizedKey = normalizePrimaryKeyName(part);
      if (!normalizedKey) {
        return { error: `Unrecognized key "${part}" in Push-to-Talk Hotkey.` };
      }
      if (primaryKey !== null) {
        return { error: "Push-to-Talk Hotkey cannot have multiple primary keys." };
      }
      primaryKey = normalizedKey;
    }
  }

  if (!primaryKey) {
    return { error: "Push-to-Talk Hotkey must include a primary key." };
  }

  if (primaryKey === "Escape") {
    return {
      error: "Escape is reserved for cancelling an active Dictation Session.",
    };
  }

  const orderedModifiers = ["Ctrl", "Alt", "Shift", "Meta"].filter((m) =>
    modifiers.has(m),
  );
  const canonical = [...orderedModifiers, primaryKey].join("+");

  if (RESERVED_BINDINGS.has(canonical)) {
    return {
      error: `Push-to-Talk Hotkey "${canonical}" is reserved by the OS or application.`,
    };
  }

  return { normalized: canonical };
}

function formatKeyEventToBinding(e: KeyboardEvent): string | null {
  const key = e.key;
  if (
    key === "Control" ||
    key === "Alt" ||
    key === "Shift" ||
    key === "Meta"
  ) {
    return null;
  }

  const primary =
    e.code === "Space" ? "Space" : normalizePrimaryKeyName(key);
  if (!primary) return null;

  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (e.metaKey) parts.push("Meta");
  parts.push(primary);
  return parts.join("+");
}

const MIN_HISTORY_RETENTION_DAYS = 1;
const MAX_HISTORY_RETENTION_DAYS = 3650;

export function GeneralSettingsTab() {
  const [hotkey, setHotkey] = useState("Alt+Space");
  const [restoreClipboard, setRestoreClipboard] = useState(true);
  const [restoreDelayMs, setRestoreDelayMs] = useState(150);
  const [historyRetentionDays, setHistoryRetentionDays] = useState(30);
  const [primaryLanguage, setPrimaryLanguage] =
    useState<PrimaryLanguage>("auto");
  const [allowEnglishCodeSwitching, setAllowEnglishCodeSwitching] =
    useState(true);
  const [isRecording, setIsRecording] = useState(false);
  const [capabilities, setCapabilities] = useState<PlatformCapabilities | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [prefs, caps] = await Promise.all([
          getPreferences(),
          getPlatformCapabilities(),
        ]);
        if (!active) return;
        setHotkey(prefs.push_to_talk_hotkey);
        setRestoreClipboard(prefs.restore_clipboard);
        setRestoreDelayMs(prefs.clipboard_restore_delay_ms);
        setHistoryRetentionDays(prefs.history_retention_days);
        setPrimaryLanguage(prefs.dictation_language?.primary_language ?? "auto");
        setAllowEnglishCodeSwitching(
          prefs.dictation_language?.allow_english_code_switching ?? true,
        );
        setCapabilities(caps);
      } catch (err) {
        if (!active) return;
        setError(String(err));
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isRecording) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === "Escape") {
        setIsRecording(false);
        return;
      }

      const candidate = formatKeyEventToBinding(e);
      if (!candidate) return;

      const validation = validateHotkeyBinding(candidate);
      setIsRecording(false);
      setSavedNotice(null);
      if (validation.error) {
        setError(validation.error);
        return;
      }
      if (validation.normalized) {
        setError(null);
        setHotkey(validation.normalized);
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
    };
  }, [isRecording]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSavedNotice(null);

    const validation = validateHotkeyBinding(hotkey);
    if (validation.error || !validation.normalized) {
      setError(validation.error ?? "Invalid Push-to-Talk Hotkey.");
      return;
    }

    if (
      !Number.isInteger(historyRetentionDays) ||
      historyRetentionDays < MIN_HISTORY_RETENTION_DAYS ||
      historyRetentionDays > MAX_HISTORY_RETENTION_DAYS
    ) {
      setError(
        `History retention must be a whole number between ${MIN_HISTORY_RETENTION_DAYS} and ${MAX_HISTORY_RETENTION_DAYS} days.`,
      );
      return;
    }

    setError(null);
    try {
      const updated = await saveGeneralSettings({
        push_to_talk_hotkey: validation.normalized,
        restore_clipboard: restoreClipboard,
        clipboard_restore_delay_ms: restoreDelayMs,
        history_retention_days: historyRetentionDays,
        dictation_language: {
          primary_language: primaryLanguage,
          allow_english_code_switching: allowEnglishCodeSwitching,
        },
      });
      setHotkey(updated.push_to_talk_hotkey);
      setRestoreClipboard(updated.restore_clipboard);
      setRestoreDelayMs(updated.clipboard_restore_delay_ms);
      setHistoryRetentionDays(updated.history_retention_days);
      setPrimaryLanguage(
        updated.dictation_language?.primary_language ?? primaryLanguage,
      );
      setAllowEnglishCodeSwitching(
        updated.dictation_language?.allow_english_code_switching ??
          allowEnglishCodeSwitching,
      );
      setSavedNotice("Settings saved.");
    } catch (err) {
      setError(String(err));
    }
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      {capabilities?.display_server === "linux_wayland" &&
        !capabilities.supports_text_insertion && (
          <div className="rounded-md border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
            Wayland: using Fallback Delivery (clipboard).
          </div>
        )}

      <div className="space-y-2">
        <label
          htmlFor="push-to-talk-hotkey"
          className="block text-sm font-medium text-slate-200"
        >
          Push-to-Talk Hotkey
        </label>
        <div className="flex items-center gap-2">
          <input
            id="push-to-talk-hotkey"
            type="text"
            value={hotkey}
            onChange={(e) => {
              setHotkey(e.target.value);
              setSavedNotice(null);
            }}
            className="w-64 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white focus:border-sky-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              setError(null);
              setSavedNotice(null);
              setIsRecording((prev) => !prev);
            }}
            className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm font-medium text-slate-100 hover:bg-slate-700"
          >
            {isRecording ? "Press keys..." : "Record Hotkey"}
          </button>
        </div>
      </div>

      <div className="space-y-3 border-t border-slate-800 pt-4">
        <div className="space-y-2">
          <label
            htmlFor="dictation-language"
            className="block text-sm font-medium text-slate-200"
          >
            Dictation Language
          </label>
          <select
            id="dictation-language"
            value={primaryLanguage}
            onChange={(e) => {
              setPrimaryLanguage(e.target.value as PrimaryLanguage);
              setSavedNotice(null);
            }}
            className="w-64 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white focus:border-sky-500 focus:outline-none"
          >
            {DICTATION_LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label
            className={`flex items-center gap-2 text-sm ${
              primaryLanguage === "auto" || primaryLanguage === "en-US"
                ? "text-slate-500"
                : "text-slate-200"
            }`}
          >
            <input
              type="checkbox"
              checked={allowEnglishCodeSwitching}
              disabled={
                primaryLanguage === "auto" || primaryLanguage === "en-US"
              }
              onChange={(e) => {
                setAllowEnglishCodeSwitching(e.target.checked);
                setSavedNotice(null);
              }}
              className="h-4 w-4 rounded border-slate-700 bg-slate-900 text-sky-500 disabled:opacity-50"
            />
            <span>允許英文夾雜</span>
          </label>
          {(primaryLanguage === "auto" || primaryLanguage === "en-US") && (
            <p className="pl-6 text-xs text-slate-400">
              「自動偵測」或「English」模式下不適用英文夾雜設定。
            </p>
          )}
        </div>
      </div>

      <div className="space-y-3 border-t border-slate-800 pt-4">
        <label className="flex items-center gap-2 text-sm text-slate-200">
          <input
            type="checkbox"
            checked={restoreClipboard}
            onChange={(e) => {
              setRestoreClipboard(e.target.checked);
              setSavedNotice(null);
            }}
            className="h-4 w-4 rounded border-slate-700 bg-slate-900 text-sky-500"
          />
          <span>Restore clipboard after Text Insertion</span>
        </label>

        {restoreClipboard && (
          <div className="flex items-center gap-2 pl-6 text-xs text-slate-400">
            <label htmlFor="clipboard-restore-delay">Restore delay (ms):</label>
            <input
              id="clipboard-restore-delay"
              type="number"
              min={0}
              max={2000}
              value={restoreDelayMs}
              onChange={(e) => {
                setRestoreDelayMs(Number(e.target.value) || 0);
                setSavedNotice(null);
              }}
              className="w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200"
            />
          </div>
        )}
      </div>

      <div className="space-y-2 border-t border-slate-800 pt-4">
        <label
          htmlFor="history-retention-days"
          className="block text-sm font-medium text-slate-200"
        >
          History retention (days)
        </label>
        <div className="flex items-center gap-2">
          <input
            id="history-retention-days"
            type="number"
            min={MIN_HISTORY_RETENTION_DAYS}
            max={MAX_HISTORY_RETENTION_DAYS}
            value={historyRetentionDays}
            onChange={(e) => {
              setHistoryRetentionDays(Number(e.target.value));
              setSavedNotice(null);
            }}
            className="w-28 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white focus:border-sky-500 focus:outline-none"
          />
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-rose-400">
          {error}
        </p>
      )}
      {savedNotice && (
        <p className="text-sm text-emerald-400">{savedNotice}</p>
      )}

      <div>
        <button
          type="submit"
          className="rounded-md bg-sky-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-sky-500"
        >
          Save Settings
        </button>
      </div>
    </form>
  );
}
