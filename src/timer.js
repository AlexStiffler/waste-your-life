const MAX_SAMPLE_GAP = 2500;
const MAX_CLOCK_DIVERGENCE = 750;

export function elapsedBetween(previous, current) {
  const elapsed = current.monotonic - previous.monotonic;
  const wall = current.wall - previous.wall;
  if (elapsed < 0 || elapsed > MAX_SAMPLE_GAP || Math.abs(wall - elapsed) > MAX_CLOCK_DIVERGENCE) return 0;
  return elapsed;
}

export class VisibleClock {
  constructor(initial = 0, lifetime = 0, read = () => ({ monotonic: performance.now(), wall: Date.now() })) {
    this.session = initial;
    this.lifetime = lifetime;
    this.read = read;
    this.previous = null;
  }

  start() { this.previous = this.read(); }

  sample() {
    if (!this.previous) return;
    const current = this.read();
    const elapsed = elapsedBetween(this.previous, current);
    this.session += elapsed;
    this.lifetime += elapsed;
    this.previous = current;
  }

  stop() {
    this.sample();
    this.previous = null;
  }
}

const pad = (value) => String(value).padStart(2, '0');
export const toSeconds = (milliseconds) => Math.floor(milliseconds / 1000);

export function formatDuration(seconds) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(pad).join(':');
}

export function globalParts(seconds) {
  const total = BigInt(seconds);
  return [(total / 86400n).toLocaleString('en'), pad(total / 3600n % 24n), pad(total / 60n % 60n), pad(total % 60n)];
}

export function calculateSalary(salary, days, hours, seconds) {
  if (!Number.isFinite(salary) || salary < 0 || !(days >= 1 && days <= 366) || !(hours >= .25 && hours <= 24)) return null;
  return salary / (days * hours * 3600) * seconds;
}
