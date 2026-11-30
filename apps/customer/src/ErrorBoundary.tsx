import { Component, type ErrorInfo, type ReactNode } from 'react';
import { C } from './ui';

/**
 * Last line of defence against a white screen.
 *
 * Before this, any render error (or a code-split chunk that failed to load,
 * e.g. a stale tab after a deploy) unmounted the whole app and left the
 * customer on a blank page with no way forward. Now they see a short message in
 * both languages, a Reload button (their saved draft survives a reload) and the
 * WhatsApp number, and the error is written to the console for debugging.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[eventana] render error', error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        role="alert"
        style={{
          minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          gap: 12, padding: '32px 22px', textAlign: 'center', fontFamily: 'system-ui, -apple-system, sans-serif',
          background: '#fff', color: C.ink,
        }}
      >
        <div style={{ fontSize: 40 }} aria-hidden="true">🎈</div>
        <div style={{ fontWeight: 800, fontSize: 18 }}>Something went wrong on this page</div>
        <div dir="rtl" style={{ fontWeight: 800, fontSize: 18 }}>صار خلل بسيط في الصفحة</div>
        <div style={{ fontSize: 13.5, maxWidth: 340, lineHeight: 1.6, color: C.muted2 }}>
          Your party details are saved. Reload to carry on, or message us on WhatsApp.
          <br />
          <span dir="rtl">تفاصيل حفلتج محفوظة. حدّثي الصفحة وكمّلي، أو كلمينا على واتساب.</span>
        </div>
        <button
          onClick={() => window.location.reload()}
          style={{ marginTop: 6, background: C.pink, color: '#fff', border: 'none', borderRadius: 16, padding: '12px 28px', fontWeight: 800, fontSize: 14, cursor: 'pointer' }}
        >
          Reload · تحديث
        </button>
        <a href="https://wa.me/971564500777" style={{ fontSize: 13, fontWeight: 700, color: C.pinkDeep, textDecoration: 'none' }}>
          WhatsApp 056 450 0777
        </a>
      </div>
    );
  }
}
