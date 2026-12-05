import angularConfig from '../../../angular.json';
import firebaseConfig from '../../../firebase.json';

/** Headers Firebase Hosting sends for every path (`source: "**"`). */
function globalHeaders(): Map<string, string> {
  const rule = firebaseConfig.hosting.headers.find((entry) => entry.source === '**');
  return new Map(rule?.headers.map(({ key, value }) => [key, value]) ?? []);
}

/** CSP directives as `name -> sources`. */
function cspDirectives(): Map<string, string[]> {
  const csp = globalHeaders().get('Content-Security-Policy') ?? '';
  return new Map(
    csp
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .filter(([name]) => name)
      .map(([name, ...sources]) => [name, sources]),
  );
}

describe('Firebase Hosting security headers', () => {
  it('sends the basic hardening headers on every path', () => {
    const headers = globalHeaders();
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.get('X-Frame-Options')).toBe('DENY');
    expect(headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
    expect(headers.get('Permissions-Policy')).toContain('camera=()');
  });

  it('only runs scripts from the site itself', () => {
    const csp = cspDirectives();
    expect(csp.get('default-src')).toEqual(["'self'"]);
    expect(csp.get('script-src')).toEqual(["'self'"]);
    expect(csp.get('object-src')).toEqual(["'none'"]);
    expect(csp.get('base-uri')).toEqual(["'self'"]);
    expect(csp.get('frame-ancestors')).toEqual(["'none'"]);
  });

  it('only embeds Google Drive', () => {
    expect(cspDirectives().get('frame-src')).toEqual(['https://drive.google.com']);
  });

  it('only talks to Firebase Authentication and Firestore', () => {
    expect(cspDirectives().get('connect-src')).toEqual([
      "'self'",
      'https://identitytoolkit.googleapis.com',
      'https://securetoken.googleapis.com',
      'https://firestore.googleapis.com',
    ]);
  });

  it('allows Google Fonts', () => {
    const csp = cspDirectives();
    expect(csp.get('style-src')).toContain('https://fonts.googleapis.com');
    expect(csp.get('font-src')).toContain('https://fonts.gstatic.com');
  });

  it('never allows eval or inline scripts', () => {
    const csp = globalHeaders().get('Content-Security-Policy') ?? '';
    expect(csp).not.toContain("'unsafe-eval'");
    expect(cspDirectives().get('script-src')).not.toContain("'unsafe-inline'");
  });

  it('keeps the Firestore rules in the deploy config', () => {
    expect(firebaseConfig.firestore.rules).toBe('firestore.rules');
  });
});

describe('production build', () => {
  it('does not inline critical CSS, whose loader is an inline script the CSP would block', () => {
    const production =
      angularConfig.projects.cursedEpisodes.architect.build.configurations.production;
    expect(production.optimization.styles.inlineCritical).toBe(false);
  });
});

/** Whether a Firebase Hosting `source` glob matches a request path (only the forms used here). */
function sourceMatches(source: string, path: string): boolean {
  if (source === '**') {
    return true;
  }
  const extensions = /^\*\*\/\*\.@\(([\w|]+)\)$/.exec(source);
  if (extensions) {
    return new RegExp(`\.(${extensions[1]})$`).test(path);
  }
  if (source.startsWith('/') && !/[*?!@+(]/.test(source)) {
    return source === path;
  }
  throw new Error(`Unsupported source in the test: ${source}`);
}

/** `Cache-Control` values of every header rule matching `path`, in config order. */
function cacheControls(path: string): string[] {
  return firebaseConfig.hosting.headers
    .filter((rule) => sourceMatches(rule.source, path))
    .flatMap((rule) => rule.headers.filter(({ key }) => key === 'Cache-Control'))
    .map(({ value }) => value);
}

describe('Firebase Hosting cache headers', () => {
  // Headers match the requested path, not the file a rewrite serves: "/" and the app routes
  // are index.html too.
  const htmlPaths = [
    '/',
    '/index.html',
    '/login',
    '/series/mi-serie',
    '/series/mi-serie/seasons/2/episodes/16',
    '/admin',
    '/admin/series/new',
  ];
  const hashedAssets = [
    '/main-FTL2XDDB.js',
    '/chunk-BB_aHEMj.js',
    '/styles-FIIXSE7R.css',
    '/media/icon-ABC123.svg',
    '/media/font-ABC123.woff2',
  ];

  it.each(htmlPaths)('sends "no-cache" for every HTML response: %s', (path) => {
    // Whatever order Firebase applies matching rules in, HTML only ever gets "no-cache".
    const values = cacheControls(path);
    expect(values.length).toBeGreaterThan(0);
    expect(new Set(values)).toEqual(new Set(['no-cache']));
  });

  it.each(hashedAssets)('keeps hashed assets immutable for a year: %s', (path) => {
    // The asset rule comes last: when several rules set the same header, the last one wins.
    expect(cacheControls(path).at(-1)).toBe('public, max-age=31536000, immutable');
  });

  it('rewrites every route to index.html, the only HTML file of the build', () => {
    expect(firebaseConfig.hosting.rewrites).toEqual([{ source: '**', destination: '/index.html' }]);
  });

  it('keeps the security headers out of the cache rules', () => {
    const securityRules = firebaseConfig.hosting.headers.filter((rule) =>
      rule.headers.some(({ key }) => key === 'Content-Security-Policy'),
    );
    expect(securityRules.map((rule) => rule.source)).toEqual(['**']);
    expect(securityRules[0].headers.map(({ key }) => key)).not.toContain('Cache-Control');
  });
});
