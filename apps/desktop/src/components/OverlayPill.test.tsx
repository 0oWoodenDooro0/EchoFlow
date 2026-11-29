import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ControllerEvent, SessionState } from "../ipc/tauri";
import { OverlayPill } from "./OverlayPill";

type EventCallback = (event: { payload: ControllerEvent }) => void;

const listeners = new Map<string, EventCallback>();
const invokeMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (eventName: string, cb: EventCallback) => {
    listeners.set(eventName, cb);
    return () => {
      listeners.delete(eventName);
    };
  }),
}));

function emitControllerEvent(payload: ControllerEvent) {
  const cb = listeners.get("echoflow://controller-event");
  if (!cb) {
    throw new Error("Controller event listener not registered");
  }
  act(() => {
    cb({ payload });
  });
}

describe("OverlayPill at Tauri IPC boundary", () => {
  beforeEach(() => {
    listeners.clear();
    invokeMock.mockReset();
    invokeMock.mockResolvedValue({ kind: "idle" } satisfies SessionState);
  });

  it("stays hidden when controller state is Idle", async () => {
    render(<OverlayPill />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("renders Connecting, Listening with live Draft Transcript, Finalizing, and Delivering states", async () => {
    render(<OverlayPill />);
    await act(async () => {
      await Promise.resolve();
    });

    emitControllerEvent({
      type: "state_changed",
      state: { kind: "connecting" },
    });
    expect(screen.getByRole("status")).toHaveTextContent(/connecting/i);

    emitControllerEvent({
      type: "state_changed",
      state: { kind: "listening" },
    });
    emitControllerEvent({
      type: "audio_level_updated",
      rms: 0.65,
    });
    emitControllerEvent({
      type: "draft_transcript_updated",
      draft_transcript: "Hello EchoFlow live draft",
    });

    const pill = screen.getByRole("status");
    expect(pill).toHaveTextContent(/listening/i);
    expect(pill).toHaveTextContent("Hello EchoFlow live draft");

    emitControllerEvent({
      type: "state_changed",
      state: { kind: "finalizing" },
    });
    expect(screen.getByRole("status")).toHaveTextContent(/finalizing/i);

    emitControllerEvent({
      type: "state_changed",
      state: { kind: "delivering" },
    });
    expect(screen.getByRole("status")).toHaveTextContent(/delivering/i);

    emitControllerEvent({
      type: "state_changed",
      state: { kind: "idle" },
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("renders Error and FallbackNotice states clearly", async () => {
    render(<OverlayPill />);
    await act(async () => {
      await Promise.resolve();
    });

    emitControllerEvent({
      type: "state_changed",
      state: {
        kind: "error",
        message: "Provider Credential is missing",
      },
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      "Provider Credential is missing",
    );

    emitControllerEvent({
      type: "state_changed",
      state: {
        kind: "fallback_notice",
        final_transcript: "Copied safely",
        reason: "Text Insertion unavailable on Wayland",
      },
    });
    const pill = screen.getByRole("status");
    expect(pill).toHaveTextContent(/copied to clipboard/i);
    expect(pill).toHaveTextContent("Text Insertion unavailable on Wayland");

    // FallbackNotice stays visible until a new session starts or Idle is emitted.
    emitControllerEvent({
      type: "fallback_delivery_noticed",
      final_transcript: "Copied safely",
      reason: "Text Insertion unavailable on Wayland",
    });
    expect(screen.getByRole("status")).toHaveTextContent(/copied to clipboard/i);

    emitControllerEvent({
      type: "state_changed",
      state: { kind: "connecting" },
    });
    expect(screen.getByRole("status")).toHaveTextContent(/connecting/i);
  });

  it("clamps live waveform RMS audio levels strictly to [0.0, 1.0]", async () => {
    render(<OverlayPill />);
    await act(async () => {
      await Promise.resolve();
    });

    emitControllerEvent({
      type: "state_changed",
      state: { kind: "listening" },
    });

    emitControllerEvent({
      type: "audio_level_updated",
      rms: 1.8,
    });
    const waveform = screen.getByLabelText("Audio waveform");
    expect(waveform).toHaveAttribute("data-rms", "1.00");

    emitControllerEvent({
      type: "audio_level_updated",
      rms: -0.4,
    });
    expect(waveform).toHaveAttribute("data-rms", "0.00");

    emitControllerEvent({
      type: "audio_level_updated",
      rms: 0.5,
    });
    expect(waveform).toHaveAttribute("data-rms", "0.50");
  });

  it("displays the 9:30 countdown warning badge without interrupting Listening or Draft Transcript", async () => {
    render(<OverlayPill />);
    await act(async () => {
      await Promise.resolve();
    });

    emitControllerEvent({
      type: "state_changed",
      state: { kind: "listening" },
    });
    emitControllerEvent({
      type: "draft_transcript_updated",
      draft_transcript: "Still dictating near limit",
    });
    emitControllerEvent({
      type: "session_warning",
      seconds_remaining: 30,
    });

    const pill = screen.getByRole("status");
    expect(pill).toHaveTextContent(/listening/i);
    expect(pill).toHaveTextContent("30s left");
    expect(pill).toHaveTextContent("Still dictating near limit");
    expect(screen.getByLabelText("Audio waveform")).toBeInTheDocument();

    // Subsequent Draft Transcript updates continue displaying alongside the warning badge.
    emitControllerEvent({
      type: "draft_transcript_updated",
      draft_transcript: "Still dictating near limit and continuing",
    });
    expect(pill).toHaveTextContent("30s left");
    expect(pill).toHaveTextContent("Still dictating near limit and continuing");

    // Returning to idle and starting a new session clears the prior warning badge.
    emitControllerEvent({
      type: "state_changed",
      state: { kind: "idle" },
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    emitControllerEvent({
      type: "state_changed",
      state: { kind: "listening" },
    });
    expect(screen.getByRole("status")).not.toHaveTextContent("30s left");
  });

  it("renders error banner on mid-stream disconnect ErrorOccurred and clears countdown badge", async () => {
    render(<OverlayPill />);
    await act(async () => {
      await Promise.resolve();
    });

    emitControllerEvent({
      type: "state_changed",
      state: { kind: "listening" },
    });
    emitControllerEvent({
      type: "session_warning",
      seconds_remaining: 30,
    });
    expect(screen.getByRole("status")).toHaveTextContent("30s left");

    emitControllerEvent({
      type: "error_occurred",
      message:
        "Connection interrupted (socket reset). Partial transcript saved to clipboard and history.",
    });

    const pill = screen.getByRole("status");
    expect(pill).toHaveTextContent(
      "Connection interrupted (socket reset). Partial transcript saved to clipboard and history.",
    );
    expect(pill).not.toHaveTextContent("30s left");
  });

  it("invalidates pill container backgroundColor across repeated Draft Transcript updates", async () => {
    render(<OverlayPill />);
    await act(async () => {
      await Promise.resolve();
    });

    emitControllerEvent({
      type: "state_changed",
      state: { kind: "listening" },
    });
    const pill = screen.getByRole("status");
    const firstBg = pill.style.backgroundColor;

    emitControllerEvent({
      type: "draft_transcript_updated",
      draft_transcript: "測試測試，聽得到嗎？",
    });
    const secondBg = pill.style.backgroundColor;
    expect(secondBg).not.toBe(firstBg);

    emitControllerEvent({
      type: "draft_transcript_updated",
      draft_transcript: "測試測試，聽得到嗎？ 這樣可以嗎？",
    });
    const thirdBg = pill.style.backgroundColor;
    expect(thirdBg).not.toBe(secondBg);
  });
});
