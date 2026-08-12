"""
Agent tools/actuators: log_to_db, send_alert, write_summary.
Credentials are read from environment variables — never hardcoded.

Required env vars for real use:
  PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD   (Postgres)
  SMTP_SERVER, SMTP_PORT, SMTP_SENDER_EMAIL, SMTP_SENDER_PASSWORD, ALERT_RECIPIENT_EMAIL
"""
import os
import smtplib
from email.mime.text import MIMEText
from datetime import datetime, timezone
import psycopg2
import psycopg2.extras


def get_db_connection():
    return psycopg2.connect(
        host=os.environ.get("PGHOST", "localhost"),
        port=os.environ.get("PGPORT", "5432"),
        dbname=os.environ.get("PGDATABASE", "heart_agent"),
        user=os.environ.get("PGUSER", "postgres"),
        password=os.environ.get("PGPASSWORD", ""),
    )


def init_db():
    """Create the flagged_cases and assessments tables if they don't exist."""
    conn = get_db_connection()
    with conn.cursor() as cur:
        cur.execute("""
            CREATE TABLE IF NOT EXISTS flagged_cases (
                id SERIAL PRIMARY KEY,
                patient_ref TEXT,
                risk_probability FLOAT NOT NULL,
                severity TEXT NOT NULL,
                urgency TEXT,
                summary TEXT,
                action_taken TEXT,
                created_at TIMESTAMPTZ DEFAULT now()
            );
        """)
        # Logs EVERY assessment (including low severity) so trends can be
        # computed per patient_ref. flagged_cases stays the audit trail of
        # actions actually taken.
        cur.execute("""
            CREATE TABLE IF NOT EXISTS assessments (
                id SERIAL PRIMARY KEY,
                patient_ref TEXT NOT NULL,
                risk_probability FLOAT NOT NULL,
                severity TEXT NOT NULL,
                created_at TIMESTAMPTZ DEFAULT now()
            );
        """)
        cur.execute("""
            CREATE INDEX IF NOT EXISTS idx_assessments_patient_ref
            ON assessments (patient_ref, created_at);
        """)
    conn.commit()
    conn.close()


def log_assessment(patient_ref: str, risk_probability: float, severity: str) -> int:
    """Log every assessment (regardless of severity) for trend tracking."""
    conn = get_db_connection()
    with conn.cursor() as cur:
        cur.execute("""
            INSERT INTO assessments (patient_ref, risk_probability, severity)
            VALUES (%s, %s, %s)
            RETURNING id;
        """, (patient_ref, risk_probability, severity))
        new_id = cur.fetchone()[0]
    conn.commit()
    conn.close()
    return new_id


def get_patient_history(patient_ref: str, limit: int = 5) -> list:
    """Return the patient's previous assessments (most recent first), for trend context."""
    if not patient_ref or patient_ref == "unlabeled":
        return []
    conn = get_db_connection()
    with conn.cursor() as cur:
        cur.execute("""
            SELECT risk_probability, severity, created_at
            FROM assessments
            WHERE patient_ref = %s
            ORDER BY created_at DESC
            LIMIT %s;
        """, (patient_ref, limit))
        rows = cur.fetchall()
    conn.close()
    return [{"probability": r[0], "severity": r[1], "created_at": r[2].isoformat()} for r in rows]


def log_to_db(patient_ref: str, risk_probability: float, severity: str,
              urgency: str, summary: str, action_taken: str) -> int:
    """Insert a flagged case into the database. Returns the new row id."""
    conn = get_db_connection()
    with conn.cursor() as cur:
        cur.execute("""
            INSERT INTO flagged_cases
                (patient_ref, risk_probability, severity, urgency, summary, action_taken)
            VALUES (%s, %s, %s, %s, %s, %s)
            RETURNING id;
        """, (patient_ref, risk_probability, severity, urgency, summary, action_taken))
        new_id = cur.fetchone()[0]
    conn.commit()
    conn.close()
    return new_id


def send_alert(subject: str, body: str) -> dict:
    """
    Send a real email alert via SMTP using credentials from environment variables.
    Returns a dict describing what happened (sent / skipped / error) instead of raising,
    so the agent loop can continue and log the outcome either way.
    """
    sender = os.environ.get("SMTP_SENDER_EMAIL")
    password = os.environ.get("SMTP_SENDER_PASSWORD")
    recipient = os.environ.get("ALERT_RECIPIENT_EMAIL")
    server_host = os.environ.get("SMTP_SERVER", "smtp.gmail.com")
    server_port = int(os.environ.get("SMTP_PORT", "587"))

    if not (sender and password and recipient):
        return {"status": "skipped", "reason": "missing SMTP env vars"}

    msg = MIMEText(body)
    msg["Subject"] = subject
    msg["From"] = sender
    msg["To"] = recipient

    try:
        with smtplib.SMTP(server_host, server_port, timeout=10) as server:
            server.starttls()
            server.login(sender, password)
            server.sendmail(sender, [recipient], msg.as_string())
        return {"status": "sent", "recipient": recipient}
    except Exception as e:
        return {"status": "error", "reason": str(e)}


if __name__ == "__main__":
    init_db()
    print("DB initialized: flagged_cases table ready.")
