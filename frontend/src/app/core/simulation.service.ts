import { Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'taxintel.simSpeed';
/** Simulated driving speeds (km/h); the higher ones only exist to show the app quickly in a demo. */
export const SIMULATION_SPEEDS = [50, 100, 300, 1000] as const;

function loadSpeed(): number {
  try {
    const saved = Number(localStorage.getItem(STORAGE_KEY));
    return SIMULATION_SPEEDS.some((s) => s === saved) ? saved : SIMULATION_SPEEDS[0];
  } catch {
    return SIMULATION_SPEEDS[0]; // storage unavailable (private mode, server rendering)
  }
}

/**
 * Settings of the driving simulation (no real GPS while driving yet). Lives on the Settings page,
 * so demo-only options such as 1000 km/h are not on the driver's screen.
 */
@Injectable({ providedIn: 'root' })
export class SimulationService {
  readonly speedKmh = signal<number>(loadSpeed());

  setSpeed(kmh: number): void {
    this.speedKmh.set(kmh);
    try {
      localStorage.setItem(STORAGE_KEY, String(kmh));
    } catch {
      // not remembered, but the speed still changes
    }
  }
}
