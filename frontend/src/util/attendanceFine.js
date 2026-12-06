const formatCheckpointCount = (count) =>
  `Missed ${count} checkpoint${count === 1 ? "" : "s"}`;

// The reason column should only show "Missed N checkpoints". Older records
// stored the event title in the reason, so the display is rebuilt from the
// stored missed-checkpoint count instead of echoing the old sentence.
export const formatAttendanceFineReason = (reason, missedCheckpoints) => {
  const count = Number(missedCheckpoints);
  if (Number.isFinite(count) && count >= 0) {
    return formatCheckpointCount(count);
  }

  const text = String(reason || "").trim();
  const legacyMatch = text.match(/^missed\s+(\d+)\s+attendance\s+checkpoints?/i);
  if (legacyMatch) {
    return formatCheckpointCount(Number(legacyMatch[1]));
  }

  if (!text) return formatCheckpointCount(0);
  return text;
};

export default formatAttendanceFineReason;
