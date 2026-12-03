// تجزئة SHA-256 (تتطلب سياقاً آمناً: HTTPS أو localhost، وهو متوفر في GitHub Pages).
export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// تسلسل JSON ثابت (مفاتيح مرتبة) كي لا يتغير الناتج بتغير ترتيب المفاتيح بعد القراءة/الكتابة.
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}
