import { useGT } from "gt-react";
import { BellOffIcon, BellRingIcon } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";

import { useQuietThreadShells } from "../../state/entities";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import {
  captureThreadChimeSnapshots,
  detectAgentChimeTransition,
  formatWindowTitleWithBadge,
  stripTitleBadge,
  type AgentChimeEvent,
  type ThreadChimeSnapshot,
} from "./agentChime.logic";
import { selectAttentionQueue } from "./SidebarLiveAgentsStrip.logic";
import { useUnreadExpiredBefore } from "./unreadExpiryStore";

const CHIMES_STORAGE_KEY = "t3code:sidebar-agent-chimes-enabled";
const MIN_CHIME_GAP_MS = 1_500;

let sharedAudioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtor = window.AudioContext;
  if (!AudioCtor) return null;
  if (!sharedAudioContext || sharedAudioContext.state === "closed") {
    sharedAudioContext = new AudioCtor();
  }
  if (sharedAudioContext.state === "suspended") {
    void sharedAudioContext.resume().catch(() => {});
  }
  return sharedAudioContext;
}

function playSoftTone(
  ctx: AudioContext,
  frequency: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number,
  wave: OscillatorType,
): void {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(frequency, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.014);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.01);
}

function playAgentChime(event: AgentChimeEvent): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (event === "approval") {
      playSoftTone(ctx, 523.25, 0, 0.14, 0.048, "triangle");
      playSoftTone(ctx, 659.25, 0.095, 0.18, 0.052, "triangle");
    } else if (event === "done") {
      playSoftTone(ctx, 587.33, 0, 0.12, 0.04, "sine");
      playSoftTone(ctx, 880, 0.085, 0.2, 0.042, "sine");
    } else {
      playSoftTone(ctx, 329.63, 0, 0.14, 0.045, "triangle");
      playSoftTone(ctx, 246.94, 0.11, 0.18, 0.045, "triangle");
    }
  } catch {
    // Ignore autoplay/audio device failures.
  }
}

function readInitialChimesEnabled(): boolean {
  try {
    return window.localStorage.getItem(CHIMES_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function writeChimesEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(CHIMES_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage access errors.
  }
}

export const SidebarAgentChimesButton = memo(function SidebarAgentChimesButton() {
  const gt = useGT();
  const [enabled, setEnabled] = useState(readInitialChimesEnabled);
  const threads = useQuietThreadShells();
  const unreadExpiredBefore = useUnreadExpiredBefore();
  const prevSnapshotsRef = useRef<Map<string, ThreadChimeSnapshot> | null>(null);
  const lastChimeAtRef = useRef(0);

  const attentionCount = selectAttentionQueue(threads, undefined, unreadExpiredBefore).length;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- updates document.title unread count badge when threads await attention
  useEffect(() => {
    if (typeof document === "undefined") return;
    const nextTitle = formatWindowTitleWithBadge(document.title || "T3 Code", attentionCount);
    if (document.title !== nextTitle) {
      document.title = nextTitle;
    }
    return () => {
      document.title = stripTitleBadge(document.title || "T3 Code");
    };
  }, [attentionCount]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- plays optional Web Audio chimes when agents finish, error, or block on input
  useEffect(() => {
    const nextSnapshots = captureThreadChimeSnapshots(threads);
    const event = detectAgentChimeTransition(prevSnapshotsRef.current, nextSnapshots);
    prevSnapshotsRef.current = nextSnapshots;

    if (!enabled || event === null) return;
    const now = Date.now();
    if (now - lastChimeAtRef.current < MIN_CHIME_GAP_MS) return;
    lastChimeAtRef.current = now;
    playAgentChime(event);
  }, [enabled, threads]);

  const handleToggle = () => {
    setEnabled((current) => {
      const next = !current;
      writeChimesEnabled(next);
      if (next) {
        playAgentChime("done");
      }
      return next;
    });
  };

  return (
    <SidebarMenuItem className="shrink-0">
      <SharedTooltipTrigger
        render={
          <SidebarMenuButton
            aria-label={enabled ? gt`Mute agent chimes` : gt`Enable agent chimes`}
            aria-pressed={enabled}
            isActive={enabled}
            size="icon"
            onClick={handleToggle}
          >
            {enabled ? <BellRingIcon /> : <BellOffIcon />}
          </SidebarMenuButton>
        }
        label={
          enabled ? gt`Agent chimes on · click to mute` : gt`Agent chimes muted · click to enable`
        }
      />
    </SidebarMenuItem>
  );
});
