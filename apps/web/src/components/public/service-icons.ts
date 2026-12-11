import { Activity, ArchiveRestore, Boxes, CalendarClock, Database, Fingerprint, Globe2, HardDrive, KeyRound, Layers, ListChecks, Server, Zap } from 'lucide-react';

const icons = {
  databases: Database,
  storage: HardDrive,
  authentication: Fingerprint,
  'static-hosting': Globe2,
  applications: Server,
  workers: Boxes,
  cache: Zap,
  queues: ListChecks,
  schedules: CalendarClock,
  secrets: KeyRound,
  domains: Globe2,
  backups: ArchiveRestore,
  observability: Activity,
};

export function getServiceIcon(slug: string) {
  return icons[slug as keyof typeof icons] ?? Layers;
}
