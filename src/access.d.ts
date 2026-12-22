import type { Division, User } from './lib';
export const divisionKeys: Division[];
export function accessibleDivisions(user?: Partial<User> | null): Division[];
