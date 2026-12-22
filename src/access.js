export const divisionKeys = ['solar', 'batteries', 'equipment'];

// Accept public profiles and internal rows, retaining legacy single/all access.
export function accessibleDivisions(user) {
  if (!user) return [];
  if (user.role === 'admin' || user.role === 'supply_manager') return [...divisionKeys];
  if (user.role !== 'sales') return [];
  if (user.allDivisions === true || user.all_divisions === 1) return [...divisionKeys];
  if (Array.isArray(user.divisions)) return divisionKeys.filter(value => user.divisions.includes(value));
  let selected;
  try { selected = JSON.parse(user.divisions_json); } catch { selected = null; }
  if (Array.isArray(selected) && selected.length) return divisionKeys.filter(value => selected.includes(value));
  return divisionKeys.includes(user.division) ? [user.division] : [];
}
