import type { DbMiningSessionRow } from '../types';

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000; // Asia/Dhaka is fixed UTC+6 (no DST)
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

export type MiningStage = 1 | 2 | 3 | 4;

export interface MiningCountdownView {
  stage: MiningStage;
  stageCode: 'DAY_COUNTER' | 'HOURS_MINUTES' | 'MINUTES_SECONDS' | 'CLAIMABLE' | 'CLAIMED' | 'PAUSED' | 'LOCKED';
  displayText: string;
  currentDay: number;
  totalDays: number;
  hours: number;
  minutes: number;
  seconds: number;
  remainingMs: number;
  claimable: boolean;
  dhakaDate: string;
}

/**
 * Returns the YYYY-MM-DD calendar string and UTC midnight ms of that Asia/Dhaka date.
 */
export function getDhakaCalendarInfo(utcMs: number): {
  dateString: string;
  dhakaMidnightUtcMs: number;
} {
  const shifted = new Date(utcMs + DHAKA_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  const day = shifted.getUTCDate();
  const dateString = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const dhakaMidnightUtcMs = Date.UTC(year, month, day, 0, 0, 0, 0) - DHAKA_OFFSET_MS;
  return { dateString, dhakaMidnightUtcMs };
}

/**
 * Exact 4-stage Asia/Dhaka NFT Mining Countdown:
 * - Stage 1 (> 24h remaining): Day counter ONLY ("DAY 01 / 30", advancing at 00:00 Asia/Dhaka)
 * - Stage 2 (1h <= remaining <= 24h): Hours & Minutes ONLY ("23H : 59M")
 * - Stage 3 (0 < remaining < 1h): Minutes & Seconds ONLY ("59M : 59S")
 * - Stage 4 (remaining <= 0): Period expired -> CLAIM REWARD enabled
 */
export function computeMiningCountdown(
  session: Pick<DbMiningSessionRow, 'start_at' | 'end_at' | 'duration_days' | 'status'> | null,
  nowMs: number,
  miningPaused = false,
): MiningCountdownView {
  const nowInfo = getDhakaCalendarInfo(nowMs);
  if (!session) {
    return {
      stage: 1,
      stageCode: 'LOCKED',
      displayText: 'DUO REQUIRED',
      currentDay: 0,
      totalDays: 30,
      hours: 0,
      minutes: 0,
      seconds: 0,
      remainingMs: 0,
      claimable: false,
      dhakaDate: nowInfo.dateString,
    };
  }

  const totalDays = Math.max(1, session.duration_days || 30);

  if (session.status === 'CLAIMED') {
    return {
      stage: 4,
      stageCode: 'CLAIMED',
      displayText: 'CLAIMED',
      currentDay: totalDays,
      totalDays,
      hours: 0,
      minutes: 0,
      seconds: 0,
      remainingMs: 0,
      claimable: false,
      dhakaDate: nowInfo.dateString,
    };
  }

  if (miningPaused || session.status === 'PAUSED') {
    const startMs = Date.parse(session.start_at);
    const startInfo = getDhakaCalendarInfo(Number.isFinite(startMs) ? startMs : nowMs);
    const daysElapsed = Math.max(
      0,
      Math.floor((nowInfo.dhakaMidnightUtcMs - startInfo.dhakaMidnightUtcMs) / DAY_MS),
    );
    const currentDay = Math.min(totalDays, daysElapsed + 1);
    return {
      stage: 1,
      stageCode: 'PAUSED',
      displayText: `PAUSED · DAY ${String(currentDay).padStart(2, '0')} / ${String(totalDays).padStart(2, '0')}`,
      currentDay,
      totalDays,
      hours: 0,
      minutes: 0,
      seconds: 0,
      remainingMs: 0,
      claimable: false,
      dhakaDate: nowInfo.dateString,
    };
  }

  const startMs = Date.parse(session.start_at);
  const endMs = Date.parse(session.end_at);
  const remainingMs = Math.max(0, endMs - nowMs);
  const startInfo = getDhakaCalendarInfo(Number.isFinite(startMs) ? startMs : nowMs);
  const daysElapsed = Math.max(
    0,
    Math.floor((nowInfo.dhakaMidnightUtcMs - startInfo.dhakaMidnightUtcMs) / DAY_MS),
  );
  const currentDay = Math.min(totalDays, daysElapsed + 1);

  if (remainingMs <= 0 || session.status === 'CLAIMABLE' || session.status === 'CLAIM_PENDING') {
    return {
      stage: 4,
      stageCode: 'CLAIMABLE',
      displayText: 'READY TO CLAIM',
      currentDay: totalDays,
      totalDays,
      hours: 0,
      minutes: 0,
      seconds: 0,
      remainingMs: 0,
      claimable: true,
      dhakaDate: nowInfo.dateString,
    };
  }

  // Stage 1: More than 24 hours remaining -> DAY XX / 30 ONLY
  if (remainingMs > DAY_MS) {
    return {
      stage: 1,
      stageCode: 'DAY_COUNTER',
      displayText: `DAY ${String(currentDay).padStart(2, '0')} / ${String(totalDays).padStart(2, '0')}`,
      currentDay,
      totalDays,
      hours: 0,
      minutes: 0,
      seconds: 0,
      remainingMs,
      claimable: false,
      dhakaDate: nowInfo.dateString,
    };
  }

  // Stage 2: Final 24h phase down to 1h remaining -> HH : MM ONLY (max 23H : 59M)
  if (remainingMs >= HOUR_MS) {
    const clampedMinutesTotal = Math.min(23 * 60 + 59, Math.floor(remainingMs / 60_000));
    const hours = Math.floor(clampedMinutesTotal / 60);
    const minutes = clampedMinutesTotal % 60;
    return {
      stage: 2,
      stageCode: 'HOURS_MINUTES',
      displayText: `${String(hours).padStart(2, '0')}H : ${String(minutes).padStart(2, '0')}M`,
      currentDay: totalDays,
      totalDays,
      hours,
      minutes,
      seconds: 0,
      remainingMs,
      claimable: false,
      dhakaDate: nowInfo.dateString,
    };
  }

  // Stage 3: Final hour (< 1h) -> MM : SS ONLY (max 59M : 59S)
  const totalSec = Math.min(59 * 60 + 59, Math.max(1, Math.ceil(remainingMs / 1000)));
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec % 60;
  return {
    stage: 3,
    stageCode: 'MINUTES_SECONDS',
    displayText: `${String(minutes).padStart(2, '0')}M : ${String(seconds).padStart(2, '0')}S`,
    currentDay: totalDays,
    totalDays,
    hours: 0,
    minutes,
    seconds,
    remainingMs,
    claimable: false,
    dhakaDate: nowInfo.dateString,
  };
}
