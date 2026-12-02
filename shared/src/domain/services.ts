import type { Region, ServiceCode, ServiceDefinition } from './types';

export const SERVICES: Record<ServiceCode, ServiceDefinition> = {
  pawning: {
    code: 'pawning',
    label: 'Pawning',
    shortLabel: 'Pawn',
    prefix: 'P',
    description: 'Pawn, renew or redeem items',
    defaultServiceMinutes: 9,
  },
  'remittance-send': {
    code: 'remittance-send',
    label: 'Send money',
    shortLabel: 'Send',
    prefix: 'S',
    description: 'Send domestic remittance',
    defaultServiceMinutes: 5,
  },
  'remittance-receive': {
    code: 'remittance-receive',
    label: 'Receive money',
    shortLabel: 'Receive',
    prefix: 'R',
    description: 'Claim a remittance',
    defaultServiceMinutes: 4,
  },
  'bills-payment': {
    code: 'bills-payment',
    label: 'Bills payment',
    shortLabel: 'Bills',
    prefix: 'B',
    description: 'Pay utilities and other billers',
    defaultServiceMinutes: 3,
  },
  insurance: {
    code: 'insurance',
    label: 'Microinsurance',
    shortLabel: 'Insurance',
    prefix: 'I',
    description: 'Enroll or claim microinsurance',
    defaultServiceMinutes: 8,
  },
};

export const SERVICE_CODES = Object.keys(SERVICES) as ServiceCode[];

export const REGIONS: Region[] = [
  { id: 'ncr', name: 'Metro Manila' },
  { id: 'central-luzon', name: 'Central Luzon' },
  { id: 'central-visayas', name: 'Central Visayas' },
  { id: 'davao', name: 'Davao Region' },
];

export function getService(code: ServiceCode): ServiceDefinition {
  return SERVICES[code];
}

export function formatTicketNumber(service: ServiceCode, number: number): string {
  return `${SERVICES[service].prefix}-${String(number).padStart(3, '0')}`;
}
