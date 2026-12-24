import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import gsap from "gsap";

import "./StaggeredMenu.css";

export interface StaggeredMenuItem {
  readonly label: string;
  readonly ariaLabel?: string;
  readonly link: string;
  readonly external?: boolean;
  readonly meta?: string;
  readonly cursorLabel?: string;
  readonly active?: boolean;
}

export interface StaggeredMenuSocialItem {
  readonly label: string;
  readonly link: string;
  readonly ariaLabel?: string;
}

export interface StaggeredMenuProps {
  readonly position?: "left" | "right";
  readonly colors?: readonly string[];
  readonly items: readonly StaggeredMenuItem[];
  readonly socialItems?: readonly StaggeredMenuSocialItem[];
  readonly displaySocials?: boolean;
  readonly displayItemNumbering?: boolean;
  readonly brandMark?: ReactNode;
  readonly brandText?: string;
  readonly headerRightSlot?: ReactNode;
  readonly contextSlot?: ReactNode;
  readonly footerSlot?: ReactNode;
  readonly menuButtonColor?: string;
  readonly openMenuButtonColor?: string;
  readonly accentColor?: string;
  readonly changeMenuColorOnOpen?: boolean;
  readonly closeOnClickAway?: boolean;
  readonly onMenuOpen?: () => void;
  readonly onMenuClose?: () => void;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * React Bits StaggeredMenu adapted to TypeScript, React 19 StrictMode, React Router,
 * GSAP context cleanup, warm-paper TRACEFORGE palette, keyboard/Escape accessibility,
 * scroll locking, and TargetCursor compatibility.
 */
export function StaggeredMenu({
  position = "right",
  colors = ["#E5E1D8", "#B44E2B", "#963F22"],
  items,
  socialItems = [],
  displaySocials = true,
  displayItemNumbering = true,
  brandMark,
  brandText = "TRACEFORGE",
  headerRightSlot,
  contextSlot,
  footerSlot,
  menuButtonColor = "#211F1B",
  openMenuButtonColor = "#B44E2B",
  accentColor = "#B44E2B",
  changeMenuColorOnOpen = true,
  closeOnClickAway = true,
  onMenuOpen,
  onMenuClose,
}: StaggeredMenuProps) {
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const location = useLocation();
  const prevPathRef = useRef(location.pathname);

  const toggleBtnRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const preLayersRef = useRef<HTMLDivElement | null>(null);
  const preLayerElsRef = useRef<HTMLDivElement[]>([]);
  const plusHRef = useRef<HTMLSpanElement | null>(null);
  const plusVRef = useRef<HTMLSpanElement | null>(null);
  const iconRef = useRef<HTMLSpanElement | null>(null);
  const textInnerRef = useRef<HTMLSpanElement | null>(null);

  const tlRef = useRef<gsap.core.Timeline | null>(null);
  const bodyOverflowBackupRef = useRef<string | null>(null);

  const offscreenPercent = position === "left" ? -100 : 100;

  // Set initial off-screen transforms cleanly in StrictMode-safe gsap.context()
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const preLayers = preLayersRef.current;
    if (!panel || !preLayers) {
      return;
    }

    const ctx = gsap.context(() => {
      const layers = preLayerElsRef.current.filter(Boolean);
      gsap.set([panel, ...layers], { xPercent: offscreenPercent });
      gsap.set([panel, preLayers], { visibility: "hidden" });
      if (iconRef.current) gsap.set(iconRef.current, { rotate: 0 });
      if (textInnerRef.current) gsap.set(textInnerRef.current, { yPercent: 0 });
    });

    return () => {
      tlRef.current?.kill();
      tlRef.current = null;
      ctx.revert();
    };
  }, [offscreenPercent]);

  // Body scroll locking while menu is open
  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }
    if (open) {
      if (bodyOverflowBackupRef.current === null) {
        bodyOverflowBackupRef.current = document.body.style.overflow;
      }
      document.body.style.overflow = "hidden";
    } else if (bodyOverflowBackupRef.current !== null) {
      document.body.style.overflow = bodyOverflowBackupRef.current;
      bodyOverflowBackupRef.current = null;
    }

    return () => {
      if (bodyOverflowBackupRef.current !== null) {
        document.body.style.overflow = bodyOverflowBackupRef.current;
        bodyOverflowBackupRef.current = null;
      }
    };
  }, [open]);

  const animateMenu = useCallback(
    (shouldOpen: boolean, restoreFocus = false) => {
      const panel = panelRef.current;
      const preLayers = preLayersRef.current;
      if (!panel || !preLayers) {
        return;
      }

      tlRef.current?.kill();
      const layers = preLayerElsRef.current.filter(Boolean);
      const itemLinks = Array.from(panel.querySelectorAll<HTMLElement>(".sm-panel-item"));
      const socialLinks = Array.from(panel.querySelectorAll<HTMLElement>(".sm-socials-link"));
      const reduced = prefersReducedMotion();

      if (shouldOpen) {
        openRef.current = true;
        setOpen(true);
        onMenuOpen?.();

        gsap.set([panel, preLayers], { visibility: "visible" });
        if (reduced) {
          gsap.set([...layers, panel], { xPercent: 0 });
          gsap.set(itemLinks, { yPercent: 0, opacity: 1 });
          gsap.set(socialLinks, { y: 0, opacity: 1 });
          if (iconRef.current) gsap.set(iconRef.current, { rotate: 45 });
          if (textInnerRef.current) gsap.set(textInnerRef.current, { yPercent: -50 });
          return;
        }

        const tl = gsap.timeline({ defaults: { ease: "power4.out" } });
        tlRef.current = tl;

        gsap.set(itemLinks, { yPercent: 110, opacity: 0 });
        gsap.set(socialLinks, { y: 12, opacity: 0 });

        layers.forEach((layer, idx) => {
          tl.to(layer, { xPercent: 0, duration: 0.44 }, idx * 0.055);
        });

        tl.to(panel, { xPercent: 0, duration: 0.5 }, layers.length * 0.055);

        if (itemLinks.length > 0) {
          tl.to(
            itemLinks,
            {
              yPercent: 0,
              opacity: 1,
              duration: 0.48,
              stagger: 0.055,
              ease: "power3.out",
            },
            layers.length * 0.055 + 0.14,
          );
        }

        if (socialLinks.length > 0) {
          tl.to(
            socialLinks,
            {
              y: 0,
              opacity: 1,
              duration: 0.34,
              stagger: 0.04,
              ease: "power2.out",
            },
            "-=0.28",
          );
        }

        if (iconRef.current) {
          tl.to(iconRef.current, { rotate: 45, duration: 0.34, ease: "power3.out" }, 0);
        }
        if (textInnerRef.current) {
          tl.to(textInnerRef.current, { yPercent: -50, duration: 0.28, ease: "power3.out" }, 0);
        }
      } else {
        openRef.current = false;
        setOpen(false);
        onMenuClose?.();

        if (restoreFocus) {
          toggleBtnRef.current?.focus();
        }

        if (reduced) {
          gsap.set([...layers, panel], { xPercent: offscreenPercent });
          gsap.set([panel, preLayers], { visibility: "hidden" });
          if (iconRef.current) gsap.set(iconRef.current, { rotate: 0 });
          if (textInnerRef.current) gsap.set(textInnerRef.current, { yPercent: 0 });
          return;
        }

        const tl = gsap.timeline({
          defaults: { ease: "power3.in" },
          onComplete: () => {
            if (!openRef.current) {
              gsap.set([panel, preLayers], { visibility: "hidden" });
            }
          },
        });
        tlRef.current = tl;

        tl.to(panel, { xPercent: offscreenPercent, duration: 0.3 }, 0);
        [...layers].reverse().forEach((layer, idx) => {
          tl.to(layer, { xPercent: offscreenPercent, duration: 0.26 }, 0.04 + idx * 0.035);
        });
        if (iconRef.current) {
          tl.to(iconRef.current, { rotate: 0, duration: 0.26, ease: "power3.out" }, 0);
        }
        if (textInnerRef.current) {
          tl.to(textInnerRef.current, { yPercent: 0, duration: 0.24, ease: "power3.out" }, 0);
        }
      }
    },
    [offscreenPercent, onMenuClose, onMenuOpen],
  );

  const toggleMenu = useCallback(() => {
    animateMenu(!openRef.current, false);
  }, [animateMenu]);

  const closeMenu = useCallback(
    (restoreFocus = false) => {
      if (openRef.current) {
        animateMenu(false, restoreFocus);
      }
    },
    [animateMenu],
  );

  // Close on Escape key and restore focus to the toggle button
  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, closeMenu]);

  // Close automatically after React Router navigation
  useEffect(() => {
    if (prevPathRef.current !== location.pathname) {
      prevPathRef.current = location.pathname;
      if (openRef.current) {
        animateMenu(false, false);
      }
    }
  }, [location.pathname, animateMenu]);

  const toggleColor =
    changeMenuColorOnOpen && open ? openMenuButtonColor : menuButtonColor;

  return (
    <div className="sm-scope">
      {/* Persistent minimal fixed header: TRACEFORGE identity left, Menu toggle right */}
      <header className="sm-header" role="banner">
        <Link
          to="/"
          aria-label="TRACEFORGE home"
          data-cursor-label="Home"
          className="cursor-target sm-header-brand"
        >
          {brandMark}
          <span>{brandText}</span>
        </Link>

        <div className="sm-header-right">
          {headerRightSlot}
          <button
            ref={toggleBtnRef}
            type="button"
            className="cursor-target sm-toggle"
            style={{ color: toggleColor, borderColor: open ? accentColor : undefined }}
            aria-label={open ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={open}
            aria-controls="staggered-menu-panel"
            data-cursor-label={open ? "Close" : "Menu"}
            onClick={toggleMenu}
          >
            <span className="sm-toggle-textWrap" aria-hidden="true">
              <span ref={textInnerRef} className="sm-toggle-textInner">
                <span className="sm-toggle-line">Menu</span>
                <span className="sm-toggle-line">Close</span>
              </span>
            </span>
            <span ref={iconRef} className="sm-icon" aria-hidden="true">
              <span ref={plusHRef} className="sm-icon-line" />
              <span ref={plusVRef} className="sm-icon-line sm-icon-line-v" />
            </span>
          </button>
        </div>
      </header>

      {/* Fixed overlay container for backdrop, staggered prelayers, and navigation panel */}
      <div className="sm-wrapper" data-open={open ? "true" : "false"} aria-hidden={!open}>
        <div
          className="sm-backdrop"
          aria-hidden="true"
          onClick={() => {
            if (closeOnClickAway) {
              closeMenu(true);
            }
          }}
        />

        {/* Layered warm editorial underlay panels */}
        <div
          ref={preLayersRef}
          className="sm-prelayers"
          data-position={position}
          aria-hidden="true"
        >
          {colors.slice(0, 4).map((bg, idx) => (
            <div
              key={`${bg}-${idx}`}
              ref={(el) => {
                if (el) preLayerElsRef.current[idx] = el;
              }}
              className="sm-prelayer"
              style={{ background: bg }}
            />
          ))}
        </div>

        {/* Main navigation panel */}
        <nav
          id="staggered-menu-panel"
          ref={panelRef}
          className="sm-panel"
          data-position={position}
          aria-label="Primary navigation"
          aria-hidden={!open}
        >
          <div className="sm-panel-inner">
            <p className="sm-panel-kicker">Navigation · Evidence-First Platform</p>

            <ul className="sm-panel-list">
              {items.map((item, idx) => {
                const num = String(idx + 1).padStart(2, "0");
                const isExternal = item.external ?? false;
                const commonClass = "cursor-target sm-panel-item";
                const content = (
                  <>
                    <span className="sm-panel-item-left">
                      {displayItemNumbering ? (
                        <span className="sm-panel-itemNum" aria-hidden="true">
                          {num}
                        </span>
                      ) : null}
                      <span className="sm-panel-itemLabel">{item.label}</span>
                    </span>
                    {item.meta ? (
                      <span className="sm-panel-itemMeta">{item.meta}</span>
                    ) : isExternal ? (
                      <ExternalLink className="h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
                    ) : null}
                  </>
                );

                return (
                  <li key={`${item.link}-${item.label}`} className="sm-panel-itemWrap">
                    {isExternal ? (
                      <a
                        href={item.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={item.ariaLabel ?? `${item.label} (opens in new tab)`}
                        data-cursor-label={item.cursorLabel ?? "Open"}
                        tabIndex={open ? undefined : -1}
                        className={commonClass}
                        onClick={() => closeMenu(false)}
                      >
                        {content}
                      </a>
                    ) : (
                      <Link
                        to={item.link}
                        aria-label={item.ariaLabel ?? item.label}
                        aria-current={item.active ? "page" : undefined}
                        data-active={item.active ? "true" : "false"}
                        data-cursor-label={item.cursorLabel ?? "Open"}
                        tabIndex={open ? undefined : -1}
                        className={commonClass}
                        onClick={() => closeMenu(false)}
                      >
                        {content}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>

            {contextSlot}
          </div>

          <div className="sm-panel-footer">
            {displaySocials && socialItems.length > 0 ? (
              <div className="sm-socials">
                <p className="sm-socials-title">Repository</p>
                <ul className="sm-socials-list">
                  {socialItems.map((s) => (
                    <li key={s.link}>
                      <a
                        href={s.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={s.ariaLabel ?? `${s.label} (opens in new tab)`}
                        data-cursor-label="Open"
                        tabIndex={open ? undefined : -1}
                        className="cursor-target sm-socials-link"
                        onClick={() => closeMenu(false)}
                      >
                        <span>{s.label}</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {footerSlot}
          </div>
        </nav>
      </div>
    </div>
  );
}
