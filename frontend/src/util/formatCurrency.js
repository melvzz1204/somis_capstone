// Formats money for display with thousands separators and fixed decimals.
export const formatPeso = (
  value,
  { minimumFractionDigits = 2, maximumFractionDigits = 2 } = {},
) => {
  const amount = Number(value || 0);
  if (!Number.isFinite(amount)) return "0.00";
  return amount.toLocaleString("en-PH", {
    minimumFractionDigits,
    maximumFractionDigits,
  });
};

export default formatPeso;
