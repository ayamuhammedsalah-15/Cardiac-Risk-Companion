"""
Flask API for the heart disease risk agent.

Endpoints:
  POST /api/assess         -> run the full agent loop on one patient
  GET  /api/cases          -> list recently flagged cases from the DB
  GET  /api/health         -> health check

Run with: python app.py
Requires env vars (see agent_tools.py / agent.py docstrings):
  PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD
  ANTHROPIC_API_KEY
  SMTP_SERVER, SMTP_PORT, SMTP_SENDER_EMAIL, SMTP_SENDER_PASSWORD, ALERT_RECIPIENT_EMAIL
"""
from flask import Flask, request, jsonify
from flask_cors import CORS

from agent import run_agent_on_patient
from agent_tools import get_db_connection, init_db
import psycopg2.extras

app = Flask(__name__)
CORS(app)

REQUIRED_FIELDS = [
    "age", "sex", "resting_bp_systolic", "resting_bp_diastolic",
    "cholesterol_total", "hdl", "ldl", "triglycerides", "fasting_blood_sugar",
    "hba1c", "bmi", "resting_heart_rate", "max_heart_rate_achieved",
    "chest_pain_type", "exercise_induced_angina", "st_depression",
    "family_history", "smoker_status", "alcohol_units_per_week",
    "exercise_minutes_per_week", "sleep_hours", "stress_score",
    "wearable_owner", "daily_steps", "diet_quality_score",
]

# Physiologically plausible ranges, loose on purpose (real edge cases still
# get through) but tight enough to catch nonsense/typo'd input before it
# reaches the model. Values outside these are rejected with a 400, not
# silently classified.
VALID_RANGES = {
    "age": (0, 120),
    "resting_bp_systolic": (60, 260),
    "resting_bp_diastolic": (30, 160),
    "cholesterol_total": (50, 500),
    "hdl": (10, 150),
    "ldl": (10, 350),
    "triglycerides": (20, 1000),
    "fasting_blood_sugar": (40, 500),
    "hba1c": (3.0, 20.0),
    "bmi": (10.0, 70.0),
    "resting_heart_rate": (30, 200),
    "max_heart_rate_achieved": (60, 230),
    "st_depression": (0.0, 10.0),
    "alcohol_units_per_week": (0.0, 100.0),
    "exercise_minutes_per_week": (0, 1500),
    "sleep_hours": (0.0, 24.0),
    "stress_score": (0.0, 100.0),
    "daily_steps": (0, 60000),
    "diet_quality_score": (0.0, 100.0),
}
VALID_CATEGORICALS = {
    "sex": {"Male", "Female"},
    "chest_pain_type": {"Asymptomatic", "Non-Anginal Pain", "Atypical Angina", "Typical Angina"},
    "smoker_status": {"Never", "Current", "Former"},
}


def validate_patient(data: dict) -> list:
    """Returns a list of human-readable validation error strings (empty if valid)."""
    errors = []
    for field, (lo, hi) in VALID_RANGES.items():
        val = data.get(field)
        if val is None:
            continue
        try:
            val = float(val)
        except (TypeError, ValueError):
            errors.append(f"{field}: '{data.get(field)}' is not a number")
            continue
        if not (lo <= val <= hi):
            errors.append(f"{field}: {val} is outside the plausible range [{lo}, {hi}]")

    for field, allowed in VALID_CATEGORICALS.items():
        val = data.get(field)
        if val is not None and val not in allowed:
            errors.append(f"{field}: '{val}' must be one of {sorted(allowed)}")

    return errors


@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({"status": "ok"})


@app.route("/api/assess", methods=["POST"])
def assess():
    data = request.get_json(force=True)

    missing = [f for f in REQUIRED_FIELDS if f not in data]
    if missing:
        return jsonify({"error": f"Missing fields: {missing}"}), 400

    validation_errors = validate_patient(data)
    if validation_errors:
        return jsonify({"error": "Invalid patient data", "details": validation_errors}), 400

    patient_ref = data.get("patient_ref", "unlabeled")
    patient = {k: data[k] for k in REQUIRED_FIELDS}

    try:
        result = run_agent_on_patient(patient, patient_ref=patient_ref)
        return jsonify(result)
    except Exception as e:
        app.logger.exception("Unexpected error during assessment")
        return jsonify({"error": "Assessment failed unexpectedly", "detail": str(e)}), 500


@app.route("/api/cases", methods=["GET"])
def list_cases():
    limit = request.args.get("limit", 20, type=int)
    conn = get_db_connection()
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(
            "SELECT * FROM flagged_cases ORDER BY created_at DESC LIMIT %s;",
            (limit,),
        )
        rows = cur.fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])


if __name__ == "__main__":
    init_db()
    app.run(debug=True, port=5000)
