import csv
import io
from xml.sax.saxutils import escape
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def csv_dump(rows: list) -> str:
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["timestamp_utc", "continuous_seconds", "blink_bpm", "neck_deg", "distance_cm", "strain"])
    for r in rows:
        writer.writerow([r.at.isoformat(), r.continuous_seconds, r.blink_bpm, r.neck_pitch, r.distance_cm, r.strain])
    return out.getvalue()


def pdf_report(name: str, data: dict) -> bytes:
    buf = io.BytesIO()
    styles = getSampleStyleSheet()
    active = [d for d in data["calendar"] if d["active"]]
    n = len(active) or 1
    table = [["Date", "Screen min", "Breaks", "Snoozed", "Strain %", "Score"]]
    table += [[d["date"], d["minutes"], d["completed"], d["snoozed"], d["strain"], d["score"]] for d in active]
    grid = Table(table, repeatRows=1)
    grid.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.grey), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#cfefff"))]))
    story = [
        Paragraph("NikhilPulse AI - Wellness Report", styles["Title"]),
        Paragraph(f"Prepared for {escape(name)}. Window: last {len(data['calendar'])} days.", styles["Normal"]),
        Spacer(1, 10),
        Paragraph(f"Active days: {len(active)} | Avg screen minutes: {sum(d['minutes'] for d in active) / n:.0f} | "
                  f"Avg compliance: {sum(d['compliance'] for d in active) / n:.0f}% | Streak: {data['streak']} days", styles["Normal"]),
        Spacer(1, 10),
        grid if active else Paragraph("No telemetry recorded yet.", styles["Normal"]),
        Spacer(1, 14),
        Paragraph("This is a self-monitoring summary from webcam and timer estimates. It is not a medical diagnosis.", styles["Italic"]),
    ]
    SimpleDocTemplate(buf, title="NikhilPulse Report").build(story)
    return buf.getvalue()
