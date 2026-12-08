import { createContext, useContext } from 'react';

export type StayMode = 'night' | 'range';

export interface StoredStay {
  mode: StayMode;
  night: string;
  from: string;
  to: string;
}

export interface StayDateValue extends StoredStay {
  today: string;
  isTonight: boolean;
  /** True when this check-in day is inside the selected night or range. */
  matches: (checkin: string | null | undefined) => boolean;
  label: string;
  setNight: (day: string) => void;
  shiftNight: (days: number) => void;
  goTonight: () => void;
  /** keepMode: change the range without switching the shared selector to range mode */
  setRange: (from: string, to: string, keepMode?: boolean) => void;
  setMode: (mode: StayMode) => void;
}

export const StayDateContext = createContext<StayDateValue | null>(null);

export function useStayDate(): StayDateValue {
  const value = useContext(StayDateContext);
  if (!value) throw new Error('useStayDate must be used inside <StayDateProvider>');
  return value;
}
