export type Timer = {
  running: boolean; away: boolean; idle: boolean; on_break: boolean; break_kind: "micro" | "deep"; break_left: number;
  continuous: number; since_break: number; cycles: number; snoozes: number; lockout: boolean; strain: number;
  puzzle: string; warmth: "neutral" | "warm" | "night"; next_break_in: number; tier: number; work_seconds: number;
};
export type Rules = {
  session_mode: string; work_minutes: number; micro_break_seconds: number; deep_every_cycles: number; deep_break_minutes: number;
  enforcement_tier: number; window_start: string; window_end: string; timezone: string; active_days: number[];
  daily_budget_minutes: number; smart_light_webhook: string; status_webhook: string; browser_push: boolean;
  os_notification: boolean; pause_on_fullscreen: boolean;
};
export type Vision = {
  face: boolean; present: boolean; detector?: string; blinks_total?: number; ear?: number; blink_bpm?: number | null; blink_avg_5m?: number | null; neck_deg?: number;
  pitch?: number; yaw?: number; roll?: number; distance_cm?: number | null; glare?: number; advice?: string; warnings?: string[]; strain?: number;
};
export type Day = { date: string; minutes: number; completed: number; snoozed: number; compliance: number; strain: number; score: number; active: boolean };
export type Analytics = {
  demo: boolean;
  today: Day & { budget_minutes: number }; calendar: Day[]; hourly: { hour: number; screen_minutes: number; completed: number; snoozed: number }[];
  curve: { hours: number; blink_bpm: number | null; neck_deg: number | null }[]; streak: number; xp: number; shields: number;
  apps: { at: string; app: string; title: string; category: string; seconds: number }[];
};
