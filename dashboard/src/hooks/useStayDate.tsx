import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { StayDateContext, type StayDateValue, type StayMode, type StoredStay } from './stayDateContext';
import { addDays, checkinDay, diffDays, formatShortDay, formatStayNight, isYmd, todayIST } from '../lib/stayDate';

const STORAGE_KEY = 'housr-stay-selection';

function initialState(today: string): StoredStay {
  const fallback: StoredStay = { mode: 'night', night: today, from: addDays(today, -13), to: today };
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredStay>;
    return {
      mode: parsed.mode === 'range' ? 'range' : 'night',
      night: isYmd(parsed.night) ? parsed.night : today,
      from: isYmd(parsed.from) ? parsed.from : fallback.from,
      to: isYmd(parsed.to) ? parsed.to : fallback.to
    };
  } catch {
    return fallback;
  }
}

export function StayDateProvider({ children }: { children: ReactNode }) {
  const [today, setToday] = useState(todayIST);
  const [state, setState] = useState<StoredStay>(() => initialState(todayIST()));

  // Roll "today" over at midnight IST while the tab stays open.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = todayIST();
      setToday(current => {
        if (current === next) return current;
        setState(prev => (prev.mode === 'night' && prev.night === current ? { ...prev, night: next } : prev));
        return next;
      });
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage can be unavailable (private mode); the selection still works in memory.
    }
  }, [state]);

  const setNight = useCallback((day: string) => {
    if (isYmd(day)) setState(prev => ({ ...prev, mode: 'night', night: day }));
  }, []);
  const shiftNight = useCallback((days: number) => {
    setState(prev => ({ ...prev, mode: 'night', night: addDays(prev.night, days) }));
  }, []);
  const goTonight = useCallback(() => setState(prev => ({ ...prev, mode: 'night', night: todayIST() })), []);
  const setRange = useCallback((from: string, to: string, keepMode = false) => {
    if (!isYmd(from) || !isYmd(to)) return;
    const [start, end] = diffDays(from, to) >= 0 ? [from, to] : [to, from];
    setState(prev => ({ ...prev, mode: keepMode ? prev.mode : 'range', from: start, to: end }));
  }, []);
  const setMode = useCallback((mode: StayMode) => setState(prev => ({ ...prev, mode })), []);

  const value = useMemo<StayDateValue>(() => {
    const matches = (checkin: string | null | undefined) => {
      const day = checkinDay(checkin);
      if (!day) return false;
      return state.mode === 'night' ? day === state.night : day >= state.from && day <= state.to;
    };
    const label = state.mode === 'night'
      ? formatStayNight(state.night)
      : `${formatShortDay(state.from)} – ${formatShortDay(state.to)}`;
    return {
      ...state,
      today,
      isTonight: state.mode === 'night' && state.night === today,
      matches,
      label,
      setNight,
      shiftNight,
      goTonight,
      setRange,
      setMode
    };
  }, [state, today, setNight, shiftNight, goTonight, setRange, setMode]);

  return <StayDateContext.Provider value={value}>{children}</StayDateContext.Provider>;
}

