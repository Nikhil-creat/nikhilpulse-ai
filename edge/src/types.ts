export interface Env {
  DB: D1Database;
  CACHE: KVNamespace;
  USER: DurableObjectNamespace;
  ASSETS: Fetcher;
  AI?: { run(model: string, input: unknown): Promise<unknown> };
  SECRET?: string;
}

export type Rules = {
  session_mode: string; work_minutes: number; micro_break_seconds: number; deep_every_cycles: number; deep_break_minutes: number;
  enforcement_tier: number; window_start: string; window_end: string; timezone: string; active_days: number[];
  daily_budget_minutes: number; smart_light_webhook: string; status_webhook: string; browser_push: boolean;
  os_notification: boolean; pause_on_fullscreen: boolean;
};
