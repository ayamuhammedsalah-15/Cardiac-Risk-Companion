export default function HeartIllustration({ severity = 'default', size = 120 }) {
  const colors = {
    low: '#4CAF7D',
    medium: '#E5A339',
    high: '#E75C4A',
    default: '#E75C4A',
  }
  const fill = colors[severity] || colors.default

  return (
    <svg width={size} height={size} viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="60" cy="60" r="58" fill={fill} opacity="0.08" />
      <path
        d="M60 92C60 92 25 68 25 45C25 32 34 23 46 23C53 23 58 27 60 32C62 27 67 23 74 23C86 23 95 32 95 45C95 68 60 92 60 92Z"
        fill={fill}
        opacity="0.9"
      />
      <path
        d="M38 55L48 55L53 45L58 65L64 50L68 55L82 55"
        stroke="#FFF6F3"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  )
}
