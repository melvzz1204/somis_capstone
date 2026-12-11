const PAGE_WIDTH = 210;
const MARGIN_X = 12;
const COLLEGE_ADDRESS = "Panfilo M. Manguerra Sr. Rd., Tanza, Boac, Marinduque";

const MAROON = [74, 14, 23];
const SLATE = [51, 65, 85];
const MUTED = [100, 116, 139];
const LIGHT = [248, 250, 252];
const BORDER = [203, 213, 225];

const imageCache = new Map();

const loadImage = (src) => {
  if (!src) return Promise.resolve(null);
  if (imageCache.has(src)) return imageCache.get(src);
  const promise = new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      try {
        // The source seals are high-resolution PNGs. Downscale and encode as
        // JPEG so the PDF stays small instead of embedding the original 1 MB
        // files on every report.
        const maxSize = 220;
        const scale = Math.min(
          1,
          maxSize / Math.max(image.width || 1, image.height || 1),
        );
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round((image.width || 1) * scale));
        canvas.height = Math.max(1, Math.round((image.height || 1) * scale));
        const context = canvas.getContext("2d");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = src;
  });
  imageCache.set(src, promise);
  return promise;
};

const loadLetterheadImages = async (organization) => {
  const isCics = isCicsOrganization(organization);
  const [marsu, cics, somis] = await Promise.all([
    loadImage("/marsu.png"),
    isCics ? loadImage("/cics.png") : Promise.resolve(null),
    loadImage("/logo.png"),
  ]);
  return { marsu, cics, somis };
};

const normalizeText = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const isCicsOrganization = (organization) => {
  const acronym = normalizeText(organization?.acronym);
  const college = normalizeText(organization?.college);
  const name = normalizeText(organization?.name);
  return (
    acronym === "cicsso" ||
    college.includes("information and computing") ||
    name.includes("information and computing") ||
    college === "cics" ||
    name.includes("cicsso")
  );
};

const formatMoney = (value) =>
  `PHP ${Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatStatus = (value) => {
  const text = String(value || "").trim();
  if (!text) return "-";
  return text
    .replace(/_/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
};

const getProgramYear = (row) =>
  [row.program, row.yearLevel, row.section]
    .filter((value) => value && value !== "-")
    .join(" / ") || "-";

const drawLetterhead = (doc, data, images) => {
  const { organization, orgName, activePeriod, reportTitle, generatedAt } = data;
  const college = String(organization?.college || "").trim();
  const acronym = String(organization?.acronym || "").trim().toUpperCase();
  const displayName = String(
    organization?.name || orgName || "Student Organization",
  ).trim();
  const orgLine =
    acronym && !displayName.toUpperCase().includes(acronym)
      ? `${displayName} (${acronym})`
      : displayName;

  const logoSize = 14;
  let logoX = MARGIN_X;
  if (images.marsu) {
    doc.addImage(images.marsu, "JPEG", logoX, 12, logoSize, logoSize);
    logoX += logoSize + 2;
  }
  if (images.cics) {
    doc.addImage(images.cics, "JPEG", logoX, 12, logoSize, logoSize);
  }
  if (images.somis) {
    doc.addImage(
      images.somis,
      "JPEG",
      PAGE_WIDTH - MARGIN_X - logoSize,
      12,
      logoSize,
      logoSize,
    );
  }

  const centerX = PAGE_WIDTH / 2;
  doc.setTextColor(...SLATE);
  doc.setFont("times", "bold");
  doc.setFontSize(10.5);
  doc.text("MARINDUQUE STATE UNIVERSITY", centerX, 17, { align: "center" });
  if (college) {
    doc.setFont("times", "bold");
    doc.setFontSize(8);
    doc.text(college.toUpperCase(), centerX, 21.5, { align: "center" });
  }
  doc.setFont("times", "normal");
  doc.setFontSize(6.5);
  doc.text(COLLEGE_ADDRESS, centerX, 25.5, { align: "center" });
  doc.setFont("times", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...MAROON);
  doc.text(orgLine, centerX, 30, { align: "center" });

  doc.setDrawColor(...MAROON);
  doc.setLineWidth(0.4);
  doc.line(MARGIN_X, 34.5, PAGE_WIDTH - MARGIN_X, 34.5);

  doc.setTextColor(...MAROON);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(reportTitle.toUpperCase(), centerX, 41, { align: "center" });

  doc.setTextColor(...MUTED);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.text(
    `AY ${activePeriod?.academicYear || "-"} - ${activePeriod?.semester || "-"}  |  Generated on ${generatedAt}`,
    centerX,
    46,
    { align: "center" },
  );
  return 50;
};

const drawCompactHeader = (doc, data) => {
  const { organization, orgName, activePeriod, reportTitle } = data;
  const displayName = String(
    organization?.name || orgName || "Student Organization",
  ).trim();

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...MAROON);
  doc.text(displayName, MARGIN_X, 10);
  doc.text(reportTitle.toUpperCase(), PAGE_WIDTH - MARGIN_X, 10, {
    align: "right",
  });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.setTextColor(...MUTED);
  doc.text(
    `AY ${activePeriod?.academicYear || "-"} - ${activePeriod?.semester || "-"}`,
    MARGIN_X,
    14,
  );

  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.2);
  doc.line(MARGIN_X, 17, PAGE_WIDTH - MARGIN_X, 17);
};

const drawFooter = (doc, pageCount, data) => {
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.2);
    doc.line(MARGIN_X, 285, PAGE_WIDTH - MARGIN_X, 285);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(...MUTED);
    doc.text(`SOMIS  |  ${data.reportTitle}`, MARGIN_X, 289);
    doc.text(`Generated on ${data.generatedAt}`, PAGE_WIDTH / 2, 289, {
      align: "center",
    });
    doc.text(`Page ${page} of ${pageCount}`, PAGE_WIDTH - MARGIN_X, 289, {
      align: "right",
    });
  }
};

const drawSignatories = (doc, data, startY) => {
  let y = startY;
  if (y > 250) {
    doc.addPage();
    drawCompactHeader(doc, data);
    y = 30;
  }

  const columns = [
    {
      x: MARGIN_X + 8,
      label: "Prepared by",
      name: data.treasurerName || "______________________",
      role: "Organization Treasurer",
    },
    {
      x: 79,
      label: "Noted by",
      name: data.presidentName || "______________________",
      role: "Organization President",
    },
    {
      x: 145,
      label: "Reviewed by",
      name: data.adviserName || "______________________",
      role: "Faculty Adviser",
    },
  ];

  columns.forEach((column) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(...MUTED);
    doc.text(column.label.toUpperCase(), column.x, y);

    doc.setDrawColor(...MUTED);
    doc.setLineWidth(0.2);
    doc.line(column.x, y + 11, column.x + 48, y + 11);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(...SLATE);
    doc.text(column.name, column.x + 24, y + 9, { align: "center" });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6);
    doc.setTextColor(...MUTED);
    doc.text(column.role, column.x + 24, y + 14, { align: "center" });
  });

  return y + 18;
};

export async function buildMasterListPdf({
  rows = [],
  totals = {},
  filters = {},
  organization = null,
  orgName = "Student Organization",
  activePeriod = {},
  generatedAt = "",
  treasurerName = "",
  presidentName = "",
  adviserName = "",
  filename = "SOMIS-Dues-Master-List.pdf",
}) {
  const [{ jsPDF }, autoTableModule] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const autoTable =
    autoTableModule.default || autoTableModule.autoTable || autoTableModule;

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
    putOnlyUsedFonts: true,
  });

  const images = await loadLetterheadImages(organization);
  const reportTitle = "Dues Master List";
  const data = {
    organization,
    orgName,
    activePeriod,
    reportTitle,
    generatedAt,
    treasurerName,
    presidentName,
    adviserName,
  };

  let startY = drawLetterhead(doc, data, images);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  const collectionSummary = `${
    filters.collectionLabel || "All collections"
  } - ${rows.length} record${rows.length === 1 ? "" : "s"}`;
  doc.text(
    collectionSummary.length > 78
      ? `${collectionSummary.slice(0, 75)}...`
      : collectionSummary,
    MARGIN_X,
    startY + 2,
  );
  doc.text(
    `Status: ${filters.statusLabel || "All statuses"}`,
    PAGE_WIDTH - MARGIN_X,
    startY + 2,
    { align: "right" },
  );
  startY += 6;

  const body =
    rows.length > 0
      ? rows.map((row) => [
          row.name || "-",
          row.studentId || "-",
          getProgramYear(row),
          row.collection || "-",
          formatMoney(row.due),
          formatMoney(row.paid),
          formatMoney(row.balance),
          formatStatus(row.status),
        ])
      : [
          [
            {
              content: "No members match the selected filters.",
              colSpan: 8,
              styles: { halign: "center", textColor: MUTED },
            },
          ],
        ];

  autoTable(doc, {
    startY,
    head: [
      [
        "Member",
        "Student ID",
        "Program / Year",
        "Collection",
        "Due",
        "Paid",
        "Balance",
        "Status",
      ],
    ],
    body,
    foot: [
      [
        "TOTAL",
        "",
        "",
        "",
        formatMoney(totals.due),
        formatMoney(totals.collected),
        formatMoney(totals.balance),
        "",
      ],
    ],
    theme: "grid",
    showHead: "everyPage",
    showFoot: "lastPage",
    margin: { top: 30, left: MARGIN_X, right: MARGIN_X, bottom: 18 },
    styles: {
      font: "helvetica",
      fontSize: 6.5,
      cellPadding: 1.2,
      textColor: SLATE,
      lineColor: BORDER,
      lineWidth: 0.1,
      overflow: "linebreak",
      valign: "top",
    },
    headStyles: {
      fillColor: MAROON,
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 6.5,
      valign: "middle",
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: SLATE,
      fontStyle: "bold",
      fontSize: 6.5,
    },
    alternateRowStyles: {
      fillColor: LIGHT,
    },
    columnStyles: {
      0: { cellWidth: 34 },
      1: { cellWidth: 19 },
      2: { cellWidth: 34 },
      3: { cellWidth: 30 },
      4: { cellWidth: 17, halign: "right" },
      5: { cellWidth: 17, halign: "right" },
      6: { cellWidth: 17, halign: "right" },
      7: { cellWidth: 18 },
    },
    didDrawPage: (hookData) => {
      if (hookData.pageNumber > 1) drawCompactHeader(doc, data);
    },
  });

  const finalY = doc.lastAutoTable?.finalY ?? startY + 20;
  let summaryY = finalY + 5;
  if (summaryY > 275) {
    doc.addPage();
    drawCompactHeader(doc, data);
    summaryY = 30;
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(...MUTED);
  doc.text(
    `Paid: ${totals.paid ?? 0}   Pending: ${totals.pending ?? 0}   Unpaid: ${
      totals.unpaid ?? 0
    }   Records: ${totals.records ?? rows.length}`,
    MARGIN_X,
    summaryY,
  );

  drawSignatories(doc, data, summaryY + 9);
  drawFooter(doc, doc.internal.getNumberOfPages(), data);

  doc.save(filename);
  const blob = doc.output("blob");
  return {
    pages: doc.internal.getNumberOfPages(),
    bytes: blob.size,
  };
}
