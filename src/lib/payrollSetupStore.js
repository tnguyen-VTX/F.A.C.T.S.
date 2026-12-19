// Saves payroll setups in the browser, one per school and fiscal year. Takes any object with getItem/setItem
// (localStorage in the app, a fake in tests). Holds no employee data.
import { parseSetupFile, setupKey } from './payrollSetup.js';

export const SETUPS_KEY = 'barbuilder.payroll.v1';

function read(storage) {
  try {
    const v = JSON.parse(storage.getItem(SETUPS_KEY));
    if (v && typeof v === 'object' && v.setups && typeof v.setups === 'object') return v;
  } catch (e) {}
  return { setups: {} };
}
export function loadSetup(storage, schoolId, fiscalYear) {
  const raw = read(storage).setups[setupKey(schoolId, fiscalYear)];
  if (!raw) return null;
  const r = parseSetupFile(JSON.stringify(raw), { schoolId, fiscalYear });
  return r.ok ? r.setup : null;
}
export function saveSetup(storage, setup, now = new Date()) {
  const all = read(storage);
  all.setups[setupKey(setup.schoolId, setup.fiscalYear)] = { ...setup, savedAt: now.toISOString() };
  try {
    storage.setItem(SETUPS_KEY, JSON.stringify(all));
    return true;
  } catch (e) {
    return false;
  }
}
export function listSetups(storage, schoolId) {
  return Object.values(read(storage).setups).filter((s) => !schoolId || s.schoolId === schoolId).map((s) => ({ fiscalYear: s.fiscalYear, savedAt: s.savedAt }));
}
export function deleteSetup(storage, schoolId, fiscalYear) {
  const all = read(storage);
  delete all.setups[setupKey(schoolId, fiscalYear)];
  try { storage.setItem(SETUPS_KEY, JSON.stringify(all)); return true; } catch (e) { return false; }
}
