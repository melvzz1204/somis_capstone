const DAY_MS = 24 * 60 * 60 * 1000;

const parseDateOnly = (value) => {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }
  const parts = String(value).slice(0, 10).split("-").map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) {
    return null;
  }
  const [year, month, day] = parts;
  const date = new Date(year, month - 1, day);
  return Number.isNaN(date.getTime()) ? null : date;
};

// Returns a reminder only for collections due within one week or already past
// their deadline. The date-only comparison keeps timezone offsets from moving
// the day count.
export const getDueDateNotice = (dueDate, now = new Date()) => {
  const due = parseDateOnly(dueDate);
  if (!due) return null;

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysLeft = Math.round((due.getTime() - today.getTime()) / DAY_MS);

  if (daysLeft > 7) return null;

  if (daysLeft < 0) {
    const overdueDays = Math.abs(daysLeft);
    return {
      daysLeft,
      tone: "urgent",
      label: `Overdue by ${overdueDays} ${overdueDays === 1 ? "day" : "days"}`,
    };
  }

  if (daysLeft === 0) {
    return { daysLeft, tone: "urgent", label: "Due today" };
  }

  if (daysLeft === 1) {
    return { daysLeft, tone: "warning", label: "Due tomorrow" };
  }

  return {
    daysLeft,
    tone: "warning",
    label: `Due in ${daysLeft} days`,
  };
};
