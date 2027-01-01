import { describe, it, expect } from 'vitest';
import { describeDevice } from './device';

const SAFARI = 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const CHROME = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';

describe('describeDevice', () => {
  it.each([
    [`Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) ${SAFARI}`, 5, 'iPad · Safari'],
    [`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${SAFARI}`, 5, 'iPad · Safari'],
    [`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${SAFARI}`, 0, 'Mac · Safari'],
    [`Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/140.0 Mobile Safari/604.1`, 5, 'iPhone · Chrome'],
    [`Mozilla/5.0 (Linux; Android 14) ${CHROME.replace('Safari', 'Mobile Safari')}`, 5, 'Android phone · Chrome'],
    [`Mozilla/5.0 (Linux; Android 14) SamsungBrowser/25.0 ${CHROME}`, 5, 'Android tablet · Samsung Internet'],
    [`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CHROME} Edg/140.0`, 0, 'Windows · Edge'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 0, 'Linux · Firefox'],
  ])('%s (%i touch points) is %s', (ua, touch, label) => {
    expect(describeDevice(ua, touch)).toBe(label);
  });

  it('says when nothing is recognised', () => {
    expect(describeDevice('curl/8.0', 0)).toBe('Unknown device');
  });
});
