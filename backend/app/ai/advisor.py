"""Adaptive break timing from the user's own telemetry, and a grounded daily briefing."""
import json
from statistics import median

STRAIN_LIMIT = 40
MIN_SAMPLES = 60


def adaptive_interval(samples: list, current_work: int) -> dict:
    """Find how many continuous minutes pass before median strain reaches STRAIN_LIMIT."""
    if len(samples) < MIN_SAMPLES:
        return {"ready": False, "samples": len(samples), "needed": MIN_SAMPLES}
    buckets: dict[int, list[float]] = {}
    for s in samples:
        buckets.setdefault(s.continuous_seconds // 300 * 5, []).append(s.strain)
    usable = [(m, median(v)) for m, v in sorted(buckets.items()) if len(v) >= 3]
    crossing = next((m for m, strain in usable if strain >= STRAIN_LIMIT), None)
    if crossing is None:
        return {"ready": True, "samples": len(samples), "work_minutes": current_work,
                "reason": f"Median strain stayed under {STRAIN_LIMIT}% in your recorded sessions, so keep the current interval."}
    suggested = max(10, min(120, crossing))
    return {"ready": True, "samples": len(samples), "work_minutes": suggested,
            "reason": f"Your median strain reaches {STRAIN_LIMIT}% after about {crossing} continuous minutes."}


def briefing_facts(data: dict, extra: dict) -> dict:
    return {"today": data["today"], "streak_days": data["streak"], "this_week": extra["this_week"],
            "last_week": extra["last_week"], "unusual_days": extra["anomalies"][:3], "demo_data": data["demo"]}


def offline_briefing(facts: dict) -> str:
    week, last, today = facts["this_week"], facts["last_week"], facts["today"]
    if not week["active_days"]:
        return "No activity recorded this week yet. Start a sprint to build your first briefing."
    lines = [f"- Today: {today['minutes']} of {today['budget_minutes']} budget minutes, {today['completed']} breaks completed, {today['snoozed']} snoozed.",
             f"- This week: {week['minutes']} screen minutes a day on average, {week['compliance']}% break compliance."]
    if last["active_days"]:
        change = round(week["compliance"] - last["compliance"], 1)
        lines.append(f"- Compliance {'rose' if change >= 0 else 'fell'} {abs(change)} points against last week.")
    weak = week["compliance"] < 80
    lines.append("- Focus next: finish the next break instead of snoozing it." if weak else "- Focus next: keep the rhythm and check monitor distance and lighting.")
    return "\n".join(lines)


def briefing_messages(facts: dict) -> list[dict]:
    return [{"role": "system", "content": "Write a daily screen-wellness briefing as at most 4 markdown bullets. Use only the numbers in the JSON. "
                                          "No medical diagnosis. If demo_data is true, say the figures are sample data."},
            {"role": "user", "content": json.dumps(facts, default=str)}]
