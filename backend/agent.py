"""
The agent's reasoning/action layer.
Flow per patient: classifier -> severity bucket -> Gemini reasons over
context and decides which tool(s) to call (log_to_db, send_alert) and
writes the summary that goes into both.
"""
import os
import json
import numpy as np
import pandas as pd
import xgboost as xgb
import joblib
import google.genai as genai
from google.genai import types

from agent_tools import log_to_db, send_alert, log_assessment, get_patient_history

MODEL_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "heart_disease_model.json")
ARTIFACTS_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "model_artifacts.pkl")

_model = xgb.XGBClassifier()
_model.load_model(MODEL_PATH)
_artifacts = joblib.load(ARTIFACTS_PATH)
_encoders = _artifacts["encoders"]
_feature_names = _artifacts["feature_names"]
_bounds = _artifacts["severity_bounds"]

genai_client = genai.Client(api_key=os.environ.get("GEMINI_API_KEY"))

TOOLS = [
    {
        "name": "log_to_db",
        "description": "Log a flagged patient case to the database for record-keeping and audit trail. Always call this for medium or high severity cases.",
        "parameters": {
            "type": "object",
            "properties": {
                "patient_ref": {"type": "string"},
                "risk_probability": {"type": "number"},
                "severity": {"type": "string", "enum": ["low", "medium", "high"]},
                "urgency": {"type": "string", "enum": ["routine", "priority", "urgent"]},
                "summary": {"type": "string", "description": "Short clinical-style explanation of why this case was flagged."},
                "action_taken": {"type": "string", "description": "What action was taken, e.g. 'logged only' or 'logged + alerted'."},
            },
            "required": ["patient_ref", "risk_probability", "severity", "urgency", "summary", "action_taken"],
        },
    },
    {
        "name": "send_alert",
        "description": "Send an urgent email alert to the reviewing clinician. Only call this for high-urgency cases that need timely human review.",
        "parameters": {
            "type": "object",
            "properties": {
                "subject": {"type": "string"},
                "body": {"type": "string"},
            },
            "required": ["subject", "body"],
        },
    },
]

_gemini_tool = types.Tool(function_declarations=TOOLS)


def classify_patient(patient: dict) -> dict:
    """Run the patient through the XGBoost classifier and return probability + severity."""
    row = {}
    for col in _feature_names:
        val = patient[col]
        if col in _encoders:
            val = _encoders[col].transform([val])[0]
        elif isinstance(val, bool):
            val = int(val)
        row[col] = val
    X = pd.DataFrame([row])[_feature_names]
    proba = float(_model.predict_proba(X)[0, 1])

    if proba < _bounds["low_max"]:
        severity = "low"
    elif proba < _bounds["medium_max"]:
        severity = "medium"
    else:
        severity = "high"

    importances = _model.feature_importances_
    top_idx = np.argsort(importances)[::-1][:5]
    top_features = {_feature_names[i]: patient[_feature_names[i]] for i in top_idx}

    return {"probability": proba, "severity": severity, "top_features": top_features}


def _describe_trend(history: list, current_proba: float) -> str:
    """Turn raw history rows into a short human-readable trend note for the LLM."""
    if not history:
        return "No prior assessments on record for this patient."
    prev = history[0]["probability"]
    delta = current_proba - prev
    if abs(delta) < 0.05:
        direction = "roughly stable"
    elif delta > 0:
        direction = f"trending UP (+{delta:.1%} vs last assessment)"
    else:
        direction = f"trending DOWN ({delta:.1%} vs last assessment)"
    history_str = ", ".join(
        f"{h['created_at'][:10]}: {h['probability']:.1%} ({h['severity']})" for h in history
    )
    return f"{len(history)} prior assessment(s) on record, {direction}. History: {history_str}"


def run_agent_on_patient(patient: dict, patient_ref: str) -> dict:
    """Full perceive -> classify -> reason -> act loop for one patient."""
    result = classify_patient(patient)

    history = get_patient_history(patient_ref)
    trend_note = _describe_trend(history, result["probability"])

    log_assessment(patient_ref, result["probability"], result["severity"])

    if result["severity"] == "low":
        return {
            "patient_ref": patient_ref,
            "probability": result["probability"],
            "severity": "low",
            "action": "none",
            "detail": "Below flagging threshold; no action taken.",
            "trend": trend_note,
        }

    system_prompt = (
        "You are a clinical triage assistant agent. You receive a patient's heart disease "
        "risk assessment from an ML classifier and decide what action to take. "
        "You have two tools: log_to_db (always use for medium/high severity) and "
        "send_alert (only for cases that need urgent, timely human review — e.g. high "
        "severity combined with clear symptomatic risk factors like chest pain or angina, "
        "OR a severity that is rapidly worsening across assessments even if not yet 'high'). "
        "Be conservative: this is a risk-flagging tool, not a diagnosis. Never state a "
        "definitive diagnosis; frame everything as 'elevated risk requiring review'."
    )

    user_message = (
        f"Patient reference: {patient_ref}\n"
        f"Classifier output: probability={result['probability']:.3f}, "
        f"severity={result['severity']}\n"
        f"Top contributing factors: {json.dumps(result['top_features'], default=str)}\n"
        f"Trend: {trend_note}\n\n"
        "Decide what action(s) to take and call the appropriate tool(s)."
    )

    try:
        response = genai_client.models.generate_content(
            model="gemini-2.5-flash",
            contents=user_message,
            config=types.GenerateContentConfig(
                system_instruction=system_prompt,
                tools=[_gemini_tool],
            ),
        )
    except Exception as e:
        fallback_summary = (
            f"Automated reasoning unavailable ({e}). Flagged for manual review "
            f"as a safe default given severity={result['severity']}."
        )
        row_id = log_to_db(
            patient_ref=patient_ref,
            risk_probability=result["probability"],
            severity=result["severity"],
            urgency="priority",
            summary=fallback_summary,
            action_taken="logged only (LLM unavailable, fell back to manual review flag)",
        )
        return {
            "patient_ref": patient_ref,
            "probability": result["probability"],
            "severity": result["severity"],
            "action": "fallback",
            "actions_taken": [{"tool": "log_to_db", "row_id": row_id, "input": {"urgency": "priority"}}],
            "llm_text": fallback_summary,
            "trend": trend_note,
            "warning": "LLM reasoning layer failed; used safe fallback.",
        }

    actions_taken = []
    text_parts = []
    for part in response.candidates[0].content.parts:
        if getattr(part, "function_call", None) and part.function_call.name:
            fc = part.function_call
            args = dict(fc.args)
            if fc.name == "log_to_db":
                row_id = log_to_db(**args)
                actions_taken.append({"tool": "log_to_db", "row_id": row_id, "input": args})
            elif fc.name == "send_alert":
                alert_result = send_alert(**args)
                actions_taken.append({"tool": "send_alert", "result": alert_result, "input": args})
        elif getattr(part, "text", None):
            text_parts.append(part.text)

    return {
        "patient_ref": patient_ref,
        "probability": result["probability"],
        "severity": result["severity"],
        "action": "agent_decided",
        "actions_taken": actions_taken,
        "llm_text": "".join(text_parts),
        "trend": trend_note,
    }


if __name__ == "__main__":
    df = pd.read_csv("/mnt/user-data/uploads/heart_disease_risk_2026.csv")
    sample = df.sample(1, random_state=7).iloc[0]
    patient = sample.drop("patient_id").to_dict()
    result = run_agent_on_patient(patient, patient_ref=f"P{sample['patient_id']}")
    print(json.dumps(result, indent=2, default=str))
