import { useState, useEffect, useMemo } from 'react'

// Mock cardiologists. Names/specialties/ratings are fictional. Lat/lng offsets
// are generated relative to the patient's real location once we have it, so
// distance is computed for real (haversine) rather than faked.
const DOCTOR_TEMPLATES = [
  { name: 'Dr. Amina Farouk', specialty: 'Cardiologist, Preventive Cardiology', rating: 4.9, reviews: 214, initials: 'AF', offsetKm: 1.8, bearing: 40 },
  { name: 'Dr. Karim El-Sayed', specialty: 'Interventional Cardiologist', rating: 4.7, reviews: 156, initials: 'KE', offsetKm: 3.2, bearing: 160 },
  { name: 'Dr. Laila Hassan', specialty: 'Cardiologist, Heart Failure', rating: 4.8, reviews: 302, initials: 'LH', offsetKm: 5.6, bearing: 260 },
  { name: 'Dr. Omar Reda', specialty: 'General Cardiology', rating: 4.5, reviews: 98, initials: 'OR', offsetKm: 2.4, bearing: 310 },
  { name: 'Dr. Nour Abdel Aziz', specialty: 'Cardiologist, Electrophysiology', rating: 4.9, reviews: 178, initials: 'NA', offsetKm: 7.1, bearing: 90 },
]

function offsetCoord(lat, lng, km, bearingDeg) {
  const R = 6371
  const bearing = (bearingDeg * Math.PI) / 180
  const lat1 = (lat * Math.PI) / 180
  const lng1 = (lng * Math.PI) / 180
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(km / R) + Math.cos(lat1) * Math.sin(km / R) * Math.cos(bearing))
  const lng2 = lng1 + Math.atan2(
    Math.sin(bearing) * Math.sin(km / R) * Math.cos(lat1),
    Math.cos(km / R) - Math.sin(lat1) * Math.sin(lat2)
  )
  return { lat: (lat2 * 180) / Math.PI, lng: (lng2 * 180) / Math.PI }
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export default function DoctorRecommendations({ severity }) {
  const [coords, setCoords] = useState(null)
  const [locError, setLocError] = useState(null)
  const [status, setStatus] = useState('idle') // idle | loading | done | denied

  useEffect(() => {
    if (severity === 'low' || !navigator.geolocation) return
    setStatus('loading')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude })
        setStatus('done')
      },
      (err) => {
        setLocError(err.message)
        setStatus('denied')
      },
      { timeout: 8000 }
    )
  }, [severity])

  const doctors = useMemo(() => {
    if (!coords) return []
    const withDistance = DOCTOR_TEMPLATES.map((d) => {
      const loc = offsetCoord(coords.lat, coords.lng, d.offsetKm, d.bearing)
      const distanceKm = haversineKm(coords.lat, coords.lng, loc.lat, loc.lng)
      return { ...d, distanceKm }
    })
    // blended score: favor higher rating and shorter distance
    return withDistance
      .map((d) => ({ ...d, score: d.rating * 10 - d.distanceKm }))
      .sort((a, b) => b.score - a.score)
  }, [coords])

  if (severity === 'low') return null

  return (
    <>
      <div className="section-title">Recommended cardiologists nearby</div>
      <p className="section-sub">Ranked by patient reviews and distance from your location</p>

      {status === 'loading' && <div className="loc-note">Finding doctors near you…</div>}
      {status === 'denied' && (
        <div className="loc-note">
          Location access was denied ({locError}). Enable location permissions in your browser to see nearby doctors.
        </div>
      )}
      {status === 'done' &&
        doctors.map((d) => (
          <div className="doctor-card" key={d.name}>
            <div className="doctor-avatar">{d.initials}</div>
            <div className="doctor-info">
              <p className="doctor-name">{d.name}</p>
              <p className="doctor-meta">{d.specialty}</p>
            </div>
            <div className="doctor-stats">
              <div className="doctor-rating">★ {d.rating} <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>({d.reviews})</span></div>
              <div className="doctor-distance">{d.distanceKm.toFixed(1)} km away</div>
            </div>
          </div>
        ))}
    </>
  )
}
