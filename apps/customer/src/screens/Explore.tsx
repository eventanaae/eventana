import type { ScreenProps } from '../App';
import { C, fredoka, money, Notice, wasPriceFils, cld } from '../ui';
import { pkgName, pkgCapacity, pkgTag, COMING_AR, thName, sortPackages, FIRST_PKG_ID } from '../pkgAr';
import { MIN_PACKAGE_REVIEWS } from '../rating';

export function Explore({ catalogue, draft, update, go, t, social, lang }: ScreenProps) {
  // Celebrations with their own ready-made packages + themes (Kids, Gender
  // Reveal) show the full browse flow; the rest get the "design with us" card.
  const showsFixed = draft.celebrationType === 'kids' || draft.celebrationType === 'gender';
  // Only advertise "pay in 4" when a BNPL method is actually live.
  const bnplLive = (catalogue.paymentMethods ?? []).some((p: any) => (p.name === 'tabby' || p.name === 'tamara') && p.mode === 'live');
  // Tabby is offered on this visit (live, or the partner's QA link): name it on
  // the card instead of a generic "pay in 4" pill. Null when Tabby is off.
  const tabbyShown = Boolean(catalogue.tabbyPromo) && (catalogue.paymentMethods ?? []).some((p: any) => p.name === 'tabby');
  const evType = catalogue.celebrationTypes.find((e) => e.id === draft.celebrationType);
  const evLabel = (lang === 'ar' ? (evType?.labelAr ?? evType?.label) : evType?.label) ?? 'Celebration';
  const themesForType = catalogue.themes.filter((t) => t.celebrationType === draft.celebrationType);

  return (
    <div style={{ padding: '8px 22px 30px', animation: 'rise .35s ease' }}>
      <div style={{ ...fredoka(24), marginBottom: 4 }}>{showsFixed ? evLabel : t('explore.title')}</div>
      <div style={{ fontSize: 12.5, fontWeight: 600, color: C.muted, marginBottom: 16 }}>
        {showsFixed ? t('explore.subKids') : t('explore.subFixed')}
      </div>

      <div className="scroll" style={{ display: 'flex', gap: 8, marginBottom: 18, overflowX: 'auto', paddingBottom: 2 }}>
        {catalogue.celebrationTypes.map((ev) => {
          const active = draft.celebrationType === ev.id;
          return (
            <button
              key={ev.id}
              onClick={() =>
                update({
                  celebrationType: ev.id,
                  celebrationTypeChosen: true,
                  // The celebration is chosen here, so the Build intake's only
                  // question is already answered — never re-ask it.
                  buildAnswered: true,
                  packageId: null,
                  services: {},
                  themeId: null,
                  customTheme: false,
                })
              }
              style={{
                flex: 'none', border: 'none',
                background: active ? C.pink : C.pinkSoft,
                color: active ? '#fff' : '#a76f8d',
                fontSize: 12, fontWeight: 700, padding: '8px 14px',
                borderRadius: 20, cursor: 'pointer', whiteSpace: 'nowrap',
              }}
            >
              {lang === 'ar' ? (ev.labelAr ?? ev.label) : ev.label}
            </button>
          );
        })}
      </div>

      {!showsFixed ? (
        (() => {
          // Per-celebration Arabic coming-soon copy; else the generic strings.
          const coming = lang === 'ar' ? COMING_AR[draft.celebrationType] : undefined;
          return (
        <div style={{ background: C.pinkSoft, borderRadius: 22, padding: 20, textAlign: 'center' }}>
          <div style={fredoka(16)}>{coming?.title ?? t('explore.comingTitle', { label: evLabel })}</div>
          <div style={{ fontSize: 12, fontWeight: 600, color: '#a76f8d', margin: '6px 0 12px', lineHeight: 1.5 }}>
            {coming?.body ?? t('explore.comingBody')}
          </div>
          <button
            onClick={() => { update({ packageId: null }); go('build'); }}
            style={{ background: C.pink, border: 'none', color: '#fff', fontWeight: 700, fontSize: 13, padding: '12px 22px', borderRadius: 18, cursor: 'pointer' }}
          >
            {coming?.cta ?? t('explore.buildYour', { label: evLabel })}
          </button>
        </div>
          );
        })()
      ) : (
        <>
          {/* Browse Themes — pick a look first, or skip straight to a package */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 }}>
            <span style={fredoka(17)}>{t('explore.browseThemes')}</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: C.faint }}>{t('common.swipe')}</span>
          </div>
          <div className="scroll" style={{ display: 'flex', gap: 12, overflowX: 'auto', margin: '0 -22px 6px', padding: '0 22px 6px' }}>
            {themesForType.map((t) => {
              const active = draft.themeId === t.id;
              return (
                <div
                  key={t.id}
                  onClick={() => update({ themeId: active ? null : t.id, customTheme: false })}
                  style={{ flex: 'none', width: 132, cursor: 'pointer' }}
                >
                  <div
                    style={{
                      height: 96, borderRadius: 18, boxShadow: C.shadow,
                      background: t.coverImageUrl ? `#f2e7ee url(${cld(t.coverImageUrl, 200)}) center/cover no-repeat` : t.gradient,
                      border: `2.5px solid ${active ? C.pink : 'transparent'}`,
                    }}
                  />
                  <div style={{ fontSize: 11.5, fontWeight: 700, padding: '8px 2px 0', textAlign: 'center', color: active ? C.pinkDeep : C.ink }}>
                    {active ? `✓ ${thName(t.id, t.name, lang === 'ar')}` : thName(t.id, t.name, lang === 'ar')}
                  </div>
                </div>
              );
            })}
          </div>
          {draft.themeId && (
            <div style={{ margin: '2px 0 6px' }}>
              <Notice tone="ok">{t('explore.themeSelected')}</Notice>
            </div>
          )}

          <div style={{ ...fredoka(17), margin: '20px 0 12px' }}>{t('explore.readyMade')}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {sortPackages(catalogue.packages.filter((p) => p.celebrationType === draft.celebrationType)).map((p) => {
            // A short, on-brand reason to book — falls back to nothing if a
            // package has no blurb yet (t() returns the key when unknown).
            const descKey = `pkgDesc.${p.id}`;
            const desc = t(descKey);
            const hasDesc = Boolean(desc) && desc !== descKey;
            // Bronze leads, highlighted, so the entry price is the first one seen.
            const first = p.id === FIRST_PKG_ID;
            return (
              <div
                key={p.id}
                // Audit 11 Dec: keyboard / screen-reader users can open a package too.
                role="button"
                tabIndex={0}
                onClick={() => { update({ packageId: p.id, services: {} }); go('package'); }}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); update({ packageId: p.id, services: {} }); go('package'); } }}
                style={{ background: '#fff', borderRadius: 24, overflow: 'hidden', boxShadow: C.shadowLg, cursor: 'pointer', border: first ? `2.5px solid ${C.pink}` : undefined }}
              >
                {first && (
                  <div style={{ background: C.pink, color: '#fff', fontSize: 11.5, fontWeight: 800, padding: '7px 14px', display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                    <span>★ {t('pkg.bestStart')}</span>
                    <span style={{ whiteSpace: 'nowrap' }}>{t('common.aed')} {money(p.priceFils)}</span>
                  </div>
                )}
                <div style={{ height: 150, background: p.coverImageUrl ? `#f2e7ee url(${cld(p.coverImageUrl, 380)}) center/cover no-repeat` : p.gradient, position: 'relative' }}>
                  <span style={{ position: 'absolute', top: 12, left: 12, background: p.id === 'summer' ? C.pink : '#fff', color: p.id === 'summer' ? '#fff' : C.pinkDeep, fontSize: 9.5, fontWeight: 700, padding: '4px 10px', borderRadius: 20, letterSpacing: '.5px' }}>
                    {p.id === 'summer' ? t('explore.limitedTime') : pkgTag(p.id, p.tag, lang === 'ar')}
                  </span>
                  {tabbyShown ? (
                  <span data-testid="tabby-label" style={{ position: 'absolute', top: 12, right: 12, background: '#3EEDBF', color: '#292929', fontSize: 9.5, fontWeight: 700, padding: '4px 10px', borderRadius: 20, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ fontWeight: 900, letterSpacing: '.2px' }}>tabby</span>
                    <span>{t('explore.tabbyInstallments', { aed: `${t('common.aed')} ${money(Math.round(p.priceFils / 4))}` })}</span>
                  </span>
                  ) : bnplLive && (
                  <span style={{ position: 'absolute', top: 12, right: 12, background: '#C7F2C2', color: '#2e7d4f', fontSize: 9.5, fontWeight: 700, padding: '4px 10px', borderRadius: 20 }}>
                    {t('explore.installments', { aed: `${t('common.aed')} ${money(Math.round(p.priceFils / 4))}` })}
                  </span>
                  )}
                </div>
                <div style={{ padding: '15px 18px 17px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                    <span style={{ ...fredoka(16), marginTop: 2 }}>{pkgName(p.id, p.name, lang === 'ar')}</span>
                    <div style={{ textAlign: 'right', flex: 'none' }}>
                      <div style={{ fontSize: 10.5, fontWeight: 700, color: C.muted, textDecoration: 'line-through' }}>{t('common.aed')} {money(wasPriceFils(p.priceFils))}</div>
                      <div style={{ fontWeight: 700, fontSize: 16, color: C.pinkDeep, lineHeight: 1.1 }}>{t('common.aed')} {money(p.priceFils)}</div>
                      <span style={{ display: 'inline-block', marginTop: 2, fontSize: 8.5, fontWeight: 800, color: '#fff', background: C.pink, borderRadius: 7, padding: '1px 6px' }}>{t('pkg.percentOff')}</span>
                    </div>
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: C.muted, margin: '4px 0 0', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span>{pkgCapacity(p.id, p.capacity, lang === 'ar')} · {p.durationHours} {t('home.hours')}</span>
                    {social?.packages[p.id] && social.packages[p.id].count >= MIN_PACKAGE_REVIEWS && (
                      <span style={{ fontWeight: 800, color: C.yellowInk, background: C.yellowSoft, borderRadius: 10, padding: '2px 8px', whiteSpace: 'nowrap' }}>
                        ⭐ {social.packages[p.id].avg} ({social.packages[p.id].count})
                      </span>
                    )}
                  </div>
                  {hasDesc && (
                    <div style={{ marginTop: 9, fontSize: 12.5, fontWeight: 600, color: C.muted2, lineHeight: 1.55 }}>
                      {desc}
                    </div>
                  )}
                  {/* Best-selling points shown as soft bubbles. */}
                  {(() => {
                    const hi = [1, 2, 3].map((n) => t(`pkgHi.${p.id}.${n}`)).filter((x) => x && !x.startsWith('pkgHi.'));
                    const chips = hi.length ? hi : p.items.slice(0, 3).map((i) => i.name);
                    return (
                      <div style={{ marginTop: 11, display: 'flex', flexWrap: 'wrap', gap: 7 }}>
                        {chips.map((c) => (
                          <span key={c} style={{ background: C.pinkSoft, color: '#a76f8d', fontSize: 11, fontWeight: 700, padding: '6px 12px', borderRadius: 20 }}>{c}</span>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              </div>
            );
          })}
          </div>

          {/* Build Your Own — part of the Kids Birthday experience */}
          <div
            onClick={() => { update({ packageId: null }); go('build'); }}
            style={{
              marginTop: 18, display: 'flex', alignItems: 'center', gap: 14, background: '#fff',
              borderRadius: 22, padding: 16, boxShadow: C.shadowLg, cursor: 'pointer',
              border: `1.5px dashed ${C.pinkDash}`,
            }}
          >
            <div style={{ width: 50, height: 50, borderRadius: 16, background: 'linear-gradient(135deg,#E9F8F5,#BDEBE4)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 23, flex: 'none' }}>
              🎨
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={fredoka(15)}>{t('explore.byoTitle')}</div>
              <div style={{ fontSize: 11.5, fontWeight: 600, color: C.muted, marginTop: 2, lineHeight: 1.4 }}>
                {t('explore.byoSub')}
              </div>
            </div>
            <span style={{ color: C.pink, fontWeight: 700, fontSize: 18 }}>›</span>
          </div>
        </>
      )}
    </div>
  );
}
