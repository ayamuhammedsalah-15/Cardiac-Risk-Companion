# Cardiac Risk Triage Agent

A goal-based AI agent that classifies heart disease risk from patient data and
decides what action to take on the result.

**Pipeline**: patient data → XGBoost classifier (risk probability, tuned for
~95% recall) → severity bucket (low/medium/high) → for medium/high cases,
Claude reasons over the result and patient context and calls tools
(`log_to_db`, `send_alert`) to act on it. Low-risk cases skip the LLM
entirely as a fast path.

## Project structure

```
backend/
  app.py              Flask API (POST /api/assess, GET /api/cases)
  agent.py            Classifier + Claude reasoning/tool-calling loop
  agent_tools.py       log_to_db, send_alert (Postgres + SMTP)
  heart_disease_model.json   Trained XGBoost model
  model_artifacts.pkl  Encoders, severity thresholds, feature names
  requirements.txt
frontend/
  React + Vite app: patient intake form, risk gauge, recent cases table
```

## Setup

### 1. Database (PostgreSQL)

```bash
createdb heart_agent
```

### 2. Backend

```bash
cd backend
pip install -r requirements.txt

export PGHOST=localhost
export PGPORT=5432
export PGDATABASE=heart_agent
export PGUSER=postgres
export PGPASSWORD=your_password

export ANTHROPIC_API_KEY=your_key   # required for medium/high severity cases

# optional, for real email alerts:
export SMTP_SERVER=smtp.gmail.com
export SMTP_PORT=587
export SMTP_SENDER_EMAIL=you@gmail.com
export SMTP_SENDER_PASSWORD=your_app_password   # use an app password, not your real password
export ALERT_RECIPIENT_EMAIL=clinician@example.com

python app.py
```

This starts the API on `http://localhost:5000` and creates the
`flagged_cases` table on first run.

### 3. Frontend

```bash
cd frontend
npm install
npm run dev
```

Opens on `http://localhost:5173`, proxying `/api` calls to the Flask
backend.

## Notes

- Retraining the classifier: see the training script logic embedded at the
  top of `agent.py`'s model-loading — the model was trained with
  `scale_pos_weight` balancing and a recall-tuned decision threshold
  (0.151) rather than the default 0.5, since missing a high-risk case is
  costlier than a false alarm here.
- Severity buckets: low <15.1%, medium 15.1-50%, high ≥50% — these bounds
  come from the tuned classifier threshold and the original balanced
  threshold, not arbitrary thirds.
- This is a risk-flagging research/portfolio tool, not a certified medical
  device — the agent's system prompt explicitly avoids stating definitive
  diagnoses.
