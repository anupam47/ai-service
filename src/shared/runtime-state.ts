let acceptingTraffic = false;

export function markAcceptingTraffic(): void {
  acceptingTraffic = true;
}

export function markNotAcceptingTraffic(): void {
  acceptingTraffic = false;
}

export function isAcceptingTraffic(): boolean {
  return acceptingTraffic;
}
