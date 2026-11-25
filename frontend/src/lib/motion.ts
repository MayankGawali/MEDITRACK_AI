"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function countDecimals(value: number): number {
  if (Number.isInteger(value)) return 0;
  const text = value.toString();
  const dotIndex = text.indexOf(".");
  if (dotIndex === -1) return 0;
  return Math.min(4, text.length - dotIndex - 1);
}

/**
 * Observes `(prefers-reduced-motion: reduce)` safely across SSR and React 19.
 * Starts `false` on SSR/initial hydration and syncs asynchronously via microtask
 * and media query change listener.
 */
export function useReducedMotion(): boolean {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }

    const mediaQuery = window.matchMedia(REDUCED_MOTION_QUERY);
    let cancelled = false;

    const handleChange = () => {
      if (!cancelled) {
        setReducedMotion(mediaQuery.matches);
      }
    };

    window.queueMicrotask(handleChange);
    mediaQuery.addEventListener("change", handleChange);

    return () => {
      cancelled = true;
      mediaQuery.removeEventListener("change", handleChange);
    };
  }, []);

  return reducedMotion;
}

/**
 * Smoothly interpolates `previous -> target` using cubic ease-out (`1 - (1 - t)^3`)
 * over `durationMs` (default 600ms) inside `requestAnimationFrame`.
 * Immediately returns `target` synchronously when `prefers-reduced-motion: reduce` is active.
 */
export function useCountUp(target: number, durationMs = 260): number {
  const reducedMotion = useReducedMotion();
  const safeTarget = Number.isFinite(target) ? target : 0;
  const [value, setValue] = useState(safeTarget);
  const prevValueRef = useRef(safeTarget);

  useEffect(() => {
    if (typeof window === "undefined") return;

    let cancelled = false;
    let rafId = 0;

    const prefersReduced =
      reducedMotion ||
      (typeof window.matchMedia === "function" &&
        window.matchMedia(REDUCED_MOTION_QUERY).matches);

    const from = prevValueRef.current;

    if (prefersReduced || durationMs <= 0 || from === safeTarget) {
      prevValueRef.current = safeTarget;
      rafId = window.requestAnimationFrame(() => {
        if (!cancelled) {
          setValue(safeTarget);
        }
      });

      return () => {
        cancelled = true;
        if (rafId) window.cancelAnimationFrame(rafId);
      };
    }

    const decimals = Math.max(countDecimals(from), countDecimals(safeTarget));
    const startTime = performance.now();

    const step = (now: number) => {
      if (cancelled) return;
      const elapsed = now - startTime;
      const t = Math.min(1, Math.max(0, elapsed / durationMs));
      const eased = 1 - Math.pow(1 - t, 3);

      if (t >= 1) {
        prevValueRef.current = safeTarget;
        setValue(safeTarget);
        return;
      }

      const raw = from + (safeTarget - from) * eased;
      const formatted =
        decimals === 0 ? Math.round(raw) : Number(raw.toFixed(decimals));
      prevValueRef.current = formatted;
      setValue(formatted);
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [safeTarget, durationMs, reducedMotion]);

  return reducedMotion || durationMs <= 0 ? safeTarget : value;
}

/**
 * Returns deterministic 50ms staggered entrance delay capped at 300ms.
 */
export function staggerStyle(index: number): CSSProperties {
  const safeIndex = Number.isFinite(index) ? index : 0;
  const clamped = Math.min(Math.max(safeIndex, 0), 4);
  return { animationDelay: `${clamped * 35}ms` };
}
