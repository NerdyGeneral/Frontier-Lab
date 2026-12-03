import type { CapabilityDomain } from './types';

export const OPERATIONAL_LOG_SOURCES = ['conversation', 'documents', 'coding', 'tools', 'incident-cases'] as const;
export type LogSource = CapabilityDomain | 'incident-cases';
export type PackageOperationalLogsCommand = { kind: 'package_operational_logs'; source: LogSource };

export interface OperationalLogBucket {
  units: number;
  qualityUnits: number;
  lastWeek: number;
}

/** The collected units and their total quality at packaging, before any curation. */
export interface OperationalLogProvenance extends OperationalLogBucket {
  source: LogSource;
  packagedWeek: number;
}

export interface OperationalLogFields {
  operationalLogs: Record<string, Partial<Record<LogSource, OperationalLogBucket>>>;
}
