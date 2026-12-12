export function isRestrictedRow(row: { isInstallment?: boolean; isSystemGenerated?: boolean }) {
  return Boolean(row.isInstallment || row.isSystemGenerated);
}
