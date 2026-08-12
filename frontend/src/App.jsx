import { useState, useEffect } from 'react'
import HeartIllustration from './HeartIllustration'
import DoctorRecommendations from './DoctorRecommendations'

const FIELD_DEFS = [
  { key: 'age', label: 'Age', type: 'number' },
  { key: 'sex', label: 'Sex', type: 'select', options: ['Male', 'Female'] },
  { key: 'resting_bp_systolic', label: 'Resting BP (systolic)', type: 'number' },
  { key: 'resting_bp_diastolic', label: 'Resting BP (diastolic)', type: 'number' },
  { key: 'cholesterol_total', label: 'Total cholesterol', type: 'number' },
  { key: 'hdl', label: 'HDL', type: 'number' },
  { key: 'ldl', label: 'LDL', type: 'number' },
  { key: 'triglycerides', label: 'Triglycerides', type: 'number' },
  { key: 'fasting_blood_sugar', label: 'Fasting blood sugar', type: 'number' },
  { key: 'hba1c', label: 'HbA1c', type: 'number', step: '0.1' },
  { key: 'bmi', label: 'BMI', type: 'number', step: '0.1' },
  { key: 'resting_heart_rate', label: 'Resting heart rate', type: 'number' },
  { key: 'max_heart_rate_achieved', label: 'Max heart rate achieved', type: 'number' },
  { key: 'chest_pain_type', label: 'Chest pain type', type: 'select', options: ['Asymptomatic', 'Non-Anginal Pain', 'Atypical Angina', 'Typical Angina'] },
  { key: 'exercise_induced_angina', label: 'Exercise-induced angina', type: 'checkbox' },
  { key: 'st_depression', label: 'ST depression', type: 'number', step: '0.1' },
  { key: 'family_history', label: 'Family history', type: 'checkbox' },
  { key: 'smoker_status', label: 'Smoker status', type: 'select', options: ['Never', 'Current', 'Former'] },
  { key: 'alcohol_units_per_week', label: 'Alcohol units/week', type: 'number', step: '0.1' },
  { key: 'exercise_minutes_per_week', label: 'Exercise min/week', type: 'number' },
  { key: 'sleep_hours', label: 'Sleep hours', type: 'number', step: '0.1' },
  { key: 'stress_score', label: 'Stress score (0-100)', type: 'number', step: '0.1' },
  { key: 'wearable_owner', label: 'Wearable owner', type: 'checkbox' },
  { key: 'daily_steps', label: 'Daily steps', type: 'number' },
  { key: 'diet_quality_score', label: 'Diet quality score (0-100)', type: 'number', step: '0.1' },
]

const SAMPLE_PATIENTS = {
  'Low risk example': {
    age: 34, sex: 'Female', resting_bp_systolic: 112, resting_bp_diastolic: 72,
    cholesterol_total: 165, hdl: 68, ldl: 85, triglycerides: 90, fasting_blood_sugar: 88,
    hba1c: 5.1, bmi: 22.4, resting_heart_rate: 64, max_heart_rate_achieved: 190,
    chest_pain_type: 'Asymptomatic', exercise_induced_angina: false, st_depression: 0.2,
    family_history: false, smoker_status: 'Never', alcohol_units_per_week: 2,
    exercise_minutes_per_week: 220, sleep_hours: 7.5, stress_score: 28,
    wearable_owner: true, daily_steps: 9200, diet_quality_score: 78,
  },
  'High risk example': {
    age: 61, sex: 'Male', resting_bp_systolic: 152, resting_bp_diastolic: 96,
    cholesterol_total: 260, hdl: 34, ldl: 168, triglycerides: 230, fasting_blood_sugar: 148,
    hba1c: 7.2, bmi: 31.5, resting_heart_rate: 88, max_heart_rate_achieved: 138,
    chest_pain_type: 'Typical Angina', exercise_induced_angina: true, st_depression: 2.4,
    family_history: true, smoker_status: 'Current', alcohol_units_per_week: 14,
    exercise_minutes_per_week: 30, sleep_hours: 5.2, stress_score: 82,
    wearable_owner: false, daily_steps: 2600, diet_quality_score: 32,
  },
}

const emptyPatient = Object.fromEntries(FIELD_DEFS.map(f => [f.key, f.type === 'checkbox' ? false : '']))

function Gauge({ probability }) {
  const pct = Math.max(0, Math.min(100, probability * 100))
  return (
    <div className="gauge-wrap">
      <div className="gauge-track" style={{ position: 'relative' }}>
        <div className="gauge-zone-low" />
        <div className="gauge-zone-medium" />
        <div className="gauge-zone-high" />
        <div className="gauge-marker" style={{ left: `${pct}%` }} />
      </div>
      <div className="gauge-labels">
        <span>0%</span>
        <span>15.1%</span>
        <span>50%</span>
        <span>100%</span>
      </div>
    </div>
  )
}

function SeverityBadge({ severity }) {
  return <span className={`severity-badge severity-${severity}`}>{severity}</span>
}

function ReportHeader({ probability, severity }) {
  return (
    <div className="heart-wrap">
      <HeartIllustration severity={severity} size={110} />
    </div>
  )
}

export default function App() {
  const [patient, setPatient] = useState(emptyPatient)
  const [patientRef, setPatientRef] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [cases, setCases] = useState([])

  const loadCases = async () => {
    try {
      const res = await fetch('/api/cases?limit=10')
      if (res.ok) setCases(await res.json())
    } catch { /* backend not running yet */ }
  }

  useEffect(() => { loadCases() }, [])

  const updateField = (key, value) => setPatient(p => ({ ...p, [key]: value }))

  const loadSample = (name) => {
    setPatient(SAMPLE_PATIENTS[name])
    setPatientRef(name.includes('High') ? 'SAMPLE-HIGH' : 'SAMPLE-LOW')
  }

  const submit = async () => {
    setLoading(true)
    setError(null)
    setResult(null)
    try {
      const res = await fetch('/api/assess', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...patient, patient_ref: patientRef || 'unlabeled' }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Request failed')
      setResult(data)
      loadCases()
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <div className="header">
        <div className="header-left">
          <div className="header-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
              <path d="M12 21C12 21 4 15.5 4 9.5C4 6.5 6.2 4.5 9 4.5C10.6 4.5 12 5.3 12 7C12 5.3 13.4 4.5 15 4.5C17.8 4.5 20 6.5 20 9.5C20 15.5 12 21 12 21Z" fill="currentColor"/>
            </svg>
          </div>
          <div>
            <h1>Cardiac Risk Companion</h1>
            <div className="subtitle">A gentle first check on your heart health</div>
          </div>
        </div>
      </div>

      <div className="layout">
        <div className="panel">
          <h2>Tell us about you</h2>
          <p className="panel-sub">A few health details so we can check in on your heart</p>

          <div className="field-grid" style={{ marginBottom: 14 }}>
            <div className="field">
              <label>Patient reference</label>
              <input value={patientRef} onChange={e => setPatientRef(e.target.value)} placeholder="e.g. P-1042" />
            </div>
          </div>

          <div className="btn-row" style={{ marginTop: 0, marginBottom: 16 }}>
            {Object.keys(SAMPLE_PATIENTS).map(name => (
              <button key={name} className="btn" onClick={() => loadSample(name)}>{name}</button>
            ))}
          </div>

          <div className="field-grid">
            {FIELD_DEFS.map(f => (
              <div key={f.key} className={`field ${f.type === 'checkbox' ? 'checkbox' : ''}`}>
                {f.type === 'select' ? (
                  <>
                    <label>{f.label}</label>
                    <select value={patient[f.key]} onChange={e => updateField(f.key, e.target.value)}>
                      <option value="">Select...</option>
                      {f.options.map(o => <option key={o} value={o}>{o}</option>)}
                    </select>
                  </>
                ) : f.type === 'checkbox' ? (
                  <>
                    <input type="checkbox" checked={!!patient[f.key]} onChange={e => updateField(f.key, e.target.checked)} id={f.key} />
                    <label htmlFor={f.key}>{f.label}</label>
                  </>
                ) : (
                  <>
                    <label>{f.label}</label>
                    <input type="number" step={f.step || '1'} value={patient[f.key]} onChange={e => updateField(f.key, e.target.value === '' ? '' : Number(e.target.value))} />
                  </>
                )}
              </div>
            ))}
          </div>

          <div className="btn-row">
            <button className="btn btn-primary" onClick={submit} disabled={loading}>
              {loading ? 'Assessing...' : 'Run risk assessment'}
            </button>
          </div>
        </div>

        <div className="panel">
          <h2>Your report</h2>
          <p className="panel-sub">A simple, visual summary of your assessment</p>

          {error && (
            <div className="error-box">
              {error}
              {result === null && null}
            </div>
          )}

          {!result && !error && (
            <div className="result-empty">Fill in the form and run an assessment to see your personalized heart health report here.</div>
          )}

          {result && (
            <div>
              <ReportHeader probability={result.probability} severity={result.severity} />
              <div className="stat-row">
                <span className="big-number">{(result.probability * 100).toFixed(1)}%</span>
                <SeverityBadge severity={result.severity} />
              </div>
              <Gauge probability={result.probability} />

              <div className="metric-grid">
                <div className="metric-card">
                  <div className="metric-label">RISK LEVEL</div>
                  <div className="metric-value" style={{ textTransform: 'capitalize' }}>{result.severity}</div>
                </div>
                <div className="metric-card">
                  <div className="metric-label">PATIENT</div>
                  <div className="metric-value">{result.patient_ref}</div>
                </div>
                <div className="metric-card">
                  <div className="metric-label">TREND</div>
                  <div className="metric-value" style={{ fontSize: 11.5 }}>
                    {result.trend && result.trend.includes('UP') ? '↑ rising' : result.trend && result.trend.includes('DOWN') ? '↓ falling' : '— stable'}
                  </div>
                </div>
              </div>

              {result.action === 'none' && (
                <p style={{ color: 'var(--text-muted)', fontSize: 13, textAlign: 'center' }}>
                  Your numbers look reassuring right now — no action needed, just keep up your healthy habits.
                </p>
              )}

              {result.actions_taken && (
                <>
                  <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>{result.llm_text}</p>
                  <ul className="actions-list">
                    {result.actions_taken.map((a, i) => (
                      <li key={i}>
                        <strong>{a.tool === 'log_to_db' ? 'Logged for review' : 'Alert sent'}</strong>
                        {a.tool === 'log_to_db' && ` — urgency: ${a.input.urgency}`}
                        {a.tool === 'send_alert' && ` — ${a.result.status}${a.result.reason ? `: ${a.result.reason}` : ''}`}
                      </li>
                    ))}
                  </ul>
                </>
              )}

              <DoctorRecommendations severity={result.severity} />
            </div>
          )}

          <h2 style={{ marginTop: 32 }}>Recent check-ins</h2>
          {cases.length === 0 ? (
            <div className="result-empty" style={{ padding: '20px 0' }}>No flagged cases yet.</div>
          ) : (
            <table>
              <thead>
                <tr><th>Patient</th><th>Risk</th><th>Severity</th><th>Urgency</th></tr>
              </thead>
              <tbody>
                {cases.map(c => (
                  <tr key={c.id}>
                    <td>{c.patient_ref}</td>
                    <td>{(c.risk_probability * 100).toFixed(1)}%</td>
                    <td><SeverityBadge severity={c.severity} /></td>
                    <td>{c.urgency}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  )
}
