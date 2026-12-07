import { useEffect, useState } from 'react';
import type { ScreenProps } from '../App';
import { C, fredoka, money, SectionTitle, wasPriceFils, cld } from '../ui';
import { pkgName, pkgCapacity, pkgTag, thName, sortPackages, FIRST_PKG_ID } from '../pkgAr';

export function Home({ catalogue, draft, shopCart, update, go, customerName, t, lang }: ScreenProps) {
  const hour = new Date().getHours();

  // Welcome-discount pop-up: show once per VISIT — remembered in sessionStorage,
  // so a returning customer sees it again every new session (but it won't nag on
  // every in-session navigation). A big attention-grabber pushing WELCOME10.
  const [showPromo, setShowPromo] = useState(false);
  useEffect(() => {
    try { if (!sessionStorage.getItem('eventana_welcome_promo_v1')) setShowPromo(true); }
    catch { /* private mode — just don't show */ }
  }, []);
  const dismissPromo = () => {
    setShowPromo(false);
    try { sessionStorage.setItem('eventana_welcome_promo_v1', '1'); } catch { /* ignore */ }
  };
  const greeting = hour < 12 ? t('home.morning') : hour < 18 ? t('home.afternoon') : t('home.evening');
  const realName = (customerName || '').trim().split(' ')[0];
  // No name yet: a warm welcome instead of "Good morning there" / a "T" avatar.
  const firstName = realName || (lang === 'ar' ? 'أهلاً فيج' : 'Welcome');
  const initial = realName ? realName.charAt(0).toUpperCase() : '🎈';

  // "Pick up where you left off": both carts persist across a refresh, so surface
  // them here — a party in progress (package/services chosen) and/or shop items —
  // instead of leaving the saved cart hidden.
  const hasParty = !!draft.packageId || Object.values(draft.services).some((q) => q > 0);
  // Count only items that still exist in the live catalogue, so a stale/removed
  // shop id can never conjure a "continue" card for something that's gone.
  const shopCount = Object.entries(shopCart ?? {}).reduce(
    (s, [id, q]) => s + (q > 0 && catalogue.services.some((sv) => sv.id === id) ? q : 0),
    0,
  );
  const resumePkg = catalogue.packages.find((p) => p.id === draft.packageId);
  const resumeCt = catalogue.celebrationTypes.find((c) => c.id === draft.celebrationType);
  const partyLabel =
    (resumePkg ? pkgName(resumePkg.id, resumePkg.name, lang === 'ar') : null) ??
    (resumeCt ? (lang === 'ar' ? (resumeCt.labelAr ?? resumeCt.label) : resumeCt.label) : null) ??
    t('home.resumeParty');
  // The Home "popular packages" strip is the kids-birthday showcase, Bronze
  // first (owner, 7 Dec): the catalogue arrives priciest-first, which used to
  // show Golden/Spa/Summer here and leave Bronze out of the strip entirely.
  const popular = sortPackages(catalogue.packages.filter((p) => p.celebrationType === 'kids')).slice(0, 3);
  const popularThemes = catalogue.themes.filter((t) => t.popular && t.celebrationType === 'kids');
  const kidsThemesAll = catalogue.themes.filter((t) => t.celebrationType === 'kids');
  const trending = (popularThemes.length >= 4 ? popularThemes : kidsThemesAll).slice(0, 12);

  const pickCelebration = (id: string, route: 'explore' | 'build') => {
    // Switching celebration type resets the build so pricing stays
    // coherent, and re-opens the Build intake so the age and head-count
    // answers are re-confirmed for the new celebration.
    update({
      celebrationType: id,
      celebrationTypeChosen: true,
      // Picking a celebration here IS the intake's only question (age moved to
      // checkout), so mark it answered and go straight into Build/Explore —
      // never bounce the customer back to a "what are you celebrating?" re-ask.
      buildAnswered: true,
      packageId: null,
      services: {},
      themeId: null,
      customTheme: false,
    });
    go(route);
  };

  return (
    <div style={{ padding: '10px 22px 30px', animation: 'rise .35s ease' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
        <div>
          <div style={{ fontSize: 12, color: C.muted, fontWeight: 600, letterSpacing: '.4px' }}>
            {greeting}
          </div>
          <div style={{ ...fredoka(23), marginTop: 2 }}>{firstName} ✨</div>
        </div>
        <div
          style={{
            width: 42, height: 42, borderRadius: '50%', background: C.pink, color: '#fff',
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 15,
          }}
        >
          {initial}
        </div>
      </div>

      <div
        style={{
          background: 'linear-gradient(135deg,#FDE0EE 0%,#F9C6DC 55%,#BDEBE4 130%)',
          borderRadius: 26,
          padding: '24px 24px 22px',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div style={{ position: 'absolute', top: -30, right: -30, width: 130, height: 130, borderRadius: '50%', background: 'rgba(255,255,255,.5)' }} />
        <div style={{ position: 'absolute', bottom: -44, right: 36, width: 80, height: 80, borderRadius: '50%', background: 'rgba(247,201,72,.28)' }} />
        <div style={{ position: 'relative', fontFamily: "'Sacramento', cursive", fontSize: 24, color: C.pinkDeep, lineHeight: 1 }}>
          {t('home.brand')}
        </div>
        <div style={{ position: 'relative', ...fredoka(27), lineHeight: 1.2, marginTop: 7 }}>
          {t('home.hero')}
        </div>
        <div style={{ position: 'relative', fontSize: 12.5, fontWeight: 600, color: '#8b7d84', lineHeight: 1.55, marginTop: 9 }}>
          {t('home.heroSub')}
        </div>
      </div>

      {/* Eventana Sessions — Coming Soon teaser (owner: build hype before launch) */}
      <div style={{ marginTop: 16, borderRadius: 22, padding: '16px 18px', background: 'linear-gradient(135deg,#F3E9FB,#FDE7F1)', border: `1.5px dashed ${C.pink}`, position: 'relative', overflow: 'hidden' }}>
        <span style={{ display: 'inline-block', background: C.pink, color: '#fff', fontSize: 10, fontWeight: 800, letterSpacing: '.5px', padding: '4px 11px', borderRadius: 999, marginBottom: 9 }}>
          {lang === 'ar' ? 'قريباً ✨' : 'COMING SOON ✨'}
        </span>
        <div style={fredoka(17)}>{lang === 'ar' ? 'جلسات إيفنتانا 🎨' : 'Eventana Sessions 🎨'}</div>
        <div style={{ fontSize: 12.5, fontWeight: 600, color: '#8b7d84', marginTop: 5, lineHeight: 1.55 }}>
          {lang === 'ar'
            ? 'أول ورشة: دفتر الريزون ✨ جلسة إبداعية تصمّمين فيها دفترك بالريزون على ذوقك. ترقبوا التفاصيل قريباً!'
            : 'First workshop: Resin Journal ✨ A creative session where you design your own resin notebook. Details coming soon!'}
        </div>
      </div>

      {/* Pick up where you left off — the saved party draft and/or shop basket */}
      {(hasParty || shopCount > 0) && (
        <div style={{ marginTop: 16, background: '#fff', borderRadius: 22, padding: '14px 16px', boxShadow: C.shadowLg, border: `1.5px solid ${C.pink}` }}>
          <div style={{ ...fredoka(15), marginBottom: 6 }}>🧺 {t('home.resumeTitle')}</div>
          {hasParty && (
            <div onClick={() => {
              // Resume at the right step — don't skip the theme/castle choice the
              // normal flow forces (otherwise a backdrop/castle cart lands at pay
              // with nothing chosen).
              const pkg = catalogue.packages.find((p) => p.id === draft.packageId);
              const isSpaMovie = pkg?.id === 'spa' || pkg?.id === 'movie';
              const pkgNeedsTheme = Boolean(pkg) && !isSpaMovie && !(draft.themeId || draft.customTheme);
              const needsCastle = Boolean(pkg?.hasCastleChoice) && !draft.castleVariant;
              const byoNeedsTheme = !pkg
                && Object.keys(draft.services).some((id) => catalogue.services.find((s) => s.id === id)?.categoryId === 'backdrop')
                && !(draft.themeId || draft.customTheme);
              go(pkg && (needsCastle || pkgNeedsTheme) ? 'package' : byoNeedsTheme ? 'theme' : 'checkout');
            }} style={{ display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', padding: '8px 0' }}>
              <div style={{ width: 40, height: 40, borderRadius: 12, background: 'linear-gradient(135deg,#FDE0EE,#F9C6DC)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, flex: 'none' }}>🎉</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{partyLabel}</div>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: C.muted }}>{t('home.resumeParty')}</div>
              </div>
              <span style={{ color: C.pink, fontWeight: 700, fontSize: 13, flex: 'none' }}>{t('home.resumeContinue')} ›</span>
            </div>
          )}
          {shopCount > 0 && (
            <div onClick={() => go('shop')} style={{ display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', padding: '8px 0', borderTop: hasParty ? '1px solid #f0e2ea' : 'none' }}>
              <div style={{ width: 40, height: 40, borderRadius: 12, background: 'linear-gradient(135deg,#F3E9FB,#D9B8E8)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, flex: 'none' }}>🛍️</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>{t('home.resumeShop')}</div>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: C.muted }}>{shopCount} {t('home.resumeItems')}</div>
              </div>
              <span style={{ color: C.pink, fontWeight: 700, fontSize: 13, flex: 'none' }}>{t('home.resumeContinue')} ›</span>
            </div>
          )}
        </div>
      )}

      {/* Two clear, premium ways to begin */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
        <OptionCard
          icon="🎁"
          tint="linear-gradient(135deg,#FDE0EE,#F9C6DC)"
          title={t('home.exploreTitle')}
          sub={t('home.exploreSub')}
          onClick={() => go('explore')}
        />
        <OptionCard
          icon="🎨"
          tint="linear-gradient(135deg,#E9F8F5,#BDEBE4)"
          title={t('home.buildTitle')}
          sub={t('home.buildSub')}
          // Build-Your-Own is package-free — drop any chosen package on entry so a
          // sticky buildAnswered can't carry a stale package into a fresh build.
          onClick={() => { update({ packageId: null }); go('build'); }}
        />
      </div>

      <SectionTitle style={{ marginBottom: 4 }}>{t('home.celebrating')}</SectionTitle>
      <div style={{ fontSize: 12, fontWeight: 600, color: C.muted, marginBottom: 12 }}>
        {t('home.celebratingSub')}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {catalogue.celebrationTypes.map((ev) => (
          <div
            key={ev.id}
            onClick={() => pickCelebration(ev.id, ev.route)}
            style={{
              borderRadius: 20,
              cursor: 'pointer',
              border: `2px solid ${draft.celebrationType === ev.id ? C.pink : 'transparent'}`,
              background: '#fff',
              overflow: 'hidden',
              boxShadow: C.shadow,
            }}
          >
            <div style={{ height: 56, background: ev.gradient }} />
            <div style={{ padding: '9px 12px 11px' }}>
              <div style={{ fontWeight: 700, fontSize: 12.5 }}>{lang === 'ar' ? (ev.labelAr ?? ev.label) : ev.label}</div>
              <div style={{ fontSize: 10, fontWeight: 600, color: C.muted, marginTop: 2 }}>{lang === 'ar' ? (ev.subAr ?? ev.sub) : ev.sub}</div>
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', margin: '28px 0 14px' }}>
        <span style={fredoka(19)}>{t('home.popular')}</span>
        <a onClick={() => go('explore')} style={{ fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
          {t('common.seeAll')}
        </a>
      </div>
      <div className="scroll" style={{ display: 'flex', gap: 14, overflowX: 'auto', margin: '0 -22px', padding: '0 22px 6px' }}>
        {popular.map((p) => (
          <div
            key={p.id}
            onClick={() => { update({ celebrationType: p.celebrationType ?? 'kids', packageId: p.id, services: {} }); go('package'); }}
            style={{ flex: 'none', width: 230, background: '#fff', borderRadius: 22, overflow: 'hidden', boxShadow: C.shadowLg, cursor: 'pointer', border: p.id === FIRST_PKG_ID ? `2.5px solid ${C.pink}` : undefined }}
          >
            <div style={{ height: 120, background: p.coverImageUrl ? `#f2e7ee url(${cld(p.coverImageUrl, 320)}) center/cover no-repeat` : p.gradient, position: 'relative' }}>
              <span style={{ position: 'absolute', top: 10, left: 10, background: p.id === FIRST_PKG_ID ? C.pink : '#fff', color: p.id === FIRST_PKG_ID ? '#fff' : C.pinkDeep, fontSize: 9.5, fontWeight: 700, padding: '4px 9px', borderRadius: 20, letterSpacing: '.5px' }}>
                {p.id === FIRST_PKG_ID ? `★ ${t('pkg.bestStart')}` : pkgTag(p.id, p.tag, lang === 'ar')}
              </span>
            </div>
            <div style={{ padding: '13px 15px 15px' }}>
              <div style={fredoka(14.5)}>{pkgName(p.id, p.name, lang === 'ar')}</div>
              <div style={{ fontSize: 11, fontWeight: 600, color: C.muted, margin: '3px 0 8px' }}>
                {pkgCapacity(p.id, p.capacity, lang === 'ar')} · {p.durationHours} {t('home.hours')}
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 7 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: C.muted, textDecoration: 'line-through' }}>{money(wasPriceFils(p.priceFils))}</span>
                <span style={{ fontWeight: 700, fontSize: 15, color: C.pinkDeep }}>{t('common.aed')} {money(p.priceFils)}</span>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', margin: '26px 0 12px' }}>
        <span style={fredoka(19)}>{t('home.trending')}</span>
        <span style={{ fontSize: 11, fontWeight: 700, color: C.faint }}>{t('common.swipe')}</span>
      </div>
      <div className="scroll" style={{ display: 'flex', gap: 12, overflowX: 'auto', margin: '0 -22px', padding: '0 22px 6px' }}>
        {trending.map((t) => (
          <div
            key={t.id}
            onClick={() => {
              // Picking a theme here MEANS it's chosen — don't dump the customer on
              // the (often empty) theme picker again. Set the theme + its celebration
              // and take them to the ready packages to choose one (or build).
              update({
                celebrationType: t.celebrationType,
                celebrationTypeChosen: true,
                themeId: t.id,
                customTheme: false,
                packageId: null,
                services: {},
              });
              go('explore');
            }}
            style={{ flex: 'none', width: 132, cursor: 'pointer' }}
          >
            <div style={{ height: 96, borderRadius: 18, background: t.coverImageUrl ? `#f2e7ee url(${cld(t.coverImageUrl, 200)}) center/cover no-repeat` : t.gradient, boxShadow: C.shadow }} />
            <div style={{ fontSize: 11.5, fontWeight: 700, padding: '8px 2px 0', textAlign: 'center' }}>{thName(t.id, t.name, lang === 'ar')}</div>
          </div>
        ))}
      </div>

      <div
        onClick={() => go('designer')}
        style={{ marginTop: 26, background: '#F3ECFB', borderRadius: 22, padding: '18px 20px', display: 'flex', alignItems: 'center', gap: 14, cursor: 'pointer' }}
      >
        <div style={{ width: 44, height: 44, borderRadius: 16, background: '#9B7BD8', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 19, flex: 'none' }}>
          🎨
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: 13.5 }}>{lang === 'ar' ? 'صممي حفلتج بالذكاء الاصطناعي' : 'Design my party with AI'}</div>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: '#8a74b8' }}>
            {lang === 'ar' ? 'اختاري الثيم والميزانية وشوفي التصور' : 'Pick a theme & budget — see the concept'}
          </div>
        </div>
        <span style={{ color: '#9B7BD8', fontWeight: 700 }}>›</span>
      </div>

      <div
        onClick={() => go('assistant')}
        style={{ marginTop: 12, background: C.mintSoft, borderRadius: 22, padding: '18px 20px', display: 'flex', alignItems: 'center', gap: 14, cursor: 'pointer' }}
      >
        <div style={{ width: 44, height: 44, borderRadius: 16, background: C.mint, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 19, flex: 'none' }}>
          ✦
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: 13.5 }}>{t('home.assistant')}</div>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: '#7ba49e' }}>
            {t('home.assistantEg')}
          </div>
        </div>
        <span style={{ color: C.mint, fontWeight: 700 }}>›</span>
      </div>

      <div
        onClick={() => go('lead')}
        style={{ marginTop: 12, background: '#FCEBF3', borderRadius: 22, padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 14, cursor: 'pointer' }}
      >
        <div style={{ width: 44, height: 44, borderRadius: 16, background: C.pink, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 19, flex: 'none' }}>
          💬
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 13.5 }}>{t('lead.homeTitle')}</div>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: C.muted }}>{t('lead.homeSub')}</div>
        </div>
        <span style={{ color: C.pink, fontWeight: 700 }}>›</span>
      </div>

      <div style={{ marginTop: 18, textAlign: 'center', fontSize: 11, fontWeight: 600, color: C.faint }}>
        @eventana.uae · +971 56 450 0777
      </div>

      {showPromo && (
        <div
          onClick={dismissPromo}
          style={{ position: 'fixed', inset: 0, background: 'rgba(59,54,65,.55)', zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: 340, background: '#fff', borderRadius: 26, overflow: 'hidden', boxShadow: '0 24px 64px rgba(214,49,127,.30)', position: 'relative', animation: 'rise .28s ease' }}
          >
            <button
              onClick={dismissPromo}
              aria-label="close"
              style={{ position: 'absolute', top: 12, right: 12, width: 30, height: 30, borderRadius: 15, border: 'none', background: 'rgba(255,255,255,.28)', color: '#fff', fontSize: 17, fontWeight: 800, cursor: 'pointer', lineHeight: '27px', zIndex: 2 }}
            >
              ×
            </button>
            <div style={{ background: 'linear-gradient(135deg,#E94F9C,#F7A948)', padding: '30px 22px 24px', textAlign: 'center', color: '#fff' }}>
              <div style={{ fontSize: 46, lineHeight: 1 }}>🎉</div>
              <div style={{ ...fredoka(32), color: '#fff', marginTop: 6, lineHeight: 1.05 }}>{lang === 'ar' ? 'خصم ١٠٪' : '10% OFF'}</div>
              <div style={{ fontSize: 13, fontWeight: 700, marginTop: 4, color: 'rgba(255,255,255,.95)' }}>
                {t('home.promoTitle').replace('🎉 ', '')}
              </div>
            </div>
            <div style={{ padding: '20px 22px 22px', textAlign: 'center' }}>
              <div style={{ fontSize: 10.5, fontWeight: 800, color: C.muted, letterSpacing: '1px' }}>
                {t('home.promoSub').split('—')[0].toUpperCase()}
              </div>
              <div style={{ margin: '9px 0 4px', display: 'inline-block', border: `2px dashed ${C.pink}`, color: C.pinkDeep, fontWeight: 800, fontSize: 20, letterSpacing: '2px', padding: '9px 22px', borderRadius: 14, background: '#FEF2F8' }}>
                WELCOME10
              </div>
              <div style={{ fontSize: 11.5, fontWeight: 600, color: C.muted, marginTop: 7, lineHeight: 1.5 }}>
                {t('home.popFine')}
              </div>
              <div
                onClick={() => { dismissPromo(); go('explore'); }}
                style={{ marginTop: 16, background: C.pink, color: '#fff', fontWeight: 800, fontSize: 15, padding: '13px', borderRadius: 16, cursor: 'pointer', boxShadow: C.shadowLg }}
              >
                {t('home.popCta')}
              </div>
              <div onClick={dismissPromo} style={{ marginTop: 11, fontSize: 12, fontWeight: 700, color: C.faint, cursor: 'pointer' }}>
                {t('home.popLater')}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** A premium, tappable way-to-start card (Explore / Build Your Own). */
function OptionCard({
  icon,
  tint,
  title,
  sub,
  onClick,
}: {
  icon: string;
  tint: string;
  title: string;
  sub: string;
  onClick: () => void;
}) {
  return (
    <div
      onClick={onClick}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        background: '#fff',
        borderRadius: 22,
        padding: '14px 16px',
        boxShadow: C.shadowLg,
        cursor: 'pointer',
      }}
    >
      <div
        style={{
          width: 52,
          height: 52,
          borderRadius: 18,
          background: tint,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 24,
          flex: 'none',
        }}
      >
        {icon}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={fredoka(15)}>{title}</div>
        <div style={{ fontSize: 11.5, fontWeight: 600, color: C.muted, marginTop: 2, lineHeight: 1.4 }}>
          {sub}
        </div>
      </div>
      <span style={{ color: C.pink, fontWeight: 700, fontSize: 18 }}>›</span>
    </div>
  );
}
