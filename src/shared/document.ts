import type { Point } from './geometry';

export type Vehicle = {
  position: Point; charge: number; hull: number; heading: number; speed: number;
};
export type Water = { temperature: number; chemical: number; turbidity: number; wear: number; flow: Point };
export type Channel = 'thermal' | 'chemical';
export type Reading = { position: Point; temperature: number; chemical: number; time: number; channel: Channel; range: number };
export type ApproachMode = 'wait' | 'upstream' | 'sprint';
export type TrustVerdict = 'clean' | 'contaminated' | 'ambiguous';

export type ThrustRecord = {
  id: number; time: number; position: Point; throttle: number;
  heading: number; power: number; deposit: number;
};
export type SedimentPlume = {
  born: number; x: number; y: number; strength: number; sourceThrust: number;
};
export type ReferenceProbe = {
  id: number; position: Point; deployedAt: number; readyAt: number; baseline: number | null;
};
export type TurbReading = {
  id: number; position: Point; time: number; mode: ApproachMode;
  observed: number; natural: number; wake: number; ambiguity: number;
  covered: boolean; verdict: TrustVerdict;
  probeId: number | null; thrustId: number | null; note: string;
};
export type Sample = {
  position: Point; temperature: number; chemical: number; turbidity: number;
  wake: number; ambiguity: number; covered: boolean;
  time: number; id: number; verdict: string; trust: TrustVerdict;
  probeId: number | null; thrustId: number | null; mode: ApproachMode | null;
};
export type Route = { points: Point[]; estimate: number; hasEvidence: boolean };
export type EventType = 'dive' | 'scan' | 'sample' | 'route' | 'dock' | 'lost' | 'thrust' | 'probe' | 'verify';
export type Event = { time: number; type: EventType; text: string; position: Point; thrustId?: number };
export type Dive = {
  vehicle: Vehicle; time: number; readings: Reading[]; samples: Sample[];
  events: Event[]; trail: Point[]; route: Route | null; outcome: 'active' | 'returned' | 'lost';
  plumes: SedimentPlume[]; thrusts: ThrustRecord[]; probe: ReferenceProbe | null;
  turbidity: TurbReading[]; lastMode: ApproachMode | null;
};
