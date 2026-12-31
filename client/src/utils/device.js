// A short, readable device label for crash reports, such as "iPad · Safari".

const DEVICES = [
  [/iPad/, 'iPad'],
  [/iPhone/, 'iPhone'],
  [/Android.*Mobile/, 'Android phone'],
  [/Android/, 'Android tablet'],
  [/Macintosh/, 'Mac'],
  [/Windows/, 'Windows'],
  [/Linux/, 'Linux'],
];

// Order matters: Edge and Samsung Internet also say "Chrome", and Chrome also says "Safari"
const BROWSERS = [
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/(Firefox|FxiOS)\//, 'Firefox'],
  [/(Chrome|CriOS)\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

const firstMatch = (rules, text) => rules.find(([pattern]) => pattern.test(text))?.[1];

export function describeDevice(
  userAgent = globalThis.navigator?.userAgent ?? '',
  touchPoints = globalThis.navigator?.maxTouchPoints ?? 0,
) {
  let device = firstMatch(DEVICES, userAgent);
  // iPadOS asks for desktop sites with a Mac user agent; only the touch screen gives it away
  if (device === 'Mac' && touchPoints > 1) device = 'iPad';
  return [device, firstMatch(BROWSERS, userAgent)].filter(Boolean).join(' · ') || 'Unknown device';
}
