import { dropEdgeToEdgeOnAndroid } from './viewportFit';

const ANDROID =
  'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

function viewport(content: string) {
  document.head.innerHTML = `<meta name="viewport" content="${content}">`;
  return document.querySelector<HTMLMetaElement>('meta[name="viewport"]')!;
}

afterEach(() => {
  document.head.innerHTML = '';
});

describe('dropEdgeToEdgeOnAndroid', () => {
  it('drops viewport-fit=cover on Android and keeps the rest', () => {
    const meta = viewport(
      'width=device-width, initial-scale=1, viewport-fit=cover',
    );

    dropEdgeToEdgeOnAndroid(document, ANDROID);

    expect(meta.content).toBe('width=device-width, initial-scale=1');
  });

  it('keeps the keyboard setting when it drops cover', () => {
    const meta = viewport(
      'width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content',
    );

    dropEdgeToEdgeOnAndroid(document, ANDROID);

    expect(meta.content).toBe(
      'width=device-width, initial-scale=1, interactive-widget=resizes-content',
    );
  });

  it('keeps edge-to-edge on an iPhone', () => {
    const meta = viewport(
      'width=device-width, initial-scale=1, viewport-fit=cover',
    );

    dropEdgeToEdgeOnAndroid(document, IPHONE);

    expect(meta.content).toBe(
      'width=device-width, initial-scale=1, viewport-fit=cover',
    );
  });

  it('leaves a page without a viewport meta alone', () => {
    expect(() => dropEdgeToEdgeOnAndroid(document, ANDROID)).not.toThrow();
  });
});
