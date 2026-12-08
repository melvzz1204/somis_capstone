// Shared helpers for the Organization Plan form. Officers usually copy the
// plan straight out of Word or Excel, so pasted text is cleaned before it
// becomes list entries or budget rows.

export const formatAmountInput = (value) => {
  let cleaned = String(value ?? "").replace(/[^\d.]/g, "");
  const firstDot = cleaned.indexOf(".");
  if (firstDot !== -1) {
    const integerPart = cleaned.slice(0, firstDot);
    const decimalPart = cleaned
      .slice(firstDot + 1)
      .replace(/\./g, "")
      .slice(0, 2);
    cleaned = `${integerPart}.${decimalPart}`;
  }
  const [integerPart, decimalPart] = cleaned.split(".");
  const normalizedInteger = integerPart.replace(/^0+(?=\d)/, "");
  const grouped = normalizedInteger.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return decimalPart !== undefined ? `${grouped}.${decimalPart}` : grouped;
};

export const parseAmountInput = (value) => {
  const cleaned = String(value ?? "").replace(/,/g, "");
  if (!cleaned) return 0;
  const amount = Number(cleaned);
  return Number.isFinite(amount) ? amount : 0;
};

// Reads a money value that may still carry a currency label, spaces, or
// thousands separators, for example "PHP 2,500.00".
export const parseMoneyText = (value) => {
  const normalized = String(value ?? "").replace(/[^0-9.]/g, "");
  const amount = Number(normalized);
  return Number.isFinite(amount) ? amount : 0;
};

// Word and Google Docs paste smart quotes, non-breaking spaces, and en or em
// dashes into plain text fields. Normalizing keeps the stored plan consistent.
export const normalizePlanText = (text) =>
  String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-");

// Removes a leading bullet glyph or number so pasted lists become clean
// entries. Numbered markers require a space so decimals like 1.5 survive.
export const stripListMarker = (line) => {
  const text = String(line ?? "").trim();
  return text
    .replace(/^[-*•·]\s*/, "")
    .replace(/^\d{1,2}[.)]\s+/, "")
    .trim();
};

export const splitPlanLines = (raw) =>
  String(raw ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n");

export const normalizePlanPaste = (text) =>
  normalizePlanText(text)
    .split("\n")
    .map((line) => stripListMarker(line).replace(/[ \t]+/g, " ").trim())
    .join("\n");

// Converts the textarea lines of one list section into stored entries.
export const toPlanEntries = (lines = []) =>
  (Array.isArray(lines) ? lines : [])
    .map((line) =>
      stripListMarker(normalizePlanText(line).replace(/\n/g, " "))
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean);

const splitBudgetLine = (text) => {
  const source = String(text ?? "").trim();
  if (!source) return null;

  const cells = source
    .split("\t")
    .map((cell) => cell.trim())
    .filter(Boolean);
  if (cells.length >= 2) {
    return {
      description: cells.slice(0, -1).join(" "),
      amount: parseMoneyText(cells[cells.length - 1]),
    };
  }

  const equalsIndex = source.lastIndexOf("=");
  if (equalsIndex > 0 && source.slice(equalsIndex + 1).trim()) {
    return {
      description: source.slice(0, equalsIndex).trim(),
      amount: parseMoneyText(source.slice(equalsIndex + 1)),
    };
  }

  const match = source.match(
    /^(.*?)[\s:;,-]*((?:php|p|₱)?\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?)$/i,
  );
  if (match && match[1].trim() && parseMoneyText(match[2]) > 0) {
    return { description: match[1].trim(), amount: parseMoneyText(match[2]) };
  }

  return null;
};

// Accepts rows from Excel (tab separated), Word lines such as
// "Materials = PHP 9,000", or a two line item where the amount sits alone.
export const parseBudgetPaste = (raw) => {
  const lines = normalizePlanText(raw)
    .split("\n")
    .map((line) => stripListMarker(line).trim())
    .filter(Boolean);

  const items = [];
  for (let index = 0; index < lines.length; index += 1) {
    // A pasted total would double the project budget when it is added as a row.
    if (/^(?:grand\s+)?total\b/i.test(lines[index])) continue;

    let parsed = splitBudgetLine(lines[index]);
    if (!parsed && index + 1 < lines.length) {
      const combined = splitBudgetLine(`${lines[index]} ${lines[index + 1]}`);
      if (combined && combined.amount > 0) {
        parsed = combined;
        index += 1;
      }
    }

    items.push(parsed || { description: lines[index], amount: 0 });
  }

  return items;
};
