"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "@mui/material";
import {
  AutoAwesomeRounded,
  CloseRounded,
  KeyboardVoiceRounded,
  MicOffRounded,
  RefreshRounded,
  StickyNote2Outlined,
  StopRounded,
  AddRounded,
  CheckRounded,
} from "@mui/icons-material";
import DialogTransition from "@/components/modal/DialogTransition";
import { TaskCheckbox } from "@/components/tasks/TaskCheckbox";
import { useAppDispatch, useAppSelector } from "@/store/Index";
import { noteActions } from "@/store/Note";
import { modalActions } from "@/store/Modal";
import { SubtaskItem, taskActions, TaskRecurrence, TaskSection } from "@/store/Task";
import {
  formatTagInput,
  getLocalGeminiConfig,
  parseTagList,
} from "@/lib/geminiClient";
import { formatUserDate, formatUserTime, RECURRENCE_LABELS } from "@/lib/dateTime";
import {
  ModernDateTimePicker,
  RepeatLoopIcon,
} from "@/components/tasks/ModernDateTimePicker";
import {
  deriveSectionFromSchedule,
  getThisWeekRemainingDays,
  parseScheduleFromDueDisplay,
  resolveDueDisplayFromSchedule,
} from "@/lib/taskSchedule";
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

const BAR_STEP = 6;
const BAR_WIDTH = 2.5;

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

interface EditableTaskSuggestion extends FallbackVoiceTask {
  selected: boolean;
  scheduleDate: string;
  scheduleTime: string;
  isNoDate: boolean;
  tagInput: string;
  subtaskDraft: string;
  repeatSpinCount: number;
}

function buildEditableTask(t: FallbackVoiceTask, selected: boolean): EditableTaskSuggestion {
  const remainingDays = getThisWeekRemainingDays();
  const parsed = parseScheduleFromDueDisplay(t.section, t.dueDisplay, remainingDays);
  const derivedSection = deriveSectionFromSchedule(
    parsed.scheduleDate,
    parsed.isNoDate,
    remainingDays
  );
  const resolvedDue = resolveDueDisplayFromSchedule(
    derivedSection,
    parsed.scheduleDate,
    parsed.scheduleTime,
    parsed.isNoDate,
    remainingDays
  );
  return {
    ...t,
    section: derivedSection === "overdue" ? "today" : derivedSection,
    dueDisplay: resolvedDue,
    selected,
    scheduleDate: parsed.scheduleDate,
    scheduleTime: parsed.scheduleTime,
    isNoDate: parsed.isNoDate,
    tagInput: t.tags && t.tags.length > 0 ? formatTagInput(t.tags.join(" ")) : "",
    subtaskDraft: "",
    repeatSpinCount: 0,
  };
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
  const [analysisVersion, setAnalysisVersion] = useState(0);
  const [editableTasks, setEditableTasks] = useState<EditableTaskSuggestion[]>([]);
  const [editableNote, setEditableNote] = useState<EditableNoteSuggestion | null>(
    null
  );
  const [isEditingTranscript, setIsEditingTranscript] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const finalTranscriptRef = useRef("");
  const manualStopRef = useRef(false);
  const transcriptScrollRef = useRef<HTMLDivElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const interimPulseRef = useRef(0);

  useEffect(() => {
    if (interimText) {
      interimPulseRef.current = 1;
    }
  }, [interimText]);

  // Recording duration timer
  useEffect(() => {
    if (!isListening) return;
    const interval = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isListening]);

  // Smooth 60fps full-width canvas waveform (Web Audio AnalyserNode + organic fallback)
  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let cancelled = false;
    let rafId = 0;
    let audioCtx: AudioContext | null = null;
    let stream: MediaStream | null = null;
    let analyser: AnalyserNode | null = null;
    let dataArray: Uint8Array<ArrayBuffer> | null = null;

    const samples: number[] = Array(160).fill(0.14);
    let scrollPx = 0;
    let smoothedLevel = 0.14;
    let lastTime = performance.now();

    const syncSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.floor(canvas.clientWidth));
      const h = Math.max(1, Math.floor(canvas.clientHeight));
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      return { w, h, dpr };
    };

    const drawFrame = (now: number) => {
      if (cancelled) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const { w, h, dpr } = syncSize();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const isDark = document.documentElement.classList.contains("dark");
      const baseColor = isDark ? "255, 255, 255" : "41, 37, 36";

      if (!isListening) {
        const count = Math.floor(w / BAR_STEP);
        const startX = (w - (count - 1) * BAR_STEP - BAR_WIDTH) / 2;
        for (let i = 0; i < count; i++) {
          const x = startX + i * BAR_STEP;
          const edgeFade = Math.min(1, Math.min(x, w - x) / 20);
          const barH = Math.max(3, h * 0.16);
          const y = (h - barH) / 2;
          ctx.fillStyle = `rgba(${baseColor}, ${(0.28 * edgeFade).toFixed(3)})`;
          ctx.beginPath();
          ctx.roundRect(x, y, BAR_WIDTH, barH, BAR_WIDTH / 2);
          ctx.fill();
        }
        return;
      }

      // Sample live mic amplitude
      let rawLevel = 0.14;
      if (analyser && dataArray) {
        analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        const bins = Math.min(dataArray.length, 16);
        for (let i = 0; i < bins; i++) {
          sum += dataArray[i];
        }
        const avg = sum / (bins * 255);
        rawLevel = Math.min(1, Math.max(0.12, avg * 2.5));
      } else {
        interimPulseRef.current *= Math.pow(0.08, dt);
        rawLevel = Math.min(
          1,
          0.16 +
            (Math.sin(now * 0.0055) * 0.5 + 0.5) * 0.24 +
            interimPulseRef.current * 0.5
        );
      }

      // Smooth exponential moving average (no sudden jumps)
      smoothedLevel += (rawLevel - smoothedLevel) * Math.min(1, dt * 14);

      // Continuous sub-pixel horizontal scroll
      scrollPx += dt * 48;
      while (scrollPx >= BAR_STEP) {
        scrollPx -= BAR_STEP;
        samples.push(smoothedLevel);
        if (samples.length > 220) samples.shift();
      }

      const visibleCount = Math.ceil(w / BAR_STEP) + 2;
      const startSampleIdx = Math.max(0, samples.length - visibleCount);

      for (let i = 0; i < visibleCount; i++) {
        const sample = samples[startSampleIdx + i] ?? 0.14;
        const x = w - (visibleCount - 1 - i) * BAR_STEP - scrollPx;
        if (x < -BAR_WIDTH || x > w + BAR_WIDTH) continue;

        const edgeFade = Math.min(1, Math.max(0, Math.min(x + 4, w - x + 4) / 22));
        const barH = Math.max(4, sample * (h * 0.88));
        const y = (h - barH) / 2;
        const alpha = (0.35 + sample * 0.65) * edgeFade;

        ctx.fillStyle = `rgba(${baseColor}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.roundRect(x, y, BAR_WIDTH, barH, BAR_WIDTH / 2);
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(drawFrame);
    };

    const startAudioAnalyser = async () => {
      if (!isListening) return;
      try {
        if (
          typeof navigator !== "undefined" &&
          navigator.mediaDevices?.getUserMedia
        ) {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
              .webkitAudioContext;
          if (AudioCtx) {
            audioCtx = new AudioCtx();
            const source = audioCtx.createMediaStreamSource(stream);
            analyser = audioCtx.createAnalyser();
            analyser.fftSize = 64;
            analyser.smoothingTimeConstant = 0.8;
            source.connect(analyser);
            dataArray = new Uint8Array(
              new ArrayBuffer(analyser.frequencyBinCount)
            );
          }
        }
      } catch {
        analyser = null;
      }
    };

    if (isListening) {
      void startAudioAnalyser();
    }
    rafId = window.requestAnimationFrame(drawFrame);

    const observer = new ResizeObserver(() => {
      if (!isListening) {
        drawFrame(performance.now());
      }
    });
    observer.observe(canvas);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      if (audioCtx && audioCtx.state !== "closed") {
        void audioCtx.close().catch(() => {});
      }
    };
  }, [isListening, suggestion]);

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
        setAnalysisVersion((v) => v + 1);
        const defaultSelected =
          payload.recommendedAction === "task" ||
          payload.recommendedAction === "both";
        setEditableTasks(
          payload.tasks.map((t) => buildEditableTask(t, defaultSelected))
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

  const startListening = useCallback(
    (options?: { reset?: boolean }) => {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        setSpeechSupported(false);
        setIsListening(false);
        return;
      }

      setSpeechSupported(true);
      setSpeechError(null);
      setIsEditingTranscript(false);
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

      finalTranscriptRef.current = options?.reset ? "" : transcript.trim();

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
    },
    [transcript]
  );

  const resetDialogState = useCallback(() => {
    setTranscript("");
    setInterimText("");
    setSuggestion(null);
    setEditableTasks([]);
    setEditableNote(null);
    setAnalyzeNotice(null);
    setSpeechError(null);
    setIsEditingTranscript(false);
    setElapsedSeconds(0);
    setAnalysisVersion(0);
    finalTranscriptRef.current = "";
  }, []);

  const handleClose = useCallback(() => {
    stopListening();
    abortControllerRef.current?.abort();
    resetDialogState();
    onClose();
  }, [onClose, resetDialogState, stopListening]);

  // Auto-start listening when dialog opens; clean up on close
  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => {
        resetDialogState();
        const Ctor = getSpeechRecognitionCtor();
        if (Ctor) {
          startListening({ reset: true });
        } else {
          setSpeechSupported(false);
        }
      }, 120);
      return () => clearTimeout(timer);
    } else {
      const timer = setTimeout(() => {
        stopListening();
        abortControllerRef.current?.abort();
        resetDialogState();
      }, 0);
      return () => clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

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
      buildEditableTask(
        {
          title: cleaned.slice(0, 140),
          section: "today",
          dueDisplay: "Today",
          recurrence: null,
          tags: [],
          subtasks: [],
        },
        true
      ),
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
      const remainingDays = getThisWeekRemainingDays();
      const derivedSection: TaskSection = deriveSectionFromSchedule(
        task.scheduleDate,
        task.isNoDate,
        remainingDays
      );
      const dueDisplay = resolveDueDisplayFromSchedule(
        derivedSection,
        task.scheduleDate,
        task.scheduleTime,
        task.isNoDate,
        remainingDays
      );
      const rawSubtasks = task.subtaskDraft.trim()
        ? [...(task.subtasks || []), task.subtaskDraft.trim()]
        : task.subtasks || [];
      const subtasks: SubtaskItem[] = rawSubtasks
        .map((st) => st.trim())
        .filter(Boolean)
        .map((st, sIdx) => ({
          id: `sub-${now + idx}-${sIdx}-${Math.random().toString(36).slice(2, 6)}`,
          title: st,
          completed: false,
        }));
      dispatch(
        taskActions.addTask({
          title: task.title.trim(),
          section: derivedSection,
          tags: parseTagList(task.tagInput),
          subtasks,
          dueDisplay,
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

  const finalWords = useMemo(
    () => (transcript.trim() ? transcript.trim().split(/\s+/) : []),
    [transcript]
  );

  const interimWords = useMemo(
    () => (interimText.trim() ? interimText.trim().split(/\s+/) : []),
    [interimText]
  );

  // Smoothly auto-scroll transcript to the newest spoken words
  useEffect(() => {
    const el = transcriptScrollRef.current;
    if (!el || isEditingTranscript) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: "smooth",
    });
  }, [transcript, interimText, isEditingTranscript, suggestion]);

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      TransitionComponent={DialogTransition}
      maxWidth="md"
      fullWidth
      PaperProps={{
        sx: {
          borderRadius: "28px",
          backgroundImage: "none",
          overflow: "hidden",
          maxWidth: "660px",
        },
        className:
          "!bg-white/95 dark:!bg-[#111113]/95 backdrop-blur-3xl border border-stone-200/80 dark:border-white/[0.08] shadow-[0_24px_80px_-16px_rgba(0,0,0,0.45)] !m-3 sm:!m-4 !w-[calc(100%-24px)] sm:!w-full",
      }}
    >
      <div className="relative p-4 sm:p-7 flex flex-col gap-5 max-h-[88vh] overflow-y-auto overflow-x-hidden">
        {/* Subtle ambient radial glow while listening or analyzing */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-full max-w-[420px] h-[220px] rounded-full blur-3xl transition-opacity duration-700 ${
            isListening
              ? "opacity-100 bg-sky-400/10 dark:bg-sky-400/[0.09]"
              : analyzing
              ? "opacity-100 bg-emerald-400/12 dark:bg-emerald-400/[0.09]"
              : "opacity-0"
          }`}
        />

        {/* Sleek Minimal Header */}
        <div className="relative flex flex-nowrap items-center justify-between gap-3">
          <span
            className={`h-8 inline-flex items-center gap-2 px-3 rounded-full text-[12px] leading-none font-medium border transition-all duration-300 shrink-0 ${
              isListening
                ? "bg-sky-500/10 border-sky-500/20 text-sky-700 dark:bg-sky-400/15 dark:border-sky-300/20 dark:text-sky-200"
                : analyzing
                ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:bg-emerald-400/15 dark:border-emerald-300/20 dark:text-emerald-200"
                : "bg-stone-100/80 border-stone-200/80 text-stone-700 dark:bg-white/[0.06] dark:border-white/[0.08] dark:text-stone-300"
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full transition-colors ${
                isListening
                  ? "bg-sky-500 dark:bg-sky-400 animate-pulse"
                  : analyzing
                  ? "bg-emerald-500 dark:bg-emerald-300 animate-ping"
                  : suggestion
                  ? "bg-emerald-500 dark:bg-emerald-400"
                  : "bg-stone-400 dark:bg-stone-500"
              }`}
            />
            {isListening
              ? "Listening…"
              : analyzing
              ? "Distilling thoughts…"
              : suggestion
              ? "mori"
              : "Ready to listen"}
          </span>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close voice capture"
            className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <CloseRounded className="!text-[18px]" />
          </button>
        </div>

        {/* Editorial Live Transcript Stage */}
        <div
          className={`relative flex flex-col transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            suggestion
              ? "rounded-2xl border border-stone-200/80 dark:border-white/[0.08] bg-stone-50/70 dark:bg-white/[0.03] px-3.5 py-2.5"
              : "min-h-[200px] sm:min-h-[240px] justify-between"
          }`}
        >
          <div
            className={
              suggestion
                ? "flex items-center gap-2"
                : "relative flex-1 flex flex-col"
            }
          >
            <div className="flex-1 min-w-0 flex items-center">
              {(suggestion && !isListening) ||
              isEditingTranscript ||
              (!speechSupported && !displayTranscript) ? (
                <textarea
                  rows={
                    suggestion
                      ? Math.min(
                          3,
                          Math.max(
                            1,
                            Math.ceil((displayTranscript.length || 1) / 62)
                          )
                        )
                      : 6
                  }
                  autoFocus={isEditingTranscript}
                  value={displayTranscript}
                  onChange={(e) => {
                    finalTranscriptRef.current = e.target.value;
                    setTranscript(e.target.value);
                    setInterimText("");
                  }}
                  onBlur={() => {
                    if (suggestion && displayTranscript.trim()) {
                      setIsEditingTranscript(false);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" && displayTranscript.trim()) {
                      e.stopPropagation();
                      setIsEditingTranscript(false);
                    } else if (
                      suggestion &&
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      displayTranscript.trim().length >= 2
                    ) {
                      e.preventDefault();
                      setIsEditingTranscript(false);
                      void analyzeTranscript(displayTranscript);
                    }
                  }}
                  placeholder={
                    speechSupported
                      ? "Try: “Remind me to call Alex tomorrow at 3pm and buy coffee beans” or “Idea for weekend trip…”"
                      : "Type or paste what you'd like to turn into a note or tasks…"
                  }
                  className={`w-full resize-none bg-transparent focus:outline-none placeholder:text-stone-400 dark:placeholder:text-stone-600 ${
                    suggestion
                      ? "text-[13.5px] leading-relaxed text-stone-600 dark:text-stone-300 focus:text-stone-900 dark:focus:text-stone-100"
                      : "text-[20px] sm:text-[23px] leading-[1.55] tracking-[-0.015em] text-stone-900 dark:text-stone-100"
                  }`}
                />
              ) : (
                <div
                  ref={transcriptScrollRef}
                  onClick={() => {
                    if (!isListening) {
                      setIsEditingTranscript(true);
                    }
                  }}
                  title={!isListening ? "Click to edit" : undefined}
                  className={`w-full overflow-y-auto scroll-smooth pr-1 ${
                    suggestion
                      ? "max-h-[64px] text-[13.5px] leading-relaxed cursor-text"
                      : "max-h-[220px] sm:max-h-[250px] py-3 [mask-image:linear-gradient(to_bottom,transparent_0%,black_10%,black_90%,transparent_100%)] text-[21px] sm:text-[25px] leading-[1.55] tracking-[-0.018em]"
                  }`}
                >
                  {!displayTranscript ? (
                    <p className="text-stone-400/90 dark:text-stone-500 font-normal select-none">
                      Speak naturally {" "}
                      <span className="text-stone-500 dark:text-stone-400">
                        “Remind me to call Alex tomorrow at 3pm and buy coffee beans”
                      </span>
                    </p>
                  ) : (
                    <p className="font-normal break-words">
                      {finalWords.map((word, idx) => {
                        const isTrailingWord =
                          interimWords.length === 0 &&
                          isListening &&
                          idx === finalWords.length - 1;
                        return (
                          <span
                            key={`f-${idx}`}
                            className={`inline-block mr-[0.28em] transition-colors duration-500 ease-out ${
                              isTrailingWord
                                ? "text-stone-800 dark:text-stone-100"
                                : "text-stone-400 dark:text-stone-500"
                            }`}
                          >
                            {word}
                          </span>
                        );
                      })}
                      {interimWords.map((word, idx) => {
                        const isCurrentWord = idx === interimWords.length - 1;
                        return (
                          <span
                            key={`i-${idx}-${word}`}
                            className={`inline-block mr-[0.28em] transition-all duration-200 ease-out ${
                              isCurrentWord
                                ? "text-stone-950 dark:text-white font-medium"
                                : "text-stone-600 dark:text-stone-300"
                            }`}
                          >
                            {word}
                          </span>
                        );
                      })}
                      {isListening && (
                        <span
                          aria-hidden="true"
                          className="inline-block w-1.5 h-1.5 rounded-full bg-sky-500 dark:bg-white align-middle ml-0.5 animate-pulse"
                        />
                      )}
                    </p>
                  )}
                </div>
              )}
            </div>

            {suggestion && (
              <div className="flex items-center gap-1 shrink-0">
                {speechSupported && (
                  <button
                    type="button"
                    onClick={isListening ? stopListening : () => startListening()}
                    aria-label={isListening ? "Stop listening" : "Speak more"}
                    title={isListening ? "Stop listening" : "Speak more"}
                    className={`w-7 h-7 rounded-full flex items-center justify-center active:scale-95 transition-all cursor-pointer ${
                      isListening
                        ? "bg-sky-500 text-white shadow-[0_2px_10px_rgba(56,189,248,0.4)] hover:bg-sky-600"
                        : "text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 hover:bg-stone-200/70 dark:hover:bg-white/[0.1]"
                    }`}
                  >
                    {isListening ? (
                      <StopRounded className="!text-[16px]" />
                    ) : (
                      <KeyboardVoiceRounded className="!text-[16px]" />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  disabled={analyzing || displayTranscript.trim().length < 2}
                  onClick={() => {
                    if (isListening) stopListening();
                    setIsEditingTranscript(false);
                    void analyzeTranscript(displayTranscript);
                  }}
                  aria-label={analyzing ? "Analyzing" : "Re-analyze"}
                  title={analyzing ? "Analyzing…" : "Re-analyze"}
                  className="w-7 h-7 rounded-full flex items-center justify-center bg-stone-200/80 hover:bg-stone-300/80 text-stone-700 dark:bg-white/[0.1] dark:hover:bg-white/[0.16] dark:text-stone-200 disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 transition-all cursor-pointer"
                >
                  {analyzing ? (
                    <RefreshRounded className="!text-[15px] animate-spin" />
                  ) : (
                    <AutoAwesomeRounded className="!text-[14px]" />
                  )}
                </button>
              </div>
            )}
          </div>

          {speechError && (
            <p className="mt-2 text-[12px] text-amber-700 dark:text-amber-300 bg-amber-100/60 dark:bg-amber-950/40 rounded-xl px-3 py-1.5 animate-mori-fade-up">
              {speechError}
            </p>
          )}

          {!speechSupported && (
            <p className="mt-2 text-[12px] text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
              <MicOffRounded className="!text-[15px]" />
              Live speech recognition isn’t supported in this browser, but you can type above and still get smart suggestions.
            </p>
          )}
        </div>

        {/* Analyzing Shimmer Transition */}
        {analyzing && !suggestion && (
          <div className="flex flex-col gap-2.5 animate-mori-fade-up">
            <div className="h-12 rounded-2xl bg-stone-100/80 dark:bg-white/[0.04] animate-pulse" />
            <div className="h-16 rounded-2xl bg-stone-100/60 dark:bg-white/[0.03] animate-pulse" />
          </div>
        )}

        {/* Sleek Frosted Glass Audio Waveform Capsule (before suggestions arrive) */}
        {!suggestion && (
          <div className="flex flex-col gap-2.5 pt-1">
            <div className="w-full rounded-full p-2 flex items-center gap-3 bg-stone-900/[0.05] dark:bg-white/[0.07] backdrop-blur-2xl backdrop-saturate-150 border border-stone-900/[0.08] dark:border-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.65),0_8px_24px_-8px_rgba(0,0,0,0.12)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_10px_28px_-8px_rgba(0,0,0,0.5)]">
              {/* Left Mic / Stop button */}
              {speechSupported ? (
                <button
                  type="button"
                  onClick={isListening ? stopListening : () => startListening()}
                  aria-label={isListening ? "Pause listening" : "Start listening"}
                  title={isListening ? "Pause listening" : "Start listening"}
                  className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-all duration-300 cursor-pointer active:scale-95 ${
                    isListening
                      ? "bg-sky-500 text-white shadow-[0_2px_12px_rgba(56,189,248,0.45)] hover:bg-sky-600"
                      : "bg-stone-700 text-white dark:bg-stone-200 dark:text-stone-900 hover:opacity-90"
                  }`}
                >
                  {isListening ? (
                    <StopRounded className="!text-[19px]" />
                  ) : (
                    <KeyboardVoiceRounded className="!text-[19px]" />
                  )}
                </button>
              ) : (
                <span className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 bg-stone-200/80 dark:bg-white/10 text-stone-500 dark:text-stone-400">
                  <MicOffRounded className="!text-[18px]" />
                </span>
              )}

              {/* Full-width smooth 60fps audio waveform canvas */}
              <div className="flex-1 min-w-0 h-8 flex items-center">
                <canvas
                  ref={waveCanvasRef}
                  aria-hidden="true"
                  className="w-full h-full block"
                />
              </div>

              {/* Recording duration */}
              <span className="text-[13px] font-medium tabular-nums text-stone-600 dark:text-stone-300 select-none shrink-0 pr-0.5">
                {formatDuration(elapsedSeconds)}
              </span>

              {/* Suggest / Analyze circular action button */}
              <button
                type="button"
                disabled={analyzing || displayTranscript.trim().length < 2}
                onClick={() => {
                  if (isListening) stopListening();
                  setIsEditingTranscript(false);
                  void analyzeTranscript(displayTranscript);
                }}
                aria-label={analyzing ? "Analyzing" : "Suggest tasks and notes"}
                title={analyzing ? "Analyzing…" : "Suggest tasks & notes"}
                className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-stone-950 dark:hover:bg-emerald-400 disabled:bg-stone-900/[0.08] disabled:text-stone-400 dark:disabled:bg-white/[0.1] dark:disabled:text-stone-500 disabled:cursor-not-allowed active:scale-95 transition-all cursor-pointer shadow-sm"
              >
                {analyzing ? (
                  <RefreshRounded className="!text-[18px] animate-spin" />
                ) : (
                  <AutoAwesomeRounded className="!text-[18px]" />
                )}
              </button>
            </div>
          </div>
        )}

        {/* Suggestions Section */}
        {suggestion && (
          <div
            key={analysisVersion}
            className={`flex flex-col gap-3.5 transition-opacity duration-200 ${
              analyzing ? "opacity-50 pointer-events-none" : "opacity-100"
            }`}
          >
            <div
              style={{ animationDelay: "0ms" }}
              className="animate-mori-fade-up flex items-start gap-2.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-500/[0.08] border border-emerald-200/60 dark:border-emerald-500/15 px-3.5 py-2.5"
            >
              <AutoAwesomeRounded className="!text-[16px] text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <p className="text-[13.5px] leading-relaxed text-stone-700 dark:text-stone-200">
                {suggestion.summary}
              </p>
            </div>

            {analyzeNotice && (
              <p
                style={{ animationDelay: "35ms" }}
                className="animate-mori-fade-up text-[11.5px] text-stone-500 dark:text-stone-400 px-0.5"
              >
                {analyzeNotice}
              </p>
            )}

            {/* Suggested Tasks */}
            {editableTasks.length > 0 && (
              <div className="flex flex-col gap-2">
                <div
                  style={{ animationDelay: "65ms" }}
                  className="animate-mori-fade-up flex items-center justify-between px-0.5"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-display text-[13.5px] font-semibold text-stone-800 dark:text-stone-200 flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="w-4 h-4 rounded-full border-[1.5px] border-stone-400 dark:border-stone-500 text-stone-500 dark:text-stone-400 flex items-center justify-center shrink-0"
                      >
                        <svg
                          viewBox="0 0 16 16"
                          className="w-2.5 h-2.5"
                          fill="none"
                        >
                          <path
                            d="M3.2 8.4L6.5 11.7L12.8 4.6"
                            stroke="currentColor"
                            strokeWidth={2}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </span>
                      Tasks
                    </span>
                    <span className="w-5 h-5 rounded-full inline-flex items-center justify-center text-[11px] font-semibold bg-stone-100 dark:bg-white/[0.08] text-stone-600 dark:text-stone-300 tabular-nums leading-none">
                      {editableTasks.length}
                    </span>
                  </div>
                </div>

                {editableTasks.map((task, idx) => (
                  <div
                    key={idx}
                    style={{ animationDelay: `${110 + idx * 65}ms` }}
                    className={`animate-mori-fade-up rounded-2xl border p-3.5 sm:p-4 transition-all duration-300 shadow-[0_1px_2px_rgba(0,0,0,0.02)] ${
                      task.selected
                        ? "border-stone-200/90 dark:border-white/[0.12] bg-white dark:bg-white/[0.05]"
                        : "border-stone-200/50 dark:border-white/[0.06] bg-stone-50/40 dark:bg-white/[0.02] opacity-60"
                    }`}
                  >
                    <div className="flex flex-col gap-2.5">
                      <div className="flex items-center gap-3">
                        <TaskCheckbox
                          checked={task.selected}
                          onToggle={() => {
                            const nextSelected = !task.selected;
                            triggerHaptic(nextSelected ? "success" : "light");
                            if (nextSelected) {
                              playPencilScribbleSound();
                            }
                            setEditableTasks((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, selected: nextSelected }
                                  : item
                              )
                            );
                          }}
                          ariaLabel={
                            task.selected ? "Deselect task" : "Select task"
                          }
                        />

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
                          className="flex-1 min-w-0 bg-transparent text-[14.5px] leading-snug font-medium text-stone-900 dark:text-stone-100 focus:outline-none"
                        />
                      </div>

                      <div className="pl-8 flex flex-col gap-2.5">

                        {/* Schedule, Repeat & Tags Row (matching TasksView) */}
                        <div className="flex flex-wrap items-center gap-2">
                          <ModernDateTimePicker
                            dateValue={task.scheduleDate}
                            timeValue={task.scheduleTime}
                            isNoDate={task.isNoDate}
                            usePortal
                            size="md"
                            onChangeDate={(nextDate) => {
                              setEditableTasks((prev) =>
                                prev.map((item, i) => {
                                  if (i !== idx) return item;
                                  const remaining = getThisWeekRemainingDays();
                                  const nextSec = deriveSectionFromSchedule(
                                    nextDate,
                                    false,
                                    remaining
                                  );
                                  const nextDue = resolveDueDisplayFromSchedule(
                                    nextSec,
                                    nextDate,
                                    item.scheduleTime,
                                    false,
                                    remaining
                                  );
                                  return {
                                    ...item,
                                    scheduleDate: nextDate,
                                    isNoDate: false,
                                    section:
                                      nextSec === "overdue" ? "today" : nextSec,
                                    dueDisplay: nextDue,
                                  };
                                })
                              );
                            }}
                            onChangeTime={(nextTime) => {
                              setEditableTasks((prev) =>
                                prev.map((item, i) => {
                                  if (i !== idx) return item;
                                  const remaining = getThisWeekRemainingDays();
                                  const nextSec = deriveSectionFromSchedule(
                                    item.scheduleDate,
                                    false,
                                    remaining
                                  );
                                  const nextDue = resolveDueDisplayFromSchedule(
                                    nextSec,
                                    item.scheduleDate,
                                    nextTime,
                                    false,
                                    remaining
                                  );
                                  return {
                                    ...item,
                                    scheduleTime: nextTime,
                                    isNoDate: false,
                                    section:
                                      nextSec === "overdue" ? "today" : nextSec,
                                    dueDisplay: nextDue,
                                  };
                                })
                              );
                            }}
                            onChangeNoDate={(noDate) => {
                              setEditableTasks((prev) =>
                                prev.map((item, i) => {
                                  if (i !== idx) return item;
                                  const remaining = getThisWeekRemainingDays();
                                  const nextSec = deriveSectionFromSchedule(
                                    item.scheduleDate,
                                    noDate,
                                    remaining
                                  );
                                  const nextDue = resolveDueDisplayFromSchedule(
                                    nextSec,
                                    item.scheduleDate,
                                    noDate ? "" : item.scheduleTime,
                                    noDate,
                                    remaining
                                  );
                                  return {
                                    ...item,
                                    isNoDate: noDate,
                                    scheduleTime: noDate ? "" : item.scheduleTime,
                                    section:
                                      nextSec === "overdue" ? "today" : nextSec,
                                    dueDisplay: nextDue,
                                  };
                                })
                              );
                            }}
                          />

                          {/* Repeat cycle pill */}
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic("light");
                              const order: (TaskRecurrence | null)[] = [
                                null,
                                "daily",
                                "weekdays",
                                "weekly",
                                "monthly",
                              ];
                              const next =
                                order[
                                  (order.indexOf(task.recurrence) + 1) %
                                    order.length
                                ];
                              setEditableTasks((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? {
                                        ...item,
                                        recurrence: next,
                                        repeatSpinCount:
                                          item.repeatSpinCount + 1,
                                      }
                                    : item
                                )
                              );
                            }}
                            title="Click to cycle repeat schedule"
                            className={`h-10 sm:h-9 px-3.5 inline-flex items-center justify-center gap-1.5 rounded-full border text-[12.5px] font-medium transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] cursor-pointer shrink-0 select-none ${
                              task.recurrence
                                ? "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-200 dark:border-emerald-500/30"
                                : "bg-white dark:bg-stone-900/70 border-stone-200/80 dark:border-white/[0.08] text-stone-600 dark:text-stone-300 hover:border-stone-300 dark:hover:border-white/[0.16]"
                            }`}
                          >
                            <RepeatLoopIcon
                              className="w-3.5 h-3.5 shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                              style={{
                                transform: `rotate(${task.repeatSpinCount * 180}deg)`,
                              }}
                            />
                            <span
                              key={task.recurrence ?? "none"}
                              className="inline-block animate-mori-fade-up"
                            >
                              {task.recurrence
                                ? RECURRENCE_LABELS[task.recurrence]
                                : "Repeat"}
                            </span>
                          </button>

                          {/* Editable Tags */}
                          <div className="h-10 sm:h-9 px-3.5 flex-1 min-w-[110px] flex items-center rounded-full bg-white dark:bg-stone-900/70 border border-stone-200/80 dark:border-white/[0.08] focus-within:border-stone-400 dark:focus-within:border-white/[0.2] transition-colors">
                            <input
                              type="text"
                              value={task.tagInput}
                              onChange={(e) => {
                                const formatted = formatTagInput(e.target.value);
                                setEditableTasks((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? {
                                          ...item,
                                          tagInput: formatted,
                                          tags: parseTagList(formatted),
                                        }
                                      : item
                                  )
                                );
                              }}
                              placeholder="#tag"
                              aria-label="Task tags"
                              className="w-full bg-transparent text-[13px] text-stone-700 dark:text-stone-200 placeholder-stone-400 focus:outline-none"
                            />
                          </div>
                        </div>

                        {/* Editable Subtasks */}
                        <div className="flex flex-col gap-1 pl-0.5">
                          {task.subtasks &&
                            task.subtasks.map((st, sIdx) => (
                              <div
                                key={sIdx}
                                className="flex items-center gap-1.5 group"
                              >
                                <span className="text-[11px] text-stone-400 select-none">
                                  •
                                </span>
                                <input
                                  type="text"
                                  value={st}
                                  onChange={(e) =>
                                    setEditableTasks((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? {
                                              ...item,
                                              subtasks: item.subtasks.map(
                                                (sub, si) =>
                                                  si === sIdx
                                                    ? e.target.value
                                                    : sub
                                              ),
                                            }
                                          : item
                                      )
                                    )
                                  }
                                  className="flex-1 min-w-0 bg-transparent text-[12px] text-stone-700 dark:text-stone-300 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditableTasks((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? {
                                              ...item,
                                              subtasks: item.subtasks.filter(
                                                (_, si) => si !== sIdx
                                              ),
                                            }
                                          : item
                                      )
                                    )
                                  }
                                  aria-label="Remove subtask"
                                  className="w-5 h-5 rounded-full flex items-center justify-center text-stone-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer shrink-0"
                                >
                                  <CloseRounded className="!text-[13px]" />
                                </button>
                              </div>
                            ))}

                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={task.subtaskDraft}
                              onChange={(e) =>
                                setEditableTasks((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? { ...item, subtaskDraft: e.target.value }
                                      : item
                                  )
                                )
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  const draft = task.subtaskDraft.trim();
                                  if (!draft) return;
                                  setEditableTasks((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? {
                                            ...item,
                                            subtasks: [...item.subtasks, draft],
                                            subtaskDraft: "",
                                          }
                                        : item
                                    )
                                  );
                                }
                              }}
                              placeholder="+ Add subtask"
                              aria-label="Add subtask"
                              className="flex-1 min-w-0 bg-transparent text-[11.5px] text-stone-600 dark:text-stone-400 placeholder-stone-400 dark:placeholder-stone-500 focus:outline-none py-0.5"
                            />
                            {task.subtaskDraft.trim() && (
                              <button
                                type="button"
                                onClick={() => {
                                  const draft = task.subtaskDraft.trim();
                                  if (!draft) return;
                                  setEditableTasks((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? {
                                            ...item,
                                            subtasks: [...item.subtasks, draft],
                                            subtaskDraft: "",
                                          }
                                        : item
                                    )
                                  );
                                }}
                                aria-label="Confirm add subtask"
                                className="w-5 h-5 rounded-full flex items-center justify-center text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer shrink-0"
                              >
                                <AddRounded className="!text-[14px]" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Suggested Note */}
            {editableNote && (
              <div
                style={{ animationDelay: `${110 + editableTasks.length * 65 + 45}ms` }}
                className="flex flex-col gap-2 animate-mori-fade-up"
              >
                <div className="flex items-center justify-between px-0.5">
                  <span className="font-display text-[13.5px] font-semibold text-stone-800 dark:text-stone-200 flex items-center gap-1.5">
                    <StickyNote2Outlined className="!text-[15px] text-stone-500 dark:text-stone-400" />
                    Note
                  </span>
                  <button
                    type="button"
                    onClick={handleOpenNoteInEditor}
                    className="text-[12px] font-medium text-stone-600 dark:text-stone-300 hover:underline cursor-pointer"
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
                          ? "bg-emerald-600 border-emerald-600 text-white dark:bg-emerald-500 dark:border-emerald-500 dark:text-stone-950"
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
            <div className="flex flex-wrap items-center gap-2">
              {!editableNote && (
                <button
                  type="button"
                  onClick={handleAddBlankNoteSuggestion}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12.5px] font-medium border border-dashed border-stone-300/80 dark:border-stone-700 text-stone-600 dark:text-stone-400 hover:border-stone-400 hover:text-stone-900 dark:hover:text-stone-200 transition-colors cursor-pointer"
                >
                  + Also create as note
                </button>
              )}
              {editableTasks.length === 0 && (
                <button
                  type="button"
                  onClick={handleAddBlankTaskSuggestion}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12.5px] font-medium border border-dashed border-stone-300/80 dark:border-stone-700 text-stone-600 dark:text-stone-400 hover:border-stone-400 hover:text-stone-900 dark:hover:text-stone-200 transition-colors cursor-pointer"
                >
                  + Also create as task
                </button>
              )}
            </div>

            {/* Footer Create Button */}
            <div
              style={{
                animationDelay: `${
                  150 + editableTasks.length * 65 + (editableNote ? 60 : 0)
                }ms`,
              }}
              className="animate-mori-fade-up flex items-center justify-end gap-2 pt-2 border-t border-stone-200/70 dark:border-stone-800"
            >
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
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full text-[13px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white dark:bg-emerald-500 dark:hover:bg-emerald-400 dark:text-stone-950 disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98] transition-all cursor-pointer shadow-sm"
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
