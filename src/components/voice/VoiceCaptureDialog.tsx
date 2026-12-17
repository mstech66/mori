"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "@mui/material";
import {
  AutoAwesomeRounded,
  CheckRounded,
  CloseRounded,
  GraphicEqRounded,
  KeyboardVoiceRounded,
  MicOffRounded,
  RefreshRounded,
  StickyNote2Outlined,
  StopRounded,
  TaskAltRounded,
} from "@mui/icons-material";
import DialogTransition from "@/components/modal/DialogTransition";
import { useAppDispatch, useAppSelector } from "@/store/Index";
import { noteActions } from "@/store/Note";
import { modalActions } from "@/store/Modal";
import { SubtaskItem, taskActions, TaskSection } from "@/store/Task";
import { getLocalGeminiConfig } from "@/lib/geminiClient";
import { formatUserDate, formatUserTime, RECURRENCE_LABELS } from "@/lib/dateTime";
import { generateUuid } from "@/lib/id";
import { triggerHaptic } from "@/lib/haptics";
import { playPencilScribbleSound } from "@/lib/sounds";
import {
  FallbackVoiceNote,
  FallbackVoiceTask,
  parseVoiceTranscriptFallback,
  VoiceSuggestionPayload,
} from "@/lib/voiceFallback";

interface VoiceCaptureDialogProps {
  open: boolean;
  onClose: () => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

const VOICE_PALETTE = [
  "#fbe89d",
  "#cbe5fa",
  "#c4f99b",
  "#dec8fa",
  "#ffd6ba",
  "#b8f2e6",
  "#f8c8dc",
];

interface EditableTaskSuggestion extends FallbackVoiceTask {
  selected: boolean;
}

interface EditableNoteSuggestion extends FallbackVoiceNote {
  selected: boolean;
}

const VoiceCaptureDialog: React.FC<VoiceCaptureDialogProps> = ({
  open,
  onClose,
}) => {
  const dispatch = useAppDispatch();
  const notes = useAppSelector((state) => state.notes.notes);
  const tasks = useAppSelector((state) => state.tasks.tasks);

  const [isListening, setIsListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(true);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [transcript, setTranscript] = useState("");
  const [interimText, setInterimText] = useState("");

  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeNotice, setAnalyzeNotice] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<VoiceSuggestionPayload | null>(null);
  const [editableTasks, setEditableTasks] = useState<EditableTaskSuggestion[]>([]);
  const [editableNote, setEditableNote] = useState<EditableNoteSuggestion | null>(
    null
  );

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const finalTranscriptRef = useRef("");
  const manualStopRef = useRef(false);

  const userTags = useMemo(() => {
    const tagSet = new Set<string>();
    for (const n of notes) {
      if (!n.tag) continue;
      for (const token of n.tag.split(/[\s,;]+/)) {
        const clean = token.trim();
        if (clean) tagSet.add(clean.startsWith("#") ? clean : `#${clean}`);
      }
    }
    for (const t of tasks) {
      for (const tag of t.tags || []) {
        const clean = tag.trim();
        if (clean) tagSet.add(clean.startsWith("#") ? clean : `#${clean}`);
      }
    }
    return Array.from(tagSet).slice(0, 30);
  }, [notes, tasks]);

  const stopListening = useCallback(() => {
    manualStopRef.current = true;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors if already stopped
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
    setInterimText("");
  }, []);

  const analyzeTranscript = useCallback(
    async (textToAnalyze: string) => {
      const cleaned = textToAnalyze.trim();
      if (cleaned.length < 2) return;

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setAnalyzing(true);
      setAnalyzeNotice(null);

      const applyPayload = (payload: VoiceSuggestionPayload, notice?: string) => {
        setSuggestion(payload);
        setEditableTasks(
          payload.tasks.map((t) => ({
            ...t,
            selected:
              payload.recommendedAction === "task" ||
              payload.recommendedAction === "both",
          }))
        );
        setEditableNote(
          payload.note
            ? {
                ...payload.note,
                selected:
                  payload.recommendedAction === "note" ||
                  payload.recommendedAction === "both" ||
                  payload.tasks.length === 0,
              }
            : null
        );
        if (notice) setAnalyzeNotice(notice);
      };

      try {
        const guest = getLocalGeminiConfig();
        const res = await fetch("/api/ai/voice-parse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            transcript: cleaned,
            userTags,
            todayLabel: new Date().toLocaleDateString("en-US", {
              weekday: "short",
              month: "short",
              day: "numeric",
              year: "numeric",
            }),
            guestApiKey: guest.enabled ? guest.apiKey : "",
            guestModel: guest.model,
          }),
        });

        const data = await res.json().catch(() => null);

        if (!res.ok || !data || data.disabled || data.needsApiKey) {
          const fallback = parseVoiceTranscriptFallback(cleaned);
          const notice = data?.needsApiKey
            ? "Using smart local suggestions — add a Gemini API key in Profile for richer AI parsing."
            : data?.disabled
            ? "Gemini AI is disabled — using smart local suggestions."
            : "AI unavailable right now — using smart local suggestions.";
          applyPayload(fallback, notice);
          return;
        }

        const payload: VoiceSuggestionPayload = {
          summary:
            typeof data.summary === "string"
              ? data.summary
              : "Here is what I understood from your voice note.",
          recommendedAction:
            data.recommendedAction === "task" ||
            data.recommendedAction === "note" ||
            data.recommendedAction === "both"
              ? data.recommendedAction
              : "note",
          tasks: Array.isArray(data.tasks) ? data.tasks : [],
          note: data.note ?? null,
          usedFallback: false,
        };
        applyPayload(payload);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        const fallback = parseVoiceTranscriptFallback(cleaned);
        applyPayload(
          fallback,
          "Could not reach AI — using smart local suggestions."
        );
      } finally {
        setAnalyzing(false);
      }
    },
    [userTags]
  );

  const startListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSpeechSupported(false);
      setIsListening(false);
      return;
    }

    setSpeechSupported(true);
    setSpeechError(null);
    manualStopRef.current = false;

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore
      }
    }

    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang =
      typeof navigator !== "undefined" && navigator.language
        ? navigator.language
        : "en-US";

    finalTranscriptRef.current = transcript.trim();

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let interim = "";
      let appendedFinal = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const piece = result[0]?.transcript || "";
        if (result.isFinal) {
          appendedFinal += (appendedFinal ? " " : "") + piece.trim();
        } else {
          interim += piece;
        }
      }

      if (appendedFinal) {
        const combined = [finalTranscriptRef.current, appendedFinal]
          .filter(Boolean)
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
        finalTranscriptRef.current = combined;
        setTranscript(combined);
      }
      setInterimText(interim.trim());
    };

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      if (event.error === "aborted") return;
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setSpeechError(
          "Microphone access was blocked. Allow microphone permission or type below."
        );
      } else if (event.error === "no-speech") {
        setSpeechError("No speech detected. Tap the mic to try again or type below.");
      } else {
        setSpeechError("Voice recognition paused. You can tap the mic or type below.");
      }
      setIsListening(false);
      setInterimText("");
    };

    recognition.onend = () => {
      recognitionRef.current = null;
      setIsListening(false);
      setInterimText("");
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setIsListening(true);
      triggerHaptic("light");
    } catch {
      setIsListening(false);
      setSpeechError("Could not start microphone. You can type your thoughts below.");
    }
  }, [transcript]);

  const handleClose = useCallback(() => {
    stopListening();
    abortControllerRef.current?.abort();
    setTranscript("");
    setInterimText("");
    setSuggestion(null);
    setEditableTasks([]);
    setEditableNote(null);
    setAnalyzeNotice(null);
    setSpeechError(null);
    finalTranscriptRef.current = "";
    onClose();
  }, [onClose, stopListening]);

  // Auto-start listening when dialog opens; clean up on close
  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => {
        const Ctor = getSpeechRecognitionCtor();
        if (Ctor) {
          startListening();
        } else {
          setSpeechSupported(false);
        }
      }, 120);
      return () => clearTimeout(timer);
    } else {
      const timer = setTimeout(() => {
        stopListening();
        abortControllerRef.current?.abort();
      }, 0);
      return () => clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleStopAndAnalyze = () => {
    const combined = [transcript, interimText]
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    stopListening();
    if (combined) {
      setTranscript(combined);
      void analyzeTranscript(combined);
    }
  };

  const handleAddBlankNoteSuggestion = () => {
    const cleaned = transcript.trim();
    if (!cleaned) return;
    setEditableNote({
      title: null,
      content: cleaned,
      tags: [],
      color: "#fbe89d",
      selected: true,
    });
  };

  const handleAddBlankTaskSuggestion = () => {
    const cleaned = transcript.trim();
    if (!cleaned) return;
    setEditableTasks((prev) => [
      ...prev,
      {
        title: cleaned.slice(0, 140),
        section: "today",
        dueDisplay: "Today",
        recurrence: null,
        tags: [],
        subtasks: [],
        selected: true,
      },
    ]);
  };

  const selectedTaskCount = editableTasks.filter(
    (t) => t.selected && t.title.trim()
  ).length;
  const hasSelectedNote = Boolean(
    editableNote?.selected && editableNote.content.trim()
  );
  const totalSelected = selectedTaskCount + (hasSelectedNote ? 1 : 0);

  const handleCreateSelected = () => {
    if (totalSelected === 0) return;

    const now = Date.now();

    editableTasks.forEach((task, idx) => {
      if (!task.selected || !task.title.trim()) return;
      const subtasks: SubtaskItem[] = (task.subtasks || []).map((st, sIdx) => ({
        id: `sub-${now + idx}-${sIdx}-${Math.random().toString(36).slice(2, 6)}`,
        title: st,
        completed: false,
      }));
      dispatch(
        taskActions.addTask({
          title: task.title.trim(),
          section: task.section,
          tags: task.tags,
          subtasks,
          dueDisplay: task.dueDisplay || "Today",
          recurrence: task.recurrence || null,
        })
      );
    });

    if (editableNote && editableNote.selected && editableNote.content.trim()) {
      dispatch(
        noteActions.addNote({
          id: generateUuid(),
          title: editableNote.title?.trim() || null,
          content: editableNote.content.trim(),
          color: editableNote.color || "#fbe89d",
          type: "text",
          tag: editableNote.tags.join(" ") || undefined,
          date: formatUserDate(now),
          time: formatUserTime(now),
          createdAt: now,
          updatedAt: now,
        })
      );
    }

    triggerHaptic("success");
    playPencilScribbleSound();
    handleClose();
  };

  const handleOpenNoteInEditor = () => {
    if (!editableNote) return;
    const now = Date.now();
    handleClose();
    dispatch(
      modalActions.showModal({
        data: {
          title: editableNote.title?.trim() || null,
          content: editableNote.content.trim(),
          color: editableNote.color || "#fbe89d",
          type: "text",
          tag: editableNote.tags.join(" ") || undefined,
          date: formatUserDate(now),
          time: formatUserTime(now),
        },
      })
    );
  };

  const displayTranscript = interimText
    ? [transcript, interimText].filter(Boolean).join(" ")
    : transcript;

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      TransitionComponent={DialogTransition}
      maxWidth="sm"
      fullWidth
      PaperProps={{
        sx: {
          borderRadius: "24px",
          backgroundImage: "none",
          overflow: "hidden",
        },
        className:
          "!bg-white/95 dark:!bg-stone-900/95 backdrop-blur-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xl",
      }}
    >
      <div className="p-5 sm:p-6 flex flex-col gap-4 max-h-[85vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                isListening
                  ? "bg-rose-500/15 text-rose-600 dark:text-rose-400 ring-2 ring-rose-500/30"
                  : "bg-[#fbe89d]/60 dark:bg-amber-400/20 text-stone-800 dark:text-amber-200"
              }`}
            >
              {isListening ? (
                <GraphicEqRounded className="!text-[20px] animate-pulse" />
              ) : (
                <KeyboardVoiceRounded className="!text-[20px]" />
              )}
            </span>
            <div>
              <h2 className="text-[16px] font-bold text-stone-900 dark:text-stone-100 leading-tight">
                Voice Capture
              </h2>
              <p className="text-[12px] text-stone-500 dark:text-stone-400">
                {isListening
                  ? "Listening… speak naturally"
                  : "Say anything — I’ll suggest a note or tasks"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close voice capture"
            className="w-8 h-8 rounded-full flex items-center justify-center text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
          >
            <CloseRounded className="!text-[18px]" />
          </button>
        </div>

        {/* Mic & Live Transcript Area */}
        <div className="rounded-2xl border border-stone-200/80 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/50 p-3.5 flex flex-col gap-3">
          <textarea
            rows={3}
            value={displayTranscript}
            onChange={(e) => {
              finalTranscriptRef.current = e.target.value;
              setTranscript(e.target.value);
              setInterimText("");
            }}
            placeholder={
              speechSupported
                ? "Try: “Remind me to call Alex tomorrow at 3pm and buy coffee beans” or “Idea for weekend trip…”"
                : "Type or paste what you'd like to turn into a note or tasks…"
            }
            className="w-full resize-none bg-transparent text-[14px] leading-relaxed text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none"
          />

          {speechError && (
            <p className="text-[12px] text-amber-700 dark:text-amber-300 bg-amber-100/60 dark:bg-amber-950/40 rounded-xl px-3 py-1.5">
              {speechError}
            </p>
          )}

          {!speechSupported && (
            <p className="text-[12px] text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
              <MicOffRounded className="!text-[15px]" />
              Live speech recognition isn’t supported in this browser, but you can type above and still get smart suggestions.
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-stone-200/60 dark:border-stone-800/80">
            <div className="flex items-center gap-2">
              {speechSupported &&
                (isListening ? (
                  <button
                    type="button"
                    onClick={handleStopAndAnalyze}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold bg-rose-500 text-white hover:bg-rose-600 active:scale-[0.97] transition-all cursor-pointer shadow-sm"
                  >
                    <StopRounded className="!text-[16px]" />
                    Stop &amp; Suggest
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startListening}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900 hover:opacity-90 active:scale-[0.97] transition-all cursor-pointer"
                  >
                    <KeyboardVoiceRounded className="!text-[16px]" />
                    {transcript.trim() ? "Speak more" : "Start listening"}
                  </button>
                ))}
            </div>

            <button
              type="button"
              disabled={analyzing || displayTranscript.trim().length < 2}
              onClick={() => {
                if (isListening) stopListening();
                void analyzeTranscript(displayTranscript);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold bg-[#fbe89d] text-stone-900 hover:brightness-95 disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.97] transition-all cursor-pointer"
            >
              {analyzing ? (
                <RefreshRounded className="!text-[16px] animate-spin" />
              ) : (
                <AutoAwesomeRounded className="!text-[16px]" />
              )}
              {analyzing ? "Analyzing…" : suggestion ? "Re-analyze" : "Suggest"}
            </button>
          </div>
        </div>

        {/* Suggestions Section */}
        {suggestion && (
          <div className="flex flex-col gap-3">
            {/* Summary & recommendation header */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <p className="text-[12.5px] font-medium text-stone-700 dark:text-stone-300">
                {suggestion.summary}
              </p>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300">
                <AutoAwesomeRounded className="!text-[12px]" />
                {suggestion.recommendedAction === "both"
                  ? "Tasks & Note"
                  : suggestion.recommendedAction === "task"
                  ? "Recommended: Tasks"
                  : "Recommended: Note"}
              </span>
            </div>

            {analyzeNotice && (
              <p className="text-[11.5px] text-stone-500 dark:text-stone-400 px-1">
                {analyzeNotice}
              </p>
            )}

            {/* Suggested Tasks */}
            {editableTasks.length > 0 && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11.5px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 flex items-center gap-1">
                    <TaskAltRounded className="!text-[14px]" />
                    Suggested Tasks ({editableTasks.length})
                  </span>
                </div>

                {editableTasks.map((task, idx) => (
                  <div
                    key={idx}
                    className={`rounded-2xl border p-3 transition-colors ${
                      task.selected
                        ? "border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800/70"
                        : "border-stone-200/60 dark:border-stone-800/60 bg-stone-50/40 dark:bg-stone-900/40 opacity-65"
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setEditableTasks((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, selected: !item.selected }
                                : item
                            )
                          )
                        }
                        aria-label={
                          task.selected ? "Deselect task" : "Select task"
                        }
                        className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                          task.selected
                            ? "bg-stone-900 border-stone-900 text-white dark:bg-amber-300 dark:border-amber-300 dark:text-stone-900"
                            : "border-stone-300 dark:border-stone-600"
                        }`}
                      >
                        {task.selected && (
                          <CheckRounded className="!text-[14px]" />
                        )}
                      </button>

                      <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                        <input
                          type="text"
                          value={task.title}
                          onChange={(e) =>
                            setEditableTasks((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, title: e.target.value }
                                  : item
                              )
                            )
                          }
                          className="w-full bg-transparent text-[13.5px] font-medium text-stone-900 dark:text-stone-100 focus:outline-none"
                        />

                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <select
                            value={task.section}
                            onChange={(e) => {
                              const sec = e.target.value as TaskSection;
                              setEditableTasks((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? {
                                        ...item,
                                        section: sec === "overdue" ? "today" : sec,
                                      }
                                    : item
                                )
                              );
                            }}
                            aria-label="Task section"
                            className="rounded-full bg-stone-100 dark:bg-stone-700/70 px-2 py-0.5 text-stone-700 dark:text-stone-200 font-medium focus:outline-none cursor-pointer"
                          >
                            <option value="today">Today</option>
                            <option value="this_week">This week</option>
                            <option value="later">Later</option>
                          </select>

                          {task.dueDisplay && (
                            <span className="rounded-full bg-amber-100/70 dark:bg-amber-900/40 text-amber-900 dark:text-amber-200 px-2 py-0.5 font-medium">
                              {task.dueDisplay}
                            </span>
                          )}

                          {task.recurrence && (
                            <span className="rounded-full bg-sky-100/70 dark:bg-sky-900/40 text-sky-900 dark:text-sky-200 px-2 py-0.5 font-medium">
                              {RECURRENCE_LABELS[task.recurrence]}
                            </span>
                          )}

                          {task.tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 px-2 py-0.5"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>

                        {task.subtasks && task.subtasks.length > 0 && (
                          <ul className="mt-1 pl-2 border-l-2 border-stone-200 dark:border-stone-700 flex flex-col gap-0.5">
                            {task.subtasks.map((st, sIdx) => (
                              <li
                                key={sIdx}
                                className="text-[11.5px] text-stone-600 dark:text-stone-400"
                              >
                                • {st}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Suggested Note */}
            {editableNote && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11.5px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 flex items-center gap-1">
                    <StickyNote2Outlined className="!text-[14px]" />
                    Suggested Note
                  </span>
                  <button
                    type="button"
                    onClick={handleOpenNoteInEditor}
                    className="text-[11.5px] font-medium text-stone-600 dark:text-stone-300 hover:underline cursor-pointer"
                  >
                    Open in editor
                  </button>
                </div>

                <div
                  className={`rounded-2xl border p-3.5 transition-all ${
                    editableNote.selected
                      ? "border-stone-300 dark:border-stone-700"
                      : "border-stone-200/60 dark:border-stone-800/60 opacity-65"
                  }`}
                  style={{
                    backgroundColor: editableNote.selected
                      ? `${editableNote.color}55`
                      : undefined,
                  }}
                >
                  <div className="flex items-start gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setEditableNote((prev) =>
                          prev ? { ...prev, selected: !prev.selected } : null
                        )
                      }
                      aria-label={
                        editableNote.selected ? "Deselect note" : "Select note"
                      }
                      className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        editableNote.selected
                          ? "bg-stone-900 border-stone-900 text-white dark:bg-amber-300 dark:border-amber-300 dark:text-stone-900"
                          : "border-stone-300 dark:border-stone-600"
                      }`}
                    >
                      {editableNote.selected && (
                        <CheckRounded className="!text-[14px]" />
                      )}
                    </button>

                    <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                      <input
                        type="text"
                        value={editableNote.title ?? ""}
                        onChange={(e) =>
                          setEditableNote((prev) =>
                            prev ? { ...prev, title: e.target.value } : null
                          )
                        }
                        placeholder="Note title (optional)"
                        className="w-full bg-transparent text-[13.5px] font-semibold text-stone-900 dark:text-stone-100 placeholder:text-stone-500/70 focus:outline-none"
                      />
                      <textarea
                        rows={3}
                        value={editableNote.content}
                        onChange={(e) =>
                          setEditableNote((prev) =>
                            prev ? { ...prev, content: e.target.value } : null
                          )
                        }
                        className="w-full resize-none bg-transparent text-[13px] leading-relaxed text-stone-800 dark:text-stone-200 focus:outline-none"
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex flex-wrap items-center gap-1">
                          {editableNote.tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full bg-white/70 dark:bg-stone-800/80 text-stone-700 dark:text-stone-300 px-2 py-0.5 text-[11px]"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>

                        <div className="flex items-center gap-1">
                          {VOICE_PALETTE.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() =>
                                setEditableNote((prev) =>
                                  prev ? { ...prev, color: hex } : null
                                )
                              }
                              aria-label={`Select color ${hex}`}
                              className={`w-4 h-4 rounded-full border transition-transform cursor-pointer ${
                                editableNote.color === hex
                                  ? "scale-125 border-stone-800 dark:border-white"
                                  : "border-black/15"
                              }`}
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Quick toggle to also add note or task if one wasn't suggested */}
            <div className="flex flex-wrap items-center gap-2 px-1">
              {!editableNote && (
                <button
                  type="button"
                  onClick={handleAddBlankNoteSuggestion}
                  className="text-[12px] font-medium text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200 cursor-pointer"
                >
                  + Also create as note
                </button>
              )}
              {editableTasks.length === 0 && (
                <button
                  type="button"
                  onClick={handleAddBlankTaskSuggestion}
                  className="text-[12px] font-medium text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200 cursor-pointer"
                >
                  + Also create as task
                </button>
              )}
            </div>

            {/* Footer Create Button */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-200/70 dark:border-stone-800">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 rounded-full text-[13px] font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={totalSelected === 0}
                onClick={handleCreateSelected}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full text-[13px] font-semibold bg-stone-900 text-white dark:bg-amber-300 dark:text-stone-900 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98] transition-all cursor-pointer shadow-sm"
              >
                <CheckRounded className="!text-[16px]" />
                {hasSelectedNote && selectedTaskCount > 0
                  ? `Create ${selectedTaskCount} ${
                      selectedTaskCount === 1 ? "task" : "tasks"
                    } & note`
                  : selectedTaskCount > 0
                  ? `Create ${selectedTaskCount} ${
                      selectedTaskCount === 1 ? "task" : "tasks"
                    }`
                  : hasSelectedNote
                  ? "Create note"
                  : "Select an item"}
              </button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
};

export default VoiceCaptureDialog;
