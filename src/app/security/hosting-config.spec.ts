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
